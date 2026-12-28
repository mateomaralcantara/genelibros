# Portada y maquetación

Migración: `supabase/migrations/20261228_book_design.sql` (tabla `project_design`, solo el dueño del libro).

- **Crear portada:** plantillas dibujadas en el navegador (`utils/cover.ts`). No usa IA ni créditos.
- **Subir portada:** JPG, PNG o WebP. Se guarda como JPEG de hasta 1600 × 2560 px, sin recortar.
- **Maquetación:** página, letra, interlineado, márgenes, justificado y si se incluye la propuesta. Se aplica a PDF y Word.
- La portada va en PDF, Word y EPUB. Sin la migración, las descargas siguen funcionando con el formato por defecto.
