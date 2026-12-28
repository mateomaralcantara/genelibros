-- ============================================================
-- GENELIBROS — Reembolsos
--
-- * PayPal: el admin pulsa "Reembolsar" en Panel del equipo → Pagos. El
--   servidor pide el reembolso a PayPal y lo registra aquí. Si se hace desde
--   la web de PayPal (o hay un contracargo), lo registra el webhook firmado.
-- * Transferencia: el admin devuelve el dinero y registra la referencia.
-- * Al registrar un reembolso se retiran los créditos de esa compra que
--   queden sin gastar, en proporción a lo devuelto. Lo gastado no se cobra.
--
-- Requiere 20261122. Idempotente.
-- ============================================================

alter table public.payment_orders add column if not exists refunded_amount numeric(12,2) not null default 0;
alter table public.payment_orders add column if not exists credits_refunded integer not null default 0;

/** Núcleo: registra un reembolso ya hecho. Idempotente por (proveedor, id de reembolso). */
create or replace function public.apply_payment_refund(
  p_payment_id uuid, p_provider text, p_refund_id text, p_amount numeric, p_currency text,
  p_actor uuid default null, p_raw jsonb default '{}'::jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare v public.payment_orders; v_total numeric; v_status text; v_lot public.credit_ledger; v_take integer; v_new integer;
begin
  if coalesce(btrim(p_refund_id), '') = '' then raise exception 'Falta la referencia del reembolso'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'El importe del reembolso debe ser mayor que cero'; end if;
  select * into v from public.payment_orders where id = p_payment_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if v.provider is distinct from p_provider then raise exception 'Proveedor distinto al del pedido'; end if;
  if v.status = 'REFUNDED' then return v.status; end if;
  if v.status not in ('PAID', 'PARTIALLY_REFUNDED') then raise exception 'El pedido no está pagado (%)', v.status; end if;
  if upper(p_currency) <> upper(v.currency) then raise exception 'La moneda no coincide con la del pedido'; end if;

  insert into public.payment_transactions(payment_order_id, provider, provider_transaction_id, kind, amount, currency, status, recorded_by, raw)
  values (v.id, p_provider, btrim(p_refund_id), 'REFUND', round(p_amount, 2), upper(p_currency), 'SUCCEEDED', p_actor, coalesce(p_raw, '{}'::jsonb))
  on conflict (provider, provider_transaction_id, kind) do nothing;
  get diagnostics v_new = row_count;
  if v_new = 0 then
    if not exists (select 1 from public.payment_transactions where payment_order_id = v.id and provider = p_provider
                    and provider_transaction_id = btrim(p_refund_id) and kind = 'REFUND') then
      raise exception 'Esa referencia de reembolso ya se usó en otro pedido';
    end if;
    return v.status;
  end if;

  v_total := v.refunded_amount + round(p_amount, 2);
  if v_total > v.amount then raise exception 'El reembolso supera lo pagado (quedan %)', v.amount - v.refunded_amount; end if;
  v_status := case when v_total >= v.amount then 'REFUNDED' else 'PARTIALLY_REFUNDED' end;

  -- Créditos de esta compra aún sin gastar, en proporción a lo devuelto.
  perform public.credit_lock(v.user_id);
  perform public.credit_expire_lots(v.user_id);
  select * into v_lot from public.credit_ledger where payment_order_id = v.id for update;
  if found then
    v_take := least(v_lot.remaining, ceil(v_lot.delta * v_total / v.amount)::integer - v.credits_refunded);
    if v_take > 0 then
      update public.credit_ledger set remaining = remaining - v_take where id = v_lot.id;
      insert into public.credit_ledger(user_id, delta, reason, remaining)
      values (v.user_id, -v_take, 'Reembolso de ' || coalesce(v.catalog_code, v.purpose), 0);
    end if;
  end if;

  update public.payment_orders
     set refunded_amount = v_total, status = v_status, updated_at = now(),
         credits_refunded = credits_refunded + greatest(coalesce(v_take, 0), 0)
   where id = v.id;
  if v.purpose = 'EDITORIAL_ORDER' and v.reference_id is not null then
    insert into public.editorial_order_events(order_id, actor_id, kind, body)
    values (v.reference_id, p_actor, 'PAYMENT', 'Reembolso de ' || v.currency || ' ' || round(p_amount, 2) || '.');
  end if;
  return v_status;
end;
$$;
revoke all on function public.apply_payment_refund(uuid, text, text, numeric, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_payment_refund(uuid, text, text, numeric, text, uuid, jsonb) to service_role;

/** Admin: registrar la devolución de una transferencia (el dinero ya se envió). */
create or replace function public.admin_record_transfer_refund(p_payment_id uuid, p_amount numeric, p_reference text)
returns text language plpgsql security definer set search_path = public as $$
declare v_currency text;
begin
  if not public.has_role(array['admin']) then raise exception 'Solo un administrador' using errcode = '42501'; end if;
  select currency into v_currency from public.payment_orders where id = p_payment_id;
  return public.apply_payment_refund(p_payment_id, 'MANUAL_TRANSFER', p_reference, p_amount, v_currency, auth.uid());
end;
$$;
revoke all on function public.admin_record_transfer_refund(uuid, numeric, text) from public, anon;
grant execute on function public.admin_record_transfer_refund(uuid, numeric, text) to authenticated;

notify pgrst, 'reload schema';
