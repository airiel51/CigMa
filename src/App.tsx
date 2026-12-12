import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck2, Home, TrendingUp, User } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { toLocalDateKey } from './lib/dates';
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
import { TipsVaultSheet } from './components/TipsVaultSheet';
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
  const [previousTab, setPreviousTab] = useState<Tab>('home');
  const [openSmokeLog, setOpenSmokeLog] = useState<boolean>(hasWidgetLogIntent);
  const [tipsVaultOpen, setTipsVaultOpen] = useState(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const lastSyncedSigRef = useRef<string>('');

  const today = toLocalDateKey();
  const profile = useLiveQuery(() => db.profile.get('me'), [], 'loading' as const);
  const todayLog = useLiveQuery(() => db.dailyLogs.get(today), [today]);
  const allDailyLogs = useLiveQuery(() => db.dailyLogs.toArray(), [], []);
  const tipState = useLiveQuery(() => db.tipsState.get('state'), []);

  const navigateTo = useCallback(
    (next: Tab) => {
      if (next !== tab) {
        setPreviousTab(tab);
        setTab(next);
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    },
    [tab]
  );

  // Apply light/dark theme + react to OS changes when theme === 'system'
  useEffect(() => {
    const theme = profile && profile !== 'loading' ? profile.theme : 'system';
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const isDark = theme === 'dark' || (theme === 'system' && mq.matches);
      root.classList.toggle('dark', isDark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [profile]);

  // Rotate Tip of the Moment on app open and returning to foreground (never clobbers currency)
  const rotateTip = useCallback(async () => {
    const p = await db.profile.get('me');
    if (!p?.onboardingComplete) return;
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
    void rotateTip();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void rotateTip();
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

  // Auto-push widget snapshot whenever profile or daily logs change
  useEffect(() => {
    if (!authUserId || !onboardingDone || !loadedProfile) return;
    const snap = buildWidgetSnapshot(loadedProfile, todayLog, new Date(), allDailyLogs);
    const sig = JSON.stringify({ token: loadedProfile.statsToken, ...snap });
    if (sig === lastSyncedSigRef.current) return;
    const timer = setTimeout(() => {
      lastSyncedSigRef.current = sig;
      void syncWidgetSnapshot(loadedProfile, todayLog, new Date(), allDailyLogs);
    }, 250);
    return () => clearTimeout(timer);
  }, [authUserId, onboardingDone, loadedProfile, todayLog, allDailyLogs]);

  if (profile === 'loading') {
    return <div className="min-h-dvh bg-[var(--bg-canvas)]" />;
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
        profile={profile}
        onSuccess={() => setTab('profile')}
        onBack={() => setTab('profile')}
      />
    );
  }

  const navItems: { id: 'home' | 'planner' | 'progress' | 'profile'; label: string; Icon: typeof Home }[] = [
    { id: 'home', label: en.tabs.home, Icon: Home },
    { id: 'planner', label: en.tabs.planner, Icon: CalendarCheck2 },
    { id: 'progress', label: en.tabs.progress, Icon: TrendingUp },
    { id: 'profile', label: en.tabs.profile, Icon: User }
  ];

  const hideBottomNav = tab === 'companion';

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      <main
        className={`flex-1 px-5 pt-[calc(var(--safe-top)+12px)] ${
          hideBottomNav ? 'pb-[calc(var(--safe-bottom)+18px)]' : 'pb-[calc(var(--safe-bottom)+104px)]'
        }`}
      >
        {tab === 'home' && (
          <HomeScreen
            profile={profile}
            currentTip={currentTip}
            isFavorite={favoriteIds.includes(currentTip.id)}
            isSaved={savedIds.includes(currentTip.id)}
            savedCount={savedIds.length}
            onToggleFavorite={toggleFavorite}
            onToggleSaved={toggleSaved}
            onNextTip={() => void rotateTip()}
            onOpenTipsVault={() => setTipsVaultOpen(true)}
            onOpenSos={() => navigateTo('sos')}
            onOpenCompanion={() => navigateTo('companion')}
            onOpenPlanner={() => navigateTo('planner')}
            autoOpenSmokeLog={openSmokeLog}
            onConsumedAutoOpenSmokeLog={consumeSmokeLogIntent}
          />
        )}
        {tab === 'planner' && <PlannerScreen profile={profile} />}
        {tab === 'companion' && (
          <CompanionScreen
            profile={profile}
            onBack={() => setTab(previousTab === 'sos' ? 'sos' : 'home')}
            onOpenSos={() => navigateTo('sos')}
          />
        )}
        {tab === 'progress' && <ProgressScreen profile={profile} />}
        {tab === 'profile' && (
          <ProfileScreen
            profile={profile}
            savedTipCount={savedIds.length}
            onOpenTipsVault={() => setTipsVaultOpen(true)}
            onOpenAuth={() => navigateTo('auth')}
          />
        )}
        {tab === 'sos' && (
          <SosScreen
            profile={profile}
            onClose={() => setTab('home')}
            onOpenCompanion={() => navigateTo('companion')}
          />
        )}
      </main>

      {/* Floating Botanical Bottom Tab Bar */}
      {!hideBottomNav && (
        <nav
          aria-label="Primary navigation"
          className="fixed bottom-0 left-0 right-0 px-4 pb-[calc(var(--safe-bottom)+12px)] pt-5 z-40 pointer-events-none bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/92 to-transparent"
        >
          <div className="max-w-md mx-auto surface-card rounded-full grid grid-cols-4 p-1.5 pointer-events-auto">
            {navItems.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigateTo(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-full text-[11px] font-semibold transition-colors tap-scale ${
                    active ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-ink-2'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.2 : 1.8} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Searchable Tips Vault Sheet */}
      <TipsVaultSheet
        open={tipsVaultOpen}
        onClose={() => setTipsVaultOpen(false)}
        favoriteIds={favoriteIds}
        savedIds={savedIds}
        onToggleFavorite={toggleFavorite}
        onToggleSaved={toggleSaved}
      />
    </div>
  );
}
export default App;
