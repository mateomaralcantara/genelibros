// Estado que se recuerda en este navegador.

import { useEffect, useState } from "react";

const KEY = "genelibros:view:";

export function useStored<T>(name: string, initial: T, valid: (value: unknown) => value is T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(KEY + name) ?? "null");
      return valid(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY + name, JSON.stringify(value));
    } catch {
      // Sin almacenamiento, simplemente no se recuerda.
    }
  }, [name, value]);
  return [value, setValue] as const;
}

export const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
export const isBetween = (min: number, max: number) => (v: unknown): v is number => typeof v === "number" && v >= min && v <= max;
