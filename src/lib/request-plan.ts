import {normalizeTicketLinks} from './call-filter-intent';
import {scriptWorkload} from './script-workload';
import {routingIntentText} from '@/lib/routing-intent';
import {needsExhaustiveAnalysis} from '@/lib/exhaustive-analysis';
/** The requested deliverable and the source selection are separate decisions.
 * No provider calls, database reads or historical assistant claims enter this plan. */
export type Deliverable='writing'|'coaching'|'analysis'|'report'|'build'|'general';
export function requestedDeliverable(query:string):Deliverable {
 const q=routingIntentText(query).split('Follow-up requested:').at(-1)??routingIntentText(query);
 if(/^\s*(?:please\s+)?(?:create|generate|write|build)\s+(?:(?:a|the|full|complete|daily|weekly|monthly)\s+){0,4}(?:call|calls|payroll|sales)\s+report\b/i.test(q))return 'report';
 if(/\b(?:build|create|develop|design)\s+(?:(?:a|an|the|our|full|complete|new|sales|team)\s+){0,4}(?:training|course|curriculum|sop|workflow|reporting system)\b/i.test(q))return 'build';
 // A request for a set of new video scripts is a writing task even without
 // the verb "write". Keep lookup, analysis and quotation requests separate.
 if(/^(?:please\s+)?(?:give|make|send|prepare|build|produce|develop)\s+(?:me\s+)?(?:\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:\d+[ -]min(?:ute)?s?|youtube|video|complete|distinct|separate|full|different|ad|sales)\s+)*scripts?\b(?!\s+(?:from|in|by|ideas?|outlines?|examples?)\b)/i.test(q.trim()))return 'writing';
 if(/\bscripts?\b/i.test(q)&&scriptWorkload(q)&&!/\b(?:find|search|retrieve|quote|saved scripts?|existing scripts?|script library|from (?:our|the) library)\b/i.test(q))return 'writing';
 const artifact=/\b(scripts?|vsl|videos?|emails?|posts?|copy|headlines?|captions?|newsletters?|ads?|landing page|campaign)\b/i;
 const writing=/\b(write|draft|rewrite|compose|develop|produce|create|generate|ready.to.record|spoken script|minimum deliverable|script ready|likho|likh do|bana(?:o|do))\b/i;
 // Critiquing an existing script is analysis; asking for a finished one is writing.
 if(artifact.test(q)&&(writing.test(q)||/\b(?:turn|convert|transform)\b[^.!?\n]{0,200}\binto\b[^.!?\n]{0,100}\b(?:scripts?|vsl|videos?|emails?|posts?|copy|headlines?|captions?|newsletters?|ads?|landing page|campaign)\b/i.test(q))&&!/^(?:please\s+)?(?:analy[sz]e|review|critique|score)\s+(?:this|my|the|our)\s+(?:script|email|post)\b/i.test(q.trim()))return 'writing';
 if(/\b(coach(?:ing)?|improve|recommend(?:ations?)?|advi[cs]e|guidelines?|suggest(?:ions?)?|best practices?|tips|feedback|how to|action plan|what should)\b/i.test(q))return 'coaching';
 if(/\b(calls?|transcripts?|scorecards?|scoring reports?)\b/i.test(q)&&/\b(concerns?|objections?|blockers?|themes?|pain[ -]?points?)\b/i.test(q)&&/\b(extract|identify|take out|pull out|find|summari[sz]e|list|show|give|what (?:are|were))\b/i.test(q))return 'analysis';
 if(/\b(consolidated|consolidate|combined|combine)\b[^.!?\n]{0,100}\b(concerns?|pain[ -]?points?|objections?|blockers?)\b|\b(concerns?|pain[ -]?points?)\b[^.!?\n]{0,120}\b(?:calls?|niche)\b/i.test(q))return 'analysis';
 if(/\b(review|critique|analy[sz]e|analysis|why|diagnos(?:e|is)|compare|comparison|explain|root cause)\b/i.test(q))return 'analysis';
 if(/\b(playbooks?|frameworks?|principles?|methods?|techniques?)\b/i.test(q))return 'analysis';
 if(/\b(earnings?|earned|salary|salaries|commissions?|payroll|fines?|bonuses)\b/i.test(q))return 'report';
 if(/\b(calls?|closings?|closed|sales|earnings?|payroll|salary|show.rate|attendance|fines?|appointments?|setters?|consultants?|closers?|people|teams?|bonuses|pay rules?|contacts?|opportunities?)\b/i.test(q) && /\b(how many|how much|total|count|rate|number|amount|show|list|share|fetch|give|get|tell|what|who|when|which|top|best|highest|current)\b/i.test(q))return 'report';
 return 'general';
}
const numbers:Record<string,number>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,do:2,teen:3};
export function latestCallCount(query:string):number|undefined {
 const q=normalizeTicketLinks(routingIntentText(query));
 const m=/\b(?:last|latest|newest|most recent|recent|aakhri|akhri)(?=\s|\d)\s*(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten|do|teen)\s+)?((?:[a-z][a-z-]*\s+){0,8})calls?\b/i.exec(q);
 if(!m||!m[1]&&/^(?:eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred|several|few|many|all)\b/i.test(m[2])||/\b(?:days?|weeks?|months?|years?|hours?|minutes?|yesterday|today|consultants?|closers?)\b/i.test(m[2]))return undefined;
 return m[1]?(numbers[m[1].toLowerCase()]??Number(m[1])):1;
}
export function unresolvedLatestCallIntent(query:string):boolean {
 const q=routingIntentText(query);
 return /\b(?:latest|newest|most recent|recent|last|aakhri|akhri)\b[^.!?\n]{0,140}\bcalls?\b/i.test(q)&& !/\b(?:last|recent)\s+(?:\d+\s+)?(?:days?|weeks?|months?|years?|hours?|minutes?)\b/i.test(q)&&latestCallCount(q)===undefined;
}
export function includeUnknownCallTimes(query:string):boolean {return /\b(?:include|including|keep|with)\s+(?:all\s+)?(?:unknown|missing|unverified)[ -](?:recording[ -])?times?\b|\b(?:exact|absolute)\s+(?:global|entire[ -]library)\s+latest\b/i.test(query);}
/** Persist choices in the answer so they survive reloads and normal chat saving. */
export function clarificationWithOptions(question:string,options:readonly string[]):string {
 const safe=[...new Set(options.map(o=>o.replace(/[\r\n\x60]/g,' ').trim()).filter(Boolean))].slice(0,8);
 return safe.length?question+'\n\n'+String.fromCharCode(96).repeat(3)+'options\n'+safe.join('\n')+'\n'+String.fromCharCode(96).repeat(3):question;
}
export function latestSelectionChoices(query:string){return [
 'Use the latest '+(latestCallCount(query)??1)+' calls with verified recording times only',
 '[input] Choose consultant, dates or call IDs',
 ];}
