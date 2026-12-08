import type { PlanPhase, PlannerTask, QuitApproach, QuitStage, TriggerType } from '../db';

function addDays(base: Date, days: number): string {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function generateQuitPlan(quitDateIso: string, approach: QuitApproach, cigsPerDay: number): PlanPhase[] {
  const quit = new Date(quitDateIso);
  const isGradual = approach === 'gradual';

  return [
    {
      stage: 'prepare',
      title: 'Prepare',
      startDate: addDays(quit, -7),
      endDate: addDays(quit, -1),
      dailyCigaretteLimit: isGradual ? Math.max(2, Math.round(cigsPerDay * 0.6)) : null,
      focus: isGradual
        ? 'Gently delay your first cigarette by 30 minutes and practice one replacement habit.'
        : 'Clear ashtrays, stock calming tea or mints, and tell one supportive person.',
      notes: ''
    },
    {
      stage: 'quit_day',
      title: 'Quit Day',
      startDate: addDays(quit, 0),
      endDate: addDays(quit, 0),
      dailyCigaretteLimit: isGradual ? Math.max(1, Math.round(cigsPerDay * 0.25)) : 0,
      focus: 'Keep today light. Drink plenty of water, take short walks, and use SOS whenever a wave hits.',
      notes: ''
    },
    {
      stage: 'first_week',
      title: 'First Week',
      startDate: addDays(quit, 1),
      endDate: addDays(quit, 7),
      dailyCigaretteLimit: 0,
      focus: 'Physical nicotine leaves your body in 72 hours. Celebrate every morning you wake up free.',
      notes: ''
    },
    {
      stage: 'first_month',
      title: 'First Month',
      startDate: addDays(quit, 8),
      endDate: addDays(quit, 30),
      dailyCigaretteLimit: 0,
      focus: 'Rewire daily routines around your main triggers. Notice deeper breaths and better sleep.',
      notes: ''
    },
    {
      stage: 'staying_free',
      title: 'Staying Free',
      startDate: addDays(quit, 31),
      endDate: addDays(quit, 365),
      dailyCigaretteLimit: 0,
      focus: 'Guard against "just one" moments and enjoy the energy, savings, and calm you built.',
      notes: ''
    }
  ];
}

export const TRIGGER_SUGGESTIONS: Record<TriggerType, { timeSlot: PlannerTask['timeSlot']; timeLabel: string; title: string }> = {
  coffee: { timeSlot: 'morning', timeLabel: '08:00', title: '5-minute walk or stretch after coffee' },
  stress: { timeSlot: 'midday', timeLabel: '12:30', title: '3 slow box-breathing rounds when tension rises' },
  after_meals: { timeSlot: 'midday', timeLabel: '13:30', title: 'Brush teeth or chew mint gum right after eating' },
  boredom: { timeSlot: 'afternoon', timeLabel: '15:30', title: 'Drink a cold glass of water and change rooms' },
  social: { timeSlot: 'evening', timeLabel: '18:30', title: 'Hold a sparkling water and step outside for fresh air only' },
  alcohol: { timeSlot: 'evening', timeLabel: '20:00', title: 'Swap first drink for a mocktail or herbal tea' }
};

export function generateDailyTasks(dateStr: string, triggers: TriggerType[]): PlannerTask[] {
  const tasks: PlannerTask[] = [
    {
      date: dateStr,
      timeSlot: 'morning',
      timeLabel: '07:30',
      title: 'Deep breath & full glass of water on waking',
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
    title: 'Evening wind-down: log one win from today',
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
