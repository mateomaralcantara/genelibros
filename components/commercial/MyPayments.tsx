// Mis pagos: saldo de créditos y pedidos (pendientes, pagados…).

import React, { useCallback, useEffect, useState } from "react";
import {
  PAYMENT_STATUS_LABELS,
  cancelPaymentOrder,
  cancelSubscription,
  getMyCreditBalance,
  getMyCreditStatus,
  listMyCreditMovements,
  listMyPayments,
  listMySubscriptions,
  reportTransfer,
  subscriptionPortalUrl,
  type CreditMovement,
  type CreditStatus,
  type PaymentOrder,
  type Subscription,
} from "../../src/data/paymentsRepo";

const PURPOSE: Record<PaymentOrder["purpose"], string> = {
  BOOK: "Libro",
  CREDITS: "Créditos",
  SUBSCRIPTION: "Suscripción",
  EDITORIAL_ORDER: "Servicio editorial",
};
const PROVIDER: Record<string, string> = { PADDLE: "Tarjeta", PAYPAL: "PayPal", MANUAL_TRANSFER: "Transferencia" };
const btn = "rounded-lg px-3 py-1.5 text-[11px] font-black uppercase tracking-widest transition disabled:opacity-50";
const STATUS_COLOR: Record<string, string> = { PAID: "text-emerald-300", PENDING: "text-amber-200", FAILED: "text-red-300", CANCELLED: "text-slate-400" };

const PendingTransfer: React.FC<{ p: PaymentOrder; onChange: () => void }> = ({ p, onChange }) => {
  const [ref, setRef] = useState(p.transfer_reference ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <input aria-label="Referencia de tu transferencia" className="min-w-[200px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs" placeholder="Referencia de tu transferencia" value={ref} onChange={(e) => setRef(e.target.value)} />
      <button type="button" disabled={busy || !ref.trim() || ref === p.transfer_reference} className={`${btn} bg-amber-500 text-slate-950`} onClick={async () => { setBusy(true); try { await reportTransfer(p.id, ref); onChange(); } finally { setBusy(false); } }}>
        Enviar referencia
      </button>
      <button type="button" disabled={busy} className={`${btn} bg-slate-800 text-slate-300`} onClick={async () => { if (!confirm("¿Cancelar este pedido?")) return; setBusy(true); try { await cancelPaymentOrder(p.id); onChange(); } finally { setBusy(false); } }}>
        Cancelar
      </button>
    </div>
  );
};

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-DO") : "");

