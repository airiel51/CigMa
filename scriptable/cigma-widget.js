// CigMa iOS Home Screen Widget for Scriptable (https://scriptable.app)
// Tip: In CigMa -> Profile -> iPhone Home Screen Widget, tap "Copy Script"
// to get this file pre-filled with your personal Supabase config & account token.

const SUPABASE_URL = "https://your-project-ref.supabase.co";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
const STATS_TOKEN = "YOUR_STATS_TOKEN";
const APP_URL = "https://airiel51.github.io/CigMa/?log=today";
const FALLBACK_STATS_URL = "";

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatSyncTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return ` · ${hh}:${mm}`;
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
    if (SUPABASE_URL && SUPABASE_ANON_KEY && STATS_TOKEN && !STATS_TOKEN.includes("YOUR_")) {
      const req = new Request(`${SUPABASE_URL}/rest/v1/rpc/get_widget_stats`);
      req.method = "POST";
      req.headers = {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`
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
    ? `Over cap (${smokedToday}/${todayLimit})`
    : `${remaining} of ${todayLimit} left`;
} else if (smokedToday > 0) {
  statusLabel = "Cap: 0 · Reset now";
}

const sub = widget.addText(statusLabel);
sub.font = Font.semiboldSystemFont(12);
sub.textColor = overLimit
  ? Color.dynamic(new Color("#a85237"), new Color("#e6a28c"))
  : Color.dynamic(new Color("#3c5249"), new Color("#b7c9bf"));

widget.addSpacer();

const footer = widget.addText(`Tap to log${formatSyncTime(data.updatedAt) || " →"}`);
footer.font = Font.mediumSystemFont(11);
footer.textColor = Color.dynamic(new Color("#446353"), new Color("#8eb4a0"));

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentSmall();
}
Script.complete();
