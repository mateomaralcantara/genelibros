// Ventana de pago de Paddle (Paddle.js v2, siempre desde su CDN: es requisito suyo).

type PaddleEvent = { name?: string; data?: { transaction_id?: string }; detail?: string };
type PaddleJs = {
  Environment: { set(env: "sandbox"): void };
  Initialize(options: { token: string; eventCallback: (e: PaddleEvent) => void }): void;
  Checkout: { open(options: { transactionId: string; settings: Record<string, unknown> }): void };
};

declare global {
  interface Window {
    Paddle?: PaddleJs;
  }
}

let loading: Promise<PaddleJs> | null = null;
let onEvent: ((e: PaddleEvent) => void) | null = null;

export function loadPaddle(clientToken: string): Promise<PaddleJs> {
  loading ??= new Promise<PaddleJs>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.async = true;
    script.onload = () => {
      const paddle = window.Paddle;
      if (!paddle) return reject(new Error("No se pudo cargar la ventana de pago."));
      if (!clientToken.startsWith("live_")) paddle.Environment.set("sandbox");
      paddle.Initialize({ token: clientToken, eventCallback: (e) => onEvent?.(e) });
      resolve(paddle);
    };
    script.onerror = () => {
      script.remove();
      reject(new Error("No se pudo cargar la ventana de pago. Revisa tu conexión o el bloqueador de anuncios."));
    };
    document.head.appendChild(script);
  }).catch((e) => {
    loading = null; // permite reintentar
    throw e;
  });
  return loading;
}

/** true si el comprador completó el pago; false si cerró la ventana. */
export async function openPaddleCheckout(clientToken: string, transactionId: string): Promise<boolean> {
  const paddle = await loadPaddle(clientToken);
  return new Promise((resolve, reject) => {
    let paid = false;
    onEvent = (e) => {
      if (e.name === "checkout.completed") paid = true;
      if (e.name === "checkout.error") {
        onEvent = null;
        reject(new Error(e.detail || "Paddle no pudo abrir el pago."));
      }
      if (e.name === "checkout.closed") {
        onEvent = null;
        resolve(paid);
      }
    };
    paddle.Checkout.open({ transactionId, settings: { displayMode: "overlay", locale: "es", showAddDiscounts: false, allowLogout: false } });
  });
}
