import { db, type DailyLog, type UserProfile } from '../db';
import { toLocalDateKey } from './dates';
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
  now = new Date(),
  allLogs?: DailyLog[]
): WidgetSnapshot {
  const logDate = toLocalDateKey(now);
  const logsForStats = allLogs ?? (todayLog ? [todayLog] : undefined);
  const stats = calculateQuitStats(profile, now, logsForStats);
  const cutdown = generateDailyCutdownPlan(
    profile.quitDate,
    profile.cigarettesPerDay,
    now,
    profile.customDailyLimits,
    profile.approach
  );
  const todayEntry = cutdown.find((d) => d.isToday) ?? cutdown[0];
  const todayLimit = todayEntry?.limit ?? 0;
  const daysUntilQuit = stats.daysUntilQuit;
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

  const today = toLocalDateKey();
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
  now = new Date(),
  allLogs?: DailyLog[]
): Promise<WidgetSyncResult> {
  const logs = allLogs ?? (await db.dailyLogs.toArray().catch(() => []));
  const snap = buildWidgetSnapshot(profile, todayLog, now, logs);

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

export function getSosUrl(origin: string, baseUrl = '/'): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanBase = baseUrl.startsWith('/') ? baseUrl : `/${baseUrl}`;
  const normalizedBase = cleanBase.endsWith('/') ? cleanBase : `${cleanBase}/`;
  return `${cleanOrigin}${normalizedBase}sos.html`;
}

