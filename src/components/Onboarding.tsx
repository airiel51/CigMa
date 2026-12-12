import { useState } from 'react';
import { Bell, Check, ChevronLeft, ChevronRight, PlusSquare, Share } from 'lucide-react';
import {
  db,
  generateSecureToken,
  requestPersistentStorage,
  type QuitApproach,
  type TriggerType,
  type UserProfile
} from '../db';
import { addLocalDays, toLocalDateKey } from '../lib/dates';
import { generateDailyTasks, generateQuitPlan } from '../lib/planGenerator';
import { createInitialTipState } from '../lib/tipEngine';
import { en } from '../i18n/en';

interface Props {
  onComplete: () => void;
}

const ALL_TRIGGERS: TriggerType[] = ['stress', 'coffee', 'after_meals', 'social', 'boredom', 'alcohol'];
const CURRENCIES = ['RM', 'USD', 'SGD', 'GBP', 'EUR', 'AUD'] as const;

export function Onboarding({ onComplete }: Props) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [cigsPerDay, setCigsPerDay] = useState(12);
  const [yearsSmoked, setYearsSmoked] = useState(6);
  const [currency, setCurrency] = useState('RM');
  const [priceInput, setPriceInput] = useState('17');
  const [priceError, setPriceError] = useState('');
  const [triggers, setTriggers] = useState<TriggerType[]>(['stress', 'coffee']);
  const [whyQuitting, setWhyQuitting] = useState('');
  const [approach, setApproach] = useState<QuitApproach>('gradual');
  const [quitDate, setQuitDate] = useState(() => addLocalDays(toLocalDateKey(), 21));
  const [notifStatus, setNotifStatus] = useState<'idle' | 'granted' | 'denied'>('idle');

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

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
      pricePerPack: Math.max(1, Number(priceInput) || 17),
      cigarettesPerPack: 20,
      currency: currency || 'RM',
      triggers: triggers.length ? triggers : ['stress'],
      whyQuitting: whyQuitting.trim() || 'To breathe freely, save money, and feel present.',
      approach,
      quitDate: quitIso,
      theme: 'system',
      statsToken: token,
      onboardingComplete: true,
      createdAt: new Date().toISOString()
    };

    const phases = generateQuitPlan(quitIso, approach, profile.cigarettesPerDay);
    const today = toLocalDateKey();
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
  const estMonthly = Math.round((cigsPerDay / 20) * (Number(priceInput) || 17) * 30);

  return (
    <div className="min-h-dvh flex flex-col justify-between px-5 pt-[calc(var(--safe-top)+20px)] pb-[calc(var(--safe-bottom)+24px)] max-w-md mx-auto">
      <div>
        <div className="flex items-center justify-between mb-6">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              aria-label="Previous step"
              className="w-11 h-11 rounded-full surface-card flex items-center justify-center tap-scale"
            >
              <ChevronLeft className="w-5 h-5 text-ink" />
            </button>
          ) : (
            <div className="w-11 h-11" />
          )}

          <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${stepsCount}`}>
            {Array.from({ length: stepsCount }).map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all duration-200 ${
                  i === step
                    ? 'w-6 bg-[var(--accent)]'
                    : i < step
                      ? 'w-2 bg-[var(--accent)]/45'
                      : 'w-2 bg-black/12 dark:bg-white/15'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={finishOnboarding}
            className="min-h-[44px] px-2 text-xs font-semibold text-ink-2 tap-scale"
          >
            Skip
          </button>
        </div>

        <div className="surface-card rounded-[28px] p-6 overflow-hidden">
          {step === 0 && (
            <div className="space-y-4">
              <img
                src={`${import.meta.env.BASE_URL}illustrations/welcome-botanical.svg`}
                alt="Botanical sprout illustration"
                className="w-40 h-28 mx-auto object-contain handdrawn-img"
              />
              <h1 className="text-3xl font-semibold text-center text-ink">Welcome to CigMa</h1>
              <p className="text-sm text-ink-2 text-center leading-relaxed">{en.tagline}</p>
              <label className="block pt-2 space-y-1.5">
                <span className="text-xs font-semibold text-ink-2">First name (optional)</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="How should we greet you?"
                  className="field-input"
                />
              </label>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-semibold text-ink">Your current rhythm</h2>
                <p className="text-xs text-ink-2 mt-1">Used to calculate savings and pace your daily cap.</p>
              </div>
              <label className="block space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-ink">Cigarettes per day</span>
                  <strong className="font-display text-lg tabular-nums text-sage">{cigsPerDay}</strong>
                </div>
                <input
                  type="range"
                  min={1}
                  max={40}
                  value={cigsPerDay}
                  onChange={(e) => setCigsPerDay(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>

              <label className="block space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-ink">Years smoked</span>
                  <strong className="font-display text-lg tabular-nums text-sage">{yearsSmoked}</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={50}
                  value={yearsSmoked}
                  onChange={(e) => setYearsSmoked(Number(e.target.value))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>

              <div className="grid grid-cols-3 gap-2.5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-ink-2">Currency</span>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="field-input px-2.5 text-sm"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2 block space-y-1.5">
                  <span className="text-xs font-semibold text-ink-2">Price per pack</span>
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
                    placeholder="e.g. 17"
                    className={`field-input ${priceError ? 'border-[var(--clay)]' : ''}`}
                  />
                </label>
              </div>
              {priceError && <p className="text-xs text-clay">{priceError}</p>}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-2xl font-semibold text-ink">When cravings show up</h2>
                <p className="text-xs text-ink-2 mt-1">Pick your main triggers so we can match replacement habits.</p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {ALL_TRIGGERS.map((tr) => {
                  const active = triggers.includes(tr);
                  return (
                    <button
                      key={tr}
                      type="button"
                      onClick={() => toggleTrigger(tr)}
                      className={`min-h-[48px] rounded-2xl px-3.5 py-3 text-left text-xs font-semibold flex items-center justify-between tap-scale ${
                        active ? 'btn-primary' : 'btn-secondary'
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
              <div>
                <h2 className="text-2xl font-semibold text-ink">Why are you quitting?</h2>
                <p className="text-xs text-ink-2 mt-1">Optional. Shown back to you during SOS moments.</p>
              </div>
              <textarea
                rows={4}
                value={whyQuitting}
                onChange={(e) => setWhyQuitting(e.target.value)}
                placeholder="To breathe easier, save money for a trip, and stop planning my day around smoke breaks."
                className="field-input text-sm leading-relaxed"
              />
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h2 className="text-2xl font-semibold text-ink">Choose your pace</h2>
              <div className="space-y-2.5">
                {(
                  [
                    ['gradual', 'Gradual taper (Recommended)', 'Step your daily allowance down steadily to 0 on Quit Day.'],
                    ['cold_turkey', 'Cold turkey', 'Prep until your chosen Quit Day, then move straight to 0/day.'],
                    ['undecided', 'Flexible taper', 'Use the taper schedule and adjust daily caps anytime.']
                  ] as const
                ).map(([val, label, desc]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setApproach(val)}
                    className={`w-full text-left rounded-2xl p-3.5 border transition-colors tap-scale ${
                      approach === val ? 'bg-sage-soft border-[var(--accent)]' : 'surface-subtle border-hairline'
                    }`}
                  >
                    <div className="font-semibold text-sm text-ink">{label}</div>
                    <div className="text-xs text-ink-2 mt-0.5 leading-snug">{desc}</div>
                  </button>
                ))}
              </div>

              <label className="block space-y-1.5 min-w-0">
                <span className="text-xs font-semibold text-ink-2">Target Quit Date</span>
                <div className="w-full overflow-hidden rounded-2xl">
                  <input
                    type="date"
                    min={toLocalDateKey()}
                    value={quitDate}
                    onChange={(e) => setQuitDate(e.target.value)}
                    className="field-input text-sm block"
                  />
                </div>
              </label>

              <div className="rounded-2xl surface-subtle border border-hairline p-3.5 space-y-1.5">
                <div className="text-xs font-semibold text-sage">Plan preview</div>
                {generateQuitPlan(quitDate + 'T08:00:00', approach, cigsPerDay)
                  .slice(0, 4)
                  .map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-ink truncate">{p.title}</span>
                      <span className="text-ink-3 tabular-nums shrink-0">{p.startDate}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <h2 className="text-2xl font-semibold text-ink">Your plan is ready</h2>
              <div className="rounded-2xl surface-subtle border border-hairline p-4 text-sm space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-ink-2">Pace</span>
                  <span className="font-semibold text-ink capitalize">{approach.replace('_', ' ')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-2">Quit date</span>
                  <span className="font-semibold text-ink tabular-nums">{quitDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-2">Est. monthly savings</span>
                  <span className="font-semibold text-sage tabular-nums">
                    {currency}
                    {estMonthly}
                  </span>
                </div>
              </div>

              {!isStandalone && (
                <div className="rounded-2xl bg-sage-soft border border-hairline p-4 space-y-2">
                  <div className="text-sm font-semibold text-ink">Add to iPhone Home Screen</div>
                  <p className="text-xs text-ink-2 leading-relaxed">
                    Gives you full-screen offline access, keeps local data safe, and unlocks iOS push reminders.
                  </p>
                  <div className="flex items-center gap-2 text-xs font-medium text-ink pt-1">
                    <Share className="w-4 h-4 text-sage shrink-0" />
                    <span>1. Tap Share in Safari</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-medium text-ink">
                    <PlusSquare className="w-4 h-4 text-sage shrink-0" />
                    <span>2. Choose &ldquo;Add to Home Screen&rdquo;</span>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={requestNotifications}
                disabled={notifStatus === 'granted'}
                className="w-full min-h-[46px] rounded-full btn-secondary px-4 text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Bell className="w-4 h-4 text-sage" />
                <span>
                  {notifStatus === 'granted'
                    ? 'Morning reminders enabled'
                    : notifStatus === 'denied'
                      ? 'Notifications blocked (in-app tips still active)'
                      : 'Enable daily reminder notification'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          if (step === 1 && (!priceInput.trim() || Number(priceInput) <= 0)) {
            setPriceError('Enter a pack price above 0.');
            return;
          }
          if (step < stepsCount - 1) setStep((s) => s + 1);
          else void finishOnboarding();
        }}
        className="mt-6 w-full min-h-[52px] rounded-full btn-primary font-semibold text-base flex items-center justify-center gap-1.5"
      >
        <span>{step < stepsCount - 1 ? 'Continue' : 'Open CigMa'}</span>
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );
}
