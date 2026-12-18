import {it,expect} from 'vitest';
import {fillScriptTiming,readScript} from '@/lib/script-series';

it('uses only spoken words and fills timing before validation',()=>{
 const draft='Title\nstrategy words\n<spoken>'+Array(130).fill('word').join(' ')+'</spoken>\nAudit: {{spoken_timing}}. [call]';
 const actual=fillScriptTiming(draft);
 expect(actual).toContain('130 spoken words, approx. 52–60 seconds at 130–150 wpm');
 expect(readScript(actual)?.words).toBe(130);
 expect(actual.endsWith('[call]')).toBe(true);
});
it('recomputes an estimated count on a revised draft without deleting production direction',()=>{
 const raw='Title\n<spoken>Here are three.</spoken>\n- Production: Approximately 250 spoken words; allow about two minutes with pauses. Pause here.\nTarget: 250 spoken words';
 const result=fillScriptTiming(raw);
 expect(result).toContain('Production: 3 spoken words, approx. 1–2 seconds at 130–150 wpm. Pause here.');
 expect(result).toContain('Target: 250 spoken words');
 expect(fillScriptTiming(result)).toBe(result);
 expect(fillScriptTiming('Title\n<spoken>Here are three.</spoken>\n- Timing: approximately 240 spoken words, roughly 96–111 seconds at 130–150 wpm')).toContain('Timing: 3 spoken words, approx. 1–2 seconds at 130–150 wpm');
 expect(fillScriptTiming('Title\n<spoken>Here are three.</spoken>\n- Timing: Approximately 210 spoken words, about 84–97 seconds at 130–150 words per minute.')).toContain('- Timing: 3 spoken words, approx. 1–2 seconds at 130–150 wpm.');
 expect(fillScriptTiming('Title\n<spoken>Here are three.</spoken>\nTiming: Approximately 265 spoken words, about 106–122 seconds at 130–150 wpm')).toContain('Timing: 3 spoken words');
});
it('leaves other text, spoken tokens and malformed drafts untouched',()=>{
 for(const raw of ['title\n<spoken>{{spoken_timing}}</spoken>', 'hello {{spoken_timing}}','title\n<spoken>Words</spoken>','title\n<spoken> </spoken>{{spoken_timing}}'])
 expect(fillScriptTiming(raw)).toBe(raw);
});
