import type { DailyLog, SmokeEvent, TriggerType, UserProfile } from '../db';
import { addLocalDays, diffLocalDays, isoToLocalDateKey, toLocalDateKey } from './dates';

export interface QuitStats {
  phase: 'tapering' | 'smoke_free';
  elapsedMs: number;
  daysUntilQuit: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  cigarettesAvoided: number;
  cigarettesSmokedLogged: number;
  moneySaved: number;
  lifeRegainedHours: number;
  cleanDayStreak: number;
  totalCleanDays: number;
  nextMilestone: { label: string; targetDays: number; progressPct: number };
}

export interface DangerZoneReport {
  hours: number[];
  windows: { startHour: number; label: string; count: number }[];
  peakWindow: string | null;
  topTrigger: TriggerType | 'other' | null;
  triggerBreakdown: { trigger: TriggerType | 'other'; count: number; pct: number }[];
  totalSignals: number;
}

export const MILESTONES = [
  { id: '24h', label: '24 Hours Free', targetDays: 1, description: 'Carbon monoxide has cleared from your blood.' },
  { id: '72h', label: '72 Hours Free', targetDays: 3, description: 'Nicotine is out of your body and bronchial tubes begin to relax.' },
  { id: '1w', label: '1 Week Free', targetDays: 7, description: 'Acute withdrawal eases and taste and smell sharpen.' },
  { id: '2w', label: '2 Weeks Free', targetDays: 14, description: 'Circulation improves and walking feels lighter.' },
  { id: '1m', label: '1 Month Free', targetDays: 30, description: 'Lung cilia recover, clearing mucus and morning cough.' },
  { id: '100d', label: '100 Days Free', targetDays: 100, description: 'Smoke-free routines are now your default.' },
  { id: '1y', label: '1 Year Free', targetDays: 365, description: 'Excess risk of coronary heart disease is cut in half.' }
] as const;

export const HEALTH_TIMELINE = [
  { label: '20 minutes', hours: 0.33, benefit: 'Heart rate and blood pressure begin to settle.' },
  { label: '12 hours', hours: 12, benefit: 'Carbon monoxide levels in blood return to normal.' },
  { label: '48 hours', hours: 48, benefit: 'Nerve endings start regrowing; smell and taste brighten.' },
  { label: '72 hours', hours: 72, benefit: 'Nicotine leaves your system; breathing passages open.' },
  { label: '2 weeks', hours: 336, benefit: 'Circulation strengthens and lung function rises.' },
  { label: '1 month', hours: 720, benefit: 'Lung cilia recover, helping clear mucus and cut cough.' },
  { label: '3 months', hours: 2160, benefit: 'Airways move air more freely during daily effort.' },
  { label: '1 year', hours: 8760, benefit: 'Coronary heart disease risk drops by 50% compared to smoking.' }
] as const;

