import { describe, it, expect } from "vitest";
import {
  parseCallReviewFilter,
  resolveDate,
  resolveDateRange,
  applyCallReviewFilter,
  detectPracticeType,
  detectConsultants,
  describeFilter,
  assembleCallSet,
} from "@/lib/call-review";
import type { RetrievedChunk } from "@/lib/retrieval";

// The data's newest call_date, used as the anchor for "today"/"yesterday" and
// an omitted year (calls are dated in the data, not by the wall clock).
const REF = "2026-09-22";
const parse = (q: string) => parseCallReviewFilter(q, { referenceDate: REF });

describe("complete operational count filters",()=>{
  it.each(["1 to 11 November 2026", "1st to 11th Nov 2026", "November 1–11, 2026", "from 1 November to 11 November 2026", "between November 1 and November 11, 2026"])("preserves both natural calendar endpoints: %s",range=>{
    expect(resolveDateRange(range,"2026-11-10")).toEqual({from:"2026-11-01",to:"2026-11-11"});
  });
  it("counts LT calls independently of CRM closure, and applies closed only for closings",()=>{
    expect(parseCallReviewFilter("What is the total of LT calls from 1 to 11 November 2026 across all consultants?",{referenceDate:"2026-11-10"})).toEqual({isReview:true,dateFrom:"2026-11-01",dateTo:"2026-11-11",ticketCategory:"low_ticket"});
    expect(parse("total HT closings")).toEqual({isReview:true,ticketCategory:"high_ticket",crmStatus:"closed",dateBasis:"outcome"});
    expect(parse("number of not closed calls")).toEqual({isReview:true,crmStatus:"not_closed"});
    expect(parse("total pending calls")).toEqual({isReview:true,crmStatus:"pending"});
    expect(parse("total follow up calls")).toEqual({isReview:true,originalOutcome:"FOLLOW_UP"});
    expect(parse("total calls")).toEqual({isReview:true});
  });
  it("does not turn a requested full summary into a closed-only or single-ticket roster",()=>{
    const f=parse("give me report of yesterday calls with follow ups high ticket and low ticket closings, closed not closed and pending");
    expect(f.ticketCategory).toBeUndefined();expect(f.crmStatus).toBeUndefined();expect(f.originalOutcome).toBeUndefined();
  });
  it("enforces ticket, source, tenant, timestamp and nullable-pending predicates in the database",()=>{
    const calls:unknown[]=[];const q:any={};for(const method of ["eq","gte","lte","lt","or","ilike"])q[method]=(...args:unknown[])=>{calls.push([method,...args]);return q;};
    applyCallReviewFilter(q,"tenant",{isReview:true,ticketCategory:"low_ticket",crmStatus:"pending",dateFrom:"2026-11-01",dateTo:"2026-11-11"},"Asia/Karachi");
    expect(calls).toContainEqual(["eq","org_id","tenant"]);expect(calls).toContainEqual(["eq","source_type","transcript"]);expect(calls).toContainEqual(["eq","metadata->>ticket_category","low_ticket"]);expect(calls).toContainEqual(["or","metadata->>call_status.is.null,metadata->>call_status.eq.pending"]);expect(calls).toContainEqual(["gte","metadata->>call_date","2026-11-01"]);expect(calls).toContainEqual(["lte","metadata->>call_date","2026-11-11"]);
  });
});

describe("resolveDate — every accepted format resolves to the call_date shape", () => {
  it("ISO", () => expect(resolveDate("review 2026-09-22 calls", REF)).toBe("2026-09-22"));
  it("Month Day", () => expect(resolveDate("review the September 22 calls", REF)).toBe("2026-09-22"));
  it("Month Day, Year (explicit year wins over the reference)", () =>
    expect(resolveDate("calls on September 22, 2025", REF)).toBe("2025-09-22"));
  it("abbreviated month + ordinal", () => expect(resolveDate("Sept 22nd calls", REF)).toBe("2026-09-22"));
  it("Day Month", () => expect(resolveDate("review the calls from 22 September", REF)).toBe("2026-09-22"));
  it("Day-ordinal Month", () => expect(resolveDate("the 22nd September calls", REF)).toBe("2026-09-22"));
  it("Day abbreviated-month", () => expect(resolveDate("22 Sept calls", REF)).toBe("2026-09-22"));
  it("numeric M/D", () => expect(resolveDate("go through the 9/22 calls", REF)).toBe("2026-09-22"));
  it("numeric M/D/YYYY", () => expect(resolveDate("9/22/2025", REF)).toBe("2025-09-22"));
  it("tolerates D/M when the first number can't be a month", () => expect(resolveDate("22/9", REF)).toBe("2026-09-22"));
  it("relative today → the reference (newest call_date)", () => expect(resolveDate("review today's calls", REF)).toBe("2026-09-22"));
  it("relative yesterday → reference − 1 day (UTC, crosses no month here)", () =>
    expect(resolveDate("review yesterday's calls", REF)).toBe("2026-09-21"));
  it("omitted year uses the reference year, not the wall clock", () =>
    expect(resolveDate("June 29 calls", "2026-09-22")).toBe("2026-06-29"));
  it("no date present → undefined", () => expect(resolveDate("review the NEMT calls", REF)).toBeUndefined());
  it("a clock time is not mistaken for a date", () => expect(resolveDate("the 9:22 mark", REF)).toBeUndefined());
});

