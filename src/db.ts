import Dexie, { type Table } from 'dexie';
import { toLocalDateKey } from './lib/dates';

export type TriggerType = 'stress' | 'coffee' | 'after_meals' | 'social' | 'boredom' | 'alcohol';
export type QuitApproach = 'cold_turkey' | 'gradual' | 'undecided';
export type QuitStage = 'prepare' | 'quit_day' | 'first_week' | 'first_month' | 'staying_free';
export type TipCategory = 'craving' | 'mindset' | 'health' | 'motivation' | 'lifestyle' | 'relapse';

export interface UserProfile {
  id: 'me';
  name: string;
  cigarettesPerDay: number;
  yearsSmoked: number;
  pricePerPack: number;
  cigarettesPerPack: number;
  currency: string;
  triggers: TriggerType[];
  whyQuitting: string;
  approach: QuitApproach;
  quitDate: string; // ISO date string
  theme: 'system' | 'light' | 'dark';
  statsToken: string;
  onboardingComplete: boolean;
  createdAt: string;
  goalTitle?: string;
  goalAmountRm?: number;
  customDailyLimits?: Record<string, number>;
  delayEndsAt?: number | null;
}

export interface PlanPhase {
  id?: number;
  stage: QuitStage;
  title: string;
  startDate: string;
  endDate: string;
  dailyCigaretteLimit: number | null;
  focus: string;
  notes: string;
}

export interface PlannerTask {
  id?: number;
  date: string; // YYYY-MM-DD (local)
  timeSlot: 'morning' | 'midday' | 'afternoon' | 'evening';
  timeLabel: string;
  title: string;
  trigger?: TriggerType;
  completed: boolean;
  order: number;
}

export interface TipState {
  id: 'state';
  shownIds: string[];
  favoriteIds: string[];
  savedIds: string[];
  currentTipId: string | null;
  lastRotatedAt: number;
}

export interface MoodCheckin {
  id?: number;
  createdAt: string;
  mood: 'calm' | 'hopeful' | 'anxious' | 'tired' | 'proud' | 'irritable';
  cravingLevel: number; // 1-10
  note: string; // encrypted at rest
}

export interface CravingLog {
  id?: number;
  createdAt: string;
  trigger: TriggerType | 'other';
  intensity: number; // 1-10
  outcome: 'passed' | 'slipped' | 'distracted';
  durationMinutes: number;
}

export interface ChatMessage {
  id?: number;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface DailyLog {
  date: string; // YYYY-MM-DD (local)
  smoked: boolean;
  count: number;
  updatedAt: string;
}

export interface NrtLog {
  id?: number;
  date: string;
  type: 'patch' | 'gum' | 'lozenge';
  mg: number;
  createdAt: string;
}

export interface SmokeEvent {
  id?: number;
  date: string; // YYYY-MM-DD (local)
  createdAt: string;
  trigger: TriggerType | 'other';
  note?: string;
}

class CigMaDB extends Dexie {
  profile!: Table<UserProfile, 'me'>;
  planPhases!: Table<PlanPhase, number>;
  tasks!: Table<PlannerTask, number>;
  tipsState!: Table<TipState, 'state'>;
  checkins!: Table<MoodCheckin, number>;
  cravingLogs!: Table<CravingLog, number>;
  chatMessages!: Table<ChatMessage, number>;
  dailyLogs!: Table<DailyLog, string>;
  nrtLogs!: Table<NrtLog, number>;
  smokeEvents!: Table<SmokeEvent, number>;

