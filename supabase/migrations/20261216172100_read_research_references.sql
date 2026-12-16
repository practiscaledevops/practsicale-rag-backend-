-- Bound the lookup and recheck every referenced document, source and object
-- in the same database snapshot. Never return source content or chat data.
create function public.read_research_references(
  p_org_id uuid, p_ids uuid[], p_source_types text[],
  p_data_source_ids uuid[], p_collections uuid[]
) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if p_org_id is null or coalesce(cardinality(p_ids),0) not between 1 and 16
     or p_source_types is null or p_data_source_ids is null or p_collections is null
     or (select count(distinct i) from unnest(p_ids) as i) <> cardinality(p_ids) then
    raise exception 'Invalid reference or scope';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'org_id', c.org_id, 'document_id', c.document_id,
      'data_source_id', c.data_source_id, 'source_type', c.source_type,
      'object_id', c.object_id, 'intelligence_class', c.intelligence_class,
      'documents', jsonb_build_object('id', d.id, 'org_id', d.org_id,
        'source_type', d.source_type, 'data_source_id', d.data_source_id),
      'source_record', case when s.id is not null then jsonb_build_object(
        'id', s.id, 'org_id', s.org_id, 'is_active', s.is_active, 'source_type', s.source_type) end,
      'object_record', case when k.id is not null then jsonb_build_object(
        'id', k.id, 'org_id', k.org_id, 'status', k.status, 'internal_validation', k.internal_validation,
        'effective_from', k.effective_from, 'effective_until', k.effective_until,
        'intelligence_class', k.intelligence_class) end
    )), '[]'::jsonb)
    from public.chunks c
    join public.documents d on d.id=c.document_id and d.org_id=c.org_id
      and d.source_type=c.source_type and d.data_source_id is not distinct from c.data_source_id
    left join public.data_sources s on s.id=c.data_source_id and s.org_id=c.org_id
    left join public.knowledge_objects k on k.id=c.object_id and k.org_id=c.org_id
    where c.org_id=p_org_id and c.id=any(p_ids)
      and (cardinality(p_source_types)=0 or c.source_type=any(p_source_types))
      and (cardinality(p_data_source_ids)=0 or c.data_source_id=any(p_data_source_ids))
      and (cardinality(p_collections)=0 or c.collection_ids && p_collections)
  );
end;
$$;
revoke all on function public.read_research_references(uuid,uuid[],text[],uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.read_research_references(uuid,uuid[],text[],uuid[],uuid[]) to service_role;
