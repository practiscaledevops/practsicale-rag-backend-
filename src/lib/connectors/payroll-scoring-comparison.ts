import {isSelectedPayrollCoverage} from './selected-payroll-coverage';
import { z } from "zod";
import { detectConsultants, detectPracticeType, resolveDate, resolveDateRange, type ScorecardRow } from "@/lib/call-review";
import { needsSynthesis } from "@/lib/response-guidance";
import {planBusinessSources} from "./business-source-plan";
import {latestCallCount} from '@/lib/request-plan';
import {routingIntentText} from "@/lib/routing-intent";
import { localDate, todayIn } from "@/lib/timezone";

type Turn = { role: string; content: string; createdAt?: string };
type ComparisonRange = { from: string; through: string; closedOnly: boolean };
type Counts = { high: number; low: number };
type RecordingCounts = Counts & { entered:number; left:number; missing:number };
type ScoringCounts = Counts & { unclassified: number; starts?:RecordingCounts };

// History identifies the question, never a verified count. Only explain the
// report's units. New figures, names, changed filters and reconciliation
// requests still require fresh authorized reads.
export function comparisonExplanation(turns: readonly Turn[]): string | null {
  const [original, report, question] = turns.slice(-3);
  if (original?.role !== 'user' || report?.role !== 'assistant' || question?.role !== 'user' ||
      !planBusinessSources(routingIntentText(original.content)).payrollScoring ||
      !/^## HT\/LT comparison · \d{4}-\d\d-\d\d to \d{4}-\d\d-\d\d/m.test(report.content) ||
      !/^\| Combined HT \+ LT \| \d+ \| \d+ \| [+-]?\d+ \|/m.test(report.content)) return null;
  const closed = report.content.includes('Call Scoring · calls marked CRM Closed');
  if (!closed && !report.content.includes('Call Scoring · tagged calls')) return null;
  const text = question.content.trim().toLowerCase().replace(/[?!.،,]+/g,' ').replace(/\s+/g,' ').trim();
  if (!text || text.length > 200) return null;
  const roman = /^(?:(?:ye|yeh|dono|in mein|in mai) )?(?:difference|farq|faraq|gap|different) (?:kyu|kyun|kiu|kyon) (?:hai|ha|hain|hy)$/.test(text);
  const why = /^(?:why (?:are (?:they|these|(?:the )?(?:numbers|totals|counts)) (?:different|not matching)|(?:do|did) (?:they|these|(?:the )?(?:numbers|totals|counts)) (?:differ|not match)|don['’]?t (?:they|(?:the )?(?:numbers|totals|counts)) match|(?:the )?(?:difference|gap|discrepancy))|(?:please )?explain (?:the |this )?(?:difference|gap|discrepancy)|what does (?:this|that|the) (?:difference|gap) mean)(?: |$)/.exec(text);
  const rest = text.slice(why?.[0].length ?? 0);
  const missing = /^(?:(?:does (?:this|that|it) mean (?:that )?)?(?:(?:\d+ |some |any )?(?:sales|deals?|closings?|records?) (?:are |is )?missing|(?:we(?:'re| are) )?missing (?:\d+ |any )?(?:sales|deals?|closings?|records?))|are (?:we missing (?:\d+ |any )?(?:deals|records|sales)|(?:\d+ |any )?(?:sales|deals|records) missing))$/.test(rest);
  if (!roman && !missing && (!why || rest)) return null;
  if (roman) return 'Sirf counts ke farq se missing deals sabit nahi hotin. Payroll deals ko reporting date par ginta hai. Scoring '+(closed?'abhi Closed mark hui HT/LT calls':'har status ki HT/LT calls')+' ko call ki date par ginta hai. Ek deal ki kai calls ho sakti hain. Asal wajah ke liye har deal ko uski calls se match karna hoga.';
  return '**The gap alone cannot establish whether any deals are missing.** Sales Payroll counts deals by reporting date. Call Scoring counts '+(closed?'HT/LT calls currently marked Closed':'HT/LT calls across all statuses')+' by the date saved in Scoring. A verified recording can start on a different local date. Several calls can belong to one deal, and a call can occur in a different month from the sale.\n\nThe comparison only counted records. To identify missing deals, each sale would need to be matched to its calls using a shared identifier.';
}

const differenceFollowUp = /^(?:(?:and|so)\s+)?(?:(?:is|was) there (?:any |a )?(?:difference|gap)|what(?:['’]s| is) (?:the )?(?:difference|gap)|(?:do|did) (?:they|the totals) match|how (?:big|large) is the (?:difference|gap))(?: between (?:them|the two))?[?!.\s]*$/i;
const payrollPerformance = z.object({
  sales: z.array(z.object({
    ticket: z.enum(["high_ticket", "low_ticket"]),
    recorded_date: z.string().nullable(),
    ticket_assumed: z.boolean().optional(),
  })),
});

export function resolvePayrollScoringComparison(turns: readonly Turn[], timeZone: string, now = Date.now()):
  ComparisonRange | { clarification: string } | null {
  const requests = turns.filter(turn => turn.role === "user");
  const latest = requests.at(-1);
  if (!latest) return null;
  const followUp = differenceFollowUp.test(latest.content.trim());
  const request = followUp
    ? requests.slice(0, -1).reverse().find(turn => !differenceFollowUp.test(turn.content.trim()) && !/^(?:thanks|thank you|ok|okay|got it)[.!\s]*$/i.test(turn.content.trim()))
    : latest;
  if (!request) return null;
  const text = routingIntentText(request.content);
  if(isSelectedPayrollCoverage(text))return null;
  const sourcePlan=planBusinessSources(text);
  if(!sourcePlan.payrollScoring)return null;
  // Named multi-source intent must never silently collapse into one source.
  const unsupported={clarification:'I can compare dated workspace-wide HT/LT record counts from Sales Payroll and Call Scoring, with each source defined separately. Which dates and count scope should I use? Other metrics or per-call joins need a supported reader; no sources have been combined.'};
  if(sourcePlan.sources.includes('crm')||needsSynthesis(text)||latestCallCount(text)!==undefined||
    !/\b(?:calls?|closings?|closed|counts?|totals?|records?|deals?)\b/i.test(text)||
    /\b(?:commissions?|earnings?|salary|revenue|closed value|amounts?|scores?|percent(?:age)?|rates?|transcripts?|concerns?|objections?|scripts?)\b/i.test(text))return unsupported;
  const ht=/\b(?:ht|high[ -]ticket)\b/i.test(text),lt=/\b(?:lt|low[ -]ticket)\b/i.test(text);
  if(ht!==lt)return {clarification:'Should I compare both HT and LT record counts? This reader currently compares the two categories together; no single-ticket filter was silently broadened.'};
  const filters = text.replace(/\b(?:(?:sales )?payroll|call[ -]scoring(?: app)?|scoring(?: app)?)\b/gi, " ");
  if (/\b(?:ghl|go[ -]?high[ -]?level|teams?|consultants?|setters?|closers?|pending|not[ -]closed|lost|disqualified|hours?|minutes?|by each|(?:only|just) (?:my|our)|per (?:person|rep))\b/i.test(filters) ||
    detectPracticeType(filters) || detectConsultants(filters).length) {
    return { clarification: "This comparison supports workspace-wide HT/LT counts by date. I couldn’t apply the additional filters across both sources." };
  }

  const sentAt = Date.parse(request.createdAt ?? "");
  if (followUp && !Number.isFinite(sentAt) && !/\b20\d{2}\b/.test(text)) {
    return { clarification: "Which exact dates should I use for the Sales Payroll and Call Scoring comparison? The original request’s date isn’t available." };
  }
  const reference = Number.isFinite(sentAt) ? localDate(sentAt, timeZone) : todayIn(timeZone, now);
  const range = resolveDateRange(text, reference, timeZone);
  const day = range ? undefined : resolveDate(text, reference, timeZone);
  const dates = range ?? (day ? { from: day, to: day } : undefined);
  if (!dates) {
    return { clarification: "Which dates should I compare across Sales Payroll and Call Scoring?" };
  }
  return {
    from: dates.from,
    through: dates.to,
    closedOnly: /\b(?:closings?|closed|won)\b/i.test(text),
  };
}

export async function readPayrollScoringComparison(range: ComparisonRange, timeZone: string, readers: {
  payroll(): Promise<unknown>;
  scoring(): Promise<{ rows: readonly Pick<ScorecardRow, "outcome" | "closingType">[]; complete: boolean; starts?:RecordingCounts }>;
  signal: AbortSignal;
}) {
  const [payroll, scoring] = await Promise.allSettled([
    readers.payroll().then(data => {
      const { sales } = payrollPerformance.parse(data);
      return {
        high: sales.filter(row => row.ticket === "high_ticket").length,
        low: sales.filter(row => row.ticket === "low_ticket").length,
        undated: sales.filter(row => row.recorded_date === null).length,
        assumed: sales.filter(row => row.ticket_assumed).length,
      };
    }),
    readers.scoring().then(({ rows, complete, starts }): ScoringCounts => {
      if (!complete) throw new Error("Incomplete Call Scoring roster");
      const selected = range.closedOnly ? rows.filter(row => row.outcome === "Closed") : rows;
      const high = selected.filter(row => row.closingType === "High Ticket").length;
      const low = selected.filter(row => row.closingType === "Low Ticket").length;
      return { high, low, unclassified: selected.length - high - low, starts };
    }),
  ]);
  readers.signal.throwIfAborted();
  const pay = payroll.status === "fulfilled" ? payroll.value : undefined;
  const calls = scoring.status === "fulfilled" ? scoring.value : undefined;
  const difference = (a: number | undefined, b: number | undefined) =>
    a === undefined || b === undefined ? "—" : b > a ? "+" + (b - a) : String(b - a);
  const display = (label: string, a: number | undefined, b: number | undefined) =>
    `| ${label} | ${a ?? "Unavailable"} | ${b ?? "Unavailable"} | ${difference(a, b)} |`;
  const total = (counts: Counts | undefined) => counts && counts.high + counts.low;
  const payrollTotal = total(pay);
  const scoringTotal = total(calls);
  let summary = "A difference can only be verified when both source counts are available for the selected dates.";
  if (payrollTotal !== undefined && scoringTotal !== undefined) {
    const gap = Math.abs(scoringTotal - payrollTotal);
    summary = gap
      ? `Call Scoring has **${gap} ${scoringTotal > payrollTotal ? "more" : "fewer"} HT/LT ${gap === 1 ? "record" : "records"}** in total than Sales Payroll.`
      : "Both sources show the same combined HT/LT count.";
  }
  const starts=calls?.starts;
  const recordingNote=starts && range.closedOnly
    ? [
        `**By verified recording start (${timeZone})** · ${starts.high+starts.low} Closed calls (${starts.high} HT, ${starts.low} LT).`,
        starts.entered||starts.left ? `Using local starts instead of Scoring dates brings ${starts.entered} into this period and moves ${starts.left} out.` : '',
        starts.missing ? `Across all dates, ${starts.missing} Closed HT/LT calls lack verified times and are excluded from this alternative count.` : '',
      ].filter(Boolean).join(' ')
    : '';
  const scoringLabel = range.closedOnly ? "Call Scoring · calls marked CRM Closed" : "Call Scoring · tagged calls";
  return [
    `## HT/LT comparison · ${range.from} to ${range.through}`,
    summary,
    [
      `| Ticket type | Sales Payroll · recorded closings | ${scoringLabel} | Difference (Call Scoring − Payroll) |`,
      "| --- | ---: | ---: | ---: |",
      display("High ticket (HT)", pay?.high, calls?.high),
      display("Low ticket (LT)", pay?.low, calls?.low),
      display("Combined HT + LT", payrollTotal, scoringTotal),
    ].join("\n"),
    recordingNote,
    "Sales Payroll counts recorded deals. Call Scoring counts calls by the calendar date saved in the app, so multiple calls can relate to one deal. " +
      (range.closedOnly ? "The Call Scoring column includes calls currently marked CRM Closed." : "The Call Scoring column includes all CRM statuses, including follow-ups.") +
      " The difference is between record counts.",
    pay?.undated ? `Payroll assigned ${pay.undated} ${pay.undated === 1 ? "deal" : "deals"} to the reporting month without an exact closing date.` : "",
    pay?.assumed ? `Payroll used a default ticket category for ${pay.assumed} ${pay.assumed === 1 ? "deal" : "deals"}.` : "",
    calls?.unclassified ? `The totals exclude ${calls.unclassified} Call Scoring ${calls.unclassified === 1 ? "record" : "records"} without an HT/LT classification.` : "",
    [
      pay ? "[Sales Payroll](https://salesops.practicescalingsystems.com/admin) (Payroll reporting dates)" : "",
      calls ? `[Call Scoring](https://scoring.practicescalingsystems.com/) (indexed roster, saved call dates)` : "",
    ].filter(Boolean).join(" · "),
  ].filter(Boolean).join("\n\n");
}
