// Sube a Instagram, a su hora, los vídeos programados de quien tiene Instagram
// conectado (perfil → Instagram), SIEMPRE como reel de prueba con graduación manual:
// pasarlo al perfil lo decide el usuario en Instagram. Nunca toca mensajes.
//
// - Los que llevan audio en tendencia no se suben solos (ese audio solo se pone en Instagram).
// - Si el worker estuvo parado más de IG_LATE_MAX_MIN, lo atrasado no se sube solo.
// - Antes de reintentar mira si el intento anterior ya se publicó (para no duplicar).
// - Renueva los tokens antes de que caduquen (duran 60 días).
//
// Variable: STUDIO_TOKEN_KEY (la misma que en Vercel; descifra los tokens).

import { buildCaption } from '../lib/hashtags.ts';
import { openToken, sealToken } from '../lib/igtoken.ts';
import {
  IG_GRAPH, IG_LATE_MAX_MIN, IG_MAX_ATTEMPTS, autoPublishable, igErrorText, reelContainerParams, retryDelayMin, shouldRefresh,
} from '../lib/instagram.ts';

const BUCKET = 'studio-clips';
const TABLES = [
  { table: 'studio_variants', cols: 'id, user_id, caption, hashtags, output_path, params, scheduled_for, ig_status, ig_attempts, ig_container_id' },
  { table: 'studio_animations', cols: 'id, user_id, caption, hashtags, output_path, scheduled_for, ig_status, ig_attempts, ig_container_id' },
];
const STUCK_MIN = 20;

class IgError extends Error {
  constructor(err, status) {
    super(err?.message ?? `Instagram ${status}`);
    this.ig = err ?? null;
    this.status = status;
  }
}

