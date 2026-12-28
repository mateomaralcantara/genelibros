// Errores de Supabase Auth en español.

const BY_CODE: Record<string, string> = {
  invalid_credentials: "El correo o la contraseña no son correctos.",
  email_not_confirmed: "Aún no has confirmado tu correo. Abre el enlace que te enviamos.",
  user_already_exists: "Ya existe una cuenta con ese correo. Inicia sesión.",
  email_exists: "Ya existe una cuenta con ese correo. Inicia sesión.",
  weak_password: "La contraseña es demasiado débil. Usa más caracteres y combina letras y números.",
  same_password: "La contraseña nueva debe ser distinta de la anterior.",
  email_address_invalid: "Ese correo no es válido.",
  validation_failed: "Revisa el correo y la contraseña.",
  over_email_send_rate_limit: "Hemos enviado demasiados correos. Espera unos minutos.",
  over_request_rate_limit: "Demasiados intentos. Espera unos minutos.",
  signup_disabled: "El registro está cerrado por ahora.",
};

export function authErrorMessage(e: unknown): string {
  const err = (e ?? {}) as { code?: unknown; message?: unknown };
  const message = typeof e === "string" ? e : String(err.message ?? "Error desconocido");
  const known = BY_CODE[String(err.code ?? "")];
  if (known) return known;
  if (/invalid login credentials/i.test(message)) return BY_CODE.invalid_credentials;
  if (/already registered/i.test(message)) return BY_CODE.user_already_exists;
  if (/failed to fetch|networkerror|load failed/i.test(message)) return "No hay conexión con el servidor. Revisa tu internet e inténtalo otra vez.";
  return message;
}
