import {loadTitlePlaybook} from '@/lib/title-playbook';
import {clarificationWithOptions} from '@/lib/request-plan';
import {requestedDeliverable} from '@/lib/request-plan';
import {eligibleKnowledge} from '@/lib/knowledge-evidence';
import { payrollAggregateOnly } from '@/lib/response-guidance';
import { isSearchTimeout } from "@/lib/retrieval";
// The Retrieval Orchestrator — how the Brain FINDS knowledge for a request.
//
//   UNDERSTAND the request (intent: work mode, job type, domains, entities,
//   lane weights, search queries)
//     → RETRIEVAL PLAN from the work mode's policy + the intent
//     → search each intelligence LANE in parallel (structured pre-filter in SQL
//       = "the right drawers", hybrid vector+keyword inside = "the right house")
//     → soft metadata BOOSTS (domain/type match, endorsement, authority,
//       currency, priority) — metadata narrows and boosts, never replaces meaning
//     → RELATIONSHIP EXPANSION (what is explicitly connected to what we found)
//     → RERANK (what matters most right now) with lane balance so the model gets
//       Reality + Learning + Playbooks, not 20 look-alike chunks
//     → labelled, lane-grouped CONTEXT (+ Performance Memory numbers when call
//       scores are in scope)
//
// A trusted spoke may send its user's capability ids; they only switch features
// OFF for the request (capabilityGates), never widen the key's scope.
//
// Graceful: falls back to the classic pipeline before migration 0017 or when
// the lane RPC is unavailable, and to a keyword heuristic when the intent
// classifier can't run. Used by /api/v1/chat (and /retrieve when enabled).

import { z } from "zod";
import { isCreativeRequest, isCreativeRevision, searchHistoryForRequest } from "@/lib/creative-quality";
import { uniqueEvidence, budgetEvidence } from "@/lib/evidence-diversity";
import { supabaseAdmin } from "@/lib/supabase";
import { embed } from "@/lib/embeddings";
import { hybridSearchLane, expandParents, expandTranscripts, LANE_RPC_MISSING, type LaneChunk, type RetrievedChunk } from "@/lib/retrieval";
import { resolveReviewFilterWithHistory, isReviewFollowUp, isConversationSummary, summaryCarriesCallFilter, fetchCallsByFilter, describeFilter, knownConsultants, looksLikeReview, type CallReviewFilter, type ScorecardRow } from "@/lib/call-review";
import { consultantSummaryContext } from "@/lib/call-report-summary";
import { currentCallEvidence } from "@/lib/call-status";
import { currentDateLine, resolveTimeZone, todayIn } from "@/lib/timezone";
import { rerank } from "@/lib/rerank";
import { rewriteQueries, type ChatTurn } from "@/lib/query-transform";
import { getActivePrompts } from "@/lib/prompts-db";
import { structured } from "@/lib/structured";
import { runRetrieval, type RetrievalOutput, type RetrievalStatus } from "@/lib/pipeline";
import { getObjectsByIds, listRelationshipsFor, listContradictionsAmong, type KnowledgeObjectRow } from "@/lib/knowledge-store";
import { fetchPerformanceBlock, type MetricRow } from "@/lib/performance-memory";
import {
  LANES,
  LANE_CLASS,
  LANE_LABEL,
  detectWorkModeHeuristic,
  writingWorkMode,
  resolveEffectiveMode,
  effectivePolicy,
  normalizeMode,
  modeDef,
  type WorkMode,
  type IntentKind,
  type Lane,
  type RetrievalPolicy,
} from "@/lib/work-modes";
import {
  authorityWeight,
  isCurrent,
  isDomain,
  FOUNDER_ENDORSEMENTS,
  INTERNAL_VALIDATIONS,
  PRIORITIES,
  DOMAINS,
} from "@/lib/intelligence-taxonomy";
import { knowledgeScopeDef, planLaneWeights } from "@/lib/knowledge-scopes";
import type { RagSettings } from "@/lib/settings";
import { narrowSourceTypes, type ScopeFilters } from "@/lib/auth/scope";

// ---------------------------------------------------------------------------
// Intent
// ---------------------------------------------------------------------------

export interface Intent {
  workMode: WorkMode;
  intentKind: IntentKind;
  primaryDomain: string | null;
  relatedDomains: string[];
  problem: string;
  goal: string;
  keyConcepts: string[];
  entities: string[];
  needsNumbers: boolean;
  timeScope: "current" | "historical" | "any";
  lanes: Record<Lane, number>;
  searchQueries: string[];
  via: "llm" | "heuristic";
  clarification?: string;
}

const IntentSchema = z.object({
  work_mode: z.string().default("general"),
  intent_kind: z.enum(["create", "advise", "build", "analyze", "lookup"]).default("advise"),
  primary_domain: z.string().nullable().optional(),
  related_domains: z.array(z.string()).default([]),
  problem: z.string().default(""),
  goal: z.string().default(""),
  key_concepts: z.array(z.string()).default([]),
  entities: z.array(z.string()).default([]),
  needs_numbers: z.boolean().default(false),
  time_scope: z.enum(["current", "historical", "any"]).default("any"),
  lanes: z
    .object({
      reality: z.number().min(0).max(1).default(1),
      learning: z.number().min(0).max(1).default(0.6),
      playbook: z.number().min(0).max(1).default(0.6),
      platform: z.number().min(0).max(1).default(0.2),
      performance: z.number().min(0).max(1).default(0.4),
    })
    .default({ reality: 1, learning: 0.6, playbook: 0.6, platform: 0.2, performance: 0.4 }),
  search_queries: z.array(z.string()).default([]),
  clarification_question:z.string().max(400).nullable().optional(),
  clarification_options:z.array(z.string().max(160)).max(6).optional(),
});

const NUMBER_WORDS = /\b(rate|rates|how many|count|average|avg|trend|percent|%|score|scores|revenue|kpi|conversion|show[- ]?up|close|churn|numbers?)\b/i;

/** Heuristic intent when the classifier is unavailable. */
export function heuristicIntent(query: string): Intent {
  const mode = detectWorkModeHeuristic(query);
  const def = modeDef(mode)!;
  const q = query.toLowerCase();
  const domains = DOMAINS.filter((d) => q.includes(d.id.replace(/_/g, " ")) || q.includes(d.label.toLowerCase())).map((d) => d.id);
  const primary = domains[0] ?? def.policy.preferredDomains[0] ?? null;
  return {
    workMode: mode,
    intentKind: def.intent,
    primaryDomain: primary,
    relatedDomains: domains.slice(1, 3),
    problem: "",
    goal: "",
    keyConcepts: [],
    entities: [],
    needsNumbers: NUMBER_WORDS.test(query),
    timeScope: /\b(when we|back then|used to|last year|in 20\d\d|history|historical)\b/i.test(query) ? "historical" : /\b(now|current|currently|today|latest)\b/i.test(query) ? "current" : "any",
    lanes: { ...def.policy.lanes },
    searchQueries: [],
    via: "heuristic",
  };
}

