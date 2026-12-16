import {drainScoringEmbeddingRecovery} from "@/lib/connectors/embedding-recovery";
// GET /api/cron/jobs — drain queued job tasks. The serverless baseline runner:
// each run claims and processes as many tasks as fit in the budget, across all
// orgs. Overlapping runs are safe (tasks are claimed optimistically — a loser of
// the race gets nothing). For hours-long / high-throughput jobs, Trigger.dev
// drains the same queue in parallel (see docs/JOBS.md); this cron is the floor.
//
// SECURITY: protected by CRON_SECRET (Vercel Cron sends Authorization: Bearer …).

import { timingSafeEqual } from "node:crypto";
import { drainTasks } from "@/lib/jobs/engine";
import { drainScoringEvents } from "@/lib/connectors/scoring-events";

export const runtime = "nodejs";
export const maxDuration = 300;
const BUDGET_MS = 230_000;

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const deadlineAt = Date.now() + BUDGET_MS;
  // Independent budgets: maintenance failures cannot consume or abort the
  // ordinary job drain. Inbox workers coordinate through their shared org leases.
  // Pick up resumed work every minute without doubling maintenance traffic.
  // Preserve the existing maintenance cadence and authenticated manual run.
  const maintain=req.headers.get('user-agent')!=='vercel-cron/1.0'||new Date().getUTCMinutes()%2===0;
  const results=await Promise.allSettled([
    drainTasks({deadlineAt}),
    maintain?drainScoringEvents(Math.min(deadlineAt,Date.now()+90_000)):Promise.resolve(null),
    maintain?drainScoringEmbeddingRecovery(Math.min(deadlineAt,Date.now()+60_000)):Promise.resolve(null),
  ]);
  const names=['jobs','scoring_sync','embedding_recovery'];
  const unavailable=results.flatMap((result,index)=>result.status==='rejected'?[{component:names[index],error:'Background dependency unavailable; saved work is retained'}]:[]);
  return Response.json({maintenanceScheduled:maintain,ran:results[0].status==='fulfilled'?results[0].value:null,scoringRefreshed:results[1].status==='fulfilled'?results[1].value:null,embeddingRepairs:results[2].status==='fulfilled'?results[2].value:null,...(unavailable.length?{unavailable}:{})},{status:results[0].status==='rejected'?503:200});
}
