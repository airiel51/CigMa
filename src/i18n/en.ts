export const en = {
  appName: 'Cigma',
  tagline: 'Take a deep breath. One gentle step at a time.',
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
    'Cigma is a supportive wellness companion, not a medical professional. For nicotine replacement therapy (NRT) or prescription support, please talk with a doctor or pharmacist.',
  crisisBanner:
    'If you are feeling overwhelmed or thinking about harming yourself, please reach out for free, confidential support right now: Call or text 988 (US/Canada), 111/116 123 (UK), or visit findahelpline.com for your local helpline.'
} as const;

export function t<K extends keyof typeof en>(key: K): (typeof en)[K] {
  return en[key];
}
