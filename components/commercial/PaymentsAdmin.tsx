// Panel de pagos (solo admin): transferencias por verificar, historial y
// configuración de métodos de pago (Paddle, PayPal, transferencia + datos bancarios).

import React, { useCallback, useEffect, useState } from "react";
import {
  PAYMENT_STATUS_LABELS,
  confirmTransfer,
  getPaymentConfig,
  getPaymentMethods,
  listPaymentsForAdmin,
  refundPayment,
  rejectPayment,
  savePaymentMethods,
  type PaymentConfig,
  type PaymentMethods,
  type PaymentOrder,
} from "../../src/data/paymentsRepo";

const input = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100";
const btn = "rounded-lg px-3 py-1.5 text-xs font-black uppercase tracking-widest transition disabled:opacity-50";

type Row = PaymentOrder & { email: string | null };

const PendingRow: React.FC<{ p: Row; onDone: () => void; onError: (m: string) => void }> = ({ p, onDone, onError }) => {
  const [ref, setRef] = useState(p.transfer_reference ?? "");
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      onDone();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="rounded-xl border border-amber-400/30 bg-slate-900 p-4 text-sm">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="font-black text-white">{p.email ?? p.user_id}</span>
        <span>{p.catalog_code ?? p.purpose}</span>
        <span className="font-black text-amber-200">{p.currency} {p.amount.toFixed(2)}</span>
        <span className="text-slate-400">{new Date(p.created_at).toLocaleString("es-DO")}</span>
      </div>
      <div className="mt-1 text-xs text-slate-400">Referencia informada por el cliente: {p.transfer_reference || "— (aún no la envía)"}</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input aria-label="Referencia bancaria verificada" className={`${input} max-w-xs`} placeholder="Referencia bancaria verificada" value={ref} onChange={(e) => setRef(e.target.value)} />
        <button
          type="button"
          disabled={busy || !ref.trim()}
          className={`${btn} bg-emerald-700 text-white hover:bg-emerald-600`}
          onClick={() => {
            if (!confirm(`¿Confirmas que recibiste ${p.currency} ${p.amount.toFixed(2)} en tu cuenta? Se activará la compra.`)) return;
            act(() => confirmTransfer(p.id, ref.trim()));
          }}
        >
          Confirmar pago recibido
        </button>
        <button type="button" disabled={busy} className={`${btn} bg-slate-800 text-red-300`} onClick={() => confirm("¿Rechazar este pedido?") && act(() => rejectPayment(p.id))}>
          Rechazar
        </button>
      </div>
    </li>
  );
};

const RefundForm: React.FC<{ p: Row; onDone: (status: string) => void; onClose: () => void }> = ({ p, onDone, onClose }) => {
  const left = Math.round((p.amount - p.refunded_amount) * 100) / 100;
  const online = p.provider === "PAYPAL" ? "PayPal" : p.provider === "PADDLE" ? "Paddle" : null;
  const [amount, setAmount] = useState(left.toFixed(2));
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = Math.round(Number(amount) * 100) / 100;
  const valid = value > 0 && value <= left && (Boolean(online) || Boolean(ref.trim()));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const what = `${p.currency} ${value.toFixed(2)} a ${p.email ?? p.user_id}`;
    if (!confirm(online ? `${online} devolverá ${what}. No se puede deshacer. ¿Continuar?` : `¿Confirmas que ya devolviste ${what} por transferencia?`)) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await refundPayment(p, value, ref.trim()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-700 bg-slate-900 p-3">
      <label className="text-slate-300">
        Importe a devolver ({p.currency}, máximo {left.toFixed(2)})
        <input className={`${input} mt-1`} type="number" min="0.01" max={left} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      {!online && (
        <label className="text-slate-300">
          Referencia de la devolución
          <input className={`${input} mt-1`} value={ref} onChange={(e) => setRef(e.target.value)} />
        </label>
      )}
      <button type="submit" disabled={busy || !valid} className={`${btn} bg-red-700 text-white hover:bg-red-600`}>
        {busy ? "Procesando…" : online ? `Reembolsar en ${online}` : "Registrar devolución"}
      </button>
      <button type="button" disabled={busy} onClick={onClose} className={`${btn} bg-slate-800 text-slate-200`}>Cancelar</button>
      <p className="w-full text-slate-400">También se retiran los créditos de esta compra que el cliente no haya gastado, en proporción a lo devuelto.</p>
      {error && <p role="alert" className="w-full text-red-300">{error}</p>}
    </form>
  );
};

