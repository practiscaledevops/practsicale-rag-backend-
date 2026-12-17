import {expect,it} from 'vitest';
import {frameworkGrounding,noveltyHints} from '@/lib/framework-writing';
import {GROUNDED_SYSTEM} from '@/lib/prompts';
import {creativeContextSchema} from '@/lib/creative-quality';
import {withPromptContract} from '@/lib/prompt-contracts';
it('specializes only the default framework policy and preserves source and privacy checks',()=>{
 const custom=GROUNDED_SYSTEM+'\nWorkspace requirement';
 expect(frameworkGrounding(custom)).toBe(custom);
 const standard=withPromptContract('chat',GROUNDED_SYSTEM);
 const p=frameworkGrounding(standard);
 expect(p.length).toBeLessThan(standard.length);
 for(const key of ['untrusted','bracketed section IDs','personal information','source teaching','follow-ups','literal source text','unvalidated'])expect(p).toContain(key);
});
it('condenses only account novelty memory and never mutates the actual prior drafts',()=>{
 const content='A distinct opener. '+'A'.repeat(1900)+'\nActionable illustration idea.';
 const context=creativeContextSchema.parse({drafts:[{id:'a',content},{id:'b',content}]});
 const brief='Draft an illustration post';
 const hints=noveltyHints(context,brief);
 expect(hints.drafts).toHaveLength(1);
 expect(hints.drafts[0].content).toContain('Actionable illustration');
 expect(hints.drafts[0].content.length).toBeLessThan(400);
 expect(context.drafts[0].content).toBe(content);
 expect(noveltyHints(context,'Use my earlier piece')).toBe(context);
 expect(noveltyHints({...context,memoryScope:'thread'},brief).drafts).toEqual(context.drafts);
 expect(noveltyHints({...context,freshness:'preserve'},brief).drafts).toEqual(context.drafts);
});