  constructor() {
    super('cigma_db_v1');
    this.version(1).stores({
      profile: 'id',
      planPhases: '++id, stage, startDate',
      tasks: '++id, date, order',
      tipsState: 'id',
      checkins: '++id, createdAt',
      cravingLogs: '++id, createdAt',
      chatMessages: '++id, createdAt'
    });
    this.version(2).stores({
      dailyLogs: 'date'
    });
    this.version(3).stores({
      nrtLogs: '++id, date, createdAt'
    });
    this.version(4).stores({
      smokeEvents: '++id, date, createdAt, trigger'
    });
  }
}

export const db = new CigMaDB();

/**
 * Records a timestamped cigarette event and increments that date's DailyLog atomically.
 */
export async function recordSmokeEvent(params: {
  trigger: TriggerType | 'other';
  count?: number;
  note?: string;
  date?: string;
  now?: Date;
}): Promise<DailyLog> {
  const now = params.now ?? new Date();
  const date = params.date ?? toLocalDateKey(now);
  const increment = Math.max(1, Math.min(60, Math.floor(params.count ?? 1)));
  const iso = now.toISOString();

  return db.transaction('rw', [db.dailyLogs, db.smokeEvents], async () => {
    const existing = await db.dailyLogs.get(date);
    const nextCount = Math.min(200, (existing?.smoked ? existing.count : 0) + increment);
    const entry: DailyLog = {
      date,
      smoked: true,
      count: nextCount,
      updatedAt: iso
    };
    await db.dailyLogs.put(entry);
    for (let i = 0; i < increment; i++) {
      await db.smokeEvents.add({
        date,
        createdAt: iso,
        trigger: params.trigger,
        note: i === 0 ? params.note?.trim() || undefined : undefined
      });
    }
    return entry;
  });
}

/**
 * Deletes a single SmokeEvent and decrements the matching DailyLog atomically.
 */
export async function removeSmokeEvent(eventId: number): Promise<DailyLog | null> {
  return db.transaction('rw', [db.dailyLogs, db.smokeEvents], async () => {
    const ev = await db.smokeEvents.get(eventId);
    if (!ev) return null;
    await db.smokeEvents.delete(eventId);
    const existing = await db.dailyLogs.get(ev.date);
    if (!existing) return null;
    const nextCount = Math.max(0, existing.count - 1);
    const entry: DailyLog = {
      date: ev.date,
      smoked: nextCount > 0,
      count: nextCount,
      updatedAt: new Date().toISOString()
    };
    await db.dailyLogs.put(entry);
    return entry;
  });
}

/**
 * Sets an explicit smoke count for a calendar day (or marks smoke-free when count === 0).
 */
export async function setDailySmokeCount(date: string, smoked: boolean, count: number): Promise<DailyLog> {
  const normalizedCount = smoked ? Math.max(1, Math.min(200, Math.floor(count))) : 0;
  const entry: DailyLog = {
    date,
    smoked: normalizedCount > 0,
    count: normalizedCount,
    updatedAt: new Date().toISOString()
  };
  await db.transaction('rw', [db.dailyLogs, db.smokeEvents], async () => {
    await db.dailyLogs.put(entry);
    if (!entry.smoked) {
      await db.smokeEvents.where('date').equals(date).delete();
    }
  });
  return entry;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
}

export async function exportAllData(): Promise<string> {
  const [profile, planPhases, tasks, tipsState, checkins, cravingLogs, chatMessages, dailyLogs, nrtLogs, smokeEvents] =
    await Promise.all([
      db.profile.toArray(),
      db.planPhases.toArray(),
      db.tasks.toArray(),
      db.tipsState.toArray(),
      db.checkins.toArray(),
      db.cravingLogs.toArray(),
      db.chatMessages.toArray(),
      db.dailyLogs.toArray(),
      db.nrtLogs.toArray(),
      db.smokeEvents.toArray()
    ]);

  return JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      profile,
      planPhases,
      tasks,
      tipsState,
      checkins,
      cravingLogs,
      chatMessages,
      dailyLogs,
      nrtLogs,
      smokeEvents
    },
    null,
    2
  );
}

export function generateSecureToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function importAllData(json: string): Promise<void> {
  if (json.length > 4_000_000) throw new Error('Backup file too large (max 4 MB).');
  const data = JSON.parse(json);
  if (!data || typeof data !== 'object' || (data.version !== 1 && data.version !== 2)) {
    throw new Error('Invalid CigMa backup format.');
  }
  const tables = [
    'profile',
    'planPhases',
    'tasks',
    'tipsState',
    'checkins',
    'cravingLogs',
    'chatMessages',
    'dailyLogs',
    'nrtLogs',
    'smokeEvents'
  ] as const;

  for (const key of tables) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      throw new Error(`Invalid backup field: ${key}`);
    }
  }

  await db.transaction(
    'rw',
    [
      db.profile,
      db.planPhases,
      db.tasks,
      db.tipsState,
      db.checkins,
      db.cravingLogs,
      db.chatMessages,
      db.dailyLogs,
      db.nrtLogs,
      db.smokeEvents
    ],
    async () => {
      await Promise.all([
        db.profile.clear(),
        db.planPhases.clear(),
        db.tasks.clear(),
        db.tipsState.clear(),
        db.checkins.clear(),
        db.cravingLogs.clear(),
        db.chatMessages.clear(),
        db.dailyLogs.clear(),
        db.nrtLogs.clear(),
        db.smokeEvents.clear()
      ]);
      if (data.profile?.length) await db.profile.bulkAdd(data.profile.slice(0, 1));
      if (data.planPhases?.length) await db.planPhases.bulkAdd(data.planPhases.slice(0, 40));
      if (data.tasks?.length) await db.tasks.bulkAdd(data.tasks.slice(0, 4000));
      if (data.tipsState?.length) await db.tipsState.bulkAdd(data.tipsState.slice(0, 1));
      if (data.checkins?.length) await db.checkins.bulkAdd(data.checkins.slice(0, 4000));
      if (data.cravingLogs?.length) await db.cravingLogs.bulkAdd(data.cravingLogs.slice(0, 4000));
      if (data.chatMessages?.length) await db.chatMessages.bulkAdd(data.chatMessages.slice(0, 2000));
      if (data.dailyLogs?.length) await db.dailyLogs.bulkAdd(data.dailyLogs.slice(0, 4000));
      if (data.nrtLogs?.length) await db.nrtLogs.bulkAdd(data.nrtLogs.slice(0, 4000));
      if (data.smokeEvents?.length) await db.smokeEvents.bulkAdd(data.smokeEvents.slice(0, 10000));
    }
  );
}

export async function deleteAllData(): Promise<void> {
  await db.delete();
  localStorage.clear();
  window.location.reload();
}
