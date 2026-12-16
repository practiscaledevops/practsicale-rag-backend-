import {z} from 'zod';
import {digest} from './historical/schema';
import {stableEvidenceJson} from './stable-evidence';
import type {RawConcern} from './semantic-concerns';
import {isJobStoppedError} from './job-stop-error';
export const savedGroupingProposalSchema=z.object({groups:z.array(z.object({existingId:z.string().nullable(),label:z.string().min(1).max(120),meaning:z.string().min(1).max(320),memberIds:z.array(z.string()).min(1).max(32)})).max(32)});
type Proposal=z.infer<typeof savedGroupingProposalSchema>;
type Group={id:string;label:string;meaning:string;memberIds:string[];verified:boolean};
export type SavedGroupingState={version:1;batchSize:32;fingerprint:string;cursor:number;groups:Group[];fallbackIds:string[];receipts:{start:number;members:number;verified:number;fallback:number;warning?:string}[];pending?:{ids:string[];stage:'classify'|'verify';classificationAttempts:number;verificationAttempts:number;proposal?:Proposal};timings:{phase:string;ms:number;outcome:string}[]};
export const savedJudgmentId=(r:RawConcern)=>'qa_'+digest(stableEvidenceJson([r.category,r.reason])).slice(0,20);
export function savedGroupingVerificationSchema(ids:string[]){if(!ids.length||ids.length>32||new Set(ids).size!==ids.length)throw Error('Invalid saved report judgment IDs');return z.object({accepted:z.boolean(),rejectedMemberIds:z.array(z.enum(ids as[string,...string[]])).max(32),issues:z.array(z.string()).max(8)});}
/** Group source QA reasons, not transcripts. One existing primary judgment per call. */
export async function savedGroupingStep(raw:RawConcern[],previous:SavedGroupingState|undefined,deps:{beforeProvider:()=>Promise<void>;save:(s:SavedGroupingState)=>Promise<void>;classify:(v:unknown)=>Promise<unknown>;verify:(v:unknown,ids:string[])=>Promise<unknown>}){
 const fingerprint=digest(stableEvidenceJson(raw));const state:SavedGroupingState=previous?structuredClone(previous):{version:1,batchSize:32,fingerprint,cursor:0,groups:[],fallbackIds:[],receipts:[],timings:[]};
 if(state.version!==1||state.batchSize!==32||state.fingerprint!==fingerprint)throw Error('Saved report grouping evidence changed');
 const batch=raw.slice(state.cursor,state.cursor+32),ids=batch.map(savedJudgmentId);if(!ids.length)return state;
 if(state.pending&&stableEvidenceJson(state.pending.ids)!==stableEvidenceJson(ids))throw Error('Saved grouping checkpoint batch changed');
 const byId=new Map(batch.map(r=>[savedJudgmentId(r),r]));
 // Use short per-batch references for the model. Every persisted proposal
 // and every verification still uses stable, source-derived identities.
 const refs=new Map(ids.map((id,i)=>[String(i+1),id]));
 const brief=batch.map(r=>({id:savedJudgmentId(r),sourceHeading:r.category,sourceJudgment:r.reason.length<=4000?r.reason:null,omittedOversizedJudgment:r.reason.length>4000}));
 const tokens=new Set(batch.flatMap(r=>(r.reason.toLowerCase().match(/[a-z]{4,}/g)??[])));
 const candidates=[...state.groups].filter(g=>g.verified).sort((a,b)=>[...tokens].filter(t=>(b.label+' '+b.meaning).toLowerCase().includes(t)).length-[...tokens].filter(t=>(a.label+' '+a.meaning).toLowerCase().includes(t)).length||a.id.localeCompare(b.id)).slice(0,32);
 const finish=async(proposal:Proposal|null,accepted:Set<string>,warning?:string)=>{
  for(const p of proposal?.groups??[]){if(!p.memberIds.every(id=>accepted.has(id)))continue;const existing=p.existingId?state.groups.find(g=>g.id===p.existingId):null;const g=existing??{id:'group_'+digest(stableEvidenceJson([p.label,p.meaning,state.cursor,p.memberIds])).slice(0,20),label:p.label,meaning:p.meaning,memberIds:[],verified:true};g.memberIds=[...new Set([...g.memberIds,...p.memberIds])];if(!existing)state.groups.push(g);}
  const fallback=ids.filter(id=>!accepted.has(id));for(const id of fallback){const row=byId.get(id)!;state.groups.push({id:'separate_'+id,label:row.reason.length<=180?row.reason:row.category+' — separate source judgment '+id,meaning:row.reason,memberIds:[id],verified:false});state.fallbackIds.push(id);}
  const persisted=state.groups.flatMap(g=>g.memberIds);const expected=raw.slice(0,state.cursor+ids.length).map(savedJudgmentId);if(persisted.length!==expected.length||new Set(persisted).size!==expected.length||expected.some(id=>!persisted.includes(id)))throw Error('Saved QA grouping lost or duplicated source memberships');
  state.receipts.push({start:state.cursor,members:ids.length,verified:accepted.size,fallback:fallback.length,...(warning?{warning}:{})});state.cursor+=ids.length;delete state.pending;await deps.save(state);return state;
 };
 state.pending??={ids,stage:'classify',classificationAttempts:0,verificationAttempts:0};
 if(state.pending.stage==='classify'){
  if(state.pending.classificationAttempts>=2)return finish(null,new Set(),'Classification uncertain after two bounded attempts; source judgments retained separately.');
  await deps.beforeProvider();state.pending.classificationAttempts++;await deps.save(state);const start=Date.now();
  try{const proposal=savedGroupingProposalSchema.parse(await deps.classify({sourceRole:'Existing Scoring app judgments; not independently verified client facts',judgments:brief.map((row,i)=>({...row,id:String(i+1)})),canonicalCandidates:candidates.map(({id,label,meaning})=>({id,label,meaning}))}));for(const group of proposal.groups){
   group.memberIds=group.memberIds.map(value=>refs.get(value)??value);
  }
  const members=proposal.groups.flatMap(g=>g.memberIds);if(members.length!==ids.length||new Set(members).size!==ids.length||members.some(id=>!ids.includes(id))||proposal.groups.some(g=>g.existingId&&!candidates.some(c=>c.id===g.existingId)))throw Error('Invalid complete source-judgment membership');state.pending.proposal=proposal;state.pending.stage='verify';state.timings.push({phase:'classification',ms:Date.now()-start,outcome:'completed'});await deps.save(state);}catch(error){if(isJobStoppedError(error))throw error;state.timings.push({phase:'classification',ms:Date.now()-start,outcome:'unavailable_or_invalid'});await deps.save(state);if(state.pending.classificationAttempts<2)return state;return finish(null,new Set(),'Classification unavailable or invalid; no source judgments dropped.');}
 }
 if(state.pending.verificationAttempts>=2)return finish(null,new Set(),'Verification uncertain after two bounded attempts; source judgments retained separately.');
 await deps.beforeProvider();state.pending.verificationAttempts++;await deps.save(state);const start=Date.now();
 try{const p=state.pending.proposal!;const v=savedGroupingVerificationSchema(ids).parse(await deps.verify({judgments:brief,proposal:p,existingDefinitions:candidates.map(({id,label,meaning})=>({id,label,meaning}))},ids));state.timings.push({phase:'verification',ms:Date.now()-start,outcome:'completed'});const rejected=new Set(v.rejectedMemberIds);for(const id of ids)if(byId.get(id)!.reason.length>4000)rejected.add(id);for(const g of p.groups)if(g.memberIds.some(id=>rejected.has(id)))g.memberIds.forEach(id=>rejected.add(id));const accepted=new Set((v.accepted||v.rejectedMemberIds.length)?ids.filter(id=>!rejected.has(id)):[]);return finish(p,accepted,v.issues.join('; ')||undefined);}catch(error){if(isJobStoppedError(error))throw error;state.timings.push({phase:'verification',ms:Date.now()-start,outcome:'unavailable_or_invalid'});await deps.save(state);if(state.pending.verificationAttempts<2)return state;return finish(null,new Set(),'Verification unavailable; source judgments retained separately.');}
}
export function savedGroupedJudgments(raw:RawConcern[],state:SavedGroupingState|undefined,denominator:number){
 const source=new Map(raw.map(r=>[savedJudgmentId(r),r]));
 const groups=(state?.groups??raw.map(r=>({id:savedJudgmentId(r),label:r.category,meaning:r.reason,memberIds:[savedJudgmentId(r)],verified:false}))).map(g=>{const rows=g.memberIds.map(id=>source.get(id));if(rows.some(r=>!r))throw Error('Saved source group references unknown judgment');const callIds=[...new Set(rows.flatMap(r=>r!.callIds))],sourceCategories=[...new Set(rows.map(r=>r!.category))];const findingRole=sourceCategories.length!==1?'mixed_source_judgment':sourceCategories[0]==='Source-reported closing blocker'?'source_reported_closing_blocker':sourceCategories[0]==='Source QA root-cause judgment'?'source_qa_root_cause_judgment':sourceCategories[0]==='Source QA coaching priority'?'source_qa_priority':'unknown_source_judgment';return{...g,sourceCategories,findingRole,count:callIds.length,denominator,callIds,evidence:rows.flatMap(r=>r!.evidence).slice(0,2)};}).sort((a,b)=>b.count-a.count||a.id.localeCompare(b.id));
 return {groups,coverage:{rawJudgments:raw.length,processedJudgments:state?.cursor??0,verifiedJudgments:state?state.cursor-state.fallbackIds.length:0,separateFallbackJudgments:state?.fallbackIds.length??raw.length,complete:raw.length===0||!!state&&state.cursor===raw.length},definition:'Frequency counts distinct selected call IDs assigned to existing source QA judgments. Semantic mapping is an independently reviewed interpretation of saved Scoring reports, not new transcript analysis or objective causation.'};
}

