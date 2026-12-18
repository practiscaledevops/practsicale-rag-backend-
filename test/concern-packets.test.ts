import {it,expect} from 'vitest';
import {concernPackets,objectionDirection} from '@/lib/script-evidence';
import {correctedClip,suggestedClip} from '@/lib/jobs/script-batches';
import {writeScriptSeries} from '@/lib/script-series';
const ids=['a','b'].map(a=>a.repeat(8)+'-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
const reports=ids.map((id,i)=>({reportId:'r'+i,callId:'c'+i,selectedCall:{number:i},metadata:{},sections:[{id,heading:'ROOT CAUSE'},{id:'other'+i,heading:'Buyer details'}]}));
const chunks=reports.flatMap((r,i)=>r.sections.map(s=>({id:s.id,document_id:r.reportId,content:'evidence '+s.id,source_type:'call_score' as const})));
const topics=ids.map((id,i)=>(i?'Trust':'Funds')+' (check current Scoring section '+id+')');
it('routes only exact planned topics to their whole report and falls back on mismatches',()=>{
 const packet=concernPackets(topics,reports,chunks)!;
 const task='Batch position: script 1 of 2. Focus on '+JSON.stringify(topics[0])+'.';
 const review={text:'A proposed scene',citations:[ids[0],'guide']};
 const reversed=reports.map(r=>({...r,sections:[...r.sections].reverse()}));
 const ordered=concernPackets(topics,reversed,chunks)!(task,review)!.context;
 expect(ordered.indexOf('evidence '+ids[0])).toBeGreaterThan(0);
 expect(ordered.indexOf('evidence '+ids[0])).toBeLessThan(ordered.indexOf('evidence other0'));
 expect(packet(task,review)?.context).toContain('evidence other0');
 expect(packet(task,review)?.context).not.toContain('evidence other1');
 expect(packet(task.replace('1 of','2 of'),review)).toBeUndefined();
 expect(packet(task,{...review,citations:['guide']})).toBeUndefined();
 expect(packet(task,{...review,citations:ids})).toBeUndefined();
 expect(packet(task,{...review,text:'Across these calls'})).toBeUndefined();
 expect(concernPackets(topics,reports,chunks.slice(1))).toBeUndefined();
 expect(concernPackets([topics[0],topics[0]],reports,chunks)).toBeUndefined();
 expect(concernPackets([topics[0].replace(ids[0],'abcd')],reports,chunks)).toBeUndefined();
});
it('uses distinct objection-specific advice when the order changes',()=>{
 expect(objectionDirection('',true,topics[1])).toContain('Address trust');
 expect(objectionDirection('',true,topics[0])).toContain('affordability');
 expect(objectionDirection('',true,'Payment uncertainty')).toContain('who pays');
 expect(objectionDirection('',true,'Paperwork burden')).toContain('capacity decision');
});
it('uses the exact scheduler assignment for both drafting and independent review',async()=>{
 const packet=concernPackets(topics,reports,chunks)!;
 const writes:string[]=[],checks:string[]=[],published:string[]=[];
 const result=await writeScriptSeries({
  spec:{count:2,minutes:0},signal:new AbortController().signal,deadline:Date.now()+120000,citedTopics:topics,
  generate:async task=>{
   const p=packet(task)!;
   writes.push(p.section);
   return {text:p.topic+'\n<spoken>'+ (p.section===ids[0]?'Decide when your funds are available.':'How can you check the work?')+'</spoken>\n['+p.section+']',finishReason:'stop'};
  },verify:async (text,signal,task)=>{
   const p=packet(task,{text,citations:ids.filter(id=>text.includes(id))})!;
   checks.push(p.section);
   return {checked:true,grounded:true,unsupported:[]};
  },issues:()=>[],progress:()=>{},onVerified:(n,total,text)=>published.push(text),publish:()=>{},
 });
 expect(writes.sort()).toEqual(ids);
 expect(checks.sort()).toEqual(ids);
 expect(published).toHaveLength(2);
 expect(result.retries).toBe(0);
});

it('limits suggestions to unique phrases and protects citations, structure and length',()=>{
 const raw='Title\n<spoken>\nOne choice. One issue. Try asking when.\n</spoken>\n[original]';
 expect(suggestedClip(raw,[['One issue','One concern']])).toContain('One concern');
 for(const pair of [['One choice',''],['One choice','<spoken>'],['One issue','[other]'],['original','changed'],['Try asking when','Wait'],['Missing term','Check this']]){
  expect(suggestedClip(raw,[pair])).toBeUndefined();
 }
 expect(suggestedClip(raw,[['One issue','issue'],['One issue','new issue']])).toBeUndefined();
});
it('rechecks a suggested correction before delivery without another full draft',async()=>{
 const seen:string[]=[],writes:string[]=[],published:string[]=[];
 const result=await writeScriptSeries({
  spec:{count:2,minutes:0},isolatedClips:true,citedTopics:['a','b'],
  signal:new AbortController().signal,deadline:Date.now()+120000,
  generate:async task=>{writes.push(task);return {finishReason:'stop',text:task.includes('script 1 of')?'Example\n<spoken>\nAlways works.\n</spoken>':'Other\n<spoken>\nTry another way.\n</spoken>'};},
  verify:async text=>{seen.push(text);const ok=!text.includes('Always');return {checked:true,grounded:ok,unsupported:ok?[]:['unsupported guarantee'],replacements:[['Always works','Might help']]};},
  issues:()=>[],progress:()=>{},onVerified:(_,__,text)=>published.push(text),publish:()=>{},
 });
 expect(writes).toHaveLength(2);
 expect(seen).toHaveLength(3);
 expect(seen.at(-1)).toContain('Might help');
 expect(published.join('')).not.toContain('Always works');
 expect(result.verified).toBe(2);
});
it('repairs a remaining issue without redrafting or publishing an intermediate version',async()=>{
 const seen:string[]=[],published:string[]=[];
 const result=await writeScriptSeries({
  spec:{count:2,minutes:0},isolatedClips:true,citedTopics:['first','second'],
  signal:new AbortController().signal,deadline:Date.now()+120000,
  generate:async task=>({finishReason:'stop',text:task.includes('script 1 of')?'Example\n<spoken>Guaranteed results.</spoken>':'Other\n<spoken>Different story.</spoken>'}),
  verify:async text=>{
   seen.push(text);
   const phrase=text.includes('Guaranteed')?['Guaranteed results','Likely results']:text.includes('Likely')?['Likely results','Possible benefits']:undefined;
   return {checked:true,grounded:!phrase,unsupported:phrase?['Unsupported outcome']:[],replacements:[phrase]};
  },
  issues:()=>[],progress:()=>{},publish:text=>published.push(text),
 });
 expect(seen).toHaveLength(4);
 expect(published.join('')).toContain('Possible benefits');
 expect(published.join('')).not.toMatch(/Guaranteed|Likely/);
 expect(result.verified).toBe(2);
});
it('only accepts bounded line edits and recomputes timing before review',()=>{
 const raw='Title\n<spoken>\nTry this.\n</spoken>\n{{spoken_timing}}';
 expect(correctedClip(raw,'[[3,"Try this example."]]')).toContain('3 spoken words');
 for(const bad of ['[]','[[3,"Try this."]]','[[0,"bad"]]','[[2,"bad"]]','[[3,"<spoken>"]]','[[3,"A"],[3,"B"]]','bad'])expect(correctedClip(raw,bad)).toBeUndefined();
});
it('checks the whole corrected clip again and never publishes its rejected version',async()=>{
 const checked:string[]=[],published:string[]=[];
 const result=await writeScriptSeries({
  spec:{count:2,minutes:0},isolatedClips:true,citedTopics:['a','b'],
  signal:new AbortController().signal,deadline:Date.now()+120000,
  generate:async task=>({finishReason:'stop',text:task.startsWith('Correct one')?'[[3,"Consider this option."]]':
   task.includes('script 1 of')?'Example\n<spoken>Unsupported claim.</spoken>':'Other\n<spoken>\nAsk an expert.\n</spoken>'}),
  verify:async text=>{checked.push(text);const ok=!text.includes('Unsupported');return {checked:true,grounded:ok,unsupported:ok?[]:['Remove this claim']};},
  issues:()=>[],progress:()=>{},publish:text=>published.push(text),
 });
 expect(checked).toHaveLength(3);
 expect(checked.at(-1)).toContain('Consider this option.');
 expect(published.join('')).not.toContain('Unsupported');
 expect(result).toMatchObject({verified:2,retries:1});
});
it('repairs a phrase within a paragraph and keeps neighboring citation IDs out of the assignment',async()=>{
 const tasks:string[]=[],checked:string[]=[],published:string[]=[];
 const result=await writeScriptSeries({
  spec:{count:2,minutes:0},isolatedClips:true,citedTopics:topics,
  signal:new AbortController().signal,deadline:Date.now()+120000,
  generate:async task=>{
   tasks.push(task);
   return {finishReason:'stop',text:task.startsWith('Correct one')?'[["guaranteed returns","possible returns"]]':
    task.includes('script 1 of')?'Title A\n<spoken>Think about guaranteed returns today.</spoken>':'Title B\n<spoken>Check this sample.</spoken>'};
  },
  verify:async text=>{checked.push(text);const bad=text.includes('guaranteed');return {checked:true,grounded:!bad,unsupported:bad?['Remove promise']:[]};},
  issues:()=>[],progress:()=>{},publish:text=>published.push(text),
 });
 expect(result.verified).toBe(2);
 expect(tasks).toHaveLength(3);
 expect(tasks[0]).toContain(ids[0]);
 expect(tasks[0]).not.toContain(ids[1]);
 expect(checked.at(-1)).toContain('possible returns');
 expect(published.join('')).not.toContain('guaranteed');
});
it('drops a repeatedly rejected draft without discarding its assignment or review issues',async()=>{
 const tasks:string[]=[],published:string[]=[];
 const result=await writeScriptSeries({
  spec:{count:2,minutes:0},isolatedClips:true,citedTopics:['funds','proof'],
  signal:new AbortController().signal,deadline:Date.now()+120000,
  generate:async task=>{
   tasks.push(task);
   return {finishReason:'stop',text:task.startsWith('Correct one')?'[[3,"Still unsupported."]]':
    task.includes('Start fresh')?'Timing\n<spoken>Investigate fit before committing.</spoken>':
    task.includes('script 1 of')?'Funds\n<spoken>Old assumption.</spoken>':'Proof\n<spoken>Check this sample.</spoken>'};
  },
  verify:async text=>{const bad=/Old assumption|Still unsupported/.test(text);return {checked:true,grounded:!bad,unsupported:bad?['Wrong premise']:[]};},
  issues:()=>[],progress:()=>{},publish:text=>published.push(text),
 });
 expect(result.verified).toBe(2);
 expect(tasks.at(-1)).toContain('Wrong premise');
 expect(tasks.at(-1)).toContain('Focus on "funds"');
 expect(tasks.at(-1)).not.toContain('Still unsupported');
 expect(published.join('')).not.toMatch(/Old assumption|Still unsupported/);
});
it('starts six mapped clips together, verifies independently and saves only ordered, verified copy',async()=>{
 for(const isolatedClips of [true,false]){
  const emitted:number[]=[],ordered:number[]=[],checked:number[]=[];
  let active=0,peak=0;
  const result=await writeScriptSeries({
   spec:{count:7,minutes:0},isolatedClips,citedTopics:Array.from({length:7},(_,i)=>'Topic '+i),
   signal:new AbortController().signal,deadline:Date.now()+120000,
   generate:async task=>{
    const n=Number(/Write only script (\d+)/.exec(task)![1]);
    peak=Math.max(++active,peak);
    await new Promise<void>(r=>setImmediate(r));active--;
    return {text:'Title '+n+'\n<spoken>Question'+n+' response'+n+' action'+n+'</spoken>',finishReason:'stop'};
   },
   verify:async text=>{
    const n=Number(/Question(\d+)/.exec(text)![1]);
    if(n===1)await new Promise<void>(r=>setImmediate(r));
    checked.push(n);return {checked:true,grounded:true,unsupported:[]};
   },
   issues:()=>[],progress:()=>{},onVerified:n=>emitted.push(n),
   publish:text=>ordered.push(Number(/## Script (\d+)/.exec(text)![1])),
  });
  expect(peak).toBe(isolatedClips?6:4);
  expect(result.verified).toBe(7);
  expect(emitted).toEqual(checked);
  expect(emitted[0]).not.toBe(1);
  expect(ordered).toEqual([1,2,3,4,5,6,7]);
 }
});
