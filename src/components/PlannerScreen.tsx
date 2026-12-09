import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Flame, Plus, Trash2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type NrtLog, type PlannerTask, type UserProfile } from '../db';
import { generateDailyCutdownPlan, generateDailyTasks, TRIGGER_SUGGESTIONS } from '../lib/planGenerator';
import { updateAppBadge } from '../lib/stats';

const EMPTY_NRT: NrtLog[] = [];

interface Props {
  profile: UserProfile;
}

export function PlannerScreen({ profile }: Props) {
  const today = new Date().toISOString().slice(0, 10);
  const [newTitle, setNewTitle] = useState('');
  const [newTime, setNewTime] = useState('14:00');
  const [showPlan, setShowPlan] = useState(true);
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
          db.tasks.bulkAdd(generateDailyTasks(today, profile.triggers));
        }
      });
  }, [today, profile.triggers]);

  const completed = tasks.filter((t) => t.completed).length;
  const remaining = Math.max(0, tasks.length - completed);
  const pct = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;

  useEffect(() => {
    updateAppBadge(remaining);
  }, [remaining]);

  // Calculate streak of days with at least one completed task
  const completedDates = new Set(allTasks.filter((t) => t.completed).map((t) => t.date));
  let streak = 0;
  const cursor = new Date();
  while (completedDates.has(cursor.toISOString().slice(0, 10)) && streak < 3650) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  const toggleTask = async (task: PlannerTask) => {
    if (task.id != null) await db.tasks.update(task.id, { completed: !task.completed });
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

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset = circumference - (pct / 100) * circumference;

  const dailyCutdown = generateDailyCutdownPlan(
    profile.quitDate,
    profile.cigarettesPerDay,
    new Date(),
    profile.customDailyLimits
  );
  const daysUntilQuit = Math.max(0, dailyCutdown.length - 1);
  const avgCutPerDay = daysUntilQuit > 0 ? (profile.cigarettesPerDay / daysUntilQuit).toFixed(1) : String(profile.cigarettesPerDay);

  const updateDayLimit = async (date: string, nextLimit: number) => {
    const clamped = Math.max(0, Math.min(200, Math.round(nextLimit)));
    await db.profile.update('me', {
      customDailyLimits: { ...(profile.customDailyLimits ?? {}), [date]: clamped }
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1500);
  };

  return (
    <div className="space-y-5 pb-6">
      <header className="pt-2 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Daily Planner</h1>
          <p className="text-xs text-[#5a7068] dark:text-[#9cb2a9]">Gentle structure around your triggers</p>
        </div>
        <div className="flex items-center gap-1.5 rounded-2xl bg-[#f1e8dc] dark:bg-[#2b2620] px-3 py-2 text-xs font-extrabold text-[#8a6539] dark:text-[#e3c396]">
          <Flame className="w-4 h-4" />
          <span>{streak}d streak</span>
        </div>
      </header>

      {/* Completion Ring */}
      <section className="rounded-[28px] calm-gradient p-5 flex items-center gap-4 border border-[#5d7666]/15 dark:border-white/10">
        <svg width="84" height="84" className="-rotate-90 shrink-0" aria-label={`${pct}% complete`}>
          <circle cx="42" cy="42" r={radius} stroke="currentColor" strokeWidth="8" fill="none" className="text-black/10 dark:text-white/10" />
          <circle
            cx="42"
            cy="42"
            r={radius}
            stroke="#4d6b59"
            strokeWidth="8"
            strokeLinecap="round"
            fill="none"
            strokeDasharray={circumference}
            strokeDashoffset={strokeOffset}
            className="transition-all duration-500"
          />
        </svg>
        <div className="flex-1 min-w-0">
          <div className="font-display text-2xl font-semibold">{pct}% done</div>
          <div className="text-xs text-[#4a5d56] dark:text-[#b7c7c0] mt-0.5">
            {remaining === 0 ? 'Every step complete today. Well done.' : `${remaining} gentle step${remaining === 1 ? '' : 's'} left today`}
          </div>
        </div>
        <img
          src={`${import.meta.env.BASE_URL}illustrations/planner-sprout.svg`}
          alt="Hand-drawn open journal with botanical sprig"
          className="w-20 h-14 object-contain handdrawn-img shrink-0"
        />
      </section>

      {/* Day-by-Day Cutdown Plan to Quit Day */}
      <section className="organic-card rounded-[28px] p-5 space-y-3">
        <button
          type="button"
          onClick={() => setShowCutdown((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-left tap-scale"
        >
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5a7068] dark:text-[#9cb2a9] flex items-center gap-2">
              <span>Daily Cutdown Plan</span>
              {savedToast && (
                <span className="rounded-full bg-[#446353] text-[#fdfaf4] px-2 py-0.5 text-[10px] font-bold">
                  Saved
                </span>
              )}
            </div>
            <div className="text-sm font-bold mt-0.5">
              {daysUntilQuit > 0
                ? `Cut ~${avgCutPerDay} cigs/day · ${daysUntilQuit}d to Quit Day`
                : 'Quit Day reached · 0 cigarettes/day'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="rounded-full bg-[#e5eee6] dark:bg-[#1f3026] text-[#446353] dark:text-[#9fc5b5] px-2.5 py-1 text-[11px] font-bold">
              Start: {profile.cigarettesPerDay}/day
            </span>
            <span className="text-xs font-semibold opacity-70">{showCutdown ? 'Hide' : 'Show'}</span>
          </div>
        </button>

        {showCutdown && (
          <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
          {dailyCutdown.map((d) => (
            <div
              key={d.date}
              className={`rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                d.isQuitDay
                  ? 'bg-[#446353] text-[#fdfaf4] font-bold'
                  : d.isToday
                    ? 'bg-[#e5eee6] dark:bg-[#1f3026] border border-[#446353]/35 font-semibold'
                    : 'bg-[#f6f4ef] dark:bg-[#141b19]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="tabular-nums opacity-75">Day {d.dayNumber}</span>
                <span className="tabular-nums font-semibold">{d.date}</span>
                {d.isToday && !d.isQuitDay && (
                  <span className="rounded-full bg-[#446353] text-[#fdfaf4] px-2 py-0.5 text-[10px]">Today</span>
                )}
                {d.isQuitDay && (
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px]">Quit Day</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                {d.cutFromYesterday > 0 && (
                  <span className={d.isQuitDay ? 'text-white/85' : 'text-[#446353] dark:text-[#9fc5b5]'}>
                    -{d.cutFromYesterday}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => updateDayLimit(d.date, d.limit - 1)}
                  aria-label={`Decrease limit for ${d.date}`}
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-bold tap-scale ${
                    d.isQuitDay ? 'bg-white/20 text-white' : 'bg-black/8 dark:bg-white/10'
                  }`}
                >
                  -
                </button>
                <span className="font-bold min-w-[3.5rem] text-center">
                  {d.limit === 0 ? '0 cigs' : `${d.limit} cigs`}
                </span>
                <button
                  type="button"
                  onClick={() => updateDayLimit(d.date, d.limit + 1)}
                  aria-label={`Increase limit for ${d.date}`}
                  className={`w-6 h-6 rounded-full flex items-center justify-center font-bold tap-scale ${
                    d.isQuitDay ? 'bg-white/20 text-white' : 'bg-black/8 dark:bg-white/10'
                  }`}
                >
                  +
                </button>
              </div>
            </div>
          ))}
          </div>
        )}
      </section>

      {/* Smart Trigger Suggestions */}
      <section className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">Smart Suggestions</div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {profile.triggers.map((tr) => {
            const sug = TRIGGER_SUGGESTIONS[tr];
            return (
              <button
                key={tr}
                type="button"
                onClick={() => addTask(sug.title, sug.timeLabel)}
                className="shrink-0 rounded-2xl bg-white dark:bg-[#1c2623] border border-black/5 dark:border-white/10 px-3.5 py-2.5 text-xs font-semibold text-left tap-scale"
              >
                + {sug.title}
              </button>
            );
          })}
        </div>
      </section>

      {/* Timeline Tasks */}
      <section className="space-y-2.5">
        {tasks.map((task, idx) => (
          <div
            key={task.id}
            className="rounded-2xl bg-white dark:bg-[#1c2623] p-3.5 border border-black/5 dark:border-white/10 flex items-center gap-3"
          >
            <button
              type="button"
              onClick={() => toggleTask(task)}
              aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
              className={`w-7 h-7 min-h-0 rounded-full border-2 flex items-center justify-center shrink-0 tap-scale ${
                task.completed ? 'bg-[#5a8272] border-[#5a8272] text-white' : 'border-[#84a9ac]'
              }`}
            >
              {task.completed && <Check className="w-4 h-4" />}
            </button>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-bold text-[#5a7068] dark:text-[#9cb2a9]">{task.timeLabel}</div>
              <div className={`text-sm font-semibold ${task.completed ? 'line-through opacity-55' : ''}`}>{task.title}</div>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => moveTask(idx, -1)} aria-label="Move up" className="p-2 opacity-60 hover:opacity-100">
                <ArrowUp className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => moveTask(idx, 1)} aria-label="Move down" className="p-2 opacity-60 hover:opacity-100">
                <ArrowDown className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => deleteTask(task.id)} aria-label="Delete task" className="p-2 opacity-60 hover:text-rose-500">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </section>

      {/* Add Task */}
      <div className="rounded-2xl bg-white dark:bg-[#1c2623] p-3 border border-black/5 dark:border-white/10 flex gap-2">
        <input
          type="time"
          value={newTime}
          onChange={(e) => setNewTime(e.target.value)}
          className="rounded-xl bg-[#f6f4ef] dark:bg-[#141b19] px-2.5 py-2 text-xs font-semibold outline-none"
        />
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a supportive activity..."
          className="flex-1 rounded-xl bg-[#f6f4ef] dark:bg-[#141b19] px-3 py-2 text-sm outline-none"
        />
        <button
          type="button"
          onClick={() => addTask()}
          aria-label="Add activity"
          className="rounded-xl bg-[#5a8272] text-white px-3.5 flex items-center justify-center tap-scale"
        >
          <Plus className="w-5 h-5" />
        </button>
      </div>

      {/* NRT Patch / Gum Gentle Tracker */}
      <section className="organic-card rounded-3xl p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">
            NRT Support (Optional)
          </span>
          <span className="text-xs font-semibold text-[#446353] dark:text-[#9fc5b5]">
            {todayNrt.length} logged today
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
              onClick={() =>
                db.nrtLogs.add({ date: today, type, mg, createdAt: new Date().toISOString() })
              }
              className="rounded-2xl bg-[#f3ede2] dark:bg-[#141b16] py-2.5 px-2 text-[11px] font-semibold tap-scale"
            >
              + {label}
            </button>
          ))}
        </div>
      </section>

      {/* Editable Quit Plan Phases */}
      <section className="pt-2">
        <button
          type="button"
          onClick={() => setShowPlan((v) => !v)}
          className="w-full rounded-2xl lavender-gradient px-4 py-3 text-sm font-bold text-left flex items-center justify-between tap-scale"
        >
          <span>Personalized Quit Plan Phases ({phases.length})</span>
          <span className="text-xs opacity-75">{showPlan ? 'Hide' : 'View / Edit'}</span>
        </button>
        {showPlan && (
          <div className="mt-3 space-y-2.5">
            {phases.map((p) => {
              const isCurrent = today >= p.startDate && today <= p.endDate;
              return (
                <div
                  key={p.id}
                  className={`rounded-3xl p-4 border space-y-2 ${
                    isCurrent
                      ? 'bg-[#e5eee6] dark:bg-[#1f3026] border-[#446353]/40'
                      : 'organic-card'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm">{p.title}</span>
                      {isCurrent && (
                        <span className="rounded-full bg-[#446353] text-[#fdfaf4] px-2 py-0.5 text-[10px] font-semibold">
                          Active
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-[#5a7068] dark:text-[#9cb2a9]">
                      {p.dailyCigaretteLimit === 0 ? '0 / day' : `Max ${p.dailyCigaretteLimit} / day`}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#667a6f] dark:text-[#98aba0]">
                    {p.startDate} to {p.endDate}
                  </div>
                  <textarea
                    rows={2}
                    defaultValue={p.focus}
                    onBlur={(e) => p.id != null && db.planPhases.update(p.id, { focus: e.target.value })}
                    className="w-full rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] p-2.5 text-xs leading-relaxed outline-none"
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
