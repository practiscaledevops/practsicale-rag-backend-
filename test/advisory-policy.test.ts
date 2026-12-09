import {describe,it,expect} from 'vitest';
import {advisoryGrounding,verificationPolicy} from '@/lib/advisory-policy';
import {GROUNDED_SYSTEM} from '@/lib/prompts';
import {withPromptContract} from '@/lib/prompt-contracts';
describe('advisory prompt work',()=>{
 it('preserves custom policy and non-Payroll paths byte for byte',()=>{expect(advisoryGrounding('Custom contractual policy',true)).toBe('Custom contractual policy');expect(advisoryGrounding(GROUNDED_SYSTEM,false)).toBe(GROUNDED_SYSTEM);});
 it('retains source precedence, uncertain outcomes and full task context contract',()=>{const p=advisoryGrounding(withPromptContract('chat',GROUNDED_SYSTEM),true);expect(p.length).toBeLessThan(withPromptContract('chat',GROUNDED_SYSTEM).length);for(const term of ['Missing is unknown','Pending is not Not Closed','denominator','Unvalidated playbooks','Follow Ups','follow-ups','client data','exact supplied chunk IDs','full totals'])expect(p).toContain(term);});
 it('does not shorten the independent verifier grounding policy',()=>{expect(verificationPolicy(GROUNDED_SYSTEM)).toBe(GROUNDED_SYSTEM);expect(verificationPolicy('custom rule')).toBe('custom rule');});
});
