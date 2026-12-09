const STOP = new Set(
  ("de la que el en y a los del se las por un para con no una su al lo como más pero sus le ya o este sí porque esta entre cuando muy sin sobre también me hasta hay donde quien desde todo nos durante todos uno les ni contra otros ese eso ante ellos e esto mí antes algunos qué unos yo otro otras otra él tanto esa estos mucho quienes nada muchos cual poco ella estar estas algunas algo nosotros mi mis tú te ti tu tus ellas nosotras vosotros vosotras os mío mía míos mías tuyo tuya suyo suya nuestro nuestra son es fue ser han ha sido está están puede pueden cada así donde cómo ello esos esas muy sino solo además aunque según mediante través parte forma manera tipo año años capítulo")
    .split(/\s+/),
);

export const stripAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
export const norm = (s: string) => stripAccents(s).toLowerCase();

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-záéíóúüñ0-9]+/gi) || [])
    .map((t) => t.toLowerCase())
    .filter((t) => t.length >= 4 && !STOP.has(t) && !/^\d+$/.test(t));
}

export function topKeywords(text: string, limit: number): string[] {
  const freq = new Map<string, number>();
  for (const t of tokenize(text)) freq.set(t, (freq.get(t) || 0) + 1);
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([t]) => t);
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡"“0-9])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25);
}
