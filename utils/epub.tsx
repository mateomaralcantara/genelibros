// Exportación a EPUB 3 (con índice NCX para lectores antiguos y Kindle).
// Se carga solo al exportar (import() dinámico desde BookViewer).

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { strToU8, zipSync, type Zippable } from 'fflate';
import type { ExportBook } from './exportBook';
import { readJpeg } from './cover';

// XML 1.0 no admite caracteres de control; un solo carácter así invalida el libro.
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
const esc = (s: string) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const components: Components = {
  // Las imágenes remotas no se permiten dentro de un EPUB: queda su descripción.
  img: ({ alt }) => <>{alt}</>,
  // Solo enlaces web; los relativos romperían la validación.
  a: ({ href, children }) => (/^(https?:|mailto:)/i.test(href ?? '') ? <a href={encodeURI(decodeSafe(href!))}>{children}</a> : <>{children}</>),
  // Casillas de tareas (- [x]).
  input: ({ checked }) => <>{checked ? '☑' : '☐'}</>,
  // El título de la sección es el h1: los del texto bajan un nivel.
  h1: ({ children }) => <h2>{children}</h2>,
};
function decodeSafe(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

const page = (lang: string, title: string, body: string, attrs = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body${attrs}>${body}</body>
</html>`;

const CSS = `body{font-family:serif;line-height:1.5;margin:5%}
h1{font-size:1.6em;line-height:1.25;margin:2em 0 1em}
h2,h3,h4{line-height:1.3;margin:1.5em 0 .5em}
p{margin:0 0 .8em}
blockquote{margin:1em 1.5em;font-style:italic}
table{border-collapse:collapse}td,th{border:1px solid;padding:.3em .5em}
figure{margin:1.5em 0;text-align:center}figure img{max-width:100%}figcaption{font-size:.85em;font-style:italic}
.cover{text-align:center}.cover img{max-width:100%;max-height:100vh}
.title{text-align:center;margin-top:35%}`;

export function buildEpub(book: ExportBook, opts: { id?: string; modified?: Date; cover?: string | null } = {}): Uint8Array {
  const cover = opts.cover ? readJpeg(opts.cover) : null;
  const lang = book.lang ?? 'es';
  const id = `urn:uuid:${opts.id ?? crypto.randomUUID()}`;
  const modified = (opts.modified ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  const chapters = book.sections.map((s, i) => ({ file: `s${i + 1}.xhtml`, title: s.heading || book.title, ...s }));
  const files: Record<string, string> = {
    'style.css': CSS,
    'title.xhtml': page(lang, book.title, `<h1 class="title">${esc(book.title)}</h1>`, ' epub:type="titlepage"'),
    'nav.xhtml': page(
      lang,
      'Índice',
      `<nav epub:type="toc" id="toc"><h1>Índice</h1><ol>${chapters.map((c) => `<li><a href="${c.file}">${esc(c.title)}</a></li>`).join('')}</ol></nav>`
    ),
  };
  const pictures = new Map(book.sections.flatMap((s) => s.images ?? []).map((item, i) => [item, { file: `img${i + 1}.jpg`, bytes: readJpeg(item.image).bytes }]));
  if (cover) files['cover.xhtml'] = page(lang, 'Portada', `<div class="cover"><img src="cover.jpg" alt="Portada de ${esc(book.title)}"/></div>`, ' epub:type="cover"');
  for (const c of chapters) {
    const html = renderToStaticMarkup(
      <ReactMarkdown remarkPlugins={[remarkGfm]} remarkRehypeOptions={{ footnoteLabel: 'Notas' }} components={components}>
        {clean(c.markdown)}
      </ReactMarkdown>
    );
    const figures = (c.images ?? []).map((i) => `<figure><img src="${pictures.get(i)!.file}" alt="${esc(i.caption || 'Ilustración')}"/>${i.caption ? `<figcaption>${esc(i.caption)}</figcaption>` : ''}</figure>`).join('');
    files[c.file] = page(lang, c.title, `${c.heading ? `<h1>${esc(c.heading)}</h1>` : ''}${figures}${html}`);
  }
  files['content.opf'] = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${id}</dc:identifier><dc:title>${esc(book.title)}</dc:title><dc:language>${lang}</dc:language><meta property="dcterms:modified">${modified}</meta>${cover ? '<meta name="cover" content="cover-image"/>' : ''}</metadata>
<manifest>${cover ? '<item id="cover-image" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>' : ''}<item id="css" href="style.css" media-type="text/css"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>${chapters.map((c, i) => `<item id="s${i + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('')}${[...pictures.values()].map((p, i) => `<item id="img${i + 1}" href="${p.file}" media-type="image/jpeg"/>`).join('')}</manifest>
<spine toc="ncx">${cover ? '<itemref idref="cover"/>' : ''}<itemref idref="title"/><itemref idref="nav"/>${chapters.map((_, i) => `<itemref idref="s${i + 1}"/>`).join('')}</spine>
</package>`;
  files['toc.ncx'] = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head><docTitle><text>${esc(book.title)}</text></docTitle>
<navMap>${chapters.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(c.title)}</text></navLabel><content src="${c.file}"/></navPoint>`).join('')}</navMap></ncx>`;

  // El estándar exige "mimetype" como primer archivo y sin comprimir.
  const zip: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    ),
  };
  for (const [name, text] of Object.entries(files)) zip[`OEBPS/${name}`] = strToU8(text);
  if (cover) zip['OEBPS/cover.jpg'] = [cover.bytes, { level: 0 }];
  for (const p of pictures.values()) zip[`OEBPS/${p.file}`] = [p.bytes, { level: 0 }];
  return zipSync(zip);
}
