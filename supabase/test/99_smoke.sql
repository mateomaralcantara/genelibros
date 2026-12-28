-- Prueba de humo: lo que hace el código contra la forma final del esquema.
-- Solo para supabase/test (Postgres de pruebas). No ejecutar en producción.

insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111') on conflict do nothing;
insert into projects(id,user_id,title) values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','Libro') on conflict do nothing;
-- cola OS4 (api/os4-jobs.ts)
insert into generation_jobs(user_id,project_id,job_type,status,priority,payload,idempotency_key,lease_expires_at,heartbeat_at)
values ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','OS4_FULL_BOOK','WAITING_APPROVAL',5,'{}','k1',now(),now());
-- cola de capítulos (src/lib/jobsClient.ts)
insert into generation_jobs(user_id,project_id,job_type,chapter_number,status,target_words,progress_percent,current_step)
values ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','GENERATE_CHAPTER',1,'QUEUED',3000,0,'En cola');
-- worker de investigación: upsert por (job_id, source_key)
insert into research_jobs(id,user_id,project_id,topic,status,idempotency_key) values ('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','tema','QUEUED','k-research') on conflict do nothing;
insert into research_sources(job_id,user_id,project_id,source_key,url,title,source_class,credibility_score)
values ('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','s1','https://x','X','A',8)
on conflict (job_id,source_key) do update set credibility_score = excluded.credibility_score;
-- planes (elite-research)
update subscription_plans set plan_limits='{}'::jsonb, billing='{}'::jsonb where false;
select 'SMOKE OK';

-- ---------- Seguridad (RLS) de las tablas base ----------
-- En Supabase los roles tienen estos permisos por defecto; aquí se conceden a mano.
grant usage on schema public, auth to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
insert into auth.users(id) values ('44444444-4444-4444-4444-444444444444') on conflict do nothing;

do $$
declare n int;
begin
  -- Usuaria A crea su libro y un capítulo.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  insert into public.projects(id, user_id, title) values ('55555555-5555-5555-5555-555555555555', '11111111-1111-1111-1111-111111111111', 'Libro de A');
  insert into public.sections(project_id, type, chapter_number, title) values ('55555555-5555-5555-5555-555555555555', 'CHAPTER', 1, 'Capítulo de A');

  -- Usuario B no ve nada de A...
  perform set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
  select count(*) into n from public.projects where id = '55555555-5555-5555-5555-555555555555';
  if n <> 0 then raise exception 'RLS: B ve el libro de A'; end if;
  select count(*) into n from public.sections where project_id = '55555555-5555-5555-5555-555555555555';
  if n <> 0 then raise exception 'RLS: B ve los capítulos de A'; end if;

  -- ...ni puede escribir en su libro.
  begin
    insert into public.sections(project_id, type, chapter_number, title) values ('55555555-5555-5555-5555-555555555555', 'CHAPTER', 2, 'Intruso');
    raise exception 'RLS: B pudo crear un capítulo en el libro de A';
  exception when insufficient_privilege then null;
  end;

  -- B crea su perfil intentando aprobarse: queda en false.
  insert into public.profiles(user_id, email, has_access) values ('44444444-4444-4444-4444-444444444444', 'b@x.com', false);
  begin
    update public.profiles set has_access = true where user_id = '44444444-4444-4444-4444-444444444444';
    raise exception 'B pudo aprobarse a sí mismo';
  exception when insufficient_privilege then null;
  end;
  -- Una sola propuesta por libro (20261117_dedupe_singleton_sections.sql).
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  insert into public.sections(project_id, type, chapter_number, content) values ('55555555-5555-5555-5555-555555555555', 'PROPOSAL', null, 'Propuesta');
  begin
    insert into public.sections(project_id, type, chapter_number, content) values ('55555555-5555-5555-5555-555555555555', 'PROPOSAL', null, 'Otra propuesta');
    raise exception 'Se pudo crear una segunda propuesta en el mismo libro';
  exception when unique_violation then null;
  end;
  reset role;
end $$;
select 'RLS OK';

-- ---------- Modalidad D: encargo editorial y pago (20261118) ----------
insert into auth.users(id) values ('66666666-6666-6666-6666-666666666666'), ('77777777-7777-7777-7777-777777777777') on conflict do nothing;
insert into public.app_roles(user_id, role) values
  ('66666666-6666-6666-6666-666666666666', 'admin'),
  ('77777777-7777-7777-7777-777777777777', 'editor') on conflict do nothing;

