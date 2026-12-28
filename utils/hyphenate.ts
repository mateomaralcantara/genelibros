// División de palabras al final de línea, con las reglas de cada idioma.

type Module = { hyphenateSync: (text: string, options?: { hyphenChar?: string; minWordLength?: number }) => string };
export type Hyphenate = (word: string) => string[];

export async function loadHyphenation(lang = 'es'): Promise<Hyphenate> {
  const load: Record<string, () => Promise<unknown>> = {
    es: () => import('hyphen/es/index.js'),
    en: () => import('hyphen/en/index.js'),
    pt: () => import('hyphen/pt/index.js'),
    fr: () => import('hyphen/fr/index.js'),
  };
  const loaded = (await (load[lang] ?? load.es)()) as { default?: Module } & Module;
  const { hyphenateSync } = loaded.default ?? loaded;
  return (word) => (word.length < 6 ? [word] : hyphenateSync(word, { hyphenChar: '\u00AD' }).split('\u00AD'));
}
