// Barra para agrandar y reducir: menú lateral, zoom del contenido y pantalla completa.

import React from "react";

export const ZOOMS = [70, 80, 90, 100, 110, 125, 150, 175, 200] as const;
export const isZoom = (v: unknown): v is number => (ZOOMS as readonly unknown[]).includes(v);

const button = "rounded-lg bg-slate-800 px-3 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40";

type Props = {
  title: string;
  menuOpen: boolean;
  onOpenMenu: () => void;
  menuHidden: boolean;
  onToggleMenu: () => void;
  zoom: number;
  onZoom: (zoom: number) => void;
  focus: boolean;
  onFocus: () => void;
};

const ViewBar: React.FC<Props> = ({ title, menuOpen, onOpenMenu, menuHidden, onToggleMenu, zoom, onZoom, focus, onFocus }) => {
  const at = ZOOMS.indexOf(zoom as (typeof ZOOMS)[number]);
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 md:py-1.5">
      <button type="button" onClick={onOpenMenu} aria-expanded={menuOpen} aria-controls="menu-lateral" className="shrink-0 rounded-lg bg-slate-800 px-3 py-2 text-sm font-black text-white md:hidden">
        ☰ Menú
      </button>
      {!focus && (
        <button type="button" onClick={onToggleMenu} aria-expanded={!menuHidden} aria-controls="menu-lateral" className={`${button} hidden shrink-0 md:block`}>
          {menuHidden ? "Mostrar menú" : "Ocultar menú"}
        </button>
      )}
      <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-200">{title}</span>
      <div role="group" aria-label="Tamaño del contenido" className="flex shrink-0 items-center gap-1">
        <button type="button" aria-label="Reducir" title="Reducir" disabled={at <= 0} onClick={() => onZoom(ZOOMS[at - 1])} className={button}>−</button>
        <button type="button" aria-label={`Tamaño ${zoom} %. Volver a 100 %`} title="Volver a 100 %" onClick={() => onZoom(100)} className={`${button} hidden w-16 px-1 sm:block`}>{zoom} %</button>
        <button type="button" aria-label="Agrandar" title="Agrandar" disabled={at >= ZOOMS.length - 1} onClick={() => onZoom(ZOOMS[at + 1])} className={button}>+</button>
      </div>
      <button type="button" aria-label={focus ? "Salir de pantalla completa" : "Pantalla completa"} title={focus ? "Salir de pantalla completa (Esc)" : "Pantalla completa"} onClick={onFocus} className={`${button} shrink-0 ${focus ? "!bg-indigo-600" : ""}`}>
        <span aria-hidden="true">⛶</span>
        <span className="ml-2 hidden sm:inline">{focus ? "Salir" : "Pantalla completa"}</span>
      </button>
    </div>
  );
};

export default ViewBar;