const SubscriptionCard: React.FC<{ s: Subscription; onChange: () => void }> = ({ s, onChange }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const until = date(s.current_period_end);
  return (
    <section aria-label="Tu suscripción" className="mt-6 rounded-2xl border border-indigo-400/30 bg-slate-900 p-4 text-sm">
      <h3 className="font-black text-white">Suscripción{s.catalog_code ? ` · ${s.catalog_code}` : ""}</h3>
      <p className={`mt-1 ${s.status === "past_due" ? "text-red-300" : "text-slate-300"}`}>
        {s.status === "past_due"
          ? "No se pudo cobrar la renovación. Actualiza tu tarjeta para no perderla."
          : s.status === "paused"
            ? "En pausa."
            : s.cancel_at
              ? `Cancelada: no se renovará. Sigue activa hasta el ${date(s.cancel_at)}.`
              : `Se renueva sola${until ? ` el ${until}` : ""}.`}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={`${btn} bg-slate-800 text-slate-200`} onClick={() => run(async () => { window.location.assign(await subscriptionPortalUrl(s)); })}>
          Tarjeta y facturas
        </button>
        {!s.cancel_at && (
          <button type="button" disabled={busy} className={`${btn} bg-slate-800 text-red-300`} onClick={() => {
            const active = s.status === "active";
            if (confirm(`¿Cancelar la suscripción? ${active ? `No se cobrará más y seguirá activa hasta el ${until || "final del periodo pagado"}.` : "Terminará ahora mismo."}`)) run(async () => { await cancelSubscription(s); onChange(); });
          }}>
            Cancelar suscripción
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-red-300">{error}</p>}
    </section>
  );
};

const MyPayments: React.FC = () => {
  const [items, setItems] = useState<PaymentOrder[] | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [credits, setCredits] = useState<CreditStatus | null>(null);
  const [movements, setMovements] = useState<CreditMovement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const load = useCallback(() => {
    Promise.all([listMyPayments(), getMyCreditBalance(), getMyCreditStatus(), listMyCreditMovements(), listMySubscriptions()])
      .then(([p, b, c, m, s]) => {
        setSubscriptions(s);
        setCredits(c);
        setMovements(m);
        setItems(p);
        setBalance(b);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="text-3xl font-black text-white">Mis pagos</h2>
      <div className="mt-4 inline-block rounded-2xl border border-amber-400/30 bg-amber-500/10 px-5 py-3">
        <div className="text-[10px] font-black uppercase tracking-widest text-amber-200">Saldo de créditos</div>
        <div className="text-3xl font-black text-white">{balance == null ? "…" : balance.toLocaleString("es-DO")}</div>
        {credits?.next_expiry ? (
          <div className="mt-1 text-xs text-amber-100">
            {credits.expiring.toLocaleString("es-DO")} son de tu suscripción; los próximos caducan el {new Date(credits.next_expiry).toLocaleDateString("es-DO")}.
          </div>
        ) : null}
      </div>
      {error && <div className="mt-4 text-sm text-red-300">{error}</div>}
      {subscriptions.map((s) => <SubscriptionCard key={s.id} s={s} onChange={load} />)}
      {items && !items.length && <p className="mt-6 text-sm text-slate-400">Todavía no tienes pagos.</p>}
      <ul className="mt-6 space-y-2">
        {items?.map((p) => (
          <li key={p.id} className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-black text-white">{PURPOSE[p.purpose]}{p.catalog_code ? ` · ${p.catalog_code}` : ""}</span>
              <span className="text-amber-200">{p.currency} {p.amount.toFixed(2)}</span>
              <span className="text-slate-400">{PROVIDER[p.provider ?? ""] ?? p.provider}</span>
              <span className={`ml-auto font-bold ${STATUS_COLOR[p.status] ?? "text-slate-300"}`}>{PAYMENT_STATUS_LABELS[p.status]}</span>
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {new Date(p.created_at).toLocaleString("es-DO")}
              {p.credits ? ` · ${p.credits} créditos` : ""}
              {p.refunded_amount > 0 ? ` · Devuelto ${p.currency} ${p.refunded_amount.toFixed(2)}` : ""}
              {p.transfer_reference ? ` · Ref. ${p.transfer_reference}` : ""}
            </div>
            {p.status === "PENDING" && p.provider === "MANUAL_TRANSFER" && (
              <>
                <p className="mt-2 text-xs text-amber-100">{p.transfer_reference ? "Estamos verificando tu transferencia." : "Cuando transfieras, escribe la referencia para que podamos verificarla."}</p>
                <PendingTransfer p={p} onChange={load} />
              </>
            )}
          </li>
        ))}
      </ul>
      {movements.length > 0 && (
        <>
          <h3 className="mt-8 text-lg font-black text-white">Movimientos de créditos</h3>
          <ul className="mt-3 divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900 text-sm">
            {movements.map((m) => (
              <li key={m.id} className="flex items-center gap-4 px-4 py-2">
                <span className="text-slate-200">{m.reason}</span>
                <span className="ml-auto text-xs text-slate-400">{new Date(m.created_at).toLocaleString("es-DO")}</span>
                <span className={`w-16 text-right font-black ${m.delta > 0 ? "text-emerald-300" : "text-slate-300"}`}>{m.delta > 0 ? "+" : ""}{m.delta.toLocaleString("es-DO")}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};

export default MyPayments;
