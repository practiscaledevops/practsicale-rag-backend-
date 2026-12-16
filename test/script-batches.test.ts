import {it,expect,vi} from 'vitest';
import {scriptWorkload} from '@/lib/script-workload';
import {advanceSeries,newSeries,seriesProgress} from '@/lib/jobs/script-batches';
import {needsCallResearchJob} from '@/lib/request-plan';
import {JobStoppedError} from '@/lib/jobs/job-stop-error';

const query='From the latest 30 company-wide calls, use saved Call Scoring reports to write 10 distinct YouTube video scripts, 7 minutes each. Include a title and thumbnail text for each.';
it('uses input AND output scale while keeping the two counts separate',()=>{
 expect(scriptWorkload(query)).toEqual({count:10,minutes:7});
 expect(needsCallResearchJob(query.replace('30','3'))).toBe(true);
 expect(needsCallResearchJob('From the latest 2 calls, write 10 YouTube scripts')).toBe(true);
 expect(needsCallResearchJob('Write ten 7 minute scripts without using calls')).toBe(false);
 expect(scriptWorkload('Write 10 video scripts, 7 minutes combined')).toBeNull();
 expect(scriptWorkload('Give me 10 video script ideas')).toBeNull();
 expect(scriptWorkload('Write one video from the last 10 calls')).toBeNull();
 expect(scriptWorkload('Write 10 scripts for 7 minutes each')).toEqual({count:10,minutes:7});
});
function testing(){
 const s=newSeries(scriptWorkload(query)!);
 const counts=Array(11).fill(0),checks=Array(11).fill(0);
 const write=vi.fn(async(task:string,_limit:number,plan:boolean)=>{
  const id=plan?0:Number(/Write only script (\d+) of/.exec(task)![1]);counts[id]++;
  const words=Array.from({length:980},(_,j)=>'sample'+id+'text'+j).join(' ');
  return {text:id?'Title '+id+'\nThumbnail '+id+'\n<spoken>'+words+'</spoken>':Array.from({length:10},(_,idx)=>'New angle '+idx).join('\n'),finishReason:'stop'};
 });
 const check=vi.fn(async(text:string,_assignment:string)=>{
  checks[Number(/## Script (\d+)/.exec(text)![1])]++;
  return {supported:true,issues:[] as string[]};
 });
 const io={write,check,save:async()=>{},enough:(_ms:number)=>true,width:4,halted:()=>false};
 return {s,io,counts,checks};
}
it('resumes a saved series after the time window without rewriting any saved drafts',async()=>{
 const {s,io,counts,checks}=testing();
 io.enough=()=>counts[1]===0;
 expect((await advanceSeries(s,io)).answer).toBeUndefined();
 expect(s.items.filter(i=>i.draft)).toHaveLength(4);
 const resumed=structuredClone(s);
 const r=await advanceSeries(resumed,{...io,enough:()=>true});
 expect(r.answer?.match(/^## Script \d+/gm)).toEqual(Array.from({length:10},(_,i)=>'## Script '+(i+1)));
 expect(counts).toEqual(Array(11).fill(1));
 expect(checks.slice(1)).toEqual(Array(10).fill(1));
 expect(seriesProgress(resumed)).toBe('10 of 10 scripts verified');
});
it('retries only verification after an interruption; never repeats the entire generation',async()=>{
 const {s,io,counts}=testing();
 io.check.mockRejectedValueOnce(Error('timeout'));
 expect((await advanceSeries(s,io)).answer).toBeUndefined();
 expect((await advanceSeries(s,io)).answer).toContain('## Script 10');
 expect(counts).toEqual(Array(11).fill(1));
 expect(io.check).toHaveBeenCalledTimes(11);
});
it('blocks release on repeated factual failure and retries only the affected script',async()=>{
 const {s,io,counts}=testing();
 io.check.mockImplementation(async text=>text.includes('## Script 3 ')?{supported:false,issues:['invented quote']}:{supported:true,issues:[]});
 const r=await advanceSeries(s,io);
 expect(r.error).toContain('9 of 10 scripts verified');expect(r.answer).toBeUndefined();
 expect(counts[3]).toBe(4);expect(counts[1]).toBe(1);
});
it('propagates a user stop instead of retrying it as a model failure',async()=>{
 const {s,io}=testing();io.write.mockRejectedValueOnce(new JobStoppedError());
 await expect(advanceSeries(s,io)).rejects.toThrow(JobStoppedError);
 expect(io.write).toHaveBeenCalledTimes(1);
});

it('checks a fast draft and refills its slot while another writer is still busy',async()=>{
 const {s,io}=testing();
 const write=io.write.getMockImplementation()!;
 let release!:()=>void;
 const gate=new Promise<void>(r=>release=r);
 const saved=new Set<number>();
 let running=0,peak=0,firstDone=false,overlap=false;
 io.save=async()=>{for(const [i,item] of s.items.entries())if(item.draft)saved.add(i+1);};
 io.write.mockImplementation(async(task,limit,plan)=>{
  if(plan)return write(task,limit,plan);
  const i=Number(/Write only script (\d+)/.exec(task)![1]);running++;peak=Math.max(peak,running);
  if(i===1){await gate;firstDone=true;}
  if(i===9){overlap=!firstDone&&s.items.some(item=>item.verified);release();}
  const draft=await write(task,limit,plan);running--;return draft;
 });
 const check=io.check.getMockImplementation()!;
 io.check.mockImplementation(async(text,assignment)=>{
  expect(saved.has(Number(/Script (\d+)/.exec(text)![1]))).toBe(true);
  return check(text,assignment);
 });
 const result=await advanceSeries(s,{...io,width:20,background:true});
 expect(result.answer).toContain('## Script 10');
 expect(peak).toBe(8);
 expect(overlap).toBe(true);
 expect(io.write).toHaveBeenCalledTimes(11);
 expect(io.check).toHaveBeenCalledTimes(10);
});

it('does not dispatch work after losing the reservation checkpoint',async()=>{
 const {s,io}=testing();
 s.agenda=s.items.map((_,i)=>'Angle '+i);
 io.save=async()=>{throw Error('lease lost');};
 await expect(advanceSeries(s,io)).rejects.toThrow('lease lost');
 expect(io.write).not.toHaveBeenCalled();
 expect(io.check).not.toHaveBeenCalled();
});

it('does not overlap commits or explicit-budget generations',async()=>{
 const {s,io}=testing();
 let commits=0,peak=0,providers=0;
 io.save=async()=>{peak=Math.max(++commits,peak);await new Promise(r=>setImmediate(r));commits--;};
 const write=io.write.getMockImplementation()!;
 io.write.mockImplementation(async(...a)=>{
  if(++providers>1)throw Error('explicit budget exceeded');
  const draft=await write(...a);providers--;return draft;
 });
 expect((await advanceSeries(s,{...io,background:true,width:1})).answer).toContain('## Script 10');
 expect(peak).toBe(1);
});

it('repairs just a colliding title and verifies the new title with the unchanged spoken draft',async()=>{
 const {s,io,counts}=testing();
 io.width=1;
 const write=io.write.getMockImplementation()!;
 const check=io.check.getMockImplementation()!;
 let corrected='';
 io.write.mockImplementation(async(...args)=>{
  if(args[0].startsWith('Return ONLY one short original video title')){
   expect(args[0]).toContain('sample2text0');
   return {text:'Second lesson',finishReason:'stop'};
  }
  const generated=await write(...args);
  return {...generated,text:generated.text.replace(/^Title 2\n/,'Title 1\n')};
 });
 io.check.mockImplementation(async(text,...rest)=>{
  if(text.includes('## Script 2 '))corrected=text;
  return check(text,...rest);
 });
 const result=await advanceSeries(s,io);
 expect(corrected).toContain('Second lesson');
 expect(corrected).toContain('sample2text979');
 expect(result.answer).toContain('## Script 2 — Second lesson');
 expect(counts[2]).toBe(1);
 expect(io.check).toHaveBeenCalledTimes(10);
});