export async function classifyIntent(opts: {
  query: string;
  history: ChatTurn[];
  systemPrompt: string;
  tier: string;
}): Promise<Intent> {
  const fallback = heuristicIntent(opts.query);
  const recent = searchHistoryForRequest(opts.query, opts.history)
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-4)
    .map((m) => `${m.role}: ${m.content.slice(0, 500)}`)
    .join("\n");
  const res = await structured({
    tier: opts.tier,
    system: opts.systemPrompt+' When a material clarification is required, provide clarification_options with 2–4 distinct, relevant short answers. Use [input] followed by a label for an answer needing a name/date. Never invent facts in choices. Other free text is always available in the UI.',
    prompt: `${recent ? `Recent conversation:\n${recent}\n\n` : ""}Latest request:\n${opts.query}`,
    schema: IntentSchema,
    maxTokens: 700,
  });
  if (!res) return fallback;
  const o = res.object;
  const mode = normalizeMode(o.work_mode) ?? fallback.workMode;
  const primary = o.primary_domain && isDomain(o.primary_domain) ? o.primary_domain : fallback.primaryDomain;
  return {
    workMode: requestedDeliverable(opts.query)==='writing'?writingWorkMode(opts.query):mode === "auto" ? fallback.workMode : mode,
    intentKind: requestedDeliverable(opts.query)==='writing'?'create':o.intent_kind,
    primaryDomain: primary,
    relatedDomains: (o.related_domains ?? []).filter((d) => isDomain(d) && d !== primary).slice(0, 3),
    problem: o.problem,
    goal: o.goal,
    keyConcepts: (o.key_concepts ?? []).slice(0, 8),
    entities: (o.entities ?? []).slice(0, 8),
    needsNumbers: o.needs_numbers || fallback.needsNumbers,
    timeScope: o.time_scope,
    lanes: o.lanes,
    searchQueries: (o.search_queries ?? []).map((s) => s.trim()).filter((s) => s.length > 1 && s.length <= 200).slice(0, 3),
    via: "llm",
    ...(o.clarification_question?.trim()?{clarification:clarificationWithOptions(o.clarification_question.trim(),o.clarification_options??[])}:{}),
  };
}

// ---------------------------------------------------------------------------
// Scoring (pure, exported for tests)
// ---------------------------------------------------------------------------

export interface ObjectMeta {
  ref: string;
  name: string;
  intelligence_class: string;
  domain: string;
  object_type: string;
  subtype: string | null;
  authority: string;
  founder_endorsement: string | null;
  internal_validation: string;
  priority: string;
  status: string;
  effective_from: string | null;
  effective_until: string | null;
  current: boolean;
}

export interface OrchestratedChunk extends LaneChunk {
  lane: Lane | "raw";
  object: ObjectMeta | null;
  /** Position-based relevance from the lane search (1 = best). */
  rank: number;
  boost: number;
  finalScore: number;
  via: "search" | "relationship";
  relatedTo?: string;
}

/**
 * Soft metadata boost for a candidate. Relevance comes from its rank in the
 * lane search; metadata only nudges: domain/type fit, endorsement, validation,
 * authority, currency (temporal validity vs the requested time scope), priority.
 */
export function scoreCandidate(args: {
  rank: number;
  laneWeight: number;
  lane: Lane | "raw";
  chunkDomain: string | null;
  object: ObjectMeta | null;
  policy: RetrievalPolicy;
  intent: Pick<Intent, "primaryDomain" | "relatedDomains" | "timeScope">;
  via: "search" | "relationship";
}): { boost: number; finalScore: number } {
  const base = (1 / (args.rank + 10)) * (0.5 + 0.5 * args.laneWeight); // ~0.09 for rank 1
  let boost = 0;
  const domain = args.object?.domain ?? args.chunkDomain;
  if (domain) {
    if (domain === args.intent.primaryDomain) boost += 0.03;
    else if (args.intent.relatedDomains.includes(domain)) boost += 0.015;
    if (args.policy.preferredDomains.includes(domain)) boost += 0.012;
  }
  const o = args.object;
  if (o) {
    if (args.policy.preferredTypes.includes(o.object_type)) boost += 0.01;
    boost += (FOUNDER_ENDORSEMENTS.find((e) => e.id === o.founder_endorsement)?.weight ?? 0) * 0.15;
    boost += (INTERNAL_VALIDATIONS.find((v) => v.id === o.internal_validation)?.weight ?? 0) * 0.15;
    boost += authorityWeight(o.authority) * 0.12;
    boost += (PRIORITIES.find((p) => p.id === o.priority)?.weight ?? 0) * 0.3;
    if (!o.current) boost += args.intent.timeScope === "historical" ? 0.01 : -0.03;
    else if (args.intent.timeScope === "historical") boost -= 0.005;
  }
  if (args.lane === "raw") boost -= 0.02;
  if (args.via === "relationship") boost -= 0.005;
  return { boost, finalScore: base + boost };
}

// ---------------------------------------------------------------------------
// Capability narrowing + data gates (pure, exported for tests)
// ---------------------------------------------------------------------------

/**
 * Per-request feature gates from the capability ids a trusted spoke resolved
 * for its user (the ids of GET /api/v1/capabilities, e.g. "chat.call_review").
 * They can only NARROW: absent (an older client) = every gate open, today's
 * behaviour; a list = a gate is open only when its id is in the list. A gate
 * never widens what the key's scope reaches: the data checks below
 * (callReviewInScope, performanceInScope) apply on top, whatever is granted.
 */
export interface CapabilityGates {
  /** "chat.call_review" — the structured every-call review path. */
  callReview: boolean;
  /** "knowledge.performance" — the Performance Memory block (prompt + event). */
  performance: boolean;
  /** "learning.write" — detect a learning and offer to save it. */
  learning: boolean;
  /** "knowledge.conflicts" — the conflicts event (source disagreements). */
  conflicts: boolean;
}

export function capabilityGates(capabilities?: readonly string[] | null): CapabilityGates {
  if (capabilities == null) return { callReview: true, performance: true, learning: true, conflicts: true };
  const granted = new Set(capabilities);
  return {
    callReview: granted.has("chat.call_review"),
    performance: granted.has("knowledge.performance"),
    learning: granted.has("learning.write"),
    conflicts: granted.has("knowledge.conflicts"),
  };
}

/**
 * Whether the structured call-review path may read transcripts in full for this
 * scope: source types unrestricted or including "transcript", and NO data-source
 * / collection narrowing (the semantic path enforces those inside the SQL; the
 * structured chunk query can't, so a narrowed scope safely falls back to it).
 */
export function callReviewInScope(scope: ScopeFilters): boolean {
  const st = scope.sourceTypes;
  return (st.length === 0 || st.includes("transcript")) && scope.dataSourceIds.length === 0 && scope.collectionIds.length === 0;
}

/**
 * Performance Memory rows are call-score data (per-consultant scores, close
 * rates, team KPIs), so the block is in scope only when the EFFECTIVE source
 * types (key ∩ caller ∩ knowledge scope) are unrestricted or include
 * "call_score". A scope narrowed to nothing (the match-nothing sentinel) never is.
 */
