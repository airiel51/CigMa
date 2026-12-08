import { useState } from 'react';
import { Bell, Check, ChevronLeft, ChevronRight, Share, PlusSquare, Sparkles } from 'lucide-react';
import { db, generateSecureToken, requestPersistentStorage, type QuitApproach, type TriggerType, type UserProfile } from '../db';
import { generateDailyTasks, generateQuitPlan } from '../lib/planGenerator';
import { createInitialTipState } from '../lib/tipEngine';
import { en } from '../i18n/en';

interface Props {
  onComplete: () => void;
}

const ALL_TRIGGERS: TriggerType[] = ['stress', 'coffee', 'after_meals', 'social', 'boredom', 'alcohol'];

export function Onboarding({ onComplete }: Props) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [cigsPerDay, setCigsPerDay] = useState(12);
  const [yearsSmoked, setYearsSmoked] = useState(6);
  const [priceInput, setPriceInput] = useState('12');
  const [priceError, setPriceError] = useState('');
  const [triggers, setTriggers] = useState<TriggerType[]>(['stress', 'coffee']);
  const [whyQuitting, setWhyQuitting] = useState('');
  const [approach, setApproach] = useState<QuitApproach>('gradual');
  const [quitDate, setQuitDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 21);
    return d.toISOString().slice(0, 10);
  });
  const [notifStatus, setNotifStatus] = useState<'idle' | 'granted' | 'denied'>('idle');

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

  const toggleTrigger = (tr: TriggerType) => {
    setTriggers((prev) => (prev.includes(tr) ? prev.filter((x) => x !== tr) : [...prev, tr]));
  };

  const requestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotifStatus('denied');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifStatus(perm === 'granted' ? 'granted' : 'denied');
  };

  const finishOnboarding = async () => {
    const token = generateSecureToken();
    const quitIso = new Date(quitDate + 'T08:00:00').toISOString();
    const profile: UserProfile = {
      id: 'me',
      name: name.trim() || 'Friend',
      cigarettesPerDay: Math.max(1, cigsPerDay),
      yearsSmoked: Math.max(0, yearsSmoked),
      pricePerPack: Math.max(1, Number(priceInput) || 12),
      cigarettesPerPack: 20,
      currency: 'RM',
      triggers: triggers.length ? triggers : ['stress'],
      whyQuitting: whyQuitting.trim() || 'To breathe freely, feel calmer, and care for my future self.',
      approach,
      quitDate: quitIso,
      theme: 'system',
      statsToken: token,
      onboardingComplete: true,
      createdAt: new Date().toISOString()
    };

    const phases = generateQuitPlan(quitIso, approach, profile.cigarettesPerDay);
    const today = new Date().toISOString().slice(0, 10);
    const tasks = generateDailyTasks(today, profile.triggers);

    await db.transaction('rw', [db.profile, db.planPhases, db.tasks, db.tipsState], async () => {
      await db.profile.put(profile);
      await db.planPhases.clear();
      await db.planPhases.bulkAdd(phases);
      await db.tasks.clear();
      await db.tasks.bulkAdd(tasks);
      await db.tipsState.put(createInitialTipState());
    });

    await requestPersistentStorage();
    onComplete();
  };

  const stepsCount = 6;

  return (
    <div className="min-h-dvh calm-gradient flex flex-col justify-between px-5 pt-[calc(var(--safe-top)+24px)] pb-[calc(var(--safe-bottom)+24px)] max-w-md mx-auto">
      <div>
        <div className="flex items-center justify-between mb-6">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              aria-label="Previous step"
              className="w-11 h-11 rounded-full bg-white/70 dark:bg-white/10 flex items-center justify-center tap-scale"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-11 h-11" />
          )}
          <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${stepsCount}`}>
            {Array.from({ length: stepsCount }).map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === step ? 'w-6 bg-[#5a8272]' : i < step ? 'w-2 bg-[#84a9ac]' : 'w-2 bg-black/15 dark:bg-white/20'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={finishOnboarding}
            className="text-xs font-bold text-[#5a7068] dark:text-[#9cb2a9] px-2 py-1 tap-scale"
          >
            Skip
          </button>
        </div>

        <div className="organic-card rounded-[28px] p-6">
          {step === 0 && (
            <div className="space-y-4">
              <img
                src={`${import.meta.env.BASE_URL}illustrations/welcome-botanical.svg`}
                alt="Hand-drawn sage botanical sprout"
                className="w-44 h-32 mx-auto object-contain handdrawn-img"
              />
              <h1 className="text-3xl font-semibold text-center">Welcome to CigMa</h1>
              <p className="text-sm text-[#4a5d56] dark:text-[#b7c7c0] leading-relaxed">
                {en.tagline} Calm support built around your daily routine.
              </p>
              <label className="block pt-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">What should we call you? (optional)</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your first name"
                  className="mt-2 w-full rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] px-4 py-3.5 text-base outline-none focus:ring-2 focus:ring-[#6b9080]"
                />
              </label>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <h2 className="text-xl font-extrabold">Your current rhythm</h2>
              <p className="text-sm text-[#4a5d56] dark:text-[#b7c7c0]">This helps estimate your savings and pace your plan.</p>
              <label className="block">
                <span className="text-sm font-semibold">Cigarettes per day: <strong>{cigsPerDay}</strong></span>
                <input type="range" min={1} max={40} value={cigsPerDay} onChange={(e) => setCigsPerDay(Number(e.target.value))} className="w-full accent-[#6b9080] mt-2" />
              </label>
              <label className="block">
                <span className="text-sm font-semibold">Years smoked: <strong>{yearsSmoked}</strong></span>
                <input type="range" min={0} max={50} value={yearsSmoked} onChange={(e) => setYearsSmoked(Number(e.target.value))} className="w-full accent-[#6b9080] mt-2" />
              </label>
              <label className="block">
                <span className="text-sm font-semibold">Price per pack (RM):</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={priceInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || /^\d*\.?\d{0,2}$/.test(val)) {
                      setPriceInput(val);
                      if (priceError) setPriceError('');
                    }
                  }}
                  placeholder="e.g. 12"
                  className={`mt-1.5 w-full rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] px-4 py-3 text-base outline-none focus:ring-2 ${
                    priceError ? 'ring-2 ring-rose-500 focus:ring-rose-500' : 'focus:ring-[#6b9080]'
                  }`}
                />
                {priceError && <p className="text-xs text-rose-600 dark:text-rose-400 mt-1.5">{priceError}</p>}
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-xl font-extrabold">When do cravings show up?</h2>
              <p className="text-sm text-[#4a5d56] dark:text-[#b7c7c0]">Select your main triggers so we can build gentle replacement routines.</p>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {ALL_TRIGGERS.map((tr) => {
                  const active = triggers.includes(tr);
                  return (
                    <button
                      key={tr}
                      type="button"
                      onClick={() => toggleTrigger(tr)}
                      className={`rounded-2xl px-3.5 py-3 text-left text-sm font-semibold border transition-all tap-scale flex items-center justify-between ${
                        active
                          ? 'bg-[#6b9080] text-white border-[#6b9080]'
                          : 'bg-[#f6f4ef] dark:bg-[#141b19] border-transparent text-[#31423b] dark:text-[#d6e2dc]'
                      }`}
                    >
                      <span>{en.triggers[tr]}</span>
                      {active && <Check className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-xl font-extrabold">Why are you quitting? <span className="text-sm font-normal opacity-65">(optional)</span></h2>
              <p className="text-sm text-[#4a5d56] dark:text-[#b7c7c0]">We will gently show this back to you during SOS moments.</p>
              <textarea
                rows={4}
                value={whyQuitting}
                onChange={(e) => setWhyQuitting(e.target.value)}
                placeholder="e.g., To wake up with clear lungs, save for a trip, and feel present with my family."
                className="w-full rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] p-4 text-sm leading-relaxed outline-none focus:ring-2 focus:ring-[#6b9080]"
              />
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h2 className="text-xl font-extrabold">Choose your pace</h2>
              <div className="space-y-2.5">
                {(
                  [
                    ['gradual', 'Strict Weekly Halving (Recommended)', 'Cut to half in Week 1, half again in Week 2, until 0 on Quit Day.'],
                    ['cold_turkey', 'Cold turkey', 'Pick a Quit Day and go straight to 0 cigarettes/day.'],
                    ['undecided', 'Flexible taper', 'Use the halving schedule at your own pace.']
                  ] as const
                ).map(([val, label, desc]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setApproach(val)}
                    className={`w-full text-left rounded-2xl p-3.5 border transition-all tap-scale ${
                      approach === val
                        ? 'bg-[#6b9080]/15 border-[#6b9080] dark:bg-[#6b9080]/25'
                        : 'bg-[#f6f4ef] dark:bg-[#141b19] border-transparent'
                    }`}
                  >
                    <div className="font-bold text-sm">{label}</div>
                    <div className="text-xs text-[#546860] dark:text-[#a8bab2] mt-0.5">{desc}</div>
                  </button>
                ))}
              </div>
              <label className="block pt-1">
                <span className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">Target Stop Date</span>
                <input
                  type="date"
                  min={new Date().toISOString().slice(0, 10)}
                  value={quitDate}
                  onChange={(e) => setQuitDate(e.target.value)}
                  className="mt-1.5 w-full rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#6b9080]"
                />
              </label>
              {/* Live Weekly Halving Preview */}
              <div className="rounded-2xl bg-[#f3ede2] dark:bg-[#141b19] p-3.5 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#446353] dark:text-[#9fc5b5]">
                  Your Strict Stopping Plan
                </div>
                {generateQuitPlan(quitDate + 'T08:00:00', approach, cigsPerDay)
                  .slice(0, 4)
                  .map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs">
                      <span className="font-semibold">{p.title}</span>
                      <span className="text-[#5a7068] dark:text-[#9cb2a9]">{p.startDate}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <h2 className="text-xl font-extrabold">Your calm plan is ready</h2>
              <div className="rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] p-4 text-sm space-y-1.5">
                <div><strong>Approach:</strong> {approach.replace('_', ' ')}</div>
                <div><strong>Quit date:</strong> {quitDate}</div>
                <div><strong>Est. monthly savings:</strong> RM{Math.round((cigsPerDay / 20) * (Number(priceInput) || 12) * 30)}</div>
              </div>

              {!isStandalone && (
                <div className="rounded-2xl lavender-gradient p-4 space-y-2">
                  <div className="text-sm font-bold">Install on iPhone Home Screen</div>
                  <p className="text-xs text-[#4a5d56] dark:text-[#c7d4ce] leading-relaxed">
                    Installing CigMa gives you full-screen calm, offline access, and enables iOS push notifications.
                  </p>
                  <div className="flex items-center gap-2 text-xs font-semibold pt-1">
                    <Share className="w-4 h-4 text-[#5f8d8b]" />
                    <span>1. Tap Share in Safari</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <PlusSquare className="w-4 h-4 text-[#5f8d8b]" />
                    <span>2. Tap &ldquo;Add to Home Screen&rdquo;</span>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={requestNotifications}
                disabled={notifStatus === 'granted'}
                className="w-full rounded-2xl border border-[#6b9080]/40 px-4 py-3 text-sm font-semibold flex items-center justify-center gap-2 tap-scale"
              >
                <Bell className="w-4 h-4" />
                {notifStatus === 'granted'
                  ? 'Morning reminders enabled'
                  : notifStatus === 'denied'
                    ? 'In-app reminders active (notifications blocked)'
                    : isStandalone
                      ? 'Enable daily morning tip notification'
                      : 'Enable notifications (after installing on iOS)'}
              </button>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          if (step === 1 && (!priceInput.trim() || Number(priceInput) <= 0)) {
            setPriceError('Price per pack is needed.');
            return;
          }
          if (step < stepsCount - 1) setStep((s) => s + 1);
          else finishOnboarding();
        }}
        className="mt-6 w-full rounded-2xl bg-[#5a8272] hover:bg-[#4e7264] text-white font-bold py-4 text-base shadow-sm flex items-center justify-center gap-2 tap-scale"
      >
        <span>{step < stepsCount - 1 ? 'Continue' : 'Start'}</span>
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );
}
