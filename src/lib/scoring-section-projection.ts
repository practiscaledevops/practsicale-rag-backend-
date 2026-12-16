import type {SavedScoringSection} from './jobs/saved-scoring-reports';
const heading=(s:SavedScoringSection)=>s.heading.replace(/^[#\s]+/g,'').trim().toUpperCase();
const optional=new Set(['PHASE SCORECARD','ALL FIXES','TOP 3 STRENGTHS']);
const retained=new Set(['QA SUMMARY','ROOT CAUSE','MAIN REASON THE CALL DID NOT CLOSE','TOP 3 PRIORITIES','BUYING JOURNEY','MISSED OPPORTUNITIES','IF I WERE COACHING THIS CONSULTANT TOMORROW','CALL SUMMARY','CALL RESULT','BUYING SIGNALS','BUYING SIGNALS OBSERVED','FINAL BUYER CHECK','PHASE SCORECARD SUMMARY']);
export function projectScoringSections(reports:{sections:SavedScoringSection[]}[],query?:string,latestTask?:string){
 const task=latestTask??query??'',intent=query??task;
 const explicitFull=/\b(full|complete|all|every)\s+(?:(?:call|qa|saved|scoring|report|client|customer)\s+)*(?:reports?|sections?|analysis|breakdowns?|details?|fixes|strengths|concerns?|pain[ -]?points?|objections?|blockers?|themes?)\b|\b(phase|scorecard|scores?|scoring rubric|detailed|audit|verbatim|all fixes|strengths)\b/i.test(task);
 const focused=!!query&&!explicitFull&&/\b(concerns?|pain[ -]?points?|objections?|blockers?|coach(?:ing)?|scripts?|vsl|video)\b|\bnot closing\b/i.test(intent+' '+task);
 const known=(s:SavedScoringSection)=>retained.has(heading(s))||optional.has(heading(s))||/^CALL CONTROL:\s*\d+\s*\/\s*\d+$/.test(heading(s))||/^CALL (?:QUALITY REPORT|COACHING REPORT|ANALYSIS)(?:\b|$)/.test(heading(s));
 const sufficient=(sections:SavedScoringSection[])=>sections.some(s=>/^(?:QA SUMMARY|ROOT CAUSE|MAIN REASON THE CALL DID NOT CLOSE|TOP 3 PRIORITIES)$/.test(heading(s)));
 const safe=focused&&reports.every(report=>report.sections.every(known)&&sufficient(report.sections));
 const included=reports.map(report=>safe?report.sections.filter(s=>!optional.has(heading(s))):report.sections);
 const omitted=new Map<string,{heading:string;sections:number;chars:number}>();let originalSections=0,includedSections=0,originalChars=0,includedChars=0;
 reports.forEach((report,i)=>{originalSections+=report.sections.length;includedSections+=included[i].length;for(const section of report.sections){originalChars+=section.content.length;if(included[i].includes(section))includedChars+=section.content.length;else{const h=heading(section),row=omitted.get(h)??{heading:h,sections:0,chars:0};row.sections++;row.chars+=section.content.length;omitted.set(h,row);}}});
 return{included,coverage:{profile:safe?'focused_concerns_coaching':'full_reports',selectedCalls:reports.length,originalSections,includedSections,omittedSections:originalSections-includedSections,originalChars,includedChars,omittedHeadings:[...omitted.values()],limitation:safe?'Focused whole-section projection: every selected call retains complete available summaries, root-cause/blocker judgments, buying journey, missed opportunities and coaching sections. Phase scorecards, all-fixes lists and strengths are omitted only for this focused task. Do not claim exhaustive full-report analysis or cite omitted sections. QA judgments are source-reported interpretations, not independently verified buyer beliefs or causes.':'Complete saved report sections supplied; no task projection applied.'}};
}
