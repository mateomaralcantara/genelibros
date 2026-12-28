-- ============================================================
-- GENELIBROS — Consumo y caducidad de créditos
--
-- Hasta aquí un pago sumaba créditos, pero nada los descontaba y una compra
-- daba uso indefinido. Desde esta migración:
--
-- * Cada operación con IA descuenta su precio (filas CREDIT_COST del
--   catálogo, editables en Panel del equipo → Precios).
-- * Un libro nuevo (índice, propuesta, introducción y primera versión de
--   cada capítulo) nunca cuesta más que COST_FULL_BOOK: así los 150 créditos
--   de "Libro con un clic" alcanzan para el libro completo. Regenerar un
--   capítulo cuesta COST_REWRITE.
-- * Los créditos de suscripción caducan al terminar su mes; los de libro y
--   paquetes no caducan. Se gastan primero los que antes caducan.
-- * Si la operación falla por el sistema, los créditos vuelven solos.
--
-- A quién se le descuenta: a quien haya comprado (o recibido) créditos.
-- El equipo (app_roles) y las cuentas aprobadas a mano sin ninguna compra
-- siguen usando la app como hasta ahora.
--
-- Los trabajos largos se cobran con un trigger en su propia tabla, en la
-- misma transacción que los encola: ninguna vía puede encolar sin pagar.
--
-- Requiere 20261118, 20261119, 20261120 y 20261121. Idempotente.
-- ============================================================

-- ---------------------------------------------------------------
-- 1. Precios que faltaban (no pisa lo editado en el panel)
-- ---------------------------------------------------------------
insert into public.pricing_catalog (code, kind, name, credits, features, limits, sort_order) values
('COST_PROPOSAL',     'CREDIT_COST', 'Crear propuesta editorial',        10, '[]', '{"unit":"operación"}',      50),
('COST_INTRODUCTION', 'CREDIT_COST', 'Crear introducción',               10, '[]', '{"unit":"operación"}',      50),
('COST_AUDIT_1K',     'CREDIT_COST', 'Auditar manuscrito',                1, '[]', '{"unit":"1.000 palabras"}', 55),
('COST_AGENT',        'CREDIT_COST', 'Consultar a un agente editorial',   1, '[]', '{"unit":"consulta"}',       58)
on conflict (code) do nothing;

-- ---------------------------------------------------------------
-- 2. Lotes: cada ingreso guarda lo que queda por gastar y cuándo caduca.
--    Invariante: sum(delta) = sum(remaining) por usuario.
-- ---------------------------------------------------------------
alter table public.credit_ledger add column if not exists remaining integer check (remaining >= 0);
alter table public.credit_ledger add column if not exists expires_at timestamptz;
alter table public.credit_ledger add column if not exists charge_id uuid;

-- Movimientos anteriores. Los ajustes negativos se descuentan de los ingresos más antiguos.
with neg as (
  select user_id, -sum(delta) as total from public.credit_ledger
   where remaining is null and delta < 0 group by user_id
), pos as (
  select id, user_id, delta, sum(delta) over (partition by user_id order by created_at, id) as acc
    from public.credit_ledger where remaining is null and delta > 0
)
update public.credit_ledger l
   set remaining = greatest(0, least(pos.delta, pos.acc - coalesce(neg.total, 0)))
  from pos left join neg on neg.user_id = pos.user_id
 where l.id = pos.id;
update public.credit_ledger set remaining = 0 where remaining is null;

-- Suscripciones ya pagadas: un mes completo desde hoy, porque hasta ahora no
-- se avisaba de la caducidad.
update public.credit_ledger l set expires_at = now() + interval '1 month'
  from public.payment_orders p
 where p.id = l.payment_order_id and p.purpose = 'SUBSCRIPTION' and l.expires_at is null and l.remaining > 0;

create index if not exists credit_ledger_lots_idx on public.credit_ledger (user_id, expires_at) where remaining > 0;

