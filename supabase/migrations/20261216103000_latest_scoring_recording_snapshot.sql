-- Read-only bounded same-statement roster + source clock snapshot. No grants to browser roles.
create or replace function public.read_latest_scoring_recording_snapshot(p_org_id uuid,p_filters jsonb default '{}'::jsonb)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $fn$
begin
 if p_org_id is null or p_filters is null or jsonb_typeof(p_filters)<>'object' or exists(select 1 from jsonb_object_keys(p_filters) k where k not in ('practice_type','ticket_category','crm_status','original_outcome')) then raise exception 'Invalid bounded recording snapshot scope'; end if;
 return (
  with roster as materialized (
   select d.id,d.org_id,d.metadata from public.documents d
   where d.org_id=p_org_id and d.source_type='transcript'
    and (p_filters->>'practice_type' is null or d.metadata->>'practice_type' ilike p_filters->>'practice_type')
    and (p_filters->>'ticket_category' is null or d.metadata->>'ticket_category'=p_filters->>'ticket_category')
    and (p_filters->>'original_outcome' is null or d.metadata->>'call_outcome'=p_filters->>'original_outcome')
    and (p_filters->>'crm_status' is null or (p_filters->>'crm_status'='pending' and (d.metadata->>'call_status' is null or d.metadata->>'call_status'='pending')) or (p_filters->>'crm_status'<>'pending' and d.metadata->>'call_status'=p_filters->>'crm_status'))
   order by d.id limit 10001
  ), sized as (select count(*) n from roster), packed as (
   select r.id, jsonb_build_object('document_id',r.id,'org_id',r.org_id,'metadata',r.metadata,'clocks',coalesce((select jsonb_agg(to_jsonb(c)) from (select org_id,document_id,source_fingerprint,policy_version,recording_started_at,recording_url,recording_id,verified_at from public.scoring_recording_times t where t.org_id=p_org_id and t.document_id=r.id order by t.verified_at desc,t.source_fingerprint limit 33)c),'[]'::jsonb)) payload
   from roster r where (select n from sized)<=10000
  )select jsonb_build_object('complete',(select n from sized)<=10000,'rows',coalesce((select jsonb_agg(payload order by id) from packed),'[]'::jsonb))
 );
end;
$fn$;
revoke all on function public.read_latest_scoring_recording_snapshot(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.read_latest_scoring_recording_snapshot(uuid,jsonb) to service_role;
