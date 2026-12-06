// Pure Gmail helpers (no React Native), so scripts/selfcheck.ts can test them.

/** Gmail labels that mean "not worth an AI call": Gmail already filed it as noise, or it isn't incoming mail. */
const SKIP = ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'SPAM', 'TRASH', 'SENT', 'DRAFT'];

/** True when a message is incoming inbox mail Gmail hasn't already sorted out as noise. */
export const worthJudging = (labelIds: string[] = []) => labelIds.includes('INBOX') && !labelIds.some((l) => SKIP.includes(l));

/** Message ids added since the last sync, from history.list pages (each id once, oldest first). */
export function addedIds(history: { messagesAdded?: { message: { id: string } }[] }[] = []) {
  return [...new Set(history.flatMap((h) => (h.messagesAdded ?? []).map((m) => m.message.id)))];
}

/** "Anna Meier <anna@school.de>" → "Anna Meier"; a bare address stays as is. */
export const senderName = (from: string) => from.replace(/\s*<[^>]+>\s*$/, '').replace(/^"|"$/g, '').trim() || from;

/** The AI's due date if it is a real YYYY-MM-DD, else null (the task goes to the inbox). */
export const cleanDue = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null);
