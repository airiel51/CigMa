import { useEffect, useRef, useState } from 'react';
import {
  Award,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Heart,
  Leaf,
  Library,
  MessageCircle,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Share2,
  Sun,
  Waves,
  Wind,
  X
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  recordSmokeEvent,
  removeSmokeEvent,
  setDailySmokeCount,
  type DailyLog,
  type MoodCheckin,
  type PlanPhase,
  type PlannerTask,
  type SmokeEvent,
  type TriggerType,
  type UserProfile
} from '../db';
import { getEndOfDayCountdown, toLocalDateKey } from '../lib/dates';
import { calculateQuitStats } from '../lib/stats';
import { generateDailyCutdownPlan, getQuitStage, getTodayPhase, TRIGGER_SUGGESTIONS } from '../lib/planGenerator';
import { getTimeOfDay, type Tip } from '../lib/tipEngine';
import { encryptText } from '../lib/crypto';
import { triggerSubtleHaptic } from '../lib/soundscape';
import { syncWidgetSnapshot } from '../lib/widgetSync';
import { en } from '../i18n/en';
import { BotanicalMark } from './BotanicalMark';
import { Sheet } from './ui/Sheet';

const EMPTY_TASKS: PlannerTask[] = [];
const EMPTY_PHASES: PlanPhase[] = [];
const EMPTY_LOGS: DailyLog[] = [];
const EMPTY_EVENTS: SmokeEvent[] = [];

const ALL_TRIGGERS: (TriggerType | 'other')[] = [
  'stress',
  'coffee',
  'after_meals',
  'social',
  'boredom',
  'alcohol',
  'other'
];

const MOODS: { id: MoodCheckin['mood']; label: string; Icon: typeof Leaf }[] = [
  { id: 'calm', label: 'Calm', Icon: Leaf },
  { id: 'hopeful', label: 'Hopeful', Icon: Sun },
  { id: 'proud', label: 'Proud', Icon: Award },
  { id: 'tired', label: 'Tired', Icon: Moon },
  { id: 'anxious', label: 'Anxious', Icon: Waves },
  { id: 'irritable', label: 'Restless', Icon: Cloud }
];

interface Props {
  profile: UserProfile;
  currentTip: Tip;
  isFavorite: boolean;
  isSaved: boolean;
  savedCount: number;
  onToggleFavorite: (id: string) => void;
  onToggleSaved: (id: string) => void;
  onNextTip: () => void;
  onOpenTipsVault: () => void;
  onOpenSos: () => void;
  onOpenCompanion: () => void;
  onOpenPlanner: () => void;
  autoOpenSmokeLog?: boolean;
  onConsumedAutoOpenSmokeLog?: () => void;
}

