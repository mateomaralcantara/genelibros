# Bibliografía Express

Bibliografía APA 7 por capítulo **sin LLM**: detecta afirmaciones que necesitan respaldo, busca obras reales en Crossref y OpenAlex, filtra, deduplica y formatea.

```
npm run biblio:express -- manuscrito.md --out bibliografia.md --from-year 2010 --min 5 --max 10
npm run biblio:express:test
```

- Entrada: `.md`/`.txt` con encabezados `Capítulo N` (arábigo o romano). Word (.docx): pendiente.
- Salida: `.md` (por capítulo + consolidada) y `.json`.
- Node 22 (`--experimental-strip-types`). Si Node no usa tu proxy: `NODE_USE_ENV_PROXY=1`.
- Sin contacto por defecto; `--contact correo` es opcional y solo se envía si lo pasas.

## Garantías
- Solo obras devueltas por las APIs; no se inventan datos (se omite lo que falta, `(s. f.)` sin año).
- Referencias inválidas (sin título, enlace o autoría/medio) se descartan.
- Nunca se marca "verificado": cada coincidencia es `CANDIDATE` y requiere revisión humana.
- Afirmaciones sin candidato quedan en `pendingClaims`; no se rellena con fuentes decorativas.

## Limitaciones conocidas
- La pertinencia es **léxica** (título/resumen). Una obra sobre arroz en Bolivia puede salir como candidata para una afirmación sobre arroz en RD: revisar.
- Fuentes en inglés casan mal con un manuscrito en español; usa `extraTerms`.
- Estadística oficial (ONE, MA, Banco Central) no está en Crossref/OpenAlex: se añade a mano.
- Nombres de autor de OpenAlex se parten por heurística (apellido = última palabra).

## Manuscrito Word (.docx)

El CLI acepta `.docx` directamente y puede devolver la bibliografía en `.docx` (sangría francesa APA y cursivas reales), sin dependencias nuevas:

```
npm run biblio:express -- "Sembrando el futuro.docx" --docx bibliografia.docx --out bibliografia.md --from-year 2010
```

- Para dividir por capítulos usa títulos que digan «Capítulo N: …» (con estilo Título/Heading de Word o en texto normal).
- Si no hay encabezados «Capítulo N», todo el libro se trata como un solo capítulo y el CLI lo avisa.
- Solo lee el texto del cuerpo (`word/document.xml`): no lee notas al pie, cuadros de texto ni imágenes.
