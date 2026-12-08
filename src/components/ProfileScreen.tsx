import { useEffect, useState } from 'react';
import { Bell, Cloud, Copy, Download, LogOut, Moon, Share, PlusSquare, Sun, Trash2, Upload } from 'lucide-react';
import { db, deleteAllData, exportAllData, importAllData, requestPersistentStorage, type UserProfile } from '../db';
import { calculateQuitStats } from '../lib/stats';
import { supabase, syncProfileToSupabase } from '../lib/supabase';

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
    try {
      const res = await fetch(`/api/stats/${profile.statsToken}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          daysSmokeFree: stats.days,
          moneySaved: stats.moneySaved,
          currency: profile.currency,
          cigarettesAvoided: stats.cigarettesAvoided,
          nextMilestone: stats.nextMilestone.label
        })
      });
      setSyncMsg(res.ok ? 'Synced for Scriptable widget' : 'Backend offline (run npm run server)');
    } catch {
      setSyncMsg('Backend offline (run npm run server)');
    }
  };

  const enablePush = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return;
    setSyncMsg('Notifications enabled for morning tips');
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

      {/* iPhone Widget & Shortcuts */}
      <section className="rounded-3xl calm-gradient p-5 border border-white/70 dark:border-white/10 space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-[#5a7068] dark:text-[#9cb2a9]">
          iPhone Widget & Home Screen Shortcuts
        </div>
        <p className="text-xs text-[#4a5d56] dark:text-[#b7c7c0] leading-relaxed">
          Open <code>/sos.html</code> or <code>/planner.html</code> in Safari and tap Share <Share className="inline w-3.5 h-3.5" /> → Add to Home Screen <PlusSquare className="inline w-3.5 h-3.5" /> for dedicated one-tap icons.
        </p>
        <div className="rounded-2xl bg-white/80 dark:bg-[#141b19]/80 p-3 text-xs space-y-2">
          <div className="font-bold">Scriptable Widget Stats URL</div>
          <div className="font-mono text-[11px] break-all opacity-80">{statsUrl}</div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(statsUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="px-3 py-2 rounded-xl bg-[#5a8272] text-white font-bold flex items-center gap-1.5 tap-scale"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copied ? 'Copied' : 'Copy URL'}</span>
            </button>
            <button
              type="button"
              onClick={syncStatsForWidget}
              className="px-3 py-2 rounded-xl bg-[#f6f4ef] dark:bg-[#1c2623] font-bold tap-scale"
            >
              Sync now
            </button>
          </div>
          {syncMsg && <div className="text-[11px] text-[#4f7766] dark:text-[#9fc5b5] font-semibold">{syncMsg}</div>}
        </div>
      </section>

      {/* Notifications */}
      <button
        type="button"
        onClick={enablePush}
        className="w-full rounded-3xl bg-white dark:bg-[#1c2623] p-4 border border-black/5 dark:border-white/10 flex items-center justify-between text-sm font-bold tap-scale"
      >
        <span className="flex items-center gap-2.5">
          <Bell className="w-5 h-5 text-[#5a8272]" />
          Daily Morning Push Reminder
        </span>
        <span className="text-xs text-[#5a8272]">Configure</span>
      </button>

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
            if (window.confirm('Delete all Cigma data on this device? This cannot be undone.')) {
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
