import { useEffect, useState } from 'react';
import { Bell, Cloud, Copy, Download, LogOut, Moon, Smartphone, Sun, Trash2, Upload } from 'lucide-react';
import { db, deleteAllData, exportAllData, importAllData, requestPersistentStorage, type UserProfile } from '../db';
import { generateDailyCutdownPlan } from '../lib/planGenerator';
import { calculateQuitStats } from '../lib/stats';
import { supabase, syncProfileToSupabase } from '../lib/supabase';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

interface Props {
  profile: UserProfile;
  onOpenAuth: () => void;
}

export function ProfileScreen({ profile, onOpenAuth }: Props) {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    if (navigator.storage?.persisted) {
      navigator.storage.persisted().then(setPersisted).catch(() => setPersisted(false));
    }
    supabase?.auth.getUser().then(({ data }) => setUserEmail(data.user?.email ?? null));
  }, []);

  const statsUrl = `${window.location.origin}/api/stats/${profile.statsToken}`;

  const setTheme = async (theme: UserProfile['theme']) => {
    await db.profile.update('me', { theme });
  };

  const handleExport = async () => {
    const json = await exportAllData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cigma-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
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
    const stats = calculateQuitStats(profile);
    const cutdown = generateDailyCutdownPlan(profile.quitDate, profile.cigarettesPerDay, new Date(), profile.customDailyLimits);
    const todayLimit = cutdown[0]?.limit ?? 0;
    const daysUntilQuit = Math.max(0, cutdown.length - 1);
    try {
      const res = await fetch(`/api/stats/${profile.statsToken}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          daysSmokeFree: stats.days,
          moneySaved: stats.moneySaved,
          currency: profile.currency,
          cigarettesAvoided: stats.cigarettesAvoided,
          todayLimit,
          daysUntilQuit,
          nextMilestone: stats.nextMilestone.label
        })
      });
      setSyncMsg(res.ok ? 'Synced for iPhone Scriptable widget' : 'Backend offline (run npm run server)');
    } catch {
      setSyncMsg('Backend offline (run npm run server)');
    }
  };

  const copyStatsUrl = async () => {
    try {
      await navigator.clipboard.writeText(statsUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setSyncMsg('Copy failed — select and copy the URL manually');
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
        setSyncMsg('Permission granted (set VAPID keys on server/index.mjs for Web Push)');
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
    const cutdown = generateDailyCutdownPlan(profile.quitDate, profile.cigarettesPerDay, new Date(), profile.customDailyLimits);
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
        <h1 className="text-3xl font-semibold">Profile & Settings</h1>
        <p className="text-xs text-[#5a7068] dark:text-[#9cb2a9]">Privacy-first. Your data stays on your device.</p>
      </header>

      {/* Supabase Account & Cloud Sync */}
      <section className="organic-card rounded-[28px] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#667a6f] dark:text-[#98aba0] flex items-center gap-1.5">
            <Cloud className="w-4 h-4 text-[#446353]" />
            Account & Cloud Sync
          </span>
          {userEmail && <span className="text-[11px] font-semibold text-[#446353] dark:text-[#9fc5b5]">Connected</span>}
        </div>
        {userEmail ? (
          <div className="space-y-2.5">
            <div className="text-xs font-medium">{userEmail}</div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const { error } = await syncProfileToSupabase(profile);
                  setSyncMsg(error ? error : 'Synced to Supabase');
                }}
                className="flex-1 rounded-full bg-[#446353] text-[#fdfaf4] py-2.5 text-xs font-semibold tap-scale"
              >
                Sync now
              </button>
              <button
                type="button"
                onClick={async () => {
                  await supabase?.auth.signOut();
                  setUserEmail(null);
                  setSyncMsg('Signed out');
                }}
                className="rounded-full bg-[#f3ede2] dark:bg-[#141b16] px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5 tap-scale"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full rounded-full bg-[#446353] text-[#fdfaf4] py-3 text-xs font-semibold tap-scale"
          >
            Sign in or Create Account
          </button>
        )}
      </section>

      {/* Theme */}
      <section className="rounded-3xl bg-white dark:bg-[#1c2623] p-5 border border-black/5 dark:border-white/10 space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">Appearance</div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['light', 'Light', Sun],
              ['dark', 'Dark', Moon],
              ['system', 'Auto', Sun]
            ] as const
          ).map(([val, label, Icon]) => (
            <button
              key={val}
              type="button"
              onClick={() => setTheme(val)}
              className={`rounded-2xl py-3 text-xs font-bold flex items-center justify-center gap-1.5 tap-scale ${
                profile.theme === val ? 'bg-[#5a8272] text-white' : 'bg-[#f6f4ef] dark:bg-[#141b19]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Status feedback */}
      {syncMsg && (
        <div className="rounded-2xl bg-[#e5eee6] dark:bg-[#1f3026] px-4 py-2.5 text-xs font-semibold text-[#314a3d] dark:text-[#b7d4c6]">
          {syncMsg}
        </div>
      )}

      {/* Notifications */}
      <section className="rounded-3xl bg-white dark:bg-[#1c2623] p-5 border border-black/5 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9] flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-[#5a8272]" />
            iPhone Push Notifications
          </span>
        </div>
        <p className="text-xs text-[#5a7068] dark:text-[#9cb2a9]">
          On iPhone, open in Safari, tap Share then Add to Home Screen, and open CigMa from the Home Screen first.
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={enablePush}
            className="rounded-2xl bg-[#446353] text-[#fdfaf4] py-3 text-xs font-bold tap-scale"
          >
            Enable Push
          </button>
          <button
            type="button"
            onClick={sendTestPush}
            className="rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] py-3 text-xs font-bold tap-scale"
          >
            Send Test
          </button>
        </div>
      </section>

      {/* iPhone Home Screen Widget (Scriptable) */}
      <section className="rounded-3xl bg-white dark:bg-[#1c2623] p-5 border border-black/5 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9] flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-[#5a8272]" />
            iPhone Home Screen Widget
          </span>
        </div>
        <p className="text-xs text-[#5a7068] dark:text-[#9cb2a9]">
          1. Install the free Scriptable app on iPhone. 2. Copy your Stats URL into scriptable/cigma-widget.js. 3. Add a Scriptable widget to your Home Screen.
        </p>
        <div className="rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] px-3 py-2 text-[11px] font-mono break-all select-all">
          {statsUrl}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={copyStatsUrl}
            className="rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] py-3 text-xs font-bold flex items-center justify-center gap-1.5 tap-scale"
          >
            <Copy className="w-4 h-4" />
            {copied ? 'Copied' : 'Copy URL'}
          </button>
          <button
            type="button"
            onClick={syncStatsForWidget}
            className="rounded-2xl bg-[#446353] text-[#fdfaf4] py-3 text-xs font-bold tap-scale"
          >
            Sync Widget Now
          </button>
        </div>
      </section>

      {/* Backup & Persistent Storage */}
      <section className="rounded-3xl bg-white dark:bg-[#1c2623] p-5 border border-black/5 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">Backup & Data</span>
          <span className="text-[11px] font-semibold text-[#5a8272]">
            Storage: {persisted ? 'Persistent' : 'Standard'}
          </span>
        </div>
        {!persisted && (
          <button
            type="button"
            onClick={async () => setPersisted(await requestPersistentStorage())}
            className="w-full rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] py-2.5 text-xs font-bold tap-scale"
          >
            Request persistent storage
          </button>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleExport}
            className="rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] py-3 text-xs font-bold flex items-center justify-center gap-1.5 tap-scale"
          >
            <Download className="w-4 h-4" />
            Export JSON
          </button>
          <label className="rounded-2xl bg-[#f6f4ef] dark:bg-[#141b19] py-3 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tap-scale">
            <Upload className="w-4 h-4" />
            Import JSON
            <input type="file" accept="application/json" className="hidden" onChange={(e) => handleImport(e.target.files?.[0] ?? null)} />
          </label>
        </div>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Delete all CigMa data on this device? This cannot be undone.')) {
              deleteAllData();
            }
          }}
          className="w-full rounded-2xl border border-rose-300 dark:border-rose-900 text-rose-700 dark:text-rose-300 py-3 text-xs font-bold flex items-center justify-center gap-1.5 tap-scale"
        >
          <Trash2 className="w-4 h-4" />
          Delete all my data
        </button>
      </section>
    </div>
  );
}
