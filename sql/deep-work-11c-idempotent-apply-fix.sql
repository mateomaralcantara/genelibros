-- ============================================================
-- GENELIBROS 11C
-- DEEP WORK IDEMPOTENT APPLY + PGCRYPTO SEARCH PATH
-- Aplicar DESPUÉS de deep-work-11c-engine.sql
-- ============================================================

begin;

create unique index if not exists uq_deep_work_one_active_apply_per_job
  on public.deep_work_apply_history(job_id)
  where rolled_back_at is null;

create or replace function public.deep_apply_chapter_candidate(
  p_user_id uuid,
  p_project_id uuid,
  p_job_id uuid
)
returns uuid
language plpgsql
security definer
set search_path=public, extensions
as $$
declare
  v_job public.deep_work_jobs;
  v_section public.sections;
  v_candidate text;
  v_source_hash text;
  v_applied_hash text;
  v_history uuid;
  v_existing_history uuid;
begin
  select *
  into v_job
  from public.deep_work_jobs
  where id=p_job_id
    and user_id=p_user_id
    and project_id=p_project_id
    and status='COMPLETED';

  if v_job.id is null then
    raise exception 'Deep Work job no encontrado o no COMPLETED';
  end if;

  if coalesce(v_job.result->'quality'->>'verdict','') <> 'APPROVED' then
    raise exception 'Candidate no APPROVED';
  end if;

  v_candidate :=
    coalesce(v_job.result->'finalCandidate'->>'content','');

  v_source_hash :=
    coalesce(v_job.result->>'sourceHash','');

  if v_job.section_id is null
     or v_candidate=''
     or v_source_hash=''
  then
    raise exception 'Job sin candidato aplicable';
  end if;

  select *
  into v_section
  from public.sections
  where id=v_job.section_id
    and project_id=p_project_id
  for update;

  if v_section.id is null then
    raise exception 'Section no encontrada';
  end if;

  select h.id
  into v_existing_history
  from public.deep_work_apply_history h
  where h.job_id=p_job_id
    and h.user_id=p_user_id
    and h.project_id=p_project_id
    and h.section_id=v_section.id
    and h.rolled_back_at is null
  order by h.applied_at desc
  limit 1;

  if v_existing_history is not null then
    return v_existing_history;
  end if;

  if encode(
       digest(coalesce(v_section.content,''),'sha256'),
       'hex'
     ) <> v_source_hash
  then
    raise exception
      'SOURCE_HASH_MISMATCH: el capítulo cambió desde que Deep Work empezó';
  end if;

  v_applied_hash :=
    encode(digest(v_candidate,'sha256'),'hex');

  update public.sections
  set content=v_candidate
  where id=v_section.id;

  insert into public.deep_work_apply_history(
    user_id,
    project_id,
    job_id,
    section_id,
    source_hash,
    applied_hash,
    previous_content,
    applied_content
  )
  values(
    p_user_id,
    p_project_id,
    p_job_id,
    v_section.id,
    v_source_hash,
    v_applied_hash,
    coalesce(v_section.content,''),
    v_candidate
  )
  returning id into v_history;

  return v_history;
end;
$$;

alter function public.deep_rollback_chapter_candidate(uuid,uuid,uuid)
  set search_path = public, extensions;

commit;