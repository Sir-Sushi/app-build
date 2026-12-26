// Jarvis' simple voice: the backup for the live conversation (live.ts), and the choice of whoever switches that off. Speech is recognised
// on the phone only (requiresOnDeviceRecognition): no sound leaves it here, so when a language isn't available we say so instead of
// falling back to Apple's servers. Answers are read by the iPhone's own voices.
import type { SQLiteDatabase } from 'expo-sqlite';
import { Ears, LOCALE } from '@/assistant/ears';
import { stopWake } from '@/assistant/wake';
import { getSetting, setSetting } from '@/db';
import { rankVoices, type Lang, type VoiceInfo } from '@/lib/assistant';
import type { LiveVoice } from '@/lib/live';

// shortcut: guarded like Ears (ears.ts)
let Mouth: typeof import('expo-speech') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Mouth = require('expo-speech');
} catch {}

export const canListen = !!Ears;

/** `wake` = saying "Jarvis" opens it while the app is open (heard on the phone only). `live` = talk with Gemini's voice, which sends the sound to Google (the user's choice, 2026-12-25). */
export type VoiceSettings = { lang: Lang; aloud: boolean; listenOnOpen: boolean; voice: Partial<Record<Lang, string>>; live: boolean; liveVoice: LiveVoice; wake: boolean };
const VOICE_KEY = 'jarvis_voice';
const DEFAULTS: VoiceSettings = { lang: 'en', aloud: true, listenOnOpen: true, voice: {}, live: true, liveVoice: 'Charon', wake: true };
export const getVoice = async (db: SQLiteDatabase): Promise<VoiceSettings> => ({ ...DEFAULTS, ...(await getSetting<Partial<VoiceSettings>>(db, VOICE_KEY, {})) });
const changed = new Set<() => void>();
export async function setVoice(db: SQLiteDatabase, v: Partial<VoiceSettings>) {
  await setSetting(db, VOICE_KEY, { ...(await getVoice(db)), ...v });
  changed.forEach((l) => l());
}
export function onVoiceChange(l: () => void) {
  changed.add(l);
  return () => {
    changed.delete(l);
  };
}

/** The microphone was allowed before, so Jarvis may start listening without surprising anyone with a permission question. */
export const micAllowed = async () => (await Ears?.getMicrophonePermissionsAsync().catch(() => null))?.granted ?? false;

/** Why listening didn't work: no-build = this build lacks the module, denied = microphone off, language = not on this iPhone. */
export type ListenFailure = 'no-build' | 'denied' | 'language' | 'silence' | 'other';
type Handlers = { onStart: () => void; onWords: (text: string) => void; onLevel: (level: number) => void; onDone: (text: string) => void; onFail: (why: ListenFailure) => void };
export type Listening = {
  /** The finger is off the key after a short tap: end by itself after a pause. */
  auto: () => void;
  /** Finish now and hand over what was heard. */
  stop: () => void;
  /** Throw it away: no handler is called any more. */
  cancel: () => void;
};

const PAUSE_MS = 1600; // silence after the last word that ends a sentence
const NOTHING_MS = 7000; // nothing said at all
const FINAL_MS = 1500; // the recogniser owes a final result after stop; don't wait for it for ever

let sessions = 0;

