import type { ChatMessage, TriggerType, UserProfile } from '../db';
import type { QuitStats } from './stats';
import { en } from '../i18n/en';

export const CRISIS_REGEX = /\b(suicide|kill myself|self[- ]?harm|end my life|want to die|hurt myself)\b/i;

export interface CoachContext {
  profile: UserProfile;
  stats?: QuitStats;
  history?: Pick<ChatMessage, 'role' | 'content'>[];
  usedToday?: number;
  dailyLimit?: number;
}

export interface CoachReply {
  text: string;
  isCrisis: boolean;
  followUps: string[];
}

const TRIGGER_SCRIPTS: Record<TriggerType, { reframe: string; action: string }> = {
  coffee: {
    reframe: 'Your brain paired caffeine with nicotine through repetition, not real need. Sipping coffee without smoking rewires that link fast.',
    action: 'Switch hands for your mug, drink half a glass of cold water right after, and move to a different chair for 3 minutes.'
  },
  stress: {
    reframe: 'Nicotine mimics relief only because it temporarily stops withdrawal. It leaves your stress hormones and heart rate higher afterward.',
    action: 'Do two physiological sighs right now: inhale through your nose, take one quick top-up sniff, then exhale slowly through your mouth.'
  },
  after_meals: {
    reframe: 'The after-meal urge is a timing cue marking "meal finished." Give your brain a sharper closing signal instead.',
    action: 'Brush your teeth, chew strong mint gum, or stand up and clear the table immediately so you skip the sitting-down trap.'
  },
  social: {
    reframe: 'Watching others smoke triggers mirror habits, not hunger. Most social urges drop once the first 5 minutes pass.',
    action: 'Hold a cold glass in your usual smoking hand and step slightly upwind or grab a 2-minute restroom reset.'
  },
  boredom: {
    reframe: 'Boredom cravings are really a request for stimulation and a hand-to-mouth ritual.',
    action: 'Change rooms right now and pick a 3-minute hands-busy task: wash dishes, stretch your calves, or message a friend.'
  },
  alcohol: {
    reframe: 'Alcohol lowers your pause reflex while speeding up nicotine cravings. The urge feels louder than it actually is.',
    action: 'Order a tall sparkling water with lime next, step away from the outdoor smoking area, and check back in 10 minutes.'
  }
};

function detectTrigger(lower: string): TriggerType | null {
  if (lower.includes('coffee') || lower.includes('morning') || lower.includes('caffeine')) return 'coffee';
  if (lower.includes('meal') || lower.includes('lunch') || lower.includes('dinner') || lower.includes('eat')) return 'after_meals';
  if (lower.includes('stress') || lower.includes('anxious') || lower.includes('work') || lower.includes('angry') || lower.includes('overwhelm')) return 'stress';
  if (lower.includes('friend') || lower.includes('party') || lower.includes('coworker') || lower.includes('social')) return 'social';
  if (lower.includes('drink') || lower.includes('beer') || lower.includes('bar') || lower.includes('alcohol')) return 'alcohol';
  if (lower.includes('bored') || lower.includes('waiting') || lower.includes('scroll')) return 'boredom';
  return null;
}

/**
 * Multi-turn offline CBT and Motivational Interviewing coach.
 * Uses user's real triggers, "why", savings, and prior messages for grounded responses.
 */
