import { describe, expect, it } from 'vitest';
import { TIPS_LIBRARY, pickNextTip } from '../tipEngine';
import { generateDailyCutdownPlan, generateDailyTasks, generateQuitPlan } from '../planGenerator';
import { calculateQuitStats, computeDangerZones, formatRemainingHours } from '../stats';
import { addLocalDays, diffLocalDays, toLocalDateKey } from '../dates';
import { buildOfflineCoachReply } from '../cbtCoach';
import { buildScriptableWidgetCode, buildWidgetSnapshot, getDashboardLogUrl, getSosUrl } from '../widgetSync';
import type { DailyLog, UserProfile } from '../../db';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'me',
    name: 'Airiel',
    cigarettesPerDay: 20,
    yearsSmoked: 5,
    pricePerPack: 18,
    cigarettesPerPack: 20,
    currency: 'RM',
    triggers: ['coffee', 'stress'],
    whyQuitting: 'To breathe clearly and save money.',
    approach: 'gradual',
    quitDate: '2026-12-01T00:00:00',
    theme: 'system',
    statsToken: '0123456789abcdef0123456789abcdef',
    onboardingComplete: true,
    createdAt: '2026-11-20T00:00:00.000Z',
    ...overrides
  };
}

describe('CigMa core logic', () => {
  it('uses local calendar dates consistently across arithmetic helpers', () => {
    const dt = new Date(2026, 11, 13, 0, 30, 0); // 00:30 local time
    expect(toLocalDateKey(dt)).toBe('2026-12-13');
    expect(addLocalDays('2026-12-13', 7)).toBe('2026-12-20');
    expect(diffLocalDays('2026-12-01', '2026-12-11')).toBe(10);
  });

  it('loads 200+ tips and rotates without repeats until exhausted', () => {
    expect(TIPS_LIBRARY.length).toBeGreaterThanOrEqual(200);
    const sample = TIPS_LIBRARY.slice(0, 5);
    let shown: string[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < sample.length; i++) {
      const { tip, nextShownIds } = pickNextTip({
        shownIds: shown,
        stage: 'first_week',
        timeOfDay: 'morning',
        library: sample
      });
      expect(seen.has(tip.id)).toBe(false);
      seen.add(tip.id);
      shown = nextShownIds;
    }

    const reset = pickNextTip({
      shownIds: shown,
      stage: 'first_week',
      timeOfDay: 'morning',
      library: sample
    });
    expect(reset.nextShownIds.length).toBe(1);
  });

  it('generates weekly halving taper schedule and respects cold_turkey approach', () => {
    const start = new Date(2026, 11, 1, 8, 0, 0);
    const phases = generateQuitPlan('2026-12-22T08:00:00', 'gradual', 20, start);
    expect(phases[0].dailyCigaretteLimit).toBe(10);
    expect(phases[1].dailyCigaretteLimit).toBe(5);
    expect(phases[2].dailyCigaretteLimit).toBe(2);
    expect(phases[3].stage).toBe('quit_day');
    expect(phases[3].dailyCigaretteLimit).toBe(0);

    const cold = generateDailyCutdownPlan('2026-12-05T08:00:00', 12, start, undefined, 'cold_turkey');
    expect(cold[0].limit).toBe(12);
    expect(cold[3].limit).toBe(12);
    expect(cold[4].limit).toBe(0);
    expect(cold[4].isQuitDay).toBe(true);

    const tasks = generateDailyTasks('2026-12-08', ['stress', 'coffee']);
    expect(tasks.length).toBe(4);
    expect(tasks.map((t) => t.timeLabel)).toEqual(['07:30', '08:00', '12:30', '21:30']);
  });

  it('generates day-by-day linear cutdown plan reaching 0 on Quit Day', () => {
    const start = new Date(2026, 11, 1, 8, 0, 0);
    const days = generateDailyCutdownPlan('2026-12-11T08:00:00', 10, start, undefined, 'gradual');
    expect(days.length).toBe(11);
    expect(days[0]).toMatchObject({ dayNumber: 1, date: '2026-12-01', limit: 10, isToday: true, isQuitDay: false });
    expect(days[5]).toMatchObject({ dayNumber: 6, limit: 5, cutFromBaseline: 5, cutFromYesterday: 1 });
    expect(days[10]).toMatchObject({ dayNumber: 11, date: '2026-12-11', limit: 0, isQuitDay: true });

    const sameDay = generateDailyCutdownPlan('2026-12-01T08:00:00', 10, start);
    expect(sameDay.length).toBe(1);
    expect(sameDay[0]).toMatchObject({ limit: 0, isQuitDay: true, isToday: true });
  });

  it('calculates true taper savings before Quit Day and deducts post-quit slips', () => {
    // 1. Before Quit Day: tapering from 12/day down to 6 and 4 saves 14 cigs immediately
    const taperProfile = makeProfile({
      cigarettesPerDay: 12,
      pricePerPack: 20,
      cigarettesPerPack: 20,
      quitDate: '2026-12-20T08:00:00'
    });
    const taperLogs: DailyLog[] = [
      { date: '2026-12-10', smoked: true, count: 6, updatedAt: '2026-12-10T22:00:00Z' },
      { date: '2026-12-11', smoked: true, count: 4, updatedAt: '2026-12-11T22:00:00Z' }
    ];
    const taperStats = calculateQuitStats(taperProfile, new Date(2026, 11, 12, 9, 0, 0), taperLogs);
    expect(taperStats.phase).toBe('tapering');
    expect(taperStats.daysUntilQuit).toBe(8);
    expect(taperStats.cigarettesAvoided).toBe(14);
    expect(taperStats.moneySaved).toBe(14);

    // 2. After Quit Day: 7 days * 20 = 140 avoided minus 5 slipped = 135 net avoided
    const quitProfile = makeProfile({
      cigarettesPerDay: 20,
      pricePerPack: 10,
      cigarettesPerPack: 20,
      quitDate: '2026-12-01T00:00:00'
    });
    const postLogs: DailyLog[] = [
      { date: '2026-12-03', smoked: true, count: 5, updatedAt: '2026-12-03T18:00:00Z' },
      { date: '2026-12-07', smoked: false, count: 0, updatedAt: '2026-12-07T20:00:00Z' },
      { date: '2026-12-08', smoked: false, count: 0, updatedAt: '2026-12-08T10:00:00Z' }
    ];
    const quitStats = calculateQuitStats(quitProfile, new Date(2026, 11, 8, 0, 0, 0), postLogs);
    expect(quitStats.phase).toBe('smoke_free');
    expect(quitStats.days).toBe(7);
    expect(quitStats.cigarettesAvoided).toBe(135);
    expect(quitStats.moneySaved).toBe(67.5);
    expect(quitStats.cleanDayStreak).toBe(2);
    expect(quitStats.nextMilestone.label).toBe('2 Weeks Free');
  });

  it('computes danger zone windows and trigger percentages accurately', () => {
    const d1 = new Date(2026, 11, 10, 13, 15, 0).toISOString();
    const d2 = new Date(2026, 11, 11, 13, 45, 0).toISOString();
    const d3 = new Date(2026, 11, 11, 8, 30, 0).toISOString();

    const report = computeDangerZones(
      [{ createdAt: d1, trigger: 'after_meals' }],
      [{ createdAt: d2, cravingLevel: 8 }],
      [
        { createdAt: d2, trigger: 'after_meals' },
        { createdAt: d3, trigger: 'coffee' }
      ]
    );
    expect(report.peakWindow).toBe('12:00 – 14:00');
    expect(report.topTrigger).toBe('after_meals');
    expect(report.triggerBreakdown[0]).toMatchObject({ trigger: 'after_meals', count: 2, pct: 67 });
    expect(formatRemainingHours(0.5)).toBe('30m left');
    expect(formatRemainingHours(14)).toBe('14h left');
    expect(formatRemainingHours(72)).toBe('3d left');
  });

  it('delivers multi-turn offline CBT responses and crisis detection', () => {
    const profile = makeProfile();
    const tape = buildOfflineCoachReply('Play the tape forward', { profile });
    expect(tape.isCrisis).toBe(false);
    expect(tape.text).toContain('15 minutes');
    expect(tape.followUps.length).toBeGreaterThan(0);

    const coffee = buildOfflineCoachReply('I crave a smoke with my morning coffee', { profile });
    expect(coffee.text.toLowerCase()).toContain('caffeine');

    const crisis = buildOfflineCoachReply('I want to hurt myself', { profile });
    expect(crisis.isCrisis).toBe(true);
    expect(crisis.text).toContain('Befrienders');
  });

  it('builds local-date widget snapshot and Small+Medium Scriptable script', () => {
    const profile = makeProfile({
      cigarettesPerDay: 10,
      quitDate: '2026-12-20T08:00:00'
    });
    const now = new Date(2026, 11, 10, 10, 0, 0);
    const snap = buildWidgetSnapshot(
      profile,
      { date: '2026-12-10', smoked: true, count: 3, updatedAt: now.toISOString() },
      now
    );
    expect(snap.logDate).toBe('2026-12-10');
    expect(snap.smokedToday).toBe(3);
    expect(snap.todayLimit).toBe(10);

    const stale = buildWidgetSnapshot(
      profile,
      { date: '2026-12-09', smoked: true, count: 5, updatedAt: now.toISOString() },
      now
    );
    expect(stale.smokedToday).toBe(0);

    const url = getDashboardLogUrl('https://airiel51.github.io', '/CigMa/');
    const sosUrl = getSosUrl('https://airiel51.github.io', '/CigMa/');
    expect(url).toBe('https://airiel51.github.io/CigMa/?log=today');
    expect(sosUrl).toBe('https://airiel51.github.io/CigMa/sos.html');

    const code = buildScriptableWidgetCode({
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'anon_key',
      statsToken: profile.statsToken,
      appUrl: url,
      sosUrl
    });
    expect(code).toContain('config.widgetFamily === "medium"');
    expect(code).toContain('SOS_URL');
    expect(code).toContain('todayLocalIso()');
    expect(code).toContain('rpc/get_widget_stats');
  });
});
