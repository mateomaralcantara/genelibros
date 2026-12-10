-- GeneLibros PBI 12B Phase 2
-- Persistence + durable worker + publishing provenance gate

create extension if not exists pgcrypto;

create table if not exists public.pbi_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  chapter_number integer,
  status text not null default 'QUEUED'
    check (status in ('QUEUED','RUNNING','RETRYING','COMPLETED','FAILED','DEAD_LETTER','CANCELLED')),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  worker_id text,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  next_retry_at timestamptz,
  checkpoint jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pbi_jobs_queue_idx
  on public.pbi_jobs(status, next_retry_at, created_at);
create index if not exists pbi_jobs_project_idx
  on public.pbi_jobs(user_id, project_id, created_at desc);

create table if not exists public.pbi_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  chapter_number integer,
  research_claim_id text not null,
  claim_text text not null,
  claim_type text not null,
  critical boolean not null default false,
  status text not null,
  confidence numeric,
  source_ids text[] not null default '{}',
  evidence_ids text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists pbi_claims_project_idx
  on public.pbi_claims(user_id, project_id, chapter_number);
create index if not exists pbi_claims_status_idx
  on public.pbi_claims(project_id, status, critical);

create table if not exists public.pbi_claim_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  pbi_claim_id uuid not null references public.pbi_claims(id) on delete cascade,
  research_claim_id text,
  research_evidence_id text,
  research_source_id text,
  relationship text not null default 'SUPPORT'
    check (relationship in ('SUPPORT','CONTRADICT','CONTEXT')),
  source_locator text,
  excerpt text,
  confidence numeric,
  created_at timestamptz not null default now()
);

create index if not exists pbi_claim_evidence_project_idx
  on public.pbi_claim_evidence(user_id, project_id);
create index if not exists pbi_claim_evidence_claim_idx
  on public.pbi_claim_evidence(pbi_claim_id);

create table if not exists public.pbi_bibliography_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  research_source_id text not null,
  citation_style text not null default 'APA7',
  formatted_entry text not null default '',
  valid boolean not null default false,
  source_class text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists pbi_bibliography_project_idx
  on public.pbi_bibliography_entries(user_id, project_id, valid);

create table if not exists public.pbi_audits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id text not null,
  chapter_number integer,
  total_claims integer not null default 0,
  verifiable_claims integer not null default 0,
  verified_claims integer not null default 0,
  unsupported_claims integer not null default 0,
  critical_unsupported integer not null default 0,
  orphan_citations integer not null default 0,
  invalid_sources integer not null default 0,
  coverage_percent numeric(5,2) not null default 0,
  bibliography_count integer not null default 0,
  gate_passed boolean not null default false,
  status text not null default 'WAIT',
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists pbi_audits_project_idx
  on public.pbi_audits(user_id, project_id, created_at desc);

alter table public.pbi_jobs enable row level security;
alter table public.pbi_claims enable row level security;
alter table public.pbi_claim_evidence enable row level security;
alter table public.pbi_bibliography_entries enable row level security;
alter table public.pbi_audits enable row level security;

drop policy if exists pbi_jobs_owner_select on public.pbi_jobs;
create policy pbi_jobs_owner_select on public.pbi_jobs
  for select using (auth.uid() = user_id);

drop policy if exists pbi_claims_owner_select on public.pbi_claims;
create policy pbi_claims_owner_select on public.pbi_claims
  for select using (auth.uid() = user_id);

drop policy if exists pbi_claim_evidence_owner_select on public.pbi_claim_evidence;
create policy pbi_claim_evidence_owner_select on public.pbi_claim_evidence
  for select using (auth.uid() = user_id);

drop policy if exists pbi_bibliography_owner_select on public.pbi_bibliography_entries;
create policy pbi_bibliography_owner_select on public.pbi_bibliography_entries
  for select using (auth.uid() = user_id);

drop policy if exists pbi_audits_owner_select on public.pbi_audits;
create policy pbi_audits_owner_select on public.pbi_audits
  for select using (auth.uid() = user_id);

revoke insert, update, delete on public.pbi_jobs from anon, authenticated;
revoke insert, update, delete on public.pbi_claims from anon, authenticated;
revoke insert, update, delete on public.pbi_claim_evidence from anon, authenticated;
revoke insert, update, delete on public.pbi_bibliography_entries from anon, authenticated;
revoke insert, update, delete on public.pbi_audits from anon, authenticated;

grant select on public.pbi_jobs to authenticated;
grant select on public.pbi_claims to authenticated;
grant select on public.pbi_claim_evidence to authenticated;
grant select on public.pbi_bibliography_entries to authenticated;
grant select on public.pbi_audits to authenticated;

create or replace function public.pbi_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists pbi_jobs_touch_updated_at on public.pbi_jobs;
create trigger pbi_jobs_touch_updated_at
before update on public.pbi_jobs
for each row execute function public.pbi_touch_updated_at();

create or replace function public.claim_pbi_job(p_worker text)
returns setof public.pbi_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  select id into v_id
  from public.pbi_jobs
  where
    (
      status = 'QUEUED'
      or (status = 'RETRYING' and coalesce(next_retry_at, now()) <= now())
      or (status = 'RUNNING' and coalesce(lease_expires_at, now() - interval '1 second') < now())
    )
    and attempts < max_attempts
  order by created_at asc
  for update skip locked
  limit 1;

  if v_id is null then
    return;
  end if;

  return query
  update public.pbi_jobs
  set
    status = 'RUNNING',
    worker_id = p_worker,
    attempts = attempts + 1,
    lease_expires_at = now() + interval '5 minutes',
    heartbeat_at = now(),
    updated_at = now()
  where id = v_id
  returning *;
end;
$$;

revoke all on function public.claim_pbi_job(text) from public, anon, authenticated;
grant execute on function public.claim_pbi_job(text) to service_role;