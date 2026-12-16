import {expect,it} from 'vitest';
import {researchEvidenceMode} from '@/lib/jobs/research-source-policy';
it.each([
 'Analyze the latest 200 company-wide calls and create coaching and scripts.',
 'Use the saved Scoring app scores and complete analysis breakdown.',
 'Do not rescore calls. Read existing analysis.',
 'Analyse the latest 30 company-wide calls with verified recording times. Use the saved Call Scoring analysis, not a fresh transcript rescore.',
 'Use Scoring instead of re-analyzing calls. No independent transcript audit.',
 'Use saved reports rather than rescore the calls.',
 'Don’t rescore the 30 calls.',
 'Rescore mat kero. Use the saved analysis.',
 'An independent transcript audit is not required.',
 "Don't re-analyze every call; use Scoring reports.",
 'Without an independent transcript audit, summarize the existing scores.',
 'Verify one quoted line against its transcript and make the script warmer.',
])('reuses existing analysis for ordinary analysis and explicit no-rescoring: %s',q=>expect(researchEvidenceMode(q)).toBe('saved_scoring'));
it.each([
 'Rescore all 200 calls against the playbook.',
 'Do not rescore but verify Scoring judgments against the raw transcripts.',
 'No script needed. Run an independent transcript audit.',
 'Use the saved scores first, but rescore the calls.',
 'Re-analyze every transcript from scratch.',
 'Run an independent transcript audit.',
 'Audit raw transcripts and compare the saved QA judgments.',
 'Verify Scoring judgments against the raw transcripts.',
])('requires an explicit independent audit request before new transcript analysis: %s',q=>expect(researchEvidenceMode(q)).toBe('transcript_audit'));
