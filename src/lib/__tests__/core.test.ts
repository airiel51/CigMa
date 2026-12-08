import { describe, expect, it } from 'vitest';
import { TIPS_LIBRARY, pickNextTip } from '../tipEngine';
import { generateDailyTasks, generateQuitPlan } from '../planGenerator';
import { calculateQuitStats } from '../stats';
import type { UserProfile } from '../../db';

describe('Cigma core logic', () => {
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

  it('generates 5 quit plan phases and trigger-based daily tasks', () => {
    const phases = generateQuitPlan('2026-12-08T08:00:00.000Z', 'gradual', 20);
    expect(phases).toHaveLength(5);
    expect(phases[0].dailyCigaretteLimit).toBe(12);

    const tasks = generateDailyTasks('2026-12-08', ['coffee', 'stress']);
    expect(tasks.length).toBe(4); // morning + 2 triggers + evening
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
});
