import {it,expect} from 'vitest';
import {fillScriptTiming,readScript} from '@/lib/script-series';

it('uses only spoken words and fills timing before validation',()=>{
 const draft='Title\nstrategy words\n<spoken>'+Array(130).fill('word').join(' ')+'</spoken>\nAudit: {{spoken_timing}}. [call]';
 const actual=fillScriptTiming(draft);
 expect(actual).toContain('130 spoken words, approx. 52–60 seconds at 130–150 wpm');
 expect(readScript(actual)?.words).toBe(130);
 expect(actual.endsWith('[call]')).toBe(true);
});
it('leaves other text, spoken tokens and malformed drafts untouched',()=>{
 for(const raw of ['title\n<spoken>{{spoken_timing}}</spoken>', 'hello {{spoken_timing}}','title\n<spoken>Words</spoken>','title\n<spoken> </spoken>{{spoken_timing}}'])
 expect(fillScriptTiming(raw)).toBe(raw);
});
