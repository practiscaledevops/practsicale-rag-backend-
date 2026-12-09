import {buildHistoricalReports,outcome,type CallAnalysis} from './historical/report';

const normalized=(value:string)=>value.trim().toLowerCase().replace(/\s+/g,' ');
type Evidence={callId:string;quote:string;chunkId:string;timestamp:string|null;interpretation:string};
type Concern={category:string;reason:string;kind:'reason'|'client_statement';callIds:Set<string>;closedCallIds:Set<string>;pendingCallIds:Set<string>;nonClosedCallIds:Set<string>;actions:Set<string>;candidates:Evidence[]};
/** Counts come from the complete selected roster, never the bounded quote sample.
 * Exact category+reason labels remain distinct: semantic merging requires its
 * own verified membership map, and cannot be invented by a writing model. */
export function researchEvidence(calls:CallAnalysis[],expectedIds:string[]){
 const report=buildHistoricalReports(calls,expectedIds);
 const completeIds=new Set(report.callIndex.filter(c=>c.complete&&!c.missingTranscript&&c.segments>0).map(c=>c.documentId));
 const full=calls.filter(c=>completeIds.has(c.documentId));
 const groups=new Map<string,Concern>();
 for(const call of full)for(const segment of call.segments){
  const finding=segment.finding!;
  const rows=finding.reasons.length?finding.reasons.map(reason=>({...reason,kind:'reason' as const})):finding.clientStated.map(item=>({...item,category:item.interpretation,reason:item.interpretation,action:'',kind:'client_statement' as const}));
  for(const reason of rows){
   const key=[reason.kind,normalized(reason.category),normalized(reason.reason)].join('\u0000');
   const row=groups.get(key)??{category:reason.category,reason:reason.reason,kind:reason.kind,callIds:new Set<string>(),closedCallIds:new Set<string>(),pendingCallIds:new Set<string>(),nonClosedCallIds:new Set<string>(),actions:new Set<string>(),candidates:[]};
   row.callIds.add(call.documentId);
   if(outcome(call)==='closed')row.closedCallIds.add(call.documentId);else row.nonClosedCallIds.add(call.documentId);
   if(outcome(call)==='pending')row.pendingCallIds.add(call.documentId);
   if(reason.action)row.actions.add(reason.action);
   // At most one representative quote per source call, two candidates/group.
   if(row.candidates.length<2&&!row.candidates.some(e=>e.callId===call.documentId))row.candidates.push({callId:call.documentId,quote:reason.quote.slice(0,1200),chunkId:reason.chunkId,timestamp:reason.timestamp,interpretation:reason.interpretation.slice(0,500)});
   groups.set(key,row);
  }
 }
 const inventory=[...groups.values()].sort((a,b)=>b.callIds.size-a.callIds.size||a.category.localeCompare(b.category)||a.reason.localeCompare(b.reason));
 // Quotes are bounded independently of inventory and computed counts. Round
 // robin supplies one quote/group before considering a second example.
 const selected=new Map<Concern,Evidence[]>();let quoteChars=0,quoteCount=0;
 for(let pass=0;pass<2;pass++)for(const row of inventory){
  const evidence=row.candidates[pass];if(!evidence)continue;
  const size=JSON.stringify(evidence).length;
  if(quoteCount>=96||quoteChars+size>36000)continue;
  selected.set(row,[...(selected.get(row)??[]),evidence]);quoteCount++;quoteChars+=size;
 }
 const concernGroups=inventory.map(row=>({
  label:row.category,category:row.category,reason:row.reason,kind:row.kind,count:row.callIds.size,denominator:full.length,
  frequencyPercent:full.length?100*row.callIds.size/full.length:null,
  callIds:[...row.callIds],closedCallIds:[...row.closedCallIds],pendingCallIds:[...row.pendingCallIds],nonClosedCallIds:[...row.nonClosedCallIds],
  proposedActions:[...row.actions],evidence:selected.get(row)??[],
 }));
 const comparedReasons=concernGroups.filter(row=>row.kind==='reason'&&row.nonClosedCallIds.length).map(row=>({
  category:row.category,reason:row.reason,nonClosedCallIds:row.nonClosedCallIds,closedCallIds:row.closedCallIds,
  nonClosedCount:row.nonClosedCallIds.length,nonClosedDenominator:report.statistics.department.nonClosedCalls,closedCount:row.closedCallIds.length,
 }));
 const behaviorGroups=new Map<string,{interpretation:string;callIds:Set<string>}>();
 for(const behavior of report.comparisons.successfulBehaviors){
  const key=normalized(behavior.interpretation),group=behaviorGroups.get(key)??{interpretation:behavior.interpretation,callIds:new Set<string>()};
  group.callIds.add(behavior.callId);behaviorGroups.set(key,group);
 }
 const callMetadata=full.map(call=>({
  callId:call.documentId,consultant:call.card.consultant,consultantId:call.card.consultantId??null,
  callDate:call.card.date,startedAt:call.card.startedAt??null,callTimeSource:call.card.callTimeSource??null,
  practice:call.card.practice,closingType:call.card.closingType??null,
  originalOutcome:call.card.originalOutcome??null,currentCrmStatus:call.card.outcome??null,
  crmOutcomeAt:call.card.outcomeAt??null,callSequence:call.card.callSequence??null,score:call.card.score,band:call.card.band,durationMinutes:call.card.duration,
 }));
 const executionGroups=new Map<string,{category:string;reason:string;callIds:Set<string>;consultants:Set<string>;actions:Set<string>}>();
 for(const row of report.reports.D){
  const key=normalized(row.category)+'\u0000'+normalized(row.reason);
  const group=executionGroups.get(key)??{category:row.category,reason:row.reason,callIds:new Set<string>(),consultants:new Set<string>(),actions:new Set<string>()};
  group.callIds.add(row.callId);group.consultants.add(row.consultant);if(row.action)group.actions.add(row.action);executionGroups.set(key,group);
 }
 return {report,context:{
  coverage:report.coverage,selectionCount:expectedIds.length,
  statistics:report.statistics,
  comparisons:{closedCallIds:report.comparisons.closedCallIds,nonClosedCallIds:report.comparisons.nonClosedCallIds,sharedReasons:comparedReasons,successfulBehaviorEvidenceItems:report.comparisons.successfulBehaviors.length,successfulBehaviorInventory:[...behaviorGroups.values()].map(group=>({interpretation:group.interpretation,count:group.callIds.size,callIds:[...group.callIds]}))},
  callMetadata,concernGroups,omittedGroups:0,
  executionInventory:[...executionGroups.values()].map(row=>({category:row.category,reason:row.reason,count:row.callIds.size,callIds:[...row.callIds],consultants:[...row.consultants],proposedActions:[...row.actions]})),
  correctiveActions:report.reports.H,
  evidenceCoverage:{inventoryGroups:concernGroups.length,groupsWithQuotes:concernGroups.filter(row=>row.evidence.length).length,representativeQuotes:quoteCount,quoteCharacters:quoteChars,fullPerCallEvidenceInDownload:true},
  definition:'All exact normalized category+reason groups are retained and counted once per fully analyzed call, across original closed and non-closed outcomes. Pending follow-ups are not confirmed losses. Statistics and comparisons are server-calculated from complete call results, not the bounded representative quotes. Proposed actions remain recommendations, not company policy. Current CRM status is separate from original call outcome. Source call metadata intentionally omits prospect names; public-facing writing must not disclose client identities from quotes.',
  limitations:[...report.limitations,'This raw inventory does not consolidate semantic synonyms. Separately supplied semanticConcerns contain independently reviewed mappings and their coverage limits. The largest raw exact-label group alone is not proof of the most frequent semantic concern. Different reasons in one category remain separate unless a supplied semantic mapping was independently reviewed.','Representative quotes are bounded to 96 entries and 36,000 serialized characters; missing representative quotes do not remove an inventory group or change its count. Full per-call evidence remains downloadable.','Counts describe call records, not unique prospects or unique sales opportunities. Consultant differences are descriptive; they do not establish causation or skill.'],
 }};
}

