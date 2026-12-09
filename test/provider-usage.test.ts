vi.mock('@vercel/functions',()=>({waitUntil:(p:Promise<unknown>)=>background.push(p)}));
const background:Promise<unknown>[]=[];
import {it,expect,vi,afterEach} from 'vitest';
const m=vi.hoisted(()=>({rpc:vi.fn(),update:vi.fn(),reserve:vi.fn(()=>vi.fn()),has:vi.fn(()=>false)}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({rpc:m.rpc,from:()=>({update:()=>({eq:()=>({abortSignal:m.update})})})})}));
vi.mock('@/lib/request-budget',()=>({reserveRequestCost:m.reserve,hasRequestBudget:m.has}));
import {reserveUsage} from '@/lib/provider-usage';
afterEach(()=>{vi.clearAllMocks();vi.unstubAllEnvs();});
it('retries a transient reservation once using the same ID and one request-budget debit',async()=>{
 vi.stubEnv('TEST_PROVIDER_LEDGER','1');vi.stubEnv('BRAIN_DAILY_MODEL_BUDGET_USD','100');m.rpc.mockReturnValueOnce({abortSignal:async()=>({error:{code:'PGRST003',message:'pool timeout'}})}).mockReturnValueOnce({abortSignal:async()=>({data:true,error:null})});m.update.mockResolvedValue({error:null});
 const settle=await reserveUsage('openai','gpt-6.1-sol',100,100);expect(m.rpc).toHaveBeenCalledTimes(2);expect(m.rpc.mock.calls[0][1]).toEqual(m.rpc.mock.calls[1][1]);expect(m.reserve).toHaveBeenCalledTimes(1);await settle(20,20);expect(m.update).toHaveBeenCalledTimes(1);
});
it('never retries an explicit cap rejection or permission denial',async()=>{
 vi.stubEnv('TEST_PROVIDER_LEDGER','1');m.rpc.mockReturnValue({abortSignal:async()=>({data:false,error:null})});await expect(reserveUsage('openai','gpt-6.1-sol',100,100)).rejects.toThrow('Daily model budget reached');expect(m.rpc).toHaveBeenCalledTimes(1);m.rpc.mockClear();m.rpc.mockReturnValue({abortSignal:async()=>({data:null,error:{code:'42501',message:'denied'}})});await expect(reserveUsage('openai','gpt-6.1-sol',100,100)).rejects.toThrow('service unavailable');expect(m.rpc).toHaveBeenCalledTimes(1);
});

it('does not hold a Vercel model reply for durable usage writes, but settles the local budget and persists once',async()=>{
 vi.stubEnv('TEST_PROVIDER_LEDGER','1');vi.stubEnv('VERCEL','1');m.rpc.mockReturnValue({abortSignal:async()=>({data:true,error:null})});
 let finish!:(v:unknown)=>void;m.update.mockImplementation(()=>new Promise(r=>finish=r));
 const local=vi.fn();m.reserve.mockReturnValueOnce(local);
 const settle=await reserveUsage('openai','gpt-6.1-sol',100,100);
 await settle(20,20);expect(local).toHaveBeenCalledTimes(1);expect(background.length).toBeGreaterThan(0);expect(m.update).toHaveBeenCalledTimes(1);
 await settle(20,20);expect(m.update).toHaveBeenCalledTimes(1);
 finish({error:null});await background.at(-1);background.length=0;
});