export interface CompanyRequestPlan {
 deliverable:Deliverable;
 exactSelection:boolean;
 latestCount?:number;
 clarification?:string;
 sourcePolicy:string;
}
export function planCompanyRequest(query:string,history:readonly {role:string;content:string}[]=[]):CompanyRequestPlan {
 query=routingIntentText(query);
 const deliverable=requestedDeliverable(query),latestCount=latestCallCount(query);
 let clarification:string|undefined;
 const ambiguousConsultants=/\b(?:last|latest|newest|aakhri|akhri)\s+(?:\d+|two|three|do|teen)\s+(?:consultants?|closers?)\b/i.test(query);
 const priorUsers=history.filter(t=>t.role==='user'&&t.content.trim()!==query.trim());
 if(ambiguousConsultants)clarification='Do you mean the latest two calls across all consultants, or calls from two specific consultants? If specific consultants, give me their names. I will keep your requested script or analysis.';
 else if(unresolvedLatestCallIntent(query))clarification='Which recent calls should I use? Give a call count and optionally a consultant, ticket type or period. I will preserve your analysis and writing brief.';
 else if(latestCount!==undefined&&latestCount<1)clarification='How many calls should I use? Please give a positive count.';
 else if(latestCount!==undefined&&/\bmy\s+(?:last|latest|newest|most recent)\b/i.test(query)&&!/\b(?:by|from|for consultant|with consultant)\s+(?!the\b|a\b|our\b|video\b|script\b)[a-z]{2,}/i.test(query))clarification='Which consultant’s calls should I analyze, or do you mean the company-wide call library? I have kept the requested call count and your analysis/video deliverables.';
 else if(latestCount===undefined&&/\b(?:those|these|that|same|above)\s+calls?\b/i.test(query)&&!priorUsers.some(t=>/\b(calls?|transcripts?|closings?|consultants?)\b/i.test(t.content)))
  clarification='Which calls should I use? You can give a consultant or client name, a period, or say “the latest two calls.” I will use those records for your requested output.';
 if(clarification&&/\b(batao|chahiye|aakhri|akhri|kaun|kons[ae])\b/i.test(query))clarification=ambiguousConsultants?'Aap sab consultants ki latest do calls chahte hain, ya do khaas consultants ki calls? Agar khaas consultants hain to unke naam bata dein. Script ya analysis ki request yaad rahegi.':'Kaunsi calls use karun? Consultant/client ka naam, period, ya “latest two calls” bata dein.';
 if(clarification)clarification=clarificationWithOptions(clarification,ambiguousConsultants?['Latest two calls across all consultants','[input] Name the consultants']:latestCount!==undefined&&latestCount<1?['Use latest 5 calls','Use latest 30 calls','[input] Enter a call count']:['Company-wide calls','All high-ticket consultant calls','All low-ticket consultant calls','[input] Consultant name or period']);
 return {deliverable,latestCount,exactSelection:latestCount!==undefined,clarification,
  sourcePolicy:'Payroll: sales, earnings, teams, setters, show-ups, attendance and fines. Call Scoring: call records, scores and transcripts. Playbooks: company guidance and writing standards. CRM: CRM state only when requested. Preserve scope across follow-ups; never substitute company-wide totals or another source after lookup failure.'};
}

