import { describe, expect, it } from 'vitest';
import { TIPS_LIBRARY, pickNextTip } from '../tipEngine';
import { generateDailyCutdownPlan, generateDailyTasks, generateQuitPlan } from '../planGenerator';
import { calculateQuitStats } from '../stats';
import { buildScriptableWidgetCode, buildWidgetSnapshot, getDashboardLogUrl } from '../widgetSync';
import type { UserProfile } from '../../db';

describe('CigMa core logic', () => {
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

    // Next pick resets cycle cleanly
    const reset = pickNextTip({
      shownIds: shown,
      stage: 'first_week',
      timeOfDay: 'morning',
      library: sample
    });
    expect(reset.nextShownIds.length).toBe(1);
  });

  it('generates weekly halving taper schedule down to 0 on Quit Day', () => {
    const start = new Date('2026-12-01T00:00:00.000Z');
    const phases = generateQuitPlan('2026-12-22T08:00:00.000Z', 'gradual', 20, start);
    // 21 days = 3 taper weeks (10 -> 5 -> 2) + 4 smoke-free phases (0)
    expect(phases[0].dailyCigaretteLimit).toBe(10);
    expect(phases[1].dailyCigaretteLimit).toBe(5);
    expect(phases[2].dailyCigaretteLimit).toBe(2);
    expect(phases[3].stage).toBe('quit_day');
    expect(phases[3].dailyCigaretteLimit).toBe(0);

    const tasks = generateDailyTasks('2026-12-08', ['coffee', 'stress']);
    expect(tasks.length).toBe(4); // morning + 2 triggers + evening
  });

  it('generates day-by-day cutdown plan reaching 0 on Quit Day', () => {
    const start = new Date('2026-12-01T00:00:00.000Z');
    const days = generateDailyCutdownPlan('2026-12-11T00:00:00.000Z', 10, start);
    expect(days.length).toBe(11);
    expect(days[0]).toMatchObject({ dayNumber: 1, date: '2026-12-01', limit: 10, isToday: true, isQuitDay: false });
    expect(days[5]).toMatchObject({ dayNumber: 6, limit: 5, cutFromBaseline: 5, cutFromYesterday: 1 });
    expect(days[10]).toMatchObject({ dayNumber: 11, date: '2026-12-11', limit: 0, isQuitDay: true });

    const sameDay = generateDailyCutdownPlan('2026-12-01T00:00:00.000Z', 10, start);
    expect(sameDay.length).toBe(1);
    expect(sameDay[0]).toMatchObject({ limit: 0, isQuitDay: true, isToday: true });
  });

  it('calculates smoke-free stats accurately', () => {
    const profile: UserProfile = {
      id: 'me',
      name: 'Alex',
      cigarettesPerDay: 20,
      yearsSmoked: 5,
      pricePerPack: 10,
      cigarettesPerPack: 20,
      currency: '$',
      triggers: ['stress'],
      whyQuitting: 'Health',
      approach: 'cold_turkey',
      quitDate: '2026-12-01T00:00:00.000Z',
      theme: 'system',
      statsToken: 'abc12345',
      onboardingComplete: true,
      createdAt: '2026-12-01T00:00:00.000Z'
    };
    const stats = calculateQuitStats(profile, new Date('2026-12-08T00:00:00.000Z'));
    expect(stats.days).toBe(7);
    expect(stats.cigarettesAvoided).toBe(140);
    expect(stats.moneySaved).toBe(70);
    expect(stats.nextMilestone.label).toBe('1 Month Free');
  });

  it('builds widget snapshot with today smoked count and deep-link script', () => {
    const profile: UserProfile = {
      id: 'me',
      name: 'Airiel',
      cigarettesPerDay: 10,
      yearsSmoked: 4,
      pricePerPack: 18,
      cigarettesPerPack: 20,
      currency: 'RM',
      triggers: ['stress'],
      whyQuitting: 'Health',
      approach: 'gradual',
      quitDate: '2026-12-20T00:00:00.000Z',
      theme: 'system',
      statsToken: '0123456789abcdef0123456789abcdef',
      onboardingComplete: true,
      createdAt: '2026-12-01T00:00:00.000Z'
    };

    const now = new Date('2026-12-10T10:00:00.000Z');
    const snap = buildWidgetSnapshot(
      profile,
      { date: '2026-12-10', smoked: true, count: 3, updatedAt: now.toISOString() },
      now
    );
    expect(snap.logDate).toBe('2026-12-10');
    expect(snap.smokedToday).toBe(3);
    expect(snap.todayLimit).toBe(10);

    // Ignores yesterday's log
    const stale = buildWidgetSnapshot(
      profile,
      { date: '2026-12-09', smoked: true, count: 5, updatedAt: now.toISOString() },
      now
    );
    expect(stale.smokedToday).toBe(0);

    const url = getDashboardLogUrl('https://airiel51.github.io', '/CigMa/');
    expect(url).toBe('https://airiel51.github.io/CigMa/?log=today');

    const code = buildScriptableWidgetCode({
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'anon_key',
      statsToken: profile.statsToken,
      appUrl: url
    });
    expect(code).toContain('widget.url = APP_URL;');
    expect(code).toContain('https://airiel51.github.io/CigMa/?log=today');
    expect(code).toContain('rpc/get_widget_stats');
  });
});