describe("detectPracticeType — the six known values, case-insensitive", () => {
  it("NEMT", () => expect(detectPracticeType("review the NEMT calls")).toBe("NEMT"));
  it("lower-case nemt", () => expect(detectPracticeType("the nemt ones")).toBe("NEMT"));
  it("Home Health", () => expect(detectPracticeType("home health calls")).toBe("Home Health"));
  it("Home Care (not confused with Home Health)", () => expect(detectPracticeType("the home care calls")).toBe("Home Care"));
  it("Assisted Living", () => expect(detectPracticeType("assisted living calls")).toBe("Assisted Living"));
  it("Phlebotomy", () => expect(detectPracticeType("phlebotomy")).toBe("Phlebotomy"));
  it("Other only when it clearly names a practice", () => {
    expect(detectPracticeType("review the Other calls")).toBe("Other");
    expect(detectPracticeType("practice type: other")).toBe("Other");
  });
  it("does not treat a bare 'other' as a practice type", () =>
    expect(detectPracticeType("review the other stuff too")).toBeUndefined());
  it("none present → undefined", () => expect(detectPracticeType("review James's calls")).toBeUndefined());
});

describe("detectConsultants — raw capitalised phrases in a consultant context", () => {
  it("possessive multi-word name", () => expect(detectConsultants("review James Ephrim's calls")).toEqual(["James Ephrim"]));
  it("single-name possessive", () => expect(detectConsultants("go through James's calls")).toEqual(["James"]));
  it("after the word consultant", () => expect(detectConsultants("which consultant Sherman Mathews called")).toEqual(["Sherman Mathews"]));
  it("name before 'calls'", () => expect(detectConsultants("list Kate Melody calls")).toEqual(["Kate Melody"]));
  it("calls for/by <name>", () => expect(detectConsultants("all calls by David Miller")).toEqual(["David Miller"]));
  it("ignores month names and practice-type words", () => {
    expect(detectConsultants("review the calls from 22 September")).toEqual([]);
    expect(detectConsultants("review the NEMT calls")).toEqual([]);
    expect(detectConsultants("review the Home Care calls")).toEqual([]);
  });
});

describe("parseCallReviewFilter — the isReview gate (review intent AND ≥1 filter dim)", () => {
  it.each([
    "give me report of all calls from 2026-06-19 to 2026-10-20",
    "show calls between 2026-06-19 and 2026-10-20",
    "list calls from 2026-10-20 through 2026-06-19",
  ])("preserves both endpoints of an explicit historical range: %s", query => {
    expect(parse(query)).toEqual({ isReview: true, dateFrom: "2026-06-19", dateTo: "2026-10-20" });
  });
  it("date + review verb", () => {
    expect(parse("review the calls from 22 September")).toEqual({ isReview: true, date: "2026-09-22" });
  });
  it.each(["check yesterdays calls", "check yesterdaycalls", "check yesterdayscalls", "yesterdaycalls", "todaycalls", "check yesterday's calls", "check on yesterday’s calls", "report on yesterday calls", "how did yesterday's calls go", "how many yesterday calls"])("routes casual dated reports: %s", (query) => {
    expect(parseCallReviewFilter(query, { referenceDate: "2026-10-20" })).toEqual({ isReview: true, date: query.includes("today") ? "2026-10-20" : "2026-10-19" });
  });
  it.each(["check tips for NEMT calls", "check how James handles calls", "write a post about yesterday calls"])("does not mistake coaching or content creation for a report: %s", (query) => {
    expect(parse(query).isReview).toBe(false);
  });
  it("consultant + review verb", () => {
    expect(parse("review James Ephrim's calls")).toEqual({ isReview: true, consultants: ["James Ephrim"] });
  });
  it("practice type + review verb", () => {
    expect(parse("review the NEMT calls")).toEqual({ isReview: true, practiceType: "NEMT" });
  });
  it("all three dims combine", () => {
    expect(parse("go through James Ephrim's NEMT calls on 9/22")).toEqual({
      isReview: true,
      date: "2026-09-22",
      consultants: ["James Ephrim"],
      practiceType: "NEMT",
    });
  });
  it("review verb but NO filter dim → not a structured review (falls back to semantic)", () => {
    expect(parse("review our pricing strategy")).toEqual({ isReview: false });
    expect(parse("go through the calls").isReview).toBe(false); // "the calls" but no date/consultant/practice
  });
  it("filter dim present but NO review intent → not a structured review", () => {
    // A normal sales question that happens to mention a consultant is not a review.
    expect(parse("what did James Ephrim's call cover about pricing").isReview).toBe(false);
  });
  it("empty query → { isReview: false }", () => {
    expect(parse("")).toEqual({ isReview: false });
  });
  it("relative 'yesterday' is anchored to the data, not the wall clock", () => {
    expect(parse("analyse yesterday's calls")).toEqual({ isReview: true, date: "2026-09-21" });
  });
});

