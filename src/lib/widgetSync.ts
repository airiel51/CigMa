import { db, type DailyLog, type UserProfile } from '../db';
import { generateDailyCutdownPlan } from './planGenerator';
import { calculateQuitStats } from './stats';
import { isSupabaseConfigured, supabase } from './supabase';

export interface WidgetSnapshot {
  logDate: string;
  smokedToday: number;
  todayLimit: number;
  daysSmokeFree: number;
  moneySaved: number;
  currency: string;
  cigarettesAvoided: number;
  daysUntilQuit: number;
  nextMilestone: string;
}

export interface WidgetSyncResult {
  ok: boolean;
  target: 'supabase' | 'server' | 'none';
  message: string;
}

export interface RemoteWidgetRow {
  stats_token: string;
  log_date: string;
  smoked_today: number;
  updated_at: string;
}

export function buildWidgetSnapshot(
  profile: UserProfile,
  todayLog?: DailyLog,
  now = new Date()
): WidgetSnapshot {
  const logDate = now.toISOString().slice(0, 10);
  const stats = calculateQuitStats(profile, now);
  const cutdown = generateDailyCutdownPlan(
    profile.quitDate,
    profile.cigarettesPerDay,
    now,
    profile.customDailyLimits
  );
  const todayEntry = cutdown.find((d) => d.isToday) ?? cutdown[0];
  const todayLimit = todayEntry?.limit ?? 0;
  const daysUntilQuit = Math.max(0, cutdown.length - 1);
  const smokedToday =
    todayLog && todayLog.date === logDate && todayLog.smoked
      ? Math.max(0, Math.min(200, Math.floor(todayLog.count)))
      : 0;

  return {
    logDate,
    smokedToday,
    todayLimit,
    daysSmokeFree: stats.days,
    moneySaved: stats.moneySaved,
    currency: profile.currency || 'RM',
    cigarettesAvoided: stats.cigarettesAvoided,
    daysUntilQuit,
    nextMilestone: stats.nextMilestone.label
  };
}

export async function applyRemoteWidgetRow(
  row: RemoteWidgetRow,
  localProfile?: UserProfile
): Promise<void> {
  if (localProfile && row.stats_token && row.stats_token !== localProfile.statsToken) {
    await db.profile.update('me', { statsToken: row.stats_token });
  }

  const today = new Date().toISOString().slice(0, 10);
  if (row.log_date !== today) return;

  const localLog = await db.dailyLogs.get(today);
  const remoteTime = Date.parse(row.updated_at || '');
  const localTime = localLog ? Date.parse(localLog.updatedAt || '') : 0;

  if (!localLog || (Number.isFinite(remoteTime) && remoteTime > localTime)) {
    const count = Math.max(0, Math.min(200, Math.floor(Number(row.smoked_today || 0))));
    await db.dailyLogs.put({
      date: today,
      smoked: count > 0,
      count,
      updatedAt: row.updated_at || new Date().toISOString()
    });
  }
}

export async function reconcileAccountWidgetState(profile: UserProfile): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return null;

    const { data: remoteSnap } = await supabase
      .from('widget_snapshots')
      .select('stats_token, log_date, smoked_today, updated_at')
      .eq('user_id', userId)
      .maybeSingle<RemoteWidgetRow>();

    if (remoteSnap) {
      await applyRemoteWidgetRow(remoteSnap, profile);
      return userId;
    }

    // No snapshot yet; check if profile already has a canonical stats_token
    const { data: remoteProfile } = await supabase
      .from('profiles')
      .select('stats_token')
      .eq('user_id', userId)
      .maybeSingle<{ stats_token: string }>();

    if (remoteProfile?.stats_token && remoteProfile.stats_token !== profile.statsToken) {
      await db.profile.update('me', { statsToken: remoteProfile.stats_token });
    }

    return userId;
  } catch {
    return null;
  }
}

