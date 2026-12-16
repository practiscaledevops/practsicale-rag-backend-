-- Private single-statement read of the already selected reports. Each document,
-- source and section is joined within the same organization and source.
create function public.read_saved_call_evidence(p_org_id uuid,p_call_ids uuid[])
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if p_org_id is null or coalesce(cardinality(p_call_ids),0) not between 1 and 20
    or (select count(distinct id) from unnest(p_call_ids) id)<>cardinality(p_call_ids) then
   raise exception 'Expected 1 to 20 distinct call identifiers';
 end if;
 return (
  with chosen as materialized (
   select d.id,d.data_source_id,d.metadata
   from public.documents d
   join public.data_sources s on s.id=d.data_source_id and s.org_id=d.org_id
   where d.org_id=p_org_id and d.id=any(p_call_ids) and d.source_type='transcript'
     and s.is_active is true and s.source_type='call_score'
  ), reports as materialized (
   select d.id,d.data_source_id,d.metadata,d.content_hash
   from public.documents d
   join (select distinct data_source_id,metadata->>'source_record_id' as key from chosen) chosen_keys
    on d.data_source_id=chosen_keys.data_source_id and d.metadata->>'source_record_id'=chosen_keys.key
   where d.org_id=p_org_id and d.source_type='call_score'
  ), sections as (
   select c.id,c.document_id,c.parent_id,
    case when (c.parent_id is null or c.metadata->'is_parent'='true'::jsonb)
         and c.metadata->'is_summary' is distinct from 'true'::jsonb then c.content else '' end as content,
    jsonb_build_object('heading',c.metadata->'heading','is_parent',c.metadata->'is_parent','is_summary',c.metadata->'is_summary') as metadata
   from public.chunks c join reports r on c.document_id=r.id and c.data_source_id=r.data_source_id
   where c.org_id=p_org_id and c.source_type='call_score'
  )
  select jsonb_build_object(
   'org',p_org_id,
   'docs',coalesce((select jsonb_agg(to_jsonb(d)) from chosen d),'[]'::jsonb),
   'reports',coalesce((select jsonb_agg(to_jsonb(r)) from reports r),'[]'::jsonb),
   'chunks',coalesce((select jsonb_agg(to_jsonb(c)) from sections c),'[]'::jsonb)
  )
 );
end;
$$;
revoke all on function public.read_saved_call_evidence(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.read_saved_call_evidence(uuid,uuid[]) to service_role;

-- Avoid downloading thousands of repeated names or missing a consultant at
-- the PostgREST row cap. Caller still resolves the name against the request.
create function public.distinct_call_consultants(p_org_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(distinct btrim(d.metadata->>'consultant_name')),'[]'::jsonb)
 from public.documents d
 where d.org_id=p_org_id and d.source_type='transcript'
   and length(btrim(d.metadata->>'consultant_name')) between 1 and 60
$$;
revoke all on function public.distinct_call_consultants(uuid) from public,anon,authenticated;
grant execute on function public.distinct_call_consultants(uuid) to service_role;