do $$
declare v_order uuid; n int; v_status text;
begin
  -- Cliente A crea su solicitud.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  insert into public.editorial_orders(user_id, idea, working_title) values ('11111111-1111-1111-1111-111111111111', 'Mi historia familiar', 'Raíces') returning id into v_order;

  -- No puede crearla ya contratada ni con precio.
  begin
    insert into public.editorial_orders(user_id, idea, status) values ('11111111-1111-1111-1111-111111111111', 'x', 'CONTRATADO');
    raise exception 'El cliente creó un encargo con estado administrativo';
  exception when insufficient_privilege then null; end;

  -- No puede cambiar el estado (sin política UPDATE: 0 filas).
  update public.editorial_orders set status = 'ENTREGADO' where id = v_order;
  select status into v_status from public.editorial_orders where id = v_order;
  if v_status <> 'RECIBIDA' then raise exception 'El cliente cambió el estado de su encargo'; end if;

  -- No puede aprobar sin propuesta.
  begin
    perform public.editorial_client_approve_proposal(v_order);
    raise exception 'Se aprobó un encargo sin propuesta';
  exception when raise_exception then
    if sqlerrm like 'Se aprobó%' then raise; end if;
  end;

  -- Otro usuario no ve el encargo.
  perform set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
  select count(*) into n from public.editorial_orders where id = v_order;
  if n <> 0 then raise exception 'B ve el encargo de A'; end if;

  -- Editor: evalúa y envía propuesta (queda en el historial).
  perform set_config('request.jwt.claim.sub', '77777777-7777-7777-7777-777777777777', true);
  update public.editorial_orders set status = 'EN_EVALUACION', assigned_to = '77777777-7777-7777-7777-777777777777' where id = v_order;
  update public.editorial_orders set status = 'PROPUESTA_ENVIADA', proposal_amount = 100, proposal_currency = 'DOP',
         proposal_terms = 'Condiciones de prueba', proposal_sent_at = now() where id = v_order;
  select count(*) into n from public.editorial_order_events where order_id = v_order and kind = 'STATUS';
  if n <> 2 then raise exception 'Faltan eventos de estado: %', n; end if;

  -- El editor no puede confirmar pagos.
  begin
    perform public.admin_record_manual_payment(v_order, 100, 'DOP', 'REF-1');
    raise exception 'Un editor confirmó un pago';
  exception when insufficient_privilege then null; end;

  -- Cliente aprueba la propuesta (no queda pagado).
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  perform public.editorial_client_approve_proposal(v_order);
  select count(*) into n from public.payment_orders where reference_id = v_order and status = 'PAID';
  if n <> 0 then raise exception 'Aprobar marcó el pedido como pagado'; end if;
  -- El cliente no ve la asignación interna.
  select count(*) into n from public.editorial_order_events where order_id = v_order and kind = 'ASSIGNMENT';
  if n <> 0 then raise exception 'El cliente ve eventos internos'; end if;

  -- Admin confirma el pago verificado (dos veces = idempotente).
  perform set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', true);
  perform public.admin_record_manual_payment(v_order, 100, 'DOP', 'REF-1');
  perform public.admin_record_manual_payment(v_order, 100, 'DOP', 'REF-1');
  select count(*) into n from public.payment_transactions t join public.payment_orders o on o.id = t.payment_order_id where o.reference_id = v_order;
  if n <> 1 then raise exception 'Pago duplicado: % transacciones', n; end if;
  select status into v_status from public.editorial_orders where id = v_order;
  if v_status <> 'CONTRATADO' then raise exception 'El encargo no pasó a CONTRATADO: %', v_status; end if;

  -- El cliente ve su pago, no puede crear pagos.
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  select count(*) into n from public.payment_orders where reference_id = v_order and status = 'PAID';
  if n <> 1 then raise exception 'El cliente no ve su pago'; end if;
  begin
    insert into public.payment_orders(user_id, purpose, amount, currency, idempotency_key) values ('11111111-1111-1111-1111-111111111111', 'BOOK', 1, 'DOP', 'x');
    raise exception 'El cliente creó un pago';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
select 'EDITORIAL OK';

