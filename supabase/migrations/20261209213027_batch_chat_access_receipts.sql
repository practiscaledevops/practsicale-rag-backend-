create table public.chat_access_receipts (
 id uuid primary key,
 api_key_id uuid not null references public.api_keys(id) on delete cascade,
 expires_at timestamptz not null,
 rate_limit jsonb not null
);
create index chat_access_receipts_key_expiry on public.chat_access_receipts(api_key_id,expires_at);
alter table public.chat_access_receipts enable row level security;
revoke all on public.chat_access_receipts from public,anon,authenticated;
grant select,insert,delete on public.chat_access_receipts to service_role;

create function public.resolve_chat_access_batch(p_prefix text,p_hash text,p_request_ids uuid[]) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare k public.api_keys%rowtype; receipt public.chat_access_receipts%rowtype;
 rid uuid; slot integer; lim integer; added integer:=0; decision jsonb; slots jsonb:='[]'::jsonb;
begin
 if cardinality(p_request_ids) is null or cardinality(p_request_ids)<1 or cardinality(p_request_ids)>32
 or exists(select 1 from unnest(p_request_ids) x where x is null)
 or (select count(distinct x) from unnest(p_request_ids) x)<>cardinality(p_request_ids) then
  raise exception 'Invalid access batch';
 end if;
 if p_hash !~ '^[a-f0-9]{64}$' or length(p_prefix)>80 then return null; end if;
 if (select count(*) from public.api_keys where key_prefix=p_prefix and key_hash=p_hash)<>1 then return null; end if;
 select * into k from public.api_keys where key_prefix=p_prefix and key_hash=p_hash for update;
 if not found then return null; end if;
 -- A retry always checks revocation, expiry and current scopes again.
 if k.revoked_at is not null or (k.expires_at is not null and k.expires_at<=clock_timestamp()) then
  return jsonb_build_object('key',to_jsonb(k),'slots','[]'::jsonb);
 end if;
 delete from public.chat_access_receipts where id in (
  select id from public.chat_access_receipts where api_key_id=k.id and expires_at<=clock_timestamp()
  order by expires_at limit 64
 );
 lim=coalesce(k.rate_limit_per_min,0);
 foreach rid in array p_request_ids loop
  select * into receipt from public.chat_access_receipts where id=rid;
  if found then
   if receipt.api_key_id<>k.id then raise exception 'Access request identity conflict'; end if;
   decision=receipt.rate_limit;
  else
   if lim<=0 then decision=jsonb_build_object('ok',true,'limit',0,'remaining',0,'retryAfter',0);
   else
    slot=public.take_rate_slot(k.id::text,lim);
    decision=jsonb_build_object('ok',slot is not null,'limit',lim,'remaining',case when slot is null then 0 else greatest(0,lim-slot) end,'retryAfter',60);
   end if;
   insert into public.chat_access_receipts(id,api_key_id,expires_at,rate_limit)
   values(rid,k.id,clock_timestamp()+interval '5 minutes',decision);
   added=added+1;
  end if;
  slots=slots||jsonb_build_array(jsonb_build_object('id',rid,'rateLimit',decision));
 end loop;
 if added>0 then
  update public.api_keys set last_used_at=clock_timestamp(),request_count=coalesce(request_count,0)+added where id=k.id returning * into k;
 end if;
 return jsonb_build_object('key',to_jsonb(k),'slots',slots);
end $$;
revoke execute on function public.resolve_chat_access_batch(text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.resolve_chat_access_batch(text,text,uuid[]) to service_role;
