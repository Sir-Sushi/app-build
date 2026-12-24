// The morning and evening briefings: made when the app opens after their time (iOS gives no reliable background run), kept until read,
// and offered by a daily notification that opens Jarvis straight into them.
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useSyncExternalStore } from 'react';
import { makeBriefing } from '@/assistant/ask';
import { briefingsSeen, madeBriefing } from '@/assistant/store';
import { getSetting, setSetting } from '@/db';
import { getAiKey } from '@/food';
import { BRIEFING_TIMES, briefingDue, type BriefingKind, type BriefingTimes } from '@/lib/assistant';
import { startOfDay, ymd } from '@/lib/dates';

export type BriefingSettings = BriefingTimes & { on: boolean };
const SETTINGS_KEY = 'jarvis_briefing_times';
const UNREAD_KEY = 'jarvis_unread';
type Unread = { kind: BriefingKind; date: string };

export const getBriefingSettings = async (db: SQLiteDatabase): Promise<BriefingSettings> => ({ on: true, ...BRIEFING_TIMES, ...(await getSetting<Partial<BriefingSettings>>(db, SETTINGS_KEY, {})) });
export async function setBriefingSettings(db: SQLiteDatabase, s: BriefingSettings) {
  await setSetting(db, SETTINGS_KEY, s);
  await scheduleBriefings(db);
}

const TEXT: Record<BriefingKind, { title: string; body: string }> = {
  morning: { title: 'Good morning', body: 'School, meals, gym and what’s due. Tap to hear your day.' },
  evening: { title: 'Tomorrow', body: 'When it starts, what to prepare and what’s still open. Tap to hear it.' },
};

/** Sets both daily notifications to the chosen times, or removes them. Same ids each time, so they never pile up. */
export async function scheduleBriefings(db: SQLiteDatabase) {
  const [s, key] = await Promise.all([getBriefingSettings(db), getAiKey(db)]);
  for (const kind of ['morning', 'evening'] as const) {
    const identifier = `jarvis-${kind}`;
    if (!s.on || !key) {
      await Notifications.cancelScheduledNotificationAsync(identifier);
      continue;
    }
    const [hour, minute] = s[kind].split(':').map(Number);
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { ...TEXT[kind], data: { url: `/jarvis?brief=${kind}` } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
    });
  }
}

// ---------- the one waiting to be read ----------

let unread: Unread | null = null;
const listeners = new Set<() => void>();
function setUnread(next: Unread | null) {
  unread = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
/** The kind of briefing that waits, or null: lights the LED on Jarvis' key. */
export const useUnreadBriefing = () => useSyncExternalStore(subscribe, () => unread?.kind ?? null);

let running: Promise<void> | null = null;

/** On app open: brings back one that wasn't read today, or makes the one that is due. Silent on failure; the next open tries again. */
export function prepareBriefing(db: SQLiteDatabase): Promise<void> {
  running ??= (async () => {
    const [s, key, seen, kept] = await Promise.all([getBriefingSettings(db), getAiKey(db), briefingsSeen(db), getSetting<Unread | null>(db, UNREAD_KEY, null)]);
    const now = new Date();
    const today = ymd(now);
    setUnread(s.on && kept?.date === today ? kept : null);
    const kind = s.on && key ? briefingDue(now.getHours() * 60 + now.getMinutes(), today, seen, s) : null;
    if (kind) await make(db, kind, today);
  })()
    .catch((e) => console.log(`[jarvis] briefing failed: ${String(e)}`))
    .finally(() => (running = null));
  return running;
}

async function make(db: SQLiteDatabase, kind: BriefingKind, date: string) {
  const text = await makeBriefing(db, kind);
  await setSetting(db, UNREAD_KEY, { kind, date } satisfies Unread);
  setUnread({ kind, date });
  return { text };
}

/** The briefing's text, marked as read. Waits for one being made; makes it if it isn't there. Throws AiError like any question. */
export async function readBriefing(db: SQLiteDatabase, kind: BriefingKind): Promise<string> {
  await running;
  const now = new Date();
  const text = (await madeBriefing(db, kind, startOfDay(now).toISOString())) ?? (await make(db, kind, ymd(now))).text;
  await setSetting(db, UNREAD_KEY, null);
  setUnread(null);
  return text;
}
