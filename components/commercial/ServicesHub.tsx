// Centro comercial de LibroSeller: las cuatro modalidades, cada una con su
// página y sus precios. Sin precios en el código: se leen de pricing_catalog
// (editable desde el panel del equipo → Precios).

import React, { useEffect, useState } from "react";
import EditorialRequestForm from "./EditorialRequestForm";
import MyEditorialOrders from "./MyEditorialOrders";
import CheckoutDialog, { type CheckoutTarget } from "./CheckoutDialog";
import MyPayments from "./MyPayments";
import { BuyContext, CreditPacks, EditorialTiers, PaymentsNote, PricingCards, fromPrice } from "./PricingSections";
import { listCatalog } from "../../src/data/pricingRepo";
import type { CatalogItem } from "../../src/lib/commercial/pricing";

type Page = "hub" | "A" | "B" | "C" | "D" | "D_FORM" | "MY_ORDERS" | "MY_PAYMENTS";

const card =
  "text-left rounded-2xl border p-5 transition hover:-translate-y-0.5 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-indigo-400";
const btn = "rounded-xl px-4 py-2.5 text-xs font-black uppercase tracking-widest transition";

const MODALITIES = [
  {
    key: "D" as const,
    title: "Encarga tu libro a nuestro equipo editorial",
    tag: "Servicio premium",
    text: "Tienes una idea, una historia o conocimientos que quieres convertir en un libro profesional, pero no quieres escribirlo tú. Nuestro equipo lo hace por ti.",
    accent: "border-amber-400/40 bg-gradient-to-br from-amber-500/15 to-fuchsia-500/10",
  },
  {
    key: "A" as const,
    title: "Crea tu propio libro",
    tag: "Libro individual",
    text: "Compra la generación de un libro y desarróllalo tú mismo con GeneSeller, sin suscripción.",
    accent: "border-slate-700 bg-slate-900",
  },
  {
    key: "B" as const,
    title: "Suscripción de autor",
    tag: "Para producir libros continuamente",
    text: "Un plan periódico con créditos mensuales para escribir varios libros.",
    accent: "border-slate-700 bg-slate-900",
  },
  {
    key: "C" as const,
    title: "Créditos de producción",
    tag: "Sin suscripción",
    text: "Compra paquetes de créditos y úsalos cuando quieras.",
    accent: "border-slate-700 bg-slate-900",
  },
];

const EDITORIAL_FLOW = [
  "Nos cuentas tu idea con un formulario sencillo.",
  "Un asesor editorial evalúa el proyecto.",
  "Te enviamos una propuesta de trabajo con condiciones y precio.",
  "Apruebas la propuesta y confirmamos el pago.",
  "Asignamos un editor o equipo de producción.",
  "Investigación y documentación del tema.",
  "Índice y arquitectura de capítulos.",
  "Redacción del manuscrito.",
  "Revisión editorial, corrección y verificación de referencias.",
  "Te presentamos una versión preliminar.",
  "Gestionamos las revisiones acordadas con tus observaciones.",
  "Aprobamos el manuscrito definitivo.",
  "Diagramación y diseño de portada.",
  "Te entregamos los archivos finales.",
];

const ModalityPage: React.FC<{
  title: string;
  intro: string;
  features: string[];
  onBack: () => void;
  children?: React.ReactNode;
  overview?: React.ReactNode;
}> = ({ title, intro, features, onBack, children, overview }) => (
  <div className="mx-auto max-w-5xl">
    <button type="button" onClick={onBack} className="mb-6 text-xs font-black uppercase tracking-widest text-slate-400 hover:text-white">
      ← Volver a servicios
    </button>
    <h2 className="text-4xl font-black text-white">{title}</h2>
    <p className="mt-3 max-w-3xl text-slate-300">{intro}</p>
    <ul className="mt-5 grid max-w-3xl gap-1.5 text-sm text-slate-300 sm:grid-cols-2">
      {features.map((f) => (
        <li key={f}>• {f}</li>
      ))}
    </ul>
    {children}
    {overview}
    <PaymentsNote />
  </div>
);

