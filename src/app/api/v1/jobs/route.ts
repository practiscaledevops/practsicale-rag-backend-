import {seriesSource,selectedSeriesSource} from '@/lib/jobs/series-source';
import type {SavedScoringSelection} from '@/lib/jobs/saved-scoring-reports';
import {researchContextHash} from '@/lib/jobs/verified-deliverable';
import {researchEvidenceMode} from '@/lib/jobs/research-source-policy';
import {verifiedIndexCoverage} from '@/lib/connectors/recording-index-policy';
import {needsCallResearchJob,planCompanyRequest,clarificationWithOptions} from '@/lib/request-plan';
import {scopeFilters} from '@/lib/auth/scope';
import {fetchCallsByFilter} from '@/lib/call-review';
import {needsExhaustiveAnalysis} from '@/lib/exhaustive-analysis';
import {historicalRoster} from '@/lib/jobs/historical/handler';
import {requireSourcePermissionIdentity} from '@/lib/connectors/source-access';
// POST /api/v1/jobs — start a background job from a scoped key (the chatbot uses
// this to launch a deep audit and then show its live progress on the chat
// screen). Org comes from the key; the key must be allowed to chat AND to see
// transcripts (a deep audit reads them), else 403.
//
// Body: { query: string, history?: [{ role: "user"|"assistant"|"system", content, createdAt? }], timeZone?: string }
//   `history` (≤12 turns, ≤4000 chars each) lets a follow-up such as "analyse all
//   calls do audit" after "list yesterday consultants calls" resolve to
//   yesterday's calls (a leading "[Conversation summary] …" system turn is the
//   last-resort source). A turn's optional `createdAt` (ISO) anchors its relative
//   dates to the day it was sent. 400 when no usable filter results.
//   `timeZone` (the requester's IANA zone) resolves "today" / "Sep 24" to THEIR
//   calendar day and is stored in the job params, so the worker keeps the
//   requester's day for the whole audit. Absent / invalid → the business zone.

import { z } from "zod";
import { resolveContext, AuthError } from "@/lib/auth/context";
import { supabaseAdmin } from "@/lib/supabase";
import { createJob, planJob } from "@/lib/jobs/engine";
import { dispatchJob } from "@/lib/jobs/dispatch";
import {
  resolveReviewFilterWithHistory,
  describeFilter,
  knownConsultants,
} from "@/lib/call-review";
import { resolveTimeZone, todayIn } from "@/lib/timezone";

export const runtime = "nodejs";
export const maxDuration = 300;
const KICK_BUDGET_MS = 240_000;

// Bounded so a hostile payload is a 400, never an unbounded parse.
const JobBodySchema = z.object({
  action:z.enum(['preview','start']).default('preview'),
  requestId:z.string().uuid().optional(),
  conversationId:z.string().uuid().optional(),
  evidenceMode:z.enum(['saved_scoring','transcript_audit']).optional(),
  originTurnId:z.string().trim().min(1).max(128).optional(),
  budgetMode:z.enum(['automatic']).optional(),
  maxBudgetUsd:z.number().finite().positive().max(1000).optional(),
  query: z.string().trim().min(1, "Provide a `query`.").max(24000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant", "system"]),
        content: z.string().max(4000),
        createdAt: z.string().max(64).optional(),
      })
    )
    .max(12)
    .optional(),
  // The requester's IANA time zone; an invalid value is ignored (business zone).
  timeZone: z.unknown().optional(),
});

