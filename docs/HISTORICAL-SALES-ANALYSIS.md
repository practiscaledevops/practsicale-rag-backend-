# Historical sales analysis (Reports A–H)

Chatbot users with Deep call audits access can submit a full historical analysis prompt. The app previews the complete authorized Brain call roster, then requires an explicit maximum total model budget. Preview never starts paid work. The submit action has a persistent request ID and a database uniqueness constraint to prevent duplicate paid jobs on network retries.

## Scope and execution

The new job type is historical_sales_analysis. The call roster is paged in full (the current roster reader fails closed above its 10,000-record safety ceiling). One saved task is created per matching call. A narrowed key cannot be widened into a corpus audit. The original request and calendar zone are retained in job parameters.

Transcript-body chunks are paginated in full. Generated summary chunks are excluded. Source timestamps order chunks where supplied; unknown ordering remains visible in source metadata. Each call's available source is fingerprinted on first processing, split into lossless character segments, and processed without a per-call truncation. This is a frozen call-ID roster with per-call body fingerprints, not an atomic snapshot of external CRM data.

Every segment has an exact-quote validation pass and a separate model evidence check. Failed extraction, missing source text, unsupported claims, provider failure and insufficient budget remain explicit coverage gaps. Original call outcomes drive historical call statistics. Current CRM status is not silently treated as the original outcome or closing date.

## Budget and recovery

The total approved model budget is conservatively divided across the planned call tasks, capped at USD 1 per call. A call's allocation is divided across all its segments. Each extraction and evidence check share the same request-local allowance; the existing shared provider ledger and daily ceiling also apply. Unused allowances are not automatically moved to other tasks. A low cap may stop segments and yield a partial report.

The worker checkpoints an attempted segment before contacting a model and checkpoints its verified findings afterward. Normal deadline yields requeue saved work without consuming crash-recovery attempts. Completed segments are reused. An interrupted paid attempt with unknown result is not automatically repeated or charged again; it is marked incomplete for explicit review. Transcript mutation after a saved checkpoint fails closed rather than mixing source versions. Source Payroll reporting permission is rechecked for background processing.

Historical jobs currently use the deployed Vercel handler and the existing /api/cron/jobs schedule (every two minutes), avoiding a stale separately deployed Trigger.dev registry. Other audit types keep their existing runner choice. The cron and request kick share atomic queue claims. No GHL writes are used.

## Outputs

A: Master inventory of extracted reason labels, including rare and undetermined reasons, primary and secondary call counts, HT/LT counts and denominators.
B/C: Low/High Ticket reason inventories with ticket-specific denominators.
D: Transcript-supported consultant execution findings and evidence.
E: Prospect-related limitations assessed as not preventable (research judgments).
F: Company, offer, qualification and process findings.
G: Consultant-reported/client-stated reasons and reporting accuracy judgments with evidence; absent support stays unverifiable.
H: Frequency-ranked proposed corrective actions, with unquantified revenue impact explicitly stated.

The result also contains consultant, ticket, practice, month and offer-version statistics; original-outcome call counts; closed/non-closed comparisons; explicit opportunity-ID linkage coverage; complete call index and missing/partial/failed IDs. Current canonicalization groups exact normalized labels only: possible semantic synonyms remain visible rather than being silently merged. Primary cause is Undetermined when verified segments disagree. Multiple calls sharing a verified opportunity ID are identified, but unique-deal close/loss rates are not invented from incomplete links or snapshots. Historical policies are not inferred from current policy.

Complete per-call segment findings, source metadata, exact quotes, source hashes and errors are available as an authenticated streamed NDJSON download. The interactive result shows A–H without dropping rare rows. A completed task is not proof of complete analysis: the job is partial whenever a transcript/segment is missing, rejected or failed.

## API

POST /api/v1/jobs: {query, action:'preview', timeZone}.
POST /api/v1/jobs: {query, action:'start', maxBudgetUsd, requestId:UUID, timeZone}.
Both require the scoped Brain key plus the verified chatbot user token in x-chatbot-user-token. Historical actions require an active chatbot admin source identity and current Payroll reporting permission. Historical report reads/downloads also require the requesting source identity and key.
GET /api/v1/jobs/:id returns progress and aggregated reports.
GET /api/v1/jobs/:id?download=json streams NDJSON with the report and every task's per-call findings.

Apply migration 20261202000100_historical_audit_idempotency.sql before enabling paid starts. A full paid production run is separate from deployment and must have an explicitly approved spending cap. Offline tests mock model outputs and validate >2,500-call planning, >1,000-chunk pagination, Unicode losslessness, quote rejection, uncertainty, checkpoint recovery and budget failures.
