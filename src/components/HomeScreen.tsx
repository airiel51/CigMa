import { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, ChevronDown, ChevronRight, Clock, Heart, Minus, Plus, Share2, Wind } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type DailyLog, type MoodCheckin, type PlanPhase, type PlannerTask, type UserProfile } from '../db';
import { calculateQuitStats } from '../lib/stats';
import { generateDailyCutdownPlan, getTodayPhase, TRIGGER_SUGGESTIONS } from '../lib/planGenerator';
import { getTimeOfDay, type Tip } from '../lib/tipEngine';
import { encryptText } from '../lib/crypto';
import { syncWidgetSnapshot } from '../lib/widgetSync';
import { en } from '../i18n/en';

const EMPTY_TASKS: PlannerTask[] = [];
const EMPTY_PHASES: PlanPhase[] = [];

interface Props {
  profile: UserProfile;
  currentTip: Tip;
  isFavorite: boolean;
  isSaved: boolean;
  onToggleFavorite: (id: string) => void;
  onToggleSaved: (id: string) => void;
  onOpenSos: () => void;
  onOpenPlanner: () => void;
  autoOpenSmokeLog?: boolean;
  onConsumedAutoOpenSmokeLog?: () => void;
}

const MOODS: { id: MoodCheckin['mood']; emoji: string; label: string }[] = [
  { id: 'calm', emoji: '🌿', label: 'Calm' },
  { id: 'hopeful', emoji: '🌤️', label: 'Hopeful' },
  { id: 'proud', emoji: '✨', label: 'Proud' },
  { id: 'tired', emoji: '🌙', label: 'Tired' },
  { id: 'anxious', emoji: '🌊', label: 'Anxious' },
  { id: 'irritable', emoji: '☁️', label: 'Restless' }
];

