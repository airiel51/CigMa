import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { db, type DailyLog, type QuitApproach, type TriggerType, type UserProfile } from '../db';
import { generateQuitPlan } from './planGenerator';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: { persistSession: true, autoRefreshToken: true }
    })
  : null;

export interface FullSyncResult {
  error: string | null;
  summary?: string;
}

export async function syncProfileToSupabase(profile: UserProfile): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase not configured (.env missing)' };
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { error: 'Sign in first to sync' };

  const { error } = await supabase.from('profiles').upsert({
    user_id: userData.user.id,
    name: profile.name,
    cigarettes_per_day: profile.cigarettesPerDay,
    years_smoked: profile.yearsSmoked,
    price_per_pack: profile.pricePerPack,
    currency: profile.currency,
    triggers: profile.triggers,
    why_quitting: profile.whyQuitting,
    approach: profile.approach,
    quit_date: profile.quitDate,
    stats_token: profile.statsToken,
    updated_at: new Date().toISOString()
  });

  return { error: error ? error.message : null };
}

/**
 * Bidirectional sync: pushes local profile + recent logs, and pulls remote profile/daily logs when newer.
 * Gracefully skips optional `daily_logs` table if the user hasn't run the additive SQL migration yet.
 */
export async function syncAccountDataBidirectional(localProfile: UserProfile): Promise<FullSyncResult> {
  if (!supabase) return { error: 'Supabase not configured (.env missing)' };
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return { error: 'Sign in first to sync' };

  const pushRes = await syncProfileToSupabase(localProfile);
  if (pushRes.error) return { error: pushRes.error };

  let syncedDailyCount = 0;

  // Attempt optional daily_logs bidirectional sync (table is additive in schema.sql)
  try {
    const localLogs = await db.dailyLogs.toArray();
    if (localLogs.length > 0) {
      const payload = localLogs.slice(-90).map((l) => ({
        user_id: userId,
        log_date: l.date,
        smoked: l.smoked,
        count: l.count,
        updated_at: l.updatedAt
      }));
      const { error: upErr } = await supabase
        .from('daily_logs')
        .upsert(payload, { onConflict: 'user_id,log_date' });
      if (!upErr) {
        syncedDailyCount = payload.length;
      }
    }

    const { data: remoteLogs, error: fetchErr } = await supabase
      .from('daily_logs')
      .select('log_date, smoked, count, updated_at')
      .eq('user_id', userId)
      .order('log_date', { ascending: false })
      .limit(90);

    if (!fetchErr && remoteLogs?.length) {
      const localMap = new Map((await db.dailyLogs.toArray()).map((l) => [l.date, l]));
      const toPut: DailyLog[] = [];
      for (const r of remoteLogs) {
        const existing = localMap.get(r.log_date);
        const remoteTs = Date.parse(r.updated_at || '');
        const localTs = existing ? Date.parse(existing.updatedAt || '') : 0;
        if (!existing || (Number.isFinite(remoteTs) && remoteTs > localTs)) {
          toPut.push({
            date: r.log_date,
            smoked: Boolean(r.smoked),
            count: Math.max(0, Math.min(200, Math.floor(Number(r.count || 0)))),
            updatedAt: r.updated_at || new Date().toISOString()
          });
        }
      }
      if (toPut.length) {
        await db.dailyLogs.bulkPut(toPut);
      }
    }
  } catch {
    // Optional daily_logs table not present yet; profile sync still succeeded.
  }

  return {
    error: null,
    summary: syncedDailyCount > 0 ? `Synced profile and ${syncedDailyCount} daily logs` : 'Profile synced to cloud'
  };
}

/**
 * Pulls an existing remote profile on sign-in so a user signing into a second device gets their plan.
 */
export async function pullProfileFromSupabase(localProfile: UserProfile): Promise<{ restored: boolean; error: string | null }> {
  if (!supabase) return { restored: false, error: null };
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return { restored: false, error: null };

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) return { restored: false, error: error ? error.message : null };

  const nextProfile: UserProfile = {
    ...localProfile,
    name: data.name || localProfile.name,
    cigarettesPerDay: Number(data.cigarettes_per_day) || localProfile.cigarettesPerDay,
    yearsSmoked: Number(data.years_smoked) ?? localProfile.yearsSmoked,
    pricePerPack: Number(data.price_per_pack) || localProfile.pricePerPack,
    currency: data.currency || localProfile.currency,
    triggers: (Array.isArray(data.triggers) && data.triggers.length ? data.triggers : localProfile.triggers) as TriggerType[],
    whyQuitting: data.why_quitting ?? localProfile.whyQuitting,
    approach: (data.approach || localProfile.approach) as QuitApproach,
    quitDate: data.quit_date || localProfile.quitDate,
    statsToken: data.stats_token || localProfile.statsToken
  };

  const phases = generateQuitPlan(nextProfile.quitDate, nextProfile.approach, nextProfile.cigarettesPerDay);
  await db.transaction('rw', [db.profile, db.planPhases], async () => {
    await db.profile.put(nextProfile);
    await db.planPhases.clear();
    await db.planPhases.bulkAdd(phases);
  });

  return { restored: true, error: null };
}
