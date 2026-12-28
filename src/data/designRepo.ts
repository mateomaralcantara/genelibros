// Portada y maquetación guardadas por libro (tabla project_design, solo el dueño).

import { supabase } from "../lib/supabase";
import { DEFAULT_LAYOUT, normalizeLayout, fitImagesToChapters, type BookDesign, type BookImage, type BookLayout, type DraftDesign } from "../lib/bookDesign";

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

export async function getImages(projectId: string): Promise<BookImage[]> {
  const { data, error } = await supabase.from("project_images").select("id, section, caption, image").eq("project_id", projectId).order("position");
  if (error && MISSING_TABLE.has(error.code)) return [];
  if (error) throw new Error("No se pudieron cargar las imágenes del libro. Inténtalo otra vez.");
  return (data ?? []) as BookImage[];
}

/** Guarda solo lo que cambió: las imágenes pesan. */
export async function saveImages(projectId: string, before: BookImage[], after: BookImage[]): Promise<void> {
  const check = (error: { code: string } | null) => {
    if (!error) return;
    if (MISSING_TABLE.has(error.code)) throw new Error("Las imágenes aún no están activadas en el servidor (falta la migración 20261229_book_images.sql).");
    throw new Error("No se pudieron guardar todas las imágenes. Revisa tu conexión e inténtalo otra vez.");
  };
  for (const [position, image] of after.entries()) {
    const at = before.findIndex((b) => b.id === image.id);
    const old = before[at];
    if (old && at === position && old.section === image.section && old.caption === image.caption) continue;
    const { error } = await supabase.from("project_images").upsert({ ...image, project_id: projectId, position }, { onConflict: "id" });
    check(error);
  }
  const removed = before.filter((b) => !after.some((a) => a.id === b.id)).map((b) => b.id);
  if (!removed.length) return;
  const { error } = await supabase.from("project_images").delete().in("id", removed);
  check(error);
}

/** Aplica a un libro recién creado lo elegido antes de crearlo. */
export async function applyDraft(projectId: string, draft: DraftDesign, chapters: number): Promise<void> {
  if (draft.cover || draft.layout !== DEFAULT_LAYOUT) await saveDesign(projectId, { cover: draft.cover, layout: draft.layout });
  if (draft.images.length) await saveImages(projectId, [], fitImagesToChapters(draft.images, chapters));
}
