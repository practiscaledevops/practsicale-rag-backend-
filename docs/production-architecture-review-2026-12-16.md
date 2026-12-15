# Production architecture review — 16 December 2026

This review uses observed production failures, exact user prompts and primary engineering references. It is a release record, not a claim that every model, source or traffic level is certified.

## Engineering principles and project mapping

- [Anthropic: Building effective agents](https://www.anthropic.com/research/building-effective-agents): use the simplest composable workflow that solves a task, adding agent discretion where needed. Here: exact Payroll facts stay deterministic; call interpretation and writing use authorized Scoring evidence plus playbooks. More agents alone do not establish better answers.
- [OpenAI: Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices): use task-specific real-world evaluations and continuous human calibration. Here: preserve exact failing prompts, output requirements, source selection, model receipt and measured latency; routing tests do not certify prose quality.
- [Vercel: Workflows](https://vercel.com/docs/workflows): persisted steps, retries, resumability and observability support long-running tasks. The current project already has a durable job engine with scoped checkpoints, leases and cancellation. Migrating engines requires proving checkpoint/idempotency parity rather than starting existing analyses again.
- [Supabase: Query optimization](https://supabase.com/docs/guides/database/query-optimization): inspect execution plans and index actual filters/joins/order. Avoid speculative schema/index changes; measure the relevant read first. A connector catalog read and data authorization are separate responsibilities.

## Observed failures and changes in this release

| Layer | Evidence | Change | Verification |
| --- | --- | --- | --- |
| Normal prompt parsing | last10 and home-care could miss count/niche filters | Accept compact numeric counts and common hyphenated niche spellings | Exact selection regression cases |
| Evidence identity | Saved QA section text lost metadata linkage in the rendered context | Supply selected call, report and section IDs/headings together | Shuffled batch identities, full content, scope and access tests |
| Answer delivery | Actual 10-call concerns request produced 1,536 words, full roster and unrelated consultant totals | Task-specific output contract; reporting tables stay for reporting requests | Explicit word ceilings, detailed output and five-minute scripts remain supported |
| Context size | Ten-call coaching and script follow-ups reused about 230k evidence characters | Whole-section task projection where safe; no arbitrary text truncation or cohort changes | Source qualifications and full-detail fallback must be checked before release |
| Payroll connectivity | Live setter headcount failed; legacy payroll hostname returns NXDOMAIN. Vercel registers it as a redirect to the verified SalesOps domain | Use the same application's salesops.practicescalingsystems.com origin directly; HTTPS/known-host validation and redirects disabled; source citations updated | DNS and Vercel ownership checked; live authenticated browser retest required after deploy |
| Source recovery | Reader had untyped fetch failures, and an advisory wrapper could retry denied or invalid reports | At most one transient transport recovery within the existing owner deadline; no DNS, denial, malformed or wrong-scope retry | Transport, cancellation, time-budget, no-third-attempt and inflight isolation tests |
| Capabilities access | Production logs show background manifest refresh timeouts | One joined current connector-grant read; retained UI catalog marked stale | Fresh authorization remains mandatory; denied access cannot be widened |
| Telemetry | Concurrent usage stamps overwrote stale request counts | Coalesced bounded compare-and-set telemetry; uncertain writes not blindly retried | Concurrency, contention and timeout tests; remains best effort |
| Clarification UI | Numeric choice values could lose numbers | Preserve call counts, dates, percentages and decimals | Choice parsing regressions |
| Agent UI | Old runs displaced new runs after reload; drawer could duplicate polling and retain old scope results | Newest scoped runs retained; drawer reset/cancel and single current-job poller | Scope/reload/poller regressions |

## Release gates

1. Sync both main branches and preserve independent changes.
2. Run complete repository suites, typechecks and diff checks after integration.
3. Verify both production deployments are READY and canonical aliases match commits.
4. Retest normal call analysis, coaching and script follow-ups using the same source selection; inspect citations, requested length and material conflicts.
5. Retest Payroll headcount and team clarification with independent conversation scope.
6. Record exact answers and server answerReadyMs separately from browser observation bounds.
7. Do not claim 1,000-call or 100-user load completion from unit tests or one authenticated browser.

## Remaining validation boundaries

No unrestricted source grant, RLS bypass, raw transcript rescoring, GHL write or destructive database rebuild is part of this release. Historical refusals without saved rejected drafts do not reveal the exact verifier finding. A current success does not disprove those refusals. Provider variability requires repeated evaluations; observed latency changes are not universal SLA guarantees. Live ingestion health and backoffice queue health are reported separately from model answer quality. Database index migrations, queue-engine replacement and additional provider migrations require their own before/after evidence and compatibility checks.

## Read-only source health observed in this review

The registered Scoring source was active, with 72 successful and zero failed ingestion runs in the observed preceding 24 hours. There were 2,727 ready scorecard documents and 2,727 ready transcript documents. All 70,977 indexed chunks had embeddings. The 82 active playbooks and 28 business-reality objects had compiled content and document/embedding coverage. No queued/running job backlog was observed. These are a point-in-time index/queue health check, not an accuracy certification of source authors or an exact newest-clock completeness claim. Payroll remains a live bridge and is not represented by that registered-source count.

## Follow-up findings during live acceptance testing

The exact public-script prompt included an output privacy constraint (keep client names and employee data out). The report planner incorrectly treated employee data as a positive roster request. The routing view now strips clear output redaction directives while the original request remains intact for generation and verification; positive Payroll source requests and call-status/ticket/date filters are regression tested. Explicit turn/convert/transform-into-artifact requests resolve to writing. An existing founder-story heuristic regression was caught by the complete suite and corrected. Explicitly short coaching uses the existing bounded active-guidance profile without reducing selected-call QA evidence.

A browser reload also removed manual Retry report controls from persisted known source failures. The frontend now reconstructs that manual affordance only for exact known failure responses; it does not recreate receipts, source facts or automatic retries.
