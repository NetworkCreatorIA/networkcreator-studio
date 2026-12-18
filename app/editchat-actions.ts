'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { variantChat, animationChat, type ChatTurn } from '@/lib/ai/editchat';
import { planAnimation } from '@/lib/ai/animation';
import { applyVariantEdit, applyAnimEdit, shareStyle, shareAnimStyle, EDIT_MESSAGES_PER_DAY } from '@/lib/editchat';
import { prepareScript, MAX_WORDS } from '@/lib/animation';
import { VOICES, OWN_PREFIX } from '@/lib/voices';

export type EditKind = 'variant' | 'animation';
export type ChatMessage = { role: 'user' | 'assistant'; text: string; changes: string[] | null };
type SendResult = { ok: true; reply: string; changes: string[]; count: number } | { ok: false; error: string };

/** ¿La IA ha pedido algún cambio? (si lo pidió y no ha cambiado nada, no se puede decir «hecho»). */
const proposed = (e: object) => Object.entries(e).some(([k, v]) => k !== 'a_todas' && v !== null && v !== undefined);
const NOTHING = 'No he cambiado nada: o ya estaba así, o eso no lo puedo hacer aquí. Dímelo de otra forma (por ejemplo, qué frase quitar o qué poner) y lo intento.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITABLE_ANIM = ['ready', 'approved', 'failed'];

/** Conversación de un vídeo (lo que ya se pidió y se cambió). */
export async function loadEditChat(kind: EditKind, id: string): Promise<ChatMessage[]> {
  if (!UUID.test(id) || (kind !== 'variant' && kind !== 'animation')) return [];
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from('studio_edit_chat')
    .select('role, text, changes')
    .eq('target_kind', kind)
    .eq('target_id', id)
    .order('created_at', { ascending: true })
    .limit(60);
  return (data ?? []) as ChatMessage[];
}

