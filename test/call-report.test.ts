import { describe, expect, it } from "vitest";
import { renderCallReport, wantsStructuredCallReport } from "@/lib/call-report";
import { fetchCallsByFilter } from "@/lib/call-review";
import { resolveReviewFilterWithHistory } from "@/lib/call-review";
import type { SupabaseClient } from "@supabase/supabase-js";
describe("model-independent call reports", () => {
  it.each(["Summarize PractiScale's documented services. This is a concise quality check, not a request for a full course or long report.","Give me a report about our onboarding promise", "Summarize our hiring process"])("does not hijack general requests: %s",q=>expect(wantsStructuredCallReport(q)).toBe(false));
  it("keeps the date and clears the prior LT restriction for the actual 'yes all calls' follow-up",()=>{
    const history=[{role:"user",content:"what is the total number of LT calls taken by consultants from 1 nov to 11 nov 2026 give me full detyail"},{role:"user",content:"number of 10 nov calls"}];
    expect(wantsStructuredCallReport("yes all calls",history)).toBe(true);
    expect(resolveReviewFilterWithHistory("yes all calls",history,{referenceDate:"2026-11-10",knownConsultants:[]})).toEqual({isReview:true,date:"2026-11-10"});
    expect(wantsStructuredCallReport("and write a post",history)).toBe(false);
  });
  it("includes newly registered calls in totals while explicitly withholding transcript analysis", () => {
    const text=renderCallReport([{consultant:"Verification",prospect:"New call",date:"2026-10-20",time:"19:00",practice:"Home Care",score:40,band:null,outcome:"Closed",closingType:"High Ticket",originalOutcome:"Follow Up",callSequence:"Call 1",duration:2,indexingPending:true}],{isReview:true,date:"2026-10-20"},"Asia/Karachi");
    expect(text).toContain("1 call in");expect(text).toContain("still indexing");expect(text).toContain("not yet ready for content analysis");expect(text).toContain("| Total | 1 | 1 | 1 | 0 | 1 | 0 | 0 |");
  });
  it.each(["check yesterdaycalls", "check yesterdays calls", "yesterdaycalls", "give me report of yesterday calls", "how many calls yesterday"])("routes %s", q => expect(wantsStructuredCallReport(q)).toBe(true));
  it.each(["What is the total of LT calls from 1 to 11 November 2026 across all consultants?", "total low ticket calls this month", "count HT closings between 1 November and 11 November 2026", "number of pending calls", "Give me the total number of low-ticket calls", "how many follow up calls yesterday"])("routes complete ticket/status counts: %s",q=>expect(wantsStructuredCallReport(q)).toBe(true));
  it.each(["generate a report of low ticket calls this month","create a call summary for yesterday"])("handles report generation as a structured report: %s",q=>expect(wantsStructuredCallReport(q)).toBe(true));
  it.each(["give me tips for calls", "write a post about yesterday's calls", "analyze James calls yesterday", "why did this call fail"])("preserves analysis and creative intent: %s", q => expect(wantsStructuredCallReport(q)).toBe(false));
  it("never turns a failed read into zero calls", () => {
    const text = renderCallReport([], { isReview: true, date: "2026-10-19" }, "Asia/Karachi", false);
    expect(text).toContain("couldn't verify"); expect(text).not.toContain("| Total | 0");
  });
  it("renders valid Markdown with exact current fields and escaped names", () => {
    const text = renderCallReport([{ consultant: "A|B", prospect: "C", date: "2026-10-19", time: "20:00", practice: "Home Care", score: 42, band: null, outcome: "Pending", closingType: "High Ticket", originalOutcome: "Follow Up", callSequence: "Call 2", duration: 21 }], { isReview: true, date: "2026-10-19" }, "Asia/Karachi");
    expect(text).toContain("|---|---|"); expect(text).toContain("A\\|B");
    expect(text).toContain("| Total | 1 | 1 | 0 | 0 | 0 | 0 | 1 |");
    expect(text).toContain("2026-10-19 20:00"); expect(text).not.toContain("2026-10-18");
  });
  it("pages the one-row-per-call roster and distinguishes database failure from no matches", async () => {
    const documents = Array.from({ length: 501 }, (_, i) => ({ id: `doc-${i}`, metadata: { consultant_name: "A", created_at: "2026-10-19T12:00:00Z" } }));
    let fail = false;
    const db = { from: (table: string) => {
      let start = 0, end = 499;
      const q: Record<string, unknown> = {};
      for (const name of ["select", "eq", "ilike", "or", "gte", "lte", "lt", "order", "in"]) q[name] = () => q;
      q.range = (s: number, e: number) => { start = s; end = e; return q; };
      q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: table === "documents" ? documents.slice(start, end + 1) : [], error: fail ? { message: "unavailable" } : null }).then(resolve);
      return q;
    } } as unknown as SupabaseClient;
    const filter = { isReview: true, date: "2026-10-19" };
    const result = await fetchCallsByFilter(db, "org", filter, { maxCalls: 1, maxTokens: 1000 });
    expect(result.totalMatched).toBe(501); expect(result.scorecard).toHaveLength(501);
    fail = true;
    const failure = await fetchCallsByFilter(db, "org", filter, { maxCalls: 1, maxTokens: 1000 });
    expect(failure.complete).toBe(false); expect(failure.note).toContain("does not mean");
  });
});

it('labels latest reports as the current verified index and retains exclusions instead of implying global completeness',()=>{
 const text=renderCallReport([{consultant:'Kate',prospect:'Verified',date:'2026-12-10',time:'09:00',startedAt:'2026-12-10T04:00:00Z',practice:'Home Care',score:66,band:null,outcome:'Not Closed',closingType:'Low Ticket',originalOutcome:'Follow Up',duration:10}],{isReview:true,latest:true,latestCount:1,verifiedTimesOnly:true},'Asia/Karachi',true,2,{policy:'current_verified_index',requested:1,checkedRecordingTimes:10,unknownTimesExcluded:3,olderRecordsNotInspected:0,indexedClockRecords:10,totalSourceRecords:13,unindexedAtOrAfterCutoff:2,sourceMetadataCheckedAt:'2026-12-10T05:00:00Z'});
 expect(text).toContain('Latest calls among currently verified recording times');expect(text).toContain('3 unverified records excluded');expect(text).toContain('newer unverified calls may exist');expect(text).toContain('Latest included recording start: 2026-12-10T04:00:00Z');
});

it.each(['Summarize recurring concerns from the last 10 low ticket home care calls','What were the most repeated objections in the last10 low-ticket home-care calls?','Give me the most common pain points from the latest10 calls'])('does not replace interpretive latest-call requests with a roster: %s',q=>expect(wantsStructuredCallReport(q)).toBe(false));
