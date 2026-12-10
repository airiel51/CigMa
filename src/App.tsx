import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck2, Home, TrendingUp, User } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { getQuitStage } from './lib/planGenerator';
import { supabase } from './lib/supabase';
import { createInitialTipState, getTimeOfDay, getTipById, pickNextTip } from './lib/tipEngine';
import {
  applyRemoteWidgetRow,
  buildWidgetSnapshot,
  reconcileAccountWidgetState,
  subscribeToAccountWidgetRealtime,
  syncWidgetSnapshot
} from './lib/widgetSync';
import { Onboarding } from './components/Onboarding';
import { HomeScreen } from './components/HomeScreen';
import { PlannerScreen } from './components/PlannerScreen';
import { CompanionScreen } from './components/CompanionScreen';
import { ProgressScreen } from './components/ProgressScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { SosScreen } from './components/SosScreen';
import { AuthScreen } from './components/AuthScreen';
import { en } from './i18n/en';

type Tab = 'home' | 'planner' | 'companion' | 'progress' | 'profile' | 'sos' | 'auth';

function hasWidgetLogIntent(): boolean {
  return new URLSearchParams(window.location.search).get('log') === 'today';
}

function resolveInitialTab(): Tab {
  if (hasWidgetLogIntent()) return 'home';
  const fromBody = document.body.dataset.initialTab;
  if (fromBody === 'sos' || fromBody === 'planner') return fromBody;
  const path = window.location.pathname.toLowerCase();
  if (path.includes('sos')) return 'sos';
  if (path.includes('planner')) return 'planner';
  return 'home';
}

