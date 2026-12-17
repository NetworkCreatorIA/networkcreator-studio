import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeUrl, autoPublishable, canPublish, parseScopes, reelContainerParams, shouldRefresh, retryDelayMin, igErrorText, IG_SCOPES } from './instagram.ts';
import { sealToken, openToken } from './igtoken.ts';

test('authorizeUrl: solo perfil, publicar y estadísticas; nunca mensajes', () => {
  const u = new URL(authorizeUrl({ appId: '123', redirectUri: 'https://x.app/api/instagram/callback', state: 'abc' }));
  assert.equal(u.hostname, 'www.instagram.com');
  const scopes = u.searchParams.get('scope')!.split(',');
  assert.deepEqual(scopes, [...IG_SCOPES]);
  assert.ok(!scopes.some((s) => /message|comment/.test(s)));
  assert.equal(u.searchParams.get('state'), 'abc');
});

test('scopes', () => {
  assert.deepEqual(parseScopes('a,b c'), ['a', 'b', 'c']);
  assert.ok(canPublish(parseScopes(['instagram_business_basic', 'instagram_business_content_publish'])));
  assert.ok(!canPublish(['instagram_business_basic']));
});

test('los de audio en tendencia no se suben solos', () => {
  assert.equal(autoPublishable({ trend_audio: { nombre: 'Canción' } }), false);
  assert.equal(autoPublishable({ trend_audio: null }), true);
  assert.equal(autoPublishable(null), true);
});

test('el contenedor siempre es un reel de prueba con graduación manual', () => {
  const p = reelContainerParams({ videoUrl: 'https://v.mp4', caption: 'hola' });
  assert.equal(p.media_type, 'REELS');
  assert.deepEqual(JSON.parse(p.trial_params), { graduation_strategy: 'MANUAL' });
  assert.equal(p.share_to_feed, undefined);
});

test('renovar el token', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  assert.equal(shouldRefresh({ expiresAt: '2027-02-10T00:00:00Z', refreshedAt: '2026-12-17T00:00:00Z', now }), false); // reciente
  assert.equal(shouldRefresh({ expiresAt: '2027-02-10T00:00:00Z', refreshedAt: '2026-12-10T00:00:00Z', now }), false); // le quedan >20 días
  assert.equal(shouldRefresh({ expiresAt: '2026-12-30T00:00:00Z', refreshedAt: '2026-11-01T00:00:00Z', now }), true);
});

test('reintentos y errores', () => {
  assert.deepEqual([1, 2, 3].map(retryDelayMin), [5, 15, 45]);
  assert.match(igErrorText({ code: 190 }), /caducado/);
  assert.match(igErrorText({ code: 4 }), /límite/);
});

test('el token cifrado solo se abre con la misma clave', () => {
  const s = sealToken('IGAAtoken', 'clave-secreta-de-prueba-123');
  assert.ok(s.startsWith('v1.') && !s.includes('IGAA'));
  assert.equal(openToken(s, 'clave-secreta-de-prueba-123'), 'IGAAtoken');
  assert.throws(() => openToken(s, 'otra-clave-distinta-456'));
});

test('igLabel', async () => {
  const { igLabel } = await import('./instagram.ts');
  const now = new Date('2026-12-18T10:00:00Z');
  const v = { ig_status: null, ig_error: null, status: 'scheduled', scheduled_for: '2026-12-18T12:00:00Z' };
  const on = { connected: true, auto: true, autoPublishable: true, now };
  assert.match(igLabel(v, on).text, /se subirá solo/i);
  assert.match(igLabel(v, { ...on, autoPublishable: false }).text, /audio en tendencia/);
  assert.match(igLabel(v, { ...on, connected: false }).text, /conecta Instagram/);
  assert.match(igLabel({ ...v, scheduled_for: '2026-12-18T05:00:00Z' }, on).text, /No se subió a su hora/);
  assert.equal(igLabel({ ...v, ig_status: 'failed', ig_error: 'x' }, on).retry, true);
  assert.match(igLabel({ ...v, status: 'published' }, on).text, /Subido/);
});
