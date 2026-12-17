import type {RetrievedChunk} from './retrieval';
import type {SelectedSavedScoringReport} from './latest-scoring-evidence';
import {buildContext} from './prompts';

type Section=Pick<RetrievedChunk,'id'|'content'|'source_type'|'document_id'>;
const words=(text:string)=>new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)??[]);
const supplementary=/^(?:PHASE SCORECARD|ALL FIXES|TOP 3 STRENGTHS|TOP 3 PRIORITIES|IF I WERE COACHING THIS CONSULTANT TOMORROW)$/i;
const core=/^(?:QA SUMMARY|ROOT CAUSE|MAIN REASON THE CALL DID NOT CLOSE|CALL SUMMARY|MISSED OPPORTUNITIES)$/i;
const clean=(s:string)=>s.replace(/^#+\s*/,'').trim();

/** A writer needs all calls' buyer evidence, not every internal coaching
 * exercise. Retain whole sections, including unknown headings, and surface
 * additional QA sections by term rarity in this selection. No new source
 * reads, scoring, or invented citation IDs. Verification always gets the
 * original evidence, and incomplete mappings fall back to it for drafting. */
function mappedReports(reports:SelectedSavedScoringReport[],chunks:Section[]){
  if(!reports.length||new Set(reports.map(r=>r.reportId)).size!==reports.length)return;
  const byId=new Map(chunks.map(c=>[c.id,c]));
  if(byId.size!==chunks.length)return;
  const sections=reports.flatMap(r=>r.sections);
  if(new Set(sections.map(s=>s.id)).size!==chunks.length||sections.length!==chunks.length)return;
  for(const report of reports){
    if(!report.sections.some(s=>core.test(clean(s.heading))))return;
    for(const {id} of report.sections){
      const c=byId.get(id);
      if(!c||c.document_id!==report.reportId||c.source_type!=='call_score'||!c.content.trim())return;
    }
  }
  return {byId,sections};
}

/** A rewrite may already have a cited outline in this thread. Reuse
 * headings as editorial topics only, never the earlier answer as evidence.
 * A signed selection and a fresh complete report map are prerequisites. */
export function citedConcernTopics(brief:string,count:number,history:readonly {role:string;content:string}[],reports:SelectedSavedScoringReport[],chunks:Section[]){
 if(count<2||!/\b(?:identified|above|earlier|previously|those|these|rewrite)\b/i.test(brief)||
    /\b(?:rank\w*|top|least|most (?:frequent|common|repetitive)|frequency|prevalence|statistics|instead|different (?:topics|concerns)|prioriti[sz]\w*)\b/i.test(brief))return;
 const mapped=mappedReports(reports,chunks);
 if(!mapped)return;
 for(const turn of history.slice(-4).reverse()){
  if(turn.role!=='assistant')continue;
  const lines=turn.content.split(/\r?\n/).filter(line=>/^\s*(?:[-*•]|\d+[.)])\s+/.test(line));
  if(!lines.length)continue;
  if(lines.length<count||!lines.some(l=>/\b(?:buyers?|prospects?|client|concerns?|objections?|said|asked)\b/i.test(l)))return;
  const topics=new Map<string,string>();
  for(const line of lines){
   const label=line.replace(/^\s*\*\s+/, '- ').replace(/\*/g,'').match(/^\s*(?:[-•]|\d+[.)])\s+([\p{L}\p{N}][\p{L}\p{N} ,/'’()-]{2,70})\s*[:—–]\s+/u)?.[1]?.trim();
   const ids=[...line.matchAll(/\[([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\]/gi)].map(m=>m[1]);
   if(!label||!ids.length||ids.some(id=>!mapped.byId.has(id)))return;
   const key=label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
   if(!topics.has(key))topics.set(key,label+' (check current Scoring section '+ids[0]+')');
  }
  if(topics.size>=count)return [...topics.values()].slice(0,count);
  return;
 }
}

/** The agenda contains buyer themes, never publishable claims. Give the
 * planner the relevant whole findings from every selected report without
 * repeated sales training, skill drills or writing templates. Reuse is local
 * to the signed selection. Writers and reviewers still see their own evidence. */
export function agendaEvidence(reports:SelectedSavedScoringReport[],chunks:Section[]){
 const mapped=mappedReports(reports,chunks);
 if(!mapped)return;
 return reports.map((report,i)=>{
  const findings=report.sections.filter(s=>core.test(clean(s.heading))||/buyer|objection|concern|pain point|decision|customer|prospect/i.test(s.heading));
  return 'Call '+(i+1)+'\n'+findings.map(s=>s.heading+'\n'+mapped.byId.get(s.id)!.content).join('\n');
 }).join('\n\n');
}

/** Each worker has its own angle and still receives all source restrictions. */
export function objectionDirection(instruction:string,referrals:boolean){
 const index=Number(/Write only script (\d+) of/.exec(instruction)?.[1]??1)-1;
 const angles=[
 'Distinguish two possible blockers with a decision question. Use an example of service fit where relevant.',
 'Show one example of what to inspect. Close by naming the specific evidence to request.',
 'Use a concrete hypothetical contrast. End with a practical check the viewer can do.',
 'Walk through a decision using a follow-up example. Close with a specific choice the viewer controls.',
 ];
 return [
  'This topic is an editorial choice from earlier cited concerns. Do not rank by prevalence. Follow the original brief and source framework. Use a short title without numbering.',
  'In plain spoken language address ONE concern. Use a verbatim buyer phrase only if present in the assigned Scoring section. Otherwise paraphrase openly without quote marks. Cite that exact section in internal notes. Never combine details of different buyers or assume this viewer has their circumstances.',
  'Validate why it matters. Make the practical cost of waiting concrete and conditional, using that same report. Identify what would resolve the barrier. Separate ability to pay from payment date, and trust from service scope where applicable.',
  (referrals?'Demonstrate the relevant referral step':'Show the relevant verified process')+' with a simple example. Include actual support or clarify the contractual boundary explicitly. For trust, show how to verify the work against a sample or written scope without promising access, results or terms. Explain what changes for the buyer and give one matching next step. Avoid generic offers to contact a consultant. Focus on one relevant step instead of repeating the whole process in every script unless the brief requires it.',
  'Suggested delivery if compatible with the brief: '+angles[index%angles.length],
  'Put supporting IDs, source qualifications and concise framework notes outside the recording. Do not skip required sections. Use everyday spoken language and one clear action. Refer to people respectfully. Avoid stock transitions, artificial deadlines and duplicating the CTA.',
 ].join(' ');
}

export function writingEvidence(reports:SelectedSavedScoringReport[],chunks:Section[]){
  const mapped=mappedReports(reports,chunks);
  if(!mapped)return;
  const {byId,sections}=mapped;
  const extra=sections.filter(s=>supplementary.test(clean(s.heading))).map(s=>({id:s.id,terms:words(byId.get(s.id)!.content)}));
  if(!extra.length)return;
  const freq=new Map<string,number>();
  for(const row of extra)for(const term of row.terms)freq.set(term,(freq.get(term)??0)+1);
  return (topic:string)=>{
    const terms=words(topic);
    const rank=extra.map(row=>{
      let weight=0;
      for(const t of terms)if(row.terms.has(t))weight+=Math.log((extra.length+1)/(1+freq.get(t)!));
      return {id:row.id,weight};
    }).filter(r=>r.weight>0).sort((a,b)=>b.weight-a.weight);
    const selected=new Set(rank.slice(0,Math.max(2,Math.ceil(reports.length/3))).map(r=>r.id));
    const bodies=reports.map((report,i)=>{
      const retained=report.sections.filter(s=>!supplementary.test(clean(s.heading))||selected.has(s.id));
      return 'CALL '+(i+1)+' '+JSON.stringify(report.selectedCall)+'\nSAVED QA FIELDS '+JSON.stringify(report.metadata)+'\n'+
        buildContext(retained.map(s=>byId.get(s.id)!));
    });
    return 'Selected whole QA sections from all '+reports.length+' calls. Additional scorecards and coaching exercises are filtered for the assigned topic. Do not infer absence, frequency or full coverage. Never quote proposed dialogue as buyer speech.\n'+bodies.join('\n\n');
  };
}
