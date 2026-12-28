// Portada y maquetación guardadas por libro (tabla project_design, solo el dueño).

import { supabase } from "../lib/supabase";
import { DEFAULT_LAYOUT, normalizeLayout, type BookDesign, type BookLayout } from "../lib/bookDesign";

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

export async function getDesign(projectId: string): Promise<BookDesign> {
  const { data, error } = await supabase.from("project_design").select("cover, layout").eq("project_id", projectId).maybeSingle();
  // Sin la migración, el libro se sigue pudiendo descargar como antes.
  if (error && MISSING_TABLE.has(error.code)) return { cover: null, layout: DEFAULT_LAYOUT };
  if (error) throw new Error("No se pudo cargar la portada y la maquetación. Inténtalo otra vez.");
  return { cover: (data?.cover as string | null) ?? null, layout: normalizeLayout(data?.layout) };
}

export async function saveDesign(projectId: string, patch: { cover?: string | null; layout?: BookLayout }): Promise<void> {
  const { error } = await supabase.from("project_design").upsert({ project_id: projectId, ...patch, updated_at: new Date().toISOString() }, { onConflict: "project_id" });
  if (!error) return;
  if (MISSING_TABLE.has(error.code)) throw new Error("La portada y la maquetación aún no están activadas en el servidor (falta la migración 20261228_book_design.sql).");
  throw new Error("No se pudo guardar. Revisa tu conexión e inténtalo otra vez.");
}
