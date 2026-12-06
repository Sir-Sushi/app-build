import type { SQLiteDatabase } from 'expo-sqlite';
import { TurboModuleRegistry } from 'react-native';
import { askGemini } from '@/ai';
import { getSetting, setSetting } from '@/db';
import { getAiKey } from '@/food';
import { ymd } from '@/lib/dates';
import { addedIds, cleanDue, senderName, worthJudging } from '@/lib/mail';

// iOS OAuth client from Google Cloud Console. Not a secret (it ships inside every iOS app).
// The reversed form ("com.googleusercontent.apps.<id>") must also be in app.json → iosUrlScheme.
const IOS_CLIENT_ID = '439463955407-23k83pfmmcd34l28rg8cc8tmh0lt6v1l.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const HISTORY_KEY = 'gmail_history'; // Gmail's bookmark: only mail after it is fetched
const STATUS_KEY = 'gmail_status';
const FIRST_LOOK = 'newer_than:2d'; // first sync (or a lost bookmark) only looks this far back
const BATCH = 25; // emails per AI request; the rest wait for the next sync
const KEEP_DAYS = 30;

type GoogleSignInModule = typeof import('@react-native-google-signin/google-signin');
// Older dev builds lack the native module; requiring it there would crash on import.
const G: GoogleSignInModule | null = TurboModuleRegistry.get('RNGoogleSignin')
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@react-native-google-signin/google-signin')
  : null;

export const gmailAvailable = !!G;
if (G) G.GoogleSignin.configure({ iosClientId: IOS_CLIENT_ID, scopes: [SCOPE] });

export type GmailStatus = { at: string; error: string | null; judged: number; waiting: number };
export type Mail = { id: string; received: string; sender: string; subject: string; reason: string; task_title: string | null; task_due: string | null };

/** Signed-in email from the Keychain, or null. Never shows UI. */
export async function gmailSignedIn(): Promise<string | null> {
  if (!G) return null;
  try {
    const r = await G.GoogleSignin.signInSilently();
    return r.type === 'success' ? r.data.user.email : null;
  } catch {
    return null;
  }
}

/** Shows Google's sign-in sheet. Returns the email, or null if cancelled. Throws a readable error. */
export async function gmailSignIn(): Promise<string | null> {
  if (!G) throw new Error('This build can’t sign in to Google yet.');
  try {
    const r = await G.GoogleSignin.signIn();
    if (r.type !== 'success') return null;
    if (!r.data.scopes.includes(SCOPE)) throw new Error('Gmail access wasn’t allowed. Sign in again and tick “View your email messages”.');
    return r.data.user.email;
  } catch (e) {
    if (G.isErrorWithCode(e) && e.code === G.statusCodes.IN_PROGRESS) return null;
    throw e instanceof Error ? e : new Error(String(e));
  }
}

/** Removes the app's Gmail access at Google and signs out on this phone. Judged mail and accepted tasks stay. */
export async function gmailSignOut(db: SQLiteDatabase): Promise<void> {
  if (!G) return;
  await G.GoogleSignin.revokeAccess().catch(() => {});
  await G.GoogleSignin.signOut();
  await db.runAsync('DELETE FROM settings WHERE key IN (?, ?)', HISTORY_KEY, STATUS_KEY);
}

export const getGmailStatus = (db: SQLiteDatabase) => getSetting<GmailStatus | null>(db, STATUS_KEY, null);

/** Emails seen in the last 7 days: all of them, those Gmail had already filed as noise or the AI found unimportant, and the important ones. */
export const gmailWeek = async (db: SQLiteDatabase) =>
  (await db.getFirstAsync<{ seen: number; important: number }>(
    'SELECT count(*) AS seen, coalesce(sum(important = 1), 0) AS important FROM gmail_messages WHERE received >= ?',
    new Date(Date.now() - 7 * 86400000).toISOString(),
  )) ?? { seen: 0, important: 0 };

/** Important mail from the last 7 days that hasn't been turned into a task or hidden, newest first. */
export const importantMail = (db: SQLiteDatabase) =>
  db.getAllAsync<Mail>(
    "SELECT id, received, sender, subject, reason, task_title, task_due FROM gmail_messages WHERE important = 1 AND state = 'new' AND received >= ? ORDER BY received DESC",
    new Date(Date.now() - 7 * 86400000).toISOString(),
  );