/** A role is a subset of source members, not an all-or-nothing property of a semantic group. */
export function savedJudgmentRoleViews(raw:RawConcern[],state:SavedGroupingState|undefined,selectedDenominator:number){
 const source=new Map(raw.map(r=>[savedJudgmentId(r),r])),combined=savedGroupedJudgments(raw,state,selectedDenominator);
 const category='Source-reported closing blocker';
 const roleCallIds=[...new Set(raw.filter(r=>r.category===category).flatMap(r=>r.callIds))];
 const groups=combined.groups.flatMap(group=>{
  const sourceMemberIds=group.memberIds.filter(id=>source.get(id)?.category===category);
  if(!sourceMemberIds.length)return [];
  const rows=sourceMemberIds.map(id=>source.get(id)!),callIds=[...new Set(rows.flatMap(r=>r.callIds))];
  return[{...group,canonicalGroupId:group.id,sourceMemberIds,combinedQaCount:group.count,combinedSourceCategories:group.sourceCategories,sourceCategories:[category],findingRole:'source_reported_closing_blocker',count:callIds.length,denominator:selectedDenominator,selectedDenominator,roleDenominator:roleCallIds.length,percentageOfSelected:selectedDenominator?100*callIds.length/selectedDenominator:null,percentageOfRole:roleCallIds.length?100*callIds.length/roleCallIds.length:null,callIds,evidence:rows.flatMap(r=>r.evidence).slice(0,2)}];
 }).sort((a,b)=>b.count-a.count||a.id.localeCompare(b.id));
 const included=[...new Set(groups.flatMap(g=>g.callIds))];
 if(state?.cursor===raw.length&&included.length!==roleCallIds.length)throw Error('Source role view lost closing-blocker memberships');
 return{closingBlockers:{sourceCategory:category,selectedDenominator,roleDenominator:roleCallIds.length,retainedRoleCalls:included.length,groups,definition:'Each canonical group is filtered to MAINREASON/source-reported-closing-blocker members before counting distinct call IDs. Mixed groups retain those members. Other source roles remain only in combined QA counts. Source headings and judgments do not establish verified buyer beliefs or objective causation.'}};
}
