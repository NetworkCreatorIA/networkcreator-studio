import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, nextPlan, productsFromEnv } from './billing.ts';

const products = productsFromEnv({ HOTMART_PRODUCT_BASICO: '111', HOTMART_PRODUCT_PRO: '222, 333' });
const body = (event: string, productId: number, extra = {}) => ({
  id: `evt-${event}-${productId}`,
  event,
  data: { product: { id: productId }, buyer: { email: '  Ana@Mail.com ' }, purchase: { transaction: 'HP1' }, ...extra },
});

test('productsFromEnv', () => {
  assert.deepEqual(products, { 111: 'basico', 222: 'pro', 333: 'pro' });
});

test('compra aprobada de Pro → grant pro, email limpio', () => {
  const d = decide(body('PURCHASE_APPROVED', 222), products);
  assert.equal(d.action, 'grant');
  assert.equal(d.plan, 'pro');
  assert.equal(d.email, 'ana@mail.com');
  assert.equal(d.eventKey, 'id:evt-PURCHASE_APPROVED-222');
});

test('producto de la app antigua → se ignora', () => {
  assert.equal(decide(body('PURCHASE_APPROVED', 999), products).action, 'ignore');
});

test('reembolso → revoke; cancelación de suscripción → ignore', () => {
  assert.equal(decide(body('PURCHASE_REFUNDED', 111), products).action, 'revoke');
  assert.equal(decide({ event: 'SUBSCRIPTION_CANCELLATION', data: { product: { id: 111 }, subscriber: { email: 'a@b.c' } } }, products).action, 'ignore');
});

test('sin id de evento: clave por transacción', () => {
  const b = body('PURCHASE_COMPLETE', 111) as Record<string, unknown>;
  delete b.id;
  assert.equal(decide(b, products).eventKey, 'tx:HP1:PURCHASE_COMPLETE');
});

test('nextPlan', () => {
  assert.equal(nextPlan('none', 'grant', 'basico'), 'basico');
  assert.equal(nextPlan('basico', 'grant', 'pro'), 'pro');
  assert.equal(nextPlan('pro', 'grant', 'basico'), 'pro');
  assert.equal(nextPlan('pro', 'revoke', 'pro'), 'none');
  assert.equal(nextPlan('pro', 'revoke', 'basico'), 'pro');
  assert.equal(nextPlan('pro', 'ignore', null), null);
});
