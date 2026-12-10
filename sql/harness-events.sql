-- HARNESS: eventos auditables por job (append-only). Idempotente.
begin;
create table if not exists public.harness_events (
  id bigserial primary key,
  job_id uuid not null,
  seq integer not null,
  type text not null,
  data jsonb not null default '{}'::jsonb,
  worker_id text,
  created_at timestamptz not null default now()
);
create index if not exists idx_harness_events_job on public.harness_events(job_id, seq);
alter table public.harness_events enable row level security;
revoke insert,update,delete on public.harness_events from anon,authenticated;
-- Append-only: ni siquiera el service role debe reescribir historia.
create or replace function public.harness_events_immutable() returns trigger language plpgsql as $$
begin raise exception 'harness_events es append-only'; end $$;
drop trigger if exists trg_harness_events_immutable on public.harness_events;
create trigger trg_harness_events_immutable before update or delete on public.harness_events for each row execute function public.harness_events_immutable();
-- seq por job lo asigna la BD (cada tick del worker es una invocación nueva: no puede llevar la cuenta en memoria).
create or replace function public.harness_events_assign_seq() returns trigger language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.job_id::text));
  select coalesce(max(seq), 0) + 1 into new.seq from public.harness_events where job_id = new.job_id;
  return new;
end $$;
drop trigger if exists trg_harness_events_assign_seq on public.harness_events;
create trigger trg_harness_events_assign_seq before insert on public.harness_events for each row execute function public.harness_events_assign_seq();
commit;
