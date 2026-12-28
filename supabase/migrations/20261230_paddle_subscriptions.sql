-- ============================================================
-- GENELIBROS — Paddle: suscripciones con renovación automática
--
-- * Los pagos usan el núcleo existente (payment_orders,
--   record_provider_payment, apply_payment_refund).
-- * Cada suscripción guarda lo que se contrató (producto y créditos): un
--   cambio posterior del catálogo no altera a quien ya está suscrito.
-- * Cada renovación cobrada crea su propio pedido pagado y entrega los
--   créditos una sola vez, aunque Paddle repita el aviso.
-- * Solo escribe el servidor. El cliente ve las suyas.
--
-- Requiere 20261123. Idempotente.
-- ============================================================

create table if not exists public.payment_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  provider text not null,
  provider_subscription_id text not null,
  provider_customer_id text,
  catalog_code text references public.pricing_catalog(code),
  credits integer,
  status text not null check (status in ('active', 'trialing', 'past_due', 'paused', 'canceled')),
  current_period_end timestamptz,
  cancel_at timestamptz,              -- baja programada: activa hasta esta fecha
  provider_updated_at timestamptz,    -- descarta avisos que llegan desordenados
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_subscription_id)
);
create index if not exists payment_subscriptions_user_idx on public.payment_subscriptions (user_id, created_at desc);

alter table public.payment_subscriptions enable row level security;
drop policy if exists payment_subscriptions_read on public.payment_subscriptions;
create policy payment_subscriptions_read on public.payment_subscriptions for select to authenticated
  using (user_id = auth.uid() or public.is_staff());
grant select on public.payment_subscriptions to authenticated;
revoke insert, update, delete on public.payment_subscriptions from anon, authenticated;
grant all on public.payment_subscriptions to service_role;

/**
 * Servidor: guarda el estado de una suscripción. La primera vez necesita el
 * pedido que la originó (p_payment_id). Devuelve false si aún no se conoce.
 */
create or replace function public.sync_provider_subscription(
  p_provider text, p_subscription_id text, p_payment_id uuid, p_customer_id text, p_status text,
  p_period_end timestamptz, p_cancel_at timestamptz, p_updated_at timestamptz)
returns boolean language plpgsql security definer set search_path = public as $$
declare v public.payment_orders;
begin
  update public.payment_subscriptions
     set status = p_status, current_period_end = coalesce(p_period_end, current_period_end), cancel_at = p_cancel_at,
         provider_customer_id = coalesce(p_customer_id, provider_customer_id), provider_updated_at = p_updated_at, updated_at = now()
   where provider = p_provider and provider_subscription_id = p_subscription_id
     and (provider_updated_at is null or p_updated_at >= provider_updated_at);
  if found or exists (select 1 from public.payment_subscriptions where provider = p_provider and provider_subscription_id = p_subscription_id) then
    return true;
  end if;
  select * into v from public.payment_orders where id = p_payment_id and provider = p_provider and purpose = 'SUBSCRIPTION';
  if not found then return false; end if;
  insert into public.payment_subscriptions(user_id, provider, provider_subscription_id, provider_customer_id, catalog_code, credits, status, current_period_end, cancel_at, provider_updated_at)
  values (v.user_id, p_provider, p_subscription_id, p_customer_id, v.catalog_code, v.credits, p_status, p_period_end, p_cancel_at, p_updated_at)
  on conflict (provider, provider_subscription_id) do nothing;
  return true;
end;
$$;
revoke all on function public.sync_provider_subscription(text, text, uuid, text, text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.sync_provider_subscription(text, text, uuid, text, text, timestamptz, timestamptz, timestamptz) to service_role;

/** Servidor: registra el cobro de una renovación y entrega sus créditos (una sola vez). */
create or replace function public.record_subscription_renewal(
  p_provider text, p_subscription_id text, p_transaction_id text, p_amount numeric, p_currency text, p_raw jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.payment_subscriptions; v_id uuid; v_key text := p_provider || ':' || p_transaction_id;
begin
  select * into s from public.payment_subscriptions where provider = p_provider and provider_subscription_id = p_subscription_id for update;
  if not found then raise exception 'Suscripción desconocida: %', p_subscription_id; end if;
  insert into public.payment_orders(user_id, purpose, kind, amount, currency, status, provider, provider_order_id, idempotency_key, catalog_code, credits)
  values (s.user_id, 'SUBSCRIPTION', 'RECURRING', p_amount, upper(p_currency), 'PENDING', p_provider, p_transaction_id, v_key, s.catalog_code, s.credits)
  on conflict (idempotency_key) do nothing;
  select id into v_id from public.payment_orders where idempotency_key = v_key;
  perform public.record_provider_payment(v_id, p_provider, p_transaction_id, p_amount, p_currency, p_raw);
  return v_id;
end;
$$;
revoke all on function public.record_subscription_renewal(text, text, text, numeric, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_subscription_renewal(text, text, text, numeric, text, jsonb) to service_role;

notify pgrst, 'reload schema';