export function calculateQuitStats(
  profile: UserProfile,
  now = new Date(),
  dailyLogs?: DailyLog[]
): QuitStats {
  const quitMs = new Date(profile.quitDate).getTime();
  const elapsedMs = Math.max(0, now.getTime() - quitMs);
  const phase: 'tapering' | 'smoke_free' = now.getTime() < quitMs ? 'tapering' : 'smoke_free';

  const todayKey = toLocalDateKey(now);
  const quitKey = isoToLocalDateKey(profile.quitDate);
  const daysUntilQuit = Math.max(0, diffLocalDays(todayKey, quitKey));

  const totalSeconds = Math.floor(elapsedMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const baseline = Math.max(1, profile.cigarettesPerDay);
  const exactDays = elapsedMs / (1000 * 60 * 60 * 24);
  const logs = dailyLogs ?? [];

  let cigarettesSmokedLogged = 0;
  let taperAvoided = 0;
  let postQuitSmoked = 0;

  for (const log of logs) {
    const smokedCount = log.smoked ? Math.max(0, Math.floor(log.count)) : 0;
    cigarettesSmokedLogged += smokedCount;
    if (log.date < quitKey) {
      // Credit real taper reductions below baseline before Quit Day.
      if (smokedCount < baseline) {
        taperAvoided += baseline - smokedCount;
      }
    } else {
      postQuitSmoked += smokedCount;
    }
  }

  const rawPostQuitAvoided = Math.floor(exactDays * baseline);
  const netPostQuitAvoided = Math.max(0, rawPostQuitAvoided - postQuitSmoked);
  const cigarettesAvoided = Math.max(0, taperAvoided + netPostQuitAvoided);

  const costPerCig = profile.pricePerPack / Math.max(1, profile.cigarettesPerPack || 20);
  const moneySaved = Number((cigarettesAvoided * costPerCig).toFixed(2));
  // ~11 minutes of life regained per cigarette avoided (BMJ estimate)
  const lifeRegainedHours = Number(((cigarettesAvoided * 11) / 60).toFixed(1));

  // Compute clean-day streak from DailyLogs (allow today not yet logged by falling back to yesterday)
  const cleanDates = new Set(logs.filter((l) => !l.smoked || l.count === 0).map((l) => l.date));
  const totalCleanDays = cleanDates.size;
  let cleanDayStreak = 0;
  let cursorKey = cleanDates.has(todayKey) ? todayKey : addLocalDays(todayKey, -1);
  while (cleanDates.has(cursorKey) && cleanDayStreak < 3650) {
    cleanDayStreak += 1;
    cursorKey = addLocalDays(cursorKey, -1);
  }

  const next = MILESTONES.find((m) => exactDays < m.targetDays) ?? MILESTONES[MILESTONES.length - 1];
  const progressPct = Math.min(100, Math.round((exactDays / next.targetDays) * 100));

  return {
    phase,
    elapsedMs,
    daysUntilQuit,
    days,
    hours,
    minutes,
    seconds,
    cigarettesAvoided,
    cigarettesSmokedLogged,
    moneySaved,
    lifeRegainedHours,
    cleanDayStreak,
    totalCleanDays,
    nextMilestone: { label: next.label, targetDays: next.targetDays, progressPct }
  };
}

export function computeCravingHeatmap(
  cravingLogs: { createdAt: string; trigger: string }[],
  checkins: { createdAt: string; cravingLevel: number }[]
): { hours: number[]; topTrigger: string | null } {
  const report = computeDangerZones(cravingLogs, checkins, []);
  return { hours: report.hours, topTrigger: report.topTrigger };
}

export function computeDangerZones(
  cravingLogs: { createdAt: string; trigger: string }[],
  checkins: { createdAt: string; cravingLevel: number }[],
  smokeEvents: Pick<SmokeEvent, 'createdAt' | 'trigger'>[] = []
): DangerZoneReport {
  const hours = Array(24).fill(0) as number[];
  const triggerCounts: Record<string, number> = {};
  let totalSignals = 0;

  const recordHour = (iso: string) => {
    const h = new Date(iso).getHours();
    if (!Number.isNaN(h) && h >= 0 && h < 24) {
      hours[h] += 1;
      totalSignals += 1;
    }
  };

  for (const log of cravingLogs) {
    recordHour(log.createdAt);
    triggerCounts[log.trigger] = (triggerCounts[log.trigger] || 0) + 1;
  }
  for (const ev of smokeEvents) {
    recordHour(ev.createdAt);
    triggerCounts[ev.trigger] = (triggerCounts[ev.trigger] || 0) + 1;
  }
  for (const c of checkins) {
    if (c.cravingLevel >= 5) {
      recordHour(c.createdAt);
    }
  }

  const windows: { startHour: number; label: string; count: number }[] = [];
  let peakCount = 0;
  let peakWindow: string | null = null;

  for (let h = 0; h < 24; h += 2) {
    const count = hours[h] + hours[h + 1];
    const startLabel = `${String(h).padStart(2, '0')}:00`;
    const endLabel = `${String((h + 2) % 24).padStart(2, '0')}:00`;
    windows.push({ startHour: h, label: `${startLabel} – ${endLabel}`, count });
    if (count > peakCount) {
      peakCount = count;
      peakWindow = `${startLabel} – ${endLabel}`;
    }
  }

  const totalTriggers = Object.values(triggerCounts).reduce((a, b) => a + b, 0);
  const triggerBreakdown = Object.entries(triggerCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([trigger, count]) => ({
      trigger: trigger as TriggerType | 'other',
      count,
      pct: totalTriggers > 0 ? Math.round((count / totalTriggers) * 100) : 0
    }));

  return {
    hours,
    windows,
    peakWindow,
    topTrigger: triggerBreakdown[0]?.trigger ?? null,
    triggerBreakdown,
    totalSignals
  };
}

export function formatRemainingHours(remainingHours: number): string {
  if (remainingHours <= 0) return 'Reached';
  if (remainingHours < 1) return `${Math.max(1, Math.round(remainingHours * 60))}m left`;
  if (remainingHours < 48) return `${Math.ceil(remainingHours)}h left`;
  return `${Math.ceil(remainingHours / 24)}d left`;
}

export function updateAppBadge(count: number): void {
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (typeof nav.setAppBadge === 'function') {
    if (count > 0) nav.setAppBadge(count).catch(() => {});
    else if (typeof nav.clearAppBadge === 'function') nav.clearAppBadge().catch(() => {});
  }
}
