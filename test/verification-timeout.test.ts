import {expect,it} from 'vitest';
import {answerCheckTimeoutMs,scriptCheckTimeoutMs,verificationTimeoutMs} from '@/lib/verification-timeout';
it('allows early recovery only for small mapped clips with a full retry available',()=>{
 const id='gpt-6.1-sol';
 expect(scriptCheckTimeoutMs(id,true,true,false,60000,31000)).toBe(8000);
 expect(scriptCheckTimeoutMs(id,true,true,true,60000,31000)).toBe(18000);
 expect(scriptCheckTimeoutMs(id,true,true,false,30000,31000)).toBe(14000);
 expect(scriptCheckTimeoutMs(id,false,true,false,60000,31000)).toBe(14000);
 expect(scriptCheckTimeoutMs(id,true,false,false,60000,31000)).toBe(14000);
 expect(scriptCheckTimeoutMs(id,true,true,false,60000,50000)).toBe(14000);
 expect(scriptCheckTimeoutMs('claude-opus-5',true,true,false,60000,31000)).toBe(14000);
});
it.each(['claude-sonnet-5','claude-opus-5'])('allows measured verification room for %s without unbounded waits',id=>{expect(verificationTimeoutMs(id,true,100000)).toBe(25000);expect(verificationTimeoutMs(id,true,18000)).toBe(18000);});
it.each(['gpt-6.1-sol','gpt-4o-mini','claude-sonnet-4-6','claude-haiku-4-5'])('retains the existing short verification budget for %s',id=>expect(verificationTimeoutMs(id,true,100000)).toBe(12000));
it('caps every model by the remaining deadline and retains long-answer budget',()=>{expect(verificationTimeoutMs('claude-opus-5',false,100000)).toBe(45000);expect(verificationTimeoutMs('gpt-6-luna',false,7000)).toBe(7000);for(const x of [0,-20,NaN,Infinity])expect(verificationTimeoutMs('claude-opus-5',true,x)).toBe(1);});

it('reserves time for a stalled short edit check without shortening large or unrelated checks',()=>{
 const run=(retry=false,edit=true,words=35,chars=990,remaining=90000,model='gpt-6.1-sol')=>answerCheckTimeoutMs(model,false,remaining,retry,edit,words,chars);
 expect(run()).toBe(10000);expect(run(true)).toBe(35000);
 expect(run(true,true,15,1000,8500)).toBe(8500);
 expect(run(false,false)).toBe(45000);expect(run(false,true,81)).toBe(45000);
 expect(run(false,true,35,20000)).toBe(45000);
 expect(run(false,true,20,1000,90000,'claude-sonnet-5')).toBe(45000);
 expect(run(true,false)).toBe(20000);
});
