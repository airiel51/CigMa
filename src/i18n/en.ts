export const en = {
  appName: 'CigMa',
  tagline: 'A calm plan for today, and help when a craving hits.',
  tabs: {
    home: 'Home',
    planner: 'Planner',
    companion: 'Companion',
    progress: 'Progress',
    profile: 'Profile'
  },
  greetings: {
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening'
  },
  triggers: {
    stress: 'Stress',
    coffee: 'Morning coffee',
    after_meals: 'After meals',
    social: 'Social moments',
    boredom: 'Boredom',
    alcohol: 'With a drink'
  },
  disclaimer:
    'CigMa is a self-help companion, not medical advice. Talk to a doctor or pharmacist before starting nicotine replacement or prescription options.',
  crisisBanner:
    'If you are in distress or thinking about self-harm, reach out now for free, confidential support: Befrienders KL 03-7627 2929 (Malaysia), Talian HEAL 15555, call or text 988 (US/Canada), 111 / 116 123 (UK), or findahelpline.com.'
} as const;

export function t<K extends keyof typeof en>(key: K): (typeof en)[K] {
  return en[key];
}
