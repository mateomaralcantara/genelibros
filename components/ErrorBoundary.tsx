// Evita la pantalla en blanco si algo falla al dibujar o si, tras un
// despliegue, el navegador pide un archivo de la versión anterior.

import React from "react";

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  declare props: { children: React.ReactNode };
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 p-6 text-center text-slate-100">
        <h1 className="text-2xl font-black">Algo no se cargó bien</h1>
        <p className="max-w-md text-sm text-slate-300">Tus libros están guardados. Recarga la página para continuar; si vuelve a pasar, escríbenos.</p>
        <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-black text-white hover:bg-indigo-500">
          Recargar
        </button>
      </main>
    );
  }
}
