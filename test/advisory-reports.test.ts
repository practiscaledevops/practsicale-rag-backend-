vi.mock('@/lib/connectors/shared-source-read',()=>({sharedSourceRead:(_key:string,signal:AbortSignal,work:(signal:AbortSignal)=>Promise<unknown>)=>work(signal)}));
import {it,expect,vi,afterEach} from 'vitest';
const m=vi.hoisted(()=>({identity:vi.fn(),read:vi.fn(),permission:vi.fn()}));
vi.mock('@/lib/connectors/source-access',()=>({requireSourceReportGrants:m.identity}));
vi.mock('@/lib/connectors/payroll-live',()=>({readLivePayroll:m.read,sourcePermissions:{performance:'reporting.view',rules:'pay_rules.view'}}));
import {readAdvisoryReports} from '@/lib/connectors/advisory-reports';
const plan={reports:['performance','rules'] as ('performance'|'rules')[],from:'2026-11-01',through:'2026-11-17'};
const signal=()=>new AbortController().signal;
afterEach(()=>{vi.useRealTimers();vi.resetAllMocks();});
it('authenticates once per request and reads reports in parallel, preserving every report',async()=>{
 vi.useFakeTimers();m.identity.mockImplementation(()=>new Promise(r=>setTimeout(()=>r({email:'verified@example.com',permissions:['*']}),200)));
 m.read.mockImplementation((report)=>new Promise(r=>setTimeout(()=>r({report,data:{completeMetric:42}}),300)));
 const start=Date.now(),pending=readAdvisoryReports('Analyze our Payroll rules',plan,'token',signal());
 await vi.advanceTimersByTimeAsync(199);expect(m.read).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);expect(m.read).toHaveBeenCalledTimes(2);
 expect(m.read.mock.calls.every(c=>c[1]==='verified@example.com'&&c[2]===plan.from&&c[3]===plan.through)).toBe(true);
 await vi.advanceTimersByTimeAsync(300);const rows=await pending;
 expect(Date.now()-start).toBe(500);expect(rows).toHaveLength(2);expect(rows.every(r=>r.available)).toBe(true);expect(m.identity).toHaveBeenCalledTimes(1);
 const again=readAdvisoryReports('Analyze Payroll',plan,'different-token',signal());await vi.advanceTimersByTimeAsync(500);await again;expect(m.identity).toHaveBeenCalledTimes(2);
});
it('never reads a report for invalid identity and preserves per-report permission denial as unavailable',async()=>{
 m.identity.mockRejectedValueOnce(new Error('denied'));const denied=await readAdvisoryReports('Payroll',plan,'bad',signal());expect(m.read).not.toHaveBeenCalled();expect(denied.every(r=>!r.available)).toBe(true);
 m.identity.mockResolvedValue({email:'verified@example.com',permissions:['*']});m.read.mockImplementation(async report=>{if(report==='rules')throw new Error('source permission denied');return {report,data:{value:10}}});
 const partial=await readAdvisoryReports('Payroll',plan,'good',signal());expect(partial.map(r=>r.available)).toEqual([true,false]);expect(JSON.stringify(partial[1])).toContain('not zero');
});
it('keeps cancellation and unsupported periods out of provider work',async()=>{
 const controller=new AbortController();controller.abort();m.identity.mockResolvedValue({email:'verified@example.com',permissions:['*']});await expect(readAdvisoryReports('Payroll',plan,'token',controller.signal)).rejects.toThrow();expect(m.read).not.toHaveBeenCalled();
 expect(await readAdvisoryReports('Hourly',{...plan,unsupported:'day only'},'token',signal())).toEqual([]);
});

it('uses one fresh grant per request, checking every report without broadening denied domains',async()=>{
 m.identity.mockResolvedValue({email:'verified@example.com',permissions:['reporting.view']});m.read.mockResolvedValue({report:'performance',data:{value:127}});
 const out=await readAdvisoryReports('Analyze Payroll',plan,'token',signal());expect(m.identity).toHaveBeenCalledTimes(1);expect(m.read).toHaveBeenCalledTimes(1);expect(out.map(r=>r.available)).toEqual([true,false]);
 m.identity.mockResolvedValue({email:'verified@example.com',permissions:[]});const next=await readAdvisoryReports('Analyze Payroll',plan,'token',signal());expect(next.every(r=>!r.available)).toBe(true);expect(m.identity).toHaveBeenCalledTimes(2);expect(m.read).toHaveBeenCalledTimes(1);
});