/** Cómo va el vídeo que se está volviendo a montar (el chat lo mira cada pocos segundos). */
export async function editTargetStatus(kind: EditKind, id: string): Promise<{ status: string; error: string | null } | null> {
  if (!UUID.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = kind === 'variant'
    ? await supabase.from('studio_variants').select('status').eq('id', id).maybeSingle()
    : await supabase.from('studio_animations').select('status, error').eq('id', id).maybeSingle();
  if (!data) return null;
  return { status: data.status as string, error: ((data as { error?: string | null }).error ?? null) };
}

/** Un mensaje del creador → la IA decide los cambios → se vuelve a montar el vídeo. */
export async function sendEdit(input: { kind: EditKind; id: string; message: string }): Promise<SendResult> {
  try {
    const { supabase, userId } = await requireUser();
    const message = String(input.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (message.length < 2) return { ok: false, error: 'Escribe qué quieres cambiar.' };
    if (!UUID.test(input.id) || (input.kind !== 'variant' && input.kind !== 'animation')) return { ok: false, error: 'No encuentro ese vídeo.' };

    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await supabase.from('studio_edit_chat').select('id', { count: 'exact', head: true }).eq('role', 'user').gte('created_at', since);
    if ((count ?? 0) >= EDIT_MESSAGES_PER_DAY) return { ok: false, error: `Por hoy ya has pedido ${EDIT_MESSAGES_PER_DAY} cambios. Mañana más.` };

    const { data: prev } = await supabase
      .from('studio_edit_chat')
      .select('role, text')
      .eq('target_kind', input.kind)
      .eq('target_id', input.id)
      .order('created_at', { ascending: false })
      .limit(8);
    const history = ((prev ?? []) as ChatTurn[]).reverse();

    const r = input.kind === 'variant'
      ? await editVariantByChat(userId, input.id, message, history)
      : await editAnimationByChat(supabase, userId, input.id, message, history);
    if (!r.ok) return r;

    const admin = createAdminClient();
    await admin.from('studio_edit_chat').insert([
      { user_id: userId, target_kind: input.kind, target_id: input.id, role: 'user', text: message },
      { user_id: userId, target_kind: input.kind, target_id: input.id, role: 'assistant', text: r.reply, changes: r.changes.length ? r.changes : null },
    ]);
    return r;
  } catch (e) {
    console.error('sendEdit', e);
    return { ok: false, error: 'No he podido hacer el cambio. Prueba otra vez.' };
  }
}

async function editVariantByChat(userId: string, id: string, message: string, history: ChatTurn[]): Promise<SendResult> {
  const admin = createAdminClient();
  const { data: v } = await admin
    .from('studio_variants')
    .select('id, clip_id, params, status, scheduled_for, clip:studio_clips(kind, is_montage)')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!v) return { ok: false, error: 'No encuentro ese vídeo.' };
  if (v.scheduled_for) return { ok: false, error: 'Este vídeo ya está programado: quita antes la programación.' };
  if (v.status !== 'ready' && v.status !== 'failed') return { ok: false, error: 'Este vídeo aún se está montando. Espera a que esté listo.' };
  const clip = (Array.isArray(v.clip) ? v.clip[0] : v.clip) as { kind: string; is_montage: boolean | null } | null;
  const kind = clip?.kind === 'talking' ? 'talking' : 'broll';
  const params = (v.params ?? {}) as Record<string, unknown>;

  const ai = await variantChat({ kind, montage: Boolean(clip?.is_montage), params, history, message });
  const { params: next, changed } = applyVariantEdit(params, ai.edit, kind, { montage: Boolean(clip?.is_montage) });
  if (!changed.length) return { ok: true, reply: proposed(ai.edit) ? NOTHING : ai.reply, changes: [], count: 0 };

  const ids: string[] = [];
  const { data: upd } = await admin.from('studio_variants').update({ params: next, status: 'queued' })
    .eq('id', v.id).eq('user_id', userId).in('status', ['ready', 'failed']).is('scheduled_for', null).select('id');
  if (!upd?.length) return { ok: false, error: 'Este vídeo ha cambiado mientras tanto. Vuelve a mirarlo.' };
  ids.push(v.id);

  if (ai.edit.a_todas) {
    const { data: others } = await admin.from('studio_variants').select('id, params')
      .eq('user_id', userId).eq('clip_id', v.clip_id).eq('status', 'ready').is('scheduled_for', null).neq('id', v.id).limit(40);
    for (const o of others ?? []) {
      const merged = { ...shareStyle(next, (o.params ?? {}) as Record<string, unknown>), edited: true };
      const { data } = await admin.from('studio_variants').update({ params: merged, status: 'queued' })
        .eq('id', o.id).eq('user_id', userId).eq('status', 'ready').select('id');
      if (data?.length) ids.push(o.id);
    }
  }
  const { error } = await admin.from('studio_jobs').insert(ids.map((x) => ({ user_id: userId, type: 'render_variant', payload: { variant_id: x } })));
  if (error) {
    await admin.from('studio_variants').update({ status: 'ready' }).in('id', ids).eq('status', 'queued');
    return { ok: false, error: 'No se ha podido volver a montar. Prueba otra vez.' };
  }
  revalidatePath(`/proyectos/${v.clip_id}`);
  revalidatePath('/inicio');
  return { ok: true, reply: ai.reply, changes: changed, count: ids.length };
}

async function editAnimationByChat(
  supabase: Awaited<ReturnType<typeof requireUser>>['supabase'], userId: string, id: string, message: string, history: ChatTurn[],
): Promise<SendResult> {
  const admin = createAdminClient();
  const { data: an } = await admin
    .from('studio_animations')
    .select('id, parent_id, status, scheduled_for, script, voice, speed, variant, plan, topic, details')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!an) return { ok: false, error: 'No encuentro ese vídeo.' };
  if (an.scheduled_for || an.status === 'scheduled' || an.status === 'published') return { ok: false, error: 'Este vídeo ya está programado: quita antes la programación.' };
  if (!EDITABLE_ANIM.includes(an.status) || !an.script?.length) return { ok: false, error: 'Este vídeo aún se está haciendo. Espera a que esté listo.' };

  const { data: own } = await supabase.from('studio_voices').select('id, name').eq('status', 'ready');
  const voices = [
    ...(own ?? []).map((v) => ({ id: `${OWN_PREFIX}${v.id}`, label: `su propia voz · ${v.name}` })),
    ...VOICES.map((v) => ({ id: v.id, label: `${v.label}, ${v.gender}, ${v.accent}` })),
  ];
  const state = { script: an.script as string[], voice: an.voice as string, speed: Number(an.speed) || 1.05, variant: (an.variant ?? {}) as Record<string, unknown> };
  const ai = await animationChat({ ...state, voices, history, message });
  const { state: next, changed, newVoice, newPlan } = applyAnimEdit(state, ai.edit, (v) => voices.some((x) => x.id === v));
  if (!changed.length) return { ok: true, reply: proposed(ai.edit) ? NOTHING : ai.reply, changes: [], count: 0 };

  let plan = an.plan;
  if (newPlan) {
    const prepared = prepareScript(next.script.join('\n'));
    if (prepared.lines.length < 3) return { ok: true, reply: 'El guion se queda muy corto (mínimo 3 frases). Dime qué quieres que diga.', changes: [], count: 0 };
    if (prepared.words > MAX_WORDS + 40) return { ok: true, reply: `Así serían ${prepared.words} palabras, demasiado largo. Dime qué quito.`, changes: [], count: 0 };
    if (prepared.lines.join('\n') === state.script.join('\n')) return { ok: true, reply: NOTHING, changes: [], count: 0 };
    next.script = prepared.lines;
    plan = await planAnimation(prepared.lines, { topic: an.topic, details: an.details });
  }
  const { data: upd } = await admin.from('studio_animations')
    .update({
      script: next.script, voice: next.voice, speed: next.speed, variant: next.variant, plan,
      ...(newVoice ? { voiceover_id: null } : {}),
      status: 'queued', progress: 0, stage: null, error: null,
    })
    .eq('id', an.id).eq('user_id', userId).in('status', EDITABLE_ANIM).is('scheduled_for', null).select('id');
  if (!upd?.length) return { ok: false, error: 'Este vídeo ha cambiado mientras tanto. Vuelve a mirarlo.' };
  const ids = [an.id as string];

  if (ai.edit.a_todas) {
    const root = (an.parent_id ?? an.id) as string;
    const { data: group } = await admin.from('studio_animations').select('id, variant')
      .eq('user_id', userId).or(`id.eq.${root},parent_id.eq.${root}`).in('status', ['ready', 'approved']).is('scheduled_for', null).neq('id', an.id);
    for (const g of group ?? []) {
      const { data } = await admin.from('studio_animations')
        .update({ variant: shareAnimStyle(next.variant, (g.variant ?? {}) as Record<string, unknown>), status: 'queued', progress: 0, stage: null })
        .eq('id', g.id).eq('user_id', userId).in('status', ['ready', 'approved']).select('id');
      if (data?.length) ids.push(g.id as string);
    }
  }
  const { error } = await admin.from('studio_jobs').insert(ids.map((x) => ({ user_id: userId, type: 'render_animation', payload: { animation_id: x } })));
  if (error) throw error;
  revalidatePath(`/animaciones/${an.parent_id ?? an.id}`);
  return { ok: true, reply: ai.reply, changes: changed, count: ids.length };
}