/** A short answer to a clarification changes that slot, not the original task.
 * Assistant text identifies the question being answered; it never supplies facts. */
export function resolveCallClarificationReply(query:string,history:readonly {role:string;content:string}[]):string {
 query=typeof query==='string'?query:'';
 const turns:{role:string;content:string}[]=(Array.isArray(history)?history:[]).filter(t=>!!t&&typeof t.role==='string'&&typeof t.content==='string');if(turns.at(-1)?.role==='user'&&turns.at(-1)?.content.trim()===query.trim())turns.pop();
 const question=[...turns].reverse().find(t=>t.role==='assistant')?.content??'';
 let originIndex=-1;for(let i=turns.length-1;i>=0;i--)if(turns[i].role==='user'&&latestCallCount(turns[i].content)!==undefined){originIndex=i;break;}
 let original=turns[originIndex]?.content;
 if(original)for(let i=originIndex+1;i<turns.length;i++){
  const previous=turns[i-1];
  if(turns[i].role==='user'&&previous?.role==='assistant'&&/which consultant|whose calls|company.wide call library|how many[\s\S]{0,100}calls?/i.test(previous.content))original=resolveCallClarificationReply(turns[i].content,[{role:'user',content:original},{role:'assistant',content:previous.content}]);
 }
 if(!original)return query;
 if(/exact requested set|exact latest|verified recording times only/i.test(question)&&/^use the latest \d+ calls with verified recording times only[.! ]*$/i.test(query)){
  const n=Number(query.match(/\d+/)![0]);
  return original.replace(/\b(last|latest|newest|most recent)\s+\d+\s+/i,(_m,p)=>p+' '+n+' ')+'\nSelection policy: verified recording times only; exclude calls without verified recording times.';
 }
 const countAnswer=/^\s*(?:(?:use|only|just|sirf)\s+)?(\d{1,6}|one|two|three|four|five|six|seven|eight|nine|ten|do|teen)\s*(?:calls?)?[.! ]*$/i.exec(query);
 if(countAnswer&&/how many[\s\S]{0,100}calls?|recent calls[\s\S]{0,80}(?:use|between)|call count/i.test(question)){
  const n=numbers[countAnswer[1].toLowerCase()]??Number(countAnswer[1]);if(n<1)return query;
  return original.replace(/\b(last|latest|newest|most recent|aakhri|akhri)\s+(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|do|teen)\s+)?((?:(?:not.closed|non.closed|unclosed|closed|closing|won|high.ticket|low.ticket|ht|lt|consultant|sales)\s+)*calls?)\b/i,(_m,prefix,subject)=>prefix+' '+n+' '+subject);
 }
 if(/which consultant|whose calls|company.wide call library/i.test(question)&&/\bmy\b/i.test(original)){
  if(/^(?:all|company[ -]wide|our company|company library)(?:\s+calls?)?[.! ]*$/i.test(query))return original.replace(/\bmy\b/gi,'the company-wide');
  if(/^(?:(?:all|the)\s+)?(?:consultants?\s+(?:ht|lt)|(?:high[ -]ticket|low[ -]ticket|ht|lt)(?:\s+consultant)?(?:\s+calls)?)$/i.test(query)||/^all (?:high|low)[ -]ticket consultant calls$/i.test(query))return original.replace(/\bmy\b/gi,/\b(?:ht|high[ -]ticket)\b/i.test(query)?'the company-wide high-ticket':'the company-wide low-ticket');
  // A custom answer can replace the selection while retaining the original
  // deliverable. Requiring a recognized pending clarification plus an explicit
  // call scope prevents unrelated later requests inheriting the old task.
  if(/\b(?:calls?|transcripts?)\b/i.test(query)&&/\b(?:use|analy[sz]e|select|all|every|by|from|on|between)\b/i.test(query)){
   const brief=original.replace(/\bmy\s+(?:last|latest|newest|most recent|aakhri|akhri)\s+(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|do|teen)\s+)?(?:[a-z][a-z-]*\s+){0,8}calls?\b/gi,'the selected calls');
   return brief+'\nCall selection supplied by the user (replaces earlier selection): '+query;
  }
  if(/^[a-z][a-z .'-]{1,70}[.! ]*$/i.test(query)&&!/^\s*(yes|no|okay|thanks|write|create|draft|explain|show|tell|give|build|generate|stop|cancel)\b/i.test(query))return original.replace(/\bmy\b/gi,query.trim().replace(/[.!]+$/,'')+"'s");
 }
 return query;
}

