# Portada, imágenes y maquetación

Migraciones: `20261228_book_design.sql` (tabla `project_design`) y `20261229_book_images.sql` (tabla `project_images`). Solo las ve el dueño del libro.

- **Crear portada:** plantillas dibujadas en el navegador (`utils/cover.ts`). No usa IA ni créditos.
- **Subir portada:** JPG, PNG o WebP. Se guarda como JPEG de hasta 1600 × 2560 px, sin recortar.
- **Maquetación:** 20 plantillas (`src/lib/layoutTemplates.ts`) y ajustes de página, márgenes, letra, capítulos, numeración, encabezados e índice. Se aplica a PDF (`utils/pdfBook.ts`) y Word (`utils/wordBook.ts`). No necesita migración: todo va en `project_design.layout`.
- **Letras:** 14 familias libres (SIL OFL) de `@expo-google-fonts`, incrustadas en PDF y Word. Solo se descargan las que usa el libro. Times y Helvetica/Arial no se incrustan.
- **Números del índice en Word:** se calculan al exportar; tras editar el texto, en Word: Ctrl+E y F9.
- La portada va en PDF, Word y EPUB. Sin la migración, las descargas siguen funcionando con el formato por defecto.
- **Imágenes:** hasta 20 por libro, al empezar la introducción o un capítulo, con pie de foto. Salen en el lector, PDF, Word y EPUB.
- **Libro nuevo:** lo elegido antes de crearlo es un borrador en memoria (se pierde al recargar) y se aplica al crear el libro.
