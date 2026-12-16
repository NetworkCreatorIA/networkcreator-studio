// Validaciones de registro y contraseña. Puro (lo prueban los tests).

export const MIN_PASSWORD = 6; // igual que en la app antigua: es la misma cuenta

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSignup(f: { name: string; email: string; password: string; confirm: string }): string | null {
  if (!f.name.trim()) return 'Escribe tu nombre';
  if (f.name.trim().length > 80) return 'El nombre es demasiado largo';
  if (!EMAIL.test(f.email.trim())) return 'Ese email no parece válido';
  return validateNewPassword(f.password, f.confirm);
}

export function validateNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD) return `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`;
  if (password.length > 72) return 'La contraseña es demasiado larga';
  if (password !== confirm) return 'Las contraseñas no coinciden';
  return null;
}

/** Solo rutas internas: evita que un enlace manipulado mande al usuario a otra web. */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  return next;
}

/** URL pública de Studio (sin barra final): STUDIO_SITE_URL o, si no, la del propio request. */
export function siteUrl(env: string | undefined, host: string | null, proto: string | null): string {
  const fromEnv = (env ?? '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/]+$/.test(fromEnv)) return fromEnv;
  const h = (host ?? '').split(',')[0].trim();
  const p = (proto ?? 'https').split(',')[0].trim() === 'http' ? 'http' : 'https';
  return h ? `${p}://${h}` : 'http://localhost:3000';
}