export function buildOfflineCoachReply(rawInput: string, ctx: CoachContext): CoachReply {
  const text = rawInput.trim();
  const lower = text.toLowerCase();
  const { profile, stats, history = [], usedToday = 0, dailyLimit = 0 } = ctx;

  if (CRISIS_REGEX.test(text)) {
    return {
      text: en.crisisBanner,
      isCrisis: true,
      followUps: []
    };
  }

  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant')?.content.toLowerCase() ?? '';

  // 1. "Play the tape forward" CBT exercise
  if (lower.includes('tape forward') || lower.includes('just one') || lower.includes('one cigarette')) {
    return {
      text: `Let's play the next 15 minutes forward, ${profile.name}. Minute 1: short head rush. Minute 4: stale taste and the itch for a second one restarts. Now play skipping it: minute 5 the wave drops, and minute 15 you still own today. Which version do you want 15 minutes from now?`,
      isCrisis: false,
      followUps: ['I want to wait it out', 'Open SOS breathing', 'I feel stressed']
    };
  }

  // 2. Slip recovery (zero shame, immediate reset)
  if (lower.includes('slip') || lower.includes('smoked') || lower.includes('relaps') || lower.includes('gave in')) {
    const capNote =
      dailyLimit > 0 && usedToday <= dailyLimit
        ? `You are still inside today's cap (${usedToday}/${dailyLimit}).`
        : `One slip does not erase the ${stats ? stats.cigarettesAvoided : 0} cigarettes you already skipped.`;
    return {
      text: `Thank you for being straight about it. ${capNote} Treat it like data, not a verdict: what happened in the 2 minutes right before you lit up?`,
      isCrisis: false,
      followUps: ['Stress hit suddenly', 'Coffee or after a meal', 'Help me reset today']
    };
  }

  // 3. Reset after a slip
  if (lower.includes('reset today') || lower.includes('start again')) {
    return {
      text: `Good call. Drink a full glass of water, throw out any spare cigarette within arm's reach, and commit to just the next 2 hours clean. Your quit stays intact the moment you stop at one.`,
      isCrisis: false,
      followUps: ['Remind me why I started', 'Ride a craving']
    };
  }

  // 4. Specific trigger reframing (checked before generic craving so "craving with coffee" gets targeted advice)
  const matchedTrigger = detectTrigger(lower);
  if (matchedTrigger) {
    const script = TRIGGER_SCRIPTS[matchedTrigger];
    return {
      text: `${script.reframe} Try this right now: ${script.action}`,
      isCrisis: false,
      followUps: ['Play the tape forward', 'Remind me why I started', 'I feel a bit calmer']
    };
  }

  // 5. Urge surfing follow-up or initial craving
  if (lower.includes('wait it out') || lower.includes('ride') || lower.includes('crav') || lower.includes('urge')) {
    if (lastAssistant.includes('where in your body')) {
      return {
        text: `Good—you just stepped outside the urge instead of obeying it. Name its intensity from 1 to 10 right now, drop your jaw, and take three slow exhales. Notice if it drops by even one point.`,
        isCrisis: false,
        followUps: ['It dropped a little', 'Still strong — play the tape forward', 'Remind me why I started']
      };
    }
    return {
      text: `Cravings crest like a wave and usually fall within 3 to 5 minutes. Don't fight it—watch it. Where in your body do you feel this urge most right now (chest, jaw, hands, throat)?`,
      isCrisis: false,
      followUps: ['In my chest or throat', 'Restless hands', 'Play the tape forward']
    };
  }

  if (lower.includes('chest') || lower.includes('throat') || lower.includes('hands') || lower.includes('dropped')) {
    return {
      text: `That physical sensation is your brain asking for a familiar loop, not an emergency. Keep your hands busy for 3 minutes—cold water, a short walk, or the SOS breathing timer—and let the peak pass on its own.`,
      isCrisis: false,
      followUps: ['Remind me why I started', 'What triggered this?']
    };
  }

  // 6. Motivation / "Why I started"
  if (lower.includes('why') || lower.includes('motiv') || lower.includes('give up') || lower.includes('worth it')) {
    const savedStr = stats ? `${profile.currency}${stats.moneySaved.toFixed(0)} saved and ${stats.cigarettesAvoided} cigarettes avoided` : 'every clean hour banked';
    return {
      text: `Here is what you wrote for yourself: "${profile.whyQuitting}" So far you have ${savedStr}. You do not have to quit forever today—only protect this next hour.`,
      isCrisis: false,
      followUps: ['Play the tape forward', 'Ride a craving']
    };
  }

  // 7. Positive progress / feeling calmer
  if (lower.includes('calmer') || lower.includes('passed') || lower.includes('better') || lower.includes('proud')) {
    return {
      text: `Notice that feeling—you just proved to your nervous system that a craving can rise and fade without nicotine. Every wave you surf makes the next one shorter.`,
      isCrisis: false,
      followUps: ['Remind me why I started', 'Ride a craving']
    };
  }

  // 8. Grounded reflective default (MI open question)
  const topTrigger = profile.triggers[0] ? en.triggers[profile.triggers[0]].toLowerCase() : 'a tough moment';
  return {
    text: `I hear you, ${profile.name}. Quitting rewires years of automatic habits, especially around ${topTrigger}. Is this feeling more like a physical urge right now, or stress looking for a break?`,
    isCrisis: false,
    followUps: ['Ride a craving', 'Play the tape forward', 'I feel stressed', 'Remind me why I started']
  };
}