export function App() {
  const [tab, setTab] = useState<Tab>(resolveInitialTab);
  const [openSmokeLog, setOpenSmokeLog] = useState<boolean>(hasWidgetLogIntent);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const lastSyncedSigRef = useRef<string>('');
  const today = new Date().toISOString().slice(0, 10);
  const profile = useLiveQuery(() => db.profile.get('me'), [], 'loading' as const);
  const todayLog = useLiveQuery(() => db.dailyLogs.get(today), [today]);
  const tipState = useLiveQuery(() => db.tipsState.get('state'), []);

  // Apply light/dark theme
  useEffect(() => {
    const theme = profile && profile !== 'loading' ? profile.theme : 'system';
    const root = document.documentElement;
    const isDark =
      theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', isDark);
  }, [profile]);

  // Rotate Tip of the Moment on app open and whenever returning to foreground
  const rotateTip = useCallback(async () => {
    const p = await db.profile.get('me');
    if (!p?.onboardingComplete) return;
    if (p.currency === '$') {
      await db.profile.update('me', { currency: 'RM' });
    }
    const state = (await db.tipsState.get('state')) ?? createInitialTipState();
    const latestCheckin = await db.checkins.orderBy('createdAt').last();
    const { tip, nextShownIds } = pickNextTip({
      shownIds: state.shownIds,
      stage: getQuitStage(p.quitDate),
      timeOfDay: getTimeOfDay(),
      latestCheckin
    });
    await db.tipsState.put({
      ...state,
      shownIds: nextShownIds,
      currentTipId: tip.id,
      lastRotatedAt: Date.now()
    });
  }, []);

  const onboardingDone = profile !== 'loading' && Boolean(profile?.onboardingComplete);

  useEffect(() => {
    if (!onboardingDone) return;
    rotateTip();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        rotateTip();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [onboardingDone, rotateTip]);

  const consumeSmokeLogIntent = useCallback(() => {
    setOpenSmokeLog(false);
    const url = new URL(window.location.href);
    if (url.searchParams.has('log')) {
      url.searchParams.delete('log');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  // Track signed-in Supabase account for realtime widget sync
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) setAuthUserId(data.user?.id ?? null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthUserId(session?.user?.id ?? null);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadedProfile = profile && profile !== 'loading' ? profile : null;

  // Reconcile account stats_token & subscribe to Supabase Realtime updates
  useEffect(() => {
    if (!authUserId || !onboardingDone || !loadedProfile) return;
    void reconcileAccountWidgetState(loadedProfile);
    return subscribeToAccountWidgetRealtime(authUserId, (row) => {
      void applyRemoteWidgetRow(row, loadedProfile);
    });
  }, [authUserId, onboardingDone, loadedProfile?.statsToken]);

  // Auto-push widget snapshot whenever profile or today's smoke log changes
  useEffect(() => {
    if (!authUserId || !onboardingDone || !loadedProfile) return;
    const snap = buildWidgetSnapshot(loadedProfile, todayLog);
    const sig = JSON.stringify({ token: loadedProfile.statsToken, ...snap });
    if (sig === lastSyncedSigRef.current) return;
    const timer = setTimeout(() => {
      lastSyncedSigRef.current = sig;
      void syncWidgetSnapshot(loadedProfile, todayLog);
    }, 250);
    return () => clearTimeout(timer);
  }, [authUserId, onboardingDone, loadedProfile, todayLog]);

  if (profile === 'loading') {
    return <div className="min-h-dvh calm-gradient" />;
  }

  if (!profile || !profile.onboardingComplete) {
    return <Onboarding onComplete={() => setTab(resolveInitialTab())} />;
  }

  const currentTip = getTipById(tipState?.currentTipId ?? null);
  const favoriteIds = tipState?.favoriteIds ?? [];
  const savedIds = tipState?.savedIds ?? [];

  const toggleFavorite = async (id: string) => {
    const state = (await db.tipsState.get('state')) ?? createInitialTipState();
    const next = state.favoriteIds.includes(id)
      ? state.favoriteIds.filter((x) => x !== id)
      : [...state.favoriteIds, id];
    await db.tipsState.put({ ...state, favoriteIds: next });
  };

  const toggleSaved = async (id: string) => {
    const state = (await db.tipsState.get('state')) ?? createInitialTipState();
    const next = state.savedIds.includes(id)
      ? state.savedIds.filter((x) => x !== id)
      : [...state.savedIds, id];
    await db.tipsState.put({ ...state, savedIds: next });
  };

  if (tab === 'auth') {
    return (
      <AuthScreen
        onSuccess={() => setTab('profile')}
        onBack={() => setTab('profile')}
      />
    );
  }

  const navItems: { id: Exclude<Tab, 'sos' | 'auth' | 'companion'>; label: string; Icon: typeof Home }[] = [
    { id: 'home', label: en.tabs.home, Icon: Home },
    { id: 'planner', label: en.tabs.planner, Icon: CalendarCheck2 },
    { id: 'progress', label: en.tabs.progress, Icon: TrendingUp },
    { id: 'profile', label: en.tabs.profile, Icon: User }
  ];

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      <main className="flex-1 px-5 pt-[calc(var(--safe-top)+12px)] pb-[calc(var(--safe-bottom)+104px)]">
        {tab === 'home' && (
          <HomeScreen
            profile={profile}
            currentTip={currentTip}
            isFavorite={favoriteIds.includes(currentTip.id)}
            isSaved={savedIds.includes(currentTip.id)}
            onToggleFavorite={toggleFavorite}
            onToggleSaved={toggleSaved}
            onOpenSos={() => setTab('sos')}
            onOpenPlanner={() => setTab('planner')}
            autoOpenSmokeLog={openSmokeLog}
            onConsumedAutoOpenSmokeLog={consumeSmokeLogIntent}
          />
        )}
        {tab === 'planner' && <PlannerScreen profile={profile} />}
        {tab === 'companion' && <CompanionScreen profile={profile} />}
        {tab === 'progress' && <ProgressScreen profile={profile} />}
        {tab === 'profile' && <ProfileScreen profile={profile} onOpenAuth={() => setTab('auth')} />}
        {tab === 'sos' && <SosScreen profile={profile} onClose={() => setTab('home')} />}
      </main>

      {/* Floating Organic Bottom Tab Bar with smooth backdrop fade */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 left-0 right-0 px-4 pb-[calc(var(--safe-bottom)+12px)] pt-6 z-40 pointer-events-none bg-gradient-to-t from-[#f7f3eb] via-[#f7f3eb]/90 to-transparent dark:from-[#131915] dark:via-[#131915]/90"
      >
        <div className="max-w-md mx-auto organic-card rounded-full grid grid-cols-4 p-1.5 shadow-lg pointer-events-auto">
          {navItems.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-2 rounded-full text-[10px] font-semibold transition-colors tap-scale ${
                  active
                    ? 'bg-[#446353] text-[#fdfaf4]'
                    : 'text-[#6c7d73] dark:text-[#96a99e]'
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={active ? 2.2 : 1.8} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
export default App;