const PaymentsAdmin: React.FC = () => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [methods, setMethods] = useState<PaymentMethods | null>(null);
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [refunding, setRefunding] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, m, c] = await Promise.all([listPaymentsForAdmin(), getPaymentMethods(), getPaymentConfig()]);
      setRows(r);
      setMethods(m ?? { paypal_enabled: false, transfer_enabled: true, transfer_instructions: "" });
      setConfig(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const pending = rows?.filter((r) => r.status === "PENDING" && r.provider === "MANUAL_TRANSFER") ?? [];
  const history = rows?.filter((r) => !(r.status === "PENDING" && r.provider === "MANUAL_TRANSFER")) ?? [];

  return (
    <div className="space-y-8">
      {notice && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-200">{notice}</div>}
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-200">{error}</div>}

      <section>
        <h3 className="mb-2 text-sm font-black uppercase tracking-widest text-amber-200">Transferencias por verificar ({pending.length})</h3>
        {!rows && <div className="text-sm text-slate-400">Cargando…</div>}
        {rows && !pending.length && <div className="text-sm text-slate-400">No hay transferencias pendientes.</div>}
        <ul className="space-y-2">
          {pending.map((p) => (
            <PendingRow key={p.id} p={p} onError={setError} onDone={() => { setNotice("Pago actualizado."); load(); }} />
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-400">
          Confirma solo cuando veas el dinero en tu cuenta bancaria. Los pagos de encargos editoriales se confirman dentro de cada encargo.
        </p>
      </section>

      {methods && (
        <section>
          <h3 className="mb-2 text-sm font-black uppercase tracking-widest text-amber-200">Métodos de pago</h3>
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm">
            <label className="flex flex-wrap items-center gap-2">
              <input type="checkbox" checked={Boolean(methods.paddle_enabled)} onChange={(e) => setMethods({ ...methods, paddle_enabled: e.target.checked })} />
              Tarjeta con Paddle
              <span className={`text-xs ${config?.paddle?.env === "live" && config.paddle.webhook ? "text-emerald-300" : "text-amber-300"}`}>
                {!config?.paddle?.env
                  ? "(faltan PADDLE_API_KEY y PADDLE_CLIENT_TOKEN en Vercel)"
                  : !config.paddle.webhook
                    ? "(falta PADDLE_WEBHOOK_SECRET en Vercel: sin él no se registran las renovaciones)"
                    : config.paddle.env === "live"
                      ? "(cobros reales)"
                      : "(modo de prueba: solo lo ven los administradores)"}
              </span>
            </label>
            <label className="flex flex-wrap items-center gap-2">
              <input type="checkbox" checked={methods.paypal_enabled} onChange={(e) => setMethods({ ...methods, paypal_enabled: e.target.checked })} />
              PayPal
              <span className={`text-xs ${config?.paypal.env ? "text-emerald-300" : "text-amber-300"}`}>
                {config?.paypal.env ? (config.paypal.env === "live" ? "(cobros reales)" : "(modo de prueba: solo lo ven los administradores)") : "(faltan PAYPAL_CLIENT_ID y PAYPAL_CLIENT_SECRET en Vercel)"}
              </span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={methods.transfer_enabled} onChange={(e) => setMethods({ ...methods, transfer_enabled: e.target.checked })} />
              Transferencia bancaria
            </label>
            <label className="block text-xs text-slate-400">
              Datos para la transferencia (los ve el cliente al pagar)
              <textarea className={`${input} mt-1 min-h-[120px]`} value={methods.transfer_instructions} onChange={(e) => setMethods({ ...methods, transfer_instructions: e.target.value })} />
            </label>
            <button type="button" className={`${btn} bg-emerald-700 text-white hover:bg-emerald-600`} onClick={async () => { setError(null); try { await savePaymentMethods(methods); setNotice("Métodos de pago guardados."); load(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } }}>
              Guardar métodos de pago
            </button>
          </div>
        </section>
      )}

      <section>
        <h3 className="mb-2 text-sm font-black uppercase tracking-widest text-slate-400">Historial</h3>
        <div className="overflow-x-auto"><table className="w-full text-xs">
          <tbody>
            {history.map((p) => (
              <React.Fragment key={p.id}>
              <tr className="border-t border-slate-800">
                <td className="py-1.5 text-slate-400">{new Date(p.created_at).toLocaleString("es-DO")}</td>
                <td className="py-1.5 text-slate-200">{p.email ?? p.user_id.slice(0, 8)}</td>
                <td className="py-1.5">{p.catalog_code ?? p.purpose}</td>
                <td className="py-1.5">{p.provider === "PAYPAL" ? "PayPal" : p.provider === "PADDLE" ? "Paddle" : "Transferencia"}</td>
                <td className="py-1.5 text-right text-amber-200">{p.currency} {p.amount.toFixed(2)}</td>
                <td className="py-1.5 pl-3 text-right font-bold">
                  {PAYMENT_STATUS_LABELS[p.status]}
                  {p.refunded_amount > 0 && <div className="font-normal text-slate-400">Devuelto {p.refunded_amount.toFixed(2)}</div>}
                </td>
                <td className="py-1.5 pl-3 text-right">
                  {(p.status === "PAID" || p.status === "PARTIALLY_REFUNDED") && (
                    <button type="button" className={`${btn} bg-slate-800 text-red-300`} onClick={() => setRefunding(refunding === p.id ? null : p.id)}>
                      Reembolsar
                    </button>
                  )}
                </td>
              </tr>
              {refunding === p.id && (
                <tr>
                  <td colSpan={7} className="pb-3">
                    <RefundForm
                      p={p}
                      onClose={() => setRefunding(null)}
                      onDone={(status) => {
                        setRefunding(null);
                        setNotice(status === "PENDING" ? "El reembolso está pendiente de aprobación; se registrará solo al completarse." : "Reembolso registrado.");
                        load();
                      }}
                    />
                  </td>
                </tr>
              )}
              </React.Fragment>
            ))}
            {rows && !history.length && (
              <tr><td className="py-2 text-slate-400">Sin pagos todavía.</td></tr>
            )}
          </tbody>
        </table></div>
      </section>
    </div>
  );
};

export default PaymentsAdmin;
