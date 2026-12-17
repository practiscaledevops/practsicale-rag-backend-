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
   const item=line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/,'').replace(/^\*{2}(\d+[.)]\s+)/,'**').replace(/^\d+[.)]\s+/,'');
   const heading=item.match(/^\*\*([^*\n]{3,72})\*\*(?:\s*[:—–.])?\s+/u)?.[1]?.replace(/[.:—–]$/,'')
    ??item.replace(/\*/g,'').match(/^([^:—–\n]{3,70})\s*[:—–]\s+/u)?.[1];
   const label=heading?.trim().match(/^[\p{L}\p{N}][\p{L}\p{N} ,/&'’()-]{2,70}$/u)?.[0];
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

/** A cited rewrite is already planned against the reauthorized call set.
 * Route by the scheduler's topic, never by a model-produced citation.
 * Keep every selected section of the assigned report. Any missing mapping,
 * other cited report, or cross-call assertion uses the full review context. */
export function concernPackets(topics: readonly string[],reports:SelectedSavedScoringReport[],chunks:Section[]){
 const mapped=mappedReports(reports,chunks);
 if(!mapped || !topics.length)return;
 const owners=new Map(reports.flatMap((report,i)=>report.sections.map(s=>[s.id,i] as const)));
 const packets=new Map<string,{topic:string;section:string;context:string;ids:Set<string>}>();
 for(const topic of topics){
  const id=topic.match(/\(check current Scoring section ([a-f0-9-]+)\)$/i)?.[1];
  if(!id||packets.has(topic))return;
  const index=owners.get(id);
  if(index===undefined)return;
  const report=reports[index];
  const sections=report.sections.map(s=>mapped.byId.get(s.id)!);
  const context='Single assigned buyer example from call '+(index+1)+' of '+reports.length+'. Only this call supports buyer details. Never infer frequency, comparisons or facts about any other call. Distinguish recorded buyer language from coaching suggestions.\n'
    +JSON.stringify({selectedCall:report.selectedCall,metadata:report.metadata})+'\n'+buildContext(sections);
  packets.set(topic,{topic,section:id,context,ids:new Set(sections.map(s=>s.id))});
 }
 return (task:string,review?:{text:string;citations:string[]})=>{
  // The focus is serialized by advanceSeries. Require both the exact position
  // and exact topic, including the authorized ID, even on repair attempts.
  const match=task.match(/(?:^Batch position: |\nWrite only )script (\d+) of (\d+)\. [^\n]*?Focus on ("[^"\n]+")\./);
  if(!match||Number(match[2])!==topics.length)return;
  const topic=topics[Number(match[1])-1];
  if(!topic||match[3]!==JSON.stringify(topic))return;
  const packet=packets.get(topic)!;
  if(review&&(!review.citations.includes(packet.section)||
     review.citations.some(id=>owners.has(id)&&!packet.ids.has(id))||
     /\b(?:across|frequency|prevalence|most common|majority|(?:all|other|multiple|\d+) (?:buyers|calls|prospects|reports))\b/i.test(review.text)))return;
  return packet;
 };
}

const styles=[
 'Open mid-decision with a concrete choice. End with the one question that separates those paths.',
 'Let the viewer inspect one tangible example. Finish with what to look for in that example.',
 'Contrast two plausible situations. Leave the viewer with a test they can apply immediately.',
 'Open in the buyer’s language, then rehearse one line the viewer could use in a real conversation.',
];

function objectionScene(label:string){
 if(/\b(?:trust|legitimacy|company|research|credibility|verification|proof)\b/i.test(label))
  return 'Address trust directly. Demonstrate how to check one specific detail about the provider or one sample of its work. The viewer decides what would count as proof.';
 if(/\b(?:paperwork|capacity|intake|overwhelm|staffing|workload|administrative)\b/i.test(label))
  return 'Use a hypothetical capacity decision. For example, match one potential referral partner to a service area the team can already cover. No claims that outreach controls volume or solves paperwork.';
 if(/\b(?:payer|private[ -]?pay|medicaid|reimbursement|collections?|payment (?:uncertainty|risk|certainty|security|reliability|concerns?))\b/i.test(label))
  return 'Follow an inquiry to intake. Show the difference between who refers and who pays with a concrete question about accepted payment arrangements. Never assert reimbursement guarantees, billing rules or comparative payer performance. Attribute any payer preference to the buyer in notes, never as a universal premise.';
 if(/\b(?:funds?|money|cash|financ\w*|budget|afford\w*|payment|investment|cost|price)\b/i.test(label))
  return 'Separate a delay in funds from affordability. Make the decision about cash available after operating expenses. Use a practical planning step that costs nothing.';
 if(/\b(?:think\w*|decision|delay|timing|hesita\w*)\b/i.test(label))
  return 'Turn hesitation into one unresolved question. Demonstrate how to ask it in a follow-up meeting and decide what would make the answer useful.';
 return 'Choose a concrete moment unique to this objection and one action the buyer could take there.';
}

/** Give each parallel worker a distinct scene before it drafts. */
export function objectionDirection(instruction:string,referrals:boolean,topic?:string,automaticClip=false){
 if(instruction.startsWith('Correct one rejected draft.'))return 'Patch the numbered draft below. All creative, format, length and evidence requirements apply to the result after the patch. Your response is only a JSON array of line edits. Do not redraft the script.';
 const index=Number(/Write only script (\d+) of/.exec(instruction)?.[1]??1)-1;
 return [
  automaticClip?'When no length is specified by the user or the guide, aim for about 205 spoken words within 170–210. Never compress or omit a worked example to save space. Show one specific example in depth. Keep all required metadata and evidence, using short lines. Include {{spoken_timing}} once in the notes instead of estimating length yourself. Use {{concern_source}} on a line in the notes. The server fills it with the authorized Scoring QA reference and transcript limitation before verification. Do not repeat the buyer story in the notes. Cite the exact process step separately and label any proposed exercise hypothetical in the spoken setup. Example advice is distinct from the documented method. Avoid claims about what the actual company delivers. Never attribute an illustrative scenario to a buyer. Preserve longer requirements. Avoid invented numbers, pricing and client details even as illustrations. Attribute a buyer concern to Scoring in notes only. Separate the documented mechanism from proposed advice.':'',
  'This is one editorial topic from the prior outline. Follow the original brief and framework, never rank by frequency. Use a short title without numbering.',
  'Use only the assigned report for buyer detail. Quote only literal buyer wording from that section. Otherwise paraphrase without quotation marks. Do not mix buyers or assume the viewer has the same circumstances.',
  'Use ordinary spoken language. Acknowledge the concern by showing its consequences. Skip filler like “that’s fair” or “that’s a reasonable concern”. Give one next step the viewer controls. Mention a potential cost of waiting only when the source supports it and label it conditional. Avoid stock openings, generic handoffs, invented deadlines and repeated calls to action.',
  (referrals?'Demonstrate one relevant referral step':'Demonstrate one verified process step')+' with one specific example. Explain exactly what changes for this buyer if the step works. Keep contract terms conditional. No promised results or unsupported contract terms. Put source caveats in the notes unless needed to avoid misleading the viewer.',
  'Use this angle only when supported by the assigned report and brief: '+objectionScene(topic?.split(' (check current')[0]??'')+' '+styles[index%styles.length],
  'Use your own words. Avoid boilerplate about checking written scope, waiting another week or introductions not being referrals. Show the actual distinction when relevant. Never remove a required warning or requested quotation.',
  automaticClip?'Preserve all requested notes and strategy fields. For ordinary production notes use short phrases, not paragraphs. Include one concrete production cue, the proof boundary and an audit. Cite the exact guide sections as Framework: CODE followed by the applied technique and [section ID], and Mechanism: CODE followed by the documented step and [section ID]. Use the actual codes. A unique first eight hex digits in brackets expands to a full ID. Do not repeat headings or sources. Keep notes under 700 characters and strategy under 500, without shortening the spoken script.':
  'Use only a literal quotation or a clear paraphrase. Never turn coaching recommendations into a buyer statement. Keep the notes concise and avoid adding factual claims in the audit. Include all required strategy fields and hooks before <spoken> in under 650 characters. Keep notes after </spoken> under 1000 characters. Cite the assigned Scoring section and the applicable mechanism and framework with exact IDs outside the recording. Keep the audit concise.',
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
