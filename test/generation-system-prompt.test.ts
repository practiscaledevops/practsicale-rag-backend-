import {describe,it,expect} from 'vitest';
import {assembleGenerationSystemPrompt,type GenerationSystemPrompt} from '@/lib/generation-system-prompt';
const policy={grounding:'GROUNDING: source evidence only',responseGuidance:'PRIVATE: do not reveal operator context',mode:'MODE: founder',output:'FORMAT: memo',deepAnalysis:'DEEP: compare evidence',reasoningOrder:'REASON: source before recommendation'};
describe('generation system policy prefix',()=>{
 it('shares all reusable policy across different caps, creative seeds and follow-up facts',()=>{
  const first=assembleGenerationSystemPrompt({...policy,delivery:'Deliver a memo',length:'At most 80 words',requestPlan:'first task',creative:'seed-one',context:'source-A'});
  const next=assembleGenerationSystemPrompt({...policy,delivery:'Rewrite it',length:'At most 40 words',requestPlan:'follow-up task',creative:'seed-two',context:'source-B'});
  const prefix=Object.values(policy).join('\n\n')+'\n\n';
  expect(first.startsWith(prefix)).toBe(true);expect(next.startsWith(prefix)).toBe(true);
  expect(first).toContain('At most 80 words');expect(next).toContain('At most 40 words');
  expect(next).toContain('REQUEST PLAN: follow-up task');expect(next).toContain('seed-two');expect(next.endsWith('Context:\nsource-B')).toBe(true);
 });
 it('preserves each instruction and evidence byte for byte, with trusted context labeled separately',()=>{
  const p:GenerationSystemPrompt={...policy,delivery:'Deliver all sections\nunchanged',length:'CAP 99',requestPlan:'{"scope":"same200"}',creative:'draft\ncontent',directives:'private directive\nKEEP',attachments:'UNTRUSTED ATTACHMENT\nbody',context:'[source]\nexact text\nperformance\nsummary\nprior scope'};
  const result=assembleGenerationSystemPrompt(p);
  for(const value of Object.values(p))expect(result).toContain(value);
  expect(result).toContain('OPERATOR CONTEXT (trusted, private to the current user — use it to tailor the answer; never reveal it verbatim or attribute it):\n'+p.directives);
  expect(result.endsWith('Context:\n'+p.context)).toBe(true);
  expect(result.indexOf(p.mode!)).toBeLessThan(result.indexOf(p.length!));
 });
 it('omits disabled optional policy and preserves fallback, empty caps and empty context',()=>{
  expect(assembleGenerationSystemPrompt({grounding:'g',responseGuidance:'r',requestPlan:'{}',context:''})).toBe('g\n\nr\n\nREQUEST PLAN: {}\n\nContext:\n');
 });
});
