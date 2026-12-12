import type { PlanPhase, PlannerTask, QuitApproach, QuitStage, TriggerType } from '../db';
import { addLocalDays, diffLocalDays, isoToLocalDateKey, toLocalDateKey } from './dates';

/**
 * Generates phase milestones from startDate until quitDateIso and beyond.
 * Uses local calendar dates so users in non-UTC timezones stay aligned at midnight.
 */
export function generateQuitPlan(
  quitDateIso: string,
  approach: QuitApproach,
  cigsPerDay: number,
  startDate = new Date()
): PlanPhase[] {
  const startKey = toLocalDateKey(startDate);
  const quitKey = isoToLocalDateKey(quitDateIso);
  const totalDays = Math.max(0, diffLocalDays(startKey, quitKey));
  const phases: PlanPhase[] = [];

  if (approach === 'cold_turkey' && totalDays >= 1) {
    phases.push({
      stage: 'prepare',
      title: 'Prep Window',
      startDate: startKey,
      endDate: addLocalDays(quitKey, -1),
      dailyCigaretteLimit: Math.max(1, Math.round(cigsPerDay)),
      focus: 'Notice your trigger windows, stock mints or gum, and clear lighters the night before Quit Day.',
      notes: ''
    });
  } else if (approach !== 'cold_turkey' && totalDays >= 2) {
    const weeks = Math.max(1, Math.ceil(totalDays / 7));
    let limit = Math.max(1, Math.floor(cigsPerDay / 2));

    for (let w = 0; w < weeks; w++) {
      const startOffset = w * 7;
      const endOffset = Math.min(totalDays - 1, startOffset + 6);
      if (startOffset > endOffset) break;

      const focus =
        w === 0
          ? `Cut straight to half (${limit}/day max). Delay every cigarette by 10 minutes first.`
          : limit <= 1
            ? 'Final taper week: maximum 1 per day. Clear ashtrays and lighters before Quit Day.'
            : `Cut in half again (${limit}/day max). Replace your top trigger with water or a 5-minute walk.`;

      phases.push({
        stage: 'prepare',
        title: `Week ${w + 1} · Max ${limit}/day`,
        startDate: addLocalDays(startKey, startOffset),
        endDate: addLocalDays(startKey, endOffset),
        dailyCigaretteLimit: limit,
        focus,
        notes: ''
      });

      limit = limit <= 1 ? 0 : Math.max(1, Math.floor(limit / 2));
      if (limit === 0) break;
    }
  }

  // Quit Day & Smoke-Free Phases (0/day)
  phases.push(
    {
      stage: 'quit_day',
      title: 'Quit Day · 0/day',
      startDate: quitKey,
      endDate: quitKey,
      dailyCigaretteLimit: 0,
      focus: 'Zero cigarettes today. Use the 10-minute delay timer and slow breathing whenever an urge hits.',
      notes: ''
    },
    {
      stage: 'first_week',
      title: 'First Smoke-Free Week',
      startDate: addLocalDays(quitKey, 1),
      endDate: addLocalDays(quitKey, 7),
      dailyCigaretteLimit: 0,
      focus: 'Nicotine clears in 72 hours. Stick to your trigger replacements and log every clean day.',
      notes: ''
    },
    {
      stage: 'first_month',
      title: 'First Month Free',
      startDate: addLocalDays(quitKey, 8),
      endDate: addLocalDays(quitKey, 30),
      dailyCigaretteLimit: 0,
      focus: 'Keep daily routines anchored. Watch out for "just one" thoughts during stress or social nights.',
      notes: ''
    },
    {
      stage: 'staying_free',
      title: 'Staying Free',
      startDate: addLocalDays(quitKey, 31),
      endDate: addLocalDays(quitKey, 365),
      dailyCigaretteLimit: 0,
      focus: 'Protect your clean streak and put the money you saved toward something concrete.',
      notes: ''
    }
  );

  return phases;
}

export function getTodayPhase(phases: PlanPhase[], todayStr = toLocalDateKey()): PlanPhase | null {
  if (!phases.length) return null;
  const match = phases.find((p) => todayStr >= p.startDate && todayStr <= p.endDate);
  if (match) return match;
  if (todayStr < phases[0].startDate) return phases[0];
  return phases[phases.length - 1];
}

export interface DailyCutdownDay {
  dayNumber: number;
  date: string;
  limit: number;
  cutFromBaseline: number;
  cutFromYesterday: number;
  isQuitDay: boolean;
  isToday: boolean;
  isCustom: boolean;
}

