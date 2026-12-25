// "Jarvis" without a tap: while the app is open, the phone's own recogniser waits for the name. Like the simple voice it runs on the
// phone only, and what it hears is dropped unless the name is in it. iOS doesn't let an app do this while it is closed.
import type { Here } from '@/assistant/context';
import { Ears, LOCALE } from '@/assistant/ears';
import { liveSound } from '@/assistant/live-audio';
import { afterName, type Lang } from '@/lib/assistant';

const MORE_MS = 1100; // silence that ends "Jarvis, what's left today?"
const NAME_MS = 600; // only the name was said: open and listen
const FRESH_MS = 4 * 60000; // start over now and then, so the transcript doesn't grow for ever
const RETRY_MS = [1000, 2000, 5000, 15000, 60000]; // a call or another app has the microphone
const START_MS = 800; // Jarvis' own microphone was just closed and still gives the sound back

type Handlers = { onName: () => void; onHeard: (words: string) => void };
let stopCurrent: (() => void) | null = null;

/** Lets go of the microphone at once. Everything else that opens it calls this first: iOS has only one recogniser. */
export function stopWake() {
  stopCurrent?.();
}

/** Waits for the name. `onName` when it is heard, `onHeard` with the words after it once the sentence is over; then it has stopped. */
export function startWake(lang: Lang, on: Handlers): () => void {
  stopWake();
  const mic = Ears;
  if (!mic?.supportsOnDeviceRecognition()) return () => {};
  let over = false;
  let named = false;
  let words = '';
  let kept = ''; // the finished sentences since the name
  let tries = 0;
  let startedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined; // the next start, or the end of the sentence

  const fresh = setInterval(() => !named && startedAt && mic.abort(), FRESH_MS); // ends it, and that starts it again

  const stop = () => {
    if (over) return;
    over = true;
    if (stopCurrent === stop) stopCurrent = null;
    clearTimeout(timer);
    clearInterval(fresh);
    subs.forEach((s) => s.remove());
    if (startedAt) mic.abort();
  };
  const heard = () => {
    stop();
    on.onHeard(words.trim());
  };
  const start = async () => {
    await liveSound?.().catch(() => {}); // without it iOS turns every vibration of the app off while the microphone is open
    if (over) return;
    startedAt = Date.now();
    mic.start({
      lang: LOCALE[lang],
      interimResults: true,
      continuous: true,
      requiresOnDeviceRecognition: true,
      addsPunctuation: false,
      maxAlternatives: 1,
      contextualStrings: ['Jarvis', 'Hey Jarvis'],
      iosTaskHint: 'dictation',
      iosCategory: { category: 'playAndRecord', categoryOptions: ['mixWithOthers', 'defaultToSpeaker', 'allowBluetoothA2DP'], mode: 'default' }, // music plays on, also in headphones
    });
  };
  const again = () => {
    if (over || named) return; // the timer hands over what was heard
    if (startedAt && Date.now() - startedAt > 10000) tries = 0;
    clearTimeout(timer);
    timer = setTimeout(start, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
  };

  const subs = [
    mic.addListener('result', (e) => {
      const text = e.results[0]?.transcript.trim();
      if (!text) return;
      const after = afterName(text);
      if (after == null && !named) return;
      if (!named) on.onName();
      named = true;
      words = after ?? `${kept} ${text}`;
      if (e.isFinal) kept = words;
      clearTimeout(timer);
      timer = setTimeout(heard, words.trim() ? MORE_MS : NAME_MS);
    }),
    mic.addListener('error', (e) => {
      // the microphone is allowed, so these mean that the language isn't on this iPhone: waiting won't help
      if (['not-allowed', 'language-not-supported', 'service-not-allowed'].includes(e.error)) stop();
    }),
    mic.addListener('end', again), // after an error too
  ];
  timer = setTimeout(start, START_MS);
  stopCurrent = stop;
  return stop;
}

// ---------- when to wait for the name ----------

let sheet: 'closed' | 'free' | 'busy' = 'closed';
let ready = false;
const listeners = new Set<() => void>();
/** The Jarvis sheet: busy = it uses the microphone or speaks itself, or the user types. */
export function setSheet(next: typeof sheet) {
  sheet = next;
  changed();
}
let place: { current: Here } | null = null;
/** The screen in view that carries Jarvis' key. Where there is no key, the name doesn't open it either. Returns how to leave it. */
export function setPlace(here: { current: Here }) {
  place = here;
  changed();
  return () => {
    if (place !== here) return;
    place = null;
    changed();
  };
}
export const getPlace = () => place?.current ?? null;
function changed() {
  const next = sheet === 'free' || (sheet === 'closed' && place != null);
  if (next === ready) return;
  ready = next;
  listeners.forEach((l) => l());
}
export const wakeReady = () => ready;
export function onWakeReady(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
