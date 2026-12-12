import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  MessageCircle,
  MessageSquareHeart,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX
} from 'lucide-react';
import { db, recordSmokeEvent, type TriggerType, type UserProfile } from '../db';
import {
  playBreathChime,
  startCalmSoundscape,
  stopCalmSoundscape,
  triggerSubtleHaptic,
  type SoundscapeMode
} from '../lib/soundscape';
import { syncWidgetSnapshot } from '../lib/widgetSync';
import { en } from '../i18n/en';

interface Props {
  profile: UserProfile;
  onClose?: () => void;
  onOpenCompanion?: () => void;
}

type SosTab = 'breathe' | 'ground' | 'surf';
type BreathMode = '478' | 'box' | 'sigh';

interface BreathPhase {
  label: string;
  seconds: number;
  scale: number;
  cue: 'in' | 'hold' | 'out';
}

const BREATH_PHASES: Record<BreathMode, BreathPhase[]> = {
  '478': [
    { label: 'Breathe in', seconds: 4, scale: 1.24, cue: 'in' },
    { label: 'Hold gently', seconds: 7, scale: 1.24, cue: 'hold' },
    { label: 'Slow exhale', seconds: 8, scale: 0.82, cue: 'out' }
  ],
  box: [
    { label: 'Breathe in', seconds: 4, scale: 1.22, cue: 'in' },
    { label: 'Hold', seconds: 4, scale: 1.22, cue: 'hold' },
    { label: 'Breathe out', seconds: 4, scale: 0.84, cue: 'out' },
    { label: 'Rest', seconds: 4, scale: 0.84, cue: 'hold' }
  ],
  sigh: [
    { label: 'Inhale', seconds: 2, scale: 1.15, cue: 'in' },
    { label: 'Top-up sniff', seconds: 1, scale: 1.28, cue: 'in' },
    { label: 'Long exhale', seconds: 6, scale: 0.8, cue: 'out' }
  ]
};

const GROUNDING_STEPS = [
  { count: 5, prompt: 'Notice 5 things you can see around you' },
  { count: 4, prompt: 'Feel 4 physical textures (chair, floor, fabric, air)' },
  { count: 3, prompt: 'Listen for 3 distinct sounds nearby or far away' },
  { count: 2, prompt: 'Name 2 scents in the room right now' },
  { count: 1, prompt: 'Take 1 slow sip of water or deep breath' }
] as const;