it('recovers an authorized source failure once and rechecks grants before retrying',async()=>{
 m.identity.mockResolvedValue({email:'verified@example.com',permissions:['reporting.view']});
 m.read.mockRejectedValueOnce(Error('source timeout')).mockResolvedValue({report:'performance',data:{value:127}});
 const retry=vi.fn(),only={...plan,reports:['performance'] as ['performance']};
 const result=await readAdvisoryReports('Coach Team Mike',only,'token',signal(),retry);
 expect(result[0].available).toBe(true);expect(m.identity).toHaveBeenCalledTimes(2);expect(m.read).toHaveBeenCalledTimes(2);expect(retry).toHaveBeenCalledWith('performance');
});
it('does not reread when permission is revoked during recovery',async()=>{
 m.identity.mockResolvedValueOnce({email:'verified@example.com',permissions:['reporting.view']}).mockResolvedValueOnce({email:'verified@example.com',permissions:[]});
 m.read.mockRejectedValueOnce(Error('source timeout'));
 const result=await readAdvisoryReports('Coach Team Mike',{...plan,reports:['performance']},'token',signal());
 expect(result[0].available).toBe(false);expect(m.read).toHaveBeenCalledTimes(1);
});

it('fits157 complete roster mappings across four domains without artificial per-report quartering',async()=>{
 m.identity.mockResolvedValue({email:'verified@example.com',permissions:['*']});
 const people=Array.from({length:157},(_,i)=>({id:'employee-'+i+'-long-stable-payroll-id',name:'Payroll person '+i,role:i<122?'setter':'consultant',sales_role:i<122?'setter':'consultant',status:'active',role_conflict:i===0?'Position differs; Payroll uses sales_role.':null,ghl_user_id:'crm-stable-user-'+i}));
 const data:any={people:{people},activity:{from:plan.from,to:plan.through,people:people.map((p:any)=>({ghl_user_id:p.ghl_user_id,dials:10,connected_calls:5}))},teams:{teams:[]},performance:{summary:{closings:25},teams:[],setters:[]}};
 m.read.mockImplementation(async(report:string)=>({report,from:plan.from,through:plan.through,fetched_at:'now',data:data[report]}));
 const result=await readAdvisoryReports('setter dials this month and which team performs best',{...plan,reports:['activity','people','teams','performance']},'token',signal());
 expect(JSON.stringify(data.people).length).toBeGreaterThan(22500);
 expect(result.every(r=>r.available)).toBe(true);
 const activity=result.find(r=>r.report==='activity') as any;
 expect(activity.result.data).toMatchObject({setter_activity_available:true,setter_dials:1220,mapped_setters:122,source_role_conflict_setters:1});
 expect(JSON.stringify(result).length).toBeLessThanOrEqual(90000);
});
it('bounds combined evidence by excluding a complete oversized domain, never truncating its rows',async()=>{
 m.identity.mockResolvedValue({email:'verified@example.com',permissions:['*']});m.read.mockImplementation(async(report:string)=>({report,data:report==='performance'?{teams:[{label:'x'.repeat(60000)}],setters:[]}:{text:'x'.repeat(60000)}}));
 const rows=await readAdvisoryReports('setter dials and rules',plan,'token',signal());
 expect(rows.filter(r=>r.available)).toHaveLength(1);expect(rows.filter(r=>!r.available)[0].reason).toContain('combined');
});

it('retains complete generic dials and team domains before a later setter correction',async()=>{
 m.identity.mockResolvedValue({email:'verified@example.com',permissions:['*']});
 const people=Array.from({length:157},(_,i)=>({id:'employee-'+i+'-long-stable-payroll-id',name:'Payroll person '+i,role:i<122?'setter':'consultant',sales_role:i<122?'setter':'consultant',status:'active',role_conflict:null,ghl_user_id:'crm-stable-user-'+i}));
 const data:any={people:{people},activity:{from:plan.from,to:plan.through,totals:{dials:1570,connected_calls:785},people:people.map((p:any)=>({ghl_user_id:p.ghl_user_id,name:p.name,dials:10,connected_calls:5,unneeded:'x'.repeat(2000)}))},teams:{teams:[]},performance:{summary:{closings:25},teams:[],setters:[]}};
 m.read.mockImplementation(async(report:string)=>({report,from:plan.from,through:plan.through,data:data[report]}));
 const result=await readAdvisoryReports('and how many dials this month and which team perform best?',{...plan,reports:['activity','people','teams','performance']},'token',signal());
 expect(result.every(r=>r.available)).toBe(true);
 const activity=result.find(r=>r.report==='activity') as any;
 expect(activity.result.data.totals.dials).toBe(1570);
 expect(activity.result.data.people).toHaveLength(157);
 expect(activity.result.data.people[0]).toEqual({ghl_user_id:'crm-stable-user-0',dials:10,connected_calls:5});
 expect(activity.result.data.setter_dials).toBeUndefined();
 expect(JSON.stringify(result).length).toBeLessThanOrEqual(90000);
});

