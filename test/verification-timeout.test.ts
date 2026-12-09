import {expect,it} from 'vitest';
import {verificationTimeoutMs} from '@/lib/verification-timeout';
it.each(['claude-sonnet-5','claude-opus-5'])('allows measured verification room for %s without unbounded waits',id=>{expect(verificationTimeoutMs(id,true,100000)).toBe(25000);expect(verificationTimeoutMs(id,true,18000)).toBe(18000);});
it.each(['gpt-6.1-sol','gpt-4o-mini','claude-sonnet-4-6','claude-haiku-4-5'])('retains the existing short verification budget for %s',id=>expect(verificationTimeoutMs(id,true,100000)).toBe(12000));
it('caps every model by the remaining deadline and retains long-answer budget',()=>{expect(verificationTimeoutMs('claude-opus-5',false,100000)).toBe(45000);expect(verificationTimeoutMs('gpt-6-luna',false,7000)).toBe(7000);for(const x of [0,-20,NaN,Infinity])expect(verificationTimeoutMs('claude-opus-5',true,x)).toBe(1);});
