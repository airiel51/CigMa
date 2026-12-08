import type { UserProfile } from '../db';

export interface QuitStats {
  elapsedMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  cigarettesAvoided: number;
  moneySaved: number;
  lifeRegainedHours: number;
  nextMilestone: { label: string; targetDays: number; progressPct: number };
}

export const MILESTONES = [
  { id: '24h', label: '24 Hours Free', targetDays: 1, description: 'Carbon monoxide has cleared from your blood.' },
  { id: '1w', label: '1 Week Free', targetDays: 7, description: 'Nicotine is out of your system and taste is sharpening.' },
  { id: '1m', label: '1 Month Free', targetDays: 30, description: 'Circulation and lung capacity are noticeably improving.' },
  { id: '100d', label: '100 Days Free', targetDays: 100, description: 'New calm routines are now your default.' },
  { id: '1y', label: '1 Year Free', targetDays: 365, description: 'Your risk of coronary heart disease is cut in half.' }
] as const;

export const HEALTH_TIMELINE = [
  { label: '20 minutes', hours: 0.33, benefit: 'Heart rate and blood pressure begin to drop.' },
  { label: '12 hours', hours: 12, benefit: 'Carbon monoxide levels return to normal.' },
  { label: '48 hours', hours: 48, benefit: 'Nerve endings start regrowing; smell and taste brighten.' },
  { label: '2 weeks', hours: 336, benefit: 'Walking and breathing feel easier as lung function rises.' },
  { label: '1 month', hours: 720, benefit: 'Cilia in lungs recover, clearing mucus and reducing cough.' },
  { label: '1 year', hours: 8760, benefit: 'Heart disease risk drops by 50% compared to smoking.' }
] as const;

export function calculateQuitStats(profile: UserProfile, now = new Date()): QuitStats {
  const start = new Date(profile.quitDate).getTime();
  const elapsedMs = Math.max(0, now.getTime() - start);
  const totalSeconds = Math.floor(elapsedMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const exactDays = elapsedMs / (1000 * 60 * 60 * 24);
  const cigarettesAvoided = Math.floor(exactDays * profile.cigarettesPerDay);
  const costPerCig = profile.pricePerPack / Math.max(1, profile.cigarettesPerPack || 20);
  const moneySaved = Number((cigarettesAvoided * costPerCig).toFixed(2));
  // ~11 minutes of life regained per cigarette avoided
  const lifeRegainedHours = Number(((cigarettesAvoided * 11) / 60).toFixed(1));

  const next = MILESTONES.find((m) => exactDays < m.targetDays) ?? MILESTONES[MILESTONES.length - 1];
  const progressPct = Math.min(100, Math.round((exactDays / next.targetDays) * 100));

  return {
    elapsedMs,
    days,
    hours,
    minutes,
    seconds,
    cigarettesAvoided,
    moneySaved,
    lifeRegainedHours,
    nextMilestone: { label: next.label, targetDays: next.targetDays, progressPct }
  };
}

export function computeCravingHeatmap(
  cravingLogs: { createdAt: string; trigger: string }[],
  checkins: { createdAt: string; cravingLevel: number }[]
): { hours: number[]; topTrigger: string | null } {
  const hours = Array(24).fill(0) as number[];
  const triggerCounts: Record<string, number> = {};

  for (const log of cravingLogs) {
    const h = new Date(log.createdAt).getHours();
    if (!Number.isNaN(h)) hours[h] += 1;
    triggerCounts[log.trigger] = (triggerCounts[log.trigger] || 0) + 1;
  }
  for (const c of checkins) {
    if (c.cravingLevel >= 5) {
      const h = new Date(c.createdAt).getHours();
      if (!Number.isNaN(h)) hours[h] += 1;
    }
  }

  let topTrigger: string | null = null;
  let maxCount = 0;
  for (const [k, v] of Object.entries(triggerCounts)) {
    if (v > maxCount) {
      maxCount = v;
      topTrigger = k;
    }
  }
  return { hours, topTrigger };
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
