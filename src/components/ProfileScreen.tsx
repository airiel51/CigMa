import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Cloud,
  Copy,
  Download,
  Edit3,
  Library,
  LogOut,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  Trash2,
  Upload
} from 'lucide-react';
import {
  db,
  deleteAllData,
  exportAllData,
  importAllData,
  requestPersistentStorage,
  type QuitApproach,
  type TriggerType,
  type UserProfile
} from '../db';
import { isoToLocalDateKey, toLocalDateKey } from '../lib/dates';
import { generateDailyCutdownPlan, generateQuitPlan } from '../lib/planGenerator';
import { supabase, syncAccountDataBidirectional } from '../lib/supabase';
import { buildScriptableWidgetCode, getDashboardLogUrl, getSosUrl, syncWidgetSnapshot } from '../lib/widgetSync';
import { en } from '../i18n/en';
import { Sheet } from './ui/Sheet';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const ALL_TRIGGERS: TriggerType[] = ['stress', 'coffee', 'after_meals', 'social', 'boredom', 'alcohol'];
const CURRENCIES = ['RM', 'USD', 'SGD', 'GBP', 'EUR', 'AUD', '$'] as const;

interface Props {
  profile: UserProfile;
  savedTipCount: number;
  onOpenTipsVault: () => void;
  onOpenAuth: () => void;
}

