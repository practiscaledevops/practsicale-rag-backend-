// GET /api/v1/capabilities — the capability manifest: what the Brain can do for
// a consumer app's users (chat features, work modes, knowledge sources, jobs,
// extraction, model tiers, connectors), so the spoke renders its permission
// editor from the Brain instead of a hard-coded list. See
// src/lib/capability-manifest.ts for the shape and how it is built.
//
// Auth:  Authorization: Bearer psk_...  (any valid key)
// Scope: the manifest is FILTERED to the calling key — it only lists what this
//        key's own scope could ever grant (no chat features for a retrieve-only
//        key, no call reviews / deep audits without transcripts in scope, only
//        the connectors granted to this key). org_id is resolved SERVER-SIDE.
// Returns: { version, generatedAt, groups: [{id,label}], capabilities: [...] }
//          No secrets, no org content. Cache: private, max-age=300.

import {grantedManifestConnectors} from "@/lib/auth/manifest-connectors";
import { resolveContext, AuthError } from "@/lib/auth/context";
import { buildCapabilityManifest } from "@/lib/capability-manifest";

export const runtime = "nodejs";

export async function GET(req: Request) {
  // Require a valid key (resolves + records usage); the key's scope then
  // decides what the manifest offers.
  let ctx;
  try {
    ctx = await resolveContext(req);
  } catch (e) {
    const err = e as AuthError;
    return Response.json({ error: err.message }, { status: err.status ?? 401 });
  }

  const connectors = await grantedManifestConnectors(ctx.orgId, ctx.key.id, req.signal);
  const manifest = buildCapabilityManifest({
    capabilities: ctx.key.capabilities ?? [],
    sourceTypes: ctx.key.source_types ?? [],
    dataSourceIds: ctx.key.data_source_ids ?? [],
    collectionIds: ctx.key.collection_ids ?? [],
    connectors,
  });

  return Response.json(manifest, { headers: { "cache-control": "private, max-age=300" } });
}
