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

import {postTarget,postDirections,postWords,fitPost} from '@/lib/framework-writing';
it('counts body separately from the media and evidence',()=>{
 expect(postTarget('Write an 85-word LinkedIn post')).toBe(85);
 expect(postTarget('Give me about 90 words per post')).toBeNull();
 expect(postTarget('Write a 70–90 word post')).toBeNull();
 const notes='\n\n---\n**Suggested media:** One diagram.\nPlaybook: [123]';
 const body='Readers don’t need more words.';
 expect(postWords(body+notes)).toBe(5);
 expect(fitPost(body+notes,6,'')).toBe('Readers do not need more words.'+notes);
 expect(fitPost('Readers do not need more words.'+notes,5,'')).toBe("Readers don't need more words."+notes);
 expect(fitPost('“'+body+'”'+notes,6,'')).toBe('“'+body+'”'+notes);
 expect(fitPost(body+notes,6,'verbatim')).toBe(body+notes);
 expect(fitPost(body+notes,8,'')).toBe(body+notes);
 expect(postDirections('Write a post','Topic, Hook, Body and Media',85)).toContain('Suggested media');
 expect(postDirections('Text only','Topic, Hook, Body and Media',85)).not.toContain('Suggested media');
});