/** The suggested task becomes a real task (inbox if no due date); the email leaves the Mail section. */
export async function acceptMailTask(db: SQLiteDatabase, m: Mail) {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "INSERT OR IGNORE INTO tasks (title, notes, due, source, external_id) VALUES (?, ?, ?, 'gmail', ?)",
      m.task_title ?? m.subject,
      `Email from ${m.sender}: ${m.subject}`,
      m.task_due,
      `gmail:${m.id}`,
    );
    await db.runAsync("UPDATE gmail_messages SET state = 'accepted' WHERE id = ?", m.id);
  });
}

export const hideMail = (db: SQLiteDatabase, id: string) => db.runAsync("UPDATE gmail_messages SET state = 'hidden' WHERE id = ?", id);

/** Opens the email in Gmail on the web (Safari hands it to the Gmail app if it can). */
export const mailUrl = (id: string) => `https://mail.google.com/mail/u/0/#all/${id}`;

const syncedListeners = new Set<() => void>();
/** Called after each sync that changed something, so Today can reload. Returns unsubscribe. */
export function onGmailSynced(cb: () => void) {
  syncedListeners.add(cb);
  return () => {
    syncedListeners.delete(cb);
  };
}

let running: Promise<GmailStatus | null> | null = null;
/** Fetches only mail that arrived since the last sync, skips what Gmail already filed as noise, and sends the rest to the AI
 * in one request. Every email is judged once. A sync already running is joined, not started twice. */
export function syncGmail(db: SQLiteDatabase): Promise<GmailStatus | null> {
  running ??= runSync(db).finally(() => {
    running = null;
  });
  return running;
}

async function runSync(db: SQLiteDatabase): Promise<GmailStatus | null> {
  if (!G || !(await gmailSignedIn())) return null;
  let status: GmailStatus;
  try {
    const token = (await G.GoogleSignin.getTokens()).accessToken; // iOS refreshes an expired token first
    const ids = await newMessageIds(db, token);
    for (const id of ids) await storeMessage(db, token, id);
    const judged = await judgeWaiting(db);
    await db.runAsync('DELETE FROM gmail_messages WHERE received < ?', new Date(Date.now() - KEEP_DAYS * 86400000).toISOString());
    const waiting = (await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM gmail_messages WHERE important IS NULL'))?.n ?? 0;
    status = { at: new Date().toISOString(), error: null, judged, waiting };
  } catch (e) {
    const waiting = (await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM gmail_messages WHERE important IS NULL'))?.n ?? 0;
    status = { at: new Date().toISOString(), error: e instanceof Error ? e.message : String(e), judged: 0, waiting };
  }
  await setSetting(db, STATUS_KEY, status);
  syncedListeners.forEach((cb) => cb());
  return status;
}

/** Gmail GET with the token, a timeout and errors a person can act on. 404 is returned as null (a lost history bookmark). */
async function gmail<T>(token: string, path: string): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${API}/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('Offline. Today shows the mail checked last time.');
  }
  if (res.status === 404) return null;
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (res.status === 401) throw new Error('Google sign-in has expired. Open Gmail settings and sign in again.');
  if (res.status === 429) throw new Error('Gmail is busy right now. It tries again next time the app opens.');
  if (!res.ok) throw new Error(body.error?.message ?? `Gmail error ${res.status}.`);
  return body;
}

/** Ids of inbox mail added since the saved bookmark; on the first sync (or if Gmail dropped the bookmark) the last 2 days.
 * The new bookmark is saved only after the ids are known, so a failed sync repeats rather than skips mail. */
async function newMessageIds(db: SQLiteDatabase, token: string): Promise<string[]> {
  const since = await getSetting<string | null>(db, HISTORY_KEY, null);
  const ids: string[] = [];
  let latest: string | undefined;
  let lost = !since;
  if (since) {
    let page: string | undefined;
    do {
      const h = await gmail<{ history?: { messagesAdded?: { message: { id: string } }[] }[]; historyId?: string; nextPageToken?: string }>(
        token,
        `history?startHistoryId=${since}&historyTypes=messageAdded&labelId=INBOX&maxResults=500${page ? `&pageToken=${page}` : ''}`,
      );
      if (!h) {
        lost = true; // bookmark too old: start over from the last 2 days
        break;
      }
      ids.push(...addedIds(h.history));
      latest = h.historyId;
      page = h.nextPageToken;
    } while (page);
  }
  if (lost) {
    latest = (await gmail<{ historyId: string }>(token, 'profile'))?.historyId; // bookmark first, so nothing slips between list and save
    const q = encodeURIComponent(`in:inbox ${FIRST_LOOK} -category:promotions -category:social -category:forums`);
    const list = await gmail<{ messages?: { id: string }[] }>(token, `messages?q=${q}&maxResults=50`);
    ids.push(...(list?.messages ?? []).map((m) => m.id));
  }
  const fresh: string[] = [];
  for (const id of new Set(ids)) if (!(await db.getFirstAsync('SELECT 1 FROM gmail_messages WHERE id = ?', id))) fresh.push(id);
  if (latest) await setSetting(db, HISTORY_KEY, latest);
  return fresh;
}