-- ---------- Motor de precios (20261119) ----------
grant select on public.pricing_catalog to anon;
do $$
declare n int; v numeric;
begin
  -- Público: ve los precios activos.
  set local role anon;
  select count(*) into n from public.pricing_catalog where kind = 'SUBSCRIPTION';
  if n <> 4 then raise exception 'Precios públicos no visibles: %', n; end if;
  reset role;

  -- Cliente y editor: no pueden cambiar precios (0 filas).
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  update public.pricing_catalog set price_usd = 1 where code = 'BOOK_ONE_CLICK';
  perform set_config('request.jwt.claim.sub', '77777777-7777-7777-7777-777777777777', true);
  update public.pricing_catalog set price_usd = 1 where code = 'BOOK_ONE_CLICK';
  select price_usd into v from public.pricing_catalog where code = 'BOOK_ONE_CLICK';
  if v <> 15 then raise exception 'Un no-admin cambió un precio: %', v; end if;

  -- Admin: cambia el precio y queda auditado.
  perform set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', true);
  update public.pricing_catalog set price_usd = 19 where code = 'BOOK_ONE_CLICK';
  select price_usd into v from public.pricing_catalog where code = 'BOOK_ONE_CLICK';
  if v <> 19 then raise exception 'El admin no pudo cambiar el precio'; end if;
  select count(*) into n from public.pricing_changes where item_key = 'BOOK_ONE_CLICK' and changed_by = '66666666-6666-6666-6666-666666666666';
  if n <> 1 then raise exception 'Cambio de precio sin auditoría'; end if;
  reset role;
end $$;
select 'PRICING OK';

-- ---------- Cobro: transferencia y PayPal (20261120) ----------
insert into auth.users(id) values ('88888888-8888-8888-8888-888888888888') on conflict do nothing;
insert into public.profiles(user_id, email, has_access) values ('88888888-8888-8888-8888-888888888888', 'c@x.com', false) on conflict do nothing;
do $$
declare v_pay uuid; v_pay2 uuid; v_pp uuid; n int; b int; acc boolean;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', '88888888-8888-8888-8888-888888888888', true);

  -- El cliente pide un paquete por transferencia: el importe sale del catálogo.
  v_pay := public.client_create_transfer_order('CREDITS_275');
  v_pay2 := public.client_create_transfer_order('CREDITS_275');
  if v_pay <> v_pay2 then raise exception 'Se duplicó el pedido pendiente'; end if;
  select count(*) into n from public.payment_orders where id = v_pay and amount = 25 and currency = 'USD' and credits = 275 and status = 'PENDING';
  if n <> 1 then raise exception 'Pedido de transferencia incorrecto'; end if;
  begin
    perform public.client_create_transfer_order('EDITORIAL_GUIA');
    raise exception 'Se pudo comprar un nivel editorial por catálogo';
  exception when raise_exception then
    if sqlerrm like 'Se pudo%' then raise; end if;
  end;
  perform public.client_report_transfer(v_pay, 'REF-123');

  -- El cliente no puede marcarlo pagado ni confirmarlo, ni entregarse créditos.
  update public.payment_orders set status = 'PAID' where id = v_pay;
  begin
    perform public.admin_confirm_transfer(v_pay, 'REF-123');
    raise exception 'El cliente confirmó su propia transferencia';
  exception when insufficient_privilege then null; end;
  begin
    perform public.fulfill_payment_order(v_pay);
    raise exception 'El cliente ejecutó la entrega';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.credit_ledger(user_id, delta, reason) values ('88888888-8888-8888-8888-888888888888', 1000, 'x');
    raise exception 'El cliente se regaló créditos';
  exception when insufficient_privilege then null; end;
  select status into strict n from (select 1) x, lateral (select case when status = 'PENDING' then 1 else 0 end as status from public.payment_orders where id = v_pay) y;
  if n <> 1 then raise exception 'El cliente cambió el estado del pago'; end if;

  -- El admin confirma (dos veces): una transacción, créditos una vez, acceso activado.
  perform set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', true);
  perform public.admin_confirm_transfer(v_pay, 'BANCO-998877');
  perform public.admin_confirm_transfer(v_pay, 'BANCO-998877');
  select count(*) into n from public.payment_transactions where payment_order_id = v_pay;
  if n <> 1 then raise exception 'Transacciones duplicadas: %', n; end if;
  select coalesce(sum(delta), 0) into b from public.credit_ledger where user_id = '88888888-8888-8888-8888-888888888888';
  if b <> 275 then raise exception 'Créditos entregados: %', b; end if;
  select has_access into acc from public.profiles where user_id = '88888888-8888-8888-8888-888888888888';
  if acc is not true then raise exception 'El pago no activó el acceso'; end if;

  -- El cliente ve su saldo.
  perform set_config('request.jwt.claim.sub', '88888888-8888-8888-8888-888888888888', true);
  select balance into b from public.credit_balances where user_id = '88888888-8888-8888-8888-888888888888';
  if b <> 275 then raise exception 'Saldo visible: %', b; end if;
  reset role;

  -- PayPal (servidor): importe distinto se rechaza; el correcto entrega una sola vez.
  insert into public.payment_orders(user_id, purpose, amount, currency, provider, idempotency_key, catalog_code, credits)
  values ('88888888-8888-8888-8888-888888888888', 'CREDITS', 10, 'USD', 'PAYPAL', 'PAYPAL:test', 'CREDITS_100', 100)
  returning id into v_pp;
  begin
    perform public.record_provider_payment(v_pp, 'PAYPAL', 'CAP-1', 1, 'USD');
    raise exception 'Se aceptó un importe distinto';
  exception when raise_exception then
    if sqlerrm like 'Se aceptó%' then raise; end if;
  end;
  perform public.record_provider_payment(v_pp, 'PAYPAL', 'CAP-1', 10, 'USD');
  perform public.record_provider_payment(v_pp, 'PAYPAL', 'CAP-1', 10, 'USD');
  select coalesce(sum(delta), 0) into b from public.credit_ledger where user_id = '88888888-8888-8888-8888-888888888888';
  if b <> 375 then raise exception 'Créditos tras PayPal: %', b; end if;

  -- Un usuario sigue sin poder activarse el acceso por su cuenta.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
  begin
    update public.profiles set has_access = true where user_id = '44444444-4444-4444-4444-444444444444';
    raise exception 'El usuario se activó el acceso';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
