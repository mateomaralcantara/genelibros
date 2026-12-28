#!/usr/bin/env bash
# Instala el esquema completo en una base Postgres VACÍA siguiendo
# supabase/install-order.txt y ejecuta la prueba de humo.
# Uso: DATABASE_URL=postgres://... scripts/db-install-test.sh
set -euo pipefail
: "${DATABASE_URL:?Define DATABASE_URL (base de pruebas vacía, nunca producción)}"
run() { echo "→ $1"; psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f "$1"; }

run supabase/test/00_supabase_stub.sql
grep -vE '^\s*(#|$)' supabase/install-order.txt | while read -r file; do run "$file"; done
run supabase/test/99_smoke.sql

# La reconciliación debe ser idempotente.
run supabase/migrations/20261115_reconcile_shared_tables.sql
echo "✅ Esquema instalado y prueba de humo OK"

# Consumo de créditos: re-ejecutar la migración no cambia ningún saldo.
balances() { psql "$DATABASE_URL" -At -c "select user_id, balance from public.credit_balances order by 1"; }
before=$(balances)
run supabase/migrations/20261122_credit_consumption.sql
run supabase/migrations/20261123_refunds.sql
run supabase/migrations/20261228_book_design.sql
run supabase/migrations/20261229_book_images.sql
run supabase/migrations/20261230_paddle_subscriptions.sql
[ "$before" = "$(balances)" ] || { echo "❌ Re-ejecutar la migración cambió los saldos"; exit 1; }

# Cobros simultáneos: el saldo nunca queda negativo ni se cobra de más.
user=99999999-9999-9999-9999-999999999999
start=$(psql "$DATABASE_URL" -At -c "select balance from public.credit_balances where user_id = '$user'")
for _ in 1 2 3 4 5 6 7 8; do
  psql "$DATABASE_URL" -q -At -c "select public.credit_charge('$user', 'REWRITE')" >/dev/null 2>&1 &
done
wait
left=$(psql "$DATABASE_URL" -At -c "select balance from public.credit_balances where user_id = '$user'")
[ "$left" = "$((start % 20))" ] || { echo "❌ Cobros simultáneos: de $start quedaron $left"; exit 1; }
echo "✅ Créditos: idempotente y sin carreras"

# Volver a ejecutar el catálogo no debe pisar los precios cambiados desde el panel.
run supabase/migrations/20261119_pricing_catalog.sql
price=$(psql "$DATABASE_URL" -At -c "select price_usd from public.pricing_catalog where code = 'BOOK_ONE_CLICK'")
[ "$price" = "19.00" ] || { echo "❌ La migración pisó un precio editado ($price)"; exit 1; }
echo "✅ Re-ejecutar el catálogo conserva los precios editados"