export function subscribeToAccountWidgetRealtime(
  userId: string,
  onRemoteRow: (row: RemoteWidgetRow) => void
): () => void {
  if (!supabase) return () => {};

  const channel = supabase
    .channel(`widget_snapshots:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'widget_snapshots',
        filter: `user_id=eq.${userId}`
      },
      (payload) => {
        const next = payload.new as Partial<RemoteWidgetRow> | undefined;
        if (next && typeof next.log_date === 'string') {
          onRemoteRow({
            stats_token: String(next.stats_token || ''),
            log_date: next.log_date,
            smoked_today: Number(next.smoked_today || 0),
            updated_at: String(next.updated_at || new Date().toISOString())
          });
        }
      }
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}

export async function syncWidgetSnapshot(
  profile: UserProfile,
  todayLog?: DailyLog,
  now = new Date()
): Promise<WidgetSyncResult> {
  const snap = buildWidgetSnapshot(profile, todayLog, now);

  if (supabase) {
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) {
        const { error } = await supabase.from('widget_snapshots').upsert(
          {
            user_id: userData.user.id,
            stats_token: profile.statsToken,
            log_date: snap.logDate,
            smoked_today: snap.smokedToday,
            today_limit: snap.todayLimit,
            days_smoke_free: snap.daysSmokeFree,
            money_saved: snap.moneySaved,
            currency: snap.currency,
            cigarettes_avoided: snap.cigarettesAvoided,
            days_until_quit: snap.daysUntilQuit,
            next_milestone: snap.nextMilestone,
            updated_at: now.toISOString()
          },
          { onConflict: 'user_id' }
        );

        if (!error) {
          return { ok: true, target: 'supabase', message: 'Widget synced to iPhone (Supabase)' };
        }
        return { ok: false, target: 'supabase', message: `Widget sync failed: ${error.message}` };
      }
    } catch {
      // Fall through to local server fallback
    }
  }

  try {
    const res = await fetch(`/api/stats/${profile.statsToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snap)
    });
    if (res.ok) {
      return { ok: true, target: 'server', message: 'Synced for iPhone Scriptable widget' };
    }
  } catch {
    // Offline or no local server
  }

  return {
    ok: false,
    target: 'none',
    message: isSupabaseConfigured
      ? 'Sign in above to auto-sync your iPhone widget'
      : 'Backend offline (configure Supabase or run npm run server)'
  };
}

export function getDashboardLogUrl(origin: string, baseUrl = '/'): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanBase = baseUrl.startsWith('/') ? baseUrl : `/${baseUrl}`;
  const normalizedBase = cleanBase.endsWith('/') ? cleanBase : `${cleanBase}/`;
  return `${cleanOrigin}${normalizedBase}?log=today`;
}

