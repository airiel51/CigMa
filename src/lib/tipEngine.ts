import tipsData from '../data/tips.json';
import type { MoodCheckin, QuitStage, TipCategory, TipState } from '../db';

export interface Tip {
  id: string;
  category: TipCategory;
  title: string;
  body: string;
  stages: QuitStage[];
  timeOfDay: ('morning' | 'afternoon' | 'evening' | 'any')[];
  moods: ('high_craving' | 'stressed' | 'calm' | 'any')[];
}

export const TIPS_LIBRARY: Tip[] = tipsData as Tip[];

export function getTimeOfDay(date = new Date()): 'morning' | 'afternoon' | 'evening' {
  const hour = date.getHours();
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

export function pickNextTip(params: {
  shownIds: string[];
  stage: QuitStage;
  timeOfDay: 'morning' | 'afternoon' | 'evening';
  latestCheckin?: MoodCheckin | null;
  library?: Tip[];
}): { tip: Tip; nextShownIds: string[] } {
  const library = params.library ?? TIPS_LIBRARY;
  const shownSet = new Set(params.shownIds);
  let candidates = library.filter((t) => !shownSet.has(t.id));
  let resetShown = false;

  if (candidates.length === 0) {
    candidates = [...library];
    resetShown = true;
  }

  const moodTag =
    params.latestCheckin && params.latestCheckin.cravingLevel >= 7
      ? 'high_craving'
      : params.latestCheckin && (params.latestCheckin.mood === 'anxious' || params.latestCheckin.mood === 'irritable')
        ? 'stressed'
        : 'calm';

  let bestScore = -1;
  let bestPool: Tip[] = [];

  for (const tip of candidates) {
    let score = 0;
    if (tip.stages.includes(params.stage)) score += 3;
    if (tip.timeOfDay.includes(params.timeOfDay) || tip.timeOfDay.includes('any')) score += 2;
    if (tip.moods.includes(moodTag) || tip.moods.includes('any')) score += 2;
    if (moodTag === 'high_craving' && tip.category === 'craving') score += 3;

    if (score > bestScore) {
      bestScore = score;
      bestPool = [tip];
    } else if (score === bestScore) {
      bestPool.push(tip);
    }
  }

  const chosen = bestPool[Math.floor(Math.random() * bestPool.length)] ?? candidates[0];
  const nextShownIds = resetShown ? [chosen.id] : [...params.shownIds, chosen.id];
  return { tip: chosen, nextShownIds };
}

export function getTipById(id: string | null): Tip {
  return TIPS_LIBRARY.find((t) => t.id === id) ?? TIPS_LIBRARY[0];
}

export function createInitialTipState(): TipState {
  return {
    id: 'state',
    shownIds: [],
    favoriteIds: [],
    savedIds: [],
    currentTipId: null,
    lastRotatedAt: 0
  };
}
