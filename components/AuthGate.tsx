// components/AuthGate.tsx
import React from "react";
import { PenSquareIcon } from "./Icons";
import { useDialog } from "../src/hooks/useDialog";

export type AuthMode = "signin" | "signup" | "forgot";

const fieldLabel = "block text-xs font-bold text-slate-300";
const field =
  "mt-1 w-full bg-slate-950/60 border border-slate-700 rounded-xl px-3 py-2 text-sm font-normal text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500";

export const AuthScreen: React.FC<{
  buildTag: string;
  mode: AuthMode;
  onMode: (m: AuthMode) => void;

  email: string;
  setEmail: (s: string) => void;
  password: string;
  setPassword: (s: string) => void;

  fullName: string;
  setFullName: (s: string) => void;
  phone: string;
  setPhone: (s: string) => void;

  busy: boolean;
  onSubmit: () => void;

  error: string | null;
  notice: string | null;

  /** "modal": ventana sobre la app (visitantes); "page": pantalla completa. */
  variant?: "page" | "modal";
  heading?: string;
  subheading?: string;
  onClose?: () => void;
}> = ({
  buildTag,
  mode,
  onMode,
  email,
  setEmail,
  password,
  setPassword,
  fullName,
  setFullName,
  phone,
  setPhone,
  busy,
  onSubmit,
  error,
  notice,
  variant = "page",
  heading,
  subheading,
  onClose,
}) => {
  const modal = variant === "modal";
  const dialogRef = useDialog<HTMLDivElement>(onClose, modal);
  const submitLabel = mode === "signin" ? "Entrar" : mode === "signup" ? "Crear cuenta" : "Enviarme el enlace";
  return (
    <div
      ref={dialogRef}
      aria-labelledby="auth-title"
      className={
        modal
          ? "fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 text-slate-100"
          : "min-h-screen w-full bg-slate-950 text-slate-100 flex items-center justify-center p-6"
      }
      role={modal ? "dialog" : undefined}
      aria-modal={modal ? true : undefined}
    >
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <div className="flex items-center gap-3">
          <PenSquareIcon className="w-8 h-8 text-indigo-400" />
          <div className="min-w-0 flex-1">
            <h1 id="auth-title" className="text-2xl font-black tracking-tight text-white truncate">{heading ?? "BestSeller"}</h1>
            {subheading ? (
              <div className="text-xs text-slate-400">{subheading}</div>
            ) : (
              <div className="text-[10px] text-slate-400 font-mono truncate">{buildTag}</div>
            )}
          </div>
          {onClose && (
            <button type="button" onClick={onClose} className="self-start text-2xl leading-none text-slate-400 hover:text-white" aria-label="Cerrar">
              ×
            </button>
          )}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onMode("signin")}
            aria-pressed={mode === "signin"}
            className={`py-2 rounded-xl text-xs font-black uppercase tracking-widest transition ${
              mode === "signin" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            onClick={() => onMode("signup")}
            aria-pressed={mode === "signup"}
            className={`py-2 rounded-xl text-xs font-black uppercase tracking-widest transition ${
              mode === "signup" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
            }`}
          >
            Crear cuenta
          </button>
        </div>

        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) onSubmit();
          }}
        >
          {mode === "forgot" && <p className="text-sm text-slate-300">Escribe tu correo y te enviamos un enlace para crear una contraseña nueva.</p>}
          <label className={fieldLabel}>
            Correo
            <input data-autofocus type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={field} autoComplete="email" />
          </label>

          {mode !== "forgot" && (
            <label className={fieldLabel}>
              Contraseña
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                type="password"
                required
                minLength={mode === "signup" ? 6 : undefined}
                className={field}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
              />
            </label>
          )}

          {mode === "signup" && (
            <>
              <label className={fieldLabel}>
                Nombre completo
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} required className={field} autoComplete="name" />
              </label>
              <label className={fieldLabel}>
                WhatsApp o teléfono
                <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required className={field} autoComplete="tel" />
              </label>
            </>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl font-black text-xs uppercase tracking-widest transition-colors disabled:opacity-60"
          >
            {busy ? "Procesando…" : submitLabel}
          </button>

          {mode === "signin" && (
            <button type="button" onClick={() => onMode("forgot")} className="w-full text-center text-sm text-indigo-300 underline hover:text-indigo-200">
              ¿Olvidaste tu contraseña?
            </button>
          )}

          {notice && (
            <div role="status" className="text-sm text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded p-3">
              {notice}
            </div>
          )}

          {error && (
            <div role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded p-3">{error}</div>
          )}
        </form>
      </div>
    </div>
  );
};

/** Tras abrir el enlace del correo de recuperación: elegir la contraseña nueva. */
export const NewPasswordScreen: React.FC<{ busy: boolean; error: string | null; onSave: (password: string) => void }> = ({ busy, error, onSave }) => {
  const [value, setValue] = React.useState("");
  return (
    <main className="min-h-screen w-full bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <form
        className="w-full max-w-md space-y-4 bg-slate-900 border border-slate-800 rounded-2xl p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onSave(value);
        }}
      >
        <h1 className="text-2xl font-black text-white">Crea tu contraseña nueva</h1>
        <label className={fieldLabel}>
          Contraseña nueva (mínimo 6 caracteres)
          <input type="password" required minLength={6} autoFocus autoComplete="new-password" value={value} onChange={(e) => setValue(e.target.value)} className={field} />
        </label>
        <button type="submit" disabled={busy} className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl font-black text-xs uppercase tracking-widest disabled:opacity-60">
          {busy ? "Guardando…" : "Guardar y entrar"}
        </button>
        {error && <div role="alert" className="text-sm text-red-300">{error}</div>}
      </form>
    </main>
  );
};

export const ProcessingScreen: React.FC<{
  email: string;
  busy: boolean;
  requestStatus?: string;
  onRefresh: () => void;
  onSignOut: () => void;
}> = ({ email, busy, requestStatus, onRefresh, onSignOut }) => (
  <div className="min-h-screen w-full bg-slate-950 text-slate-100 flex items-center justify-center p-6">
    <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-6">
      <h1 className="text-4xl md:text-5xl font-black tracking-tight text-center">BestSeller</h1>

      <p className="text-sm text-slate-300 mt-4 text-center">
        Cuenta en revisión: <span className="font-mono">{email}</span>
      </p>

      <div className="mt-5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-sm text-center">
        ⏳ Procesando. Nos comunicaremos con usted lo antes posible.
      </div>

      {requestStatus && (
        <div className="mt-3 text-[11px] text-slate-400 text-center">
          Estado: <span className="font-mono">{requestStatus}</span>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onRefresh}
          className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl font-black text-xs uppercase tracking-widest transition-colors disabled:opacity-60"
        >
          {busy ? "Actualizando…" : "Actualizar estado"}
        </button>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl font-black text-xs uppercase tracking-widest transition-colors"
        >
          Cerrar sesión
        </button>
      </div>
    </div>
  </div>
);