select 'CHECKOUT OK';

-- ---------- Plan gratis (20261121) ----------
do $$
declare n int; v int;
begin
  -- Público: ve el plan gratis en el catálogo.
  set local role anon;
  select count(*) into n from public.pricing_catalog where code = 'FREE_PLAN' and kind = 'FREE' and price_usd = 0 and (limits->>'max_words')::int = 5000;
  if n <> 1 then raise exception 'Plan gratis no visible'; end if;
  reset role;

  -- El usuario no puede sumarse ni borrarse palabras.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '88888888-8888-8888-8888-888888888888', true);
  begin
    perform public.free_plan_record('88888888-8888-8888-8888-888888888888', -100000);
    raise exception 'El usuario ejecutó free_plan_record';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.free_plan_usage(user_id, words_used) values ('88888888-8888-8888-8888-888888888888', 0);
    raise exception 'El usuario escribió su consumo';
  exception when insufficient_privilege then null; end;
  reset role;

  -- El servidor suma el consumo (acumulativo, sin negativos).
  v := public.free_plan_record('88888888-8888-8888-8888-888888888888', 1200);
  v := public.free_plan_record('88888888-8888-8888-8888-888888888888', 900);
  v := public.free_plan_record('88888888-8888-8888-8888-888888888888', -50);
  if v <> 2100 then raise exception 'Consumo del plan gratis: %', v; end if;

  -- El usuario ve solo su consumo.
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '88888888-8888-8888-8888-888888888888', true);
  select count(*) into n from public.free_plan_usage where words_used = 2100;
  if n <> 1 then raise exception 'El usuario no ve su consumo'; end if;
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  select count(*) into n from public.free_plan_usage;
  if n <> 0 then raise exception 'Un usuario ve el consumo de otro'; end if;
  reset role;
end $$;
select 'FREE PLAN OK';

-- ---------- Consumo de créditos (20261122) ----------
-- 88…: compró CREDITS_275 + CREDITS_100 (375 créditos) en la prueba de pagos.
do $$
declare
  u uuid := '88888888-8888-8888-8888-888888888888'; u2 uuid := '99999999-9999-9999-9999-999999999999';
  p uuid; p2 uuid; j uuid; r jsonb; r2 jsonb; n int; b int; i int; t text; v_pay uuid; e1 timestamptz; e2 timestamptz;
