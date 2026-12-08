import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, MessageSquareHeart, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { db, type TriggerType, type UserProfile } from '../db';
import { startCalmSoundscape, stopCalmSoundscape } from '../lib/soundscape';
import { en } from '../i18n/en';

interface Props {
  profile: UserProfile;
  onClose?: () => void;
}

type BreathMode = 'box' | '478';

const BREATH_PHASES: Record<BreathMode, { label: string; seconds: number; scale: number }[]> = {
  box: [
    { label: 'Breathe in', seconds: 4, scale: 1.25 },
    { label: 'Hold gently', seconds: 4, scale: 1.25 },
    { label: 'Breathe out', seconds: 4, scale: 0.85 },
    { label: 'Rest', seconds: 4, scale: 0.85 }
  ],
  '478': [
    { label: 'Breathe in', seconds: 4, scale: 1.25 },
    { label: 'Hold softly', seconds: 7, scale: 1.25 },
    { label: 'Slow exhale', seconds: 8, scale: 0.82 }
  ]
};

export function SosScreen({ profile, onClose }: Props) {
  const [mode, setMode] = useState<BreathMode>('478');
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [phaseSec, setPhaseSec] = useState(BREATH_PHASES['478'][0].seconds);
  const [timerRunning, setTimerRunning] = useState(true);
  const [cravingTimerSec, setCravingTimerSec] = useState(600); // 10 minutes
  const [bubbles, setBubbles] = useState<boolean[]>(() => Array(12).fill(false));
  const [trigger, setTrigger] = useState<TriggerType | 'other'>('stress');
  const [intensity, setIntensity] = useState(6);
  const [logged, setLogged] = useState(false);
  const [soundOn, setSoundOn] = useState(false);

  useEffect(() => {
    return () => stopCalmSoundscape();
  }, []);

  const toggleSound = () => {
    if (soundOn) {
      stopCalmSoundscape();
      setSoundOn(false);
    } else {
      startCalmSoundscape();
      setSoundOn(true);
    }
  };

  const pingBuddy = async () => {
    const text = 'Hey, riding a 5-minute craving wave right now. Can you distract me for a couple minutes?';
    if (navigator.share) {
      try {
        await navigator.share({ title: 'CigMa Buddy Ping', text });
        return;
      } catch {
        // fallback to sms
      }
    }
    window.location.href = `sms:?&body=${encodeURIComponent(text)}`;
  };

  // Breathing cycle
  useEffect(() => {
    const phases = BREATH_PHASES[mode];
    const id = setInterval(() => {
      setPhaseSec((s) => {
        if (s > 1) return s - 1;
        const nextIdx = (phaseIdx + 1) % phases.length;
        setPhaseIdx(nextIdx);
        return phases[nextIdx].seconds;
      });
    }, 1000);
    return () => clearInterval(id);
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
    setBubbles((prev) => {
      const next = [...prev];
      next[i] = !next[i];
      if (next.every(Boolean)) return Array(12).fill(false);
      return next;
    });
  };

  const logOutcome = async (outcome: 'passed' | 'distracted' | 'slipped') => {
    await db.cravingLogs.add({
      createdAt: new Date().toISOString(),
      trigger,
      intensity,
      outcome,
      durationMinutes: Math.max(1, Math.round((600 - cravingTimerSec) / 60))
    });
    setLogged(true);
  };

  const currentPhase = BREATH_PHASES[mode][phaseIdx] ?? BREATH_PHASES[mode][0];
  const mins = Math.floor(cravingTimerSec / 60);
  const secs = cravingTimerSec % 60;

  return (
    <div className="space-y-5 pb-8">
      <header className="pt-2 flex items-center gap-3">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to Home"
            className="w-11 h-11 rounded-full bg-white dark:bg-[#1c2623] flex items-center justify-center tap-scale"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">SOS Calm Mode</h1>
          <p className="text-xs text-[#5a7068] dark:text-[#9cb2a9]">This wave will pass. Stay with your breath.</p>
        </div>
      </header>

      {/* Breathing Animation */}
      <section className="rounded-[28px] lavender-gradient p-6 flex flex-col items-center text-center space-y-4 border border-[#5d7666]/15 dark:border-white/10">
        <img
          src={`${import.meta.env.BASE_URL}illustrations/sos-breath.svg`}
          alt="Hand-drawn calm waves and lotus petal"
          className="w-40 h-24 object-contain handdrawn-img"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => switchMode('478')}
            className={`px-4 py-2 rounded-full text-xs font-bold tap-scale ${
              mode === '478' ? 'bg-[#5a8272] text-white' : 'bg-white/70 dark:bg-white/10'
            }`}
          >
            4-7-8 Calm
          </button>
          <button
            type="button"
            onClick={() => switchMode('box')}
            className={`px-4 py-2 rounded-full text-xs font-bold tap-scale ${
              mode === 'box' ? 'bg-[#5a8272] text-white' : 'bg-white/70 dark:bg-white/10'
            }`}
          >
            Box 4-4-4-4
          </button>
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundOn ? 'Mute calm rain' : 'Play calm rain'}
            className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 tap-scale ${
              soundOn ? 'bg-[#446353] text-white' : 'bg-white/70 dark:bg-white/10'
            }`}
          >
            {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{soundOn ? 'Rain On' : 'Rain'}</span>
          </button>
        </div>

        <div className="relative w-44 h-44 flex items-center justify-center">
          <div
            className="w-32 h-32 rounded-full bg-[#6b9080]/30 dark:bg-[#84a9ac]/30 flex items-center justify-center transition-transform duration-1000 ease-in-out"
            style={{ transform: `scale(${currentPhase.scale})` }}
          >
            <div className="w-24 h-24 rounded-full bg-[#5a8272] text-white flex flex-col items-center justify-center shadow-sm">
              <span className="text-xs font-bold">{currentPhase.label}</span>
              <span className="text-2xl font-extrabold tabular-nums">{phaseSec}</span>
            </div>
          </div>
        </div>
      </section>

      {/* 10-minute Cravings Pass Timer */}
      <section className="rounded-3xl bg-white dark:bg-[#1c2623] p-5 border border-black/5 dark:border-white/10 flex items-center justify-between">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">Cravings Pass Timer</div>
          <div className="text-3xl font-extrabold tabular-nums mt-1">
            {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTimerRunning((r) => !r)}
            aria-label={timerRunning ? 'Pause timer' : 'Start timer'}
            className="w-11 h-11 rounded-2xl bg-[#5a8272] text-white flex items-center justify-center tap-scale"
          >
            {timerRunning ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => setCravingTimerSec(600)}
            aria-label="Reset timer"
            className="w-11 h-11 rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] flex items-center justify-center tap-scale"
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>
      </section>

      {/* Reminder of Why + Buddy Ping */}
      <section className="rounded-3xl calm-gradient p-5 border border-white/70 dark:border-white/10 space-y-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">Your Why</div>
          <p className="text-base font-bold mt-1.5 leading-relaxed">&ldquo;{profile.whyQuitting}&rdquo;</p>
        </div>
        <button
          type="button"
          onClick={pingBuddy}
          className="w-full rounded-full bg-white/80 dark:bg-[#141b19]/80 py-2.5 px-4 text-xs font-semibold flex items-center justify-center gap-2 tap-scale"
        >
          <MessageSquareHeart className="w-4 h-4 text-[#446353]" />
          <span>Text a friend for a 2-minute distraction</span>
        </button>
      </section>

      {/* Calming Bubble Pop Mini-Game */}
      <section className="rounded-3xl bg-white dark:bg-[#1c2623] p-5 border border-black/5 dark:border-white/10 space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">
          Gentle Distraction · Tap to calm
        </div>
        <div className="grid grid-cols-4 gap-3">
          {bubbles.map((popped, i) => (
            <button
              key={i}
              type="button"
              onClick={() => popBubble(i)}
              aria-label={`Calm bubble ${i + 1}`}
              className={`h-14 rounded-full transition-all duration-300 tap-scale ${
                popped
                  ? 'bg-[#e7e1ef] dark:bg-[#2b2434] scale-75 opacity-40'
                  : 'bg-[#84a9ac]/40 dark:bg-[#5f8d8b]/45 shadow-inner'
              }`}
            />
          ))}
        </div>
      </section>

      {/* Log Craving Outcome */}
      <section className="rounded-3xl bg-white dark:bg-[#1c2623] p-5 border border-black/5 dark:border-white/10 space-y-3.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">Log This Wave</div>
        {logged ? (
          <div className="flex items-center gap-2 text-sm font-bold text-[#4f7766] dark:text-[#9fc5b5]">
            <CheckCircle2 className="w-5 h-5" />
            <span>Logged. Proud of you for pausing.</span>
          </div>
        ) : (
          <>
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as TriggerType | 'other')}
              className="w-full rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] px-3.5 py-3 text-sm outline-none"
            >
              {Object.entries(en.triggers).map(([k, label]) => (
                <option key={k} value={k}>
                  Trigger: {label}
                </option>
              ))}
              <option value="other">Trigger: Other</option>
            </select>
            <label className="block">
              <span className="text-xs font-semibold">Peak intensity: {intensity}/10</span>
              <input
                type="range"
                min={1}
                max={10}
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                className="w-full accent-[#6b9080] mt-1"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => logOutcome('passed')}
                className="rounded-2xl bg-[#5a8272] text-white py-3 text-xs font-bold tap-scale"
              >
                It passed
              </button>
              <button
                type="button"
                onClick={() => logOutcome('distracted')}
                className="rounded-2xl bg-[#84a9ac] text-white py-3 text-xs font-bold tap-scale"
              >
                Distracted
              </button>
              <button
                type="button"
                onClick={() => logOutcome('slipped')}
                className="rounded-2xl bg-[#f1e8dc] dark:bg-[#2c2721] py-3 text-xs font-bold tap-scale"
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
