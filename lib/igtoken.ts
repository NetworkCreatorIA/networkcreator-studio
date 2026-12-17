// Cifrado del token de Instagram en la base de datos (AES-256-GCM). La clave es
// STUDIO_TOKEN_KEY (Vercel y Railway): sin ella, un volcado de la tabla no sirve de nada.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const keyOf = (secret: string) => {
  if (!secret || secret.length < 16) throw new Error('Falta STUDIO_TOKEN_KEY (mínimo 16 caracteres)');
  return createHash('sha256').update(secret).digest();
};

/** 'v1.' + base64url(iv | tag | texto cifrado). */
export function sealToken(token: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const enc = Buffer.concat([c.update(token, 'utf8'), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')}`;
}

export function openToken(sealed: string, secret: string): string {
  if (!sealed.startsWith('v1.')) throw new Error('Token con formato desconocido');
  const raw = Buffer.from(sealed.slice(3), 'base64url');
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
