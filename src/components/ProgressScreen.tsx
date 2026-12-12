import { useEffect, useState } from 'react';
import {
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  HeartPulse,
  Minus,
  Plus,
  Share2,
  Trash2,
  TrendingDown
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  setDailySmokeCount,
  type CravingLog,
  type DailyLog,
  type MoodCheckin,
  type SmokeEvent,
  type UserProfile
} from '../db';
import { formatMonthYear, formatShortLocalDate, toLocalDateKey } from '../lib/dates';
import {
  calculateQuitStats,
  computeDangerZones,
  formatRemainingHours,
  HEALTH_TIMELINE,
  MILESTONES
} from '../lib/stats';
import { renderMilestoneCardBlob } from '../lib/milestoneCard';
import { decryptText } from '../lib/crypto';
import { syncWidgetSnapshot } from '../lib/widgetSync';
import { en } from '../i18n/en';
import { Sheet } from './ui/Sheet';

const EMPTY_CHECKINS: MoodCheckin[] = [];
const EMPTY_CRAVINGS: CravingLog[] = [];
const EMPTY_LOGS: DailyLog[] = [];
const EMPTY_EVENTS: SmokeEvent[] = [];

interface Props {
  profile: UserProfile;
}

type Section = 'overview' | 'body' | 'insights';

