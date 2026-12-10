-- HARNESS P0: reclamo de jobs por ID + estados verdaderos (Research 11D)
-- Idempotente. Ejecutar despues de research-11d-engine.sql.
begin;

-- 1) Nuevos estados. BUDGET_PAUSED y NEEDS_REVIEW NO son reclamables por el worker.
alter table public.research_jobs drop constraint if exists research_jobs_status_check;
alter table public.research_jobs add constraint research_jobs_status_check
  check (status in ('QUEUED','RUNNING','RETRYING','COMPLETED','FAILED','DEAD_LETTER','BUDGET_PAUSED','NEEDS_REVIEW'));

-- 2) Reclamo atomico de UN job concreto (nunca toma otro de la cola compartida).
create or replace function public.research_claim_job_scoped(p_worker_id text,p_job_id uuid,p_lease_seconds integer default 240)
returns setof public.research_jobs language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
  if p_job_id is null then raise exception 'HARNESS_P0: job_id es obligatorio para el reclamo scoped'; end if;
  select id into v_id from public.research_jobs
  where id=p_job_id and dead_letter_at is null
    and ((status='QUEUED') or (status='RETRYING' and (next_retry_at is null or next_retry_at<=now())) or (status='RUNNING' and lease_expires_at is not null and lease_expires_at<=now()))
  for update skip locked;
  if v_id is null then return; end if;
  update public.research_jobs set status='RUNNING',worker_id=p_worker_id,lease_expires_at=now()+make_interval(secs=>greatest(30,p_lease_seconds)),heartbeat_at=now(),execution_count=execution_count+1,started_at=coalesce(started_at,now()),updated_at=now() where id=v_id;
  return query select * from public.research_jobs where id=v_id;
end $$;

-- 3) COMPLETED solo si existe el dossier del job. Sin dossier -> NEEDS_REVIEW.
create or replace function public.research_complete_job(p_job_id uuid,p_worker_id text,p_result jsonb,p_checkpoint jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_has_dossier boolean;
begin
  select exists(select 1 from public.research_dossiers where job_id=p_job_id) into v_has_dossier;
  if v_has_dossier then
    update public.research_jobs set status='COMPLETED',progress=100,result=coalesce(p_result,'{}'::jsonb),checkpoint=coalesce(p_checkpoint,'{}'::jsonb),worker_id=null,lease_expires_at=null,heartbeat_at=now(),completed_at=now(),updated_at=now() where id=p_job_id and status='RUNNING' and worker_id=p_worker_id;
  else
    update public.research_jobs set status='NEEDS_REVIEW',result=coalesce(p_result,'{}'::jsonb)||jsonb_build_object('output_validated',false,'reason','NO_DOSSIER'),checkpoint=coalesce(p_checkpoint,'{}'::jsonb),worker_id=null,lease_expires_at=null,heartbeat_at=now(),updated_at=now() where id=p_job_id and status='RUNNING' and worker_id=p_worker_id;
  end if;
  return found;
end $$;

-- 4) Presupuesto agotado: pausa explicita, conserva checkpoint, no se reclama sola.
create or replace function public.research_pause_job_budget(p_job_id uuid,p_worker_id text,p_result jsonb,p_checkpoint jsonb)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  update public.research_jobs set status='BUDGET_PAUSED',result=coalesce(p_result,'{}'::jsonb),checkpoint=coalesce(p_checkpoint,'{}'::jsonb),worker_id=null,lease_expires_at=null,heartbeat_at=now(),updated_at=now() where id=p_job_id and status='RUNNING' and worker_id=p_worker_id;
  return found;
end $$;

-- 5) Reanudar manualmente un job pausado (decision humana, con nuevo tope opcional).
create or replace function public.research_resume_budget_paused(p_job_id uuid,p_extra_calls integer default 0)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  update public.research_jobs set status='QUEUED',
    checkpoint=jsonb_set(coalesce(checkpoint,'{}'::jsonb),'{budgetGuard,maxCalls}',to_jsonb(coalesce((checkpoint->'budgetGuard'->>'maxCalls')::int,18)+greatest(0,p_extra_calls)),true),
    updated_at=now()
  where id=p_job_id and status='BUDGET_PAUSED';
  return found;
end $$;

revoke all on function public.research_claim_job_scoped(text,uuid,integer) from public,anon,authenticated;
revoke all on function public.research_complete_job(uuid,text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.research_pause_job_budget(uuid,text,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.research_resume_budget_paused(uuid,integer) from public,anon,authenticated;
commit;