begin
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.projects(user_id, title) values (u, 'Libro A') returning id into p;
  insert into public.projects(user_id, title) values (u, 'Libro B') returning id into p2;

  -- Sin compras (o del equipo): no se descuenta nada.
  r := public.credit_charge('44444444-4444-4444-4444-444444444444', 'CHAPTER', null, 1);
  if (r->>'metered')::boolean then raise exception 'Se cobró a una cuenta sin compras'; end if;
  r := public.credit_charge('66666666-6666-6666-6666-666666666666', 'CHAPTER', null, 1);
  if (r->>'metered')::boolean then raise exception 'Se cobró al equipo'; end if;

  -- Un libro nuevo de 12 capítulos cuesta exactamente 150.
  r := public.credit_charge(u, 'OUTLINE', p);      perform public.credit_settle((r->>'charge_id')::uuid);
  r := public.credit_charge(u, 'PROPOSAL', p);     perform public.credit_settle((r->>'charge_id')::uuid);
  r := public.credit_charge(u, 'INTRODUCTION', p); perform public.credit_settle((r->>'charge_id')::uuid);
  for i in 1..12 loop
    r := public.credit_charge(u, 'CHAPTER', p, i); perform public.credit_settle((r->>'charge_id')::uuid);
  end loop;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 375 - 150 then raise exception 'Saldo tras un libro: %', b; end if;

  -- Regenerar cuesta como reescritura; un fallo lo devuelve una sola vez.
  r := public.credit_charge(u, 'CHAPTER', p, 3);
  if (r->>'cost')::int <> 20 then raise exception 'Regenerar costó %', r->>'cost'; end if;
  if not public.credit_release((r->>'charge_id')::uuid) then raise exception 'No se devolvió'; end if;
  if public.credit_release((r->>'charge_id')::uuid) then raise exception 'Se devolvió dos veces'; end if;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 225 then raise exception 'Saldo tras devolver: %', b; end if;
  -- Un cargo firme no se puede devolver con credit_release.
  r := public.credit_charge(u, 'AGENT'); perform public.credit_settle((r->>'charge_id')::uuid);
  if public.credit_release((r->>'charge_id')::uuid) then raise exception 'Se devolvió un cargo firme'; end if;

  -- El proyecto de otro usuario no da derecho al tope del libro.
  r := public.credit_charge(u, 'CHAPTER', '22222222-2222-2222-2222-222222222222', 1);
  if (r->>'cost')::int <> 25 then raise exception 'Proyecto ajeno: %', r->>'cost'; end if;
  perform public.credit_release((r->>'charge_id')::uuid);

  -- Trabajo largo: se cobra al encolar; vuelve si fracasa; reanudarlo lo cobra otra vez.
  insert into public.research_jobs(user_id, project_id, chapter_number, topic, status, idempotency_key) values (u, p2, 1, 't', 'QUEUED', 'cr-1') returning id into j;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 184 then raise exception 'Investigación encolada: %', b; end if;
  update public.research_jobs set status = 'RUNNING' where id = j;
  update public.research_jobs set status = 'QUEUED' where id = j;
  update public.research_jobs set status = 'RUNNING' where id = j;
  update public.research_jobs set status = 'DEAD_LETTER' where id = j;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 224 then raise exception 'Investigación fracasada: %', b; end if;
  update public.research_jobs set status = 'QUEUED' where id = j;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 184 then raise exception 'Investigación reanudada: %', b; end if;

  -- Cancelar antes de empezar devuelve; después de empezar, no.
  insert into public.generation_jobs(user_id, project_id, job_type, status) values (u, p2, 'OS4_FULL_BOOK', 'QUEUED') returning id into j;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 34 then raise exception 'Libro completo: %', b; end if;
  update public.generation_jobs set status = 'CANCELLED' where id = j;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 184 then raise exception 'Cancelado sin empezar: %', b; end if;
  insert into public.generation_jobs(user_id, project_id, job_type, status) values (u, p2, 'OS4_FULL_BOOK', 'QUEUED') returning id into j;
  update public.generation_jobs set status = 'RUNNING' where id = j;
  update public.generation_jobs set status = 'CANCELLED' where id = j;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 34 then raise exception 'Cancelado a medias: %', b; end if;

  -- Sin saldo: ni cobro ni trabajo.
  begin
    insert into public.research_jobs(user_id, project_id, topic, status, idempotency_key) values (u, p2, 't2', 'QUEUED', 'cr-2');
    raise exception 'Se encoló sin saldo';
  exception when sqlstate 'PT402' then null; end;
  select count(*) into n from public.research_jobs where idempotency_key = 'cr-2';
  if n <> 0 then raise exception 'Quedó un trabajo sin pagar'; end if;

  -- Una función que murió a medias: el siguiente cobro la devuelve.
  r := public.credit_charge(u, 'REWRITE');
  update public.credit_charges set created_at = now() - interval '20 minutes' where id = (r->>'charge_id')::uuid;
  r2 := public.credit_charge(u, 'AGENT');
  if (r2->>'balance')::int <> 33 then raise exception 'Cargo abandonado: %', r2; end if;

  -- Suscripción: caduca al mes; renovar antes suma otro mes; se gasta primero.
  insert into auth.users(id) values (u2) on conflict do nothing;
  insert into public.payment_orders(user_id, purpose, amount, currency, provider, idempotency_key, catalog_code, credits)
  values (u2, 'SUBSCRIPTION', 25, 'USD', 'PAYPAL', 'PAYPAL:sub1', 'SUB_AUTOR_INICIAL', 300) returning id into v_pay;
  perform public.record_provider_payment(v_pay, 'PAYPAL', 'CAP-S1', 25, 'USD');
  select expires_at into e1 from public.credit_ledger where payment_order_id = v_pay;
  if e1 is null or e1 <> now() + interval '1 month' then raise exception 'Caducidad: %', e1; end if;
  insert into public.payment_orders(user_id, purpose, amount, currency, provider, idempotency_key, catalog_code, credits)
  values (u2, 'SUBSCRIPTION', 25, 'USD', 'PAYPAL', 'PAYPAL:sub2', 'SUB_AUTOR_INICIAL', 300) returning id into v_pay;
  perform public.record_provider_payment(v_pay, 'PAYPAL', 'CAP-S2', 25, 'USD');
  select expires_at into e2 from public.credit_ledger where payment_order_id = v_pay;
  if e2 <> e1 + interval '1 month' then raise exception 'Renovación: %', e2; end if;
  perform public.admin_adjust_credits(u2, 50, 'Cortesía');
  r := public.credit_charge(u2, 'RESEARCH');
  select remaining into n from public.credit_ledger where user_id = u2 and expires_at = e1;
  if n <> 260 then raise exception 'No se gastó primero lo que caduca: %', n; end if;
  -- Caducan los dos meses: quedan solo los 50 sin caducidad.
  update public.credit_ledger set expires_at = now() - interval '1 day' where user_id = u2 and expires_at is not null;
  select balance into b from public.credit_balances where user_id = u2;
  if b <> 50 then raise exception 'Saldo tras caducar: %', b; end if;
  -- Si falla algo cobrado antes de caducar, lo devuelto (y solo eso) se puede usar.
  perform public.credit_release((r->>'charge_id')::uuid);
  select balance into b from public.credit_balances where user_id = u2;
  if b <> 90 then raise exception 'Devolución tras caducar: %', b; end if;

  -- El libro de movimientos cuadra siempre con los lotes.
  select count(*) into n from (select user_id from public.credit_ledger group by user_id having sum(delta) <> sum(remaining)) x;
  if n <> 0 then raise exception 'Movimientos descuadrados en % usuarios', n; end if;

  -- El cliente no puede tocar créditos ni crear trabajos por su cuenta.
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  foreach t in array array[
    format('select public.credit_release(%L)', r2->>'charge_id'),
    format('select public.credit_refund(%L)', r2->>'charge_id'),
    format('select public.admin_adjust_credits(%L, 1000, %L)', u, 'x'),
    format('insert into public.generation_jobs(user_id, project_id, job_type, status) values (%L, %L, %L, %L)', u, p2, 'OS4_FULL_BOOK', 'QUEUED')] loop
    begin
      execute t;
      raise exception 'El cliente pudo ejecutar: %', t;
    exception when insufficient_privilege then null; end;
  end loop;
  r := public.my_credit_status();
  if (r->>'balance')::int <> 33 or not (r->>'metered')::boolean then raise exception 'my_credit_status: %', r; end if;
  reset role;