function canSeeTranscripts(sourceTypes: string[] | null | undefined): boolean {
  return !sourceTypes || sourceTypes.length === 0 || sourceTypes.includes("transcript");
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await resolveContext(req);
  } catch (e) {
    const err = e as AuthError;
    return Response.json({ error: err.message }, { status: err.status ?? 401 });
  }
  if (!ctx.key.capabilities.includes("chat")) {
    return Response.json({ error: "This key cannot start jobs (needs the chat capability)." }, { status: 403 });
  }
  if (!canSeeTranscripts(ctx.key.source_types)) {
    return Response.json({ error: "This key cannot read call transcripts." }, { status: 403 });
  }

  const raw = (await req.json().catch(() => ({}))) as { query?: unknown };
  if (!raw || typeof raw !== "object" || typeof raw.query !== "string" || !raw.query.trim()) {
    return Response.json({ error: "Provide a `query`." }, { status: 400 });
  }
  const parsed = JobBodySchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return Response.json(
      { error: `Invalid request body: ${issue?.path.join(".") || "body"} ${issue?.message ?? ""}`.trim() },
      { status: 400 }
    );
  }
  const body = parsed.data;
  if(body.budgetMode==='automatic'&&body.maxBudgetUsd!==undefined)return Response.json({error:'Choose automatic usage or an explicit model cap, not both.'},{status:400});

  const resolvedEvidenceMode=body.evidenceMode??researchEvidenceMode(body.query);
  const priorSeries=resolvedEvidenceMode==='saved_scoring'?seriesSource(body.query,body.history??[]):undefined;
  if(priorSeries||needsCallResearchJob(body.query)||(needsExhaustiveAnalysis(body.query)&&resolvedEvidenceMode==='saved_scoring')){
   const evidenceMode=resolvedEvidenceMode;
   if(evidenceMode==='saved_scoring'&&ctx.key.source_types?.length&&!ctx.key.source_types.includes('call_score'))return Response.json({error:'This key cannot read saved Scoring analysis.'},{status:403});
   if(ctx.key.data_source_ids?.length||ctx.key.collection_ids?.length)return Response.json({error:'This background workflow requires an unrestricted authorized call scope.'},{status:403});
   let planningPhase='source_permission';
   try{
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(45000)]);
    const identity=await requireSourcePermissionIdentity(req.headers.get('x-chatbot-user-token'),'reporting.view',signal,{adminOnly:true});const email=identity.email;
    planningPhase='request_plan';
    const plan=planCompanyRequest(body.query,body.history??[]);
    if(!priorSeries&&plan.clarification)return Response.json({error:plan.clarification},{status:400});
    const timeZone=resolveTimeZone(body.timeZone);
    let selectedCalls:SavedScoringSelection[],selectionFilter:unknown,selectionLimitation:unknown,selection:unknown;
    if(priorSeries){
     planningPhase='prior_call_selection';
     const source=await selectedSeriesSource(supabaseAdmin(),priorSeries,{orgId:ctx.orgId,keyId:ctx.key.id,userId:identity.userId,email,conversationId:body.conversationId},body.query,signal);
     selectedCalls=source.calls;selectionFilter=source.filter;selectionLimitation=source.limitation;selection=source.selection;
    }else{
    planningPhase='consultant_roster';
    const names=await knownConsultants(supabaseAdmin(),ctx.orgId);
    const filter=resolveReviewFilterWithHistory(body.query,body.history??[],{referenceDate:todayIn(timeZone),knownConsultants:names,timeZone});
    selectionFilter={...filter,crmStatus:filter.crmStatus??null,ticketCategory:filter.ticketCategory??null,originalOutcome:filter.originalOutcome??null,dateBasis:filter.dateBasis??'call'};
    planningPhase='call_selection';
    const roster=await fetchCallsByFilter(supabaseAdmin(),ctx.orgId,filter,{maxCalls:0,maxTokens:0,metadataOnly:true,timeZone,signal});
    if(roster.complete!==true)throw Error('Complete call selection is unavailable. No paid analysis started.');
    if(!roster.documentIds?.length)return Response.json({error:'No calls match this selection. Check the consultant, dates and filters. No analysis was started.'},{status:422});
    selectionLimitation=filter.byScoringDay?verifiedIndexCoverage(roster.selectionStats):filter.verifiedTimesOnly&&roster.selectionStats?.policy==='current_verified_index'?roster.scorecard.length+' selected of '+(filter.latestCount??1)+' requested. '+verifiedIndexCoverage(roster.selectionStats):filter.verifiedTimesOnly?'Latest verified recording-time calls only: '+roster.scorecard.length+' selected of '+(filter.latestCount??1)+' requested. '+(roster.selectionStats?roster.selectionStats.unknownTimesExcluded+' known unknown-time records excluded; '+roster.selectionStats.olderRecordsNotInspected+' older date records were not inspected once the verified cutoff was established. ':'Unknown-time calls are excluded. ')+'This is not an exact global ranking including records without recording times.':null;
    const ambiguous=filter.latest&&(roster.scorecard.length>(filter.latestCount??1)||(roster.selectionStats?.policy!=='scoring_day'&&!filter.verifiedTimesOnly&&(roster.scorecard.length!==(filter.latestCount??1)||(roster.undated??0)>0)));
    if(ambiguous)return Response.json({error:clarificationWithOptions('Recording times do not establish the exact latest call set. Choose verified-time calls only or supply a date range.',['Use the latest '+(filter.latestCount??1)+' calls with verified recording times only','[input] Choose a date range or call IDs']),selectionChoices:['Use the latest '+(filter.latestCount??1)+' calls with verified recording times only','Choose a date range'],query:body.query},{status:409});
    selectedCalls=roster.documentIds.map(documentId=>({documentId,card:{...roster.scorecardByDocument!.get(documentId)!}}));
    selection=roster.selectionStats;
    }
    if(body.action!=='start')return Response.json({preview:{workflow:'call_research',calls:selectedCalls.length,evidenceMode,selectionFilter,note:evidenceMode==='saved_scoring'?'Existing Scoring reports and score breakdowns are read and reused. Calls are not scored again; the requested deliverable is composed and checked against saved analysis.':'Every selected transcript is processed in saved segments, then your requested deliverable is composed and verified. Missing or failed segments stay visible.',selectionLimitation,selection}});
    if((body.budgetMode!=='automatic'&&!body.maxBudgetUsd)||!body.requestId)return Response.json({error:'Provide a total model budget and requestId.'},{status:400});
    planningPhase='request_lookup';
    const prior=await supabaseAdmin().from('jobs').select('id,title,status,total_tasks,params').eq('org_id',ctx.orgId).eq('params->>requestId',body.requestId).maybeSingle();
    if(prior.error)throw Error('Request lookup unavailable');
    if(prior.data){if(prior.data.params.apiKeyId!==ctx.key.id||(prior.data.params.requesterUserId!==undefined&&prior.data.params.requesterUserId!==identity.userId)||prior.data.params.requesterEmail!==email||prior.data.params.query!==body.query||prior.data.params.maxBudgetUsd!==body.maxBudgetUsd||prior.data.params.budgetMode!==body.budgetMode||prior.data.params.conversationId!==body.conversationId||prior.data.params.originTurnId!==body.originTurnId||(body.evidenceMode!==undefined&&body.evidenceMode!==(prior.data.params.evidenceMode??'transcript_audit')))return Response.json({error:'Request ID already belongs to a different request.'},{status:409});return Response.json({job:{id:prior.data.id,title:prior.data.title,status:prior.data.status,total_tasks:prior.data.total_tasks}});}
    planningPhase='job_create';
    // Keep prior turns out of storage. Only standalone requests can match
    // another chat. Contextual follow-ups must match the same thread and turns.
    const contextHash=researchContextHash(body.query,body.conversationId,body.history);
    // The selected IDs are fixed before starting the workers.
    const job=await createJob({orgId:ctx.orgId,type:'call_research',title:'Call research — '+plan.deliverable,params:{query:body.query,conversationId:body.conversationId,originTurnId:body.originTurnId,timeZone,scope:scopeFilters(ctx.key),selectedCalls,selectedCallCount:selectedCalls.length,evidenceMode,selectionFilter,contextHash,budgetMode:body.budgetMode,maxBudgetUsd:body.maxBudgetUsd,requesterEmail:email,requesterUserId:identity.userId,requestId:body.requestId,apiKeyId:ctx.key.id,selectionLimitation,selection,priorSeries},deadlineMinutes:7*24*60});
    try{planningPhase='job_plan';const count=await planJob(job);planningPhase='job_dispatch';await dispatchJob(job,{budgetMs:KICK_BUDGET_MS});return Response.json({job:{id:job.id,title:job.title,status:'running',total_tasks:count}},{status:201});}catch(e){await supabaseAdmin().from('jobs').update({status:'failed',error:'Planning or dispatch failed',finished_at:new Date().toISOString()}).eq('id',job.id).eq('org_id',ctx.orgId);throw e;}
   }catch(error){const safe=error as {name?:unknown;code?:unknown};const token=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,48}$/.test(v)?v:'unknown';console.warn('[research-planning] '+JSON.stringify({phase:planningPhase,errorName:token(safe?.name),errorCode:token(safe?.code)}));return Response.json({error:'Call research planning unavailable or access denied. No successful paid start is claimed.'},{status:503});}
  }
  if(needsExhaustiveAnalysis(body.query)){
   if(ctx.key.data_source_ids?.length||ctx.key.collection_ids?.length||!ctx.key.capabilities.includes('chat'))return Response.json({error:'Full-corpus audit is outside this key scope.'},{status:403});
   try{
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(40000)]);
    const identity=await requireSourcePermissionIdentity(req.headers.get('x-chatbot-user-token'),'reporting.view',signal,{adminOnly:true});const email=identity.email;
    const timeZone=resolveTimeZone(body.timeZone);
    const roster=await historicalRoster(ctx.orgId,body.query,timeZone);
    if(body.action!=='start')return Response.json({preview:{calls:roster.totalMatched,scope:'All matching authorized historical call records; one task per call, every transcript segment retained.',paidAnalysisStarted:false,requiresBudget:false,model:'fast',note:'Automatic model usage is available; organization and provider limits still apply. Missing evidence is never a zero.'}});
    if(body.budgetMode!=='automatic'&&!body.maxBudgetUsd)return Response.json({error:'Set a positive maxBudgetUsd for the entire audit before starting paid analysis.'},{status:400});
    if(!roster.totalMatched)return Response.json({error:'No eligible call records in this scope; no paid job started.'},{status:400});
    if(!body.requestId)return Response.json({error:'A requestId is required to prevent duplicate paid audits.'},{status:400});
    const prior=await supabaseAdmin().from('jobs').select('id,title,status,total_tasks,params').eq('org_id',ctx.orgId).eq('type','historical_sales_analysis').eq('params->>requestId',body.requestId).maybeSingle();
    if(prior.error)throw Error('Idempotency check unavailable');
    if(prior.data){if(prior.data.params.apiKeyId!==ctx.key.id||(prior.data.params.requesterUserId!==undefined&&prior.data.params.requesterUserId!==identity.userId)||prior.data.params.requesterEmail!==email||prior.data.params.query!==body.query||prior.data.params.maxBudgetUsd!==body.maxBudgetUsd||prior.data.params.budgetMode!==body.budgetMode||prior.data.params.conversationId!==body.conversationId||prior.data.params.originTurnId!==body.originTurnId)return Response.json({error:'This request ID belongs to a different audit request.'},{status:409});return Response.json({job:{id:prior.data.id,title:prior.data.title,status:prior.data.status,total_tasks:prior.data.total_tasks}});}
    const job=await createJob({orgId:ctx.orgId,type:'historical_sales_analysis',title:'Historical sales analysis — Reports A–H',params:{query:body.query,conversationId:body.conversationId,originTurnId:body.originTurnId,timeZone,budgetMode:body.budgetMode,maxBudgetUsd:body.maxBudgetUsd,requesterEmail:email,requesterUserId:identity.userId,requestId:body.requestId,apiKeyId:ctx.key.id},deadlineMinutes:7*24*60});
    try{const count=await planJob(job);await dispatchJob(job,{budgetMs:KICK_BUDGET_MS});return Response.json({job:{id:job.id,title:job.title,status:'running',total_tasks:count}},{status:201});}
    catch(error){await supabaseAdmin().from('jobs').update({status:'failed',error:'Planning or dispatch failed',finished_at:new Date().toISOString()}).eq('id',job.id).eq('org_id',ctx.orgId);throw error;}
   }catch{return Response.json({error:'Historical audit planning unavailable or access denied. No successful paid start is claimed.'},{status:503});}
  }
  if(body.budgetMode==='automatic')return Response.json({error:'Please specify the calls and the analysis you need.'},{status:400});
  const known = await knownConsultants(supabaseAdmin(), ctx.orgId);
  const timeZone = resolveTimeZone(body.timeZone);
  const today = todayIn(timeZone);
  const filter = resolveReviewFilterWithHistory(body.query, body.history ?? [], { referenceDate: today, knownConsultants: known, timeZone });
  if (!filter.isReview || (!filter.date && !filter.dateFrom && !filter.consultants?.length && !filter.practiceType)) {
    return Response.json(
      { error: "Not an audit request — name a date, range, consultant, or practice type." },
      { status: 400 }
    );
  }

  try {
    const job = await createJob({
      orgId: ctx.orgId,
      type: "deep_call_audit",
      title: `Deep audit — ${describeFilter(filter)}`,
      params: {
        date: filter.date,
        dateFrom: filter.dateFrom,
        dateTo: filter.dateTo,
        consultants: filter.consultants,
        practiceType: filter.practiceType,
        // The worker resolves day bounds and labels in the requester's zone.
        timeZone,
      },
      deadlineMinutes: 180,
    });
    const count = await planJob(job);
    await dispatchJob(job, { budgetMs: KICK_BUDGET_MS });
    return Response.json(
      { job: { id: job.id, title: job.title, status: count > 0 ? "running" : "completed", total_tasks: count } },
      { status: 201 }
    );
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not start the audit." }, { status: 500 });
  }
}
