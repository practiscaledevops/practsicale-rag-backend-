create function public.resolve_chat_access(p_prefix text,p_hash text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare k public.api_keys%rowtype; slot integer; lim integer;
begin
 if p_hash !~ '^[a-f0-9]{64}$' or length(p_prefix)>80 then return null; end if;
 if (select count(*) from public.api_keys where key_prefix=p_prefix and key_hash=p_hash)<>1 then return null; end if;
 select * into k from public.api_keys where key_prefix=p_prefix and key_hash=p_hash for update;
 if not found then return null; end if;
 if k.revoked_at is not null or (k.expires_at is not null and k.expires_at<=clock_timestamp()) then
  return jsonb_build_object('key',to_jsonb(k),'rateLimit',null);
 end if;
 update public.api_keys set last_used_at=clock_timestamp(),request_count=coalesce(request_count,0)+1 where id=k.id returning * into k;
 lim=coalesce(k.rate_limit_per_min,0);
 if lim<=0 then return jsonb_build_object('key',to_jsonb(k),'rateLimit',jsonb_build_object('ok',true,'limit',0,'remaining',0,'retryAfter',0)); end if;
 slot=public.take_rate_slot(k.id::text,lim);
 return jsonb_build_object('key',to_jsonb(k),'rateLimit',jsonb_build_object('ok',slot is not null,'limit',lim,'remaining',case when slot is null then 0 else greatest(0,lim-slot) end,'retryAfter',60));
end $$;
revoke execute on function public.resolve_chat_access(text,text) from public,anon,authenticated;
grant execute on function public.resolve_chat_access(text,text) to service_role;
