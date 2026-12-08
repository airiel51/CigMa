import { useEffect, useState } from 'react';
import { Award, Calendar, HeartPulse, TrendingDown } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type CravingLog, type DailyLog, type MoodCheckin, type UserProfile } from '../db';
import { calculateQuitStats, computeCravingHeatmap, HEALTH_TIMELINE, MILESTONES } from '../lib/stats';
import { decryptText } from '../lib/crypto';

const EMPTY_CHECKINS: MoodCheckin[] = [];
const EMPTY_CRAVINGS: CravingLog[] = [];
const EMPTY_LOGS: DailyLog[] = [];

interface Props {
  profile: UserProfile;
}

type Section = 'overview' | 'health' | 'journal';

export function ProgressScreen({ profile }: Props) {
  const [section, setSection] = useState<Section>('overview');
  const stats = calculateQuitStats(profile);
  const exactHours = stats.elapsedMs / (1000 * 60 * 60);
  const exactDays = exactHours / 24;

  const checkins = useLiveQuery(
    () => db.checkins.orderBy('createdAt').reverse().limit(14).toArray(),
    [],
    EMPTY_CHECKINS
  );
  const cravingLogs = useLiveQuery(
    () => db.cravingLogs.orderBy('createdAt').reverse().limit(14).toArray(),
    [],
    EMPTY_CRAVINGS
  );
  const dailyLogs = useLiveQuery(() => db.dailyLogs.toArray(), [], EMPTY_LOGS);
  const [decryptedNotes, setDecryptedNotes] = useState<Record<number, string>>({});
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalTitle, setGoalTitle] = useState(profile.goalTitle || 'Weekend Treat');
  const [goalAmount, setGoalAmount] = useState(String(profile.goalAmountRm || 200));

  const targetRm = Math.max(1, profile.goalAmountRm || 200);
  const jarPct = Math.min(100, Math.round((stats.moneySaved / targetRm) * 100));
  const heatmap = computeCravingHeatmap(cravingLogs, checkins);
  const maxHeat = Math.max(1, ...heatmap.hours);

  // Build current month calendar data
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const monthLabel = now.toLocaleString('default', { month: 'long', year: 'numeric' });
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const todayStr = now.toISOString().slice(0, 10);
  const logByDate = new Map(dailyLogs.map((l) => [l.date, l]));
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  const smokeFreeThisMonth = dailyLogs.filter((l) => l.date.startsWith(monthPrefix) && !l.smoked).length;

  const toggleCalendarDay = async (dateStr: string) => {
    const existing = logByDate.get(dateStr);
    if (!existing) {
      await db.dailyLogs.put({ date: dateStr, smoked: false, count: 0, updatedAt: new Date().toISOString() });
    } else if (!existing.smoked) {
      await db.dailyLogs.put({ date: dateStr, smoked: true, count: 1, updatedAt: new Date().toISOString() });
    } else {
      await db.dailyLogs.delete(dateStr);
    }
  };

  useEffect(() => {
    if (checkins.length === 0) return;
    let active = true;
    Promise.all(
      checkins.map(async (c) => [c.id ?? 0, await decryptText(c.note)] as const)
    ).then((pairs) => {
      if (active) setDecryptedNotes(Object.fromEntries(pairs));
    });
    return () => {
      active = false;
    };
  }, [checkins]);

  const avgCraving = checkins.length
    ? (checkins.reduce((sum, c) => sum + c.cravingLevel, 0) / checkins.length).toFixed(1)
    : '—';
  const passedCount = cravingLogs.filter((c) => c.outcome !== 'slipped').length;

  const chartPoints = [...checkins].reverse();
  const polyPoints = chartPoints
    .map((c, idx) => {
      const x = chartPoints.length > 1 ? (idx / (chartPoints.length - 1)) * 260 + 10 : 140;
      const y = 90 - (c.cravingLevel / 10) * 75;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <div className="space-y-6 pb-6">
      <header className="pt-3 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Progress</h1>
          <p className="text-xs text-[#667a6f] dark:text-[#98aba0] mt-0.5">Every smoke-free hour is real healing</p>
        </div>
        <img
          src={`${import.meta.env.BASE_URL}illustrations/progress-bloom.svg`}
          alt="Hand-drawn blooming botanical sunrise"
          className="w-20 h-14 object-contain handdrawn-img shrink-0"
        />
      </header>

      {/* Clean segmented control to eliminate scroll clutter */}
      <div className="organic-card rounded-full p-1 grid grid-cols-3 text-xs font-semibold">
        {(
          [
            ['overview', 'Overview'],
            ['health', 'Health'],
            ['journal', 'Journal']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`py-2.5 rounded-full transition-colors tap-scale ${
              section === id ? 'bg-[#446353] text-[#fdfaf4]' : 'text-[#667a6f] dark:text-[#98aba0]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {section === 'overview' && (
        <div className="space-y-5">
          {/* Monthly Smoke-Free Calendar */}
          <section className="organic-card rounded-[28px] p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#667a6f] dark:text-[#98aba0] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#446353]" />
                {monthLabel}
              </span>
              <span className="text-xs font-semibold text-[#446353] dark:text-[#9fc5b5]">
                {smokeFreeThisMonth} clean day{smokeFreeThisMonth === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-[#7b8d82]">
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
                    onClick={() => toggleCalendarDay(dateStr)}
                    title={log ? (log.smoked ? `Smoked ${log.count}` : 'Smoke-free') : 'Tap to log'}
                    className={`h-9 min-h-0 rounded-xl text-xs font-semibold flex flex-col items-center justify-center tap-scale ${
                      log && !log.smoked
                        ? 'bg-[#446353] text-[#fdfaf4]'
                        : log?.smoked
                          ? 'bg-[#cf8163] text-[#fdfaf4]'
                          : 'bg-[#f3ede2] dark:bg-[#141b16] text-[#4c5e53] dark:text-[#b4c5bc]'
                    } ${isToday ? 'ring-2 ring-[#446353] ring-offset-1 dark:ring-offset-[#131915]' : ''}`}
                  >
                    <span>{dayNum}</span>
                    {log?.smoked && <span className="text-[8px] leading-none opacity-90">{log.count}</span>}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#667a6f] dark:text-[#98aba0] pt-1">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#446353]" /> Smoke-free
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#cf8163]" /> Smoked
              </span>
              <span>Tap any day to log</span>
            </div>
          </section>

          <section className="grid grid-cols-2 gap-3">
            <div className="rounded-[26px] calm-gradient p-5 border border-[#5d7666]/10">
              <div className="text-xs text-[#5d7366] dark:text-[#9cb2a6]">Money saved</div>
              <div className="font-display text-2xl font-semibold mt-1">
                {profile.currency}
                {stats.moneySaved.toFixed(0)}
              </div>
            </div>
            <div className="rounded-[26px] lavender-gradient p-5 border border-[#5d7666]/10">
              <div className="text-xs text-[#5d7366] dark:text-[#9cb2a6]">Avoided</div>
              <div className="font-display text-2xl font-semibold mt-1">{stats.cigarettesAvoided}</div>
            </div>
            <div className="organic-card rounded-[26px] p-5">
              <div className="text-xs text-[#667a6f] dark:text-[#98aba0]">Life regained</div>
              <div className="font-display text-2xl font-semibold mt-1">{stats.lifeRegainedHours}h</div>
            </div>
            <div className="organic-card rounded-[26px] p-5">
              <div className="text-xs text-[#667a6f] dark:text-[#98aba0]">Next milestone</div>
              <div className="text-sm font-semibold mt-1">{stats.nextMilestone.label}</div>
              <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 mt-2.5 overflow-hidden">
                <div className="h-full bg-[#446353] rounded-full" style={{ width: `${stats.nextMilestone.progressPct}%` }} />
              </div>
            </div>
          </section>

          {/* Savings Goal Jar */}
          <section className="organic-card rounded-[28px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[#667a6f] dark:text-[#98aba0]">
                  Savings Goal Jar
                </div>
                <div className="text-sm font-semibold mt-0.5">
                  {profile.goalTitle || 'Weekend Treat'} · {profile.currency}
                  {stats.moneySaved.toFixed(0)} / {profile.currency}
                  {targetRm}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingGoal((v) => !v)}
                className="text-xs font-semibold text-[#446353] dark:text-[#9fc5b5] px-2 py-1"
              >
                {editingGoal ? 'Done' : 'Edit'}
              </button>
            </div>
            <div className="flex items-center gap-4">
              <svg viewBox="0 0 64 80" className="w-14 h-18 shrink-0" aria-label={`Savings jar ${jarPct}% full`}>
                <rect x="18" y="6" width="28" height="8" rx="3" fill="none" stroke="#446353" strokeWidth="2.5" />
                <clipPath id="jarClip">
                  <rect x="12" y="16" width="40" height="58" rx="12" />
                </clipPath>
                <rect
                  x="12"
                  y={16 + 58 * (1 - jarPct / 100)}
                  width="40"
                  height={58 * (jarPct / 100)}
                  fill="#6b9080"
                  fillOpacity="0.45"
                  clipPath="url(#jarClip)"
                />
                <rect x="12" y="16" width="40" height="58" rx="12" fill="none" stroke="#446353" strokeWidth="2.5" />
              </svg>
              <div className="flex-1 text-xs text-[#5d7366] dark:text-[#a6b8ae]">
                <strong>{jarPct}%</strong> funded from cigarettes avoided.
              </div>
            </div>
            {editingGoal && (
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder="Reward name"
                  className="flex-1 rounded-xl bg-[#f3ede2] dark:bg-[#141b16] px-3 py-2 text-xs outline-none"
                />
                <input
                  type="number"
                  value={goalAmount}
                  onChange={(e) => setGoalAmount(e.target.value)}
                  placeholder="RM"
                  className="w-20 rounded-xl bg-[#f3ede2] dark:bg-[#141b16] px-3 py-2 text-xs outline-none"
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
                  className="rounded-xl bg-[#446353] text-white px-3 py-2 text-xs font-semibold"
                >
                  Save
                </button>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#667a6f] dark:text-[#98aba0] flex items-center gap-1.5">
              <Award className="w-4 h-4" />
              Milestones
            </h2>
            <div className="space-y-2.5">
              {MILESTONES.map((m) => {
                const unlocked = exactDays >= m.targetDays;
                return (
                  <div
                    key={m.id}
                    className={`rounded-3xl px-5 py-4 border transition-all ${
                      unlocked
                        ? 'bg-[#e3eee6] dark:bg-[#203227] border-[#446353]/30'
                        : 'organic-card opacity-70'
                    }`}
                  >
                    <div className="text-sm font-semibold">
                      {unlocked ? '✦ ' : ''}
                      {m.label}
                    </div>
                    <p className="text-xs text-[#5d7366] dark:text-[#a6b8ae] mt-0.5">{m.description}</p>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {section === 'health' && (
        <section className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#667a6f] dark:text-[#98aba0] flex items-center gap-1.5">
            <HeartPulse className="w-4 h-4" />
            Body Recovery Timeline
          </div>
          {HEALTH_TIMELINE.map((item) => {
            const pct = Math.min(100, Math.round((exactHours / item.hours) * 100));
            return (
              <div key={item.label} className="organic-card rounded-3xl p-5">
                <div className="flex justify-between text-sm font-semibold">
                  <span>{item.label}</span>
                  <span className="text-[#446353] dark:text-[#9fc5b5]">{pct}%</span>
                </div>
                <p className="text-xs text-[#5d7366] dark:text-[#a6b8ae] mt-1 leading-relaxed">{item.benefit}</p>
                <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 mt-3 overflow-hidden">
                  <div className="h-full bg-[#446353] rounded-full transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </section>
      )}

      {section === 'journal' && (
        <div className="space-y-5">
          <section className="organic-card rounded-[28px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#667a6f] dark:text-[#98aba0] flex items-center gap-1.5">
                <TrendingDown className="w-4 h-4 text-[#446353]" />
                Craving Trend
              </span>
              <span className="text-xs font-semibold">Avg {avgCraving}/10</span>
            </div>
            {chartPoints.length >= 2 ? (
              <svg viewBox="0 0 280 100" className="w-full h-24 overflow-visible" role="img" aria-label="Craving trend chart">
                <polyline fill="none" stroke="#446353" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={polyPoints} />
                {chartPoints.map((c, idx) => {
                  const x = (idx / (chartPoints.length - 1)) * 260 + 10;
                  const y = 90 - (c.cravingLevel / 10) * 75;
                  return <circle key={c.id ?? idx} cx={x} cy={y} r="3.5" fill="#446353" />;
                })}
              </svg>
            ) : (
              <p className="text-xs text-[#667a6f] dark:text-[#98aba0]">Log 2 check-ins on Home to see your trend line.</p>
            )}
            <div className="text-xs text-[#5d7366] dark:text-[#a6b8ae]">
              SOS waves navigated smoke-free: <strong>{passedCount}</strong> of {cravingLogs.length}
            </div>
          </section>

          {/* 24-Hour Craving Heatmap */}
          <section className="organic-card rounded-[28px] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#667a6f] dark:text-[#98aba0]">
                Craving Time Heatmap
              </span>
              {heatmap.topTrigger && (
                <span className="text-xs font-semibold text-[#cf8163] capitalize">
                  Top: {heatmap.topTrigger.replace('_', ' ')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-12 gap-1 items-end h-14 pt-2">
              {heatmap.hours.filter((_, i) => i % 2 === 0).map((val, idx) => {
                const count = val + heatmap.hours[idx * 2 + 1];
                const hPct = Math.max(12, Math.round((count / (maxHeat * 2)) * 100));
                return (
                  <div key={idx} className="flex flex-col items-center gap-1 h-full justify-end">
                    <div
                      className="w-full rounded-t-md transition-all"
                      style={{
                        height: `${hPct}%`,
                        backgroundColor: count > 0 ? '#cf8163' : 'rgba(107,144,128,0.2)'
                      }}
                    />
                    <span className="text-[8px] opacity-60">{idx * 2}h</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-2.5">
            {checkins.length === 0 ? (
              <p className="text-xs text-center text-[#667a6f] dark:text-[#98aba0] py-6">
                No check-ins yet. Tap &ldquo;How are you feeling?&rdquo; on Home anytime.
              </p>
            ) : (
              checkins.slice(0, 8).map((c) => (
                <div key={c.id} className="organic-card rounded-3xl px-5 py-4 text-xs">
                  <div className="flex justify-between font-semibold">
                    <span className="capitalize">
                      {c.mood} · Craving {c.cravingLevel}/10
                    </span>
                    <span className="opacity-60">{new Date(c.createdAt).toLocaleDateString()}</span>
                  </div>
                  {c.id != null && decryptedNotes[c.id] && (
                    <p className="mt-1.5 text-[#5d7366] dark:text-[#a6b8ae] leading-relaxed">{decryptedNotes[c.id]}</p>
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}