end $$;
select 'CREDITS OK';

-- ---------- Reembolsos (20261123) ----------
do $$
declare u uuid := '7a7a7a7a-0000-4000-8000-000000000001'; adm uuid := '7a7a7a7a-0000-4000-8000-000000000002'; p uuid; p2 uuid; b integer; s text;
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  insert into auth.users(id) values (u), (adm) on conflict do nothing;
  insert into public.app_roles(user_id, role) values (adm, 'admin') on conflict do nothing;
  insert into public.payment_orders(user_id, purpose, amount, currency, provider, idempotency_key, credits)
  values (u, 'CREDITS', 20, 'USD', 'PAYPAL', 'PAYPAL:rf1', 200) returning id into p;
  begin
    perform public.apply_payment_refund(p, 'PAYPAL', 'RF0', 5, 'USD');
    raise exception 'Se reembolsó un pedido sin pagar';
  exception when raise_exception then if sqlerrm not like 'El pedido no está pagado%' then raise; end if; end;
  perform public.record_provider_payment(p, 'PAYPAL', 'CAP-RF', 20, 'USD');

  -- Parcial: retira la cuarta parte. Repetir el aviso no hace nada.
  s := public.apply_payment_refund(p, 'PAYPAL', 'RF1', 5, 'USD');
  perform public.apply_payment_refund(p, 'PAYPAL', 'RF1', 5, 'USD');
  select balance into b from public.credit_balances where user_id = u;
  if s <> 'PARTIALLY_REFUNDED' or b <> 150 then raise exception 'Parcial: % %', s, b; end if;
  begin
    perform public.apply_payment_refund(p, 'PAYPAL', 'RF2', 16, 'USD');
    raise exception 'Reembolsó más de lo pagado';
  exception when raise_exception then if sqlerrm not like 'El reembolso supera%' then raise; end if; end;

  -- Total tras gastar: retira solo lo que queda, sin dejar saldo negativo.
  perform public.credit_charge(u, 'REWRITE');
  s := public.apply_payment_refund(p, 'PAYPAL', 'RF3', 15, 'USD');
  select balance into b from public.credit_balances where user_id = u;
  if s <> 'REFUNDED' or b <> 0 then raise exception 'Total: % %', s, b; end if;
  if not public.credit_is_metered(u) then raise exception 'Tras el reembolso quedó con uso ilimitado'; end if;

  -- Transferencia: solo admin, sin tocar otras compras del cliente.
  insert into public.payment_orders(user_id, purpose, amount, currency, provider, idempotency_key, credits, status)
  values (u, 'CREDITS', 10, 'USD', 'MANUAL_TRANSFER', 'TRANSFER:rf', 100, 'PAID') returning id into p2;
  perform public.fulfill_payment_order(p2);
  perform public.admin_adjust_credits(u, 7, 'Cortesía');
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  begin
    perform public.admin_record_transfer_refund(p2, 10, 'DEV-1');
    raise exception 'Un cliente registró un reembolso';
  exception when insufficient_privilege then null; end;
  begin
    perform public.apply_payment_refund(p2, 'MANUAL_TRANSFER', 'DEV-1', 10, 'USD');
    raise exception 'Un cliente llamó al núcleo de reembolsos';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', adm::text, true);
  s := public.admin_record_transfer_refund(p2, 10, 'DEV-1');
  reset role;
  select balance into b from public.credit_balances where user_id = u;
  if s <> 'REFUNDED' or b <> 7 then raise exception 'Transferencia: % %', s, b; end if;
  if exists (select 1 from public.credit_ledger group by user_id having sum(delta) <> sum(remaining)) then raise exception 'Movimientos descuadrados'; end if;
