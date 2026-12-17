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
