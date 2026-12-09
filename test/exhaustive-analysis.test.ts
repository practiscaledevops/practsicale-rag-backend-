import {it,expect} from 'vitest';
import {needsExhaustiveAnalysis,allHistoricalAnalysis,exhaustiveCoverageAnswer} from '@/lib/exhaustive-analysis';
import type {ScorecardRow} from '@/lib/call-review';
it.each(['Analyze ALL available historical sales data, including all call transcripts. Process the database in batches.','Analyze every eligible call, not just a sample.','Investigate every non-closed call in our entire sales history.'])('recognizes exhaustive scope: %s',q=>expect(needsExhaustiveAnalysis(q)).toBe(true));
it.each(['Coach Kate on this call','Analyze Team Mike show rate','What were all closings this month?'])('keeps ordinary analysis/reporting: %s',q=>expect(needsExhaustiveAnalysis(q)).toBe(false));
it('does not interpret negative December mention as a date restriction',()=>expect(allHistoricalAnalysis('Analyze ALL available historical sales data. Do not restrict analysis to December.')).toBe(true));
it('distinguishes inventory from classified transcripts and unique deals',()=>{const rows=[{date:'2026-07-01'},{date:'2026-12-01'},{date:null}] as ScorecardRow[];const answer=exhaustiveCoverageAnswer(rows,true);expect(answer).toContain('roster | 3');expect(answer).toContain('2026-07-01');expect(answer).toContain('Full transcripts classified for this request | 0');expect(answer).toContain('call-record counts, not unique sales');expect(answer).toContain('No background job has been started');});
it('does not present an incomplete roster as complete or zero',()=>{expect(exhaustiveCoverageAnswer([],false)).toContain('could not establish');expect(exhaustiveCoverageAnswer([],false)).not.toContain('roster | 0');});

it.each([
 'Analyze all available source materials including sales call transcripts, then develop 10 complete video scripts.',
 'Do not analyze every available call. Write an email about our services.',
 'Analyze all available source materials, including calls, for a creative strategy.',
])('does not hijack a writing or source-research brief: %s',q=>expect(needsExhaustiveAnalysis(q)).toBe(false));
