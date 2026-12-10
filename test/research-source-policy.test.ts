import {expect,it} from 'vitest';
import {researchEvidenceMode} from '@/lib/jobs/research-source-policy';
it.each([
 'Analyze the latest 200 company-wide calls and create coaching and scripts.',
 'Use the saved Scoring app scores and complete analysis breakdown.',
 'Do not rescore calls. Read existing analysis.',
 "Don't re-analyze every call; use Scoring reports.",
 'Without an independent transcript audit, summarize the existing scores.',
 'Verify one quoted line against its transcript and make the script warmer.',
])('reuses existing analysis for ordinary analysis and explicit no-rescoring: %s',q=>expect(researchEvidenceMode(q)).toBe('saved_scoring'));
it.each([
 'Rescore all 200 calls against the playbook.',
 'Re-analyze every transcript from scratch.',
 'Run an independent transcript audit.',
 'Audit raw transcripts and compare the saved QA judgments.',
 'Verify Scoring judgments against the raw transcripts.',
])('requires an explicit independent audit request before new transcript analysis: %s',q=>expect(researchEvidenceMode(q)).toBe('transcript_audit'));
