import {withModelRequest,abortableModelWork} from '@/lib/model-runtime';
// POST /api/v1/retrieve — raw scoped retrieval (no generation).
// For consumer apps that do their own generation but want the Brain's grounded chunks.
//
// Auth:  Authorization: Bearer psk_...
// Scope: capability 'retrieve' + the key's data scope.
// Body:  { query: string, matchCount?: number, expandParents?: boolean }
//
// Runs the same settings-driven pipeline as /api/v1/chat (query rewrite → route →
// hybrid search → rerank → parent expansion), so retrieval quality is identical.

import { runRetrieval } from "@/lib/pipeline";
import { loadSettings } from "@/lib/settings";
import { resolveContext, AuthError } from "@/lib/auth/context";
import { requireCapability, scopeFilters } from "@/lib/auth/scope";
import { checkRateLimit, rateLimitHeaders } from "@/lib/ratelimit";
import { z } from "zod";

export const runtime = "nodejs";
export const preferredRegion = ["sin1"];
// Query rewrite + LLM rerank over 40 passages + two DB passes per sub-query can
// exceed 30s on a cold function.
export const maxDuration = 60;

const RetrieveBody = z.object({
  query: z.string().trim().min(1).max(40_000),
  matchCount: z.unknown().optional(),
  expandParents: z.boolean().optional(),
});

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await resolveContext(req,{takeRateSlot:true});
    requireCapability(ctx.key, "retrieve");
  } catch (e) {
    const err = e as AuthError;
    return Response.json({ error: err.message }, { status: err.status ?? 401 });
  }

  const rl = ctx.rateLimit??await checkRateLimit(ctx.key.id, ctx.key.rate_limit_per_min);
  if (!rl.ok) {
    return Response.json(
      { error: "Rate limit exceeded. Try again shortly." },
      { status: 429, headers: rateLimitHeaders(rl) }
    );
  }

  const parsed = RetrieveBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "A JSON object with a non-empty query (up to 40,000 characters) is required." }, { status: 400 });
  }
  const { query, matchCount, expandParents: expand } = parsed.data;

  const requestSignal=AbortSignal.any([req.signal,AbortSignal.timeout(45000)]);
  try{return await abortableModelWork(withModelRequest(requestSignal,async()=>{
  const { settings } = await loadSettings(ctx.orgId);

  // A caller-supplied matchCount overrides the configured candidate pool, but is
  // clamped: an unbounded value would let a key force an arbitrarily heavy scan.
  const rawMatch = Number(matchCount);
  const boundedMatch = Number.isFinite(rawMatch)
    ? Math.min(200, Math.max(1, Math.floor(rawMatch)))
    : settings.retrieval.matchCount;

  // Per-request override of the two knobs a caller legitimately controls.
  const effective = {
    ...settings,
    retrieval: {
      ...settings.retrieval,
      matchCount: boundedMatch,
      expandParents: typeof expand === "boolean" ? expand : settings.retrieval.expandParents,
    },
  };

  const { chunks, effectiveQuery, rewritten, confidence } = await runRetrieval({
    orgId: ctx.orgId,
    query,
    scope: scopeFilters(ctx.key),
    settings: effective,
  });

  return Response.json(
    {
      query: effectiveQuery,
      rewritten,
      confidence,
      results: chunks.map((c) => ({
        id: c.id,
        content: c.content,
        source_type: c.source_type ?? null,
        document_id: c.document_id,
        metadata: publicMetadata(c.metadata),
        score: c.score ?? null,
      })),
    },
    { headers: rateLimitHeaders(rl) }
  );
  }),requestSignal);}catch{
    if(req.signal.aborted)return Response.json({error:'Request cancelled',code:'REQUEST_CANCELLED'},{status:499});
    return Response.json({error:'Current authorized knowledge could not be retrieved. Please retry; no empty or partial success has been substituted.',code:'SOURCE_RETRIEVAL_UNAVAILABLE',retryable:true},{status:503,headers:{...rateLimitHeaders(rl),'retry-after':'2'}});
  }
}

// Chunk metadata carries internal provenance (who uploaded it) that a spoke
// has no business seeing; keep the record/structural fields only.
const INTERNAL_METADATA_KEYS = new Set(["uploaded_by", "created_by", "member_id", "admin_email"]);
function publicMetadata(meta: unknown): Record<string, unknown> | null {
  if (!meta || typeof meta !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta as Record<string, unknown>)) {
    if (!INTERNAL_METADATA_KEYS.has(k)) out[k] = v;
  }
  return out;
}
