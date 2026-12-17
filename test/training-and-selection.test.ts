import {planPayrollReports} from '../src/lib/connectors/payroll-live';
import {it,expect} from 'vitest';
import {resolveCallTaskContinuity} from '../src/lib/call-task-continuity';
import {sourceBrief} from '../src/lib/source-brief';
import {namedClass,classRefs} from '../src/lib/training-series';
import {fetchPinnedCallSelection} from '../src/lib/pinned-call-selection';

const history=(items:string[])=>items.flatMap(content=>[{role:'user' as const,content},{role:'assistant' as const,content:'Findings'}]);
it('keeps the sales technique in an edit without asking Payroll for totals',()=>{
 const query='Rewrite it in a warmer tone. Keep the process and the sales technique.';
 const prior='Write a short Home Care video script. Use GEN-031 and GRO-001.';
 expect(sourceBrief(query,history([prior])).refs).toEqual(['GEN-031','GRO-001']);
 expect(planPayrollReports(query,'Asia/Karachi')).toBeNull();
 expect(planPayrollReports('Use the sales technique and show total sales this month','Asia/Karachi')?.reports).toContain('performance');
});
const options={referenceDate:'2026-12-17',timeZone:'Asia/Karachi'};
const first='Analyze the last 10 LT calls for Home Care and list the concerns for not closing.';
it('switches practice, then ticket, while carrying the requested sample and task',()=>{
 for(const [prior,turn,expected] of [
  [[first],'Now NEMT','low_ticket'],
  [[first,'Now NEMT'],'HT calls','high_ticket'],
  [[first],'Now do the same for NEMT and HT calls','high_ticket']
 ] as const){
  const next=resolveCallTaskContinuity(turn,history([...prior]),options);
  expect(next).toMatchObject({filter:{practiceType:'NEMT',ticketCategory:expected,latestCount:10},ticketSwap:true,implicitSelection:false});
  expect(next?.query).toContain('concerns');
 }
 expect(resolveCallTaskContinuity('NEMT pricing?',history([first]),options)).toBeNull();
});
it('separates source codes, training attribution and the process video',()=>{
 const text="Write a script using Hormozi’s masterclass and the PractiScale process video for Home Care";
 expect(namedClass(text)).toBe('hormozi');
 expect(sourceBrief(text).process).toBe(true);
 expect(sourceBrief('Rewrite it in three lines',history([text])).prior).toBe(text);
 expect(sourceBrief('Use GEN-031 and GRO-002 for a NEMT script').direct).toEqual(['GEN-031','GRO-002']);
 expect(namedClass('Use the sales masterclass')).toBeUndefined();
});
it('refuses a mixed series or ambiguous author',async()=>{
 const data=['C-002','C-001'].map(ref=>({ref,name:'Sales',source_expert:'Alex Hormozi',status:'active'}));
 const q:any={from:()=>q,select:()=>q,eq:()=>q,ilike:()=>q,limit:()=>q,abortSignal:async()=>({data})};
 expect(await classRefs(q,'org','hormozi')).toEqual(['C-001','C-002']);
 data[0].name='Other';
 expect(await classRefs(q,'org','hormozi')).toEqual([]);
});
it('shares an overlapping read only, with separate card objects and no stored result',async()=>{
 let loads=0;
 const db:any={from:(table:string)=>{
  const q:any={select:()=>q,eq:()=>q,in:()=>q,abortSignal:async()=>{
   if(table==='documents')loads++;
   return {data:table==='documents'?[{org_id:'org',id:'t',source_type:'transcript',data_source_id:'s',metadata:{}}]:[{id:'s',org_id:'org',source_type:'call_score',is_active:true}]};
  }};return q;
 }};
 const read=()=>fetchPinnedCallSelection(db,'org',['t'],{collectionIds:[],sourceTypes:[],dataSourceIds:[]},options.timeZone,new AbortController().signal);
 const [a,b]=await Promise.all([read(),read()]);
 expect(loads).toBe(1);expect(a.scorecard).not.toBe(b.scorecard);
 await read();expect(loads).toBe(2);
});
