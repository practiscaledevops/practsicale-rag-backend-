create table public.source_read_flights (
 id uuid primary key, read_key text not null check (read_key ~ '^[a-f0-9]{64}$'),
 state text not null check (state in ('pending','complete','failed')),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '45 seconds',
 result jsonb, error_code text,
 check (state <> 'complete' or result is not null)
);
create index source_read_flights_active on public.source_read_flights(read_key,expires_at) where state='pending';
create index source_read_flights_expiry on public.source_read_flights(expires_at);
alter table public.source_read_flights enable row level security;
revoke all on public.source_read_flights from public,anon,authenticated;
grant select,insert,update,delete on public.source_read_flights to service_role;
create function public.claim_source_read(p_key text,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare previous_id uuid;
begin
 if p_key !~ '^[a-f0-9]{64}$' then raise exception 'Invalid read key'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key,0));
 delete from public.source_read_flights where id in (select id from public.source_read_flights where expires_at<clock_timestamp() order by expires_at limit 100);
 select id into previous_id from public.source_read_flights where read_key=p_key and state='pending' and expires_at>clock_timestamp() order by created_at desc limit 1;
 if found then return jsonb_build_object('id',previous_id,'owner',false); end if;
 insert into public.source_read_flights(id,read_key,state) values(p_id,p_key,'pending');
 return jsonb_build_object('id',p_id,'owner',true);
end $$;
create function public.finish_source_read(p_key text,p_id uuid,p_result jsonb,p_error text) returns boolean language plpgsql security invoker set search_path='' as $$
declare changed integer;
begin
 if p_result is not null and pg_catalog.pg_column_size(p_result)>524288 then raise exception 'Read result too large'; end if;
 update public.source_read_flights set state=case when p_result is null then 'failed' else 'complete' end,result=p_result,error_code=case when p_result is null then 'source_unavailable' else null end
 where id=p_id and read_key=p_key and state='pending' and expires_at>clock_timestamp();
 get diagnostics changed = row_count; return changed=1;
end $$;
revoke all on function public.claim_source_read(text,uuid) from public,anon,authenticated;
revoke all on function public.finish_source_read(text,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.claim_source_read(text,uuid) to service_role;
grant execute on function public.finish_source_read(text,uuid,jsonb,text) to service_role;
