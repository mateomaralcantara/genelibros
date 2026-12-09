// Permite que Node (strip-types) resuelva imports "./x.js" que en el repo apuntan a "./x.ts"
// (convención de Vercel/tsc). Solo para pruebas y CLIs locales.
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
export async function resolve(specifier, context, nextResolve) {
  try { return await nextResolve(specifier, context); }
  catch (e) {
    if (e && e.code === "ERR_MODULE_NOT_FOUND" && /^\\.{1,2}\\//.test(specifier) && specifier.endsWith(".js")) {
      return nextResolve(specifier.slice(0, -3) + ".ts", context);
    }
    throw e;
  }
}`), import.meta.url);