export function ProfileScreen({ profile, savedTipCount, onOpenTipsVault, onOpenAuth }: Props) {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  // Full Profile & Quit Plan Editor Sheet State
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState(profile.name);
  const [editCigs, setEditCigs] = useState(profile.cigarettesPerDay);
  const [editYears, setEditYears] = useState(profile.yearsSmoked);
  const [editPrice, setEditPrice] = useState(String(profile.pricePerPack));
  const [editPerPack, setEditPerPack] = useState(String(profile.cigarettesPerPack || 20));
  const [editCurrency, setEditCurrency] = useState(profile.currency || 'RM');
  const [editApproach, setEditApproach] = useState<QuitApproach>(profile.approach);
  const [editQuitDate, setEditQuitDate] = useState(() => isoToLocalDateKey(profile.quitDate));
  const [editTriggers, setEditTriggers] = useState<TriggerType[]>(profile.triggers);
  const [editWhy, setEditWhy] = useState(profile.whyQuitting);

  useEffect(() => {
    if (navigator.storage?.persisted) {
      navigator.storage.persisted().then(setPersisted).catch(() => setPersisted(false));
    }
    supabase?.auth.getUser().then(({ data }) => setUserEmail(data.user?.email ?? null));
  }, []);

  const openProfileEditor = () => {
    setEditName(profile.name);
    setEditCigs(profile.cigarettesPerDay);
    setEditYears(profile.yearsSmoked);
    setEditPrice(String(profile.pricePerPack));
    setEditPerPack(String(profile.cigarettesPerPack || 20));
    setEditCurrency(profile.currency || 'RM');
    setEditApproach(profile.approach);
    setEditQuitDate(isoToLocalDateKey(profile.quitDate));
    setEditTriggers(profile.triggers);
    setEditWhy(profile.whyQuitting);
    setEditOpen(true);
  };

  const toggleEditTrigger = (tr: TriggerType) => {
    setEditTriggers((prev) => (prev.includes(tr) ? prev.filter((x) => x !== tr) : [...prev, tr]));
  };

  const saveProfileEdits = async () => {
    const quitIso = new Date(editQuitDate + 'T08:00:00').toISOString();
    const updated: UserProfile = {
      ...profile,
      name: editName.trim() || 'Friend',
      cigarettesPerDay: Math.max(1, Math.min(100, Math.round(editCigs))),
      yearsSmoked: Math.max(0, Math.min(80, Math.round(editYears))),
      pricePerPack: Math.max(0.5, Number(editPrice) || profile.pricePerPack),
      cigarettesPerPack: Math.max(1, Math.min(60, Math.round(Number(editPerPack) || 20))),
      currency: editCurrency.trim() || 'RM',
      approach: editApproach,
      quitDate: quitIso,
      triggers: editTriggers.length ? editTriggers : ['stress'],
      whyQuitting: editWhy.trim() || profile.whyQuitting
    };
    const phases = generateQuitPlan(updated.quitDate, updated.approach, updated.cigarettesPerDay);

    await db.transaction('rw', [db.profile, db.planPhases], async () => {
      await db.profile.put(updated);
      await db.planPhases.clear();
      await db.planPhases.bulkAdd(phases);
    });

    const todayLog = await db.dailyLogs.get(toLocalDateKey());
    void syncWidgetSnapshot(updated, todayLog);
    setEditOpen(false);
    setSyncMsg('Profile and quit plan updated');
  };

  const dashboardLogUrl = getDashboardLogUrl(window.location.origin, import.meta.env.BASE_URL);
  const sosUrl = getSosUrl(window.location.origin, import.meta.env.BASE_URL);
  const widgetScript = buildScriptableWidgetCode({
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
    supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
    statsToken: profile.statsToken,
    appUrl: dashboardLogUrl,
    sosUrl,
    fallbackStatsUrl: `${window.location.origin}/api/stats/${profile.statsToken}`
  });

  const setTheme = async (theme: UserProfile['theme']) => {
    await db.profile.update('me', { theme });
  };

  const handleExport = async () => {
    const json = await exportAllData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cigma-backup-${toLocalDateKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSyncMsg('Complete backup exported (includes daily logs & NRT)');
  };

  const handleImport = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      await importAllData(text);
      window.location.reload();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Invalid backup file');
    }
  };

  const syncStatsForWidget = async () => {
    const today = toLocalDateKey();
    const todayLog = await db.dailyLogs.get(today);
    const result = await syncWidgetSnapshot(profile, todayLog);
    setSyncMsg(result.message);
  };

  const copyWidgetScript = async () => {
    try {
      await navigator.clipboard.writeText(widgetScript);
      setCopied(true);
      setSyncMsg('Widget script copied — paste into Scriptable (Small or Medium)');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setSyncMsg('Copy failed — please allow clipboard access');
    }
  };

  const getOrCreatePushSub = async (): Promise<PushSubscription | null> => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub) return sub;
    const keyRes = await fetch('/api/push/vapid-public-key');
    if (!keyRes.ok) return null;
    const { publicKey } = (await keyRes.json()) as { publicKey?: string };
    if (!publicKey) return null;
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    });
    return sub;
  };

  const enablePush = async () => {
    if (typeof Notification === 'undefined') {
      setSyncMsg('On iPhone: tap Share -> Add to Home Screen first to enable push');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      setSyncMsg('Notification permission denied');
      return;
    }
    try {
      const sub = await getOrCreatePushSub();
      if (!sub) {
        setSyncMsg('Permission granted (set VAPID keys on server for Web Push)');
        return;
      }
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON())
      });
      setSyncMsg(res.ok ? 'iPhone push notifications enabled' : 'Push subscribe failed (check server)');
    } catch {
      setSyncMsg('Permission granted (backend offline for Web Push)');
    }
  };

  const sendTestPush = async () => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      setSyncMsg('Enable notifications first');
      return;
    }
    const cutdown = generateDailyCutdownPlan(
      profile.quitDate,
      profile.cigarettesPerDay,
      new Date(),
      profile.customDailyLimits,
      profile.approach
    );
    const todayLimit = cutdown[0]?.limit ?? 0;
    const body = todayLimit === 0 ? 'Quit Day: 0 cigarettes today.' : `Today's cap: max ${todayLimit} cigarettes.`;
    try {
      const sub = await getOrCreatePushSub();
      if (sub) {
        const res = await fetch('/api/push/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub.toJSON(), title: 'CigMa Daily Plan', body })
        });
        if (res.ok) {
          setSyncMsg('Test push sent to your device');
          return;
        }
      }
      const reg = await navigator.serviceWorker?.ready;
      if (reg) {
        await reg.showNotification('CigMa Daily Plan', { body, icon: './icons/icon-192.png' });
        setSyncMsg('Local test notification sent');
      }
    } catch {
      setSyncMsg('Could not send test notification');
    }
  };

  return (
    <div className="space-y-5 pb-6">
      <header className="pt-2">
        <h1 className="text-3xl font-semibold text-ink">Profile</h1>
        <p className="text-xs text-ink-2 mt-0.5">Your plan, saved tips, and device privacy</p>
      </header>

      {syncMsg && (
        <div className="rounded-2xl bg-sage-soft border border-hairline px-4 py-3 text-xs font-semibold text-sage">
          {syncMsg}
        </div>
      )}

      {/* Personal Plan Summary & Editor */}
      <section className="surface-card rounded-3xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-ink">{profile.name}</h2>
            <p className="text-xs text-ink-2 mt-0.5">
              {profile.cigarettesPerDay}/day baseline · {profile.currency}
              {profile.pricePerPack}/pack · Quit {isoToLocalDateKey(profile.quitDate)}
            </p>
          </div>
          <button
            type="button"
            onClick={openProfileEditor}
            className="min-h-[40px] rounded-full btn-secondary px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 shrink-0"
          >
            <Edit3 className="w-3.5 h-3.5 text-sage" />
            <span>Edit plan</span>
          </button>
        </div>
        <div className="rounded-2xl surface-subtle px-4 py-3 text-xs text-ink-2 leading-relaxed">
          <span className="font-semibold text-ink">Your why: </span>
          {profile.whyQuitting}
        </div>
      </section>

      {/* Saved Tips Library */}
      <button
        type="button"
        onClick={onOpenTipsVault}
        className="w-full min-h-[60px] surface-card rounded-3xl px-5 py-4 flex items-center justify-between text-left tap-scale"
      >
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-2xl bg-sage-soft text-sage flex items-center justify-center shrink-0">
            <Library className="w-5 h-5" />
          </span>
          <div>
            <div className="text-sm font-semibold text-ink">Tips library</div>
            <div className="text-xs text-ink-2 mt-0.5">
              {savedTipCount} saved · browse all 210 notes
            </div>
          </div>
        </div>
        <span className="text-xs font-semibold text-sage">Open</span>
      </button>

      {/* Account & Cloud Sync */}
      <section className="surface-card rounded-3xl p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink flex items-center gap-2">
            <Cloud className="w-4 h-4 text-sage" />
            <span>Cloud sync</span>
          </h2>
          {userEmail && <span className="text-xs font-semibold text-sage">Connected</span>}
        </div>
        {userEmail ? (
          <div className="space-y-3">
            <div className="text-xs text-ink-2">{userEmail}</div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  const res = await syncAccountDataBidirectional(profile);
                  setSyncing(false);
                  setSyncMsg(res.error ? res.error : res.summary || 'Synced to Supabase');
                }}
                className="flex-1 min-h-[44px] rounded-full btn-primary py-2.5 text-xs font-semibold disabled:opacity-50"
              >
                {syncing ? 'Syncing...' : 'Sync now'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await supabase?.auth.signOut();
                  setUserEmail(null);
                  setSyncMsg('Signed out');
                }}
                className="min-h-[44px] rounded-full btn-secondary px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full min-h-[46px] rounded-full btn-primary text-xs font-semibold"
          >
            Sign in or create account
          </button>
        )}
      </section>

      {/* Appearance */}
      <section className="surface-card rounded-3xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-ink">Appearance</h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['light', 'Light', Sun],
              ['dark', 'Dark', Moon],
              ['system', 'Auto', Monitor]
            ] as const
          ).map(([val, label, Icon]) => (
            <button
              key={val}
              type="button"
              onClick={() => setTheme(val)}
              className={`min-h-[46px] rounded-2xl py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 tap-scale ${
                profile.theme === val ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* iPhone Push Notifications */}
      <section className="surface-card rounded-3xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-ink flex items-center gap-2">
          <Bell className="w-4 h-4 text-sage" />
          <span>Notifications</span>
        </h2>
        <p className="text-xs text-ink-2 leading-relaxed">
          On iPhone, open CigMa in Safari, tap Share, then Add to Home Screen before enabling push reminders.
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={enablePush}
            className="min-h-[44px] rounded-2xl btn-primary text-xs font-semibold"
          >
            Enable push
          </button>
          <button
            type="button"
            onClick={sendTestPush}
            className="min-h-[44px] rounded-2xl btn-secondary text-xs font-semibold"
          >
            Send test
          </button>
        </div>
      </section>

      {/* iPhone Home Screen Widget (Small + Medium Scriptable) */}
      <section className="surface-card rounded-3xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-ink flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-sage" />
          <span>iPhone widget (Scriptable)</span>
        </h2>
        <p className="text-xs text-ink-2 leading-relaxed">
          Supports both Small (today&rsquo;s count + cap) and Medium (count, savings, days, plus direct SOS button). Copy into Scriptable after signing in.
        </p>
        <div className="rounded-2xl surface-subtle px-3 py-2.5 text-[11px] font-mono text-ink-2 break-all select-all border border-hairline">
          {dashboardLogUrl}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={copyWidgetScript}
            className="min-h-[44px] rounded-2xl btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Copy className="w-4 h-4" />
            <span>{copied ? 'Copied' : 'Copy script'}</span>
          </button>
          <button
            type="button"
            onClick={syncStatsForWidget}
            className="min-h-[44px] rounded-2xl btn-primary text-xs font-semibold"
          >
            Sync widget
          </button>
        </div>
      </section>

      {/* Backup & Local Data */}
      <section className="surface-card rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">Backup & data</h2>
          <span className="text-xs font-semibold text-sage">
            {persisted ? 'Persistent storage' : 'Standard storage'}
          </span>
        </div>
        {!persisted && (
          <button
            type="button"
            onClick={async () => setPersisted(await requestPersistentStorage())}
            className="w-full min-h-[44px] rounded-2xl btn-secondary text-xs font-semibold"
          >
            Protect local storage from clearing
          </button>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleExport}
            className="min-h-[44px] rounded-2xl btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Export JSON</span>
          </button>
          <label className="min-h-[44px] rounded-2xl btn-secondary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Import JSON</span>
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => handleImport(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Delete all CigMa data on this device? This cannot be undone.')) {
              void deleteAllData();
            }
          }}
          className="w-full min-h-[44px] rounded-2xl border border-[var(--clay)]/40 text-clay text-xs font-semibold flex items-center justify-center gap-1.5 tap-scale"
        >
          <Trash2 className="w-4 h-4" />
          <span>Delete all device data</span>
        </button>
      </section>

      {/* Edit Profile & Quit Plan Bottom Sheet */}
      <Sheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit plan & profile"
        subtitle="Changes update your savings math and quit schedule immediately."
      >
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-ink-2">Name</span>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="field-input text-sm"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink-2">Baseline cigs/day</span>
              <input
                type="number"
                min={1}
                max={100}
                value={editCigs}
                onChange={(e) => setEditCigs(Number(e.target.value))}
                className="field-input text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink-2">Years smoked</span>
              <input
                type="number"
                min={0}
                max={80}
                value={editYears}
                onChange={(e) => setEditYears(Number(e.target.value))}
                className="field-input text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink-2">Currency</span>
              <select
                value={editCurrency}
                onChange={(e) => setEditCurrency(e.target.value)}
                className="field-input text-sm px-2.5"
              >
                {CURRENCIES.map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink-2">Pack price</span>
              <input
                type="text"
                inputMode="decimal"
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="field-input text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink-2">Cigs / pack</span>
              <input
                type="number"
                min={1}
                max={60}
                value={editPerPack}
                onChange={(e) => setEditPerPack(e.target.value)}
                className="field-input text-sm"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-ink-2">Approach</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['gradual', 'Gradual'],
                  ['cold_turkey', 'Cold turkey'],
                  ['undecided', 'Flexible']
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setEditApproach(val)}
                  className={`min-h-[42px] rounded-2xl text-xs font-semibold tap-scale ${
                    editApproach === val ? 'btn-primary' : 'btn-secondary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-ink-2">Target Quit Date</span>
            <input
              type="date"
              value={editQuitDate}
              onChange={(e) => setEditQuitDate(e.target.value)}
              className="field-input text-sm"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-ink-2">Main triggers</span>
            <div className="grid grid-cols-2 gap-2">
              {ALL_TRIGGERS.map((tr) => {
                const active = editTriggers.includes(tr);
                return (
                  <button
                    key={tr}
                    type="button"
                    onClick={() => toggleEditTrigger(tr)}
                    className={`min-h-[42px] rounded-2xl px-3 py-2 text-xs font-semibold flex items-center justify-between tap-scale ${
                      active ? 'btn-primary' : 'btn-secondary'
                    }`}
                  >
                    <span>{en.triggers[tr]}</span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-ink-2">Why you are quitting</span>
            <textarea
              rows={3}
              value={editWhy}
              onChange={(e) => setEditWhy(e.target.value)}
              className="field-input text-sm leading-relaxed"
            />
          </label>

          <button
            type="button"
            onClick={saveProfileEdits}
            className="w-full min-h-[48px] rounded-full btn-primary text-sm font-semibold"
          >
            Save changes
          </button>
        </div>
      </Sheet>
    </div>
  );
}
