import { useSyncExternalStore } from 'react';

// Deletes wait a few seconds behind an "Undo" toast before they really happen.
// The item is hidden right away; Undo shows it again, otherwise `commit` runs and lists reload.
// shortcut: a pending delete is lost (the item simply stays) if the app is killed within the delay; fine for a personal app.

const DELAY_MS = 5000;

type Pending = { key: string; label: string; commit: () => Promise<unknown>; revert?: () => Promise<unknown>; timer: ReturnType<typeof setTimeout> };
// plain: the label is the whole message (no verb, no quotes)
type State = { hidden: ReadonlySet<string>; toast: { label: string; verb: string; plain?: boolean } | null };

let pending: Pending | null = null;
let state: State = { hidden: new Set(), toast: null };
const listeners = new Set<() => void>();
const committedListeners = new Set<() => void>();

/** Called after a delete really happened (undo window over), so lists can reload. Returns unsubscribe. */
export function onDeleteCommitted(cb: () => void) {
  committedListeners.add(cb);
  return () => {
    committedListeners.delete(cb);
  };
}

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

async function flush() {
  const p = pending;
  if (!p) return;
  clearTimeout(p.timer);
  pending = null;
  // the key stays hidden after a successful delete, so the item can't flash back before lists reload
  const hidden = new Set(state.hidden);
  try {
    await p.commit();
  } catch (e) {
    console.log(`[undo] delete failed: ${String(e)}`);
    hidden.delete(p.key); // show it again
  }
  set({ hidden, toast: state.toast?.label === p.label ? null : state.toast });
  committedListeners.forEach((cb) => cb());
}

/** Hide `key` now, run `commit` (a delete, or another change that removes the item) after a few seconds unless the user taps Undo.
 * `verb` starts the toast: "Deleted “Run”", "Hidden “Exam moved”". */
export async function deleteWithUndo(key: string, label: string, commit: () => Promise<unknown>, verb = 'Deleted') {
  await flush(); // one undo at a time: a new delete commits the previous one
  pending = { key, label, commit, timer: setTimeout(flush, DELAY_MS) };
  set({ hidden: new Set(state.hidden).add(key), toast: { label, verb } });
}

/** A change that already happened (the scheduler's moves), shown with Undo for a few seconds; Undo runs `revert`, otherwise
 * `after` runs once the time is up (work that would show a toast of its own and end this Undo early). */
export async function changedWithUndo(message: string, revert: () => Promise<unknown>, after?: () => void) {
  await flush();
  pending = { key: '', label: message, commit: async () => after?.(), revert, timer: setTimeout(flush, DELAY_MS) };
  set({ toast: { label: message, verb: '', plain: true } });
}

export function undo() {
  const p = pending;
  if (!p) return;
  clearTimeout(p.timer);
  pending = null;
  const hidden = new Set(state.hidden);
  hidden.delete(p.key);
  set({ hidden, toast: null });
  p.revert?.().then(
    () => committedListeners.forEach((cb) => cb()), // lists reload with the old times
    (e) => console.log(`[undo] revert failed: ${String(e)}`),
  );
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** Re-renders on every change: hidden keys and the toast. */
export const useUndo = () => useSyncExternalStore(subscribe, () => state);
