// Pantalla completa: solo el contenido. Si el navegador lo permite, también
// ocupa toda la pantalla del equipo (en iPhone solo se ocultan los paneles).

import { useCallback, useEffect, useState } from "react";

export function useFocusMode() {
  const [focus, setFocus] = useState(false);
  const toggle = useCallback(() => {
    if (focus) {
      setFocus(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    } else {
      setFocus(true);
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  }, [focus]);

  useEffect(() => {
    if (!focus) return;
    const onChange = () => {
      if (!document.fullscreenElement) setFocus(false);
    };
    const onKey = (e: KeyboardEvent) => {
      // Con una ventana abierta, Escape cierra la ventana.
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) toggle();
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("keydown", onKey);
    };
  }, [focus, toggle]);
  return { focus, toggle };
}
