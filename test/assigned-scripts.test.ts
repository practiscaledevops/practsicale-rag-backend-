import {it,expect,vi} from 'vitest';
import {listedScriptAssignments} from '@/lib/assigned-scripts';
import {writeScriptSeries,type SeriesInput} from '@/lib/script-series';
import {referencedScript} from '@/lib/referenced-script';
import {issueCallSelectionReference,readCallSelectionReference,hasCurrentCallSelectionLineage,transformsSelectedAnswer} from '@/lib/call-selection-reference';
const brief="Write VSL scripts from these objections. For every objection, provide:\n**A. Identification**\n**B. Strategy**\n**C. VSL script**\n**D. Creative direction**\n**E. Quality check**\nObjections:\n• Price: too high\n• Trust: unknown consultant\n• Clarity: vague\n• Capacity: too much paperwork\n• Decision: speak to advisor";
const items=listedScriptAssignments(brief)!;
const draft=(i:number)=>({text:'Item '+i+'\n### A. Identification\nQA source\n### B. Strategy\nInternal\n### C. VSL script\nOpening '+i+'. Closing '+i+'.\n### D. Creative direction\nRecording\n### E. Quality check\nNotes',finishReason:'stop'});
const numberOf=(t:string)=>Number(/entry (\d+) of/.exec(t)?.[1]);
function setup(){
 const controller=new AbortController(),published:string[]=[];
 const input:SeriesInput={assignments:items,signal:controller.signal,spec:{count:5,minutes:0},deadline:Date.now()+200000,progress:vi.fn(),
  issues:()=>[],generate:async task=>draft(numberOf(task)),
  verify:async()=>({checked:true,grounded:true,unsupported:[]}),publish:text=>published.push(text)};
 return {input,published,controller};
}
it('separates the supplied agenda from proof and respects single and timed formats',()=>{
 expect(items).toHaveLength(5);
 expect(items[0].sections[2]).toBe('VSL script');
 for(const s of [brief.replace('every','one'),brief.replace('• Trust:', 'Trust:'),'10 minute videos. '+brief,brief.replace('C. VSL script','C. Story'),brief.replace('D.','C.')])
  expect(listedScriptAssignments(s)).toBeUndefined();
});
it('publishes in order, retries only a failed item and retains the right spoken text for edits',async()=>{
 const {input,published}=setup();const calls=[0,0,0,0,0,0];let active=0,peak=0;
 input.generate=async t=>{
  const n=numberOf(t);calls[n]++;active++;peak=Math.max(peak,active);
  if(n===1)await new Promise(r=>setImmediate(r));
  active--;
  if(n===3&&calls[n]===1)throw new DOMException('timeout','TimeoutError');
  if(n===5&&calls[n]===1)return {...draft(n),finishReason:'length'};
  return draft(n);
 };
 input.verify=async t=>({checked:true,grounded:!t.includes('Item 2')||calls[2]>1,unsupported:[]});
 expect(await writeScriptSeries(input)).toMatchObject({verified:5,retries:3,words:[4,4,4,4,4]});
 expect(calls).toEqual([0,1,2,2,1,2]);expect(peak).toBeGreaterThan(1);expect(peak).toBeLessThanOrEqual(4);
 expect(published.map(t=>t.trim().slice(0,11))).toEqual([1,2,3,4,5].map(i=>'## Script '+i));
 const history=[{role:'assistant',content:published.join('')}];
 for(const q of ['Quote first sentence of the third script','Rewrite only the hook of VSL #3','Edit script 3'])
   expect(referencedScript(q,history)?.spoken).toBe('Opening 3. Closing 3.');
 expect(referencedScript('Edit the third script and the fourth script',history)).toBeNull();
});
it('does not release unchecked, wrong-format, fabricated or rejected entries',async()=>{
 const {input,published}=setup();
 const live=vi.fn();input.onVerified=live;
 input.generate=async t=>numberOf(t)===2?{text:'bad text',finishReason:'stop'}:draft(numberOf(t));
 input.issues=t=>t.includes('Item 1')?['bad citation']:[];
 input.verify=async t=>t.includes('Item 3')?null:{checked:true,grounded:true,unsupported:t.includes('Item 4')?['bad quote']:[]};
 expect((await writeScriptSeries(input)).verified).toBe(1);
 expect(live.mock.calls).toEqual([[5,5,published[0]]]);
 expect(published.join('')).not.toMatch(/Item [1-4]|bad text/);
 expect(published.join('')).toContain('1, 2, 3, 4');
});
it('honors stop before releasing an in-flight answer',async()=>{
 const {input,controller,published}=setup();
 const live=vi.fn();input.onVerified=live;
 input.verify=async()=>{controller.abort();return {checked:true,grounded:true,unsupported:[]}};
 await expect(writeScriptSeries(input)).rejects.toThrow();expect(published).toEqual([]);expect(live).not.toHaveBeenCalled();
});
it('shows the next verified entry during a slow first review and saves the exact originals in agenda order',async()=>{
 const {input,published}=setup();
 let release!:()=>void;
 const waiting=new Promise<void>(resolve=>{release=resolve});
 const live=new Map<number,string>();
 input.generate=async task=>{
   const n=numberOf(task),entry=draft(n);
   if(n===2)entry.text=entry.text.replace('### A. Identification','**A. Identification**');
   return entry;
 };
 input.verify=async text=>{
   if(text.includes('Item 1'))await waiting;
   return {checked:true,grounded:true,unsupported:[]};
 };
 input.onVerified=(number,total,text)=>{
   expect(total).toBe(5);
   expect(live.has(number)).toBe(false);
   live.set(number,text);
   if(number===2){expect(published).toHaveLength(0);release();}
 };
 const result=await writeScriptSeries(input);
 expect(result.retries).toBe(0);
 expect([...live.keys()].indexOf(2)).toBeLessThan([...live.keys()].indexOf(1));
 expect(published.join('')).toBe([1,2,3,4,5].map(i=>live.get(i)).join('\n\n'));
});
it('allows later edits after a reminder but blocks any subsequent independent selection',()=>{
 const b={orgId:'a',keyId:'b',secret:'test',scope:{sourceTypes:[],dataSourceIds:[],collectionIds:[]}};
 const original='Analyze latest 1 Home Care call and identify concerns.';
 const ref=readCallSelectionReference(issueCallSelectionReference(b,['a566b9c7-c009-4954-b83a-41f59c68fe32'],{isReview:true,latest:true,latestCount:1},Date.now(),{content:original}),b);
 const turns=[original,brief,'You have already given me those objections, after this: '+original].map(content=>({role:'user',content}));
 expect(hasCurrentCallSelectionLineage(ref,turns)).toBe(true);
 expect(hasCurrentCallSelectionLineage(ref,[...turns,{role:'user',content:'Review the latest 7 low ticket calls.'}])).toBe(false);
 expect(transformsSelectedAnswer('Turn those into an email',turns.slice(0,2))).toBe(true);
});

it('uses the delivery contract when earlier examples and later self-review have their own letters',()=>{
 const master='## 2. Handling framework\n### A. Start\n### B. Qualify\n### C. Listen\n### D. Isolate\n### E. Reframe\n### F. Review\n### G. Close\n## 11. OUTPUT FORMAT\n'+brief.replace('Objections:', '## 12. Quality control\n### A. Check for filler\nObjections:');
 expect(listedScriptAssignments(master)).toEqual(items);
});

it('checks the final numbered script against the user task without the raw writer transport format',async()=>{
 const {input}=setup();const checked:string[]=[];
 input.verify=async(text,signal,review)=>{
  expect(text).toMatch(/^## Script [1-5] — /);
  expect(review).not.toContain('without numbering');
  expect(review).toContain('numbered Script heading');
  checked.push(review);return {checked:true,grounded:true,unsupported:[]};
 };
 const result=await writeScriptSeries(input);
 expect(result.verified).toBe(5);
 expect(result.retries).toBe(0);
 expect(checked.join(' ')).toContain('Capacity: too much paperwork');
});
