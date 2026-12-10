-- One current configuration snapshot. Credentials remain encrypted and service-only.
create or replace function public.current_chat_setup(p_org_id uuid,p_use_case text,p_providers text[])
returns jsonb language plpgsql stable security invoker set search_path=public as $$
begin
 if p_org_id is null or p_use_case is distinct from 'chat' or p_providers is null or cardinality(p_providers)<1 or cardinality(p_providers)>2 or exists(select 1 from unnest(p_providers) item where item is null or item not in ('openai','anthropic')) then raise exception 'Invalid setup scope';end if;
 return jsonb_build_object(
 'settings',(select jsonb_build_object('data',s.data,'updated_at',s.updated_at) from public.app_settings s where s.org_id=p_org_id limit 1),
 'prompt',(select jsonb_build_object('content',p.content) from public.prompts p where p.org_id=p_org_id and p.use_case=p_use_case and p.is_active=true order by p.version desc limit 1),
 'credentials',coalesce((select jsonb_object_agg(k.provider,k.ciphertext) from public.provider_secrets k where k.provider=any(p_providers)),'{}'::jsonb));
end $$;
revoke all on function public.current_chat_setup(uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.current_chat_setup(uuid,text,text[]) to service_role;
comment on function public.current_chat_setup(uuid,text,text[]) is 'Current org settings and prompt plus encrypted configured model keys. Service role only; never expose response to browser.';