end $$;
select 'REEMBOLSOS OK';

-- Portada y maquetación: solo el dueño del libro, y solo imágenes JPEG.
do $$
declare
  u uuid := '7b7b7b7b-0000-4000-8000-000000000001';
  other uuid := '7b7b7b7b-0000-4000-8000-000000000002';
  p uuid;
  n int;
begin
  insert into auth.users(id, email) values (u, 'portada@example.com'), (other, 'otro@example.com');
  insert into public.projects(user_id, title) values (u, 'Con portada') returning id into p;
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  insert into public.project_design(project_id, cover) values (p, 'data:image/jpeg;base64,AAAA');
  begin
    update public.project_design set cover = 'https://example.com/a.jpg' where project_id = p;
    raise exception 'Aceptó una portada que no es JPEG';
  exception when check_violation then null; end;
  perform set_config('request.jwt.claim.sub', other::text, true);
  select count(*) into n from public.project_design;
  if n <> 0 then raise exception 'Otro usuario ve la portada'; end if;
  update public.project_design set cover = null where project_id = p;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Otro usuario cambió la portada'; end if;
  begin
    insert into public.project_design(project_id) values (p);
    raise exception 'Otro usuario creó un diseño en un libro ajeno';
  exception when insufficient_privilege then null; end;
  reset role;
  delete from public.projects where id = p;
  if exists (select 1 from public.project_design where project_id = p) then raise exception 'La portada sobrevivió al libro'; end if;
end $$;
select 'PORTADA OK';

-- Imágenes interiores: solo el dueño del libro.
do $$
declare
  u uuid := '7c7c7c7c-0000-4000-8000-000000000001';
  other uuid := '7c7c7c7c-0000-4000-8000-000000000002';
  p uuid;
  n int;