export function performanceInScope(scope: Pick<ScopeFilters, "sourceTypes">): boolean {
  const st = scope.sourceTypes;
  return st.length === 0 || st.includes("call_score");
}

/** Fetch / emit Performance Memory: the scope reaches call scores AND the caller's capabilities allow it. */
export function performanceAllowed(scope: Pick<ScopeFilters, "sourceTypes">, gates: Pick<CapabilityGates, "performance">): boolean {
  return gates.performance && performanceInScope(scope);
}

// ---------------------------------------------------------------------------
// Orchestrated retrieval
// ---------------------------------------------------------------------------

export interface LaneSummary {
  lane: Lane | "raw";
  label: string;
  weight: number;
  candidates: number;
  selected: number;
}

/** One side of a known disagreement (a `contradicts` edge inside the context). */
export type ConflictParty = { ref: string; name: string; authority: string };
export type ConflictPair = { a: ConflictParty; b: ConflictParty; note: string | null };

export interface OrchestrationOutput extends RetrievalOutput {
  intent: Intent;
  mode: WorkMode;
  auto: boolean;
  lanes: LaneSummary[];
  /** Lane-grouped, labelled context block (replaces buildContext for the prompt), + KNOWN DISAGREEMENTS when any. */
  contextBlock: string;
  /** Performance Memory table (may be ""). */
  performanceBlock: string;
  /** The metric rows behind `performanceBlock` (the numbers the answer used). */
  performanceMetrics: MetricRow[];
  /** Pairs of objects in context that contradict each other (higher authority first). */
  conflicts: ConflictPair[];
  /** Refs of the knowledge objects in context (for the client + learning capture). */
  objects: { ref: string; name: string; lane: string }[];
  /** Per-chunk lane/object info aligned with `chunks` (for the sources event). */
  annotated: OrchestratedChunk[];
  /** true when the classic pipeline was used (pre-migration / RPC missing). */
  fallback: boolean;
  /**
   * Set when the structured "call review" path ran: EVERY call matching a named
   * date / consultant / practice type was pulled in full (not a semantic sample),
   * so the answer can say "Reviewing all N calls from …". Undefined otherwise.
   * `timeZone` is the IANA zone the filter's dates (and the scorecard) are in.
   */
  callReview?: { count: number; note: string | null; filter: CallReviewFilter; timeZone: string; scorecard?: ScorecardRow[]; complete?: boolean };
}

export interface OrchestrateOptions {
  orgId: string;
  query: string;
  /**
   * Earlier user/assistant turns (the chat API's list ends with `query` itself).
   * May start with a compaction summary pseudo-turn ({ role: "system", content:
   * "[Conversation summary] …" }) — used ONLY for call-review continuity; the
   * intent classifier and query rewriter read user/assistant turns only. A turn's
   * optional `createdAt` (ISO) anchors its relative dates for call review.
   */
  history?: ChatTurn[];
  /** Exact older user requests for date and scope resolution outside the model window. */
  callHistory?: ChatTurn[];
  /** Owned prior-draft citations, used only as a soft novelty penalty inside the permitted pool. */
  avoidChunkIds?: string[];
  scope: ScopeFilters;
  settings: RagSettings;
  /** The caller's mode (canonical id, alias, "auto", or undefined = auto). */
  requestedMode?: string | null;
  /** Modes the caller's user may use; Auto never resolves outside this list (restricted modes stay gated). */
  allowedModes?: string[] | null;
  /**
   * The caller's "Search in" choice (lib/knowledge-scopes id; undefined / unknown
   * = "auto"). A fixed scope overrides the lane plan and may narrow the source
   * types (always intersected with `scope`, never widened).
   */
  knowledgeScope?: string | null;
  /**
   * Capability ids the trusted spoke resolved for its user. They can only
   * NARROW this request (capabilityGates): absent = today's behaviour; a list
   * without "chat.call_review" skips the structured call review, without
   * "knowledge.performance" the Performance Memory block. Never widens the scope.
   */
  capabilities?: readonly string[] | null;
  /**
   * The asking user's IANA time zone ("America/New_York"). "today", "yesterday",
   * "this week", "Sep 24" and the CURRENT DATE note are that user's calendar;
   * call-review day filters and scorecard dates use it too. Absent / invalid =
   * the business zone (lib/timezone DEFAULT_TIME_ZONE).
   */
  timeZone?: string | null;
  /**
   * true when `timeZone` is the caller's own zone (sent and valid); false /
   * absent when it was defaulted to the business zone — the CURRENT DATE note
   * then never calls it the user's local time.
   */
  timeZoneFromUser?: boolean;
  onStatus?: (s: RetrievalStatus & { mode?: string; lanes?: string[] }) => void;
}

/**
 * The CURRENT DATE note that leads the context:
 * `CURRENT DATE: 2026-09-24 (Thursday), America/New_York, UTC−04:00. This is
 * the user's time zone: resolve "today", … against this exact date, …`.
 * With `fromUser` false (the zone was defaulted, not sent by the caller) it says
 * the dates are in the business zone and never calls them the user's local time.
 */
export function buildDateNote(timeZone: string, now: number = Date.now(), fromUser: boolean = true): string {
  if (!fromUser) {
    return `${currentDateLine(timeZone, now)}. The user's own time zone was not provided; these dates are in the business time zone ${timeZone}. Resolve "today", "yesterday", "this week", "this month" against this date, label dates and times as ${timeZone}, and never call them the user's local time.`;
  }
  return `${currentDateLine(timeZone, now)}. This is the user's time zone: resolve "today", "yesterday", "this week", "this month" against this exact date, and give dates and times in this zone.`;
}

function objectMeta(o: KnowledgeObjectRow): ObjectMeta {
  return {
    ref: o.ref,
    name: o.name,
    intelligence_class: o.intelligence_class,
    domain: o.domain,
    object_type: o.object_type,
    subtype: o.subtype,
    authority: o.authority,
    founder_endorsement: o.founder_endorsement,
    internal_validation: o.internal_validation,
    priority: o.priority,
    status: o.status,
    effective_from: o.effective_from,
    effective_until: o.effective_until,
    current: isCurrent(o),
  };
}

function laneOfClass(cls: string): Lane | "raw" {
  for (const l of LANES) if (LANE_CLASS[l].includes(cls as never)) return l;
  return cls === "raw_archive" ? "raw" : "reality";
}

/** Round-robin merge that guarantees each lane keeps its best few before the pool fills. */
function balancedPool(byLane: Map<Lane | "raw", OrchestratedChunk[]>, limit: number, minPerLane: number): OrchestratedChunk[] {
  const out: OrchestratedChunk[] = [];
  const seen = new Set<string>();
  const lanes = Array.from(byLane.keys());
  // 1) Reserve the top-N of every lane.
  for (const l of lanes) {
    for (const c of (byLane.get(l) ?? []).slice(0, minPerLane)) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        out.push(c);
      }
    }
  }
  // 2) Fill the rest by global finalScore.
  const rest = lanes
    .flatMap((l) => byLane.get(l) ?? [])
    .filter((c) => !seen.has(c.id))
    .sort((a, b) => b.finalScore - a.finalScore);
  for (const c of rest) {
    if (out.length >= limit) break;
    seen.add(c.id);
    out.push(c);
  }
  return out.slice(0, limit);
}

