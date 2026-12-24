// Jarvis' memory on the phone: the conversation, what each question sent to the AI, and what the user allows it to send.
import type { SQLiteDatabase } from 'expo-sqlite';
import { getSetting, setSetting } from '@/db';
import { SHARES, type BriefingKind, type Share } from '@/lib/assistant';

export type Message = { id: number; at: string; role: 'user' | 'jarvis'; kind: 'chat' | BriefingKind; text: string; sent: string | null; local: number };

const SHARES_KEY = 'jarvis_shares';
const SEEN_KEY = 'jarvis_briefings';
type SharesSetting = { shares: Share[]; at: string };

/** What the user lets Jarvis send. Everything, mail included, is what the user chose (2026-12-24); setShares narrows it. */
export const getShares = async (db: SQLiteDatabase): Promise<readonly Share[]> => (await getSetting<SharesSetting | null>(db, SHARES_KEY, null))?.shares ?? SHARES;
export const setShares = (db: SQLiteDatabase, shares: Share[]) => setSetting(db, SHARES_KEY, { shares, at: new Date().toISOString() } satisfies SharesSetting);

/** One question and its answer, saved together. `sent` = the exact text that went to the AI; null = answered on the phone. */
export async function saveTurn(db: SQLiteDatabase, question: string | null, answer: string, sent: string | null, kind: Message['kind'] = 'chat') {
  const at = new Date().toISOString();
  const local = sent == null ? 1 : 0;
  await db.withTransactionAsync(async () => {
    if (question != null) await db.runAsync("INSERT INTO assistant_messages (at, role, kind, text, sent, local) VALUES (?, 'user', ?, ?, ?, ?)", at, kind, question, sent, local);
    await db.runAsync("INSERT INTO assistant_messages (at, role, kind, text, sent, local) VALUES (?, 'jarvis', ?, ?, ?, ?)", at, kind, answer, question == null ? sent : null, local);
  });
}

/** The conversation, oldest first. */
export const messages = async (db: SQLiteDatabase, limit = 100) =>
  (await db.getAllAsync<Message>('SELECT * FROM assistant_messages ORDER BY id DESC LIMIT ?', limit)).reverse();
export const clearMessages = (db: SQLiteDatabase) => db.runAsync('DELETE FROM assistant_messages');

/**
 * The last few messages of this conversation, to send along with a follow-up ("move it to Friday"). Leaves out what was answered on
 * the phone, and everything from before the sharing choice last changed: it may hold data that is no longer shared.
 */
export async function recentForAi(db: SQLiteDatabase, now: Date) {
  const set = await getSetting<SharesSetting | null>(db, SHARES_KEY, null);
  const since = new Date(now.getTime() - 20 * 60000).toISOString();
  const rows = await db.getAllAsync<Message>(
    'SELECT * FROM assistant_messages WHERE local = 0 AND at >= ? ORDER BY id DESC LIMIT 6',
    set && set.at > since ? set.at : since,
  );
  return rows.reverse();
}

/** What the last question sent, word for word ("What do you know about me?"). */
export const lastSent = (db: SQLiteDatabase) => db.getFirstAsync<{ at: string; sent: string }>('SELECT at, sent FROM assistant_messages WHERE sent IS NOT NULL ORDER BY id DESC LIMIT 1');

/** The latest briefing of a kind made since `since` (ISO), so opening it again costs no request. */
export const madeBriefing = async (db: SQLiteDatabase, kind: BriefingKind, since: string) =>
  (await db.getFirstAsync<{ text: string }>('SELECT text FROM assistant_messages WHERE kind = ? AND at >= ? ORDER BY id DESC LIMIT 1', kind, since))?.text ?? null;

export const briefingsSeen = (db: SQLiteDatabase) => getSetting<Partial<Record<BriefingKind, string>>>(db, SEEN_KEY, {});
export const markBriefing = async (db: SQLiteDatabase, kind: BriefingKind, date: string) => setSetting(db, SEEN_KEY, { ...(await briefingsSeen(db)), [kind]: date });
