// Borde que se arrastra para ensanchar o estrechar el panel de su izquierda.
// Con el teclado: flechas, Inicio y Fin. Doble clic: ancho normal.

import React, { useRef } from "react";

type Props = { label: string; controls: string; value: number; min: number; max: number; initial: number; onChange: (width: number) => void };

const ResizeHandle: React.FC<Props> = ({ label, controls, value, min, max, initial, onChange }) => {
  const drag = useRef<{ x: number; width: number; scale: number } | null>(null);
  const set = (width: number) => onChange(Math.round(Math.min(max, Math.max(min, width))));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title="Arrastra para cambiar el ancho; doble clic para el ancho normal"
      className="relative z-10 hidden w-1.5 shrink-0 cursor-col-resize touch-none bg-slate-800 hover:bg-indigo-500 focus-visible:bg-indigo-500 focus-visible:outline-none md:block"
      onDoubleClick={() => set(initial)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const panel = document.getElementById(controls);
        if (!panel) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        const shown = panel.getBoundingClientRect().width;
        // Con zoom, un píxel del ratón no es un píxel del panel.
        drag.current = { x: e.clientX, width: panel.offsetWidth, scale: panel.offsetWidth ? shown / panel.offsetWidth : 1 };
      }}
      onPointerMove={(e) => drag.current && set(drag.current.width + (e.clientX - drag.current.x) / drag.current.scale)}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(e) => {
        const next = { ArrowLeft: value - 20, ArrowRight: value + 20, Home: min, End: max }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        set(next);
      }}
    />
  );
};

export default ResizeHandle;
