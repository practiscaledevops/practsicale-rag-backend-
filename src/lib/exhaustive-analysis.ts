import {routingIntentText} from '@/lib/routing-intent';
import type {ScorecardRow} from '@/lib/call-review';
/** Broad corpus discovery must never be represented by semantic top-k excerpts. */
/** Only an explicitly exhaustive call-corpus task opens the batch audit workflow.
 * Research used to create a writing deliverable stays in the normal writing flow. */
export function needsExhaustiveAnalysis(q:string):boolean {
 q=routingIntentText(q);
 const creative = /\b(?:complete|ready.to.record|video|spoken|vsl)\s+(?:video\s+)?scripts?\b|\b(?:write|draft|create|develop|produce)\b[^.!?\n]{0,90}\b(?:scripts?|vsl|emails?|ad copy)\b/i.test(q);
 if(creative && !/\breports?\s+A\s*[–—-]\s*H\b/i.test(q))return false;
 const positive=q.replace(/\b(?:do not|don't|never)\s+(?:analy[sz]e|audit|classify|investigate)\b[^.!?\n]*/gi,'');
 return /\b(analy[sz]e|analysis|investigat\w*|audit|classif\w*)\b/i.test(positive)
 && /\b(calls?|transcripts?|sales history)\b/i.test(positive)
 && /\b(all (?:available (?:historical )?|historical )(?:sales data|sales calls?|calls?|transcripts?)|every (?:eligible |non-closed |available )?call|entire (?:available )?(?:database|sales history)|not (?:just |only )a sample|in batches)\b/i.test(positive);
}
export function allHistoricalAnalysis(q:string){q=routingIntentText(q);return /\b(all available historical|entire sales history|earliest available|entire available database)\b/i.test(q);}
export function exhaustiveCoverageAnswer(rows:ScorecardRow[],complete:boolean){
 if(!complete)return 'I could not establish the complete authorized call inventory. No historical failure counts or root-cause percentages have been calculated. The inventory must complete before transcript classification can begin.';
 const dates=rows.map(r=>r.date).filter((d):d is string=>!!d&&/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
 return '**Historical analysis: inventory checked; transcript classification has not run.**\n\n'+
 'The normal chat path retrieves excerpts. It cannot substantiate the exhaustive discovery and statistical reports you requested. I have checked the complete authorized Brain call roster instead of presenting those excerpts as a database-wide audit.\n\n'+
 '| Coverage | Result |\n| --- | --- |\n| Call records in authorized roster | '+rows.length+' |\n| Earliest recorded call date | '+(dates[0]??'Unavailable')+' |\n| Latest recorded call date | '+(dates.at(-1)??'Unavailable')+' |\n| Records without a usable call date | '+(rows.length-dates.length)+' |\n| Full transcripts classified for this request | 0 |\n| Records still requiring transcript review | '+rows.length+' |\n\n'+
 'These are call-record counts, not unique sales opportunities. This inventory does not establish complete Payroll or live GHL coverage. No missing-transcript count, root cause, preventability judgment or failure percentage has been inferred.\n\n'+
 '**Required analysis:** read every transcript in tracked batches; retain the client-stated reason, consultant-reported reason, evidence-supported interpretation, quotation and timestamp for each call; mark unsupported explanations Undetermined; consolidate emerging primary and secondary reasons only after all eligible records are accounted for. Pending follow-ups must remain separate from confirmed losses, and deal-level statistics require verified opportunity links.\n\n'+
 'The Reports A–H batch workflow is available in the chatbot: submit this full historical analysis request, the authorized inventory is prepared and saved batches start automatically with metered model usage. It retains full transcript segments and per-call evidence, verifies classifications, and reports incomplete coverage explicitly. No background job has been started by this inventory check and no paid model analysis was performed. Your full scope has been retained.\n\nSource: complete authorized Brain call roster, checked '+new Date().toISOString()+'.';
}
