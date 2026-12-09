// CigMa iOS Home Screen Widget for Scriptable (https://scriptable.app)
// 1. Copy your personal Stats URL from CigMa -> Profile -> Scriptable Widget Stats URL.
// 2. Paste it into STATS_URL below, save in Scriptable, and add a Small/Medium Scriptable widget to your iPhone Home Screen.

const STATS_URL = "https://your-cigma-domain.vercel.app/api/stats/YOUR_TOKEN";

async function loadStats() {
  try {
    const req = new Request(STATS_URL);
    req.timeoutInterval = 10;
    return await req.loadJSON();
  } catch {
    return {
      daysSmokeFree: 0,
      moneySaved: 0,
      currency: "RM",
      cigarettesAvoided: 0,
      todayLimit: 0,
      daysUntilQuit: 0,
      nextMilestone: "24 Hours Free"
    };
  }
}

const data = await loadStats();
const widget = new ListWidget();

const grad = new LinearGradient();
grad.locations = [0, 1];
grad.colors = [new Color("#dcebe4"), new Color("#e6eef0")];
widget.backgroundGradient = grad;
widget.setPadding(14, 14, 14, 14);

const isTapering = Number(data.daysUntilQuit || 0) > 0;
const title = widget.addText(isTapering ? "CIGMA · TODAY'S CAP" : "CIGMA · SMOKE-FREE");
title.font = Font.boldSystemFont(10);
title.textColor = new Color("#4f7766");

widget.addSpacer(4);

const headline = widget.addText(isTapering ? `Max ${data.todayLimit} cigs` : `${data.daysSmokeFree} days`);
headline.font = Font.heavyRoundedSystemFont(26);
headline.textColor = new Color("#24302b");

widget.addSpacer(6);

const sub = widget.addText(
  isTapering
    ? `${data.daysUntilQuit}d to Quit Day`
    : `Saved ${data.currency}${Number(data.moneySaved).toFixed(2)}`
);
sub.font = Font.semiboldSystemFont(13);
sub.textColor = new Color("#3c5249");

const next = widget.addText(isTapering ? "Tap to open planner" : `Next: ${data.nextMilestone}`);
next.font = Font.systemFont(11);
next.textColor = new Color("#5a7068");

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentSmall();
}
Script.complete();