export function buildScriptableWidgetCode(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  statsToken: string;
  appUrl: string;
  fallbackStatsUrl?: string;
}): string {
  const supabaseUrl = (params.supabaseUrl || '').replace(/\/+$/, '');
  const supabaseAnonKey = params.supabaseAnonKey || '';
  const statsToken = params.statsToken;
  const appUrl = params.appUrl;
  const fallbackStatsUrl = params.fallbackStatsUrl || '';

  return `// CigMa iOS Home Screen Widget for Scriptable (https://scriptable.app)
// Bound to your CigMa account via Supabase. Tap the widget to open the dashboard and log.

const SUPABASE_URL = ${JSON.stringify(supabaseUrl)};
const SUPABASE_ANON_KEY = ${JSON.stringify(supabaseAnonKey)};
const STATS_TOKEN = ${JSON.stringify(statsToken)};
const APP_URL = ${JSON.stringify(appUrl)};
const FALLBACK_STATS_URL = ${JSON.stringify(fallbackStatsUrl)};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatSyncTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return \` · \${hh}:\${mm}\`;
}

async function loadStats() {
  const fallback = {
    logDate: todayIso(),
    smokedToday: 0,
    todayLimit: 0,
    daysSmokeFree: 0,
    moneySaved: 0,
    currency: "RM",
    cigarettesAvoided: 0,
    daysUntilQuit: 0,
    nextMilestone: "24 Hours Free",
    updatedAt: ""
  };

  try {
    if (SUPABASE_URL && SUPABASE_ANON_KEY && STATS_TOKEN) {
      const req = new Request(\`\${SUPABASE_URL}/rest/v1/rpc/get_widget_stats\`);
      req.method = "POST";
      req.headers = {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
        apikey: SUPABASE_ANON_KEY,
        Authorization: \`Bearer \${SUPABASE_ANON_KEY}\`
      };
      req.body = JSON.stringify({ p_token: STATS_TOKEN });
      req.timeoutInterval = 10;
      const json = await req.loadJSON();
      if (json && typeof json === "object" && !json.code) {
        return { ...fallback, ...json };
      }
    }

    if (FALLBACK_STATS_URL) {
      const req = new Request(FALLBACK_STATS_URL);
      req.headers = { "Cache-Control": "no-cache" };
      req.timeoutInterval = 10;
      const json = await req.loadJSON();
      if (json && typeof json === "object") {
        return { ...fallback, ...json };
      }
    }
  } catch {
    // Use fallback when offline
  }
  return fallback;
}

const data = await loadStats();
const today = todayIso();
const smokedToday = data.logDate === today ? Number(data.smokedToday || 0) : 0;
const todayLimit = Number(data.todayLimit || 0);
const overLimit = smokedToday > todayLimit;
const remaining = Math.max(0, todayLimit - smokedToday);

const widget = new ListWidget();
widget.url = APP_URL;
// Request iOS WidgetKit to refresh as soon as allowed (~5-15 min)
widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);

const grad = new LinearGradient();
grad.locations = [0, 1];
grad.colors = [
  Color.dynamic(new Color("#f7f3eb"), new Color("#151d18")),
  Color.dynamic(new Color("#e2ece6"), new Color("#1d2822"))
];
widget.backgroundGradient = grad;
widget.setPadding(14, 14, 14, 14);

const eyebrow = widget.addText("CIGMA · TODAY");
eyebrow.font = Font.boldSystemFont(10);
eyebrow.textColor = Color.dynamic(new Color("#5a7068"), new Color("#9cb2a6"));

widget.addSpacer(6);

const countRow = widget.addStack();
countRow.centerAlignContent();
const countText = countRow.addText(String(smokedToday));
countText.font = Font.heavyRoundedSystemFont(34);
countText.textColor = overLimit
  ? Color.dynamic(new Color("#c06244"), new Color("#e28f74"))
  : Color.dynamic(new Color("#24302b"), new Color("#f3f0e8"));

countRow.addSpacer(6);

const unitText = countRow.addText(smokedToday === 1 ? "cig" : "cigs");
unitText.font = Font.semiboldRoundedSystemFont(15);
unitText.textColor = Color.dynamic(new Color("#4f655b"), new Color("#a8bab0"));

widget.addSpacer(4);

let statusLabel = "Smoke-free today";
if (todayLimit > 0) {
  statusLabel = overLimit
    ? \`Over cap (\${smokedToday}/\${todayLimit})\`
    : \`\${remaining} of \${todayLimit} left\`;
} else if (smokedToday > 0) {
  statusLabel = "Cap: 0 · Reset now";
}

const sub = widget.addText(statusLabel);
sub.font = Font.semiboldSystemFont(12);
sub.textColor = overLimit
  ? Color.dynamic(new Color("#a85237"), new Color("#e6a28c"))
  : Color.dynamic(new Color("#3c5249"), new Color("#b7c9bf"));

widget.addSpacer();

const footer = widget.addText(\`Tap to log\${formatSyncTime(data.updatedAt) || " →"}\`);
footer.font = Font.mediumSystemFont(11);
footer.textColor = Color.dynamic(new Color("#446353"), new Color("#8eb4a0"));

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentSmall();
}
Script.complete();
`;
}
