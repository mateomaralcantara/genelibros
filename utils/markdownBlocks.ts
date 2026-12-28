// Markdown → bloques con formato, para los exportadores de PDF y Word.
// (El EPUB usa react-markdown: ver utils/epub.tsx.)

export type Run = { text: string; bold?: boolean; italic?: boolean };
export type Block =
  | { type: 'heading'; level: number; runs: Run[] }
  | { type: 'paragraph' | 'quote'; runs: Run[] }
  | { type: 'item'; marker: string; depth: number; runs: Run[] }
  | { type: 'rule' };

const INLINE = /\\([\\`*_{}[\]()#+\-.!|>~])|`([^`]+)`|!\[([^\]]*)\]\([^)]*\)|\[([^\]]+)\]\([^)]+\)|(\*\*\*|\*\*|\*|___|__|_)(?=\S)([\s\S]*?\S)\5/g;

export function parseInline(text: string, style: Omit<Run, 'text'> = {}): Run[] {
  const runs: Run[] = [];
  const push = (t: string) => {
    if (t) runs.push({ text: t, ...style });
  };
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    const mark = m[5];
    // snake_case y similares no son cursiva.
    if (mark?.startsWith('_') && (/[\p{L}\p{N}]/u.test(text[at - 1] ?? '') || /[\p{L}\p{N}]/u.test(text[at + m[0].length] ?? ''))) continue;
    push(text.slice(last, at));
    last = at + m[0].length;
    if (m[1] !== undefined) push(m[1]);
    else if (m[2] !== undefined) push(m[2]);
    else if (m[3] !== undefined) push(m[3]);
    else if (m[4] !== undefined) runs.push(...parseInline(m[4], style));
    else runs.push(...parseInline(m[6], { bold: style.bold || mark.length >= 2, italic: style.italic || mark.length !== 2 }));
  }
  push(text.slice(last));
  return runs;
}

export function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let open: { type: 'paragraph' | 'quote' | 'item'; marker?: string; depth?: number; lines: string[] } | null = null;
  const close = () => {
    if (!open) return;
    const runs = parseInline(open.lines.join(' '));
    if (open.type === 'item') blocks.push({ type: 'item', marker: open.marker ?? '•', depth: open.depth ?? 0, runs });
    else blocks.push({ type: open.type, runs });
    open = null;
  };

  for (const raw of String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    const item = raw.match(/^(\s*)(?:[-*+]|(\d{1,3})[.)])\s+(.+)$/);
    if (!line || /^```/.test(line)) close();
    else if (/^([-*_])(\s*\1){2,}$/.test(line)) {
      close();
      blocks.push({ type: 'rule' });
    } else if (heading) {
      close();
      blocks.push({ type: 'heading', level: heading[1].length, runs: parseInline(heading[2]) });
    } else if (item) {
      close();
      open = { type: 'item', marker: item[2] ? `${item[2]}.` : '•', depth: Math.min(3, Math.floor(item[1].length / 2)), lines: [item[3].trim()] };
    } else if (line.startsWith('>')) {
      const text = line.replace(/^>\s?/, '');
      if (open?.type !== 'quote') close();
      if (!text) close();
      else if (open) open.lines.push(text);
      else open = { type: 'quote', lines: [text] };
    } else if (line.startsWith('|')) {
      // Tabla: una línea de texto por fila.
      close();
      if (!/^[|\s:-]+$/.test(line)) blocks.push({ type: 'paragraph', runs: parseInline(line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).join('  |  ')) });
    } else if (open) open.lines.push(line);
    else open = { type: 'paragraph', lines: [line] };
  }
  close();
  return blocks;
}

export const plain = (runs: Run[]): string => runs.map((r) => r.text).join('');