/** Large call-grounded deliverables use saved tasks; ordinary writing stays in chat. */
export function needsCallResearchJob(query:string,allowNewSeries=true):boolean {
 query=routingIntentText(query);
 const positive=query.replace(/\b(?:do not|don't|never)\s+(?:analy[sz]e|audit|classify|investigate)\b[^.!?\n]*/gi,'');
 if(needsExhaustiveAnalysis(query)||(/\baudit\b/i.test(query)&&!['writing','coaching','build'].includes(requestedDeliverable(query))))return false;
 return ['writing','coaching','analysis','build'].includes(requestedDeliverable(query))&&/\b(calls?|transcripts?)\b/i.test(positive)
  && ((latestCallCount(positive)??0)>10||(allowNewSeries&&!!latestCallCount(positive)&&!!scriptWorkload(positive))||/\b(?:all|every|entire|whole|hundreds? of|thousands? of)\s+(?:(?!calls?\b|transcripts?\b)[a-z][a-z-]*\s+){0,6}(?:calls?|transcripts?|call (?:library|corpus|database))\b/i.test(positive));
}

/** Narrow implicit deliverables that can continue an active call-analysis task. */
/** Short editing directives describe how to present the previous answer.
 * Only consume known format/language/length terms. New subjects, time periods
 * and source switches must pass through the full request planner. */
export function isAnswerRefinement(query:string):boolean {
 const task=routingIntentText(query).trim().toLowerCase();
 if(!task||task.length>240||!/\b(shorter|shorten|short|concise|simpler|simplify|brief|summari[sz]e|rewrite|rephrase|translate|bullets?|table|english|urdu|top\s+(?:\d+|three|five)|words?|points?|mukhtasar|chota)\b/.test(task))return false;
 const words=task.match(/[\p{L}\p{N}]+/gu)??[];
 const vocabulary=new Set(('please just only and in a the as of to for that it this these those same your last previous answer reply list findings them concerns client pain points point blockers objections key main most important themes insights keep present put show give me make write shorter shorten short concise simpler simplify brief summarize summarise rewrite rephrase translate format into table bullets bullet plain simple easy english roman urdu top first one two three four five ten under within no more than max maximum words word sentences lines sentence line now sirf mein main karo kero batao likho isko isay mukhtasar chota kr do').split(' '));
 return words.length>0&&words.every(word=>vocabulary.has(word)||/^\d{1,4}$/.test(word));
}

export function isCallDeliverableContinuation(query:string):boolean{

 const q=routingIntentText(query);
 if(/\b(?:consolidated|consolidate|combined|combine)\b[^.!?\n]{0,120}\b(?:concerns?|pain[ -]?points?|objections?|blockers?)\b/i.test(q))return true;
 return /^(?:please\s+)?(?:generate|write|create|produce|give|make|send|prepare|develop)(?:\s+me)?\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:\d+[ -]min(?:ute)?s?|complete|distinct|separate|full|youtube|video|ad|sales)\s+)*scripts?\b/i.test(q)
   && !/\b(?:about|instead|different|from (?!these|those|the same)|of (?!\d|five|ten)|for (?!\d|five|ten)|on (?!those|these)|topic|hiring|campaign|library|playbook|ideas?|outlines?)\b/i.test(q);
}
