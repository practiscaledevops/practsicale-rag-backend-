# Agentic workflow

The Brain separates source selection, evidence collection, deterministic
calculation, model interpretation and final verification. Agents perform bounded
tasks with saved state. They do not have unrestricted access to company systems.

## Source responsibilities

| Source | Use | Important boundary |
| --- | --- | --- |
| Sales Payroll | Sales reporting, people, teams, appointments, attendance, pay and other authorized reporting domains | Use the source's actual metric definition, period and current permission grant |
| GHL/CRM | Authorized CRM state and reconciliation | Read-only in this workflow; an opportunity's current state is not a historical closing event |
| Call Scoring | Call metadata, transcripts, scorecards, outcomes and coaching evidence | Call date, recording time, original outcome and current CRM status are separate fields |
| Company knowledge | Playbooks, policies and organizational guidance | Uploaded or retrievable material is not automatically approved, current or proven effective |

Structured reports establish business counts and amounts. Transcript retrieval
provides evidence for interpretation and writing; a semantic top-k sample must
not be represented as a complete company roster. Source conflicts are reported
with their respective definitions and dates rather than silently combined.

## Request and evidence path

The request planner preserves the requested subject, time range, call count and
deliverables across user follow-ups. Clarifications offer selectable choices
and a free-text option when a missing choice changes the data selection.
Ordinary writing without a call-analysis request should remain ordinary writing.

A small authorized request can run interactively. Large call-grounded work uses
the saved research workflow described in [Background jobs](JOBS.md). Its
selection is explicit, and source identities and current permissions are checked
before source and paid phases. Relative dates use the requester's time zone.
An unknown call time is not replaced by an import timestamp.

The pipeline distinguishes:

1. **Source records:** selected call IDs, metadata, transcript chunks and
   version fingerprints.
2. **Verified extraction:** literal quotes plus independently checked findings,
   with uncertainty retained.
3. **Deterministic reports:** counts, denominators, ticket/outcome splits,
   consultant comparisons and coverage derived from the selected call records.
4. **Semantic judgments:** independently reviewed mappings between equivalent
   concerns, with raw labels and membership retained.
5. **Finished deliverable:** the requested analysis, coaching or writing,
   checked against its evidence and output constraints.

## Recurring concerns and synthesis

The evidence context retains every exact normalized category-and-reason group;
it does not discard groups after the first thirty. Repeated segments count
once per call. Computed statistics, consultant metadata, execution
recommendations and comparisons accompany the inventory. Representative
quotes are bounded independently of the inventory and its counts.

Semantic classification handles up to twelve raw groups and forty candidate
canonical concerns per saved step. A proposal must cover each raw member
exactly once and may refer only to allowed candidates. A separate verifier
checks meaning and remedy equivalence. Rejected or uncertain members remain
separate; they are not deleted. Final counts are deterministic unions of call
IDs, not model-estimated frequencies.

Candidate selection is bounded. Equivalent concerns outside a candidate set
can remain separate, so this process does not prove global semantic
equivalence. A high frequency is descriptive evidence, not proof of a root
cause or consultant skill. Pending follow-ups are not confirmed lost deals.

The composer receives company guidance with source-role qualifications.
Recommendations are proposals rather than claims about existing policy.
Public-facing scripts must not expose client identities or confidential
company figures from private evidence.

## Persistence, recovery and follow-ups

Readers save segment progress. The composer separately checkpoints its
semantic state, draft, length correction, source-check issues and verified
answer. Deadlines cause continuation rather than requiring an open browser.
Eligible failures have bounded recorded retries; provider usage remains
metered even when an earlier outcome is unknown.

Completed-result edits reopen saved server evidence under matching current
organization, key, owner and source scope. They must identify the result as a
snapshot. A new-period or fresh-source question must not be answered by
presenting that saved snapshot as current data.

The current queue runs research work through Vercel kicks and cron with twelve
configured concurrent task workers per drainer. It is not a deployed
Trigger.dev research pool or a global provider-concurrency guarantee.

## Release acceptance

Use an immutable deployment and retain raw failures, retries, questions,
answers and timing records for each check. External release QA artifacts are
not stored in this repository; obtain the corresponding audit package from
the release operator rather than assuming a local artifact path exists.

- Preserve the exact original brief through rough wording, clarifications,
  pronouns, same-period requests and source switches.
- Confirm every requested source selection against its authorized complete
  roster; explicitly flag missing links, dates and recordings.
- Complete every required segment for a full-coverage claim. Zero or partial
  coverage must not be interpreted as zero concerns.
- Check literal citations, source attribution, original/current outcome
  separation, currencies, arithmetic and denominators.
- Exercise semantic paraphrases, same-category/different-remedy concerns,
  rejected mappings, rare concerns and interrupted classification.
- Interrupt after a saved draft and resume verification without unnecessarily
  regenerating it. Check stale-lease writes and bounded recovery.
- Verify current profile, API-key and source-permission revocation before
  further protected work. Keep the identity bridge server-only.
- Request a finished script and a follow-up rewrite. Check every requested
  deliverable, complete output length and public-facing confidentiality.
- Test interactive first turns and follow-ups under concurrent load. Report
  median, p95 and errors separately. This is not a substitute for testing many
  simultaneous research jobs, queue fairness or provider saturation.
- Fetch and reconcile main before release, preserve other developers' changes,
  deploy required endpoints before dependent workers, and verify the actual
  production revision.
- Run repository checks and live model evaluations on the final build. A
  passing mocked suite does not establish that every real model answer passes
  an independent factual judge.

Do not turn a previous release's test count or latency sample into a permanent
service guarantee. Current acceptance remains incomplete while the selected
job, final model responses, follow-up checks or final-build load test have
unresolved failures.
