-- One paid audit per authenticated request ID, including concurrent retries.
create unique index if not exists jobs_historical_request_id on public.jobs (org_id, (params->>'requestId')) where type='historical_sales_analysis' and params->>'requestId' is not null;
