// Hotmart → plan de Studio. Puro, para poder probarlo sin red.
// Ojo: la cuenta de Hotmart es la misma que la de Network Creator, así que
// solo hacemos caso a los productos de Studio (por id de producto).

import { createHash } from 'node:crypto';

export type PaidPlan = 'basico' | 'pro';
export type Action = 'grant' | 'revoke' | 'ignore';
export type Products = Partial<Record<string, PaidPlan>>; // id de producto → plan

const GRANT = new Set(['PURCHASE_APPROVED', 'PURCHASE_COMPLETE']);
const REVOKE = new Set(['PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK', 'PURCHASE_CANCELED', 'PURCHASE_EXPIRED']);

/** Productos de Studio a partir de las variables HOTMART_PRODUCT_BASICO / HOTMART_PRODUCT_PRO (ids separados por comas). */
export function productsFromEnv(env: Record<string, string | undefined>): Products {
  const out: Products = {};
  for (const [plan, key] of [['basico', 'HOTMART_PRODUCT_BASICO'], ['pro', 'HOTMART_PRODUCT_PRO']] as const) {
    for (const id of (env[key] ?? '').split(',').map((s) => s.trim()).filter(Boolean)) out[id] = plan;
  }
  return out;
}

export type Decision = {
  eventKey: string;
  event: string;
  email: string;
  productId: string | null;
  plan: PaidPlan | null;
  action: Action;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function decide(body: any, products: Products): Decision {
  const event = String(body?.event ?? '').toUpperCase();
  const data = body?.data ?? {};
  const email = String(data?.buyer?.email ?? data?.subscriber?.email ?? body?.buyer?.email ?? '').trim().toLowerCase();
  const productId = data?.product?.id != null ? String(data.product.id) : null;
  const plan = productId ? products[productId] ?? null : null;
  const transaction = data?.purchase?.transaction ? String(data.purchase.transaction) : null;
  // Clave para no procesar dos veces el mismo aviso (Hotmart reintenta).
  const eventKey = body?.id
    ? `id:${body.id}`
    : transaction
      ? `tx:${transaction}:${event}`
      : `sha:${createHash('sha256').update(JSON.stringify(body ?? {})).digest('hex')}`;

  let action: Action = 'ignore';
  if (plan && email) {
    if (GRANT.has(event)) action = 'grant';
    else if (REVOKE.has(event)) action = 'revoke';
    // SUBSCRIPTION_CANCELLATION no quita el plan: ya está pagado hasta fin de
    // periodo. Lo quita el aviso de compra cancelada/caducada que llega después.
  }
  return { eventKey, event, email, productId, plan, action };
}

/** Plan resultante. Un reembolso de Básico no quita un Pro comprado después. */
export function nextPlan(current: string | null | undefined, action: Action, plan: PaidPlan | null): string | null {
  if (action === 'grant' && plan) return current === 'pro' && plan === 'basico' ? 'pro' : plan;
  if (action === 'revoke' && plan) return current === plan ? 'none' : current ?? 'none';
  return null; // sin cambios
}
