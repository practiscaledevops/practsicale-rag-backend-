-- A compose task must not occupy a worker until its source readers settle.
-- Keep the existing service-only RPC contract, row locks and retry fencing.
create or replace function public.claim_recoverable_job_task(p_org uuid default null)
returns setof public.job_tasks language plpgsql security invoker set search_path=public as $$
begin
  return query with candidate as (
    select t.id from job_tasks t join jobs j on j.id=t.job_id
    where (p_org is null or t.org_id=p_org) and j.status='running'
      and (t.status='queued' or (t.status='running' and coalesce(t.lease_until,t.started_at+interval '20 minutes',t.updated_at+interval '20 minutes')<=now()))
      and (
        j.type<>'call_research' or coalesce(t.input->>'phase','')<>'compose'
        or not exists (
          select 1 from job_tasks reader
          where reader.job_id=t.job_id and reader.org_id=t.org_id
            and coalesce(reader.input->>'phase','')<>'compose'
            and reader.status in ('queued','running')
        )
      )
    order by t.idx,t.id limit 1 for update of t skip locked
  )
  update job_tasks t set
    status=case when t.attempts>=3 or j.deadline_at<=now() then 'failed' else 'running' end,
    error=case when t.attempts>=3 or j.deadline_at<=now() then 'Task recovery limit or job deadline reached' else null end,
    finished_at=case when t.attempts>=3 or j.deadline_at<=now() then now() else null end,
    lease_until=now()+interval '5 minutes', started_at=now(),updated_at=now(),attempts=t.attempts+1
  from candidate c,jobs j where t.id=c.id and j.id=t.job_id returning t.*;
end
$$;
revoke execute on function public.claim_recoverable_job_task(uuid) from public, anon, authenticated;
grant execute on function public.claim_recoverable_job_task(uuid) to service_role;
