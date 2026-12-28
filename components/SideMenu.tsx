// Menú desplegable. Con `id` recuerda en este navegador si estaba abierto.

import React, { useId, useState } from "react";

const KEY = "genelibros:menu:";
const stored = (id?: string): boolean | null => {
  try {
    const v = id ? localStorage.getItem(KEY + id) : null;
    return v === null ? null : v === "1";
  } catch {
    return null;
  }
};

const SideMenu: React.FC<{ id?: string; title: string; note?: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ id, title, note, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(() => stored(id) ?? defaultOpen);
  const body = useId();
  const toggle = () => {
    setOpen(!open);
    try {
      if (id) localStorage.setItem(KEY + id, open ? "0" : "1");
    } catch {
      // Sin almacenamiento, simplemente no se recuerda.
    }
  };
  return (
    <section className="rounded-xl border border-slate-700 bg-slate-900">
      <h3>
        <button type="button" aria-expanded={open} aria-controls={body} onClick={toggle} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-black text-slate-100 hover:bg-slate-800">
          <span className="flex-1">{title}</span>
          {note && <span className="truncate font-normal text-slate-400">{note}</span>}
          <span aria-hidden="true" className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
        </button>
      </h3>
      <div id={body} hidden={!open} className="space-y-2 px-3 pb-3 pt-1">{children}</div>
    </section>
  );
};

export default SideMenu;
