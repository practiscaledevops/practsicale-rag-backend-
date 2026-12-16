/** Existing Scoring reports are the default evidence, not a request to score calls again. */
export type ResearchEvidenceMode = 'saved_scoring' | 'transcript_audit';
export function researchEvidenceMode(query: string): ResearchEvidenceMode {
  const explicit = /\b(?:re[ -]?scor(?:e|ing)|re[ -]?analy[sz]e\s+(?:(?:all|every|the|selected)\s+)?(?:calls?|transcripts?)|independent(?:ly)?\s+(?:transcript\s+)?audit|audit\s+(?:the\s+)?raw\s+transcripts?|(?:calls?|transcripts?)\s+(?:again|from\s+scratch)|verify\s+(?:the\s+)?(?:scoring|scorecard|QA)\s+(?:judgments?|analysis)\s+against\s+(?:the\s+)?(?:raw\s+)?transcripts?)\b/gi;
  for (const match of query.matchAll(explicit)) {
    // Test the local request, not the whole prompt. A later "but verify ..."
    // must still select an audit even when the first clause rejects rescoring.
    const before = query.slice(Math.max(0, match.index! - 100), match.index!)
      .split(/\b(?:but|however|yet|lekin|magar)\b|[.!?;,:\n]/i).at(-1) ?? '';
    const after = query.slice(match.index! + match[0].length, match.index! + match[0].length + 35);
    if (/\b(?:not|don['’]?t|never|without|avoid|no|rather than|instead of|mat)\s+(?:[a-z-]+\s+){0,5}$/i.test(before)) continue;
    if (/^\s+(?:(?:is\s+)?not\s+(?:required|needed|requested)|(?:mat|nahin?|nhi)\s+(?:kar|ker)\w*)\b/i.test(after)) continue;
    return 'transcript_audit';
  }
  return 'saved_scoring';
}