export async function runOrchestratedRetrieval(opts: OrchestrateOptions): Promise<OrchestrationOutput> {
  const { orgId, query, settings } = opts;
  // A knowledge scope that restricts source types ("Consultant calls") narrows
  // the key scope here too (idempotent with the route's narrowing; never widens).
  const scope = narrowSourceTypes(opts.scope, knowledgeScopeDef(opts.knowledgeScope).retrieval.sourceTypes);
  // The spoke user's capabilities: can only switch features OFF for this request.
  const gates = capabilityGates(opts.capabilities);
  const history = opts.history ?? [];
  const callHistory = opts.callHistory ?? history;
  const emit = opts.onStatus ?? (() => {});
  const db = supabaseAdmin();
  const { features, retrieval, intelligence } = settings;

  // 1. Understand the request.
  const titled=(!opts.knowledgeScope||['auto','all','playbook'].includes(opts.knowledgeScope))&&(!opts.capabilities||opts.capabilities.includes('chat.knowledge'))?await loadTitlePlaybook(db,orgId,query,scope,opts.knowledgeScope!=='playbook'):null;
  const prompts = titled?{}:await getActivePrompts(orgId, ["intent_classify", "query_rewrite"]);
  emit({ stage: "planning", label: "Understanding the request" });
  const explicitAggregate = !!normalizeMode(opts.requestedMode) && opts.requestedMode!=="auto" && payrollAggregateOnly(query);
  const intent =
    !titled && !explicitAggregate && (features.autoWorkMode || !normalizeMode(opts.requestedMode))
      ? await classifyIntent({ query, history, systemPrompt: prompts.intent_classify, tier: intelligence.intentTier })
      : heuristicIntent(query);
  let { mode, auto } = resolveEffectiveMode(opts.requestedMode, intent.workMode);
  if (opts.allowedModes && opts.allowedModes.length) {
    const allowed = new Set(opts.allowedModes.map((m) => normalizeMode(m)).filter((m): m is WorkMode => !!m));
    if (!allowed.has(mode)) {
      mode = allowed.has("general") ? "general" : (Array.from(allowed).find((m) => m !== "auto") ?? "general");
      auto = true;
    }
  }
  if(intent.clarification)return {chunks:[],effectiveQuery:query,rewritten:false,sourceTypes:scope.sourceTypes,confidence:null,intent,mode,auto,lanes:[],contextBlock:'',performanceBlock:'',performanceMetrics:[],conflicts:[],objects:[],annotated:[],fallback:false};
  if(titled){
    const lane:Lane=titled.object.intelligence_class==='business_reality'?'reality':'playbook';
    const annotated:OrchestratedChunk[]=titled.chunks.map((c,i)=>({...c,object_id:titled.object.id,intelligence_class:titled.object.intelligence_class,domain:titled.object.domain,rrf_score:0,lane,object:objectMeta(titled.object),rank:i+1,boost:0,finalScore:1,via:'search'}));
    emit({stage:'retrieved',label:'Opened the requested document',count:annotated.length});
    return{chunks:titled.chunks,effectiveQuery:query,rewritten:false,sourceTypes:scope.sourceTypes,confidence:null,intent,mode,auto,lanes:[{lane,label:LANE_LABEL[lane],weight:1,candidates:annotated.length,selected:annotated.length}],contextBlock:buildDateNote(resolveTimeZone(opts.timeZone),Date.now(),opts.timeZoneFromUser??false)+'\n\n'+titled.context,performanceBlock:'',performanceMetrics:[],conflicts:[],objects:[{ref:titled.object.ref,name:titled.object.name,lane}],annotated,fallback:false};
  }
  const def = modeDef(mode)!;
  const policy = effectivePolicy(mode, [intent.primaryDomain, ...intent.relatedDomains].filter((d): d is string => !!d));
  emit({ stage: "planning", label: auto ? `Auto → ${def.label}` : `${def.label} mode`, mode });
  // The lane plan (step 3), decided now because the call-review path (1b) needs it.
  const plan = planLaneWeights(opts.knowledgeScope, policy, intent);

  // 1b. Structured "call review" fast-path. A request that NAMES a date /
  //     consultant / practice type and is about reviewing calls must see EVERY
  //     matching call in full, not the semantic top few (which surfaces the most
  //     relevant handful — one run found 2 of a day's 6 calls). Kicked off here so
  //     it runs concurrently with the lane search; merged at step 8.5.
  //     Transcripts are sensitive, so run ONLY when the key's scope permits them:
  //     source_types unrestricted or including "transcript", and NO data-source /
  //     collection narrowing (the semantic path enforces those inside the SQL; the
  //     structured chunk query can't, so a narrowed key safely falls back to it).
  //     And only when the spoke's user may run call reviews ("chat.call_review");
  //     without it a review-shaped ask takes the semantic path like any other.
  const transcriptsInScope = callReviewInScope(scope);
  // Current date so the model can resolve "today"/"yesterday"/"this month" and
  // never guess — in the ASKING USER's zone (the CEO asks from the USA while the
  // office is in Karachi), so their "today" is their calendar day. One instant
  // anchors both the note and the call-review filter.
  const timeZone = resolveTimeZone(opts.timeZone);
  const now = Date.now();
  const todayISO = todayIn(timeZone, now);
  // Only a zone the caller actually sent is "the user's" (absent flag = defaulted).
  const dateNote = buildDateNote(timeZone, now, opts.timeZoneFromUser ?? false);

  // The filter is resolved against the CONVERSATION, not only this message:
  // "audit them" / "analyse all calls do audit" / "and David's?" after "list
  // yesterday consultants calls" keeps yesterday (and any consultant / practice
  // type), and a compaction summary turn is the last-resort source. The gate is
  // computed from that resolved filter (a cheap, DB-free probe) plus two signals
  // the probe cannot settle without the org's consultant roster: a review verb
  // on this message, and a short turn inside a thread that already reviewed calls
  // (a lowercase first name, "and david?", only resolves against the roster).
  // The full resolve inside decides; a false gate costs one roster read.
  const reviewProbe = resolveReviewFilterWithHistory(query, callHistory, { referenceDate: todayISO, knownConsultants: [], timeZone });
  // A summary turn counts only when it carries a call filter: its "[Conversation
  // summary]" marker alone reads as review intent to looksLikeReview.
  const reviewThread =
    query.trim().split(/\s+/).length <= 8 &&
    callHistory.some(
      (t) =>
        t.content.trim() !== query.trim() &&
        (t.role === "user"
          ? looksLikeReview(t.content.slice(0, 4000))
          : isConversationSummary(t)
            ? summaryCarriesCallFilter(t.content, { referenceDate: todayISO, knownConsultants: [], timeZone })
            : false)
    );
  const reviewGate = reviewProbe.isReview || looksLikeReview(query) || isReviewFollowUp(query) || reviewThread;
  // The knowledge scope decides whether the path may run: "gated" = the probe
  // above, "forced" (Consultant calls) = skip the probe and let the roster-aware
  // resolve decide, "off" (Playbooks / Learnings) = never.
  const aggregateOnly = plan.callReview !== "forced" && payrollAggregateOnly(query);
  const reviewAllowed = !aggregateOnly && gates.callReview && (plan.callReview === "forced" || (plan.callReview === "gated" && reviewGate));
  const reviewPromise: Promise<{ filter: CallReviewFilter; chunks: RetrievedChunk[]; callCount: number; note: string | null; scorecard: ScorecardRow[]; totalMatched: number; complete?: boolean } | null> =
    reviewAllowed && transcriptsInScope
      ? (async () => {
          // Anchor "yesterday" / "last 3 days" / an omitted year to the user's
          // real calendar (their zone) so consultant audits are date-accurate.
          // The 20-minute sync keeps the call data current; a day matches the
          // calls whose created_at falls inside it in the user's zone. Inheriting
          // the conversation's filter (e.g. "audit james calls" right after
          // "today's calls") makes the deep audit read that day's calls in FULL
          // rather than a diluted history-wide sample.
          const known = await knownConsultants(db, orgId);
          const filter = resolveReviewFilterWithHistory(query, callHistory, { referenceDate: todayISO, knownConsultants: known, timeZone });
          if (!filter.isReview) return null;
          emit({ stage: "searching", label: `Pulling every call from ${describeFilter(filter)}` });
          const res = await fetchCallsByFilter(db, orgId, filter, { maxCalls: 25, maxTokens: 140_000, timeZone });
          return { filter, ...res };
        })().catch((e) => {
          console.error("[orchestrator] call-review path failed:", e instanceof Error ? e.message : e);
          return null;
        })
      : Promise.resolve(null);

  // The authorized performance lookup does not depend on rewritten queries
  // or ranked chunks. Start it before the search waits on either one.
  const wantsPerformance = !aggregateOnly && plan.wantsPerformance && performanceAllowed(scope, gates);
  const performancePromise = wantsPerformance
    ? fetchPerformanceBlock(db, orgId, { query, keyConcepts: intent.keyConcepts, entities: intent.entities, needsNumbers: intent.needsNumbers })
    : Promise.resolve(null);
  void performancePromise.catch(() => {});

  // 2. Search queries: intent's (already discriminative) or the rewrite stage.
  let queries = intent.searchQueries.length ? intent.searchQueries : [query];
  const priorTurns = history.filter((m) => m.role === "user" || m.role === "assistant").length;
  if (!explicitAggregate && !intent.searchQueries.length && features.queryRewrite && (priorTurns > 1 || query.trim().split(/\s+/).length > 6)) {
    emit({ stage: "rewriting", label: "Refining the question" });
    queries = await rewriteQueries(query, history, prompts.query_rewrite, "fast");
  }
  const rewritten = queries.length > 1 || queries[0] !== query;

  // 3. Lane plan (lib/knowledge-scopes → planLaneWeights): Auto = policy weight ×
  //    intent weight (either can silence a lane) with Business Reality floored at
  //    0.5; a fixed knowledge scope ("Playbooks", "All Brain" …) sets the lanes.
  const laneWeights: Record<Lane, number> = plan.weights;
  const active = plan.active;
  const includeRaw = plan.includeRaw;
  emit({ stage: "searching", label: `Searching ${active.map((l) => LANE_LABEL[l]).join(" · ")}`, lanes: active });

  // 4. Parallel lane searches (one embedding per query, shared across lanes).
  const perLane = Math.max(10, Math.min(120, intelligence.laneCandidates));
  let firstQueryEmbedding:number[]|undefined;
  let laneResults: { lane: Lane | "raw"; chunks: LaneChunk[] }[];
  try {
    const embeddings = queries.map((q) => embed(q));
    const jobs: Promise<{ lane: Lane | "raw"; chunks: LaneChunk[] }>[] = [];
    const searchLane = async (lane: Lane | "raw", classes: string[]) => {
      const searches = await Promise.allSettled(
        queries.map(async (q, i) =>
          hybridSearchLane({
            orgId,
            query: q,
            scope,
            classes,
            matchCount: Math.ceil(perLane * (lane === "reality" ? 1 : 0.75)),
            fullTextWeight: retrieval.fullTextWeight,
            semanticWeight: retrieval.semanticWeight,
            rrfK: retrieval.rrfK,
            queryEmbedding: await embeddings[i],
          })
        )
      );
      const lists = searches.flatMap(search => search.status === "fulfilled" ? [search.value] : []);
      for (const search of searches) {
        if (search.status === "rejected" && !isSearchTimeout(search.reason)) throw search.reason;
      }
      if (!lists.length) throw searches.find(search => search.status === "rejected")?.reason;
      return { lane, chunks: interleave(lists, perLane) };
    };
    for (const l of active) jobs.push(searchLane(l, LANE_CLASS[l]));
    if (includeRaw) jobs.push(searchLane("raw", ["raw_archive"]));
    // Start every query's lane searches as soon as its own vector is ready.
    // The final merge still sees the same ordered lists and strict embed errors.
    const [searches, vectors] = await Promise.all([Promise.allSettled(jobs), Promise.all(embeddings)]);
    firstQueryEmbedding = vectors[0];
    laneResults = searches.flatMap(search => search.status === "fulfilled" ? [search.value] : []);
    for (const search of searches) {
      if (search.status === "rejected" && (!isSearchTimeout(search.reason) || !laneResults.some(lane => lane.chunks.length))) {
        throw search.reason;
      }
    }
  } catch (e) {
    if (e instanceof Error && e.message === LANE_RPC_MISSING) {
      // Pre-migration: classic pipeline, same output shape.
      const legacy = await runRetrieval({ orgId, query, history, scope, settings, onStatus: opts.onStatus });
      return wrapLegacy(legacy, intent, mode, auto, dateNote);
    }
    throw e;
  }

  // 5. Object metadata for boosting + labelling (one query).
  const objectIds = Array.from(new Set(laneResults.flatMap((r) => r.chunks.map((c) => c.object_id)).filter((x): x is string => !!x)));
  const objects = await getObjectsByIds(db, orgId, objectIds);

  const annotate = (c: LaneChunk, lane: Lane | "raw", rank: number, via: "search" | "relationship", relatedTo?: string): OrchestratedChunk => {
    const o = c.object_id ? objects.get(c.object_id) : undefined;
    const meta = o ? objectMeta(o) : null;
    const { boost, finalScore } = scoreCandidate({
      rank,
      laneWeight: lane === "raw" ? 0.3 : laneWeights[lane],
      lane,
      chunkDomain: c.domain,
      object: meta,
      policy,
      intent,
      via,
    });
    return { ...c, lane, object: meta, rank, boost, finalScore, via, relatedTo };
  };

  const byLane = new Map<Lane | "raw", OrchestratedChunk[]>();
  for (const r of laneResults) {
    const list = r.chunks
      // Expired / historical objects are dropped for "current" asks unless nothing else exists.
      .map((c, i) => annotate(c, r.lane, i + 1, "search"))
      .filter((c) => !c.object || eligibleKnowledge(c.object,intent.timeScope));
    byLane.set(r.lane, list.sort((a, b) => b.finalScore - a.finalScore));
  }

  // 6. Relationship expansion (1 hop from the strongest objects).
  let expandedCount = 0;
  if (features.relationshipExpansion && objects.size > 0) {
    const topObjectIds = Array.from(byLane.values())
      .flat()
      .sort((a, b) => b.finalScore - a.finalScore)
      .map((c) => c.object_id)
      .filter((x): x is string => !!x)
      .filter((x, i, arr) => arr.indexOf(x) === i)
      .slice(0, 6);
    const edges = await listRelationshipsFor(db, orgId, topObjectIds, "confirmed");
    const related = new Map<string, string>(); // relatedObjectId → via ref
    for (const e of edges) {
      const [from, to] = topObjectIds.includes(e.source_object_id) ? [e.source_object_id, e.target_object_id] : [e.target_object_id, e.source_object_id];
      if (!topObjectIds.includes(to) && !objects.has(to)) related.set(to, objects.get(from)?.ref ?? from);
      else if (!topObjectIds.includes(to)) related.set(to, objects.get(from)?.ref ?? from);
    }
    const relatedIds = Array.from(related.keys()).slice(0, 8);
    if (relatedIds.length) {
      emit({ stage: "expanding", label: "Following connected knowledge" });
      // A fixed knowledge scope keeps connected knowledge inside its lanes
      // ("Playbooks" never pulls a Reality object in through an edge).
      const expansionClasses = plan.restrictToActive
        ? [...active.flatMap((l) => LANE_CLASS[l] as string[]), ...(includeRaw ? ["raw_archive"] : [])]
        : undefined;
      try {
        const [more, extraObjects] = await Promise.all([
          hybridSearchLane({ orgId, query: queries[0], queryEmbedding: firstQueryEmbedding, scope, classes: expansionClasses, objectIds: relatedIds, matchCount: 12, fullTextWeight: retrieval.fullTextWeight, semanticWeight: retrieval.semanticWeight, rrfK: retrieval.rrfK }),
          getObjectsByIds(db, orgId, relatedIds),
        ]);
        for (const [k, v] of extraObjects) objects.set(k, v);
        const seen = new Set(Array.from(byLane.values()).flat().map((c) => c.id));
        more.forEach((c, i) => {
          if (seen.has(c.id)) return;
          const lane = laneOfClass(c.intelligence_class);
          const ann = annotate(c, lane, i + 3, "relationship", related.get(c.object_id ?? "") ?? undefined);
          byLane.set(lane, [...(byLane.get(lane) ?? []), ann].sort((a, b) => b.finalScore - a.finalScore));
          expandedCount++;
        });
      } catch {
        /* expansion is optional */
      }
    }
  }

  // 7. Lane-balanced candidate pool → rerank → lane-balanced final selection.
  const pool = balancedPool(byLane, retrieval.matchCount, 3);
  let top: OrchestratedChunk[];
  if (features.rerank && pool.length > retrieval.rerankTopN) {
    emit({ stage: "reranking", label: "Ranking the best evidence" });
    // Rerank only a lane-balanced, score-sorted WINDOW rather than the whole
    // pool: the LLM reranker's prompt (and latency, which is paid before the
    // first token) grows with the candidate count, and our finalScore already
    // pre-orders the pool, so the true top-N almost always lives in the window.
    const rerankInput = pool.slice(0, Math.max(retrieval.rerankTopN * 3, 24));
    const topN = isCreativeRequest(query) ? Math.min(rerankInput.length, retrieval.rerankTopN * 2) : retrieval.rerankTopN;
    const ranked = await rerank(query, rerankInput, topN, () => {
      emit({ stage: "reranking", label: "Continuing with the search results" });
    });
    const byId = new Map(pool.map((c) => [c.id, c]));
    top = ranked.map((r) => ({ ...(byId.get(r.id) ?? (r as OrchestratedChunk)), score: r.score }));
  } else {
    top = pool.sort((a, b) => b.finalScore - a.finalScore).slice(0, retrieval.rerankTopN);
  }
  // Guarantee each strongly-weighted lane with candidates keeps a seat.
  for (const l of active) {
    if (laneWeights[l] < 0.6) continue;
    const cands = byLane.get(l) ?? [];
    if (!cands.length || top.some((c) => c.lane === l)) continue;
    const best = cands[0];
    const dominant = top.map((c, i) => ({ c, i })).filter((x) => x.c.lane !== l).sort((a, b) => a.c.finalScore - b.c.finalScore)[0];
    if (dominant) top[dominant.i] = best;
    else top.push(best);
  }

  const confidence = confidenceFrom(top);
  // Fresh creative work should see more than one document when alternatives exist.
  if (isCreativeRequest(query)) {
    if (opts.avoidChunkIds?.length && !isCreativeRevision(query)) {
      const { data } = await db.from("chunks").select("document_id").eq("org_id", orgId).in("id", opts.avoidChunkIds.slice(0, 80));
      const seen = new Set((data ?? []).map(r => r.document_id));
      // A soft penalty preserves highly relevant evidence, even when it is the
      // only verified case. It never introduces out-of-scope sources.
      top = top.map(c => ({ c, noveltyScore: (c.score ?? c.finalScore) * (seen.has(c.document_id) ? 0.8 : 1) }))
        .sort((a, b) => b.noveltyScore - a.noveltyScore).map(x => x.c);
    }
    top = uniqueEvidence(top, true).slice(0, retrieval.rerankTopN);
  }

  // 8. Parent expansion for fuller context (keeps the annotation).
  let final = top;
  if (retrieval.expandParents && top.some((c) => c.parent_id)) {
    emit({ stage: "expanding", label: "Gathering full context" });
    const parents = await expandParents(top);
    final = top.map((c, i) => ({ ...c, id: parents[i].id, content: parents[i].content, metadata: parents[i].metadata, parent_id: parents[i].parent_id }));
  }
  if (aggregateOnly) final = final.filter(c => c.source_type !== "transcript" && c.source_type !== "call_score");
  final = uniqueEvidence(final, isCreativeRequest(query));

  // 8.5 Full-call transcript depth. Two sources of full calls converge here:
  //     (a) the STRUCTURED review path (step 1b) — EVERY call matching a named
  //         date / consultant / practice type, pulled in full; and
  //     (b) the SEMANTIC path — a "review this call" ask finds the right calls but
  //         usually only their best few chunks (often the summary = opening +
  //         closing), so replace those top calls with their WHOLE transcript.
  //     The structured full calls REPLACE the semantic transcript results for the
  //     same calls (dedupe by document_id) and lead the Business Reality lane; a
  //     call the structured path already pulled in full is NOT double-expanded.
  final=final.filter(c=>!c.object||eligibleKnowledge(c.object,intent.timeScope));
  const review = await reviewPromise;
  const reviewDocIds = new Set((review?.chunks ?? []).map((c) => c.document_id));

  // (b) semantic transcript expansion — over the calls the structured path did
  //     NOT already own (avoid double-expand and duplicate chunks).
  const semantic = reviewDocIds.size
    ? final.filter((c) => !(c.source_type === "transcript" && reviewDocIds.has(c.document_id)))
    : final;
  // Finding a useful excerpt in a call does not mean the user requested a
  // full call audit. Unconditional expansion used to send ~200k input tokens
  // even for a short service question, drowning the relevant policy evidence.
  const needsTranscriptDepth = !aggregateOnly && gates.callReview && reviewGate &&
    (!!review || reviewThread || /\b(calls?|transcripts?|consultants?)\b/i.test(query));
  if (needsTranscriptDepth && !isCreativeRequest(query) && semantic.some((c) => c.source_type === "transcript")) {
    emit({ stage: "expanding", label: "Reading the full call transcript" });
    const annByDoc = new Map<string, OrchestratedChunk>();
    for (const c of semantic) {
      if (c.source_type === "transcript" && !annByDoc.has(c.document_id)) annByDoc.set(c.document_id, c);
    }
    const expanded = await expandTranscripts(orgId, semantic, { maxCalls: 6, maxTokens: 90000 });
    final = expanded.map((c) => {
      if (c.source_type !== "transcript") return c as OrchestratedChunk;
      const ann = annByDoc.get(c.document_id);
      return ann ? { ...ann, id: c.id, content: c.content, metadata: c.metadata, parent_id: c.parent_id } : (c as OrchestratedChunk);
    });
  } else {
    final = budgetEvidence(semantic);
  }

  // (a) prepend the structured full calls as high-priority Business Reality
  //     (reality lane) chunks, keeping their DB ids so [id] citations resolve and
  //     the sources event / citation validation treat them like any transcript.
  if (review && review.chunks.length) {
    const reviewAnnotated: OrchestratedChunk[] = review.chunks.map((c, i) => ({
      ...c,
      object_id: null,
      intelligence_class: "business_reality",
      domain: null,
      rrf_score: 0,
      lane: "reality" as const,
      object: null,
      rank: i + 1,
      boost: 0,
      finalScore: 1, // placed directly, not scored against the candidate pool
      via: "search" as const,
    }));
    final = [...reviewAnnotated, ...final];
  }

  // 9. Known disagreements: `contradicts` edges with BOTH ends in context (the
  //    compiler confirms one on a CONFLICT verdict; reviewers confirm others).
  //    The model is told which side carries more authority and that the other
  //    exists, instead of silently picking one.
  const contextObjectIds = Array.from(new Set(final.map((c) => c.object_id).filter((x): x is string => !!x)));
  const [contradictions, perf] = await Promise.all([
    contextObjectIds.length > 1 ? listContradictionsAmong(db, orgId, contextObjectIds) : Promise.resolve([]),
    performancePromise,
  ]);
  const conflicts = contradictions.length ? pairConflicts(contradictions, objects) : [];
  const performanceBlock = perf?.block ?? "";
  const performanceMetrics: MetricRow[] = perf?.metrics ?? [];

  const lanes: LaneSummary[] = [...active, ...(includeRaw ? (["raw"] as const) : [])].map((l) => ({
    lane: l,
    label: l === "raw" ? "Raw Archive" : LANE_LABEL[l],
    weight: l === "raw" ? 0.3 : laneWeights[l],
    candidates: byLane.get(l)?.length ?? 0,
    selected: final.filter((c) => c.lane === l).length,
  }));
  if (wantsPerformance) {
    lanes.push({ lane: "performance", label: LANE_LABEL.performance, weight: laneWeights.performance, candidates: performanceBlock ? 1 : 0, selected: performanceBlock ? 1 : 0 });
  }

  const objectsInContext = Array.from(new Map(final.filter((c) => c.object).map((c) => [c.object!.ref, { ref: c.object!.ref, name: c.object!.name, lane: c.lane }])).values());

  emit({ stage: "retrieved", label: `Retrieved ${final.length} source${final.length === 1 ? "" : "s"}${expandedCount ? ` (+${expandedCount} connected)` : ""}`, count: final.length });

  const disagreements = buildDisagreementsBlock(conflicts);
  // When the structured path ran, tell the model the transcript set is EXHAUSTIVE
  // (all N calls, not a sample) so the answer reviews every one, and surface the
  // count/note/filter on the output. The note leads the context, before the
  // Business Reality lane where the transcripts sit.
  const callReview = review ? { count: review.callCount, note: review.note, filter: review.filter, timeZone, scorecard: review.scorecard, complete: review.complete !== false } : undefined;
  const structuredNote =
    review && review.scorecard.length
      ? [
          `STRUCTURED CALL SET — ${review.totalMatched} call${review.totalMatched === 1 ? "" : "s"} match ${describeFilter(review.filter)}. This roster is COMPLETE and authoritative (NOT a sample): report these exact counts and per-call scores. Full transcripts for ${review.callCount} of them are included below for deep review${review.totalMatched > review.callCount ? "; for any not deep-read, use the scorecard row and offer to pull that consultant's transcripts" : ""}.`,
          consultantSummaryContext(review.scorecard),
          `SCORECARD — every matching call (date time | consultant → prospect | practice | call sequence | original call outcome | score | band | current CRM status | closing type | duration). Dates and times are ${timeZone} local and AUTHORITATIVE. A "Call date:" line or the date in a transcript [locator] is the source's UTC/reported value and can be a day off; always report the scorecard's date and time:`,
          `Current CRM status and closing type override the model's original call_outcome in historical reports or transcripts. Pending means no confirmed outcome yet.`,
          `For a call report/list, include separate table columns for Call / Follow-up, Original Call Outcome (Follow Up / Lost / Closed / Unknown), Current CRM Status, and Closing Type (High Ticket / Low Ticket / Unclassified), alongside time, consultant, prospect, practice, score, band and duration. Never drop these fields merely because values repeat. Call 2+ means a follow-up conversation; original outcome Follow Up means the call ended needing follow-up, including on Call 1. These are different facts. Unknown sequence must stay Unknown, never infer Call 1 from row order.`,
          ...review.scorecard.map((r, i) => `${i + 1}. ${r.date || "?"}${r.time ? ` ${r.time}` : ""} | ${r.consultant} → ${r.prospect || "?"} | ${r.practice || "-"} | ${r.callSequence || "Unknown"} | ${r.originalOutcome || "Unknown"} | ${r.score ?? "?"}/100 | ${r.band || "-"} | ${r.outcome || "Pending"} | ${r.closingType || "Unclassified"} | ${r.duration ?? "?"} min`),
        ].join("\n")
      : "";
  return {
    chunks: final,
    effectiveQuery: queries.join(" | "),
    rewritten,
    sourceTypes: scope.sourceTypes,
    confidence,
    intent,
    mode,
    auto,
    lanes,
    contextBlock: [dateNote, structuredNote, buildLaneContext(final), disagreements].filter(Boolean).join("\n\n\n"),
    performanceBlock,
    performanceMetrics,
    conflicts,
    objects: objectsInContext,
    annotated: final,
    fallback: false,
    callReview,
  };
}