/** Llamada a la API de Instagram. Lanza IgError con el error de Instagram. */
export async function graph(fetchImpl, path, { token, method = 'GET', params = {} } = {}) {
  const url = new URL(path.startsWith('http') ? path : `${IG_GRAPH}${path}`);
  const body = new URLSearchParams({ ...params, access_token: token });
  let res;
  if (method === 'GET') {
    url.search = body.toString();
    res = await fetchImpl(url, { method });
  } else {
    res = await fetchImpl(url, { method, body });
  }
  let j = {};
  try { j = await res.json(); } catch { /* vacío */ }
  if (!res.ok || j.error) throw new IgError(j.error, res.status);
  return j;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera a que Instagram procese el vídeo. Devuelve el estado final (FINISHED, PUBLISHED, ERROR, EXPIRED). */
export async function waitContainer(fetchImpl, id, token, { everyMs = 5000, maxMs = 10 * 60000, wait = sleep } = {}) {
  const t0 = Date.now();
  for (;;) {
    const j = await graph(fetchImpl, `/${id}`, { token, params: { fields: 'status_code,status' } });
    const s = j.status_code ?? 'IN_PROGRESS';
    if (s !== 'IN_PROGRESS') return { status: s, detail: j.status ?? null };
    if (Date.now() - t0 > maxMs) return { status: 'TIMEOUT', detail: null };
    await wait(everyMs);
  }
}

/** Sube un vídeo: contenedor (reel de prueba) → espera → publicar. */
export async function publishReel(fetchImpl, { token, videoUrl, caption, previousContainer = null, wait }) {
  // Un intento anterior pudo publicarse aunque no nos llegara la respuesta: no duplicar.
  if (previousContainer) {
    try {
      const prev = await graph(fetchImpl, `/${previousContainer}`, { token, params: { fields: 'status_code' } });
      if (prev.status_code === 'PUBLISHED') return { already: true, containerId: previousContainer, mediaId: null, permalink: null };
    } catch { /* caducado: se hace otro */ }
  }
  const c = await graph(fetchImpl, '/me/media', { token, method: 'POST', params: reelContainerParams({ videoUrl, caption }) });
  const st = await waitContainer(fetchImpl, c.id, token, { wait });
  if (st.status === 'PUBLISHED') return { already: true, containerId: c.id, mediaId: null, permalink: null };
  if (st.status !== 'FINISHED') throw new IgError({ message: `Instagram no ha podido procesar el vídeo (${st.status}${st.detail ? `: ${st.detail}` : ''})` }, 0);
  const pub = await graph(fetchImpl, '/me/media_publish', { token, method: 'POST', params: { creation_id: c.id } });
  let permalink = null;
  try {
    permalink = (await graph(fetchImpl, `/${pub.id}`, { token, params: { fields: 'permalink' } })).permalink ?? null;
  } catch { /* no hace falta */ }
  return { already: false, containerId: c.id, mediaId: pub.id, permalink };
}

/** Una pasada: renueva tokens, rescata los atascados y sube lo que toca. */
export async function igPass(supabase, { secret, fetchImpl = fetch, now = new Date(), log = console.log, wait } = {}) {
  if (!secret) return { published: 0 };
  const { data: accounts, error } = await supabase
    .from('studio_instagram')
    .select('user_id, token_enc, expires_at, refreshed_at, auto_publish, status');
  if (error) { log(`[ig] cuentas: ${error.message}`); return { published: 0 }; }
  const byUser = new Map();
  for (const a of accounts ?? []) {
    let token;
    try { token = openToken(a.token_enc, secret); } catch { log(`[ig] no se puede abrir el token de ${a.user_id}`); continue; }
    if (a.status === 'ok' && shouldRefresh({ expiresAt: a.expires_at, refreshedAt: a.refreshed_at, now })) {
      try {
        const r = await graph(fetchImpl, 'https://graph.instagram.com/refresh_access_token', { token, params: { grant_type: 'ig_refresh_token' } });
        token = r.access_token;
        await supabase.from('studio_instagram').update({
          token_enc: sealToken(token, secret),
          expires_at: new Date(now.getTime() + (Number(r.expires_in) || 60 * 86400) * 1000).toISOString(),
          refreshed_at: now.toISOString(),
          updated_at: now.toISOString(),
        }).eq('user_id', a.user_id);
        log(`[ig] token renovado (${a.user_id})`);
      } catch (e) {
        log(`[ig] renovar token ${a.user_id}: ${e.message}`);
        if (e.ig?.code === 190) {
          await supabase.from('studio_instagram').update({ status: 'error', last_error: igErrorText(e.ig), updated_at: now.toISOString() }).eq('user_id', a.user_id);
          continue;
        }
      }
    }
    if (a.status === 'ok' && a.auto_publish) byUser.set(a.user_id, token);
  }
  if (!byUser.size) return { published: 0 };

  const nowIso = now.toISOString();
  const lateIso = new Date(now.getTime() - IG_LATE_MAX_MIN * 60000).toISOString();
  const stuckIso = new Date(now.getTime() - STUCK_MIN * 60000).toISOString();
  let published = 0;
  for (const { table, cols } of TABLES) {
    // Atascados (el worker se cayó a mitad): otra vez a la cola; el intento comprueba si ya se publicó.
    await supabase.from(table).update({ ig_status: 'retry', ig_retry_at: nowIso })
      .eq('ig_status', 'publishing').lt('ig_retry_at', stuckIso);

    const base = () => supabase.from(table).select(cols).eq('status', 'scheduled').lte('scheduled_for', nowIso)
      .in('user_id', [...byUser.keys()]).order('scheduled_for', { ascending: true }).limit(20);
    // Los que tocan ahora (sin pasarse de IG_LATE_MAX_MIN) y los reintentos que ya tocan.
    const [fresh, retry] = await Promise.all([
      base().is('ig_status', null).gte('scheduled_for', lateIso),
      base().eq('ig_status', 'retry').lte('ig_retry_at', nowIso),
    ]);
    if (fresh.error || retry.error) { log(`[ig] ${table}: ${(fresh.error ?? retry.error).message}`); continue; }
    const due = [...(fresh.data ?? []), ...(retry.data ?? [])];

    for (const row of due) {
      if (table === 'studio_variants' && !autoPublishable(row.params)) continue; // audio en tendencia: a mano
      // Reservarlo (si otro proceso ya lo cogió, no hace nada).
      const { data: claimed } = await supabase.from(table)
        .update({ ig_status: 'publishing', ig_retry_at: nowIso, ig_attempts: (row.ig_attempts ?? 0) + 1 })
        .eq('id', row.id).eq('status', 'scheduled').eq('ig_attempts', row.ig_attempts ?? 0)
        .select('id');
      if (!claimed?.length) continue;
      const attempt = (row.ig_attempts ?? 0) + 1;
      try {
        if (!row.output_path) throw new IgError({ message: 'El vídeo no tiene archivo.' }, 0);
        const caption = buildCaption(row.caption ?? '', row.hashtags ?? []);
        const { data: signed, error: se } = await supabase.storage.from(BUCKET).createSignedUrl(row.output_path, 3 * 3600);
        if (se || !signed?.signedUrl) throw new IgError({ message: 'No se ha podido preparar el vídeo para Instagram.' }, 0);
        const r = await publishReel(fetchImpl, { token: byUser.get(row.user_id), videoUrl: signed.signedUrl, caption, previousContainer: row.ig_container_id, wait });
        await supabase.from(table).update({
          status: 'published', ig_status: 'published', ig_container_id: r.containerId, ig_media_id: r.mediaId,
          ig_permalink: r.permalink, ig_error: null, published_at: new Date().toISOString(),
        }).eq('id', row.id);
        published++;
        log(`[ig] ${table} ${row.id} subido como reel de prueba${r.already ? ' (ya estaba)' : ''}`);
      } catch (e) {
        const fatal = e.ig?.code === 190 || e.ig?.code === 10 || e.ig?.code === 200;
        const last = fatal || attempt >= IG_MAX_ATTEMPTS;
        const limit = e.ig?.code === 4 || e.ig?.code === 9 || e.ig?.error_subcode === 2207042;
        const delay = limit ? 60 : retryDelayMin(attempt);
        await supabase.from(table).update({
          ig_status: last && !limit ? 'failed' : 'retry',
          ig_retry_at: new Date(Date.now() + delay * 60000).toISOString(),
          ig_error: e.ig ? igErrorText(e.ig) : String(e.message).slice(0, 300),
        }).eq('id', row.id);
        if (fatal) {
          await supabase.from('studio_instagram').update({ status: 'error', last_error: igErrorText(e.ig), updated_at: new Date().toISOString() }).eq('user_id', row.user_id);
          byUser.delete(row.user_id);
        }
        log(`[ig] ${table} ${row.id} intento ${attempt}: ${e.message}`);
      }
    }
  }
  return { published };
}

/** Bucle: una pasada por minuto mientras el worker esté en marcha. */
export async function igLoop(supabase, { secret, isStopping, everyMs = 60000 }) {
  if (!secret) { console.log('[ig] sin STUDIO_TOKEN_KEY: no se sube nada a Instagram'); return; }
  console.log('[ig] subida a Instagram en marcha (reels de prueba)');
  while (!isStopping()) {
    try { await igPass(supabase, { secret }); } catch (e) { console.error('[ig]', e?.message ?? e); }
    for (let t = 0; t < everyMs && !isStopping(); t += 1000) await sleep(1000);
  }
}
