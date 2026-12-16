import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNext, siteUrl, validateNewPassword, validateSignup } from './auth.ts';

test('validateSignup', () => {
  const ok = { name: 'Ana', email: 'ana@mail.com', password: 'secreto1', confirm: 'secreto1' };
  assert.equal(validateSignup(ok), null);
  assert.match(validateSignup({ ...ok, name: ' ' })!, /nombre/);
  assert.match(validateSignup({ ...ok, email: 'ana@' })!, /email/);
  assert.match(validateSignup({ ...ok, confirm: 'otra' })!, /no coinciden/);
});

test('validateNewPassword', () => {
  assert.match(validateNewPassword('123', '123')!, /al menos 6/);
  assert.equal(validateNewPassword('123456', '123456'), null);
});

test('safeNext solo deja rutas internas', () => {
  assert.equal(safeNext('/update-password'), '/update-password');
  assert.equal(safeNext('https://malo.com'), '/');
  assert.equal(safeNext('//malo.com'), '/');
  assert.equal(safeNext('/\\malo.com'), '/');
  assert.equal(safeNext(null), '/');
});

test('siteUrl', () => {
  assert.equal(siteUrl('https://studio.x.com/', null, null), 'https://studio.x.com');
  assert.equal(siteUrl('', 'studio.x.com', 'https'), 'https://studio.x.com');
  assert.equal(siteUrl(undefined, 'localhost:3000', 'http'), 'http://localhost:3000');
  assert.equal(siteUrl('basura', 'a.com, b.com', 'https,http'), 'https://a.com');
});
