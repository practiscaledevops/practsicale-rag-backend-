import type { SupabaseClient } from '@supabase/supabase-js';
import { describeFilter, fetchCallsByFilter, parseCallReviewFilter, type ScorecardRow } from '@/lib/call-review';
import { needsSynthesis } from '@/lib/response-guidance';

// These fine-grained businesses are often stored under Other. Search source text,
// never silently interpret them as a broad Payroll taxonomy or a consultant name.
const NICHES: Record<string, string[]> = {
 'Behavioral health': ['behavioral health','behavioural health','mental health','psychology','psychologist','psychiatry','psychiatrist','counselor','counsellor','clinical social worker','marriage and family therapist','marriage & family therapist'],
 'DME': ['dme','durable medical equipment'],
 'Pharmacy': ['pharmacy','pharmacies','pharmacist'],
 'Physical therapy': ['physical therapy','physical therapist','physiotherapy'],
 'Recovery / substance use': ['sober living','recovery residence','recovery housing','substance use disorder','substance abuse','addiction treatment'],
};
const normalize=(s:string)=>s.toLowerCase().replace(/[-\s]+/g,' ');
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const contains=(s:string,term:string)=>new RegExp('\\b'+escape(term)+'\\b','i').test(normalize(s));
export function requestedNiches(query:string):string[]{
 return Object.keys(NICHES).filter(label=>NICHES[label].some(term=>contains(query,term)));
}
export function isNicheCallLookup(query:string):boolean {
 return /\b(calls?|transcripts?)\b/i.test(query) && /\b(share|list|show|find|give|fetch|provide|retrieve|pull)\b/i.test(query)
  && requestedNiches(query).length>0 && !needsSynthesis(query) && !/\b(payroll|ghl|crm)\b/i.test(query);
}
const cell=(v:unknown)=>String(v??'Unknown').replace(/[\r\n]/g,' ').replace(/\|/g,'\\|');
export async function nicheCallReport(db:SupabaseClient,orgId:string,query:string,timeZone:string,signal:AbortSignal):Promise<string>{
 const labels=requestedNiches(query);
 if(!labels.length)throw Error('No supported niche requested');
 const parsed=parseCallReviewFilter(query,{timeZone});
 // A niche list contains capitalized businesses, not consultant name filters.
 const filter={isReview:true,date:parsed.date,dateFrom:parsed.dateFrom,dateTo:parsed.dateTo};
 const roster=await fetchCallsByFilter(db,orgId,filter,{maxCalls:0,maxTokens:0,metadataOnly:true,timeZone,signal});
 if(roster.complete!==true || !roster.documentIds || !roster.scorecardByDocument)throw Error('Complete call inventory unavailable');
 const cards=roster.scorecardByDocument;
 const hits=new Map<string,{card:ScorecardRow;labels:Set<string>;excerpt:string}>();
 // Only static vocabulary enters PostgREST syntax. Candidate ids already have
 // the authorized org and occurrence-date filters; every chunk page repeats org.
 const terms=[...new Set(labels.flatMap(label=>NICHES[label]))];
 const readBatch=async(ids:string[])=>{
  for(let offset=0;;offset+=500){
   signal.throwIfAborted();
   const {data,error}=await db.from('chunks').select('id,document_id,content')
    .eq('org_id',orgId).eq('source_type','transcript').in('document_id',ids)
    .textSearch('fts',terms.map(term=>'('+(term.match(/[a-z0-9]+/gi)??[]).join(' & ')+')').join(' | '),{type:'raw',config:'english'})
    .order('id',{ascending:true}).range(offset,offset+499).abortSignal(signal);
   if(error)throw Error('Niche source-text lookup incomplete');
   for(const row of data??[]){
    const card=cards.get(row.document_id);if(!card)continue;
    const matched=labels.filter(label=>NICHES[label].some(term=>contains(row.content,term)));
    if(!matched.length)continue;
    const firstTerm=terms.find(term=>contains(row.content,term))!;
    const text=normalize(row.content),start=Math.max(0,text.indexOf(firstTerm)-65);
    const entry=hits.get(row.document_id)??{card,labels:new Set<string>(),excerpt:(start?'…':'')+text.slice(start,start+230)+'…'};
    matched.forEach(label=>entry.labels.add(label));hits.set(row.document_id,entry);
   }
   if((data?.length??0)<500)break;
  }
 };
 // Independent id batches run three at a time; pages within a batch stay sequential.
 for(let i=0;i<roster.documentIds.length;i+=300){
  const batches=[];for(let j=i;j<Math.min(i+300,roster.documentIds.length);j+=100)batches.push(roster.documentIds.slice(j,j+100));
  await Promise.all(batches.map(readBatch));
 }
 const list=[...hits.values()].sort((a,b)=>b.card.date.localeCompare(a.card.date)||a.card.prospect.localeCompare(b.card.prospect));
 return [
  '**Niche call lookup — '+describeFilter(filter)+'**',
  'Checked '+roster.documentIds.length+' dated call records in the authorized Brain roster. Found '+list.length+' call records whose saved transcript or scorecard text mentions the requested niches. No paid model or GHL lookup was used.',
  'These are **text mentions, not verified prospect niche classifications**: a consultant may discuss a referral partner or another business. Coarse scoring categories such as Other do not establish the exact niche. Repeated calls are separate records.',
  '', '| Requested niche | Calls with matching text |','|---|---:|',
  ...labels.map(label=>'| '+label+' | '+list.filter(r=>r.labels.has(label)).length+' |'),
   '', ...(list.length?['| Call date | Consultant | Prospect | Scoring category | Mentioned niche | Source excerpt |','|---|---|---|---|---|---|',
   ...list.map(({card,labels,excerpt})=>'| '+[card.date,card.consultant,card.prospect,card.practice,[...labels].join('; '),excerpt].map(cell).join(' | ')+' |')]:['No text matches were found for these terms in the saved calls for this period. This does not establish that the scoring app has no such businesses.']),
  '', 'Scope: saved Call Scoring transcripts and scorecards in the Brain, by recorded call date. Missing dates, missing transcript text, unrecognized synonyms and unsynchronized calls can leave gaps. This is a source-text lookup, not a full semantic classification of every business. Verified '+new Date().toISOString()+'.',
 ].join('\n');
}
