import {it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({rpc:vi.fn(),read:vi.fn(),state:'pending',result:null as unknown,owner:false,id:''}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({rpc:m.rpc,from:()=>{const b:any={select:()=>b,eq:()=>b,gt:()=>b,abortSignal:()=>b,maybeSingle:async()=>m.read()};return b;}})}));
import {sharedSourceRead} from '@/lib/connectors/shared-source-read';
beforeEach(()=>{vi.clearAllMocks();m.state='pending';m.result=null;m.owner=false;m.id='';m.read.mockImplementation(()=>({data:{state:m.state,result:m.result},error:null}));m.rpc.mockImplementation((method:string,args:any)=>{let data:any;if(method==='claim_source_read'){const owner=!m.owner;if(owner){m.owner=true;m.id=args.p_id;}data={id:m.id,owner};}else{m.state=args.p_result?'complete':'failed';m.result=args.p_result;data=true;}const p:any=Promise.resolve({data,error:null});p.abortSignal=()=>p;return p;});});
it('100 independently claimed callers use one fresh source operation and receive its complete result',async()=>{
 let release!:(v:{count:number})=>void;const work=vi.fn(()=>new Promise<{count:number}>(r=>release=r));
 const reads=Array.from({length:100},()=>sharedSourceRead('key',new AbortController().signal,work));await new Promise(r=>setTimeout(r,20));expect(work).toHaveBeenCalledTimes(1);release({count:127});const rows=await Promise.all(reads);expect(rows.every(r=>r.count===127)).toBe(true);expect(m.rpc.mock.calls.filter(c=>c[0]==='finish_source_read')).toHaveLength(1);expect(m.read.mock.calls.length).toBeLessThanOrEqual(2);rows[0].count=999;expect(rows[1].count).toBe(127);
});
it('failed peer reads do not return unknown or stale data as complete',async()=>{m.owner=true;m.id='existing';m.state='failed';await expect(sharedSourceRead('key',new AbortController().signal,async()=>({count:0}))).rejects.toThrow('failed');});

it('a cancelled peer cannot cancel the shared poller or another authorized waiter',async()=>{
 m.owner=true;m.id='cancel-flight';const cancelled=new AbortController();
 const first=sharedSourceRead('cancel-key',cancelled.signal,async()=>({count:0}));
 const rejected=expect(first).rejects.toThrow('cancel');
 const second=sharedSourceRead('cancel-key',new AbortController().signal,async()=>({count:0}));
 await new Promise(r=>setTimeout(r,20));cancelled.abort(new Error('cancel'));await rejected;
 m.state='complete';m.result={count:127};expect(await second).toEqual({count:127});
 expect(m.read.mock.calls.length).toBeLessThanOrEqual(2);
});