describe("describeFilter", () => {
  it("joins the present dimensions", () => {
    expect(describeFilter({ isReview: true, date: "2026-09-22", consultants: ["James Ephrim"], practiceType: "NEMT" })).toBe(
      "2026-09-22 · James Ephrim · NEMT calls"
    );
    expect(describeFilter({ isReview: true, practiceType: "NEMT" })).toBe("NEMT calls");
  });
});

// ---- assembleCallSet (pure budget/exhaustiveness core) -----------------------

function chunk(over: Partial<RetrievedChunk> & { id: string; document_id: string }): RetrievedChunk {
  return { content: over.id, metadata: {}, parent_id: null, source_type: "transcript", ...over };
}
/** A full call in reading order: summary first, then body chunks. */
function call(doc: string, bodyCount: number, tk = 500): RetrievedChunk[] {
  const out = [chunk({ id: `${doc}-sum`, document_id: doc, metadata: { is_summary: true, tokens: tk } })];
  for (let i = 1; i <= bodyCount; i++) out.push(chunk({ id: `${doc}-b${i}`, document_id: doc, metadata: { tokens: tk } }));
  return out;
}
const ids = (chunks: RetrievedChunk[]) => chunks.map((c) => c.id);
const mapOf = (...calls: RetrievedChunk[][]) => new Map(calls.map((c) => [c[0].document_id, c]));