-- Completa los ingresos nuevos (compras, o altas a mano desde el SQL Editor).
create or replace function public.credit_ledger_fill()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_purpose text; v_step interval; v_from timestamptz;
begin
  if new.remaining is null then
    if new.delta < 0 then
      raise exception 'Para restar créditos usa admin_adjust_credits(usuario, cantidad, motivo)';
    end if;
    new.remaining := new.delta;
  end if;
  if new.payment_order_id is not null and new.delta > 0 and new.expires_at is null then
    select p.purpose, case when c.billing_interval = 'year' then interval '1 year' else interval '1 month' end
      into v_purpose, v_step
      from public.payment_orders p left join public.pricing_catalog c on c.code = p.catalog_code
     where p.id = new.payment_order_id;
    if v_purpose = 'SUBSCRIPTION' then
      -- Renovar antes de tiempo no pierde días: el mes nuevo empieza al acabar el actual.
      select max(l.expires_at) into v_from
        from public.credit_ledger l join public.payment_orders p on p.id = l.payment_order_id
       where l.user_id = new.user_id and p.purpose = 'SUBSCRIPTION' and l.expires_at > now();
      new.expires_at := coalesce(v_from, now()) + v_step;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.credit_ledger_fill() from public, anon, authenticated;
drop trigger if exists trg_credit_ledger_fill on public.credit_ledger;
create trigger trg_credit_ledger_fill before insert on public.credit_ledger
  for each row execute function public.credit_ledger_fill();

create or replace view public.credit_balances with (security_invoker = true) as
  select user_id, coalesce(sum(remaining) filter (where expires_at is null or expires_at > now()), 0)::integer as balance
    from public.credit_ledger group by user_id;
grant select on public.credit_balances to authenticated;

-- ---------------------------------------------------------------
-- 3. Cargos: una fila por operación
-- ---------------------------------------------------------------
create table if not exists public.credit_charges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  operation text not null,
  chapter_number integer,
  cost integer not null check (cost >= 0),
  in_book boolean not null default false,        -- cuenta para el tope del libro
  status text not null default 'PENDING' check (status in ('PENDING', 'SETTLED', 'REFUNDED')),
  lots jsonb not null default '[]'::jsonb,       -- [{"id": ingreso, "n": créditos}] para devolver al mismo lote
  job_table text,
  job_id uuid,
  started_at timestamptz,                        -- cuándo empezó a trabajar el worker
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists credit_charges_project_idx on public.credit_charges (project_id, operation) where status <> 'REFUNDED';
create index if not exists credit_charges_job_idx on public.credit_charges (job_id, created_at desc) where job_id is not null;
create index if not exists credit_charges_pending_idx on public.credit_charges (user_id, created_at) where status = 'PENDING';
alter table public.credit_charges enable row level security;
drop policy if exists credit_charges_read on public.credit_charges;
create policy credit_charges_read on public.credit_charges for select to authenticated
  using (user_id = auth.uid() or public.is_staff());
-- Sin políticas de escritura: solo las funciones de abajo.

-- ---------------------------------------------------------------
-- 4. Funciones internas
-- ---------------------------------------------------------------
create or replace function public.credit_is_metered(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.app_roles where user_id = p_user_id)
     and (exists (select 1 from public.credit_ledger where user_id = p_user_id)
       or exists (select 1 from public.payment_orders where user_id = p_user_id
                   and purpose in ('BOOK', 'CREDITS', 'SUBSCRIPTION')
                   and status in ('PAID', 'REFUNDED', 'PARTIALLY_REFUNDED')));
$$;

create or replace function public.credit_price(p_code text)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select credits from public.pricing_catalog where code = p_code), 0);
$$;

-- Un cobro a la vez por usuario.
create or replace function public.credit_lock(p_user_id uuid)
returns void language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('credits:' || p_user_id::text, 0));
$$;

