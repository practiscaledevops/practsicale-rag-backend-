# Background jobs

Call research runs as durable work rather than depending on a single chat
request. Supabase stores the selected calls, task state, evidence, checkpoints
and final result. A request can end while the saved job continues.

## Job types and current runners

| Type | Purpose | Runner |
| --- | --- | --- |
| `call_research` | Analyze selected calls, then produce and verify the requested coaching, analysis or writing | Vercel background kick plus jobs cron |
| `historical_sales_analysis` | Produce Reports A–H and deterministic coverage/statistics | Vercel background kick plus jobs cron |
| `deep_call_audit` | Existing audit handler | Trigger.dev when configured and deployed; otherwise Vercel |

The current production research configuration uses `JOB_CONCURRENCY=12`.
This is a limit **per drainer**, not a global limit of twelve provider requests.
The engine's code fallback is five. Overlapping kicks and cron runs share the
same atomically claimed queue; provider and usage limits remain separate.

`/api/cron/jobs` is scheduled every two minutes in `vercel.json`. Its function
limit is 300 seconds and its drain budget is shorter. The cron also drains
scoring events before ordinary jobs. Actual completion time depends on transcript
length, provider availability, evidence repair and queue load; no fixed
calls-per-minute completion guarantee is implied.

`dispatch.ts` deliberately excludes research and historical-analysis jobs from
Trigger.dev. Setting `TRIGGER_SECRET_KEY` alone does not move these job types
onto dedicated workers. A compatible worker deployment and an explicit,
tested dispatch change are required before enabling that path.

## Creating and recovering work

The chatbot forwards an authorized request through `POST /api/v1/jobs`.
The research UI previews the selected calls and starts them automatically;
there is no budget form or second spending-confirmation step. An ambiguous
consultant, period or recording-time selection still needs clarification.

Automatic starts send `budgetMode: "automatic"` and a stable UUID
`requestId`. Model usage remains durably metered and subject to configured
organization/provider limits. Automatic mode removes an artificial per-call
slice; it does not create unlimited provider credits or unbounded retries.
The API retains explicit `maxBudgetUsd` support for callers that require a
cap. A request cannot specify both modes.

A retry with the same request ID returns the saved job after rechecking its
owner, query and mode. It must not create another paid job. New jobs save the
verified immutable Brain requester ID as well as the source-account email.

The research plan saves exact selected document IDs and call metadata. Readers
fingerprint transcript content on first processing. This is a version check,
not an atomic snapshot of the external scoring database. Changed evidence must
not be mixed silently with saved findings or a saved draft.

## Worker phases

1. Recheck current access before source reads and paid work. The saved job is
   not a permanent permission grant.
2. Read every selected transcript in bounded segments. Save the attempted
   segment and its fingerprint before provider work.
3. Extract structured findings, validate literal source quotes and independently
   verify claims. Bounded repair may remove unsupported fields. Missing evidence
   remains unknown.
4. Persist verified findings and failure history. Continue in a later drain
   when the function has insufficient time for the next segment.
5. Compute Reports A–H, per-call coverage, counts and comparisons on the server.
   Repeated mentions or repeated segments do not become extra calls.
6. For `call_research`, classify recurring concerns in saved batches of at
   most twelve raw groups against at most forty existing canonical candidates.
   Independently verify memberships, then calculate frequencies from unions of
   call IDs. Unsafe or interrupted classifications remain separate.
7. Compose the requested deliverable only after all selected calls are fully
   analyzed. Save the draft before checking it, so a verification retry can
   reuse the draft. Word correction, factual repair and verification have
   distinct checkpoints and bounded attempts.
8. Finalize as completed only when the handler's required coverage and
   verification conditions pass. Otherwise retain a partial result and explain
   its limitations.

Automatic recovery can retry eligible failed or interrupted reader/composition
phases up to their recorded three-attempt bounds. Earlier unknown provider
outcomes remain conservatively recorded; a recovery is not proof that an
earlier attempt was free. Explicit-cap mode remains more conservative.
Semantic classification falls back to separate raw groups rather than
automatically repeating an uncertain classification.

## Current permission bridge

Research workers check all of the following:

- The current Brain API key still belongs to the job organization, is not
  revoked or expired, retains chat/transcript access, and has not narrowed the
  saved source scope.
- The current chatbot profile is active and has an admin or super-admin role.
- The mapped Payroll source account still holds the required reporting grant.

The backend calls the narrow frontend
`POST /api/internal/worker-access` endpoint using a server-only shared secret.
The endpoint returns only a verified active user ID. It does not expose the
frontend Auth service credential. Legacy saved source-email aliases are resolved
through the operator-configured mapping; ambiguous mappings fail closed.
No user session token is saved inside the job.

| Environment variable | Where | Purpose |
| --- | --- | --- |
| `WORKER_ACCESS_BRIDGE_KEY` | Backend and chatbot server environments | Shared secret for the narrow worker identity check |
| `CHATBOT_WORKER_ACCESS_URL` | Backend | HTTPS URL ending in `/api/internal/worker-access` |
| `SOURCE_ACCOUNT_ALIASES` | Backend | Verified Brain user ID to source-account email mapping |
| `PAYROLL_REPORTS_SERVER_KEY` | Backend | Existing source reporting checks |
| `JOB_CONCURRENCY` | Backend | Parallel task claims per drainer |
| `CRON_SECRET` | Backend | Protects the scheduled jobs route |

Store credentials as server-only encrypted environment variables. Deploy the
frontend identity endpoint before deploying workers that require it. Missing or
unavailable checks fail closed; do not bypass them to make a job finish.

## Progress and diagnosis

`GET /api/v1/jobs/[id]` exposes authorized saved progress. The React card polls
with a bounded request timeout and reconnects after transient failures.
A task being processed is different from a transcript being fully verified.
Finished partial jobs show actual analyzed-call coverage rather than a false
100% bar. A result with zero fully analyzed calls does not display eight empty
reports as if no sales concerns existed.

For an incomplete job, inspect the job status/error, task status/attempt count,
segment summary, failure history, saved composition stage, semantic receipts
and provider usage receipts. Do not infer success from the task counter alone.
A completed reader task may still contain unsuccessful segments.

Keep verified evidence when recovering known pre-provider budget refusals.
Do not clear every checkpoint, reset unknown usage receipts or create a new
job merely to make the progress card appear clean. A source fingerprint
mismatch, missing transcript, revoked permission or exhausted recovery bound
requires an explicit partial/error outcome.

## Implementation map

- `src/lib/jobs/engine.ts`: plan, claim, drain, counters and finalization.
- `src/lib/jobs/dispatch.ts`: actual runner selection.
- `src/lib/jobs/historical/handler.ts`: source readers and segment checkpoints.
- `src/lib/jobs/historical/verified-segment.ts`: extraction and evidence checks.
- `src/lib/jobs/historical/report.ts`: deterministic reports and coverage.
- `src/lib/jobs/research-evidence.ts`: full exact-label inventory and bounded quotes.
- `src/lib/jobs/semantic-concerns.ts`: reviewed semantic mappings and receipts.
- `src/lib/jobs/call-research.ts`: durable synthesis and final verification.
- `src/lib/jobs/worker-access.ts`: current worker authorization.
- `src/lib/jobs/research-followup.ts`: authorized edits of completed snapshots.

See [Agentic workflow](AGENTIC_WORKFLOW.md) for source boundaries and release
acceptance checks.
