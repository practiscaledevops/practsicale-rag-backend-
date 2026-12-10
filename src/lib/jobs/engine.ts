// Generic background-job engine. A job fans out into tasks (handler.plan); a
// worker claims and runs one task at a time (handler.runTask); when all tasks
// finish, the handler aggregates them into a final report (handler.finalize).
//
// The engine is runner-agnostic: a Vercel cron drains a few tasks per minute,
// and a Trigger.dev task can drain continuously for hours. Nothing here depends
// on a single request completing. All writes go through supabaseAdmin (service
// role); routes resolve org server-side and never trust the client for org_id.

import { supabaseAdmin } from "@/lib/supabase";
import { JOB_HANDLERS } from "@/lib/jobs/handlers";

export type JobStatus = "queued" | "running" | "completed" | "partial" | "failed" | "canceled";
export type TaskStatus = "queued" | "running" | "completed" | "failed";

export interface Job {
  id: string;
  org_id: string;
  type: string;
  title: string;
  params: Record<string, unknown>;
  status: JobStatus;
  total_tasks: number;
  completed_tasks: number;
  failed_tasks: number;
  result: unknown;
  error: string | null;
  created_by: string | null;
  runner_ref: string | null;
  deadline_at: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface JobTask {
  id: string;
  job_id: string;
  org_id: string;
  idx: number;
  label: string;
  status: TaskStatus;
  input: Record<string, unknown>;
  result: unknown;
  error: string | null;
  attempts: number;
  phase?: string;
  callCount?: number;
  reportsRead?: number;
}

export interface PlannedTask {
  label: string;
  input: Record<string, unknown>;
}

/** A job type's behaviour. Register new data-source jobs here (see handlers.ts). */
export interface JobHandler {
  /** Split the job into tasks (each a bounded slice of work). */
  plan(job: Job): Promise<PlannedTask[]>;
  /** Run ONE task; return its structured result (stored on the task row). */
  runTask(job: Job, task: JobTask, context?: {deadlineAt?:number}): Promise<unknown>;
  /** Aggregate finished tasks into the job's final result. */
  finalize(job: Job, tasks: JobTask[]): Promise<{ status: JobStatus; result: unknown }>;
}

const JOB_COLUMNS =
  "id, org_id, type, title, params, status, total_tasks, completed_tasks, failed_tasks, result, error, created_by, runner_ref, deadline_at, created_at, updated_at, finished_at";
const TASK_COLUMNS = "id, job_id, org_id, idx, label, status, input, result, error, attempts";

function handlerFor(type: string): JobHandler {
  const h = JOB_HANDLERS[type];
  if (!h) throw new Error(`no job handler for type '${type}'`);
  return h;
}

/** Create a job row (status 'queued'), before planning its tasks. */
export async function createJob(input: {
  orgId: string;
  type: string;
  title: string;
  params: Record<string, unknown>;
  createdBy?: string | null;
  deadlineMinutes?: number;
}): Promise<Job> {
  const db = supabaseAdmin();
  const deadline_at = input.deadlineMinutes
    ? new Date(Date.now() + input.deadlineMinutes * 60_000).toISOString()
    : null;
  const { data, error } = await db
    .from("jobs")
    .insert({
      org_id: input.orgId,
      type: input.type,
      title: input.title,
      params: input.params,
      created_by: input.createdBy ?? null,
      deadline_at,
    })
    .select(JOB_COLUMNS)
    .single();
  if (error || !data) throw new Error(error?.message ?? "could not create job");
  return data as Job;
}

/** Plan a job: fan out into task rows and mark it running. Returns task count. */
export async function planJob(job: Job): Promise<number> {
  const db = supabaseAdmin();
  const planned = await handlerFor(job.type).plan(job);
  if (planned.length === 0) {
    await db
      .from("jobs")
      .update({ status: "completed", total_tasks: 0, result: { note: "No matching items." }, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", job.id);
    return 0;
  }
  const rows = planned.map((t, i) => ({ job_id: job.id, org_id: job.org_id, idx: i, label: t.label, input: t.input }));
  const { error } = await db.from("job_tasks").insert(rows);
  if (error) throw new Error(`plan insert failed: ${error.message}`);
  await db
    .from("jobs")
    .update({ status: "running", total_tasks: planned.length, updated_at: new Date().toISOString() })
    .eq("id", job.id);
  return planned.length;
}


async function claimNextTask(orgId?: string): Promise<JobTask | null> {
  const { data, error } = await supabaseAdmin().rpc("claim_recoverable_job_task", { p_org: orgId ?? null });
  if (error) throw new Error(error.message);
  return (data?.[0] as JobTask) ?? null;
}

async function getJobRow(jobId: string): Promise<Job | null> {
  const db = supabaseAdmin();
  const { data } = await db.from("jobs").select(JOB_COLUMNS).eq("id", jobId).maybeSingle();
  return (data as Job) ?? null;
}

/** All task pages are required for a corpus report; PostgREST defaults are not a full job. */
export async function allJobTasks(jobId:string,orgId:string,includeResults=true):Promise<JobTask[]>{
 const rows:JobTask[]=[];const seen=new Set<string>();
 for(let offset=0;;offset+=500){
  const page=await supabaseAdmin().from('job_tasks').select(includeResults?TASK_COLUMNS:'id,job_id,org_id,idx,label,status,phase:input->>phase,callCount:input->callCount,reportsRead:result->reportsRead').eq('job_id',jobId).eq('org_id',orgId).order('idx').range(offset,offset+499);
  if(page.error)throw Error('Complete job task listing unavailable');
  for(const row of (page.data??[]) as unknown as JobTask[]){if(seen.has(row.id))throw Error('Job task pagination repeated');seen.add(row.id);rows.push(row);}
  if((page.data?.length??0)<500)return rows;
 }
}
/** Run one claimed task, store its result, bump counters, and finalize if last. */
async function runClaimedTask(task: JobTask,deadlineAt?:number): Promise<boolean|void> {
  const db = supabaseAdmin();
  const job = await getJobRow(task.job_id);
  if (!job || job.status !== "running") return;
  if (task.status === "failed") { await bumpAndMaybeFinalize(job.id); return; }
  try {
    const result = await handlerFor(job.type).runTask(job, task,{deadlineAt});
    if(['historical_sales_analysis','call_research'].includes(job.type)&&result&&typeof result==='object'&&'continuation' in result&&result.continuation===true){
      await db.from('job_tasks').update({status:'queued',result,attempts:0,lease_until:null,updated_at:new Date().toISOString()}).eq('id',task.id).eq('status','running').eq('attempts',task.attempts).gt('lease_until',new Date().toISOString());return true;
    }
    await db
      .from("job_tasks")
      .update({ status: "completed", result: result ?? null, lease_until: null, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", task.id).eq("status", "running").eq("attempts", task.attempts).gt("lease_until", new Date().toISOString());
    await bumpAndMaybeFinalize(job.id);
  } catch (e) {
    const message = e instanceof Error ? e.message : "task failed";
    await db
      .from("job_tasks")
      .update({ status: "failed", error: message.slice(0, 2000), lease_until: null, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", task.id).eq("status", "running").eq("attempts", task.attempts).gt("lease_until", new Date().toISOString());
    await bumpAndMaybeFinalize(job.id);
  }
}

async function bumpAndMaybeFinalize(jobId: string): Promise<void> {
  const db = supabaseAdmin();
  const job = await getJobRow(jobId);
  if (!job) return;
  // Recompute counters from the task rows rather than incrementing, so parallel
  // workers (Trigger.dev) finishing tasks at the same instant can never lose an
  // update — COUNT is always exact. Also makes finalize fire reliably at 'done'.
  const [completedRes, failedRes] = await Promise.all([
    db.from("job_tasks").select("id", { count: "exact", head: true }).eq("job_id", jobId).eq("status", "completed"),
    db.from("job_tasks").select("id", { count: "exact", head: true }).eq("job_id", jobId).eq("status", "failed"),
  ]);
  const completed = completedRes.count ?? 0;
  const failed = failedRes.count ?? 0;
  const done = completed + failed;
  await db
    .from("jobs")
    .update({ completed_tasks: completed, failed_tasks: failed, updated_at: new Date().toISOString() })
    .eq("id", jobId);

  const total = job.total_tasks;
  if (total > 0 && done >= total && job.status === "running") {
    const tasks = await allJobTasks(jobId,job.org_id);
    try {
      const fresh = (await getJobRow(jobId))!;
      const { status, result } = await handlerFor(job.type).finalize(fresh, tasks);
      await db
        .from("jobs")
        .update({ status, result: result ?? null, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", jobId)
        .eq("status", "running");
    } catch (e) {
      await db
        .from("jobs")
        .update({ status: "partial", error: e instanceof Error ? e.message.slice(0, 2000) : "finalize failed", finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", jobId)
        .eq("status", "running");
    }
  }
}

/**
 * Drain queued tasks until there are none, the count/deadline is hit, or a job
 * deadline passes. Runs up to `concurrency` tasks at once (default JOB_CONCURRENCY
 * or 5) — this is what lets a big audit finish in minutes instead of running one
 * batch at a time. Used by the request kick, the Vercel cron, and Trigger.dev.
 * Returns how many tasks it ran.
 */
export async function drainTasks(
  opts: { orgId?: string; maxTasks?: number; deadlineAt?: number; concurrency?: number } = {}
): Promise<number> {
  const pending = await supabaseAdmin().rpc("jobs_ready_to_finalize", { p_org: opts.orgId ?? null });
  if (pending.error) throw new Error(pending.error.message);
  for (const id of (pending.data ?? []) as string[]) {
    if (opts.deadlineAt && Date.now() >= opts.deadlineAt) return 0;
    await bumpAndMaybeFinalize(id);
  }
  const maxTasks = opts.maxTasks ?? 100;
  const concurrency = Math.max(1, opts.concurrency ?? (Number(process.env.JOB_CONCURRENCY) || 5));
  let ran = 0;
  let done = false;
  async function worker(): Promise<void> {
    while (!done) {
      if (ran >= maxTasks) { done = true; break; }
      if (opts.deadlineAt && Date.now() > opts.deadlineAt) { done = true; break; }
      const task = await claimNextTask(opts.orgId);
      if (!task) return; // Idle peers must not stop workers whose completion can unlock dependent tasks.
      ran++;
      const continued=await runClaimedTask(task,opts.deadlineAt);
      // A checkpoint yields this worker only; unrelated readers must keep draining.
      if(continued)return;
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return ran;
}

export async function getJobWithTasks(jobId: string, orgId: string, includeResults=true): Promise<{ job: Job; tasks: JobTask[] } | null> {
  const db = supabaseAdmin();
  const { data: job } = await db.from("jobs").select(JOB_COLUMNS).eq("id", jobId).eq("org_id", orgId).maybeSingle();
  if (!job) return null;
  const tasks=await allJobTasks(jobId,orgId,includeResults);
  return { job: job as Job, tasks };
}

export async function listJobs(orgId: string, limit = 25): Promise<Job[]> {
  const db = supabaseAdmin();
  const { data } = await db.from("jobs").select(JOB_COLUMNS).eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit);
  return (data ?? []) as Job[];
}