describe("assembleCallSet", () => {
  it("includes EVERY matching call in full when they fit", () => {
    const out = assembleCallSet(mapOf(call("A", 2), call("B", 1), call("C", 2)), 12, 200_000);
    expect(out.callCount).toBe(3);
    expect(out.totalMatched).toBe(3);
    expect(out.note).toBeNull();
    expect(ids(out.chunks)).toEqual(["A-sum", "A-b1", "A-b2", "B-sum", "B-b1", "C-sum", "C-b1", "C-b2"]);
  });

  it("caps at maxCalls and notes 'N of M' when more calls match", () => {
    const out = assembleCallSet(mapOf(call("A", 1), call("B", 1), call("C", 1), call("D", 1), call("E", 1)), 3, 200_000);
    expect(out.callCount).toBe(3);
    expect(out.totalMatched).toBe(5);
    expect(out.note).toBe(
      "Showing 3 of 5 matching calls (the largest set that fits); ask for a specific consultant or a narrower window for the rest."
    );
    expect(ids(out.chunks)).toEqual(["A-sum", "A-b1", "B-sum", "B-b1", "C-sum", "C-b1"]);
  });

  it("caps each call at its fair token share but always keeps summary + 1 body", () => {
    // 1 call, share = maxTokens = 1000; tokens 300 each. 300+300+300=900 ≤ 1000;
    // adding b3 (1200) exceeds → stop at b2.
    const out = assembleCallSet(mapOf(call("A", 3, 300)), 12, 1000);
    expect(ids(out.chunks)).toEqual(["A-sum", "A-b1", "A-b2"]);
    expect(out.note).toBeNull();
  });

  it("keeps summary + 1 even when the summary alone blows the share", () => {
    const A = [
      chunk({ id: "A-sum", document_id: "A", metadata: { is_summary: true, tokens: 5000 } }),
      chunk({ id: "A-b1", document_id: "A", metadata: { tokens: 5000 } }),
      chunk({ id: "A-b2", document_id: "A", metadata: { tokens: 5000 } }),
    ];
    const out = assembleCallSet(new Map([["A", A]]), 12, 100);
    expect(ids(out.chunks)).toEqual(["A-sum", "A-b1"]);
  });

  it("divides the budget fairly across several calls", () => {
    // 3 calls, budget 3000 → share 1000 each; tokens 500 → keep summary + b1 per call.
    const out = assembleCallSet(mapOf(call("A", 3, 500), call("B", 3, 500), call("C", 3, 500)), 12, 3000);
    expect(ids(out.chunks)).toEqual(["A-sum", "A-b1", "B-sum", "B-b1", "C-sum", "C-b1"]);
    expect(out.callCount).toBe(3);
  });

  it("stops including calls once even a summary+body would blow the TOTAL budget, and notes it", () => {
    // 4 huge calls (summary+body = 10k each), total budget 8k → only 1 call fits.
    const huge = (doc: string) => [
      chunk({ id: `${doc}-sum`, document_id: doc, metadata: { is_summary: true, tokens: 5000 } }),
      chunk({ id: `${doc}-b1`, document_id: doc, metadata: { tokens: 5000 } }),
      chunk({ id: `${doc}-b2`, document_id: doc, metadata: { tokens: 5000 } }),
    ];
    const out = assembleCallSet(mapOf(huge("A"), huge("B"), huge("C"), huge("D")), 12, 8000);
    expect(out.callCount).toBe(1);
    expect(out.totalMatched).toBe(4);
    expect(ids(out.chunks)).toEqual(["A-sum", "A-b1"]);
    expect(out.note).toContain("Showing 1 of 4 matching calls");
  });

  it("falls back to content length when a chunk carries no token count", () => {
    const A = [
      chunk({ id: "A-sum", document_id: "A", content: "x".repeat(2000), metadata: { is_summary: true } }), // ~500 tok
      chunk({ id: "A-b1", document_id: "A", content: "x".repeat(2000), metadata: {} }), // ~500 tok
      chunk({ id: "A-b2", document_id: "A", content: "x".repeat(2000), metadata: {} }), // ~500 tok
    ];
    // Budget 1100: 500 + 500 = 1000 ≤ 1100; adding b2 (1500) exceeds → stop.
    const out = assembleCallSet(new Map([["A", A]]), 12, 1100);
    expect(ids(out.chunks)).toEqual(["A-sum", "A-b1"]);
  });

  it("empty match set → no chunks, no note", () => {
    const out = assembleCallSet(new Map(), 12, 120_000);
    expect(out).toEqual({ chunks: [], callCount: 0, totalMatched: 0, note: null });
  });
});

describe('selection scope is separate from the requested analysis topic',()=>{
 const rootBrief='Analyze the latest 200 company-wide calls with verified recording times only, using the existing Call Scoring scores, phase breakdowns and saved analyses. Do not rescore calls or rerun transcript analysis. Read all 200 saved reports, not just a preview or retrieved sample. Show report coverage and recurring source-reported closing blockers, including ties and limitations. Separate consultant execution issues from prospect concerns. Deliver a practical coaching plan, a YouTube title, thumbnail text and a complete 5-minute spoken video script addressing the best-supported concern. Attribute QA judgments to Scoring and keep proposed advice separate from facts. Anonymize prospects; invent no results, guarantees or client quotes. Save the evidence for follow-up questions and rewrites.';
 it('preserves the exact production200-call all-status selection despite closing-blocker deliverables',()=>{const f=parse(rootBrief);expect(f).toMatchObject({latest:true,latestCount:200,verifiedTimesOnly:true});expect(f.crmStatus).toBeUndefined();});
 it.each(['Analyse my last 30 calls and help me create the video answering the most repetitive concern with thumbnail text, 5 mins video script, youtube title.','Analyze the latest 200 company-wide calls and explain closing blockers.','Review the latest 20 calls and create a closing coaching plan.','Analyze last 30 calls and write closing objection-handling scripts.'])('does not infer a closed-only roster from a coaching/writing topic: %s',q=>expect(parse(q).crmStatus).toBeUndefined());
 it.each(['Show latest 2 closed calls','Show the latest won calls','Show closed HT calls in November','Give me names of clients closed on HT for November','total HT closing','total HT closings'])('retains explicit Closed selection and operational closing reports: %s',q=>expect(parse(q).crmStatus).toBe('closed'));
 it('retains the original latest not-closed VSL selection',()=>expect(parse('Based on last call in the system which is not closed, write me 4mins of VSL.').crmStatus).toBe('not_closed'));
});
