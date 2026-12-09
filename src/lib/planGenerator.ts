import type { PlanPhase, PlannerTask, QuitApproach, QuitStage, TriggerType } from '../db';

function addDays(base: Date, days: number): string {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Generates a strict weekly halving taper plan from today until quitDateIso.
 * Week 1 = floor(baseline / 2), Week 2 = floor(week1 / 2), and so on until 0 on Quit Day.
 */
export function generateQuitPlan(
  quitDateIso: string,
  approach: QuitApproach,
  cigsPerDay: number,
  startDate = new Date()
): PlanPhase[] {
  const start = new Date(startDate.toISOString().slice(0, 10) + 'T00:00:00');
  const quit = new Date(quitDateIso.slice(0, 10) + 'T00:00:00');
  const totalDays = Math.max(0, Math.round((quit.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  const phases: PlanPhase[] = [];

  if (approach !== 'cold_turkey' && totalDays >= 2) {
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
        startDate: addDays(start, startOffset),
        endDate: addDays(start, endOffset),
        dailyCigaretteLimit: limit,
        focus,
        notes: ''
      });

      limit = limit <= 1 ? 0 : Math.max(1, Math.floor(limit / 2));
      if (limit === 0) break;
    }
  }

  // Quit Day & Smoke-Free Phases (strict 0/day)
  phases.push(
    {
      stage: 'quit_day',
      title: 'Quit Day · 0/day',
      startDate: addDays(quit, 0),
      endDate: addDays(quit, 0),
      dailyCigaretteLimit: 0,
      focus: 'Zero cigarettes today. Use the 10-minute delay timer and 4-7-8 breathing whenever an urge hits.',
      notes: ''
    },
    {
      stage: 'first_week',
      title: 'First Smoke-Free Week',
      startDate: addDays(quit, 1),
      endDate: addDays(quit, 7),
      dailyCigaretteLimit: 0,
      focus: 'Nicotine clears in 72 hours. Stick to your trigger replacements and log every clean day.',
      notes: ''
    },
    {
      stage: 'first_month',
      title: 'First Month Free',
      startDate: addDays(quit, 8),
      endDate: addDays(quit, 30),
      dailyCigaretteLimit: 0,
      focus: 'Keep daily routines anchored. Guard against "just one" urges during stress or social events.',
      notes: ''
    },
    {
      stage: 'staying_free',
      title: 'Staying Free',
      startDate: addDays(quit, 31),
      endDate: addDays(quit, 365),
      dailyCigaretteLimit: 0,
      focus: 'Maintain zero cigarettes and track your long-term health and RM savings.',
      notes: ''
    }
  );

  return phases;
}

export function getTodayPhase(phases: PlanPhase[], todayStr = new Date().toISOString().slice(0, 10)): PlanPhase | null {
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
}

/**
 * Generates a day-by-day linear cutdown schedule from startDate to quitDateIso (0 on Quit Day).
 */
export function generateDailyCutdownPlan(
  quitDateIso: string,
  cigsPerDay: number,
  startDate = new Date(),
  customLimits?: Record<string, number>
): DailyCutdownDay[] {
  const baseline = Math.max(0, Math.round(cigsPerDay));
  const todayStr = startDate.toISOString().slice(0, 10);
  const start = new Date(todayStr + 'T00:00:00Z');
  const quitStr = quitDateIso.slice(0, 10);
  const quit = new Date(quitStr + 'T00:00:00Z');
  const totalDays = Math.max(0, Math.round((quit.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

  if (totalDays === 0) {
    const limit = customLimits?.[quitStr] ?? 0;
    return [
      {
        dayNumber: 1,
        date: quitStr,
        limit,
        cutFromBaseline: Math.max(0, baseline - limit),
        cutFromYesterday: Math.max(0, baseline - limit),
        isQuitDay: true,
        isToday: quitStr === todayStr
      }
    ];
  }

  const days: DailyCutdownDay[] = [];
  let prevLimit = baseline;
  for (let d = 0; d <= totalDays; d++) {
    const dt = new Date(start);
    dt.setUTCDate(dt.getUTCDate() + d);
    const date = dt.toISOString().slice(0, 10);
    const isQuitDay = d === totalDays;
    const defaultLimit = isQuitDay ? 0 : Math.max(0, Math.round((baseline * (totalDays - d)) / totalDays));
    const limit = customLimits?.[date] !== undefined ? Math.max(0, Math.round(customLimits[date])) : defaultLimit;
    const cutFromYesterday = Math.max(0, prevLimit - limit);
    days.push({
      dayNumber: d + 1,
      date,
      limit,
      cutFromBaseline: Math.max(0, baseline - limit),
      cutFromYesterday,
      isQuitDay,
      isToday: date === todayStr
    });
    prevLimit = limit;
  }
  return days;
}

export const TRIGGER_SUGGESTIONS: Record<TriggerType, { timeSlot: PlannerTask['timeSlot']; timeLabel: string; title: string }> = {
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
  for (const tr of triggers) {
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
    title: 'Record today’s cigarette count before midnight',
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