/** Listens once. Ends on stop(), or by itself after a pause once auto() was called. `hints` are names it should get right. */
export function listen(lang: Lang, hints: string[], on: Handlers): Listening {
  stopWake();
  const mic = Ears;
  let heard = '';
  let over = false;
  let started = false;
  let auto = false;
  let stopping = false;
  const session = ++sessions;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const subs: { remove: () => void }[] = [];

  const finish = (then: () => void) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    subs.forEach((s) => s.remove());
    if (subs.length) mic?.abort(); // harmless when it already ended
    // once the microphone is really closed, give the sound back: music is as loud as before
    setTimeout(() => {
      if (session !== sessions) return; // listening again
      try {
        mic?.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
      } catch {}
    }, 300);
    then();
  };
  const end = () => finish(() => (heard ? on.onDone(heard) : on.onFail('silence')));
  const stop = () => {
    if (over || stopping) return;
    stopping = true;
    clearTimeout(timer);
    if (!started) return end();
    mic?.stop();
    timer = setTimeout(end, FINAL_MS);
  };
  const wait = () => {
    if (!auto || stopping || over) return;
    clearTimeout(timer);
    timer = setTimeout(stop, heard ? PAUSE_MS : NOTHING_MS);
  };

  const begin = async () => {
    if (!mic) return finish(() => on.onFail('no-build'));
    let perm = await mic.getMicrophonePermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await mic.requestMicrophonePermissionsAsync();
    if (over) return;
    if (!perm.granted) return finish(() => on.onFail('denied'));
    if (!mic.supportsOnDeviceRecognition()) return finish(() => on.onFail('language'));
    subs.push(
      mic.addListener('start', () => {
        started = true;
        on.onStart();
        if (stopping) mic.stop();
        else wait();
      }),
      mic.addListener('result', (e) => {
        heard = e.results[0]?.transcript.trim() || heard;
        on.onWords(heard);
        wait();
      }),
      mic.addListener('volumechange', (e) => on.onLevel(Math.min(1, Math.max(0, e.value / 8)))), // −2…10, below 0 is silence
      // "aborted" is the echo of an earlier session we threw away. The microphone is allowed, so "not-allowed" means the language isn't on this iPhone
      mic.addListener('error', (e) => {
        if (e.error === 'aborted') return;
        const why: ListenFailure = ['not-allowed', 'language-not-supported', 'service-not-allowed'].includes(e.error) ? 'language' : e.error === 'no-speech' ? 'silence' : 'other';
        finish(() => (heard ? on.onDone(heard) : on.onFail(why)));
      }),
      mic.addListener('end', () => {
        if (started) end();
      }),
    );
    mic.start({
      lang: LOCALE[lang],
      interimResults: true,
      continuous: true, // our own pause timer ends it, so holding the key can span a pause
      requiresOnDeviceRecognition: true,
      addsPunctuation: false,
      maxAlternatives: 1,
      contextualStrings: hints,
      iosTaskHint: 'dictation',
      iosCategory: { category: 'playAndRecord', categoryOptions: ['duckOthers', 'defaultToSpeaker', 'allowBluetooth'], mode: 'measurement' }, // music gets quieter instead of stopping
      volumeChangeEventOptions: { enabled: true, intervalMillis: 80 },
    });
  };
  begin().catch(() => finish(() => on.onFail('other')));

  return {
    auto: () => {
      auto = true;
      if (started) wait();
    },
    stop,
    cancel: () => finish(() => {}),
  };
}

let spoken = 0; // a newer or stopped utterance never calls back for an older one

export function hush() {
  spoken++;
  Mouth?.stop().catch(() => {});
}

/** Reads `text` out loud and calls `onDone` when it ends (at once when this build can't speak). A second call replaces the first. */
export async function speak(text: string, v: VoiceSettings, onDone: () => void) {
  hush();
  const id = spoken;
  if (!Mouth) return onDone();
  const voice = v.voice[v.lang] ?? (await voicesFor(v.lang))[0]?.identifier;
  if (id !== spoken) return;
  const done = () => {
    if (id === spoken) onDone();
  };
  Mouth.speak(text, {
    language: LOCALE[v.lang],
    voice,
    useApplicationAudioSession: false, // iOS mixes it: music ducks and returns, and the recogniser's session doesn't colour the sound
    onDone: done,
    onError: done,
  });
}

let voices: VoiceInfo[] | null = null;
export async function voicesFor(lang: Lang) {
  voices ??= await (Mouth?.getAvailableVoicesAsync() ?? Promise.resolve([])).catch(() => []);
  const list = rankVoices(voices, lang);
  if (!voices.length) voices = null; // iOS can answer with an empty list right after launch
  return list;
}
