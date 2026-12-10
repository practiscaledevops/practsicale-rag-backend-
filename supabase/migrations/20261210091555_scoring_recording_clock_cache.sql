-- Positive source recording clocks only. No CRM state, transcript body, model
-- response or access grant is stored here. Revisions never overwrite a fact.
create table public.scoring_recording_times (
 org_id uuid not null references public.orgs(id) on delete cascade,
 document_id uuid not null,
 source_fingerprint text not null check(source_fingerprint ~ '^[a-f0-9]{64}$'),
 policy_version text not null check(policy_version='fathom-recording-start-v1'),
 recording_started_at timestamptz not null,
 recording_url text not null check(recording_url ~ '^https://fathom[.]video/share/[A-Za-z0-9_-]+$'),
 recording_id text not null check(recording_id ~ '^[0-9]+$'),
 verified_at timestamptz not null default now(),
 primary key(org_id,document_id,source_fingerprint),
 foreign key(org_id,document_id) references public.documents(org_id,id) on delete cascade
);
alter table public.scoring_recording_times enable row level security;
revoke all on public.scoring_recording_times from public,anon,authenticated;
grant select,insert,delete on public.scoring_recording_times to service_role;
comment on table public.scoring_recording_times is
'Server-only immutable positive Fathom recording.started_at facts. Exact org/document/source revision+canonical links+calendar fingerprint and policy match required before reuse; never a permission, live CRM or response cache.';

-- Exact-pair POST avoids oversized PostgREST IN URLs and cross-product limits.
create function public.preload_scoring_recording_times(p_org_id uuid,p_requests jsonb)
returns setof public.scoring_recording_times
language plpgsql stable security invoker set search_path=public,pg_temp as $$
begin
 if jsonb_typeof(p_requests) is distinct from 'array' or jsonb_array_length(p_requests)>250 then
  raise exception 'Provide at most 250 exact clock keys';
 end if;
 return query
 select cache.* from public.scoring_recording_times cache
 join (select distinct item.document_id,item.source_fingerprint
       from jsonb_to_recordset(p_requests) as item(document_id uuid,source_fingerprint text)) requested
 on requested.document_id=cache.document_id and requested.source_fingerprint=cache.source_fingerprint
 where cache.org_id=p_org_id;
end;
$$;
revoke all on function public.preload_scoring_recording_times(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.preload_scoring_recording_times(uuid,jsonb) to service_role;
