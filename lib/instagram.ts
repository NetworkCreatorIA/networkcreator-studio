// Instagram (API con Instagram Login, graph.instagram.com). Lo usan la web (conectar
// la cuenta) y el worker (subir los vídeos programados como REELS DE PRUEBA).
//
// Reglas del producto:
// - Solo se piden permisos de perfil básico, publicar y estadísticas. NUNCA mensajes ni comentarios.
// - Todo sale como reel de prueba (trial reel): solo lo ven quienes no siguen a la cuenta.
//   Pasarlo al perfil lo decide SIEMPRE el usuario en Instagram (graduación MANUAL).
// - Los vídeos que llevan audio en tendencia NO se suben solos: ese audio solo se puede
//   poner en Instagram, así que los sube el usuario a mano (la app le dice cuál y desde qué segundo).

export const IG_GRAPH = 'https://graph.instagram.com/v25.0';
export const IG_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_insights'] as const;
export const IG_FORBIDDEN_SCOPES = ['instagram_business_manage_messages', 'instagram_business_manage_comments'] as const;

/** Margen para subirlo: si el worker estuvo parado más de esto, ya no se sube solo (lo hace el usuario). */
export const IG_LATE_MAX_MIN = 180;
export const IG_MAX_ATTEMPTS = 3;
/** Renovar el token cuando le queden menos de estos días (dura 60; hay que esperar 24 h para renovarlo). */
export const IG_REFRESH_DAYS = 20;

export function authorizeUrl(o: { appId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({
    enable_fb_login: '0',
    force_authentication: '1',
    client_id: o.appId,
    redirect_uri: o.redirectUri,
    response_type: 'code',
    scope: IG_SCOPES.join(','),
    state: o.state,
  });
  return `https://www.instagram.com/oauth/authorize?${q.toString()}`;
}

/** Permisos que nos han dado, venga como lista o como texto separado por comas. */
export function parseScopes(x: unknown): string[] {
  if (Array.isArray(x)) return x.map(String);
  if (typeof x === 'string') return x.split(/[,\s]+/).filter(Boolean);
  return [];
}

/** Lo mínimo para subir reels. */
export function canPublish(scopes: readonly string[]): boolean {
  return scopes.includes('instagram_business_content_publish');
}

/** ¿Este vídeo se sube solo? Los que llevan audio en tendencia, no (lo pone el usuario en Instagram). */
export function autoPublishable(params: { trend_audio?: unknown } | null | undefined): boolean {
  const a = params?.trend_audio as { nombre?: unknown } | null | undefined;
  return !(a && typeof a === 'object' && typeof a.nombre === 'string' && a.nombre);
}

/** Parámetros del contenedor de un reel de prueba. */
export function reelContainerParams(o: { videoUrl: string; caption: string }): Record<string, string> {
  return {
    media_type: 'REELS',
    video_url: o.videoUrl,
    caption: o.caption.slice(0, 2200),
    trial_params: JSON.stringify({ graduation_strategy: 'MANUAL' }),
  };
}

/** ¿Toca renovar el token? Solo si tiene más de 24 h y caduca en menos de IG_REFRESH_DAYS días. */
export function shouldRefresh(o: { expiresAt: string | null; refreshedAt: string; now: Date }): boolean {
  const age = o.now.getTime() - Date.parse(o.refreshedAt);
  if (age < 25 * 3600 * 1000) return false;
  if (!o.expiresAt) return true;
  return Date.parse(o.expiresAt) - o.now.getTime() < IG_REFRESH_DAYS * 24 * 3600 * 1000;
}

/** Espera antes del siguiente intento (5, 15, 45 min). */
export function retryDelayMin(attempt: number): number {
  return 5 * 3 ** Math.max(0, attempt - 1);
}

/** Error de Instagram en castellano corto para el calendario. */
export function igErrorText(e: { message?: string; code?: number; error_subcode?: number } | null | undefined): string {
  if (!e) return 'Instagram no ha respondido.';
  if (e.code === 190) return 'La conexión con Instagram ha caducado: vuelve a conectarla en tu perfil.';
  if (e.code === 10 || e.code === 200) return 'Instagram no nos deja publicar en esta cuenta: vuelve a conectarla y acepta el permiso de publicar.';
  if (e.code === 4 || e.code === 9 || e.error_subcode === 2207042) return 'Instagram ha puesto un límite de publicaciones por hoy. Se reintentará más tarde.';
  return (e.message ?? 'Error de Instagram').slice(0, 300);
}

export type IgState = { ig_status: string | null; ig_error: string | null; status: string; scheduled_for: string };

/** Qué pasa con la subida a Instagram de un vídeo programado (para el calendario). */
export function igLabel(
  v: IgState,
  o: { connected: boolean; auto: boolean; autoPublishable: boolean; now: Date },
): { text: string; tone: 'ok' | 'wait' | 'warn' | 'muted'; retry?: boolean } {
  if (v.ig_status === 'published' || v.status === 'published') return { text: '✓ Subido a Instagram como reel de prueba', tone: 'ok' };
  if (v.ig_status === 'publishing') return { text: 'Subiendo a Instagram…', tone: 'wait' };
  if (v.ig_status === 'retry') return { text: `Reintentando la subida${v.ig_error ? ` (${v.ig_error})` : ''}`, tone: 'wait' };
  if (v.ig_status === 'failed') return { text: `No se ha podido subir: ${v.ig_error ?? 'error de Instagram'}`, tone: 'warn', retry: true };
  if (!o.autoPublishable) return { text: 'Este lo subes tú: lleva audio en tendencia (añádelo en Instagram).', tone: 'muted' };
  if (!o.connected) return { text: 'Descárgalo y súbelo tú, o conecta Instagram en tu perfil para que se suba solo.', tone: 'muted' };
  if (!o.auto) return { text: 'Subida automática apagada: descárgalo y súbelo tú.', tone: 'muted' };
  const late = o.now.getTime() - Date.parse(v.scheduled_for);
  if (late > IG_LATE_MAX_MIN * 60000) return { text: 'No se subió a su hora: descárgalo y súbelo tú.', tone: 'warn' };
  return { text: 'Se subirá solo a su hora como reel de prueba.', tone: 'wait' };
}
