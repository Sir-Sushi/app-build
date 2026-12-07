export const STRIP_FROM = 7; // first hour on the display's day strip
export const STRIP_SLOTS = 32; // half hours, 07:00–23:00

export type Slot = 'free' | 'busy' | 'past' | 'now' | 'school' | 'schoolPast' | 'cancelled';
type Span = { start: Date | null; end: Date | null };

const HALF = 30 * 60000;
const day0Of = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), STRIP_FROM).getTime();
const overlaps = (s: Span, a: number) => !!(s.start && s.end && s.start.getTime() < a + HALF && s.end.getTime() > a);

/**
 * The display's dot row: one dot per half hour, the current half hour lit. Lessons (`school`) show brighter than
 * other busy items; a slot whose only lesson is cancelled shows hollow (`cancelled`).
 */
export function daySlots(spans: Span[], now: Date, school: (Span & { cancelled?: boolean })[] = []): Slot[] {
  const day0 = day0Of(now);
  const cur = Math.floor((now.getTime() - day0) / HALF);
  return Array.from({ length: STRIP_SLOTS }, (_, i) => {
    if (i === cur) return 'now';
    const a = day0 + i * HALF;
    const lessons = school.filter((s) => overlaps(s, a));
    if (lessons.some((s) => !s.cancelled)) return i < cur ? 'schoolPast' : 'school';
    if (spans.some((s) => overlaps(s, a))) return i < cur ? 'past' : 'busy';
    return lessons.length ? 'cancelled' : 'free';
  });
}

/** Which kind fills each slot (for the dot's colour), or null; when items overlap, the first of `order` wins. */
export function slotKinds<K extends string>(spans: (Span & { kind: K })[], now: Date, order: readonly K[]): (K | null)[] {
  const day0 = day0Of(now);
  return Array.from({ length: STRIP_SLOTS }, (_, i) => {
    const here = spans.filter((s) => overlaps(s, day0 + i * HALF)).map((s) => s.kind);
    return order.find((k) => here.includes(k)) ?? null;
  });
}

/** First and last slot index the school day covers (for the bracket over the dots), or null. */
export function slotRange(spans: Span[], now: Date): [number, number] | null {
  const day0 = day0Of(now);
  const hit = Array.from({ length: STRIP_SLOTS }, (_, i) => i).filter((i) => spans.some((s) => overlaps(s, day0 + i * HALF)));
  return hit.length ? [hit[0], hit[hit.length - 1]] : null;
}