export function ProgressScreen({ profile }: Props) {
  const [section, setSection] = useState<Section>('overview');
  const [now] = useState(() => new Date());
  const [viewYear, setViewYear] = useState(() => now.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => now.getMonth());

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [editDayCount, setEditDayCount] = useState(1);

  const [editingGoal, setEditingGoal] = useState(false);
  const [goalTitle, setGoalTitle] = useState(profile.goalTitle || 'Weekend Treat');
  const [goalAmount, setGoalAmount] = useState(String(profile.goalAmountRm || 200));
  const [sharingCard, setSharingCard] = useState(false);
  const [shareNote, setShareNote] = useState('');
  const [decryptedNotes, setDecryptedNotes] = useState<Record<number, string>>({});

  const checkins = useLiveQuery(
    () => db.checkins.orderBy('createdAt').reverse().limit(24).toArray(),
    [],
    EMPTY_CHECKINS
  );
  const cravingLogs = useLiveQuery(
    () => db.cravingLogs.orderBy('createdAt').reverse().limit(60).toArray(),
    [],
    EMPTY_CRAVINGS
  );
  const smokeEvents = useLiveQuery(
    () => db.smokeEvents.orderBy('createdAt').reverse().limit(120).toArray(),
    [],
    EMPTY_EVENTS
  );
  const dailyLogs = useLiveQuery(() => db.dailyLogs.toArray(), [], EMPTY_LOGS);

  useEffect(() => {
    if (checkins.length === 0) return;
    let active = true;
    Promise.all(checkins.map(async (c) => [c.id ?? 0, await decryptText(c.note)] as const)).then((pairs) => {
      if (active) setDecryptedNotes(Object.fromEntries(pairs));
    });
    return () => {
      active = false;
    };
  }, [checkins]);

  const stats = calculateQuitStats(profile, now, dailyLogs);
  const exactHours = stats.elapsedMs / (1000 * 60 * 60);
  const exactDays = exactHours / 24;

  const targetAmount = Math.max(1, profile.goalAmountRm || 200);
  const jarPct = Math.min(100, Math.round((stats.moneySaved / targetAmount) * 100));

  const danger = computeDangerZones(cravingLogs, checkins, smokeEvents);
  const maxWindowCount = Math.max(1, ...danger.windows.map((w) => w.count));

  // Calendar math for navigable month
  const todayStr = toLocalDateKey(now);
  const monthLabel = formatMonthYear(viewYear, viewMonth);
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
  const logByDate = new Map(dailyLogs.map((l) => [l.date, l]));
  const smokeFreeThisMonth = dailyLogs.filter((l) => l.date.startsWith(monthPrefix) && !l.smoked).length;

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const openDayEditor = (dateStr: string) => {
    const existing = logByDate.get(dateStr);
    setEditDayCount(existing?.smoked ? Math.max(1, existing.count) : 1);
    setSelectedDay(dateStr);
  };

  const saveSelectedDay = async (smoked: boolean, count: number) => {
    if (!selectedDay) return;
    const entry = await setDailySmokeCount(selectedDay, smoked, count);
    if (selectedDay === todayStr) {
      void syncWidgetSnapshot(profile, entry);
    }
    setSelectedDay(null);
  };

  const clearSelectedDay = async () => {
    if (!selectedDay) return;
    await db.transaction('rw', [db.dailyLogs, db.smokeEvents], async () => {
      await db.dailyLogs.delete(selectedDay);
      await db.smokeEvents.where('date').equals(selectedDay).delete();
    });
    if (selectedDay === todayStr) {
      void syncWidgetSnapshot(profile, undefined);
    }
    setSelectedDay(null);
  };

  const handleShareMilestoneCard = async () => {
    setSharingCard(true);
    setShareNote('');
    try {
      const blob = await renderMilestoneCardBlob(profile, stats, true);
      const file = new File([blob], `cigma-milestone-${todayStr}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({
          title: 'CigMa Progress',
          text: `${stats.cigarettesAvoided} cigarettes avoided · ${profile.currency}${stats.moneySaved.toFixed(0)} saved.`,
          files: [file]
        });
        setShareNote('Shared');
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `cigma-milestone-${todayStr}.png`;
        a.click();
        URL.revokeObjectURL(url);
        setShareNote('Card saved as PNG');
      }
    } catch {
      setShareNote('Could not generate card');
    } finally {
      setSharingCard(false);
      setTimeout(() => setShareNote(''), 2400);
    }
  };

  const avgCraving = checkins.length
    ? (checkins.reduce((sum, c) => sum + c.cravingLevel, 0) / checkins.length).toFixed(1)
    : '—';
  const passedCount = cravingLogs.filter((c) => c.outcome !== 'slipped').length;

  const chartPoints = [...checkins].slice(0, 14).reverse();
  const polyPoints = chartPoints
    .map((c, idx) => {
      const x = chartPoints.length > 1 ? (idx / (chartPoints.length - 1)) * 252 + 18 : 144;
      const y = 88 - ((c.cravingLevel - 1) / 9) * 72;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="space-y-5 pb-6">
      <header className="pt-2 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold text-ink">Progress</h1>
          <p className="text-xs text-ink-2 mt-0.5">Honest numbers and real body recovery</p>
        </div>
        <button
          type="button"
          onClick={handleShareMilestoneCard}
          disabled={sharingCard}
          className="min-h-[44px] rounded-full surface-card px-3.5 py-2 text-xs font-semibold text-sage flex items-center gap-1.5 tap-scale shrink-0"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>{sharingCard ? 'Saving...' : shareNote || 'Share card'}</span>
        </button>
      </header>

      {/* Segmented Control */}
      <div className="surface-card rounded-full p-1 grid grid-cols-3 text-xs font-semibold">
        {(
          [
            ['overview', 'Overview'],
            ['body', 'Body'],
            ['insights', 'Insights']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`min-h-[40px] rounded-full transition-colors tap-scale ${
              section === id ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-ink-2'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {section === 'overview' && (
        <div className="space-y-5">
          {/* Month-Navigable Smoke-Free Calendar */}
          <section className="surface-card rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
                className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-ink-2 tap-scale"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="text-center">
                <div className="font-display text-base font-semibold text-ink">{monthLabel}</div>
                <div className="text-xs text-sage font-medium">
                  {smokeFreeThisMonth} smoke-free day{smokeFreeThisMonth === 1 ? '' : 's'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
                className="w-10 h-10 -mr-2 rounded-full flex items-center justify-center text-ink-2 tap-scale"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-ink-3">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                <div key={i}>{d}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                <div key={`empty-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const dayNum = idx + 1;
                const dateStr = `${monthPrefix}-${String(dayNum).padStart(2, '0')}`;
                const log = logByDate.get(dateStr);
                const isToday = dateStr === todayStr;
                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => openDayEditor(dateStr)}
                    aria-label={`${dateStr}: ${log ? (log.smoked ? `smoked ${log.count}` : 'smoke-free') : 'unlogged'}`}
                    className={`h-10 rounded-xl text-xs font-semibold flex flex-col items-center justify-center tabular-nums tap-scale ${
                      log && !log.smoked
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : log?.smoked
                          ? 'bg-[var(--clay)] text-[#fcfaf5]'
                          : 'surface-subtle text-ink-2'
                    } ${isToday ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)]' : ''}`}
                  >
                    <span>{dayNum}</span>
                    {log?.smoked && <span className="text-[9px] leading-none opacity-90">{log.count}</span>}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-[11px] text-ink-2 pt-1 border-t border-hairline">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)]" /> Clean
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--clay)]" /> Smoked
              </span>
              <span>Tap any day to edit</span>
            </div>
          </section>

          {/* True Stats 2x2 Grid */}
          <section className="grid grid-cols-2 gap-3">
            <div className="rounded-3xl surface-hero p-5">
              <div className="text-xs text-ink-2">Money saved</div>
              <div className="font-display text-2xl font-semibold tabular-nums text-ink mt-1">
                {profile.currency}
                {stats.moneySaved.toFixed(0)}
              </div>
            </div>
            <div className="surface-card rounded-3xl p-5">
              <div className="text-xs text-ink-2">Cigarettes avoided</div>
              <div className="font-display text-2xl font-semibold tabular-nums text-ink mt-1">
                {stats.cigarettesAvoided}
              </div>
            </div>
            <div className="surface-card rounded-3xl p-5">
              <div className="text-xs text-ink-2">Clean streak</div>
              <div className="font-display text-2xl font-semibold tabular-nums text-ink mt-1">
                {stats.cleanDayStreak}d
              </div>
              <div className="text-[11px] text-ink-3 mt-0.5">{stats.totalCleanDays} clean days logged</div>
            </div>
            <div className="surface-card rounded-3xl p-5">
              <div className="text-xs text-ink-2">Life regained</div>
              <div className="font-display text-2xl font-semibold tabular-nums text-ink mt-1">
                {stats.lifeRegainedHours}h
              </div>
              <div className="text-[11px] text-ink-3 mt-0.5">Next: {stats.nextMilestone.label}</div>
            </div>
          </section>

          {/* Savings Goal Vessel */}
          <section className="surface-card rounded-3xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium text-sage">Savings goal</div>
                <div className="text-base font-semibold text-ink mt-0.5 truncate">
                  {profile.goalTitle || 'Weekend Treat'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingGoal((v) => !v)}
                className="min-h-[38px] px-3 rounded-full surface-subtle text-xs font-semibold text-sage tap-scale"
              >
                {editingGoal ? 'Cancel' : 'Edit'}
              </button>
            </div>

            <div className="flex items-center gap-4">
              <svg viewBox="0 0 64 80" className="w-14 h-18 shrink-0" aria-label={`Savings jar ${jarPct}% full`}>
                <rect x="18" y="6" width="28" height="8" rx="3" fill="none" stroke="var(--accent-text)" strokeWidth="2.4" />
                <clipPath id="jarClip">
                  <rect x="12" y="16" width="40" height="58" rx="12" />
                </clipPath>
                <rect
                  x="12"
                  y={16 + 58 * (1 - jarPct / 100)}
                  width="40"
                  height={58 * (jarPct / 100)}
                  fill="var(--accent)"
                  fillOpacity="0.38"
                  clipPath="url(#jarClip)"
                />
                <rect x="12" y="16" width="40" height="58" rx="12" fill="none" stroke="var(--accent-text)" strokeWidth="2.4" />
              </svg>
              <div className="flex-1 space-y-1.5">
                <div className="text-sm font-semibold tabular-nums text-ink">
                  {profile.currency}
                  {stats.moneySaved.toFixed(0)} of {profile.currency}
                  {targetAmount}
                </div>
                <div className="h-2 rounded-full surface-subtle overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500"
                    style={{ width: `${jarPct}%` }}
                  />
                </div>
                <div className="text-xs text-ink-2 tabular-nums">{jarPct}% funded by cigarettes avoided</div>
              </div>
            </div>

            {editingGoal && (
              <div className="flex gap-2 pt-2 border-t border-hairline">
                <input
                  type="text"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder="Reward name"
                  className="field-input flex-1 py-2.5 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  value={goalAmount}
                  onChange={(e) => setGoalAmount(e.target.value)}
                  placeholder={profile.currency}
                  className="field-input w-24 py-2.5 text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await db.profile.update('me', {
                      goalTitle: goalTitle.trim() || 'Weekend Treat',
                      goalAmountRm: Math.max(1, Number(goalAmount) || 200)
                    });
                    setEditingGoal(false);
                  }}
                  className="rounded-2xl btn-primary px-4 text-xs font-semibold shrink-0"
                >
                  Save
                </button>
              </div>
            )}
          </section>

          {/* Milestones */}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-ink flex items-center gap-2">
              <Award className="w-4 h-4 text-sage" />
              <span>Milestones</span>
            </h2>
            <div className="space-y-2.5">
              {MILESTONES.map((m) => {
                const unlocked = exactDays >= m.targetDays;
                const mPct = Math.min(100, Math.round((exactDays / m.targetDays) * 100));
                return (
                  <div
                    key={m.id}
                    className={`rounded-3xl px-5 py-4 border ${
                      unlocked ? 'bg-sage-soft border-[var(--accent)]/30' : 'surface-card'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink flex items-center gap-2">
                        {unlocked && (
                          <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] inline-flex items-center justify-center">
                            <Check className="w-3 h-3" strokeWidth={2.5} />
                          </span>
                        )}
                        {m.label}
                      </span>
                      <span className="text-xs font-semibold text-sage tabular-nums">
                        {unlocked ? 'Reached' : `${mPct}%`}
                      </span>
                    </div>
                    <p className="text-xs text-ink-2 mt-1 leading-relaxed">{m.description}</p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {section === 'body' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-ink flex items-center gap-2">
              <HeartPulse className="w-4 h-4 text-sage" />
              <span>Body recovery</span>
            </h2>
            {stats.phase === 'tapering' && (
              <span className="text-xs text-ink-2">Starts on Quit Day</span>
            )}
          </div>
          {HEALTH_TIMELINE.map((item) => {
            const pct = Math.min(100, Math.round((exactHours / item.hours) * 100));
            const rem = item.hours - exactHours;
            return (
              <div key={item.label} className="surface-card rounded-3xl p-5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                  <span className="text-ink flex items-center gap-2">
                    {pct >= 100 && (
                      <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] inline-flex items-center justify-center">
                        <Check className="w-3 h-3" strokeWidth={2.5} />
                      </span>
                    )}
                    {item.label}
                  </span>
                  <span className="text-xs font-semibold text-sage tabular-nums">
                    {pct >= 100 ? 'Complete' : `${pct}% · ${formatRemainingHours(rem)}`}
                  </span>
                </div>
                <p className="text-xs text-ink-2 leading-relaxed">{item.benefit}</p>
                <div className="h-1.5 rounded-full surface-subtle overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent)] rounded-full transition-[width] duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </section>
      )}

      {section === 'insights' && (
        <div className="space-y-5">
          {/* Danger Zone Radar */}
          <section className="surface-card rounded-3xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-ink">Danger zone radar</h2>
                <p className="text-xs text-ink-2 mt-0.5">
                  Combined from smoke logs, SOS waves, and high-craving check-ins
                </p>
              </div>
              {danger.peakWindow && (
                <span className="shrink-0 rounded-full bg-clay-soft text-[var(--clay-ink)] px-3 py-1 text-xs font-semibold flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3" />
                  {danger.peakWindow}
                </span>
              )}
            </div>

            {danger.totalSignals === 0 ? (
              <p className="text-xs text-ink-2 surface-subtle rounded-2xl p-4 leading-relaxed">
                Log a cigarette trigger, an SOS wave, or a craving check-in to uncover your toughest hours of the day.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-12 gap-1.5 items-end h-20 pt-2">
                  {danger.windows.map((w) => {
                    const hPct = w.count > 0 ? Math.max(18, Math.round((w.count / maxWindowCount) * 100)) : 10;
                    const isPeak = danger.peakWindow === w.label && w.count > 0;
                    return (
                      <div key={w.startHour} className="flex flex-col items-center gap-1 h-full justify-end">
                        <div
                          className="w-full rounded-t-md transition-[height] duration-300"
                          title={`${w.label}: ${w.count}`}
                          style={{
                            height: `${hPct}%`,
                            backgroundColor: isPeak
                              ? 'var(--clay)'
                              : w.count > 0
                                ? 'var(--accent)'
                                : 'var(--bg-subtle)'
                          }}
                        />
                        <span className="text-[9px] text-ink-3 tabular-nums">{w.startHour}</span>
                      </div>
                    );
                  })}
                </div>

                {danger.triggerBreakdown.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-hairline">
                    <div className="text-xs font-semibold text-ink-2">Top triggers</div>
                    {danger.triggerBreakdown.slice(0, 4).map((tb) => {
                      const label = tb.trigger === 'other' ? 'Other' : en.triggers[tb.trigger];
                      return (
                        <div key={tb.trigger} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-ink">{label}</span>
                            <span className="text-ink-2 tabular-nums">
                              {tb.count} ({tb.pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full surface-subtle overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--clay)]"
                              style={{ width: `${tb.pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Craving Trend */}
          <section className="surface-card rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink flex items-center gap-1.5">
                <TrendingDown className="w-4 h-4 text-sage" />
                <span>Craving trend</span>
              </h2>
              <span className="text-xs font-semibold text-ink-2 tabular-nums">Avg {avgCraving} / 10</span>
            </div>
            {chartPoints.length >= 2 ? (
              <svg viewBox="0 0 280 100" className="w-full h-24 overflow-visible" role="img" aria-label="Craving trend chart">
                {[16, 52, 88].map((y) => (
                  <line key={y} x1="14" y1={y} x2="274" y2={y} stroke="var(--border-hairline)" strokeDasharray="3 3" />
                ))}
                <text x="0" y="19" fontSize="8" fill="var(--ink-muted)">10</text>
                <text x="4" y="55" fontSize="8" fill="var(--ink-muted)">5</text>
                <text x="4" y="91" fontSize="8" fill="var(--ink-muted)">1</text>
                <polyline
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polyPoints}
                />
                {chartPoints.map((c, idx) => {
                  const x = (idx / (chartPoints.length - 1)) * 252 + 18;
                  const y = 88 - ((c.cravingLevel - 1) / 9) * 72;
                  return <circle key={c.id ?? idx} cx={x} cy={y} r="3.5" fill="var(--accent)" />;
                })}
              </svg>
            ) : (
              <p className="text-xs text-ink-2">Log 2 check-ins on Home to plot your trend line.</p>
            )}
            <div className="text-xs text-ink-2">
              SOS waves navigated smoke-free: <strong className="text-ink tabular-nums">{passedCount}</strong> of{' '}
              <span className="tabular-nums">{cravingLogs.length}</span>
            </div>
          </section>

          {/* Recent Journal Check-ins */}
          <section className="space-y-2.5">
            <h2 className="text-base font-semibold text-ink">Recent check-ins</h2>
            {checkins.length === 0 ? (
              <p className="text-xs text-center text-ink-2 surface-card rounded-3xl py-6 px-4">
                No check-ins yet. Tap &ldquo;How are you feeling?&rdquo; on Home anytime.
              </p>
            ) : (
              checkins.slice(0, 10).map((c) => (
                <div key={c.id} className="surface-card rounded-3xl px-5 py-4 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-semibold">
                    <span className="capitalize text-ink">
                      {c.mood} — craving {c.cravingLevel}/10
                    </span>
                    <span className="text-ink-3 tabular-nums">
                      {new Date(c.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  {c.id != null && decryptedNotes[c.id] && (
                    <p className="text-ink-2 leading-relaxed">{decryptedNotes[c.id]}</p>
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {/* Calendar Day Editor Sheet */}
      <Sheet
        open={selectedDay !== null}
        onClose={() => setSelectedDay(null)}
        title={selectedDay ? formatShortLocalDate(selectedDay) : 'Edit day'}
        subtitle="Update your smoke log for this date."
      >
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => saveSelectedDay(false, 0)}
            className="w-full min-h-[48px] rounded-full btn-primary text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Mark smoke-free (0)</span>
          </button>

          <div className="surface-subtle rounded-3xl p-4 space-y-3 border border-hairline">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink-2">Or log smoked count</span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditDayCount((c) => Math.max(1, c - 1))}
                  aria-label="Decrease count"
                  className="w-10 h-10 rounded-full surface-card flex items-center justify-center tap-scale"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center font-display text-xl font-semibold tabular-nums text-ink">
                  {editDayCount}
                </span>
                <button
                  type="button"
                  onClick={() => setEditDayCount((c) => Math.min(60, c + 1))}
                  aria-label="Increase count"
                  className="w-10 h-10 rounded-full surface-card flex items-center justify-center tap-scale"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => saveSelectedDay(true, editDayCount)}
              className="w-full min-h-[46px] rounded-full btn-clay text-sm font-semibold"
            >
              Save {editDayCount} smoked
            </button>
          </div>

          {selectedDay && logByDate.has(selectedDay) && (
            <button
              type="button"
              onClick={clearSelectedDay}
              className="w-full min-h-[44px] rounded-full btn-secondary text-xs font-semibold text-clay flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear this day</span>
            </button>
          )}
        </div>
      </Sheet>
    </div>
  );
}
