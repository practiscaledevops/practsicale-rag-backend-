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

See the operational contracts below for source boundaries and release acceptance checks.


## Interactive chat and research contracts

The chatbot submits explicit preview/start protocol fields and its verified user
session on every research request. The proxy must not decide whether to forward
authorization, request IDs or history from a text classifier. Short clarification
answers change the selected scope while retaining the original deliverable.
A custom Other answer can replace the call count, consultant or period; it must
not fall back to unrelated retrieved excerpts.

Progress belongs to a user, chat and originating user turn. A global list of
saved jobs is not an instruction to run or attach them in every chat. Reloading
a completed or canceled run does not start it again. The job request ID is
stable across transient startup recovery; database uniqueness prevents duplicate
paid jobs. Completed answer references remain in saved message context, while
internal UUID markers are hidden in the rendered answer.

The authorized cancel endpoint is POST /api/v1/jobs/[id]/cancel. It changes the
job's active state with a conditional update and preserves evidence and history.
Workers check cancellation before later paid phases. An already in-flight
provider request may finish and be charged. Queued task history can remain in
the canceled job; it must not become eligible for a later claim.

Progress reads use the thin status projection. Full research tables and saved
evidence are loaded explicitly when opened/downloaded. Do not send the complete
transcript/research payload on every polling request.

## Current configuration and verified reuse

Chat startup reads current organization settings, active chat policy and the
selected encrypted provider credentials through current_chat_setup. Its database
function is SECURITY INVOKER and executable by service_role only. The regional
brain-chat-runtime-v1 gateway accepts a fixed operation and parameterized scope;
its existing JWT and server-key checks remain enabled. No current source grant
is inferred from configuration reuse. Completed configuration snapshots are not
cached: concurrent identical reads may share in-flight work only. Unavailable
current policy returns a retryable error instead of silently inventing defaults.

The verified reader cache stores positive, independently checked extraction
findings. A hit requires the same organization, current source/card fingerprint
and extraction policy, after current permissions and fresh source validation.
Partial/failed readers, stale revisions and unchecked findings are not cache
hits. A new writing brief may reuse verified findings; its new composition and
verification still run. Cache failure takes the normal reader path.

Interactive verification retries at most one temporary availability failure
using the identical draft, evidence and policy, within the request deadline.
A local timeout, transient service failure or malformed verifier response is
different from a checked unsupported verdict. Access/credit/rate-limit failures,
cancellation and actual unsupported claims do not trigger this availability
retry. Known usage is summed and unknown paid outcomes remain identified.

## Recording clock index

Only canonical Fathom recording.started_at establishes a recording clock.
Scheduled, imported and CRM-update timestamps do not establish call occurrence.
Positive facts in scoring_recording_times are bound to organization, document
revision, recording URL, calendar metadata and policy. Source ingestion warms
the clock best-effort; the resumable backfill CLI can warm historical records.
Unresolved checkpoint entries can suppress repeated checks only for an identical
source fingerprint; a changed source must be checked again.

Verified-time-only latest selection can rank the current positive clock index
without fetching every unresolved source on the interactive request. It keeps
boundary ties and discloses index coverage, exclusions and clock evidence age.
A valid verified recording clock can rank a record with no scoring calendar
date; the original missing calendar metadata is preserved. This selection is
not an exact global latest ranking including unverified records. Strict
include-unknown requests retain their ambiguity checks. Date-filter semantics
are separate and must not be changed by a latest-index optimization.

Latest live-report revisions include the clock index as well as document
revision. Otherwise a newly verified clock could change membership without
refreshing an already-open report. Ordinary date reports do not need that
extra clock-index read. A revision read failure is not an empty library.

## Release acceptance

Check source totals against their own database definitions, including distinct
sales-entry, reported-deal, client, call-date and outcome-date measures. Preserve
currency and period differences and reconciliation warnings. Verify actual
coaching/writing answers, word limits and follow-ups, not HTTP status alone.
A failed/withheld answer and a skipped follow-up remain a failed test attempt.

Browser acceptance includes automatic startup, custom clarification choices,
Stop, reload, switching unrelated chats, one attached completed result and an
edit of that result. Scope load evidence explicitly: 100 conversations using
one account are not 100 distinct users, and a 1,000-call preview is not 1,000
fully analyzed transcripts. Retain failed attempts and report observed median
and tail latency rather than a universal performance guarantee.

## Automatic scoring embedding recovery

Missing scoring-source embeddings are repaired through the existing
`scoring_sync_events` inbox and `/api/cron/jobs`; they are not chat analysis jobs
and do not create conversation cards. An internal `embedding_repair` operation
is accepted only through service-role RPCs. The external scoring webhook still
accepts only its existing upsert/delete operations, and ordinary inbox workers
exclude maintenance events. Recovery does not depend on the webhook secret.

After source publication, both new ingestion and unchanged-body replays check
whether that organization/source/record has NULL vectors and durably enqueue a
deduplicated maintenance event. Each cron discovery examines at most five
eligible record identities to recover publication/enqueue interruptions. With
no missing vectors there is no provider request. Discovery does not revive a
terminal failure for the same body revision; a changed document/body revision
can revive it, and pending/running events retain their leases and backoff.

One maintenance claim handles one record and at most 25 chunks. Current active
source ownership, the inbox lease and the database content/context/model/version
fingerprint protect every write. The worker uses strict real OpenAI
`text-embedding-3-large` vectors at 1024 dimensions/version 1, rejects a different
configured model/dimension and never substitutes zero or hash vectors. It
updates only missing `chunks.embedding` values through compare-and-set; it does
not reingest/delete source bodies, modify prompts, rebuild sales metrics or
write to GHL. Existing vectors and newer source revisions are not overwritten.

Provider/read requests share the maintenance deadline, including split-input
embedding requests and usage reservations. Queue checkpoint cleanup has its
own short deadline. Maintenance, scoring refresh and ordinary jobs start in
parallel with independent budgets; a maintenance failure returns an unavailable
diagnostic rather than a fake zero or aborting the ordinary job drain.

Transient failures and no-progress source races use durable exponential backoff
starting at one minute, capped at one hour unless the provider specifies a
longer `Retry-After`. Eight consecutive unsuccessful claims become an
inspectable `failed` maintenance event. Successful progress resets the failure
count and continues from the remaining NULL rows. Expired workers cannot
overwrite queue state; shared organization leases and the unique maintenance
identity prevent overlapping cron runs from claiming duplicate work. Inspect
`operation = 'embedding_repair'`, `status`, `attempts`, `next_attempt_at` and
`last_error` in the service-only inbox for operational diagnosis.

The service-only RPCs are defined by migrations
`20261210110542_scoring_embedding_repair.sql` and
`20261210114628_durable_scoring_embedding_recovery.sql`. The scoped repair CLI
remains an operational recovery tool; it is not the scheduled worker and must
not be replaced with the broader content/prompt reindex script.
