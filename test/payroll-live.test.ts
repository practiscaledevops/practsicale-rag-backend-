import { afterEach, expect, it, vi } from 'vitest';
import { planPayrollReports, readLivePayroll } from '@/lib/connectors/payroll-live';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('routes fines and bonuses separately from sales',()=>{
 expect(planPayrollReports('Compare fines and bonuses for November 2026','Asia/Karachi')?.reports).toEqual(['fines','bonuses']);
});
it('never silently rounds hourly requests to a month',()=>{
 expect(planPayrollReports('Show sales in the last 1 hour','Asia/Karachi')?.unsupported).toContain('hourly');
});
it('keeps ordinary writing off the live payroll path',()=>{
 expect(planPayrollReports('Write a welcome email','Asia/Karachi')).toBeNull();
});
it('requires a bridge key',async()=>{
 vi.stubEnv('PAYROLL_BRIDGE_KEY',''); const f=vi.fn();vi.stubGlobal('fetch',f);
 await expect(readLivePayroll('rules','a@b.com','2026-11-01','2026-11-17',new AbortController().signal)).rejects.toThrow();expect(f).not.toHaveBeenCalled();
});
it('rejects mismatched or partial source reports',async()=>{
 vi.stubEnv('PAYROLL_BRIDGE_KEY','test'); vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({ report:'people',from:'2026-11-01',through:'2026-11-17',date_basis:'now',fetched_at:'now',source:'Sales Payroll',complete:true,warnings:[],data:[] })));
 await expect(readLivePayroll('rules','a@b.com','2026-11-01','2026-11-17',new AbortController().signal)).rejects.toThrow('scope');
});

it('uses current roster for setter headcount, not activity or closing participation',()=>{ expect(planPayrollReports('How many setters are there currently in Practiscale','Asia/Karachi')?.reports).toEqual(['people']); });
it('routes show-ups to reviewed Payroll performance, not CRM status counts',()=>{expect(planPayrollReports('How many show-ups in November 2026?','Asia/Karachi')?.reports).toEqual(['performance']);});
it('supports terse current consultant queries',()=>{expect(planPayrollReports('current consultants','Asia/Karachi')?.reports).toEqual(['people']);});
it('routes ticket requests to attributable sales',()=>{expect(planPayrollReports('List HT closings in November 2026','Asia/Karachi')?.reports).toEqual(['performance']);});

it('coalesces identical concurrent source reads while separating users, dates, person and key rotation',async()=>{
 vi.stubEnv('PAYROLL_BRIDGE_KEY','bridge-a');
 const f=vi.fn(async(_url:string,init:RequestInit)=>{await new Promise(r=>setTimeout(r,10));const body=JSON.parse(init.body as string);return Response.json({report:body.report,from:body.from,through:body.through,date_basis:'source',fetched_at:'now',source:'Sales Payroll',complete:true,warnings:[],data:[]});});vi.stubGlobal('fetch',f);
 const read=(email='a@b.com',from='2026-11-01',person?:string)=>readLivePayroll('performance',email,from,'2026-11-30',new AbortController().signal,person);
 await Promise.all([...Array.from({length:100},()=>read()),read('other@b.com'),read('a@b.com','2026-11-02'),read('a@b.com','2026-11-01','Kate Melody')]);expect(f).toHaveBeenCalledTimes(4);
 await read();expect(f).toHaveBeenCalledTimes(5);
 const a=read();vi.stubEnv('PAYROLL_BRIDGE_KEY','bridge-b');await Promise.all([a,read()]);expect(f).toHaveBeenCalledTimes(7);
});

it('recovers the same idempotent report after a socket failure without changing body or identity',async()=>{vi.stubEnv('PAYROLL_BRIDGE_KEY','recovery-key');const data={report:'people',from:'2026-11-01',through:'2026-11-17',date_basis:'now',fetched_at:'now',source:'Sales Payroll',complete:true,warnings:[],data:[]};const f=vi.fn().mockRejectedValueOnce(Object.assign(TypeError('fetch failed'),{cause:{code:'ECONNRESET'}})).mockResolvedValueOnce(Response.json(data));vi.stubGlobal('fetch',f);expect(await readLivePayroll('people','a@b.com',data.from,data.through,new AbortController().signal)).toEqual(data);expect(f).toHaveBeenCalledTimes(2);expect(f.mock.calls[0][1].body).toBe(f.mock.calls[1][1].body);expect(f.mock.calls[0][1].headers).toEqual(f.mock.calls[1][1].headers);});
it.each([401,403,429])('does not retry report HTTP%s denial',async status=>{vi.stubEnv('PAYROLL_BRIDGE_KEY','denial-key');const f=vi.fn().mockResolvedValue(new Response('',{status}));vi.stubGlobal('fetch',f);await expect(readLivePayroll('people','a@b.com','2026-11-01','2026-11-17',new AbortController().signal)).rejects.toMatchObject({status});expect(f).toHaveBeenCalledTimes(1);});

it('recovers one transient HTTP503 but never retries malformed successful report JSON',async()=>{vi.stubEnv('PAYROLL_BRIDGE_KEY','http-recovery');const data={report:'people',from:'2026-11-01',through:'2026-11-17',date_basis:'now',fetched_at:'now',source:'Sales Payroll',complete:true,warnings:[],data:[]};const f=vi.fn().mockResolvedValueOnce(new Response('',{status:503})).mockResolvedValueOnce(Response.json(data));vi.stubGlobal('fetch',f);expect(await readLivePayroll('people','a@b.com',data.from,data.through,new AbortController().signal)).toEqual(data);expect(f).toHaveBeenCalledTimes(2);const bad=vi.fn().mockResolvedValue(new Response('{bad json',{status:200}));vi.stubGlobal('fetch',bad);await expect(readLivePayroll('people','a@b.com',data.from,data.through,new AbortController().signal)).rejects.toMatchObject({category:'validation'});expect(bad).toHaveBeenCalledTimes(1);});

it('does not fetch employee or financial reports for public-script privacy exclusions',()=>{expect(planPayrollReports('Turn the offer-clarity concern from these same calls into a 60-second public video script for home-care owners. Include a YouTube title and thumbnail text. Keep client names and employee data out of the script.','Asia/Karachi')).toBeNull();expect(planPayrollReports("Write a script from these calls. Don't expose payroll figures.",'Asia/Karachi')).toBeNull();});