begin
  insert into auth.users(id, email) values (u, 'imagenes@example.com'), (other, 'otro-imagenes@example.com');
  insert into public.projects(user_id, title) values (u, 'Con imágenes') returning id into p;
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  insert into public.project_images(project_id, section, image) values (p, 'chap-2', 'data:image/jpeg;base64,AAAA');
  begin
    insert into public.project_images(project_id, section, image) values (p, 'otra', 'data:image/jpeg;base64,AAAA');
    raise exception 'Aceptó una sección desconocida';
  exception when check_violation then null; end;
  perform set_config('request.jwt.claim.sub', other::text, true);
  select count(*) into n from public.project_images;
  if n <> 0 then raise exception 'Otro usuario ve las imágenes'; end if;
  delete from public.project_images where project_id = p;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Otro usuario borró las imágenes'; end if;
  begin
    insert into public.project_images(project_id, section, image) values (p, 'intro', 'data:image/jpeg;base64,AAAA');
    raise exception 'Otro usuario añadió imágenes a un libro ajeno';
  exception when insufficient_privilege then null; end;
  reset role;
  delete from public.projects where id = p;
  if exists (select 1 from public.project_images where project_id = p) then raise exception 'Las imágenes sobrevivieron al libro'; end if;
end $$;
select 'IMAGENES OK';

-- ---------- Paddle: suscripciones (20261230) ----------
do $$
declare u uuid := '7c7c7c7c-0000-4000-8000-000000000001'; other uuid := '7c7c7c7c-0000-4000-8000-000000000002'; p uuid; r uuid; b integer; n integer; s public.payment_subscriptions;
begin
  perform set_config('request.jwt.claim.role', 'service_role', true);
  insert into auth.users(id) values (u), (other) on conflict do nothing;
  insert into public.payment_orders(user_id, purpose, kind, amount, currency, provider, provider_order_id, idempotency_key, catalog_code, credits)
  values (u, 'SUBSCRIPTION', 'RECURRING', 25, 'USD', 'PADDLE', 'txn_1', 'PADDLE:a', 'SUB_AUTOR_INICIAL', 300) returning id into p;
  if public.sync_provider_subscription('PADDLE', 'sub_1', null, 'ctm_1', 'active', now() + interval '1 month', null, now()) then
    raise exception 'Creó una suscripción sin pedido';
  end if;
  begin
    perform public.record_subscription_renewal('PADDLE', 'sub_1', 'txn_2', 25, 'USD');
    raise exception 'Renovó una suscripción desconocida';
  exception when raise_exception then if sqlerrm not like 'Suscripción desconocida%' then raise; end if; end;
  perform public.record_provider_payment(p, 'PADDLE', 'txn_1', 25, 'USD');
  if not public.sync_provider_subscription('PADDLE', 'sub_1', p, 'ctm_1', 'active', now() + interval '1 month', null, now()) then raise exception 'No creó la suscripción'; end if;

  -- Renovación repetida: un solo pedido y una sola entrega.
  r := public.record_subscription_renewal('PADDLE', 'sub_1', 'txn_2', 25, 'USD');
  if r <> public.record_subscription_renewal('PADDLE', 'sub_1', 'txn_2', 25, 'USD') then raise exception 'Renovación duplicada'; end if;
  select balance into b from public.credit_balances where user_id = u;
  if b <> 600 then raise exception 'Créditos tras renovar: %', b; end if;
  select count(*) into n from public.payment_orders where user_id = u and status = 'PAID' and fulfilled_at is not null;
  if n <> 2 then raise exception 'Pedidos: %', n; end if;

  -- Baja; un aviso anterior que llega tarde no la deshace.
  perform public.sync_provider_subscription('PADDLE', 'sub_1', null, null, 'canceled', null, null, now() + interval '1 minute');
  perform public.sync_provider_subscription('PADDLE', 'sub_1', null, null, 'active', null, null, now());
  select * into s from public.payment_subscriptions where provider_subscription_id = 'sub_1';
  if s.status <> 'canceled' or s.credits <> 300 or s.provider_customer_id <> 'ctm_1' then raise exception 'Suscripción: %', s; end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', other::text, true);
  select count(*) into n from public.payment_subscriptions;
  if n <> 0 then raise exception 'Otro usuario ve la suscripción'; end if;
  perform set_config('request.jwt.claim.sub', u::text, true);
  select count(*) into n from public.payment_subscriptions;
  if n <> 1 then raise exception 'No ve su suscripción'; end if;
  update public.payment_subscriptions set credits = 99999;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'El cliente cambió su suscripción'; end if;
  begin
    perform public.record_subscription_renewal('PADDLE', 'sub_1', 'txn_9', 25, 'USD');
    raise exception 'El cliente se renovó solo';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
select 'PADDLE OK';