/**
 * Generates a day-by-day allowance schedule from startDate to quitDateIso (0 on Quit Day).
 * Respects approach: cold_turkey holds prep baseline until 0 on Quit Day; gradual/undecided tapers linearly.
 */
export function generateDailyCutdownPlan(
  quitDateIso: string,
  cigsPerDay: number,
  startDate = new Date(),
  customLimits?: Record<string, number>,
  approach: QuitApproach = 'gradual'
): DailyCutdownDay[] {
  const baseline = Math.max(0, Math.round(cigsPerDay));
  const todayKey = toLocalDateKey(startDate);
  const quitKey = isoToLocalDateKey(quitDateIso);
  const totalDays = Math.max(0, diffLocalDays(todayKey, quitKey));

  if (totalDays === 0) {
    const isCustom = customLimits?.[quitKey] !== undefined;
    const limit = isCustom ? Math.max(0, Math.round(customLimits![quitKey])) : 0;
    return [
      {
        dayNumber: 1,
        date: quitKey,
        limit,
        cutFromBaseline: Math.max(0, baseline - limit),
        cutFromYesterday: Math.max(0, baseline - limit),
        isQuitDay: true,
        isToday: quitKey === todayKey,
        isCustom
      }
    ];
  }

  const days: DailyCutdownDay[] = [];
  let prevLimit = baseline;
  for (let d = 0; d <= totalDays; d++) {
    const date = addLocalDays(todayKey, d);
    const isQuitDay = d === totalDays;
    const defaultLimit = isQuitDay
      ? 0
      : approach === 'cold_turkey'
        ? baseline
        : Math.max(0, Math.round((baseline * (totalDays - d)) / totalDays));
    const isCustom = customLimits?.[date] !== undefined;
    const limit = isCustom ? Math.max(0, Math.round(customLimits![date])) : defaultLimit;
    const cutFromYesterday = Math.max(0, prevLimit - limit);

    days.push({
      dayNumber: d + 1,
      date,
      limit,
      cutFromBaseline: Math.max(0, baseline - limit),
      cutFromYesterday,
      isQuitDay,
      isToday: date === todayKey,
      isCustom
    });
    prevLimit = limit;
  }
  return days;
}

export const TRIGGER_SUGGESTIONS: Record<
  TriggerType,
  { timeSlot: PlannerTask['timeSlot']; timeLabel: string; title: string }
> = {
  coffee: { timeSlot: 'morning', timeLabel: '08:00', title: '5-minute walk or stretch after coffee' },
  stress: { timeSlot: 'midday', timeLabel: '12:30', title: '3 slow box-breathing rounds when tension rises' },
  after_meals: { timeSlot: 'midday', timeLabel: '13:30', title: 'Brush teeth or chew mint gum right after eating' },
  boredom: { timeSlot: 'afternoon', timeLabel: '15:30', title: 'Drink a cold glass of water and change rooms' },
  social: { timeSlot: 'evening', timeLabel: '18:30', title: 'Hold a cold drink and step away from smoke areas' },
  alcohol: { timeSlot: 'evening', timeLabel: '20:00', title: 'Swap first drink for sparkling water or herbal tea' }
};

export function generateDailyTasks(dateStr: string, triggers: TriggerType[]): PlannerTask[] {
  const tasks: PlannerTask[] = [
    {
      date: dateStr,
      timeSlot: 'morning',
      timeLabel: '07:30',
      title: 'Delay first urge by 10 minutes + full glass of water',
      completed: false,
      order: 0
    }
  ];

  let order = 1;
  const sortedTriggers = [...triggers].sort((a, b) =>
    TRIGGER_SUGGESTIONS[a].timeLabel.localeCompare(TRIGGER_SUGGESTIONS[b].timeLabel)
  );
  for (const tr of sortedTriggers) {
    const sug = TRIGGER_SUGGESTIONS[tr];
    tasks.push({
      date: dateStr,
      timeSlot: sug.timeSlot,
      timeLabel: sug.timeLabel,
      title: sug.title,
      trigger: tr,
      completed: false,
      order: order++
    });
  }

  tasks.push({
    date: dateStr,
    timeSlot: 'evening',
    timeLabel: '21:30',
    title: 'Log today’s cigarette count before midnight',
    completed: false,
    order: order++
  });

  return tasks;
}

export function getQuitStage(quitDateIso: string, now = new Date()): QuitStage {
  const diffDays = (now.getTime() - new Date(quitDateIso).getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays < 0) return 'prepare';
  if (diffDays < 1) return 'quit_day';
  if (diffDays < 7) return 'first_week';
  if (diffDays < 30) return 'first_month';
  return 'staying_free';
}
