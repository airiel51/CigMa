import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, Flame, Minus, Plus, RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type NrtLog, type PlannerTask, type UserProfile } from '../db';
import { addLocalDays, formatShortLocalDate, toLocalDateKey } from '../lib/dates';
import { generateDailyCutdownPlan, generateDailyTasks, TRIGGER_SUGGESTIONS } from '../lib/planGenerator';
import { triggerSubtleHaptic } from '../lib/soundscape';
import { updateAppBadge } from '../lib/stats';

const EMPTY_NRT: NrtLog[] = [];

interface Props {
  profile: UserProfile;
}

export function PlannerScreen({ profile }: Props) {
  const today = toLocalDateKey();
  const [newTitle, setNewTitle] = useState('');
  const [newTime, setNewTime] = useState('14:00');
  const [editMode, setEditMode] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [showCutdown, setShowCutdown] = useState(true);
  const [savedToast, setSavedToast] = useState(false);

  const tasks = useLiveQuery(() => db.tasks.where('date').equals(today).sortBy('order'), [today]) ?? [];
  const phases = useLiveQuery(() => db.planPhases.toArray(), []) ?? [];
  const allTasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const todayNrt = useLiveQuery(() => db.nrtLogs.where('date').equals(today).toArray(), [today], EMPTY_NRT);

  useEffect(() => {
    db.tasks
      .where('date')
      .equals(today)
      .count()
      .then((count) => {
        if (count === 0) {
          void db.tasks.bulkAdd(generateDailyTasks(today, profile.triggers));
        }
      });
  }, [today, profile.triggers]);

  const completed = tasks.filter((t) => t.completed).length;
  const remaining = Math.max(0, tasks.length - completed);
  const pct = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;

  useEffect(() => {
    updateAppBadge(remaining);
  }, [remaining]);

  // Local-date routine streak
  const completedDates = new Set(allTasks.filter((t) => t.completed).map((t) => t.date));
  let streak = 0;
  let cursorKey = completedDates.has(today) ? today : addLocalDays(today, -1);
  while (completedDates.has(cursorKey) && streak < 3650) {
    streak += 1;
    cursorKey = addLocalDays(cursorKey, -1);
  }

  const toggleTask = async (task: PlannerTask) => {
    if (task.id != null) {
      triggerSubtleHaptic(10);
      await db.tasks.update(task.id, { completed: !task.completed });
    }
  };

  const addTask = async (title = newTitle, timeLabel = newTime) => {
    if (!title.trim()) return;
    await db.tasks.add({
      date: today,
      timeSlot: 'afternoon',
      timeLabel,
      title: title.trim(),
      completed: false,
      order: tasks.length
    });
    setNewTitle('');
  };

  const deleteTask = async (id?: number) => {
    if (id != null) await db.tasks.delete(id);
  };

  const moveTask = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= tasks.length) return;
    const a = tasks[index];
    const b = tasks[target];
    if (a.id != null && b.id != null) {
      await db.transaction('rw', db.tasks, async () => {
        await db.tasks.update(a.id!, { order: b.order });
        await db.tasks.update(b.id!, { order: a.order });
      });
    }
  };

  const dailyCutdown = generateDailyCutdownPlan(
    profile.quitDate,
    profile.cigarettesPerDay,
    new Date(),
    profile.customDailyLimits,
    profile.approach
  );
  const daysUntilQuit = Math.max(0, dailyCutdown.length - 1);
  const hasCustomCaps = Boolean(profile.customDailyLimits && Object.keys(profile.customDailyLimits).length > 0);

  const flashSaved = () => {
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1400);
  };

  const updateDayLimit = async (date: string, nextLimit: number) => {
    const clamped = Math.max(0, Math.min(200, Math.round(nextLimit)));
    await db.profile.update('me', {
      customDailyLimits: { ...(profile.customDailyLimits ?? {}), [date]: clamped }
    });
    flashSaved();
  };

  const resetCustomCaps = async () => {
    await db.profile.update('me', { customDailyLimits: {} });
    flashSaved();
  };

  const totalNrtMg = todayNrt.reduce((sum, item) => sum + item.mg, 0);

  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference - (pct / 100) * circumference;

  return (
    <div className="space-y-5 pb-6">
      <header className="pt-2 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold text-ink">Planner</h1>
          <p className="text-xs text-ink-2 mt-0.5">Small routines built around your triggers</p>
        </div>
        <div className="flex items-center gap-1.5 rounded-full bg-sage-soft border border-hairline px-3.5 py-2 text-xs font-semibold text-sage shrink-0">
          <Flame className="w-3.5 h-3.5" />
          <span className="tabular-nums">{streak}d streak</span>
        </div>
      </header>

      {/* Completion Summary */}
      <section className="rounded-[28px] surface-hero p-5 flex items-center gap-4">
        <svg width="74" height="74" className="-rotate-90 shrink-0" aria-label={`${pct}% complete`}>
          <circle
            cx="37"
            cy="37"
            r={radius}
            stroke="currentColor"
            strokeWidth="7"
            fill="none"
            className="text-black/8 dark:text-white/10"
          />
          <circle
            cx="37"
            cy="37"
            r={radius}
            stroke="var(--accent)"
            strokeWidth="7"
            strokeLinecap="round"
            fill="none"
            strokeDasharray={circumference}
            strokeDashoffset={strokeOffset}
            className="transition-[stroke-dashoffset] duration-500"
          />
        </svg>
        <div className="flex-1 min-w-0">
          <div className="font-display text-2xl font-semibold text-ink tabular-nums">{pct}% done</div>
          <p className="text-xs text-ink-2 mt-0.5">
            {remaining === 0
              ? 'Every step done today.'
              : `${remaining} step${remaining === 1 ? '' : 's'} left today`}
          </p>
        </div>
        <img
          src={`${import.meta.env.BASE_URL}illustrations/planner-sprout.svg`}
          alt="Journal illustration"
          className="w-16 h-12 object-contain handdrawn-img shrink-0"
        />
      </section>

      {/* Daily Routine Checklist */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink">Today&rsquo;s routine</h2>
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            className="min-h-[38px] px-3 rounded-full surface-card text-xs font-semibold text-ink-2 flex items-center gap-1.5 tap-scale"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{editMode ? 'Done' : 'Edit'}</span>
          </button>
        </div>

        {/* Trigger quick-add suggestions */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {profile.triggers.map((tr) => {
            const sug = TRIGGER_SUGGESTIONS[tr];
            return (
              <button
                key={tr}
                type="button"
                onClick={() => addTask(sug.title, sug.timeLabel)}
                className="shrink-0 min-h-[40px] rounded-full surface-card px-3.5 py-2 text-xs font-medium text-ink-2 hover:text-ink tap-scale"
              >
                + {sug.title}
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5">
          {tasks.map((task, idx) => (
            <div
              key={task.id}
              className="surface-card rounded-3xl px-4 py-3.5 flex items-center gap-3"
            >
              <button
                type="button"
                onClick={() => toggleTask(task)}
                aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
                className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center shrink-0 tap-scale"
              >
                <span
                  className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${
                    task.completed
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                      : 'border-[var(--accent)]/50'
                  }`}
                >
                  {task.completed && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                </span>
              </button>

              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-semibold text-sage tabular-nums">{task.timeLabel}</div>
                <div
                  className={`text-sm font-medium leading-snug ${
                    task.completed ? 'line-through text-ink-3' : 'text-ink'
                  }`}
                >
                  {task.title}
                </div>
              </div>

              {editMode && (
                <div className="flex items-center shrink-0 -mr-1">
                  <button
                    type="button"
                    onClick={() => moveTask(idx, -1)}
                    disabled={idx === 0}
                    aria-label="Move up"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-ink-2 disabled:opacity-30 tap-scale"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveTask(idx, 1)}
                    disabled={idx === tasks.length - 1}
                    aria-label="Move down"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-ink-2 disabled:opacity-30 tap-scale"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTask(task.id)}
                    aria-label="Delete task"
                    className="w-9 h-9 rounded-full flex items-center justify-center text-clay tap-scale"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Add Activity */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void addTask();
          }}
          className="surface-card rounded-3xl p-2.5 flex items-center gap-2"
        >
          <input
            type="time"
            value={newTime}
            onChange={(e) => setNewTime(e.target.value)}
            aria-label="Activity time"
            className="w-[116px] shrink-0 rounded-2xl surface-subtle px-2.5 py-2.5 text-xs font-semibold text-ink border border-hairline"
          />
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add habit..."
            className="flex-1 min-w-0 rounded-2xl surface-subtle px-3 py-2.5 text-sm text-ink placeholder:text-ink-3 border border-hairline outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={!newTitle.trim()}
            aria-label="Add activity"
            className="w-11 h-11 rounded-2xl btn-primary flex items-center justify-center disabled:opacity-40 shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>
        </form>
      </section>

      {/* Unified Daily Allowance Schedule */}
      <section className="surface-card rounded-3xl p-5 space-y-3.5">
        <button
          type="button"
          onClick={() => setShowCutdown((v) => !v)}
          className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left tap-scale"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-ink">Daily allowance</h2>
              {savedToast && (
                <span className="rounded-full bg-[var(--accent)] text-[var(--accent-ink)] px-2.5 py-0.5 text-[10px] font-semibold">
                  Saved
                </span>
              )}
            </div>
            <p className="text-xs text-ink-2 mt-0.5">
              {daysUntilQuit > 0
                ? profile.approach === 'cold_turkey'
                  ? `Cold turkey in ${daysUntilQuit} day${daysUntilQuit === 1 ? '' : 's'} (start ${profile.cigarettesPerDay}/day)`
                  : `Taper from ${profile.cigarettesPerDay}/day to 0 over ${daysUntilQuit} day${daysUntilQuit === 1 ? '' : 's'}`
                : 'Quit Day reached — 0 cigarettes/day'}
            </p>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-ink-3 transition-transform duration-200 shrink-0 ${showCutdown ? 'rotate-180' : ''}`}
          />
        </button>

        {showCutdown && (
          <div className="space-y-2.5">
            {hasCustomCaps && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={resetCustomCaps}
                  className="text-xs font-semibold text-sage flex items-center gap-1 py-1 tap-scale"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset custom caps</span>
                </button>
              </div>
            )}
            <div className="max-h-64 overflow-y-auto space-y-2 pr-0.5">
              {dailyCutdown.map((d) => (
                <div
                  key={d.date}
                  className={`rounded-2xl px-3.5 py-2 flex items-center justify-between gap-2 text-xs ${
                    d.isQuitDay
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                      : d.isToday
                        ? 'bg-sage-soft border border-[var(--accent)]/30 text-ink font-semibold'
                        : 'surface-subtle text-ink'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="tabular-nums font-semibold">{formatShortLocalDate(d.date)}</span>
                    {d.isToday && !d.isQuitDay && (
                      <span className="rounded-full bg-[var(--accent)] text-[var(--accent-ink)] px-2 py-0.5 text-[10px]">
                        Today
                      </span>
                    )}
                    {d.isQuitDay && (
                      <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px]">Quit Day</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0 tabular-nums">
                    <button
                      type="button"
                      onClick={() => updateDayLimit(d.date, d.limit - 1)}
                      aria-label={`Decrease cap for ${d.date}`}
                      className={`w-10 h-10 rounded-full flex items-center justify-center tap-scale ${
                        d.isQuitDay ? 'bg-white/20 text-white' : 'surface-card text-ink'
                      }`}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-semibold min-w-[3.4rem] text-center">
                      {d.limit === 0 ? '0 cigs' : `${d.limit}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateDayLimit(d.date, d.limit + 1)}
                      aria-label={`Increase cap for ${d.date}`}
                      className={`w-10 h-10 rounded-full flex items-center justify-center tap-scale ${
                        d.isQuitDay ? 'bg-white/20 text-white' : 'surface-card text-ink'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* NRT Support Tracker with Undo */}
      <section className="surface-card rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">NRT log (optional)</h2>
            <p className="text-xs text-ink-2">Track patches, gum, or lozenges</p>
          </div>
          <span className="text-xs font-semibold text-sage tabular-nums">
            {totalNrtMg > 0 ? `${totalNrtMg}mg today` : '0 logged'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['patch', 'Patch 14mg', 14],
              ['gum', 'Gum 2mg', 2],
              ['lozenge', 'Lozenge 2mg', 2]
            ] as const
          ).map(([type, label, mg]) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                triggerSubtleHaptic(10);
                void db.nrtLogs.add({ date: today, type, mg, createdAt: new Date().toISOString() });
              }}
              className="min-h-[44px] rounded-2xl btn-secondary px-2 py-2 text-xs font-semibold"
            >
              + {label}
            </button>
          ))}
        </div>

        {todayNrt.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {todayNrt.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => item.id != null && db.nrtLogs.delete(item.id)}
                title="Tap to remove"
                className="inline-flex items-center gap-1 rounded-full bg-sage-soft text-sage px-3 py-1 text-[11px] font-semibold tap-scale"
              >
                <span className="capitalize">{item.type}</span>
                <span className="tabular-nums">{item.mg}mg</span>
                <X className="w-3 h-3 opacity-70" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Editable Quit Plan Phases */}
      <section className="surface-card rounded-3xl p-5 space-y-3">
        <button
          type="button"
          onClick={() => setShowPlan((v) => !v)}
          className="w-full min-h-[44px] flex items-center justify-between text-left tap-scale"
        >
          <div>
            <h2 className="text-base font-semibold text-ink">Quit plan phases</h2>
            <p className="text-xs text-ink-2">{phases.length} milestones from prep to staying free</p>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-ink-3 transition-transform duration-200 ${showPlan ? 'rotate-180' : ''}`}
          />
        </button>

        {showPlan && (
          <div className="space-y-2.5 pt-1">
            {phases.map((p) => {
              const isCurrent = today >= p.startDate && today <= p.endDate;
              return (
                <div
                  key={p.id}
                  className={`rounded-2xl p-4 border space-y-2 ${
                    isCurrent ? 'bg-sage-soft border-[var(--accent)]/35' : 'surface-subtle border-hairline'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-sm text-ink truncate">{p.title}</span>
                      {isCurrent && (
                        <span className="rounded-full bg-[var(--accent)] text-[var(--accent-ink)] px-2 py-0.5 text-[10px] font-semibold shrink-0">
                          Now
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-medium text-ink-2 shrink-0 tabular-nums">
                      {p.dailyCigaretteLimit === 0 ? '0 / day' : `Max ${p.dailyCigaretteLimit}`}
                    </span>
                  </div>
                  <div className="text-[11px] text-ink-3 tabular-nums">
                    {formatShortLocalDate(p.startDate)} – {formatShortLocalDate(p.endDate)}
                  </div>
                  <textarea
                    rows={2}
                    defaultValue={p.focus}
                    onBlur={(e) => {
                      if (p.id != null) {
                        void db.planPhases.update(p.id, { focus: e.target.value });
                        flashSaved();
                      }
                    }}
                    className="field-input text-xs leading-relaxed py-2"
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
