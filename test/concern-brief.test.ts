import {it,expect} from 'vitest';
import {concernBrief,concernFormat,reviseConcernList} from '@/lib/concern-brief';
import type {ScorecardRow} from '@/lib/call-review';
import type {RetrievedChunk} from '@/lib/retrieval';

const ids=Array.from({length:4},(_,i)=>'abcdef0'+i+'-1234-4123-8123-123456789abc');
const cards=ids.map((_,i)=>({startedAt:'2026-11-2'+i+'T19:20:30Z',date:'2026-11-2'+(i+1),practice:'Home Care',closingType:'High Ticket'} as ScorecardRow));
const reports=ids.map((id,i)=>({reportId:'r'+i,callId:'c'+i,metadata:{phase_scores:{one:3}},selectedCall:{...cards[i]},sections:[{id,heading:'QA SUMMARY'}]}));
const chunks=ids.map((id,i)=>({id,source_type:'call_score',document_id:'r'+i,content:'Full concern with qualifier '+i} as RetrievedChunk));
const input={reports,chunks,cards,pinned:true,zone:'Asia/Karachi',task:'A consolidated list of client concerns and pain points',basis:'Saved QA',projection:{},note:'Selection caveat'};
it('distinguishes the requested bullet count and citations from per-call analysis',()=>{
 const task='Analyze last 10 calls. Give exactly six distinct supported buyer concerns as six labeled bullets, each with its Scoring citation.';
 expect(concernBrief({...input,task})).toBeDefined();
 expect(concernFormat(task)).toContain('exactly 6 independent bullets');
 expect(concernFormat('Last 10 calls, 3 concerns')).toContain('exactly 3 independent bullets');
 expect(concernBrief({...input,task:task+' Include each call.'})).toBeUndefined();
});
it('binds each temporary reference to the report section and shows local dates even when the cards are unordered',()=>{
 const b=concernBrief({...input,chunks:[...chunks].reverse()})!;
 expect(b.scope).toContain('Same 4 high-ticket Home Care calls · 2026-11-21 to 2026-11-24');
 expect(b.context).toContain('Selection caveat');
 ids.forEach((id,i)=>{
  expect(b.context).toContain('[S'+(i+1)+'] QA SUMMARY\nFull concern with qualifier '+i);
  expect(b.expand('[S'+(i+1)+']')).toBe('['+id+']');
 });
 expect(b.expand('[S5] [S0] [S2](url)')).toBe('[S5] [S0] [S2](url)');
});
it('does not narrow a request for counts, times, detailed analysis or another format',()=>{
 for(const task of ['every concern','top 3 only','how many?','call dates','show examples','compare calls','write scripts','in Urdu'])expect(concernBrief({...input,task})).toBeUndefined();
});
it('falls back to full handling if records are missing, duplicated or uncertain',()=>{
 expect(concernBrief({...input,chunks:chunks.slice(1)})).toBeUndefined();
 expect(concernBrief({...input,chunks:[...chunks,chunks[0]]})).toBeUndefined();
 expect(concernBrief({...input,cards:cards.map(c=>({...c,startedAt:null}))})).toBeUndefined();
 expect(concernBrief({...input,chunks:chunks.map(c=>({...c,document_id:'r1'}))})).toBeUndefined();
});
it('only proposes removing a single exact, independent bullet for a new verifier pass',()=>{
 const lines=ids.map((id,i)=>'- Booking concern '+i+' ['+id+']');
 const t=lines.join('\n');
 expect(reviseConcernList(t,[lines[0]])).toBe(lines.slice(1).join('\n'));
 expect(reviseConcernList(t,['Booking concern'])).toBeUndefined();
 expect(reviseConcernList(t,[lines[1],lines[2]])).toBeUndefined();
 expect(reviseConcernList(t.replace('Booking concern 1','This other concern'),[lines[0]])).toBeUndefined();
 expect(reviseConcernList(lines.slice(0,3).join('\n'),[lines[0]])).toBeUndefined();
});
