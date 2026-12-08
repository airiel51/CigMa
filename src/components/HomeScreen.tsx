import { useEffect, useState } from 'react';
import { Bookmark, ChevronDown, ChevronRight, Heart, Share2, Wind } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type MoodCheckin, type PlannerTask, type UserProfile } from '../db';
import { calculateQuitStats } from '../lib/stats';
import { getTimeOfDay, type Tip } from '../lib/tipEngine';
import { encryptText } from '../lib/crypto';
import { en } from '../i18n/en';

const EMPTY_TASKS: PlannerTask[] = [];

interface Props {
  profile: UserProfile;
  currentTip: Tip;
  isFavorite: boolean;
  isSaved: boolean;
  onToggleFavorite: (id: string) => void;
  onToggleSaved: (id: string) => void;
  onOpenSos: () => void;
  onOpenPlanner: () => void;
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
  onOpenPlanner
}: Props) {
  const [now, setNow] = useState(() => new Date());
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [mood, setMood] = useState<MoodCheckin['mood']>('calm');
  const [cravingLevel, setCravingLevel] = useState(3);
  const [note, setNote] = useState('');
  const [checkedIn, setCheckedIn] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const tasks = useLiveQuery(() => db.tasks.where('date').equals(today).toArray(), [today], EMPTY_TASKS);
  const completedCount = tasks.filter((t) => t.completed).length;

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const stats = calculateQuitStats(profile, now);
  const tod = getTimeOfDay(now);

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
