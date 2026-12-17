import {it,expect} from 'vitest';
import {concernPackets,objectionDirection} from '@/lib/script-evidence';
import {writeScriptSeries} from '@/lib/script-series';
const ids=['a','b'].map(a=>a.repeat(8)+'-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
const reports=ids.map((id,i)=>({reportId:'r'+i,callId:'c'+i,selectedCall:{number:i},metadata:{},sections:[{id,heading:'ROOT CAUSE'},{id:'other'+i,heading:'Buyer details'}]}));
const chunks=reports.flatMap((r,i)=>r.sections.map(s=>({id:s.id,document_id:r.reportId,content:'evidence '+s.id,source_type:'call_score' as const})));
const topics=ids.map((id,i)=>(i?'Trust':'Funds')+' (check current Scoring section '+id+')');
it('routes only exact planned topics to their whole report and falls back on mismatches',()=>{
 const packet=concernPackets(topics,reports,chunks)!;
 const task='Batch position: script 1 of 2. Focus on '+JSON.stringify(topics[0])+'.';
 const review={text:'A proposed scene',citations:[ids[0],'guide']};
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
