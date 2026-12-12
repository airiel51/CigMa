// CigMa iOS Home Screen Widget for Scriptable (https://scriptable.app)
// Tip: In CigMa -> Profile -> iPhone Home Screen Widget, tap "Copy Script"
// to get this file pre-filled with your personal Supabase config & account token.
// Supports both Small and Medium widget sizes automatically.

const SUPABASE_URL = "https://your-project-ref.supabase.co";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
const STATS_TOKEN = "YOUR_STATS_TOKEN";
const APP_URL = "https://airiel51.github.io/CigMa/?log=today";
const SOS_URL = "https://airiel51.github.io/CigMa/sos.html";
const FALLBACK_STATS_URL = "";

function todayLocalIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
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
    ? `Over cap (${smokedToday}/${todayLimit})`
    : `${remaining} of ${todayLimit} left`;
} else if (smokedToday > 0) {
  statusLabel = "Cap 0 · Reset now";
}

if (isMedium) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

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
  const footer = left.addText(`Log smoke${formatSyncTime(data.updatedAt)}`);
  footer.font = Font.mediumSystemFont(10);
  footer.textColor = inkSecondary;

  row.addSpacer();

  const right = row.addStack();
  right.layoutVertically();
  right.size = new Size(138, 0);

  const savedLabel = right.addText(`${data.currency || "RM"}${Math.round(Number(data.moneySaved || 0))} saved`);
  savedLabel.font = Font.boldRoundedSystemFont(16);
  savedLabel.textColor = inkPrimary;

  const progressText =
    Number(data.daysUntilQuit || 0) > 0
      ? `${data.daysUntilQuit}d to Quit Day`
      : `${data.daysSmokeFree || 0}d smoke-free`;
  const prog = right.addText(progressText);
  prog.font = Font.mediumSystemFont(11);
  prog.textColor = inkSecondary;

  const avoided = right.addText(`${data.cigarettesAvoided || 0} avoided`);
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

  const footer = widget.addText(`Tap to log${formatSyncTime(data.updatedAt)}`);
  footer.font = Font.mediumSystemFont(10);
  footer.textColor = inkSecondary;
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentSmall();
}
Script.complete();
