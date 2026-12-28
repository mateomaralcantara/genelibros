// Portadas dibujadas en el navegador: sin servidor ni créditos.

export const COVER_W = 1600;
export const COVER_H = 2400;

export const TEMPLATES = { classic: "Clásica", modern: "Moderna", minimal: "Minimalista", bands: "Franjas" } as const;
export const PALETTES = {
  night: { label: "Azul noche", bg: "#14213d", accent: "#fca311", ink: "#ffffff" },
  wine: { label: "Vino", bg: "#4a0e1e", accent: "#e8c07d", ink: "#fff8ec" },
  forest: { label: "Bosque", bg: "#12372a", accent: "#adbc9f", ink: "#fbfada" },
  sand: { label: "Arena", bg: "#f3e9d8", accent: "#a4452c", ink: "#2b2118" },
  graphite: { label: "Grafito", bg: "#1f1f23", accent: "#ff5a5f", ink: "#ffffff" },
  sky: { label: "Cielo", bg: "#dcecf7", accent: "#125b8c", ink: "#0d2b3e" },
} as const;

export type CoverOptions = { title: string; subtitle: string; author: string; template: keyof typeof TEMPLATES; palette: keyof typeof PALETTES };

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

/** Parte el texto en líneas y reduce la letra hasta que cabe en la caja. */
export function fitText(measure: (text: string, size: number) => number, text: string, maxWidth: number, maxHeight: number, size: number, min = 36) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (; ; size -= 4) {
    const lines: string[] = [];
    let wide = false;
    for (const word of words) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && measure(joined, size) <= maxWidth) lines[lines.length - 1] = joined;
      else lines.push(word);
      if (measure(word, size) > maxWidth) wide = true;
    }
    if (size <= min || (!wide && lines.length * size * 1.15 <= maxHeight)) return { size, lines };
  }
}

export function drawCover(canvas: HTMLCanvasElement, o: CoverOptions) {
  canvas.width = COVER_W;
  canvas.height = COVER_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Tu navegador no permite dibujar la portada.");
  const c = PALETTES[o.palette];
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  /** Escribe en la caja y devuelve dónde termina. */
  const text = (value: string, box: { x: number; y: number; w: number; h: number }, size: number, color: string, font: string, weight = "", align: "left" | "center" = "center") => {
    if (!value.trim()) return box.y;
    const set = (s: number) => (ctx.font = `${weight} ${s}px ${font}`);
    const fit = fitText((t, s) => (set(s), ctx.measureText(t).width), value, box.w, box.h, size);
    set(fit.size);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    fit.lines.forEach((line, i) => ctx.fillText(line, align === "center" ? box.x + box.w / 2 : box.x, box.y + i * fit.size * 1.15, box.w));
    return box.y + fit.lines.length * fit.size * 1.15;
  };

  rect(c.bg, 0, 0, COVER_W, COVER_H);
  if (o.template === "classic") {
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 10;
    ctx.strokeRect(90, 90, COVER_W - 180, COVER_H - 180);
    ctx.lineWidth = 3;
    ctx.strokeRect(120, 120, COVER_W - 240, COVER_H - 240);
    const end = text(o.title, { x: 220, y: 560, w: 1160, h: 800 }, 190, c.ink, SERIF, "bold");
    rect(c.accent, COVER_W / 2 - 130, end + 50, 260, 8);
    text(o.subtitle, { x: 260, y: end + 120, w: 1080, h: 300 }, 72, c.accent, SERIF, "italic");
    text(o.author, { x: 220, y: 2020, w: 1160, h: 160 }, 84, c.ink, SERIF);
  } else if (o.template === "modern") {
    rect(c.accent, 0, 0, COVER_W, 820);
    ctx.fillStyle = c.bg;
    ctx.beginPath();
    ctx.arc(COVER_W - 330, 820, 420, Math.PI, 2 * Math.PI);
    ctx.fill();
    const end = text(o.title, { x: 130, y: 980, w: 1340, h: 760 }, 200, c.ink, SANS, "900", "left");
    text(o.subtitle, { x: 130, y: end + 50, w: 1340, h: 260 }, 68, c.ink, SANS, "", "left");
    rect(c.accent, 130, 2130, 160, 12);
    text(o.author, { x: 130, y: 2175, w: 1340, h: 120 }, 76, c.ink, SANS, "bold", "left");
  } else if (o.template === "minimal") {
    text(o.author, { x: 160, y: 200, w: 1280, h: 120 }, 66, c.ink, SANS, "", "left");
    rect(c.accent, 160, 1010, 200, 20);
    const end = text(o.title, { x: 160, y: 1090, w: 1280, h: 780 }, 170, c.ink, SERIF, "", "left");
    text(o.subtitle, { x: 160, y: end + 50, w: 1280, h: 260 }, 62, c.ink, SERIF, "italic", "left");
  } else {
    for (let i = 0; i < 7; i += 1) {
      ctx.globalAlpha = 1 - i * 0.13;
      rect(c.accent, 0, i * 85, COVER_W, 46);
      rect(c.accent, 0, COVER_H - 46 - i * 60, COVER_W, 30);
    }
    ctx.globalAlpha = 1;
    const end = text(o.title, { x: 150, y: 760, w: 1300, h: 720 }, 190, c.ink, SANS, "900");
    text(o.subtitle, { x: 200, y: end + 50, w: 1200, h: 240 }, 68, c.ink, SANS);
    text(o.author, { x: 150, y: 1790, w: 1300, h: 130 }, 80, c.ink, SANS, "bold");
  }
}

const MAX_CHARS = 3_900_000;

/** JPEG por debajo del límite de la base de datos, bajando la calidad si hace falta. */
export function canvasToCover(canvas: HTMLCanvasElement, maxChars = MAX_CHARS): string {
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (!url.startsWith("data:image/jpeg")) break;
    if (url.length <= maxChars) return url;
  }
  throw new Error("No se pudo preparar la imagen.");
}

/** Portada: hasta 1600 × 2560 px. */
export const COVER_LIMITS = { width: 1600, height: 2560, chars: MAX_CHARS };
/** Imágenes interiores: más ligeras, puede haber muchas. */
export const IMAGE_LIMITS = { width: 1400, height: 1800, chars: 1_900_000 };

/** Imagen del usuario → JPEG dentro de los límites, sin recortar. */
export async function imageFileToJpeg(file: File, max: typeof COVER_LIMITS): Promise<{ image: string; width: number; height: number }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Elige una imagen JPG, PNG o WebP.");
  if (file.size > 30 * 1024 * 1024) throw new Error("La imagen pesa más de 30 MB. Elige una más ligera.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("No se pudo leer la imagen. Puede estar dañada.");
  });
  const { width, height } = bitmap;
  const scale = Math.min(1, max.width / width, max.height / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; // lo transparente queda blanco, no negro
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { image: canvasToCover(canvas, max.chars), width, height };
}

/** Bytes y tamaño en píxeles de una imagen JPEG guardada (cabecera SOF). */
export function readJpeg(cover: string): { bytes: Uint8Array; width: number; height: number } {
  const bytes = Uint8Array.from(atob(cover.slice(cover.indexOf(",") + 1)), (ch) => ch.charCodeAt(0));
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff; i += 2 + bytes[i + 2] * 256 + bytes[i + 3]) {
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { bytes, height: bytes[i + 5] * 256 + bytes[i + 6], width: bytes[i + 7] * 256 + bytes[i + 8] };
    }
  }
  throw new Error("Una imagen guardada no se puede leer. Vuelve a subirla.");
}
