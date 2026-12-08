import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile } from '../db';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: { persistSession: true, autoRefreshToken: true }
    })
  : null;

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
