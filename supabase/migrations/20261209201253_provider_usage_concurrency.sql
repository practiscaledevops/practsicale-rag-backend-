create or replace function public.reserve_provider_usage(p_id uuid,p_provider text,p_model text,p_reserved numeric,p_cap numeric)
returns boolean language plpgsql security invoker set search_path='' as $$
declare used numeric; existing public.provider_usage_ledger%rowtype;
begin
 if p_reserved is null or p_reserved<0 or (p_cap is not null and p_cap<0) then raise exception 'Invalid reservation'; end if;
 -- A repeated network attempt uses the same ID and can never create another charge.
 select * into existing from public.provider_usage_ledger where id=p_id;
 if found then return existing.provider=p_provider and existing.model=p_model and existing.reserved_usd=p_reserved; end if;
 if p_cap is not null then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('provider-usage-global',0));
  select * into existing from public.provider_usage_ledger where id=p_id;
  if found then return existing.provider=p_provider and existing.model=p_model and existing.reserved_usd=p_reserved; end if;
  select coalesce(sum(coalesce(estimated_usd,reserved_usd)),0) into used from public.provider_usage_ledger where billing_day=(now() at time zone 'UTC')::date;
  if used+p_reserved>p_cap then return false; end if;
 end if;
 -- With no configured daily cap, independent ledger inserts need no global mutex.
 insert into public.provider_usage_ledger(id,provider,model,reserved_usd) values(p_id,p_provider,p_model,p_reserved) on conflict(id) do nothing;
 select * into existing from public.provider_usage_ledger where id=p_id;
 return existing.provider=p_provider and existing.model=p_model and existing.reserved_usd=p_reserved;
end $$;
revoke execute on function public.reserve_provider_usage(uuid,text,text,numeric,numeric) from public,anon,authenticated;
grant execute on function public.reserve_provider_usage(uuid,text,text,numeric,numeric) to service_role;