create or replace function public.credit_expire_lots(p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id, remaining from public.credit_ledger
            where user_id = p_user_id and remaining > 0 and expires_at <= now() loop
    update public.credit_ledger set remaining = 0 where id = r.id;
    insert into public.credit_ledger(user_id, delta, reason, remaining)
    values (p_user_id, -r.remaining, 'Créditos caducados', 0);
  end loop;
end;
$$;

-- Gasta p_amount empezando por lo que antes caduca. Devuelve de qué lotes salió.
create or replace function public.credit_take(p_user_id uuid, p_amount integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v_left integer := p_amount; v_n integer; v_lots jsonb := '[]'::jsonb;
begin
  for r in select id, remaining from public.credit_ledger
            where user_id = p_user_id and remaining > 0 and (expires_at is null or expires_at > now())
            order by expires_at nulls last, created_at, id loop
    exit when v_left = 0;
    v_n := least(v_left, r.remaining);
    update public.credit_ledger set remaining = remaining - v_n where id = r.id;
    v_lots := v_lots || jsonb_build_object('id', r.id, 'n', v_n);
    v_left := v_left - v_n;
  end loop;
  if v_left > 0 then raise exception 'Saldo insuficiente' using errcode = 'PT402'; end if;
  return v_lots;
end;
$$;

/** Devuelve un cargo a los lotes de los que salió. Una sola vez. */
create or replace function public.credit_refund(p_charge_id uuid, p_only_pending boolean default false)
returns boolean language plpgsql security definer set search_path = public as $$
declare v public.credit_charges; v_user uuid; r record;
begin
  select user_id into v_user from public.credit_charges where id = p_charge_id;
  if not found then return false; end if;
  perform public.credit_lock(v_user);
  select * into v from public.credit_charges where id = p_charge_id for update;
  if v.status = 'REFUNDED' or (p_only_pending and v.status <> 'PENDING') then return false; end if;
  update public.credit_charges set status = 'REFUNDED', updated_at = now() where id = v.id;
  if v.cost > 0 then
    perform public.credit_expire_lots(v_user);
    for r in select (x->>'id')::uuid as id, (x->>'n')::integer as n from jsonb_array_elements(v.lots) x loop
      -- Si el lote caducó mientras tanto, lo devuelto se puede usar 7 días más.
      update public.credit_ledger
         set remaining = remaining + r.n,
             expires_at = case when expires_at <= now() then now() + interval '7 days' else expires_at end
       where id = r.id;
    end loop;
    insert into public.credit_ledger(user_id, delta, reason, remaining, charge_id)
    values (v_user, v.cost, 'Reintegro: la operación no se completó', 0, v.id);
  end if;
  return true;
end;
$$;

/**
 * Cobra una operación. Lanza PT402 (HTTP 402) si no alcanza el saldo.
 * Sin trabajo asociado queda PENDING hasta credit_settle / credit_release;
 * si la función del servidor muere a medias, se devuelve sola a los 15 min.
 */
create or replace function public.credit_charge(
  p_user_id uuid, p_operation text, p_project_id uuid default null, p_chapter integer default null,
  p_job_table text default null, p_job_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_project uuid; v_cost integer; v_full integer; v_spent integer; v_balance integer; v_units integer;
  v_book boolean := false; v_lots jsonb := '[]'::jsonb; v_id uuid; v_label text; r record;
begin
  if p_operation not in ('OUTLINE', 'PROPOSAL', 'INTRODUCTION', 'CHAPTER', 'FULL_BOOK', 'RESEARCH', 'REWRITE', 'PROOFREAD', 'AUDIT', 'AGENT') then
    raise exception 'Operación de créditos desconocida: %', p_operation;
  end if;
  if not public.credit_is_metered(p_user_id) then
    return jsonb_build_object('metered', false, 'cost', 0);
  end if;

  perform public.credit_lock(p_user_id);
  for r in select id from public.credit_charges
            where user_id = p_user_id and status = 'PENDING' and created_at < now() - interval '15 minutes' loop
    perform public.credit_refund(r.id, true);
  end loop;
  perform public.credit_expire_lots(p_user_id);

  -- El id de proyecto llega del navegador: solo vale si es del usuario.
  select id into v_project from public.projects where id = p_project_id and user_id = p_user_id;
  v_full := public.credit_price('COST_FULL_BOOK');

  if p_operation in ('OUTLINE', 'PROPOSAL', 'INTRODUCTION', 'CHAPTER') then
    v_cost := public.credit_price('COST_' || p_operation);
    v_book := v_project is not null
      and (p_operation <> 'CHAPTER' or coalesce(p_chapter, 0) between 1 and 60)
      and not exists (select 1 from public.credit_charges c
                       where c.project_id = v_project and c.operation = p_operation and c.status <> 'REFUNDED'
                         and (p_operation <> 'CHAPTER' or c.chapter_number = p_chapter));
    if v_book then
      if v_full > 0 then
        select coalesce(sum(cost), 0) into v_spent from public.credit_charges
         where project_id = v_project and in_book and status <> 'REFUNDED';
        v_cost := least(v_cost, greatest(0, v_full - v_spent));
      end if;
    elsif p_operation = 'CHAPTER' and v_project is not null and coalesce(p_chapter, 0) between 1 and 60 then
      v_cost := public.credit_price('COST_REWRITE');
    end if;
  elsif p_operation = 'FULL_BOOK' then
    v_cost := v_full;
    v_book := v_project is not null;
    -- El primer libro completo descuenta lo ya pagado por su índice, propuesta e introducción.
    if v_book and not exists (select 1 from public.credit_charges
                               where project_id = v_project and operation = 'FULL_BOOK' and status <> 'REFUNDED') then
      select coalesce(sum(cost), 0) into v_spent from public.credit_charges
       where project_id = v_project and in_book and status <> 'REFUNDED' and operation in ('OUTLINE', 'PROPOSAL', 'INTRODUCTION');
      v_cost := greatest(0, v_full - v_spent);
    end if;
  elsif p_operation in ('PROOFREAD', 'AUDIT') then
    select greatest(1, ceil(coalesce(sum(array_length(regexp_split_to_array(btrim(content), '\s+'), 1)), 0) / 1000.0))::integer
      into v_units from public.sections where project_id = v_project and type = 'CHAPTER' and btrim(coalesce(content, '')) <> '';
    v_cost := v_units * public.credit_price('COST_' || p_operation || '_1K');
  else
    v_cost := public.credit_price('COST_' || p_operation);
  end if;

  select coalesce(sum(remaining), 0) into v_balance from public.credit_ledger
   where user_id = p_user_id and remaining > 0 and (expires_at is null or expires_at > now());
  if v_balance < v_cost then
    raise exception 'No te alcanzan los créditos: esta operación cuesta % y tienes %.', v_cost, v_balance
      using errcode = 'PT402';
  end if;

  if v_cost > 0 then v_lots := public.credit_take(p_user_id, v_cost); end if;
  insert into public.credit_charges(user_id, project_id, operation, chapter_number, cost, in_book, status, lots, job_table, job_id)
  values (p_user_id, v_project, p_operation, p_chapter, v_cost, v_book,
          case when p_job_id is null then 'PENDING' else 'SETTLED' end, v_lots, p_job_table, p_job_id)
  returning id into v_id;
  if v_cost > 0 then
    v_label := case p_operation
      when 'OUTLINE' then 'Índice' when 'PROPOSAL' then 'Propuesta editorial' when 'INTRODUCTION' then 'Introducción'
      when 'CHAPTER' then case when v_book then 'Capítulo ' else 'Reescritura del capítulo ' end || coalesce(p_chapter::text, '')
      when 'FULL_BOOK' then 'Libro completo' when 'RESEARCH' then 'Investigación' || coalesce(' del capítulo ' || p_chapter, '')
      when 'REWRITE' then 'Mejora' || coalesce(' del capítulo ' || p_chapter, '') when 'PROOFREAD' then 'Corrección del manuscrito'
      when 'AUDIT' then 'Auditoría del manuscrito' else 'Agente editorial' end;
    insert into public.credit_ledger(user_id, delta, reason, remaining, charge_id)
    values (p_user_id, -v_cost, btrim(v_label), 0, v_id);
  end if;
  return jsonb_build_object('metered', true, 'charge_id', v_id, 'cost', v_cost, 'balance', v_balance - v_cost);
end;
$$;

/** La operación terminó bien: el cargo queda firme. */
create or replace function public.credit_settle(p_charge_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.credit_charges set status = 'SETTLED', updated_at = now() where id = p_charge_id and status = 'PENDING';
$$;

/** La operación falló: devuelve los créditos (solo si aún no era firme). */
create or replace function public.credit_release(p_charge_id uuid)
returns boolean language sql security definer set search_path = public as $$
  select public.credit_refund(p_charge_id, true);
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'credit_is_metered(uuid)', 'credit_price(text)', 'credit_lock(uuid)', 'credit_expire_lots(uuid)',
    'credit_take(uuid, integer)', 'credit_refund(uuid, boolean)',
    'credit_charge(uuid, text, uuid, integer, text, uuid)', 'credit_settle(uuid)', 'credit_release(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------
-- 5. Trabajos largos: se cobran al encolar y se devuelven si fracasan
-- ---------------------------------------------------------------
create or replace function public.credit_job_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  j jsonb := to_jsonb(new);
  v_failed constant text[] := array['DEAD_LETTER', 'FAILED', 'ERROR'];
  v_op text; v public.credit_charges;
begin
  v_op := case tg_table_name
    when 'research_jobs' then 'RESEARCH'
    when 'manuscript_audit_jobs' then 'AUDIT'
    when 'manuscript_refinement_jobs' then 'PROOFREAD'
    when 'deep_work_jobs' then case when j->>'operation' = 'GENERATE' then 'CHAPTER' else 'REWRITE' end
    when 'generation_jobs' then case j->>'job_type'
      when 'OS4_FULL_BOOK' then 'FULL_BOOK' when 'GENERATE_CHAPTER' then 'CHAPTER'
      when 'GENERATE_PROPOSAL' then 'PROPOSAL' when 'GENERATE_INTRODUCTION' then 'INTRODUCTION' end
  end;
  if v_op is null or new.user_id is null then return null; end if;

  if tg_op = 'INSERT' then
    perform public.credit_charge(new.user_id, v_op, new.project_id, (j->>'chapter_number')::integer, tg_table_name, new.id);
    return null;
  end if;

  select * into v from public.credit_charges where job_id = new.id order by created_at desc, id limit 1;
  if not found then return null; end if;   -- cuenta sin consumo o trabajo anterior a esta migración

  if new.status = 'QUEUED' and old.status = any(v_failed) then
    -- El usuario reanuda un trabajo cuyos créditos ya se devolvieron.
    if v.status = 'REFUNDED' then
      perform public.credit_charge(new.user_id, v_op, new.project_id, (j->>'chapter_number')::integer, tg_table_name, new.id);
    end if;
    return null;
  end if;

  -- Un problema con los créditos nunca debe parar la cola de trabajos.
  begin
    if new.status = any(v_failed) or (new.status = 'CANCELLED' and v.started_at is null) then
      perform public.credit_refund(v.id);
    elsif new.status in ('RUNNING', 'GENERATING') and v.started_at is null then
      update public.credit_charges set started_at = now(), updated_at = now() where id = v.id;
    end if;
  exception when others then
    raise warning 'Créditos del trabajo %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.credit_job_trigger() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['generation_jobs', 'research_jobs', 'deep_work_jobs', 'manuscript_audit_jobs', 'manuscript_refinement_jobs'] loop
    if to_regclass('public.' || t) is null then
      raise notice 'La tabla % no existe: sin cobro de créditos en ella.', t;
      continue;
    end if;
    execute format('drop trigger if exists trg_credit_job_insert on public.%I', t);
    execute format('create trigger trg_credit_job_insert after insert on public.%I for each row execute function public.credit_job_trigger()', t);
    execute format('drop trigger if exists trg_credit_job_status on public.%I', t);
    execute format('create trigger trg_credit_job_status after update of status on public.%I for each row when (old.status is distinct from new.status) execute function public.credit_job_trigger()', t);
  end loop;

  -- El navegador podía crear y reencolar trabajos sin pasar por la API (sin
  -- acceso aprobado, sin cuota y sin límites). La app no lo usa: solo el servidor.
  if to_regclass('public.generation_jobs') is not null then
    drop policy if exists "users can create own jobs" on public.generation_jobs;
    drop policy if exists "users can cancel own jobs" on public.generation_jobs;
    revoke insert, update, delete on public.generation_jobs from anon, authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------
-- 6. Cliente y administración
-- ---------------------------------------------------------------
/** Saldo del usuario actual, si se le descuentan créditos y su próxima caducidad. */
create or replace function public.my_credit_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'metered', auth.uid() is not null and public.credit_is_metered(auth.uid()),
    'balance', coalesce(sum(remaining), 0),
    'next_expiry', min(expires_at),
    'expiring', coalesce(sum(remaining) filter (where expires_at is not null), 0))
  from public.credit_ledger
  where user_id = auth.uid() and remaining > 0 and (expires_at is null or expires_at > now());
$$;
revoke all on function public.my_credit_status() from public, anon;
grant execute on function public.my_credit_status() to authenticated;

/**
 * Admin: sumar o restar créditos (soporte, compensaciones). También desde el SQL Editor.
 * Ojo: sumar créditos a una cuenta aprobada a mano hace que empiece a consumirlos.
 */
create or replace function public.admin_adjust_credits(p_user_id uuid, p_delta integer, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.has_role(array['admin']) then
    raise exception 'Solo un administrador' using errcode = '42501';
  end if;
  if coalesce(p_delta, 0) = 0 or coalesce(btrim(p_reason), '') = '' then raise exception 'Indica la cantidad y el motivo'; end if;
  perform public.credit_lock(p_user_id);
  perform public.credit_expire_lots(p_user_id);
  if p_delta < 0 then perform public.credit_take(p_user_id, -p_delta); end if;
  insert into public.credit_ledger(user_id, delta, reason, remaining)
  values (p_user_id, p_delta, left(btrim(p_reason), 200), greatest(p_delta, 0));
end;
$$;
revoke all on function public.admin_adjust_credits(uuid, integer, text) from public, anon;
grant execute on function public.admin_adjust_credits(uuid, integer, text) to authenticated, service_role;

notify pgrst, 'reload schema';