// ---------------------------------------------------------------------------
// Context assembly
// ---------------------------------------------------------------------------

const LANE_ORDER: (Lane | "raw")[] = ["reality", "learning", "playbook", "platform", "performance", "raw"];
const LANE_HEADER: Record<Lane | "raw", string> = {
  reality: "BUSINESS REALITY — what is true / what happened (your evidence)",
  learning: "ORGANIZATIONAL LEARNING — what PractiScale tried, what happened, what we learned",
  playbook: "PLAYBOOKS — frameworks we believe in (present as frameworks, not proven facts)",
  platform: "PLATFORM INTELLIGENCE — how each platform works",
  performance: "PERFORMANCE MEMORY — structured results",
  raw: "RAW ARCHIVE — unprocessed source material (low authority)",
};

function chunkHeader(c: OrchestratedChunk): string {
  const o = c.object;
  if (o) {
    const cur = o.status === "historical" ? "HISTORICAL" : o.status === "archived" ? "ARCHIVED" : o.current ? "current" : "EXPIRED";
    const bits = [
      `${o.ref} · ${o.name}`,
      [o.intelligence_class, o.domain, o.object_type, o.subtype].filter(Boolean).join("/"),
      `authority ${o.authority}`,
      o.founder_endorsement ? `endorsement ${o.founder_endorsement}` : "",
      o.internal_validation !== "unvalidated" ? `validation ${o.internal_validation}` : "",
      cur,
      c.relatedTo ? `connected via ${c.relatedTo}` : "",
    ].filter(Boolean);
    return `⟨${bits.join(" · ")}⟩`;
  }
  const md = (c.metadata ?? {}) as Record<string, unknown>;
  const bits = [
    "business reality",
    typeof c.source_type === "string" ? c.source_type.replace(/_/g, " ") : "",
    typeof md.title === "string" ? md.title : typeof md.filename === "string" ? md.filename : "",
    typeof md.category === "string" ? md.category : "",
  ].filter(Boolean);
  return `⟨${bits.join(" · ")}⟩`;
}

