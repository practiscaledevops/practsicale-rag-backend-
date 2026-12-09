# Company RAG reliability: request planning and evidence contracts

Updated 2026-12-09. This change preserves the existing hybrid index, access model, ingestion workflow and connected-source readers. It does not modify GHL or mark unvalidated teaching as approved company proof.

## Request execution

1. Resolve the latest user task against user-requested conversation scope. Prior assistant numbers are not evidence.
2. Distinguish the final deliverable from its research inputs: exact report, finished writing, coaching, analysis or a larger build/workflow.
3. Ask one focused question if competing interpretations materially change selected records or the requested action. Deterministic ambiguity checks are free; the existing semantic intent interpreter can also return a clarification before retrieval. Missing optional filters alone do not require a question.
4. For explicit operational facts, use authorized structured readers. For writing/coaching, combine selected source facts with relevant guidance. Do not substitute a company-wide total, another source or an inventory after a read failure.
5. Preserve consultant, team, dates, ticket, source and latest-N selection across supported follow-ups. Source switches retain the existing subject and period.
6. Verify generated factual claims and citation IDs using the existing repair/check workflow. Prompt contracts distinguish factual premises from proposed advice and creative language.

## Evidence roles

| Evidence | Supports | Does not establish |
|---|---|---|
| Payroll structured reports | Current source-defined sales/pay, teams, setters, reviewed show-ups, attendance and fines | CRM agreement without an independent CRM read |
| Scoring metadata and transcripts | Call identity, actual occurrence time, score, original/current outcome and what was said | Pay, a complete sales ledger, or closing date inferred from call/upload date |
| Playbooks | Attributed methods and teaching | Tested PractiScale results merely because content was uploaded |
| Current company documents | Company claims within their recorded scope and verification labels | Current live Payroll/CRM figures from old text |
| Niche text matches | Candidate calls and reproducible source excerpts | Confirmed prospect niche when the term may describe a referral partner |

## Retrieval and source quality

The existing semantic/full-text retrieval and lane policies remain. Mixed-task routing retains factual and guidance sources rather than trusting one keyword-selected source. Clear writing intent wins over incidental words in a long research brief, while an explicit training/workflow build remains a build.

Current/default synthesis excludes draft, archived, rejected, future-effective and expired knowledge objects, including after relationship expansion. Historical retrieval can use dated historical objects with their labels. Unvalidated active playbooks remain usable as teaching; they are not silently promoted to validated proof.

Selected-call writing retains the exact full transcript set and adds a bounded, scoped company-document lookup. This supplement uses the existing indexed full-text RPC with a zero vector; it does not make an embedding or classification call. It overfetches 32 candidates, applies object validity, reserves relevant reality and playbook evidence when available, diversifies documents, and supplies at most eight guidance chunks. Missing guidance is disclosed separately from available call evidence.

Niche lookup uses the existing GIN full-text index, followed by literal source-text checks. Independent ID batches run with concurrency three; every chunk page is read. Calls are deduplicated by document ID. Index failure cannot become a zero count. Scope restrictions are repeated in the database queries.

## Prompts

`prompt-contracts.ts` adds a versioned, idempotent contract to active custom prompts and defaults at runtime. The company's existing prompt text remains. All ten active use cases received preserved-history revisions: chat, intent, router, query rewriting, classification, compilation, faithfulness, retrieval context, deduplication and learning detection.

Classification is not human approval. Compilation must retain exceptions, temporal scope, provenance and source claims. Learning detection cannot turn a generated recommendation into a validated experiment. Faithfulness should repair specific unsupported factual premises without demanding citations for every explicitly proposed action.

## Scale boundaries

- Normal retrieval ranks indexed candidates instead of putting the whole corpus into every prompt.
- Guidance context is bounded and diversified; exact call selection is bounded and uses verified occurrence evidence rather than upload/UUID order.
- Full historical analysis remains an explicit, tracked, paginated background workflow. Semantic top-k results never certify full-corpus coverage.
- Current access restrictions remain authoritative and cannot be widened by a classifier, source switch or writing task.
- Existing progress, receipts and timing logs remain; selected-call work now shows selection, transcript-reading and guidance-loading stages.

These are architectural safeguards, not a claim that production has been load-tested at 100x volume. Such a claim requires an isolated representative corpus, concurrent-user load tests, index/query-plan measurements and provider latency/cost evaluation. Existing caps and incomplete-coverage responses remain explicit.

## Verification

Regression coverage includes the exact saved 20k-character video brief; raw earnings wording; consultant/date/source follow-ups; semantic clarification before retrieval; multi-source writing/coaching; expired/rejected guidance; source-access narrowing; genuine historical A–H requests; pagination and bounded concurrency; recording-time ties and missing dates; no paid-provider calls in mocked tests.

Zero-budget live checks verify real source selection and indexed guidance without generating finished model replies. These checks must not be reported as a live evaluation of prose quality. No playbook was relabeled internally validated by this work.

## Design references

Hybrid retrieval uses metadata filters and ranked evidence rather than assuming that semantic similarity establishes full coverage. [OpenAI retrieval guide](https://developers.openai.com/api/docs/guides/retrieval).

The request-specific instruction and evidence roles keep company facts separate from source text and resolve conversational references before generation. [Microsoft RAG prompt engineering](https://learn.microsoft.com/azure/architecture/ai-ml/guide/rag/rag-prompt-engineering).

Evaluation must distinguish retrieval relevance/completeness from generated-answer quality. Passing a routing test does not certify a fluent or accurate live model response. [Microsoft RAG evaluation](https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/rag/rag-llm-evaluation-phase).


## Durable call-grounded deliverables (2026-12-09)

Large selected-call writing/coaching/analysis requests now offer a saved call_research job instead of forcing every transcript into a chat response. Preview checks exact source selection; missing recording times require an explicit verified-times-only choice or a different period. Starting snapshots IDs/cards and preserves the complete brief, source scope and total job budget. A unique request-ID index prevents duplicate paid starts.

Each call reuses paginated full-transcript loading, segmented extraction, literal quote validation, verification, fingerprints and lease-aware checkpoints. A separate dependent task composes and verifies the requested deliverable after source tasks finish. Interrupted paid attempts are retained as uncertain rather than charged again automatically. Failed or missing segments make coverage partial. The final draft is presented in the saved progress card; per-call evidence remains downloadable.

The synthesis context is bounded to 30 exact normalized concern-label groups and two quote excerpts per group. Counts include closed and non-closed fully reviewed calls, once per call. This is not automatic semantic synonym consolidation or proof of a universal most-common objection. Complete extraction remains saved separately. Existing Vercel queue cron runs every two minutes; no new worker service or 100x load certification is claimed.

Payroll-only advice uses the current structured reader and indexed company guidance directly, avoiding redundant model classification and transcript search. Generation and factual verification remain. Production timings are reported from live tests, not inferred from mocked tests.