export function HomeScreen({
  profile,
  currentTip,
  isFavorite,
  isSaved,
  savedCount,
  onToggleFavorite,
  onToggleSaved,
  onNextTip,
  onOpenTipsVault,
  onOpenSos,
  onOpenCompanion,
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

  const [logSheetOpen, setLogSheetOpen] = useState(false);
  const [logCount, setLogCount] = useState(1);
  const [logTrigger, setLogTrigger] = useState<TriggerType | 'other'>(profile.triggers[0] ?? 'stress');
  const [logNote, setLogNote] = useState('');
  const [highlightSmokeLog, setHighlightSmokeLog] = useState(false);
  const [copiedTip, setCopiedTip] = useState(false);
  const smokeLogRef = useRef<HTMLElement | null>(null);

  const today = toLocalDateKey(now);
  const tasks = useLiveQuery(() => db.tasks.where('date').equals(today).toArray(), [today], EMPTY_TASKS);
  const phases = useLiveQuery(() => db.planPhases.toArray(), [], EMPTY_PHASES);
  const allDailyLogs = useLiveQuery(() => db.dailyLogs.toArray(), [], EMPTY_LOGS);
  const todayLogQuery = useLiveQuery(() => db.dailyLogs.get(today), [today], 'loading' as const);
  const todayLog = todayLogQuery === 'loading' ? undefined : todayLogQuery;
  const todayEvents = useLiveQuery(
    () => db.smokeEvents.where('date').equals(today).reverse().toArray(),
    [today],
    EMPTY_EVENTS
  );

  // Tick every second for live countdown & persistent 10-minute delay
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Handle widget tap-to-log deep link
  useEffect(() => {
    if (!autoOpenSmokeLog || todayLogQuery === 'loading') return;
    setLogCount(1);
    setLogTrigger(profile.triggers[0] ?? 'stress');
    setLogSheetOpen(true);
    setHighlightSmokeLog(true);
    onConsumedAutoOpenSmokeLog?.();
    const timer = setTimeout(() => setHighlightSmokeLog(false), 1800);
    return () => clearTimeout(timer);
  }, [autoOpenSmokeLog, todayLogQuery, profile.triggers, onConsumedAutoOpenSmokeLog]);

  const delaySec =
    profile.delayEndsAt && profile.delayEndsAt > now.getTime()
      ? Math.ceil((profile.delayEndsAt - now.getTime()) / 1000)
      : 0;

  // Clear expired delay timestamp cleanly
  useEffect(() => {
    if (profile.delayEndsAt && profile.delayEndsAt <= now.getTime()) {
      void db.profile.update('me', { delayEndsAt: null });
    }
  }, [profile.delayEndsAt, now]);

  const startDelayTimer = async () => {
    triggerSubtleHaptic(15);
    await db.profile.update('me', { delayEndsAt: Date.now() + 10 * 60 * 1000 });
  };

  const cancelDelayTimer = async () => {
    await db.profile.update('me', { delayEndsAt: null });
  };

  const todayPhase = getTodayPhase(phases, today);
  const todayCutdown = generateDailyCutdownPlan(
    profile.quitDate,
    profile.cigarettesPerDay,
    now,
    profile.customDailyLimits,
    profile.approach
  ).find((d) => d.isToday);
  const dailyLimit = todayCutdown ? todayCutdown.limit : (todayPhase?.dailyCigaretteLimit ?? 0);
  const usedToday = todayLog?.smoked ? todayLog.count : 0;
  const remainingQuota = Math.max(0, dailyLimit - usedToday);
  const overLimit = usedToday > dailyLimit;
  const primaryTrigger = profile.triggers[0] ?? 'stress';
  const delayTip = TRIGGER_SUGGESTIONS[primaryTrigger].title;

  const stats = calculateQuitStats(profile, now, allDailyLogs);
  const stage = getQuitStage(profile.quitDate, now);
  const tod = getTimeOfDay(now);
  const dayCountdown = getEndOfDayCountdown(now);
  const completedCount = tasks.filter((t) => t.completed).length;

  const markSmokeFreeToday = async () => {
    triggerSubtleHaptic(12);
    const entry = await setDailySmokeCount(today, false, 0);
    void syncWidgetSnapshot(profile, entry, now);
  };

  const submitSmokeEvent = async () => {
    triggerSubtleHaptic(12);
    const entry = await recordSmokeEvent({
      trigger: logTrigger,
      count: logCount,
      note: logNote,
      date: today,
      now
    });
    setLogNote('');
    setLogCount(1);
    setLogSheetOpen(false);
    void syncWidgetSnapshot(profile, entry, now);
  };

  const handleUndoEvent = async (eventId?: number) => {
    if (eventId == null) return;
    const updated = await removeSmokeEvent(eventId);
    if (updated) void syncWidgetSnapshot(profile, updated, now);
  };

  const shareTip = async () => {
    const text = `CigMa: ${currentTip.title} — ${currentTip.body}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: currentTip.title, text });
        return;
      } catch {
        // cancelled
      }
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      setCopiedTip(true);
      setTimeout(() => setCopiedTip(false), 1600);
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
    triggerSubtleHaptic(12);
    setNote('');
    setCheckedIn(true);
    setTimeout(() => {
      setCheckedIn(false);
      setCheckinOpen(false);
    }, 1000);
  };

  const ringRadius = 20;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringRatio = dailyLimit > 0 ? Math.min(1, usedToday / dailyLimit) : usedToday > 0 ? 1 : 0;

  return (
    <div className="space-y-5 pb-6">
      {/* Editorial Greeting Header */}
      <header className="pt-2 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-2">{en.greetings[tod]}</p>
          <h1 className="text-3xl font-semibold text-ink truncate mt-0.5">{profile.name}</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCompanion}
            aria-label="Open Calm Companion"
            className="w-11 h-11 rounded-full surface-card flex items-center justify-center text-sage tap-scale"
          >
            <MessageCircle className="w-5 h-5" />
          </button>
          <img
            src={`${import.meta.env.BASE_URL}icons/cigma-logo.svg`}
            alt="CigMa"
            className="w-11 h-11 rounded-2xl border border-hairline"
          />
        </div>
      </header>

      {/* Adaptive Sanctuary Hero */}
      <section className="rounded-[28px] surface-hero p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-sage">
              {stats.phase === 'tapering' ? 'Taper countdown' : 'Smoke-free sanctuary'}
            </p>
            {stats.phase === 'tapering' ? (
              <div className="flex items-baseline gap-2">
                <span className="font-display text-5xl font-semibold tabular-nums tracking-tight text-ink">
                  {stats.daysUntilQuit}
                </span>
                <span className="font-display text-xl text-ink-2">
                  {stats.daysUntilQuit === 1 ? 'day to Quit Day' : 'days to Quit Day'}
                </span>
              </div>
            ) : (
              <div className="flex items-baseline gap-2">
                <span className="font-display text-5xl font-semibold tabular-nums tracking-tight text-ink">
                  {stats.days}
                </span>
                <span className="font-display text-xl text-ink-2">
                  {stats.days === 1 ? 'day' : 'days'}
                </span>
                <span className="text-sm font-medium text-ink-2 tabular-nums ml-1">
                  {String(stats.hours).padStart(2, '0')}h {String(stats.minutes).padStart(2, '0')}m
                </span>
              </div>
            )}
          </div>
          <BotanicalMark stage={stage} className="w-14 h-14 shrink-0" />
        </div>

        {/* Clean 3-stat strip */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <div className="rounded-2xl bg-white/60 dark:bg-black/20 px-3 py-2.5 border border-hairline">
            <div className="text-[11px] text-ink-2">Saved</div>
            <div className="font-display text-lg font-semibold tabular-nums text-ink mt-0.5">
              {profile.currency}
              {stats.moneySaved.toFixed(0)}
            </div>
          </div>
          <div className="rounded-2xl bg-white/60 dark:bg-black/20 px-3 py-2.5 border border-hairline">
            <div className="text-[11px] text-ink-2">Avoided</div>
            <div className="font-display text-lg font-semibold tabular-nums text-ink mt-0.5">
              {stats.cigarettesAvoided}
            </div>
          </div>
          <div className="rounded-2xl bg-white/60 dark:bg-black/20 px-3 py-2.5 border border-hairline">
            <div className="text-[11px] text-ink-2">Clean streak</div>
            <div className="font-display text-lg font-semibold tabular-nums text-ink mt-0.5">
              {stats.cleanDayStreak}d
            </div>
          </div>
        </div>

        {/* Primary SOS + Companion CTAs */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenSos}
            className="flex-1 min-h-[48px] rounded-full btn-primary px-5 py-3 text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Wind className="w-4 h-4 shrink-0" />
            <span>SOS Craving Relief</span>
          </button>
          <button
            type="button"
            onClick={onOpenCompanion}
            className="min-h-[48px] rounded-full btn-secondary px-4 py-3 text-sm font-semibold flex items-center justify-center gap-1.5 shrink-0"
          >
            <MessageCircle className="w-4 h-4 text-sage" />
            <span>Talk</span>
          </button>
        </div>

        {/* Subtle end-of-day timer */}
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between text-xs text-ink-2">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-ink-3" />
              Time left today
            </span>
            <span className="tabular-nums font-semibold text-ink">
              {String(dayCountdown.hours).padStart(2, '0')}h {String(dayCountdown.minutes).padStart(2, '0')}m{' '}
              {String(dayCountdown.seconds).padStart(2, '0')}s
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-700"
              style={{ width: `${dayCountdown.progressPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Today's Allowance & Quick Smoke Log */}
      <section
        ref={smokeLogRef}
        className={`surface-card rounded-3xl p-5 space-y-4 transition-shadow duration-500 ${
          highlightSmokeLog ? 'ring-2 ring-[var(--accent)]' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-2">
              {stats.phase === 'tapering'
                ? todayCutdown
                  ? `Taper day ${todayCutdown.dayNumber} cap`
                  : 'Today’s taper cap'
                : todayPhase
                  ? todayPhase.title
                  : 'Today’s cap'}
            </p>
            <div className="text-base font-semibold text-ink mt-0.5">
              {dailyLimit === 0
                ? usedToday === 0
                  ? 'Zero-cigarette target today'
                  : `${usedToday} logged on a zero-cap day`
                : overLimit
                  ? `Over cap (${usedToday} of ${dailyLimit})`
                  : `${remainingQuota} of ${dailyLimit} allowance left`}
            </div>
          </div>

          <svg width="50" height="50" className="-rotate-90 shrink-0" aria-label="Daily allowance ring">
            <circle
              cx="25"
              cy="25"
              r={ringRadius}
              stroke="currentColor"
              strokeWidth="4"
              fill="none"
              className="text-black/8 dark:text-white/10"
            />
            <circle
              cx="25"
              cy="25"
              r={ringRadius}
              stroke={overLimit ? 'var(--clay)' : 'var(--accent)'}
              strokeWidth="4"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={ringCirc}
              strokeDashoffset={ringCirc * (1 - ringRatio)}
              className="transition-[stroke-dashoffset] duration-500"
            />
          </svg>
        </div>

        {/* Persistent 10-Minute Delay Timer */}
        {delaySec > 0 ? (
          <div className="rounded-2xl bg-sage-soft p-4 space-y-2 border border-hairline">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-sage">10-minute pause active</span>
              <span className="font-display text-lg font-semibold tabular-nums text-ink">
                {String(Math.floor(delaySec / 60)).padStart(2, '0')}:{String(delaySec % 60).padStart(2, '0')}
              </span>
            </div>
            <p className="text-xs text-ink-2 leading-relaxed">Try now: {delayTip}</p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenSos}
                className="flex-1 min-h-[40px] rounded-full btn-primary px-3 py-2 text-xs font-semibold"
              >
                Breathe in SOS
              </button>
              <button
                type="button"
                onClick={cancelDelayTimer}
                className="min-h-[40px] rounded-full btn-secondary px-3.5 py-2 text-xs font-semibold"
              >
                End pause
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={startDelayTimer}
            className="w-full min-h-[44px] rounded-2xl border border-dashed border-[var(--accent)]/40 px-4 py-2.5 text-xs font-semibold text-sage tap-scale"
          >
            Pause 10 minutes before lighting up
          </button>
        )}

        {/* Quick Log Buttons */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={markSmokeFreeToday}
            className={`min-h-[46px] rounded-2xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 tap-scale ${
              todayLog && !todayLog.smoked
                ? 'btn-primary'
                : 'btn-secondary'
            }`}
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>Smoke-free (0)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLogCount(1);
              setLogTrigger(profile.triggers[0] ?? 'stress');
              setLogSheetOpen(true);
            }}
            className={`min-h-[46px] rounded-2xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 tap-scale ${
              todayLog?.smoked ? 'btn-clay' : 'btn-secondary'
            }`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{todayLog?.smoked ? `Smoked (${todayLog.count}) +1` : 'Log a cigarette'}</span>
          </button>
        </div>

        {/* Today's timestamped smoke chips with 1-tap undo */}
        {todayEvents.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {todayEvents.slice(0, 6).map((ev) => {
              const tLabel = new Date(ev.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
              });
              const trigName = ev.trigger === 'other' ? 'Other' : en.triggers[ev.trigger];
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => handleUndoEvent(ev.id)}
                  title="Tap to remove this entry"
                  className="inline-flex items-center gap-1.5 rounded-full bg-clay-soft text-[var(--clay-ink)] px-3 py-1.5 text-[11px] font-medium tap-scale"
                >
                  <span className="tabular-nums">{tLabel}</span>
                  <span>{trigName}</span>
                  <X className="w-3 h-3 opacity-70" />
                </button>
              );
            })}
          </div>
        )}

        {/* Calm status feedback */}
        {todayLog && !todayLog.smoked && (
          <p className="text-xs text-sage bg-sage-soft rounded-2xl px-4 py-3 leading-relaxed">
            Zero cigarettes logged today. Keep your evening easy.
          </p>
        )}
        {todayLog && todayLog.smoked && !overLimit && (
          <p className="text-xs text-sage bg-sage-soft rounded-2xl px-4 py-3 leading-relaxed">
            Inside today&rsquo;s cap ({todayLog.count} of {dailyLimit}). Space out the next urge with a 10-minute pause.
          </p>
        )}
        {todayLog && todayLog.smoked && overLimit && (
          <p className="text-xs text-[var(--clay-ink)] bg-clay-soft rounded-2xl px-4 py-3 leading-relaxed">
            Over today&rsquo;s cap ({todayLog.count} vs {dailyLimit}). Stop here, drink cold water, and start a fresh 10-minute pause.
          </p>
        )}
      </section>

      {/* Editorial Tip of the Moment */}
      <section className="surface-card rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-sage capitalize">{currentTip.category} note</span>
          <div className="flex items-center -mr-1.5">
            <button
              type="button"
              onClick={onNextTip}
              aria-label="Show another tip"
              className="w-10 h-10 rounded-full flex items-center justify-center text-ink-3 hover:text-ink tap-scale"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(currentTip.id)}
              aria-label={isFavorite ? 'Remove favorite' : 'Favorite tip'}
              className={`w-10 h-10 rounded-full flex items-center justify-center tap-scale ${
                isFavorite ? 'text-clay' : 'text-ink-3'
              }`}
            >
              <Heart className="w-4 h-4" fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={() => onToggleSaved(currentTip.id)}
              aria-label={isSaved ? 'Remove bookmark' : 'Save tip'}
              className={`w-10 h-10 rounded-full flex items-center justify-center tap-scale ${
                isSaved ? 'text-sage' : 'text-ink-3'
              }`}
            >
              <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={shareTip}
              aria-label="Share tip"
              className="w-10 h-10 rounded-full flex items-center justify-center text-ink-3 tap-scale"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>
        <h2 className="text-xl font-semibold leading-snug text-ink">{currentTip.title}</h2>
        <p className="text-sm text-ink-2 leading-relaxed">{currentTip.body}</p>
        <div className="pt-1 flex items-center justify-between border-t border-hairline">
          <button
            type="button"
            onClick={onOpenTipsVault}
            className="min-h-[40px] -ml-1 px-1 text-xs font-semibold text-sage flex items-center gap-1.5 tap-scale"
          >
            <Library className="w-3.5 h-3.5" />
            <span>Browse tips library{savedCount > 0 ? ` (${savedCount} saved)` : ''}</span>
          </button>
          {copiedTip && <span className="text-xs text-sage font-medium">Copied</span>}
        </div>
      </section>

      {/* Lightweight Action Rows */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={onOpenPlanner}
          className="w-full min-h-[60px] surface-card rounded-3xl px-5 py-4 flex items-center justify-between text-left tap-scale"
        >
          <div>
            <div className="text-sm font-semibold text-ink">Today&rsquo;s plan</div>
            <div className="text-xs text-ink-2 mt-0.5">
              {completedCount} of {tasks.length} steps completed
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-ink-3 shrink-0" />
        </button>

        <section className="surface-card rounded-3xl overflow-hidden">
          <button
            type="button"
            onClick={() => setCheckinOpen((o) => !o)}
            className="w-full min-h-[60px] px-5 py-4 flex items-center justify-between text-left tap-scale"
          >
            <div>
              <div className="text-sm font-semibold text-ink">How are you feeling?</div>
              <div className="text-xs text-ink-2 mt-0.5">10-second mood and craving check-in</div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-ink-3 transition-transform duration-200 ${checkinOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {checkinOpen && (
            <div className="px-5 pb-5 pt-3 space-y-4 border-t border-hairline">
              <div className="grid grid-cols-3 gap-2">
                {MOODS.map(({ id, label, Icon }) => {
                  const active = mood === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMood(id)}
                      className={`min-h-[44px] rounded-2xl px-2 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 tap-scale ${
                        active ? 'btn-primary' : 'btn-secondary'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <label className="block space-y-1.5">
                <div className="flex items-center justify-between text-xs text-ink-2">
                  <span>Craving intensity</span>
                  <strong className="text-ink tabular-nums">{cravingLevel} / 10</strong>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={cravingLevel}
                  onChange={(e) => setCravingLevel(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note (encrypted on device)"
                className="field-input text-sm"
              />

              <button
                type="button"
                onClick={saveCheckin}
                className="w-full min-h-[46px] rounded-full btn-primary text-sm font-semibold"
              >
                {checkedIn ? 'Check-in saved' : 'Save check-in'}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Bottom Sheet: Log a Cigarette with Trigger & Pause Option */}
      <Sheet
        open={logSheetOpen}
        onClose={() => setLogSheetOpen(false)}
        title="Log a cigarette"
        subtitle="Tracking triggers helps spot your toughest time windows."
      >
        <div className="space-y-5">
          {delaySec === 0 && (
            <div className="rounded-2xl bg-sage-soft p-3.5 flex items-center justify-between gap-3 border border-hairline">
              <div className="text-xs text-ink-2 leading-snug">
                Haven&rsquo;t lit up yet? A 10-minute pause skips most urges.
              </div>
              <button
                type="button"
                onClick={async () => {
                  await startDelayTimer();
                  setLogSheetOpen(false);
                }}
                className="shrink-0 min-h-[40px] rounded-full btn-primary px-3.5 py-2 text-xs font-semibold"
              >
                Pause 10m
              </button>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-semibold text-ink-2">What triggered this moment?</label>
            <div className="grid grid-cols-2 gap-2">
              {ALL_TRIGGERS.map((tr) => {
                const active = logTrigger === tr;
                const label = tr === 'other' ? 'Other' : en.triggers[tr];
                return (
                  <button
                    key={tr}
                    type="button"
                    onClick={() => setLogTrigger(tr)}
                    className={`min-h-[44px] rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-left flex items-center justify-between tap-scale ${
                      active ? 'btn-primary' : 'btn-secondary'
                    }`}
                  >
                    <span>{label}</span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 surface-subtle rounded-2xl p-3 border border-hairline">
            <span className="text-xs font-semibold text-ink-2 pl-1">How many?</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setLogCount((c) => Math.max(1, c - 1))}
                aria-label="Decrease count"
                className="w-11 h-11 rounded-full surface-card flex items-center justify-center tap-scale"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-8 text-center font-display text-2xl font-semibold tabular-nums text-ink">
                {logCount}
              </span>
              <button
                type="button"
                onClick={() => setLogCount((c) => Math.min(20, c + 1))}
                aria-label="Increase count"
                className="w-11 h-11 rounded-full surface-card flex items-center justify-center tap-scale"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <input
            type="text"
            value={logNote}
            onChange={(e) => setLogNote(e.target.value)}
            placeholder="Optional short note (where you were, what helped)"
            className="field-input text-sm"
          />

          <button
            type="button"
            onClick={submitSmokeEvent}
            className="w-full min-h-[48px] rounded-full btn-clay text-sm font-semibold"
          >
            Save {logCount} {logCount === 1 ? 'cigarette' : 'cigarettes'}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
