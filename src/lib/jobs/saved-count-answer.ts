import {answerWordLimit} from '@/lib/answer-length';
import type {readCompletedResearch} from './research-followup';

type Snapshot=Awaited<ReturnType<typeof readCompletedResearch>>;
function counts(value:unknown, size:number, allowed:string[]){
 if(!value||typeof value!=='object'||Array.isArray(value))return;
 const entries=Object.entries(value);
 if(!entries.length||entries.some(([k,n])=>!allowed.includes(k)||!Number.isSafeInteger(n)||n<0)||
    entries.reduce((sum,[,n])=>sum+n,0)!==size)return;
 return (key:string)=>Number((value as Record<string,number>)[key]??0);
}

/** Narrow snapshot-only questions. Do not answer a new filter or combined
 * coaching/writing request with marginal totals. The caller already checked
 * this user's access and the source scope of the completed job. */
export function savedCountAnswer(text:string, evidence:Snapshot):string|undefined{
 const fields=(value:unknown)=>value && typeof value==='object' && !Array.isArray(value)?value as Record<string,unknown>:undefined;
 const coverage=fields(evidence.research.coverage),d=fields(fields(evidence.research.statistics)?.department),size=coverage?.selectedCalls;
 if(typeof size!=='number'||!Array.isArray(coverage?.missingReportCallIds))return;
 if(coverage?.basis!=='saved_scoring_reports'||coverage.complete!==true||!Number.isSafeInteger(size)||size<1||
   coverage.reportsRead!==size||d?.reportCount!==size||coverage.missingReportCallIds?.length!==0)return;
 const q=text.toLowerCase().trim().replace(/[,.?!]+/g,' ').replace(/\s+/g,' ').trim();
 const matched=q.match(/^(?:(?:for|from|of|in|among|across)\s+)?(?:those|these|the|that|same|the same|those same|these same)\s+(?:same\s+)?(?:(\d+)\s+)?(?:calls|reports|records)\s+(.+)$/);
 if(!matched||matched[1]&&Number(matched[1])!==size)return;
 const ask=matched[2].replace(/(?: count all outcomes)?(?: just the two counts| give just the two counts| answer in under \d+ words| counts only)?$/,'');
 const tickets=counts(d.ticketClassifications,size,['high_ticket','low_ticket','unclassified','unknown']);
 const status=counts(d.currentCrmStatuses,size,['closed','not_closed','pending','disqualified','unknown']);
 const outcome=counts(d.originalCallOutcomes,size,['FOLLOW_UP','CLOSED','LOST','UNKNOWN','unknown']);
 let answer:string|undefined;
 const ticketQuestion=ask.match(/^(?:how many (?:were |are )?|show (?:the )?)((?:high[ -]ticket|ht)) (?:and|vs|versus) (?:how many )?(?:were |are )?(?:low[ -]ticket|lt)(?: calls| counts)?$/);
 if(tickets&&ticketQuestion){
  answer='High Ticket: **'+tickets('high_ticket')+'**  \nLow Ticket: **'+tickets('low_ticket')+'**';
 }else if(status&&/^how many (?:were |are )?(?:currently )?closed (?:and|vs|versus) (?:how many )?(?:were |are )?not[ -]closed$/.test(ask)){
  answer='Closed: **'+status('closed')+'**  \nNot Closed: **'+status('not_closed')+'**';
 }else if(outcome&&status&&/^how many were originally follow[ -]up (?:and|vs|versus) (?:how many )?(?:are |were )?(?:currently )?closed$/.test(ask)){
  answer='Original Follow Up: **'+outcome('FOLLOW_UP')+'**  \nClosed in the saved snapshot: **'+status('closed')+'**';
 }
 if(answer&&answer.split(/\s+/).length<=(answerWordLimit(text)??Infinity))return answer;
}