export function SosScreen({ profile, onClose, onOpenCompanion }: Props) {
  const [sosTab, setSosTab] = useState<SosTab>('breathe');
  const [mode, setMode] = useState<BreathMode>('478');
  const [breathRunning, setBreathRunning] = useState(true);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [phaseSec, setPhaseSec] = useState(BREATH_PHASES['478'][0].seconds);
  const [chimeOn, setChimeOn] = useState(false);
  const [soundMode, setSoundMode] = useState<SoundscapeMode>('off');

  const [groundDone, setGroundDone] = useState<boolean[]>([false, false, false, false, false]);
  const [timerRunning, setTimerRunning] = useState(true);
  const [cravingTimerSec, setCravingTimerSec] = useState(600); // 10 minutes
  const [bubbles, setBubbles] = useState<boolean[]>(() => Array(12).fill(false));

  const [trigger, setTrigger] = useState<TriggerType | 'other'>(profile.triggers[0] ?? 'stress');
  const [intensity, setIntensity] = useState(6);
  const [loggedOutcome, setLoggedOutcome] = useState<'passed' | 'distracted' | 'slipped' | null>(null);

  const chimeRef = useRef(chimeOn);
  chimeRef.current = chimeOn;

  useEffect(() => {
    return () => stopCalmSoundscape();
  }, []);

  const selectSound = (next: SoundscapeMode) => {
    setSoundMode(next);
    if (next === 'off') {
      stopCalmSoundscape();
    } else {
      startCalmSoundscape(next);
    }
  };

  // Smooth phase-locked breathing loop (no stale closure, exact transition timing)
  useEffect(() => {
    if (!breathRunning) return;
    const phases = BREATH_PHASES[mode];
    const id = setInterval(() => {
      setPhaseSec((sec) => {
        if (sec > 1) return sec - 1;
        setPhaseIdx((idx) => {
          const nextIdx = (idx + 1) % phases.length;
          const nextPhase = phases[nextIdx];
          if (chimeRef.current) playBreathChime(nextPhase.cue);
          return nextIdx;
        });
        return 0; // synced in next effect
      });
    }, 1000);
    return () => clearInterval(id);
  }, [mode, breathRunning]);

  // Keep phaseSec aligned immediately when phaseIdx rolls over
  useEffect(() => {
    const phase = BREATH_PHASES[mode][phaseIdx] ?? BREATH_PHASES[mode][0];
    setPhaseSec((prev) => (prev <= 0 ? phase.seconds : prev));
  }, [mode, phaseIdx]);

  // 10-minute cravings-pass timer
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setCravingTimerSec((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const switchMode = (next: BreathMode) => {
    setMode(next);
    setPhaseIdx(0);
    setPhaseSec(BREATH_PHASES[next][0].seconds);
  };

  const popBubble = (i: number) => {
    triggerSubtleHaptic(10);
    setBubbles((prev) => {
      const next = [...prev];
      next[i] = !next[i];
      if (next.every(Boolean)) return Array(12).fill(false);
      return next;
    });
  };

  const toggleGroundStep = (idx: number) => {
    triggerSubtleHaptic(10);
    setGroundDone((prev) => prev.map((v, i) => (i === idx ? !v : v)));
  };

  const pingBuddy = async () => {
    const text = 'Hey, riding out a 5-minute cigarette craving right now. Got two minutes to distract me?';
    if (navigator.share) {
      try {
        await navigator.share({ title: 'CigMa Buddy Check-In', text });
        return;
      } catch {
        // fallback to sms
      }
    }
    window.location.href = `sms:?&body=${encodeURIComponent(text)}`;
  };

  const logOutcome = async (outcome: 'passed' | 'distracted' | 'slipped') => {
    const elapsedMin = Math.max(1, Math.round((600 - cravingTimerSec) / 60));
    await db.cravingLogs.add({
      createdAt: new Date().toISOString(),
      trigger,
      intensity,
      outcome,
      durationMinutes: elapsedMin
    });

    if (outcome === 'slipped') {
      const updated = await recordSmokeEvent({ trigger, count: 1, note: 'Logged via SOS' });
      void syncWidgetSnapshot(profile, updated);
    }

    triggerSubtleHaptic(15);
    setLoggedOutcome(outcome);
  };

  const currentPhase = BREATH_PHASES[mode][phaseIdx] ?? BREATH_PHASES[mode][0];
  const transitionMs = Math.max(800, currentPhase.seconds * 1000);
  const mins = Math.floor(cravingTimerSec / 60);
  const secs = cravingTimerSec % 60;
  const elapsedFraction = (600 - cravingTimerSec) / 600; // 0 -> 1 over 10 min

  // Craving wave SVG marker position (peaks around 3 minutes = 0.3 of 10m)
  const waveX = 16 + elapsedFraction * 248;
  const waveY =
    elapsedFraction <= 0.3
      ? 72 - Math.sin((elapsedFraction / 0.3) * (Math.PI / 2)) * 52
      : 20 + Math.sin(((elapsedFraction - 0.3) / 0.7) * (Math.PI / 2)) * 54;

  const groundCompleted = groundDone.filter(Boolean).length;

  return (
    <div className="space-y-5 pb-6">
      <header className="pt-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to Home"
              className="w-11 h-11 rounded-full surface-card flex items-center justify-center tap-scale shrink-0"
            >
              <ArrowLeft className="w-5 h-5 text-ink" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-ink">Craving relief</h1>
            <p className="text-xs text-ink-2">Most urges peak in 3 minutes and fade.</p>
          </div>
        </div>
        {onOpenCompanion && (
          <button
            type="button"
            onClick={onOpenCompanion}
            className="min-h-[44px] rounded-full surface-card px-3.5 py-2 text-xs font-semibold text-sage flex items-center gap-1.5 tap-scale shrink-0"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Talk</span>
          </button>
        )}
      </header>

      {/* Relief Mode Switcher */}
      <div className="surface-card rounded-full p-1 grid grid-cols-3 text-xs font-semibold">
        {(
          [
            ['breathe', 'Breathe'],
            ['ground', '5-4-3-2-1'],
            ['surf', 'Urge surf']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSosTab(id)}
            className={`min-h-[40px] rounded-full transition-colors tap-scale ${
              sosTab === id ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-ink-2'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Mode 1: Exact Phase-Synchronized Breathing Sanctuary */}
      {sosTab === 'breathe' && (
        <section className="rounded-[28px] surface-hero p-6 flex flex-col items-center text-center space-y-5">
          <div className="flex flex-wrap justify-center gap-1.5">
            {(
              [
                ['478', '4-7-8 Calm'],
                ['box', 'Box 4-4-4-4'],
                ['sigh', 'Double Sigh']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => switchMode(id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold tap-scale ${
                  mode === id ? 'btn-primary' : 'surface-card text-ink-2'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Phase-synced orb */}
          <div className="relative w-60 h-60 flex items-center justify-center my-1">
            <div
              className="absolute w-40 h-40 rounded-full bg-[var(--accent)]/12"
              style={{
                transform: `scale(${breathRunning ? currentPhase.scale * 1.08 : 1})`,
                transition: `transform ${transitionMs}ms cubic-bezier(0.37, 0, 0.63, 1)`
              }}
            />
            <div
              className="w-32 h-32 rounded-full bg-[var(--accent)]/25 flex items-center justify-center"
              style={{
                transform: `scale(${breathRunning ? currentPhase.scale : 1})`,
                transition: `transform ${transitionMs}ms cubic-bezier(0.37, 0, 0.63, 1)`
              }}
            >
              <button
                type="button"
                onClick={() => setBreathRunning((r) => !r)}
                aria-label={breathRunning ? 'Pause breathing' : 'Resume breathing'}
                className="w-26 h-26 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex flex-col items-center justify-center shadow-sm tap-scale"
              >
                <span className="text-xs font-medium opacity-90">
                  {breathRunning ? currentPhase.label : 'Paused'}
                </span>
                <span className="font-display text-3xl font-semibold tabular-nums mt-0.5">
                  {phaseSec}
                </span>
              </button>
            </div>
          </div>

          {/* Soundscape & Phase Chime Controls */}
          <div className="w-full space-y-2.5 pt-1 border-t border-hairline">
            <div className="flex items-center justify-between text-xs text-ink-2 pt-2">
              <span className="flex items-center gap-1.5 font-medium">
                {soundMode === 'off' ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-sage" />}
                Ambient sound
              </span>
              <button
                type="button"
                onClick={() => setChimeOn((v) => !v)}
                className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 tap-scale ${
                  chimeOn ? 'bg-sage-soft text-sage' : 'surface-subtle text-ink-2'
                }`}
              >
                {chimeOn ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                <span>{chimeOn ? 'Chimes on' : 'Chimes off'}</span>
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['off', 'Off'],
                  ['rain', 'Rain'],
                  ['ocean', 'Ocean'],
                  ['wind', 'Wind']
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectSound(id)}
                  className={`min-h-[40px] rounded-2xl text-xs font-semibold tap-scale ${
                    soundMode === id ? 'btn-primary' : 'surface-card text-ink-2'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Mode 2: 5-4-3-2-1 Sensory Grounding */}
      {sosTab === 'ground' && (
        <section className="surface-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-ink">5-4-3-2-1 Grounding</h2>
              <p className="text-xs text-ink-2 mt-0.5">Tap each step as you finish it.</p>
            </div>
            <span className="text-xs font-semibold text-sage tabular-nums">{groundCompleted} / 5</span>
          </div>
          <div className="space-y-2">
            {GROUNDING_STEPS.map((step, idx) => {
              const done = groundDone[idx];
              return (
                <button
                  key={step.count}
                  type="button"
                  onClick={() => toggleGroundStep(idx)}
                  className={`w-full min-h-[54px] rounded-2xl p-3.5 flex items-center gap-3 text-left border transition-colors tap-scale ${
                    done
                      ? 'bg-sage-soft border-[var(--accent)]/30'
                      : 'surface-subtle border-hairline'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      done ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'surface-card text-ink'
                    }`}
                  >
                    {done ? <Check className="w-4 h-4" /> : step.count}
                  </span>
                  <span className={`text-sm leading-snug ${done ? 'line-through text-ink-2' : 'text-ink font-medium'}`}>
                    {step.prompt}
                  </span>
                </button>
              );
            })}
          </div>
          {groundCompleted === 5 && (
            <div className="rounded-2xl bg-sage-soft px-4 py-3 flex items-center justify-between gap-2 text-xs text-sage">
              <span className="font-semibold">Nicely anchored. Notice how your body feels now.</span>
              <button
                type="button"
                onClick={() => setGroundDone([false, false, false, false, false])}
                className="underline font-semibold shrink-0"
              >
                Reset
              </button>
            </div>
          )}
        </section>
      )}

      {/* Mode 3: 10-Minute Urge Surf Wave + Tactile Bubbles */}
      {sosTab === 'surf' && (
        <div className="space-y-4">
          <section className="surface-card rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-ink-2">10-minute craving wave</div>
                <div className="font-display text-3xl font-semibold tabular-nums text-ink mt-0.5">
                  {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTimerRunning((r) => !r)}
                  aria-label={timerRunning ? 'Pause timer' : 'Start timer'}
                  className="w-11 h-11 rounded-2xl btn-primary flex items-center justify-center"
                >
                  {timerRunning ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setCravingTimerSec(600)}
                  aria-label="Reset timer"
                  className="w-11 h-11 rounded-2xl btn-secondary flex items-center justify-center"
                >
                  <RotateCcw className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Classic craving wave curve */}
            <svg viewBox="0 0 280 90" className="w-full h-24" role="img" aria-label="Craving wave progress curve">
              <path
                d="M16 74 C 48 72, 66 20, 92 20 C 128 20, 178 68, 264 74"
                fill="none"
                stroke="var(--accent-text)"
                strokeOpacity="0.3"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx={waveX} cy={waveY} r="6.5" fill="var(--accent)" />
              <circle cx={waveX} cy={waveY} r="12" fill="var(--accent)" fillOpacity="0.18" />
              <text x="16" y="88" fontSize="9" fill="var(--ink-muted)">0m</text>
              <text x="82" y="12" fontSize="9" fill="var(--accent-text)">Peak ~3m</text>
              <text x="242" y="88" fontSize="9" fill="var(--ink-muted)">10m</text>
            </svg>
          </section>

          <section className="surface-card rounded-3xl p-5 space-y-3">
            <div className="text-xs font-medium text-ink-2">Keep hands busy — tap each pebble</div>
            <div className="grid grid-cols-4 gap-3">
              {bubbles.map((popped, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => popBubble(i)}
                  aria-label={`Calm pebble ${i + 1}`}
                  className={`h-14 rounded-full transition-[transform,opacity,background-color] duration-200 tap-scale ${
                    popped
                      ? 'bg-sage-soft scale-75 opacity-45'
                      : 'bg-[var(--accent)]/25 border border-[var(--accent)]/25'
                  }`}
                />
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Personal Anchor + Buddy Ping */}
      <section className="surface-card rounded-3xl p-5 space-y-3.5">
        <div>
          <div className="text-xs font-medium text-sage">Why you started</div>
          <p className="font-display text-lg text-ink mt-1 leading-snug">&ldquo;{profile.whyQuitting}&rdquo;</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={pingBuddy}
            className="min-h-[44px] rounded-full btn-secondary px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <MessageSquareHeart className="w-4 h-4 text-sage shrink-0" />
            <span>Text a friend</span>
          </button>
          {onOpenCompanion && (
            <button
              type="button"
              onClick={onOpenCompanion}
              className="min-h-[44px] rounded-full btn-secondary px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4 text-sage shrink-0" />
              <span>Coach chat</span>
            </button>
          )}
        </div>
      </section>

      {/* Log Craving Outcome */}
      <section className="surface-card rounded-3xl p-5 space-y-4">
        <div className="text-sm font-semibold text-ink">Log this wave</div>
        {loggedOutcome ? (
          <div className="flex items-start gap-2.5 rounded-2xl bg-sage-soft px-4 py-3 text-xs text-sage leading-relaxed">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {loggedOutcome === 'slipped'
                ? 'Logged and added to today’s count. No shame—take a glass of water and reset from right now.'
                : 'Wave logged. Every craving you ride out weakens the habit loop.'}
            </span>
          </div>
        ) : (
          <>
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as TriggerType | 'other')}
              aria-label="Craving trigger"
              className="field-input text-sm"
            >
              {Object.entries(en.triggers).map(([k, label]) => (
                <option key={k} value={k}>
                  Trigger: {label}
                </option>
              ))}
              <option value="other">Trigger: Other</option>
            </select>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs text-ink-2">
                <span>Peak intensity</span>
                <strong className="text-ink tabular-nums">{intensity} / 10</strong>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                className="w-full accent-[var(--accent)]"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => logOutcome('passed')}
                className="min-h-[44px] rounded-2xl btn-primary py-2.5 text-xs font-semibold"
              >
                It passed
              </button>
              <button
                type="button"
                onClick={() => logOutcome('distracted')}
                className="min-h-[44px] rounded-2xl btn-secondary py-2.5 text-xs font-semibold"
              >
                Distracted
              </button>
              <button
                type="button"
                onClick={() => logOutcome('slipped')}
                className="min-h-[44px] rounded-2xl bg-clay-soft text-[var(--clay-ink)] py-2.5 text-xs font-semibold tap-scale"
              >
                I slipped
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
