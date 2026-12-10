/** Existing Scoring reports are the default evidence, not a request to score calls again. */
export type ResearchEvidenceMode = 'saved_scoring' | 'transcript_audit';
export function researchEvidenceMode(query: string): ResearchEvidenceMode {
  const explicit = /\b(?:re[ -]?scor(?:e|ing)|re[ -]?analy[sz]e\s+(?:(?:all|every|the|selected)\s+)?(?:calls?|transcripts?)|independent(?:ly)?\s+(?:transcript\s+)?audit|audit\s+(?:the\s+)?raw\s+transcripts?|(?:calls?|transcripts?)\s+(?:again|from\s+scratch)|verify\s+(?:the\s+)?(?:scoring|scorecard|QA)\s+(?:judgments?|analysis)\s+against\s+(?:the\s+)?(?:raw\s+)?transcripts?)\b/gi;
  for (const match of query.matchAll(explicit)) {
    const before = query.slice(Math.max(0, match.index! - 70), match.index!);
    if (/\b(?:do not|don't|dont|never|without|avoid|no need to|mat)\s+(?:[a-z]+\s+){0,4}$/i.test(before)) continue;
    return 'transcript_audit';
  }
  return 'saved_scoring';
}
