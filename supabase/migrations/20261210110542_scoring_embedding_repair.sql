-- Service-only, scoped repair. Neither RPC changes document/source status or content.
create or replace function public.read_missing_scoring_embeddings(p_org_id uuid, p_limit integer default 100, p_after uuid default null)
returns table(id uuid, data_source_id uuid, content text, context text, model text, embedding_version integer, fingerprint text)
language plpgsql security invoker
set search_path = pg_catalog, public, extensions
set statement_timeout = '20s'
as $$
begin
  if p_org_id is null or p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Explicit organization and batch size 1..100 required'; end if;
  return query select c.id,c.data_source_id,c.content,c.context,c.model,c.embedding_version,
    md5(jsonb_build_array(c.content,c.context,c.model,c.embedding_version)::text)
  from public.chunks c join public.data_sources s on s.id=c.data_source_id and s.org_id=c.org_id
  where c.org_id=p_org_id and s.source_type='call_score' and s.is_active and c.embedding is null
    and (p_after is null or c.id>p_after)
  order by c.id limit p_limit;
end;
$$;

create or replace function public.repair_missing_scoring_embeddings(p_org_id uuid, p_rows jsonb)
returns table(id uuid)
language plpgsql security invoker
set search_path = pg_catalog, public, extensions
set statement_timeout = '20s'
as $$
declare v_row jsonb;
begin
  if p_org_id is null or coalesce(jsonb_typeof(p_rows),'')<>'array' or jsonb_array_length(p_rows)<1 or jsonb_array_length(p_rows)>100 then
    raise exception 'Explicit organization and 1..100 repair rows required';
  end if;
  if (select count(distinct r->>'id') from jsonb_array_elements(p_rows) r)<>jsonb_array_length(p_rows) then raise exception 'Duplicate repair IDs'; end if;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if v_row->>'id' is null or v_row->>'data_source_id' is null or coalesce(v_row->>'fingerprint','')!~'^[0-9a-f]{32}$'
      or coalesce(jsonb_typeof(v_row->'embedding'),'')<>'array' or jsonb_array_length(v_row->'embedding')<>1024 then raise exception 'Malformed repair row'; end if;
    if exists(select 1 from jsonb_array_elements(v_row->'embedding') n where jsonb_typeof(n)<>'number') then raise exception 'Vector values must be numbers'; end if;
    if extensions.vector_norm((v_row->>'embedding')::extensions.vector(1024))<=0 then raise exception 'Zero vector refused'; end if;
  end loop;
  return query update public.chunks c set embedding=(r.value->>'embedding')::extensions.vector(1024)
  from jsonb_array_elements(p_rows) r, public.data_sources s
  where c.id=(r.value->>'id')::uuid and c.org_id=p_org_id and c.data_source_id=(r.value->>'data_source_id')::uuid
    and s.id=c.data_source_id and s.org_id=c.org_id and s.source_type='call_score' and s.is_active
    and c.embedding is null and c.model='text-embedding-3-large' and c.embedding_version=1
    and md5(jsonb_build_array(c.content,c.context,c.model,c.embedding_version)::text)=r.value->>'fingerprint'
  returning c.id;
end;
$$;

revoke all on function public.read_missing_scoring_embeddings(uuid,integer,uuid) from public,anon,authenticated;
revoke all on function public.repair_missing_scoring_embeddings(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.read_missing_scoring_embeddings(uuid,integer,uuid) to service_role;
grant execute on function public.repair_missing_scoring_embeddings(uuid,jsonb) to service_role;
