'use client';

/** Apunta un error del navegador en el servidor (tabla studio_client_errors) para poder verlo. */
export function reportClientError(e: unknown, where: string) {
  try {
    const err = e as { message?: string; stack?: string; digest?: string };
    const body = JSON.stringify({
      where,
      message: String(err?.message ?? e).slice(0, 1000),
      stack: String(err?.stack ?? '').slice(0, 4000),
      digest: err?.digest ?? null,
      url: location.pathname + location.search,
    });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/client-error', new Blob([body], { type: 'application/json' }));
    else void fetch('/api/client-error', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true });
  } catch {
    /* nada */
  }
}
