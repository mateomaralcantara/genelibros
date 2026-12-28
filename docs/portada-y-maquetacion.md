# Portada, imágenes y maquetación

Migraciones: `20261228_book_design.sql` (tabla `project_design`) y `20261229_book_images.sql` (tabla `project_images`). Solo las ve el dueño del libro.

- **Crear portada:** plantillas dibujadas en el navegador (`utils/cover.ts`). No usa IA ni créditos.
- **Subir portada:** JPG, PNG o WebP. Se guarda como JPEG de hasta 1600 × 2560 px, sin recortar.
- **Maquetación:** página, letra, interlineado, márgenes, justificado y si se incluye la propuesta. Se aplica a PDF y Word.
- La portada va en PDF, Word y EPUB. Sin la migración, las descargas siguen funcionando con el formato por defecto.
- **Imágenes:** hasta 20 por libro, al empezar la introducción o un capítulo, con pie de foto. Salen en el lector, PDF, Word y EPUB.
- **Libro nuevo:** lo elegido antes de crearlo es un borrador en memoria (se pierde al recargar) y se aplica al crear el libro.