export function buildScriptableWidgetCode(params: {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  statsToken: string;
  appUrl: string;
  sosUrl?: string;
  fallbackStatsUrl?: string;
}): string {
  const supabaseUrl = (params.supabaseUrl || '').replace(/\/+$/, '');
  const supabaseAnonKey = params.supabaseAnonKey || '';
  const statsToken = params.statsToken;
  const appUrl = params.appUrl;
  const sosUrl = params.sosUrl || appUrl.replace(/\?log=today$/, 'sos.html');
  const fallbackStatsUrl = params.fallbackStatsUrl || '';

  return `// CigMa iOS Home Screen Widget for Scriptable (https://scriptable.app)
// Supports both Small and Medium widget sizes automatically.
// Tap Small to open Quick Log. In Medium, tap left to log or right for SOS Calm Mode.

const SUPABASE_URL = ${JSON.stringify(supabaseUrl)};
const SUPABASE_ANON_KEY = ${JSON.stringify(supabaseAnonKey)};
const STATS_TOKEN = ${JSON.stringify(statsToken)};
const APP_URL = ${JSON.stringify(appUrl)};
const SOS_URL = ${JSON.stringify(sosUrl)};
const FALLBACK_STATS_URL = ${JSON.stringify(fallbackStatsUrl)};

function todayLocalIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return \`\${y}-\${m}-\${day}\`;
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
    logDate: todayLocalIso(),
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
const today = todayLocalIso();
const smokedToday = data.logDate === today ? Number(data.smokedToday || 0) : 0;
const todayLimit = Number(data.todayLimit || 0);
const overLimit = smokedToday > todayLimit;
const remaining = Math.max(0, todayLimit - smokedToday);
const isMedium = config.widgetFamily === "medium";

const widget = new ListWidget();
widget.url = APP_URL;
widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);

const grad = new LinearGradient();
grad.locations = [0, 1];
grad.colors = [
  Color.dynamic(new Color("#f6f1e7"), new Color("#121814")),
  Color.dynamic(new Color("#e6efe9"), new Color("#1a231d"))
];
widget.backgroundGradient = grad;
widget.setPadding(14, 16, 14, 16);

const inkPrimary = Color.dynamic(new Color("#1e2923"), new Color("#f1ede4"));
const inkSecondary = Color.dynamic(new Color("#53635a"), new Color("#aab9b0"));
const accentSage = Color.dynamic(new Color("#3b5d4c"), new Color("#8bb89f"));
const clayAlert = Color.dynamic(new Color("#b86144"), new Color("#e29276"));

let statusLabel = "Smoke-free today";
if (todayLimit > 0) {
  statusLabel = overLimit
    ? \`Over cap (\${smokedToday}/\${todayLimit})\`
    : \`\${remaining} of \${todayLimit} left\`;
} else if (smokedToday > 0) {
  statusLabel = "Cap 0 · Reset now";
}

if (isMedium) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  // Left column: today's cigarette count & cap
  const left = row.addStack();
  left.layoutVertically();
  left.url = APP_URL;

  const eyebrow = left.addText("CigMa today");
  eyebrow.font = Font.semiboldSystemFont(11);
  eyebrow.textColor = inkSecondary;

  left.addSpacer(4);
  const countRow = left.addStack();
  countRow.centerAlignContent();
  const countText = countRow.addText(String(smokedToday));
  countText.font = Font.heavyRoundedSystemFont(36);
  countText.textColor = overLimit ? clayAlert : inkPrimary;
  countRow.addSpacer(5);
  const unitText = countRow.addText(smokedToday === 1 ? "cig" : "cigs");
  unitText.font = Font.semiboldRoundedSystemFont(15);
  unitText.textColor = inkSecondary;

  left.addSpacer(4);
  const sub = left.addText(statusLabel);
  sub.font = Font.semiboldSystemFont(12);
  sub.textColor = overLimit ? clayAlert : accentSage;

  left.addSpacer();
  const footer = left.addText(\`Log smoke\${formatSyncTime(data.updatedAt)}\`);
  footer.font = Font.mediumSystemFont(10);
  footer.textColor = inkSecondary;

  row.addSpacer();

  // Right column: savings + days + direct SOS pill
  const right = row.addStack();
  right.layoutVertically();
  right.size = new Size(138, 0);

  const savedLabel = right.addText(\`\${data.currency || "RM"}\${Math.round(Number(data.moneySaved || 0))} saved\`);
  savedLabel.font = Font.boldRoundedSystemFont(16);
  savedLabel.textColor = inkPrimary;

  const progressText =
    Number(data.daysUntilQuit || 0) > 0
      ? \`\${data.daysUntilQuit}d to Quit Day\`
      : \`\${data.daysSmokeFree || 0}d smoke-free\`;
  const prog = right.addText(progressText);
  prog.font = Font.mediumSystemFont(11);
  prog.textColor = inkSecondary;

  const avoided = right.addText(\`\${data.cigarettesAvoided || 0} avoided\`);
  avoided.font = Font.mediumSystemFont(11);
  avoided.textColor = inkSecondary;

  right.addSpacer(10);
  const sosPill = right.addStack();
  sosPill.url = SOS_URL;
  sosPill.backgroundColor = accentSage;
  sosPill.cornerRadius = 12;
  sosPill.setPadding(6, 10, 6, 10);
  const sosText = sosPill.addText("SOS Breathe");
  sosText.font = Font.semiboldSystemFont(11);
  sosText.textColor = Color.dynamic(new Color("#fcfaf5"), new Color("#121814"));
} else {
  const eyebrow = widget.addText("CigMa today");
  eyebrow.font = Font.semiboldSystemFont(11);
  eyebrow.textColor = inkSecondary;

  widget.addSpacer(6);

  const countRow = widget.addStack();
  countRow.centerAlignContent();
  const countText = countRow.addText(String(smokedToday));
  countText.font = Font.heavyRoundedSystemFont(34);
  countText.textColor = overLimit ? clayAlert : inkPrimary;

  countRow.addSpacer(6);

  const unitText = countRow.addText(smokedToday === 1 ? "cig" : "cigs");
  unitText.font = Font.semiboldRoundedSystemFont(15);
  unitText.textColor = inkSecondary;

  widget.addSpacer(4);

  const sub = widget.addText(statusLabel);
  sub.font = Font.semiboldSystemFont(12);
  sub.textColor = overLimit ? clayAlert : accentSage;

  widget.addSpacer();

  const footer = widget.addText(\`Tap to log\${formatSyncTime(data.updatedAt)}\`);
  footer.font = Font.mediumSystemFont(10);
  footer.textColor = inkSecondary;
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentSmall();
}
Script.complete();
`;
}