const ServicesHub: React.FC<{ onBack?: () => void; onOpenAdmin?: () => void }> = ({ onBack, onOpenAdmin }) => {
  const [page, setPage] = useState<Page>("hub");
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  useEffect(() => {
    listCatalog()
      .then((items) => {
        setCatalog(items);
        if (!items.length) setCatalogError("El catálogo de precios está vacío.");
      })
      .catch((e) => setCatalogError(e instanceof Error ? e.message : String(e)));
  }, []);
  const back = () => setPage("hub");
  const freePlan = catalog.find((i) => i.kind === "FREE" && i.active);
  const [checkout, setCheckout] = useState<CheckoutTarget | null>(null);
  const buy = (item: CatalogItem) =>
    item.price_usd != null && setCheckout({ type: "catalog", code: item.code, name: item.name, amountUsd: item.price_usd, credits: item.credits, interval: item.billing_interval });
  const KIND_BY_MODALITY = { A: "BOOK", B: "SUBSCRIPTION", C: "CREDIT_PACK", D: "EDITORIAL_TIER" } as const;

  return (
    <BuyContext.Provider value={buy}>
    <div className="min-h-full bg-slate-950 px-5 py-8 text-slate-100 md:px-10">
      <div className="mx-auto mb-8 flex max-w-5xl flex-wrap items-center gap-3">
        {onBack && (
          <button type="button" onClick={onBack} className={`${btn} bg-slate-800 text-slate-200 hover:bg-slate-700`}>
            ← Volver
          </button>
        )}
        <button type="button" onClick={() => setPage("MY_ORDERS")} className={`${btn} bg-slate-800 text-slate-200 hover:bg-slate-700`}>
          Mis encargos editoriales
        </button>
        <button type="button" onClick={() => setPage("MY_PAYMENTS")} className={`${btn} bg-slate-800 text-slate-200 hover:bg-slate-700`}>
          Mis pagos y créditos
        </button>
        {onOpenAdmin && (
          <button type="button" onClick={onOpenAdmin} className={`${btn} ml-auto bg-emerald-700 text-white hover:bg-emerald-600`}>
            Panel del equipo
          </button>
        )}
      </div>

      {catalogError && (
        <div className="mx-auto mb-6 max-w-5xl rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          Los precios no están disponibles todavía. {onOpenAdmin ? `(${catalogError} — ejecuta en Supabase las migraciones 20261118 y 20261119.)` : ""}
        </div>
      )}
      {page === "hub" && (
        <div className="mx-auto max-w-5xl">
          <h1 className="text-4xl font-black text-white">¿Cómo quieres hacer tu libro?</h1>
          <p className="mt-2 text-sm text-slate-400">Elige la modalidad que mejor encaje contigo.</p>
          {freePlan && (
            <button
              type="button"
              onClick={onBack}
              disabled={!onBack}
              className={`${card} mt-8 block w-full border-emerald-400/50 bg-gradient-to-br from-emerald-500/20 to-teal-500/10`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-[0.25em] text-emerald-200">Empieza aquí · sin tarjeta</div>
                  <div className="mt-2 text-2xl font-black text-white">{freePlan.name}</div>
                  <p className="mt-2 text-sm text-slate-300">{freePlan.description}</p>
                  <ul className="mt-3 grid gap-x-6 gap-y-1 text-sm text-slate-200 sm:grid-cols-2">
                    {freePlan.features.map((f) => (
                      <li key={f}><span className="text-emerald-300">✓</span> {f}</li>
                    ))}
                  </ul>
                </div>
                <div className="text-right">
                  <div className="text-4xl font-black text-white">Gratis</div>
                  <span className="mt-3 inline-block rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-slate-950">
                    Empezar gratis
                  </span>
                </div>
              </div>
            </button>
          )}
          <div className={`${freePlan ? "mt-4" : "mt-8"} grid gap-4 md:grid-cols-2`}>
            {MODALITIES.map((m) => (
              <button key={m.key} type="button" onClick={() => setPage(m.key)} className={`${card} ${m.accent} ${m.key === "D" ? "md:col-span-2" : ""}`}>
                <div className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-200/90">{m.tag}</div>
                <div className={`mt-2 font-black text-white ${m.key === "D" ? "text-2xl" : "text-lg"}`}>{m.title}</div>
                <p className="mt-2 text-sm text-slate-300">{m.text}</p>
                {fromPrice(catalog, KIND_BY_MODALITY[m.key]) && (
                  <div className="mt-3 text-sm font-black text-amber-200">
                    {fromPrice(catalog, KIND_BY_MODALITY[m.key])}
                    {m.key === "B" ? " /mes" : m.key === "A" ? " por libro" : ""}
                  </div>
                )}
              </button>
            ))}
          </div>
          <PricingCards items={catalog} onRequestEditorial={() => setPage("D_FORM")} onStartFree={onBack} />
        </div>
      )}

      {page === "D" && (
        <div className="mx-auto max-w-3xl">
          <button type="button" onClick={back} className="mb-6 text-xs font-black uppercase tracking-widest text-slate-400 hover:text-white">
            ← Volver a servicios
          </button>
          <div className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-200">Servicio editorial premium</div>
          <h2 className="mt-2 text-4xl font-black text-white">Tu libro, escrito por nuestro equipo editorial</h2>
          <p className="mt-4 text-slate-300">
            Tú no tienes que escribir, investigar ni estructurar nada. Nuestro equipo de editores, investigadores y
            correctores —personas reales, apoyadas por herramientas tecnológicas cuando corresponde— se responsabiliza
            de convertir tu idea en un libro profesional. Sigues el avance de tu encargo desde tu panel y apruebas cada
            paso importante.
          </p>
          <ol className="mt-8 space-y-2 text-sm text-slate-300">
            {EDITORIAL_FLOW.map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="w-6 shrink-0 text-right font-black text-amber-300">{i + 1}.</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <EditorialTiers items={catalog} onRequest={() => setPage("D_FORM")} />
          <button type="button" onClick={() => setPage("D_FORM")} className={`${btn} mt-8 bg-amber-500 text-slate-950 hover:bg-amber-400`}>
            Solicitar mi libro
          </button>
        </div>
      )}

      {page === "D_FORM" && <EditorialRequestForm onCancel={() => setPage("D")} onCreated={() => setPage("MY_ORDERS")} />}
      {page === "MY_ORDERS" && <MyEditorialOrders onNewRequest={() => setPage("D")} />}
      {page === "MY_PAYMENTS" && <MyPayments />}
      {checkout && (
        <CheckoutDialog
          target={checkout}
          onClose={() => setCheckout(null)}
          onViewPayments={() => {
            setCheckout(null);
            setPage("MY_PAYMENTS");
          }}
        />
      )}

      {page === "A" && (
        <ModalityPage
          title="Crea tu propio libro"
          intro="Compra la generación de un libro y desarróllalo tú mismo, sin suscripción."
          onBack={back}
          features={[
            "Compra individual, sin suscripción.",
            "Configuras las características de tu libro.",
            "Generación con GeneSeller.",
            "Edición y corrección con EditorSeller.",
            "Exportación en los formatos disponibles.",
            "Historial y almacenamiento del proyecto.",
          ]}
        >
          <PricingCards items={catalog} only="BOOK" />
        </ModalityPage>
      )}
      {page === "B" && (
        <ModalityPage
          title="Suscripción de autor"
          intro="Un plan mensual con créditos incluidos para producir libros de forma continua. Si se te acaban, compras créditos adicionales."
          onBack={back}
          features={[
            "Planes periódicos configurables.",
            "Créditos mensuales y límites de producción.",
            "Créditos adicionales cuando los necesites.",
            "Sin cobros automáticos: pagas mes a mes y renuevas cuando quieras.",
            "Cambia de plan en cualquier renovación.",
            "Historial de consumo.",
          ]}
        >
          <PricingCards items={catalog} only="SUBSCRIPTION" />
        </ModalityPage>
      )}
      {page === "C" && (
        <ModalityPage
          title="Créditos de producción"
          intro="Compra créditos sin suscripción y úsalos cuando quieras. Cada operación consume según su complejidad."
          onBack={back}
          features={[
            "Paquetes de créditos sin suscripción.",
            "Cada operación consume créditos según su tipo.",
            "Saldo e historial de movimientos.",
            "Validación de saldo antes de empezar.",
            "Protección contra cobros duplicados.",
            "Reintegro de créditos si un fallo del sistema interrumpe el proceso.",
          ]}
        >
          <CreditPacks items={catalog} />
        </ModalityPage>
      )}
    </div>
    </BuyContext.Provider>
  );
};

export default ServicesHub;
