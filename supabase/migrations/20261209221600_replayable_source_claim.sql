create or replace function public.claim_source_read(p_key text,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare previous_id uuid;
begin
 if p_key !~ '^[a-f0-9]{64}$' then raise exception 'Invalid read key'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key,0));
 delete from public.source_read_flights where id in (select id from public.source_read_flights where expires_at<clock_timestamp() order by expires_at limit 100);
 select id into previous_id from public.source_read_flights where read_key=p_key and state='pending' and expires_at>clock_timestamp() order by created_at desc limit 1;
 if found then return jsonb_build_object('id',previous_id,'owner',previous_id=p_id); end if;
 insert into public.source_read_flights(id,read_key,state) values(p_id,p_key,'pending');
 return jsonb_build_object('id',p_id,'owner',true);
end $$;
