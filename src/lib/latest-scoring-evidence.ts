import {projectScoringSections} from './scoring-section-projection';
import type {SavedScoringReport} from './jobs/saved-scoring-reports';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {ScopeFilters} from './auth/scope';
import type {RetrievedChunk} from './retrieval';
import {loadSavedScoringBatch,type SavedScoringSelection} from './jobs/saved-scoring-reports';

/** Current structured-call selection is authorized before this helper; enforce
 * its same unrestricted source/collection boundary and require QA access too. */
export function latestScoringInScope(scope:ScopeFilters){
 return !scope.dataSourceIds.length&&!scope.collectionIds.length&&
  (!scope.sourceTypes.length||scope.sourceTypes.includes('transcript')&&scope.sourceTypes.includes('call_score'));
}
export const LATEST_SAVED_SCORING_BASIS='Existing Scoring app scores and saved QA report sections for the selected calls. Reports are reused, not rescored. Attribute analyst judgments to Scoring; they are not independently verified transcript statements, buyer psychology or proven causes. Quotes in a QA report are source-reported quotations unless independently checked against a transcript. Original call outcome and current CRM status remain separate. Do not infer Payroll earnings, revenue or unique deals from these reports.';
export type SelectedSavedScoringReport={reportId:string;callId:string;metadata:Record<string,unknown>;selectedCall:Record<string,unknown>;sections:{id:string;heading:string}[]};
export async function loadLatestScoringEvidence(input:{
 db:SupabaseClient;orgId:string;scope:ScopeFilters;calls:SavedScoringSelection[];signal:AbortSignal;maxTokens?:number;query?:string;latestTask?:string;snapshot?:import('./jobs/saved-call-snapshot').SavedSnapshot;
}):Promise<{chunks:RetrievedChunk[];reportIds:string[];basis:'saved_scoring_reports';reportsRead:number;structuredReports:SelectedSavedScoringReport[];projection:ReturnType<typeof projectScoringSections>['coverage']}>{
 if(!latestScoringInScope(input.scope))throw Error('Saved Scoring reports are outside the current source scope');
 if(!input.calls.length||input.calls.length>25||new Set(input.calls.map(c=>c.documentId)).size!==input.calls.length)throw Error('Complete unique selected call identities are required');
 const chunks:RetrievedChunk[]=[],reportIds:string[]=[],structuredReports:SelectedSavedScoringReport[]=[];const reports:SavedScoringReport[]=[];let reportsRead=0,totalChars=0;
 for(let start=0;start<input.calls.length;start+=20){
  input.signal.throwIfAborted();
  const calls=input.calls.slice(start,start+20),batch=await loadSavedScoringBatch(input.db,input.orgId,calls,input.signal,input.snapshot);
  if(batch.reportsRead!==calls.length||batch.reports.length!==calls.length||batch.missingReports.length||
   new Set(batch.reports.map(r=>r.callId)).size!==calls.length||batch.reports.some(r=>!calls.some(c=>c.documentId===r.callId)))
   throw Error('Complete current saved Scoring report coverage is unavailable; no raw transcript was substituted');
  reports.push(...batch.reports);
 }
 const projected=projectScoringSections(reports,input.query,input.latestTask);
 for(const [index,report] of reports.entries()){
   if(!report.sections.length||reportIds.includes(report.reportId))throw Error('Saved Scoring report identity or body coverage is incomplete');
   reportIds.push(report.reportId);reportsRead++;
   const linkage:SelectedSavedScoringReport={reportId:report.reportId,callId:report.callId,metadata:report.metadata,selectedCall:{...input.calls.find(call=>call.documentId===report.callId)!.card},sections:projected.included[index].map(section=>({id:section.id,heading:section.heading}))};
   structuredReports.push(linkage);
   totalChars+=JSON.stringify(linkage).length;
   for(const section of projected.included[index]){
    totalChars+=section.content.length;
    chunks.push({id:section.id,document_id:report.reportId,parent_id:null,source_type:'call_score',content:section.content,
     metadata:{...report.metadata,source_type:'call_score',source_basis:'saved_scoring_reports',selected_transcript_document_id:report.callId,data_source_id:report.sourceId,source_record_id:report.recordId,source_updated_at:report.sourceUpdatedAt,source_content_hash:report.sourceHash,saved_report_fingerprint:report.fingerprint,heading:section.heading,is_summary:false}});
   }
  }
 if(totalChars>4*(input.maxTokens??140000))throw Error('The full selected saved reports exceed the chat evidence allowance; use the saved background workflow. No report was truncated');
 return {chunks,reportIds,basis:'saved_scoring_reports',reportsRead,structuredReports,projection:projected.coverage};
}

