-- Complete independently verified reader artifacts, not user responses or
-- permission grants. A fresh source read and current worker access check are
-- required before reuse. No anon/authenticated table access is granted.
create unique index if not exists documents_org_id_id_cache_key
  on public.documents (org_id,id);
create table public.verified_reader_cache (
 org_id uuid not null references public.orgs(id) on delete cascade,
 document_id uuid not null,
 source_fingerprint text not null check(source_fingerprint ~ '^[a-f0-9]{64}$'),
 card_fingerprint text not null check(card_fingerprint ~ '^[a-f0-9]{64}$'),
 policy_fingerprint text not null check(policy_fingerprint ~ '^[a-f0-9]{64}$'),
 format_version integer not null default 1 check(format_version=1),
 analysis jsonb not null check(jsonb_typeof(analysis)='object'),
 segment_count integer not null check(segment_count>0),
 source_job_id uuid references public.jobs(id) on delete set null,
 source_task_id uuid references public.job_tasks(id) on delete set null,
 verified_at timestamptz not null default now(),
 primary key(org_id,document_id,source_fingerprint,card_fingerprint,policy_fingerprint),
 foreign key(org_id,document_id) references public.documents(org_id,id) on delete cascade,
 check(coalesce(analysis->>'missingTranscript'='false',false)),
 check(coalesce(jsonb_typeof(analysis->'segments')='array' and jsonb_array_length(analysis->'segments')=segment_count,false)),
 check(coalesce(analysis->>'verificationPolicyFingerprint'=policy_fingerprint,false))
);
alter table public.verified_reader_cache enable row level security;
revoke all on public.verified_reader_cache from public,anon,authenticated;
grant select,insert,delete on public.verified_reader_cache to service_role;
comment on table public.verified_reader_cache is
 'Server-only complete reader artifacts. Exact org/document/source/card/policy match plus fresh access/source checks required; not a response or authorization cache.';
