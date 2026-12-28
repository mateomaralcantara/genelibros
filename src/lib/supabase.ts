import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL!;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY!;

// Los enlaces de los correos vuelven con el resultado en el #; supabase-js lo
// consume y lo borra al arrancar, así que se lee antes.
const linkParams = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, ''));
export const openedFromRecoveryLink = linkParams.get('type') === 'recovery';
export const authLinkFailed = linkParams.has('error_code') || linkParams.has('error_description');

export const supabase = createClient(url, anon);

/** Cabecera Authorization con la sesión actual (para /api/composer, /api/research, etc.). */
export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