/** Lane-grouped context: every chunk keeps its [id] for citations plus an identity header. */
export function buildLaneContext(chunks: OrchestratedChunk[]): string {
  const groups = new Map<Lane | "raw", OrchestratedChunk[]>();
  for (const c of chunks) groups.set(c.lane, [...(groups.get(c.lane) ?? []), c]);
  const parts: string[] = [];
  for (const lane of LANE_ORDER) {
    const list = groups.get(lane);
    if (!list || !list.length) continue;
    parts.push(`### ${LANE_HEADER[lane]}\n\n${list.map((c) => `[${c.id}] ${chunkHeader(c)}\n${currentCallEvidence(c.content, c.source_type, (c.metadata ?? {}) as Record<string, unknown>)}`).join("\n\n---\n\n")}`);
  }
  return parts.join("\n\n\n");
}

/**
 * De-duplicated contradiction pairs among the objects in context (the compiler
 * writes `contradicts` both ways). Edges with an end outside `objects` are
 * dropped; the higher-authority side comes first.
 */
export function pairConflicts(
  edges: { source_object_id: string; target_object_id: string; note: string | null }[],
  objects: Map<string, Pick<ObjectMeta, "ref" | "name" | "authority">>
): ConflictPair[] {
  const seen = new Set<string>();
  const out: ConflictPair[] = [];
  for (const e of edges) {
    const s = objects.get(e.source_object_id);
    const t = objects.get(e.target_object_id);
    if (!s || !t || e.source_object_id === e.target_object_id) continue;
    const key = [e.source_object_id, e.target_object_id].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const party = (o: Pick<ObjectMeta, "ref" | "name" | "authority">): ConflictParty => ({ ref: o.ref, name: o.name, authority: o.authority });
    const sFirst = authorityWeight(s.authority) > authorityWeight(t.authority) || (authorityWeight(s.authority) === authorityWeight(t.authority) && s.ref <= t.ref);
    const note = e.note ? e.note.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    out.push({ a: party(sFirst ? s : t), b: party(sFirst ? t : s), note: note || null });
  }
  return out;
}

