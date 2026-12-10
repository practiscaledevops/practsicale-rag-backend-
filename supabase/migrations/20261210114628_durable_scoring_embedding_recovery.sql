-- Internal maintenance shares the existing inbox; external webhook accepts only upsert/delete.
alter table public.scoring_sync_events drop constraint scoring_sync_events_operation_check;
alter table public.scoring_sync_events add constraint scoring_sync_events_operation_check check(operation in ('upsert','delete','embedding_repair'));
alter table public.scoring_sync_events drop constraint scoring_sync_events_status_check;
alter table public.scoring_sync_events add constraint scoring_sync_events_status_check check(status in ('pending','running','completed','failed'));
alter table public.scoring_sync_events add column if not exists repair_revision text;
create unique index if not exists scoring_embedding_event_identity on public.scoring_sync_events(org_id,data_source_id,record_id) where operation='embedding_repair';
create index if not exists chunks_missing_embedding_scope on public.chunks(org_id,data_source_id,document_id) where embedding is null;

create or replace function public.enqueue_scoring_embedding_repair(p_org_id uuid,p_source_id uuid,p_record_id uuid)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public,extensions set statement_timeout='10s' as $$
declare revision text; event_id uuid;
begin
 if not exists(select 1 from public.data_sources s where s.id=p_source_id and s.org_id=p_org_id and s.source_type='call_score' and s.is_active) then return null; end if;
 if not exists(select 1 from public.chunks c join public.documents d on d.id=c.document_id and d.org_id=c.org_id where c.org_id=p_org_id and c.data_source_id=p_source_id and c.embedding is null and d.data_source_id=p_source_id and d.metadata->>'source_record_id'=p_record_id::text) then return null; end if;
 select md5(string_agg(d.id::text||coalesce(d.content_hash,''),',' order by d.id)) into revision from public.documents d where d.org_id=p_org_id and d.data_source_id=p_source_id and d.metadata->>'source_record_id'=p_record_id::text;
 insert into public.scoring_sync_events(id,org_id,data_source_id,record_id,operation,repair_revision)
 values(gen_random_uuid(),p_org_id,p_source_id,p_record_id,'embedding_repair',revision)
 on conflict(org_id,data_source_id,record_id) where operation='embedding_repair' do update set
 status='pending',attempts=0,next_attempt_at=now(),last_error=null,completed_at=null,repair_revision=excluded.repair_revision
 where public.scoring_sync_events.status='completed' or (public.scoring_sync_events.status='failed' and public.scoring_sync_events.repair_revision is distinct from excluded.repair_revision)
 returning id into event_id;
 return event_id;
end $$;

create or replace function public.discover_scoring_embedding_repairs(p_limit integer default 5,p_org_id uuid default null)
returns integer language plpgsql security invoker set search_path=pg_catalog,public,extensions set statement_timeout='10s' as $$
declare record_row record; discovered integer:=0;
begin
 if p_limit is null or p_limit<1 or p_limit>5 then raise exception 'Discovery limit1..5 required'; end if;
 for record_row in select distinct c.org_id,c.data_source_id,d.metadata->>'source_record_id' as record_id
 from public.chunks c join public.data_sources s on s.id=c.data_source_id and s.org_id=c.org_id join public.documents d on d.id=c.document_id and d.org_id=c.org_id
 where (p_org_id is null or c.org_id=p_org_id) and c.embedding is null and s.is_active and s.source_type='call_score' and d.data_source_id=c.data_source_id
 and d.metadata->>'source_record_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 and not exists(select 1 from public.scoring_sync_events e where e.org_id=c.org_id and e.data_source_id=c.data_source_id and e.record_id=(d.metadata->>'source_record_id')::uuid and e.operation='embedding_repair' and (e.status in ('pending','running') or (e.status='failed' and e.repair_revision is not distinct from (select md5(string_agg(revision_doc.id::text||coalesce(revision_doc.content_hash,''),',' order by revision_doc.id)) from public.documents revision_doc where revision_doc.org_id=c.org_id and revision_doc.data_source_id=c.data_source_id and revision_doc.metadata->>'source_record_id'=d.metadata->>'source_record_id'))))
 limit p_limit loop
 perform public.enqueue_scoring_embedding_repair(record_row.org_id,record_row.data_source_id,record_row.record_id::uuid); discovered:=discovered+1;
 end loop;
 return discovered;
end $$;