type Header = { name: string; value: string };
/** Headers + Gmail's ~200-character snippet (format=metadata: no body is downloaded). Noise is stored as judged-unimportant without an AI call. */
async function storeMessage(db: SQLiteDatabase, token: string, id: string) {
  const m = await gmail<{ labelIds?: string[]; snippet?: string; internalDate?: string; payload?: { headers?: Header[] } }>(
    token,
    `messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
  );
  if (!m) return; // deleted since it arrived
  const header = (n: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? '';
  const received = new Date(Number(m.internalDate ?? Date.now())).toISOString();
  const judge = worthJudging(m.labelIds);
  await db.runAsync(
    'INSERT OR IGNORE INTO gmail_messages (id, received, sender, subject, excerpt, important) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    received,
    senderName(header('from')),
    header('subject') || '(no subject)',
    judge ? (m.snippet ?? '') : null,
    judge ? null : 0,
  );
}

const SCHEMA = {
  type: 'object',
  required: ['results'],
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        required: ['n', 'important', 'reason', 'task', 'due'],
        properties: { n: { type: 'integer' }, important: { type: 'boolean' }, reason: { type: 'string' }, task: { type: 'string' }, due: { type: 'string' } },
      },
    },
  },
};

const prompt = (today: string, list: string) => `You sort a high-school student's email. Today is ${today}.
For each numbered email decide "important": true only if the student personally needs to know or do something — school, teachers, exams, appointments, bills, deadlines, accounts, or a real person writing to them. Newsletters, ads, receipts, shipping updates and routine automatic notifications are not important. An automatic email IS important when it warns about money (a charge, a used-up limit or quota, a failed payment, a price change), security (a new sign-in, a password reset) or a problem with an account.
For important emails, "reason" is one short plain sentence saying what matters ("Exam moved to Friday"). Otherwise leave it empty.
If the email asks the student to do something, "task" is a short to-do starting with a verb ("Bring signed form"), and "due" is its date as YYYY-MM-DD when the email states or clearly implies one; otherwise leave both empty.
Write in English. Return one result per email with its number.

${list}`;

/** Sends up to BATCH waiting emails to the AI in one request and stores each verdict; the snippet is then dropped. */
async function judgeWaiting(db: SQLiteDatabase): Promise<number> {
  const waiting = await db.getAllAsync<{ id: string; received: string; sender: string; subject: string; excerpt: string | null }>(
    'SELECT id, received, sender, subject, excerpt FROM gmail_messages WHERE important IS NULL ORDER BY received DESC LIMIT ?',
    BATCH,
  );
  if (!waiting.length) return 0;
  const key = await getAiKey(db);
  if (!key) throw new Error('Add the AI key under Food → ··· → AI photo key, so new mail can be sorted.');
  const list = waiting.map((m, i) => `${i + 1}. From: ${m.sender} | Subject: ${m.subject} | Received: ${m.received.slice(0, 10)} | Text: ${m.excerpt ?? ''}`).join('\n');
  const out = await askGemini<{ results: { n: number; important: boolean; reason: string; task: string; due: string }[] }>(key, [{ type: 'text', text: prompt(ymd(new Date()), list) }], SCHEMA);
  await db.withTransactionAsync(async () => {
    for (const r of out.results ?? []) {
      const m = waiting[r.n - 1];
      if (!m) continue;
      await db.runAsync(
        'UPDATE gmail_messages SET important = ?, reason = ?, task_title = ?, task_due = ?, excerpt = NULL WHERE id = ?',
        r.important ? 1 : 0,
        r.reason?.trim() || null,
        r.task?.trim() || null,
        r.task?.trim() ? cleanDue(r.due) : null,
        m.id,
      );
    }
    // an email the AI skipped counts as unimportant, so it is never sent again
    for (const m of waiting) await db.runAsync('UPDATE gmail_messages SET important = 0, excerpt = NULL WHERE id = ? AND important IS NULL', m.id);
  });
  return waiting.length;
}
