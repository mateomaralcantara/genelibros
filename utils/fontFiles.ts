// Letras libres (SIL Open Font License) para PDF, Word y vista previa.
// Son archivos aparte: solo se descargan las que usa el libro.

import { fontInfo, type FontKey } from '../src/lib/bookDesign';

const FACES = { normal: '400Regular', bold: '700Bold', italic: '400Regular_Italic', bolditalic: '700Bold_Italic' } as const;
export type Face = keyof typeof FACES;
export type FontFiles = Partial<Record<Face, Uint8Array>>;
export type LoadedFonts = Partial<Record<FontKey, FontFiles>>;

const urls = import.meta.glob<string>('/node_modules/@expo-google-fonts/*/{400Regular,700Bold,400Regular_Italic,700Bold_Italic}/*.ttf', { query: '?url', import: 'default', eager: true });

export function fontUrl(key: FontKey, face: Face): string | undefined {
  const folder = fontInfo(key).folder;
  const start = `/node_modules/@expo-google-fonts/${folder}/${FACES[face]}/`;
  const path = folder && Object.keys(urls).find((p) => p.startsWith(start));
  return path ? urls[path] : undefined;
}

const cache = new Map<string, Promise<Uint8Array>>();
function download(url: string): Promise<Uint8Array> {
  let file = cache.get(url);
  if (!file) {
    file = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    });
    file.catch(() => cache.delete(url));
    cache.set(url, file);
  }
  return file;
}

export async function loadFonts(keys: FontKey[]): Promise<LoadedFonts> {
  const out: LoadedFonts = {};
  await Promise.all(
    [...new Set(keys)].flatMap((key) =>
      (Object.keys(FACES) as Face[]).map(async (face) => {
        const url = fontUrl(key, face);
        if (!url) return;
        const data = await download(url).catch(() => {
          throw new Error(`No se pudo descargar la letra ${fontInfo(key).label}. Revisa tu conexión e inténtalo otra vez.`);
        });
        (out[key] ??= {})[face] = data;
      })
    )
  );
  return out;
}

const shown = new Set<string>();
/** Registra una letra en la página, para la vista previa. */
export function showFont(key: FontKey): void {
  const info = fontInfo(key);
  if (!info.folder || shown.has(key)) return;
  shown.add(key);
  for (const [face, weight, style] of [['normal', '400', 'normal'], ['bold', '700', 'normal'], ['italic', '400', 'italic']] as const) {
    const url = fontUrl(key, face);
    if (url) document.fonts.add(new FontFace(`Libro ${info.label}`, `url(${url})`, { weight, style, display: 'swap' }));
  }
}
