create unique index if not exists jobs_call_research_request_id on public.jobs (org_id, (params->>'requestId')) where type='call_research' and params->>'requestId' is not null;