export function HomeScreen({
  profile,
  currentTip,
  isFavorite,
  isSaved,
  onToggleFavorite,
  onToggleSaved,
  onOpenSos,
  onOpenPlanner,
  autoOpenSmokeLog = false,
  onConsumedAutoOpenSmokeLog
}: Props) {
  const [now, setNow] = useState(() => new Date());
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [mood, setMood] = useState<MoodCheckin['mood']>('calm');
  const [cravingLevel, setCravingLevel] = useState(3);
  const [note, setNote] = useState('');
  const [checkedIn, setCheckedIn] = useState(false);
  const [smokedPickerOpen, setSmokedPickerOpen] = useState(false);
  const [smokedCount, setSmokedCount] = useState(1);
  const [delaySec, setDelaySec] = useState(0);
  const [highlightSmokeLog, setHighlightSmokeLog] = useState(false);
  const smokeLogRef = useRef<HTMLElement | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const tasks = useLiveQuery(() => db.tasks.where('date').equals(today).toArray(), [today], EMPTY_TASKS);
  const phases = useLiveQuery(() => db.planPhases.toArray(), [], EMPTY_PHASES);
  const todayLogQuery = useLiveQuery(() => db.dailyLogs.get(today), [today], 'loading' as const);
  const todayLog = todayLogQuery === 'loading' ? undefined : todayLogQuery;
  const completedCount = tasks.filter((t) => t.completed).length;

  useEffect(() => {
    if (!autoOpenSmokeLog || todayLogQuery === 'loading') return;
    setSmokedCount(todayLog?.smoked ? todayLog.count : 1);
    setSmokedPickerOpen(true);
    setHighlightSmokeLog(true);
    requestAnimationFrame(() => {
      smokeLogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    onConsumedAutoOpenSmokeLog?.();
    const timer = setTimeout(() => setHighlightSmokeLog(false), 1800);
    return () => clearTimeout(timer);
  }, [autoOpenSmokeLog, todayLogQuery, todayLog, onConsumedAutoOpenSmokeLog]);

  useEffect(() => {
    const id = setInterval(() => {
      setNow(new Date());
      setDelaySec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const todayPhase = getTodayPhase(phases, today);
  const todayCutdown = generateDailyCutdownPlan(
    profile.quitDate,
    profile.cigarettesPerDay,
    now,
    profile.customDailyLimits
  ).find((d) => d.isToday);
  const dailyLimit = todayCutdown ? todayCutdown.limit : (todayPhase?.dailyCigaretteLimit ?? 0);
  const usedToday = todayLog?.count ?? 0;
  const remainingQuota = Math.max(0, dailyLimit - usedToday);
  const overLimit = usedToday > dailyLimit;
  const primaryTrigger = profile.triggers[0] ?? 'stress';
  const delayTip = TRIGGER_SUGGESTIONS[primaryTrigger].title;

  const stats = calculateQuitStats(profile, now);
  const tod = getTimeOfDay(now);

  // Countdown until today ends (midnight)
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const leftSec = Math.max(0, Math.floor((endOfDay.getTime() - now.getTime()) / 1000));
  const leftH = Math.floor(leftSec / 3600);
  const leftM = Math.floor((leftSec % 3600) / 60);
  const leftS = leftSec % 60;
  const dayPct = Math.min(100, Math.round(((86400 - leftSec) / 86400) * 100));

  const saveDailyLog = async (smoked: boolean, count: number) => {
    const entry: DailyLog = {
      date: today,
      smoked,
      count: smoked ? Math.max(1, count) : 0,
      updatedAt: new Date().toISOString()
    };
    await db.dailyLogs.put(entry);
    setSmokedPickerOpen(false);
    void syncWidgetSnapshot(profile, entry);
  };

  const shareTip = async () => {
    const text = `CigMa Tip: ${currentTip.title} — ${currentTip.body}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'CigMa Tip', text });
      } catch {
        // user cancelled
      }
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }
  };

  const saveCheckin = async () => {
    const encrypted = await encryptText(note.trim());
    await db.checkins.add({
      createdAt: new Date().toISOString(),
      mood,
      cravingLevel,
      note: encrypted
    });
    setNote('');
    setCheckedIn(true);
    setTimeout(() => {
      setCheckedIn(false);
      setCheckinOpen(false);
    }, 1200);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Minimal editorial header with CigMa logo */}
      <header className="pt-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-[#6a7d71] dark:text-[#98aba0] font-semibold">
            {en.greetings[tod]}
          </p>
          <h1 className="text-3xl font-semibold mt-0.5">{profile.name}</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <img
            src={`${import.meta.env.BASE_URL}icons/cigma-logo.svg`}
            alt="CigMa logo"
            className="w-11 h-11 rounded-2xl shadow-xs"
          />
        </div>
      </header>

      {/* Single Hero Card: Smoke-Free Sanctuary + Primary SOS Action */}
      <section className="rounded-[32px] calm-gradient p-6 border border-[#5d7666]/12 dark:border-white/10 space-y-5">
        <div className="text-center space-y-1.5 pt-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5d7366] dark:text-[#9cb2a6]">
            Smoke-Free
          </div>
          <div className="font-display text-5xl font-semibold tabular-nums tracking-tight">
            {stats.days} <span className="text-2xl font-normal opacity-75">days</span>
          </div>
          <div className="text-sm font-medium text-[#54695d] dark:text-[#b4c5bc] tabular-nums">
            {String(stats.hours).padStart(2, '0')}h {String(stats.minutes).padStart(2, '0')}m · {profile.currency}
            {stats.moneySaved.toFixed(0)} saved · {stats.cigarettesAvoided} avoided
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSos}
          className="w-full rounded-full py-4 px-5 bg-[#446353] hover:bg-[#3a5547] text-[#fdfaf4] font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm tap-scale"
        >
          <Wind className="w-4 h-4" />
          <span>Craving right now? Take a calm breath</span>
        </button>

        {/* Day countdown timer */}
        <div className="pt-1 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#54695d] dark:text-[#a8bab0]">
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Time left in today
            </span>
            <span className="tabular-nums font-semibold">
              {String(leftH).padStart(2, '0')}h {String(leftM).padStart(2, '0')}m {String(leftS).padStart(2, '0')}s
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
            <div className="h-full bg-[#446353] rounded-full transition-all duration-1000" style={{ width: `${dayPct}%` }} />
          </div>
        </div>
      </section>

      {/* Daily Strict Allowance + Smoke Check-In */}
      <section
        ref={smokeLogRef}
        className={`organic-card rounded-[28px] p-5 space-y-3.5 transition-shadow duration-500 ${
          highlightSmokeLog ? 'ring-2 ring-[#446353] shadow-md' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6b8275] dark:text-[#9cb2a6]">
              {todayPhase ? todayPhase.title : 'Today’s Strict Plan'}
            </span>
            <div className="text-sm font-semibold mt-0.5">
              {dailyLimit === 0
                ? 'Strict cap: 0 cigarettes today'
                : overLimit
                  ? `Over daily cap (${usedToday}/${dailyLimit})`
                  : `${remainingQuota} of ${dailyLimit} allowance left today`}
            </div>
          </div>
          {/* Animated allowance ring */}
          <svg width="46" height="46" className="-rotate-90 shrink-0" aria-label="Daily allowance ring">
            <circle cx="23" cy="23" r="18" stroke="currentColor" strokeWidth="4" fill="none" className="text-black/10 dark:text-white/10" />
            <circle
              cx="23"
              cy="23"
              r="18"
              stroke={overLimit ? '#cf8163' : '#446353'}
              strokeWidth="4"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={2 * Math.PI * 18}
              strokeDashoffset={
                2 * Math.PI * 18 * (1 - Math.min(1, dailyLimit > 0 ? usedToday / dailyLimit : usedToday > 0 ? 1 : 0))
              }
              className="transition-all duration-500"
            />
          </svg>
        </div>

        {/* 10-Minute Delay Rule Banner */}
        {delaySec > 0 ? (
          <div className="rounded-2xl lavender-gradient p-3.5 text-xs space-y-1">
            <div className="flex items-center justify-between font-bold">
              <span>10-Minute Delay Active</span>
              <span className="tabular-nums">
                {String(Math.floor(delaySec / 60)).padStart(2, '0')}:{String(delaySec % 60).padStart(2, '0')}
              </span>
            </div>
            <p className="text-[#4a5d56] dark:text-[#b7c7be]">Do this now: {delayTip}</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setDelaySec(600)}
            className="w-full rounded-2xl border border-[#446353]/25 py-2.5 px-3 text-xs font-semibold text-[#446353] dark:text-[#9fc5b5] tap-scale"
          >
            Start mandatory 10-minute delay before smoking
          </button>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => saveDailyLog(false, 0)}
            className={`rounded-2xl py-3 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 tap-scale ${
              todayLog && !todayLog.smoked
                ? 'bg-[#446353] text-[#fdfaf4]'
                : 'bg-[#f3ede2] dark:bg-[#141b16]'
            }`}
          >
            <Check className="w-4 h-4" />
            <span>Smoke-free (0)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSmokedCount(todayLog?.smoked ? todayLog.count : 1);
              setSmokedPickerOpen((v) => !v);
            }}
            className={`rounded-2xl py-3 px-3 text-xs font-semibold tap-scale ${
              todayLog?.smoked
                ? 'bg-[#cf8163] text-[#fdfaf4]'
                : 'bg-[#f3ede2] dark:bg-[#141b16]'
            }`}
          >
            I smoked today
          </button>
        </div>

        {smokedPickerOpen && (
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSmokedCount((c) => Math.max(1, c - 1))}
                aria-label="Decrease count"
                className="w-10 h-10 min-h-0 rounded-full bg-[#f3ede2] dark:bg-[#141b16] flex items-center justify-center tap-scale"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-10 text-center font-display text-xl font-semibold tabular-nums">{smokedCount}</span>
              <button
                type="button"
                onClick={() => setSmokedCount((c) => Math.min(60, c + 1))}
                aria-label="Increase count"
                className="w-10 h-10 min-h-0 rounded-full bg-[#f3ede2] dark:bg-[#141b16] flex items-center justify-center tap-scale"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => saveDailyLog(true, smokedCount)}
              className="rounded-full bg-[#cf8163] text-[#fdfaf4] px-5 py-2.5 text-xs font-semibold tap-scale"
            >
              Save ({smokedCount})
            </button>
          </div>
        )}

        {todayLog && !todayLog.smoked && (
          <p className="text-xs text-[#3b5a49] dark:text-[#a8d1bb] bg-[#e5eee6] dark:bg-[#1e2f25] rounded-2xl px-4 py-3 leading-relaxed">
            Well done, {profile.name}. Zero cigarettes today—right on target.
          </p>
        )}
        {todayLog && todayLog.smoked && !overLimit && (
          <p className="text-xs text-[#3b5a49] dark:text-[#a8d1bb] bg-[#e5eee6] dark:bg-[#1e2f25] rounded-2xl px-4 py-3 leading-relaxed">
            You stayed within today’s strict taper cap ({todayLog.count}/{dailyLimit}). Keep delaying each urge until midnight.
          </p>
        )}
        {todayLog && todayLog.smoked && overLimit && (
          <p className="text-xs text-[#6e4736] dark:text-[#e8c3b2] bg-[#f4e5dd] dark:bg-[#2d211c] rounded-2xl px-4 py-3 leading-relaxed">
            You went over today’s cap ({todayLog.count} vs max {dailyLimit}). Reset right now, start the 10-minute delay timer, and finish the rest of today clean.
          </p>
        )}
      </section>

      {/* Quiet Editorial Tip of the Moment */}
      <section className="organic-card rounded-[28px] p-6 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6b8275] dark:text-[#9cb2a6]">
            Moment · {currentTip.category}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleFavorite(currentTip.id)}
              aria-label="Favorite tip"
              className={`w-10 h-10 min-h-0 rounded-full flex items-center justify-center tap-scale ${
                isFavorite ? 'text-[#c26d5a]' : 'text-[#7b8d82] dark:text-[#98aba0]'
              }`}
            >
              <Heart className="w-4 h-4" fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={() => onToggleSaved(currentTip.id)}
              aria-label="Save tip"
              className={`w-10 h-10 min-h-0 rounded-full flex items-center justify-center tap-scale ${
                isSaved ? 'text-[#446353] dark:text-[#9fc5b5]' : 'text-[#7b8d82] dark:text-[#98aba0]'
              }`}
            >
              <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={shareTip}
              aria-label="Share tip"
              className="w-10 h-10 min-h-0 rounded-full flex items-center justify-center text-[#7b8d82] dark:text-[#98aba0] tap-scale"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>
        <h2 className="text-xl font-semibold leading-snug">{currentTip.title}</h2>
        <p className="text-sm text-[#52655a] dark:text-[#b7c7be] leading-relaxed">{currentTip.body}</p>
      </section>

      {/* Two clean, lightweight rows: Today's Plan + Collapsible Check-In */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={onOpenPlanner}
          className="w-full organic-card rounded-3xl px-5 py-4 flex items-center justify-between text-left tap-scale"
        >
          <div>
            <div className="text-sm font-semibold">Today&rsquo;s plan</div>
            <div className="text-xs text-[#667a6f] dark:text-[#98aba0] mt-0.5">
              {completedCount} of {tasks.length} completed
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#7b8d82]" />
        </button>

        <section className="organic-card rounded-3xl overflow-hidden">
          <button
            type="button"
            onClick={() => setCheckinOpen((o) => !o)}
            className="w-full px-5 py-4 flex items-center justify-between text-left tap-scale"
          >
            <div>
              <div className="text-sm font-semibold">How are you feeling?</div>
              <div className="text-xs text-[#667a6f] dark:text-[#98aba0] mt-0.5">Quick 10-second check-in</div>
            </div>
            <ChevronDown className={`w-4 h-4 text-[#7b8d82] transition-transform ${checkinOpen ? 'rotate-180' : ''}`} />
          </button>

          {checkinOpen && (
            <div className="px-5 pb-5 pt-1 space-y-4 border-t border-[#5d7666]/10">
              <div className="grid grid-cols-3 gap-2 pt-2">
                {MOODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMood(m.id)}
                    className={`rounded-2xl py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 tap-scale ${
                      mood === m.id
                        ? 'bg-[#446353] text-white'
                        : 'bg-[#f3ede2] dark:bg-[#141b16] text-[#3c4e43] dark:text-[#cfe0d6]'
                    }`}
                  >
                    <span>{m.emoji}</span>
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>
              <label className="block">
                <span className="text-xs text-[#667a6f] dark:text-[#98aba0]">
                  Craving level: <strong className="text-current">{cravingLevel}/10</strong>
                </span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={cravingLevel}
                  onChange={(e) => setCravingLevel(Number(e.target.value))}
                  className="w-full accent-[#446353] mt-1.5"
                />
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note (encrypted)"
                className="w-full rounded-2xl bg-[#f3ede2] dark:bg-[#141b16] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#446353]"
              />
              <button
                type="button"
                onClick={saveCheckin}
                className="w-full rounded-full bg-[#446353] text-white font-semibold py-3 text-sm tap-scale"
              >
                {checkedIn ? 'Saved' : 'Save check-in'}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
