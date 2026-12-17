import {splitSourceBrief} from './source-brief';
import {isObjectionBrief,OBJECTION_TASK,priorObjectionBrief} from './objection-writing';
import {isCallDeliverableContinuation,isAnswerRefinement} from './request-plan';
import {isSelectedPayrollCoverage} from './connectors/selected-payroll-intent';
import {requestedDeliverable,latestCallCount} from './request-plan';
import {parseCallReviewFilter} from './call-review';
import {createHmac,timingSafeEqual,createHash} from 'node:crypto';
import {z} from 'zod';import type {ScopeFilters} from './auth/scope';import {routingIntentText} from './routing-intent';
const filter=z.object({isReview:z.boolean(),latest:z.boolean().optional(),latestCount:z.number().int().min(1).max(25).optional(),verifiedTimesOnly:z.boolean().optional(),byScoringDay:z.boolean().optional(),dateBasis:z.enum(['outcome']).optional(),date:z.string().max(10).optional(),dateFrom:z.string().max(10).optional(),dateTo:z.string().max(10).optional(),consultants:z.array(z.string().max(120)).max(25).optional(),practiceType:z.string().max(100).optional(),ticketCategory:z.enum(['low_ticket','high_ticket','both']).optional(),crmStatus:z.enum(['closed','not_closed','pending','disqualified']).optional(),originalOutcome:z.enum(['FOLLOW_UP','CLOSED','LOST']).optional(),closingCountOnly:z.boolean().optional()}).strict();
const payload=z.object({v:z.literal(1),org:z.string(),key:z.string(),scope:z.string(),actor:z.string().nullable(),ids:z.array(z.string().uuid()).min(1).max(25),filter,origin:z.object({requestHash:z.string().regex(/^[a-f0-9]{64}$/),createdAt:z.string().max(64).optional()}).nullable(),selectedAt:z.number().int(),expiresAt:z.number().int()}).strict();
export type CallSelectionReference=z.infer<typeof payload>;
export type CallSelectionBinding={orgId:string;keyId:string;scope:ScopeFilters;actor?:string|null;secret:string};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const scopeHash=(s:ScopeFilters)=>hash(JSON.stringify([...[s.sourceTypes,s.dataSourceIds,s.collectionIds].map(a=>[...a].sort())]));
const actorHash=(a?:string|null)=>a?hash(a.trim().toLowerCase()):null;
const key=(b:CallSelectionBinding)=>createHmac('sha256',b.secret).update('practiscale:call-selection-reference:v1').digest();
export function issueCallSelectionReference(b:CallSelectionBinding,ids:string[],originalFilter:unknown,now=Date.now(),origin?:{content:string;createdAt?:string}):string{if(!b.secret)throw Error('Call reference signing unavailable');const data=payload.parse({v:1,org:b.orgId,key:b.keyId,scope:scopeHash(b.scope),actor:actorHash(b.actor),ids,filter:originalFilter,origin:origin?{requestHash:hash(origin.content.trim().replace(/\s+/g,' ')),...(origin.createdAt?{createdAt:origin.createdAt}:{})}:null,selectedAt:now,expiresAt:now+7*86400000});if(new Set(data.ids).size!==data.ids.length)throw Error('Unique call membership required');const encoded=Buffer.from(JSON.stringify(data)).toString('base64url');return encoded+'.'+createHmac('sha256',key(b)).update(encoded).digest('base64url');}
export function readCallSelectionReference(token:string,b:CallSelectionBinding,now=Date.now()):CallSelectionReference{try{if(!b.secret||token.length>8192)throw Error();const parts=token.split('.');if(parts.length!==2)throw Error();const expected=createHmac('sha256',key(b)).update(parts[0]).digest(),actual=Buffer.from(parts[1],'base64url');if(expected.length!==actual.length||!timingSafeEqual(expected,actual))throw Error();const data=payload.parse(JSON.parse(Buffer.from(parts[0],'base64url').toString()));if(data.org!==b.orgId||data.key!==b.keyId||data.scope!==scopeHash(b.scope)||data.actor!==actorHash(b.actor)||data.selectedAt>now+60000||data.expiresAt<=now||data.expiresAt-data.selectedAt!==7*86400000||new Set(data.ids).size!==data.ids.length)throw Error();return data;}catch{throw Error('The saved call selection is invalid, expired or outside the current identity/scope. Select the calls again; no latest-call substitution was made.');}}
function selectionScopeIntent(task:string){
 task=splitSourceBrief(task).task;
 if(isObjectionBrief(task))return OBJECTION_TASK;
 let q=routingIntentText(task).replace(/\b(?:no|not|never|without)\s+(?:(?:a|the|any)\s+)?(?:new|fresh|latest|current|different)\s+(?:calls?|data|records?|cohort|source|corpus)(?:\s+filter)?\b/gi,'');
 const plannedFuture=['coaching','writing','build'].includes(requestedDeliverable(task))&&/\bnext\s+(?:week|month)\b/i.test(q)&&/\b(?:plan|actions?|coaching|practice|role.play|training|review)\b/i.test(q)&&!/\b(?:calls?|records?|data|cohort)\s+(?:from|in|during|dated)\s+next\s+(?:week|month)\b|\bnext\s+(?:week|month)(?:'s)?\s+(?:calls?|records?|data|cohort)\b/i.test(q);
 if(plannedFuture)q=q.replace(/\bnext\s+(?:week|month)\b/gi,'');
 if(requestedDeliverable(task)==='writing')q=q.replace(/\b(?:for|aimed at|targeting)\s+(?:the\s+)?(?:home[- ]?care|home[- ]?health|assisted[- ]?living|nemt)\s+(?:owners?|audience|viewers?)\b/gi,'');
 return q;
}
/** A reference to the immediately preceding deliverable may transform the
 * selected evidence. Never cross a topic change or trust assistant facts. */
export function transformsSelectedAnswer(task:string,history:readonly {role:string;content:string}[]):boolean{
 const linked=(q:string)=>/\b(?:turn|convert|transform|make|adapt|rewrite|rework|translate|summari[sz]e|shorten|expand|polish|use|based on|from)\s+(?:the\s+)?(?:that|this|it|these|those|above|previous|same|your (?:answer|analysis|findings))\b|\b(?:isko|is ko|isi ko|isi se|inhi se)\b/i.test(q);
 const other=/\b(?:payroll|ghl|crm|fresh|new calls?|different|reselect|instead|switch|ignore|unrelated|another topic|only (?:this|my) (?:file|text))\b/i;
 const q=selectionScopeIntent(task);
 if(!linked(q)||other.test(q)||parseCallReviewFilter(q).latest)return false;
 const users=history.filter(t=>t.role==='user').slice(-12);
 if(users.at(-1)?.content.trim()===task.trim())users.pop();
 for(const turn of users.reverse()){
  const prior=selectionScopeIntent(turn.content);
  if(isSelectedPayrollCoverage(turn.content))continue;
  if(other.test(prior))return false;
  if(isObjectionBrief(turn.content))continue;
  if(continuesCallSelection(turn.content)||parseCallReviewFilter(prior).latest)return true;
  if(!linked(prior)&&!isAnswerRefinement(prior)&&!isCallDeliverableContinuation(prior))return false;
 }
 return false;
}
const sameCalls=/\b(?:same|those|these|previous|above|selected)\s+(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten|do|teen)\s+)?calls?\b/i;
export function requestedSelectionSize(task:string){
 const number=sameCalls.exec(selectionScopeIntent(task))?.[1];
 return number?latestCallCount('latest '+number+' calls'):undefined;
}
export function continuesCallSelection(task:string):boolean{const q=selectionScopeIntent(task);if(parseCallReviewFilter(q).latest)return false;if(/\b(?:fresh|refresh|new calls?|different calls?|latest again|latest calls? again|reselect|select again|payroll|ghl|crm)\b|\b(?:instead|change|switch)\b[^.!?\n]{0,80}\b(?:source|niche|consultant|team|ticket|period|calls?)\b/i.test(q))return false;return sameCalls.test(q);}
export function callSelectionFiltersChanged(task:string,original:CallSelectionReference['filter']):boolean{const q=selectionScopeIntent(task);const own=parseCallReviewFilter(q);if(/\b(?:calls?|records?|data|cohort)\s+(?:from|in|during|dated)\s+next\s+(?:week|month)\b|\bnext\s+(?:week|month)(?:'s)?\s+(?:calls?|records?|data|cohort)\b/i.test(q))return true;if(own.latest)return true;return(['date','dateFrom','dateTo','practiceType','ticketCategory','crmStatus','originalOutcome','consultants'] as const).some(field=>own[field]!==undefined&&JSON.stringify(own[field])!==JSON.stringify(original[field]));}

/** A failed newer selection is a barrier too. Only USER intent is inspected;
 * assistant outputs and source facts never establish membership or success. */
export function hasCurrentCallSelectionLineage(reference:CallSelectionReference,history:readonly {role:string;content:string;createdAt?:string}[]):boolean{
 if(!reference.origin)return false;
 const users=history.filter(turn=>turn.role==='user').slice(-200);
 const matches=users.flatMap((turn,index)=>hash(turn.content.trim().replace(/\s+/g,' '))===reference.origin!.requestHash&&(!reference.origin!.createdAt||Date.parse(turn.createdAt??'')===Date.parse(reference.origin!.createdAt))?[index]:[]);
 // Duplicate identical requests without a unique signed turn timestamp cannot
 // be rebound to the newest occurrence; require an explicit fresh selection.
 if(matches.length!==1)return false;
 for(let i=matches[0]+1;i<users.length;i++){
  const turn=users[i];
  // A verbatim reminder of the signed source after a brief is not a new search.
  if(i===matches[0]+2&&priorObjectionBrief(turn.content,users.slice(matches[0],i+1))===users[i-1].content)continue;
  const q=selectionScopeIntent(turn.content);
  const requested=requestedSelectionSize(turn.content);
  if(requested!==undefined&&requested!==reference.ids.length)return false;
  if(parseCallReviewFilter(q).latest||callSelectionFiltersChanged(turn.content,reference.filter)||(!isSelectedPayrollCoverage(turn.content)&&/\b(?:refresh|reselect|new calls?|different calls?|latest again|payroll|ghl|crm)\b/i.test(q)))return false;
 }
 return true;
}
