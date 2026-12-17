import {it,expect} from 'vitest';
import {correctedScript} from '@/lib/script-correction';
import {writeScriptSeries} from '@/lib/script-series';

const raw='A draft\n<spoken>Try an example with your client.</spoken>\nNotes [12345678]';
const patch={find:'your client',replace:'a colleague'};
it('accepts exact small replacements only and preserves the evidence',()=>{
 expect(correctedScript(raw,[patch])).toBe(raw.replace('your client','a colleague'));
 for(const p of [[],[null],[patch,patch],[{...patch,find:'absent'}],[{...patch,find:'12345678'}],[{...patch,replace:'<spoken>'}],[{...patch,find:'[12345678]'}],[{...patch,find:'A draft'}],[{...patch,replace:'x\nx'}],[{...patch,find:'a'}]])expect(correctedScript(raw,p)).toBeUndefined();
});
it('does not publish any correction before a second independent check',async()=>{
 const checked:string[]=[],published:string[]=[],seen:string[]=[];
 const out=await writeScriptSeries({
  spec:{count:2,minutes:0},citedTopics:['topic one','topic two'],signal:new AbortController().signal,deadline:Date.now()+120000,
  generate:async t=>({finishReason:'stop',text:t.includes('Write only script 1')?raw:'B draft\n<spoken>Consider how an agency chooses a partner.</spoken>'}),
  verify:async text=>{
   checked.push(text);
   return text.includes('your client')?{grounded:false,checked:true,unsupported:['assumption'],corrections:[patch]}:{grounded:true,checked:true,unsupported:[]};
  },issues:text=>{seen.push(text);return [];},progress:()=>{},publish:text=>published.push(text),
 });
 expect(out.verified).toBe(2);
 expect(checked).toHaveLength(3);
 expect(seen).toEqual(checked);
 expect(checked.some(t=>t.includes('a colleague'))).toBe(true);
 expect(published.join('')).not.toContain('your client');
 expect(published.join('')).toContain('a colleague');
});
it('a failed second check falls back to writing and never loops through patches',async()=>{
 const bad=raw.replace('your client','a colleague');
 const out:string[]=[];let n=0;
 await writeScriptSeries({
  spec:{count:2,minutes:0},citedTopics:['topic one','topic two'],signal:new AbortController().signal,deadline:Date.now()+120000,
  generate:async t=>({finishReason:'stop',text:t.includes('Write only script 1')?(n++===0?raw:'Better draft\n<spoken>Evaluate a concrete example.</spoken>'):'B draft\n<spoken>Choose an agency partner carefully.</spoken>'}),
  verify:async text=>text.includes('Try an example')?{grounded:false,checked:true,unsupported:['issue'],corrections:[patch]}:{grounded:true,checked:true,unsupported:[]},
  issues:()=>[],progress:()=>{},publish:text=>out.push(text),
 });
 expect(n).toBe(2);
 expect(out.join('')).toContain('Evaluate a concrete example');
 expect(out.join('')).not.toContain(bad.split('\n')[0]);
});