/** The KNOWN DISAGREEMENTS block appended after the lane-grouped context ("" when none). */
export function buildDisagreementsBlock(pairs: ConflictPair[]): string {
  if (!pairs.length) return "";
  const lines = pairs.map((p) => {
    const note = p.note ? p.note.replace(/[.;:,\s]+$/, "") : "";
    return `- [${p.a.ref}] "${p.a.name}" (authority ${p.a.authority}) disagrees with [${p.b.ref}] "${p.b.name}" (authority ${p.b.authority})${note ? ` — ${note}` : ""}. Reason with the higher-authority, more current source and say that the other exists.`;
  });
  return `### KNOWN DISAGREEMENTS — sources above that contradict each other\n\n${lines.join("\n")}`;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function interleave(lists: LaneChunk[][], limit: number): LaneChunk[] {
  const seen = new Set<string>();
  const out: LaneChunk[] = [];
  const maxLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
  for (let i = 0; i < maxLen && out.length < limit; i++) {
    for (const list of lists) {
      const c = list[i];
      if (c && !seen.has(c.id)) {
        seen.add(c.id);
        out.push(c);
        if (out.length >= limit) break;
      }
    }
  }
  return out;
}

function confidenceFrom(chunks: RetrievedChunk[]): number | null {
  const scores = chunks.map((c) => c.score).filter((s): s is number => typeof s === "number");
  if (!scores.length) return null;
  const top = scores.slice(0, 3);
  return Math.max(0, Math.min(1, top.reduce((a, b) => a + b, 0) / top.length));
}

/** The classic pipeline's output in the orchestrator's shape; `dateNote` still leads the context. */
function wrapLegacy(legacy: RetrievalOutput, intent: Intent, mode: WorkMode, auto: boolean, dateNote: string): OrchestrationOutput {
  const annotated: OrchestratedChunk[] = legacy.chunks.map((c, i) => ({
    ...c,
    object_id: null,
    intelligence_class: "business_reality",
    domain: null,
    rrf_score: 0,
    lane: "reality",
    object: null,
    rank: i + 1,
    boost: 0,
    finalScore: 1 / (i + 10),
    via: "search",
  }));
  return {
    ...legacy,
    intent,
    mode,
    auto,
    lanes: [{ lane: "reality", label: LANE_LABEL.reality, weight: 1, candidates: legacy.chunks.length, selected: legacy.chunks.length }],
    contextBlock: [dateNote, buildLaneContext(annotated)].filter(Boolean).join("\n\n\n"),
    performanceBlock: "",
    performanceMetrics: [],
    conflicts: [],
    objects: [],
    annotated,
    fallback: true,
    callReview: undefined,
  };
}
