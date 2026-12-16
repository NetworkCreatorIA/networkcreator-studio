import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { nextPlan, type Action, type PaidPlan } from '@/lib/billing';
import { PLANS, type PlanId } from '@/lib/plan';
import { createAdminClient } from '@/utils/supabase/admin';

/** Aplica un evento de Hotmart a un usuario. Solo con el cliente de servicio (el trigger lo exige). */
export async function applyToUser(admin: SupabaseClient, userId: string, action: Action, plan: PaidPlan | null) {
  const { data: profile } = await admin.from('studio_profiles').select('plan').eq('user_id', userId).maybeSingle();
  const next = nextPlan(profile?.plan, action, plan);
  if (!next || next === profile?.plan) return profile?.plan ?? 'none';
  const { error } = await admin
    .from('studio_profiles')
    .upsert({ user_id: userId, plan: next, daily_limit: PLANS[next as PlanId].dailyLimit }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
  return next;
}

/**
 * Quien paga antes de registrarse: al entrar con ese email se le aplican las
 * compras pendientes. No lanza (no puede romper la página).
 */
export async function claimPendingPurchases(userId: string, email: string | undefined) {
  if (!email) return;
  try {
    const admin = createAdminClient();
    const { data: pending } = await admin
      .from('studio_billing_events')
      .select('id, action, plan')
      .ilike('email', email.trim())
      .is('applied_at', null)
      .in('action', ['grant', 'revoke'])
      .order('created_at', { ascending: true });
    for (const ev of pending ?? []) {
      await applyToUser(admin, userId, ev.action as Action, ev.plan as PaidPlan);
      await admin.from('studio_billing_events').update({ applied_at: new Date().toISOString(), user_id: userId }).eq('id', ev.id);
    }
  } catch (e) {
    console.error('claimPendingPurchases', e);
  }
}