it('does not wrap typed Payroll denial or exhausted transport recovery in another source retry',async()=>{const {PayrollReadFailure}=await import('@/lib/connectors/payroll-read-recovery');for(const error of [new PayrollReadFailure('http',403),new PayrollReadFailure('validation'),new PayrollReadFailure('network',undefined,true,'ECONNRESET')]){m.read.mockClear();m.identity.mockResolvedValue({email:'verified@example.com',permissions:['reporting.view']});m.read.mockRejectedValue(error);const rows=await readAdvisoryReports('Coach Team Mike',{...plan,reports:['performance']},'token',signal());expect(rows[0].available).toBe(false);expect(m.read).toHaveBeenCalledTimes(1);}});

it('checks each current grant before joining in-flight Payroll work and never reuses a finished result',async()=>{
 m.identity.mockImplementation(async(token:string)=>({email:'same@example.test',permissions:token==='allowed'?['reporting.view']:[]}));
 m.read.mockImplementation(async(report:string)=>{await new Promise(r=>setImmediate(r));return {report,data:{current:true}};});
 const run=(token:string)=>readAdvisoryReports('Coach the team using show rate',{...plan,reports:['performance']},token,signal());
 const rows=await Promise.all([run('allowed'),run('allowed'),run('denied')]);
 expect(rows.map(r=>r[0].available)).toEqual([true,true,false]);
 expect(m.identity).toHaveBeenCalledTimes(3);expect(m.read).toHaveBeenCalledOnce();
 await run('allowed');expect(m.read).toHaveBeenCalledTimes(2);
});

it('shares live aggregate work across different team prompts but selects and authorizes each answer separately',async()=>{
 m.identity.mockImplementation(async(token:string)=>({email:'same@example.test',permissions:token==='allowed'?['reporting.view']:[]}));
 m.read.mockImplementation(async(report:string)=>{await new Promise(r=>setImmediate(r));return {report,data:{teams:[{label:'Team North',showed:7,happened:15},{label:'Team South',showed:3,happened:10}],sales:['private']}};});
 const run=(name:string,token='allowed')=>readAdvisoryReports('Coach Team '+name+' using November show rate',{...plan,reports:['performance']},token,signal());
 const [north,south,denied]=await Promise.all([run('North'),run('South. No client names.'),run('South','denied')]);
 expect(m.identity).toHaveBeenCalledTimes(3);expect(m.read).toHaveBeenCalledOnce();
 expect(north[0].result?.data).toMatchObject({teams:[{label:'Team North',showed:7,happened:15}]});
 expect(south[0].result?.data).toMatchObject({teams:[{label:'Team South',showed:3,happened:10}]});
 expect(JSON.stringify([north,south])).not.toContain('private');expect(denied[0].available).toBe(false);
 await run('North');expect(m.read).toHaveBeenCalledTimes(2);
});

it('never opens an edit receipt before checking fresh reporting grants',async()=>{
 const single={...plan,reports:['performance' as const]};
 const open=vi.fn().mockReturnValue({report:'performance',data:{teams:[]}});
 m.identity.mockResolvedValueOnce({email:'prior',permissions:[]});
 const denied=await readAdvisoryReports('Team A',single,'token',signal(),undefined,open);
 expect(denied[0].available).toBe(false);expect(open).not.toHaveBeenCalled();
 m.identity.mockResolvedValueOnce({email:'current',permissions:['reporting.view']});
 const ok=await readAdvisoryReports('Team A',single,'token',signal(),undefined,open);
 expect(ok[0].available).toBe(true);expect(open).toHaveBeenCalledWith('current');expect(m.read).not.toHaveBeenCalled();
});
