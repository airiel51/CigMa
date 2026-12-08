// Cigma iOS Home Screen Widget for Scriptable (https://scriptable.app)
// 1. Copy your personal Stats URL from Cigma -> Profile -> Scriptable Widget Stats URL.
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

const title = widget.addText("CIGMA · SMOKE-FREE");
title.font = Font.boldSystemFont(10);
title.textColor = new Color("#4f7766");

widget.addSpacer(4);

const days = widget.addText(`${data.daysSmokeFree} days`);
days.font = Font.heavyRoundedSystemFont(28);
days.textColor = new Color("#24302b");

widget.addSpacer(6);

const saved = widget.addText(`Saved ${data.currency}${Number(data.moneySaved).toFixed(2)}`);
saved.font = Font.semiboldSystemFont(13);
saved.textColor = new Color("#3c5249");

const next = widget.addText(`Next: ${data.nextMilestone}`);
next.font = Font.systemFont(11);
next.textColor = new Color("#5a7068");

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentSmall();
}
Script.complete();