create or replace function public.read_scoring_record_embedding_repairs(p_org_id uuid,p_source_id uuid,p_record_id uuid,p_limit integer default 25)
returns table(id uuid,data_source_id uuid,content text,context text,model text,embedding_version integer,fingerprint text)
language plpgsql security invoker set search_path=pg_catalog,public,extensions set statement_timeout='10s' as $$
begin
 if p_org_id is null or p_source_id is null or p_record_id is null or p_limit is null or p_limit<1 or p_limit>25 then raise exception 'Explicit identity and limit1..25 required'; end if;
 return query select c.id,c.data_source_id,c.content,c.context,c.model,c.embedding_version,md5(jsonb_build_array(c.content,c.context,c.model,c.embedding_version)::text)
 from public.chunks c join public.data_sources s on s.id=c.data_source_id and s.org_id=c.org_id join public.documents d on d.id=c.document_id and d.org_id=c.org_id
 where c.org_id=p_org_id and c.data_source_id=p_source_id and s.is_active and s.source_type='call_score' and c.embedding is null and d.data_source_id=p_source_id and d.metadata->>'source_record_id'=p_record_id::text order by c.id limit p_limit;
end $$;

create or replace function public.claim_scoring_embedding_repair(p_token uuid,p_org uuid default null)
returns setof public.scoring_sync_events language plpgsql security invoker set search_path=pg_catalog,public as $$
declare target_org uuid; claimed_org uuid;
begin
 if p_token is null then raise exception 'Lease token required'; end if;
 update public.scoring_sync_events set status='pending',lease_token=null where operation='embedding_repair' and status='running' and locked_until<now();
 select e.org_id into target_org from public.scoring_sync_events e join public.data_sources s on s.id=e.data_source_id and s.org_id=e.org_id
 where (p_org is null or e.org_id=p_org) and e.operation='embedding_repair' and e.status='pending' and e.next_attempt_at<=now() and s.is_active and s.source_type='call_score'
 and not exists(select 1 from public.scoring_sync_locks l where l.org_id=e.org_id and l.locked_until>now()) order by e.next_attempt_at,e.created_at,e.id limit 1;
 if target_org is null then return; end if;
 insert into public.scoring_sync_locks(org_id,lease_token,locked_until) values(target_org,p_token,now()+interval '5 minutes') on conflict(org_id) do update set lease_token=excluded.lease_token,locked_until=excluded.locked_until where public.scoring_sync_locks.locked_until<now() returning org_id into claimed_org;
 if claimed_org is null then return; end if;
 return query update public.scoring_sync_events e set status='running',lease_token=p_token,locked_until=now()+interval '5 minutes',attempts=e.attempts+1
 where e.id in(select q.id from public.scoring_sync_events q where q.org_id=target_org and q.operation='embedding_repair' and q.status='pending' and q.next_attempt_at<=now() and exists(select 1 from public.data_sources current_source where current_source.id=q.data_source_id and current_source.org_id=q.org_id and current_source.is_active and current_source.source_type='call_score') order by q.next_attempt_at,q.created_at,q.id limit 1 for update skip locked) returning e.*;
end $$;

-- Old production workers must never interpret internal maintenance as an upsert.
create or replace function public.claim_scoring_sync_events(p_token uuid,p_limit integer default 10)
returns setof public.scoring_sync_events language plpgsql security invoker set search_path='' as $$
declare target_org uuid; claimed_org uuid;
begin
 if p_token is null then raise exception 'Lease token required'; end if;
 update public.scoring_sync_events e set status='pending',lease_token=null where e.status='running' and e.locked_until<now() and e.operation<>'embedding_repair';
 select e.org_id into target_org from public.scoring_sync_events e where e.status='pending' and e.operation<>'embedding_repair' and e.next_attempt_at<=now() and not exists(select 1 from public.scoring_sync_locks l where l.org_id=e.org_id and l.locked_until>now()) order by e.created_at desc,e.id limit 1;
 if target_org is null then return; end if;
 insert into public.scoring_sync_locks(org_id,lease_token,locked_until) values(target_org,p_token,now()+interval '5 minutes') on conflict(org_id) do update set lease_token=excluded.lease_token,locked_until=excluded.locked_until where public.scoring_sync_locks.locked_until<now() returning org_id into claimed_org;
 if claimed_org is null then return; end if;
 return query update public.scoring_sync_events e set status='running',lease_token=p_token,locked_until=now()+interval '5 minutes',attempts=e.attempts+1 where e.id in(select q.id from public.scoring_sync_events q where q.org_id=target_org and q.operation<>'embedding_repair' and q.status='pending' and q.next_attempt_at<=now() order by q.created_at desc,q.id limit greatest(1,least(p_limit,10)) for update skip locked) returning e.*;
end $$;

revoke all on function public.enqueue_scoring_embedding_repair(uuid,uuid,uuid),public.discover_scoring_embedding_repairs(integer,uuid),public.read_scoring_record_embedding_repairs(uuid,uuid,uuid,integer),public.claim_scoring_embedding_repair(uuid,uuid),public.claim_scoring_sync_events(uuid,integer) from public,anon,authenticated;
grant execute on function public.enqueue_scoring_embedding_repair(uuid,uuid,uuid),public.discover_scoring_embedding_repairs(integer,uuid),public.read_scoring_record_embedding_repairs(uuid,uuid,uuid,integer),public.claim_scoring_embedding_repair(uuid,uuid),public.claim_scoring_sync_events(uuid,integer) to service_role;
