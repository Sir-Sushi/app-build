import type { Lang } from '@/lib/assistant';

// shortcut: guarded require so the JS still runs on an older dev build without the speech module (typing works there); drop it after everyone has the new build.
let Module: typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Module = require('expo-speech-recognition').ExpoSpeechRecognitionModule;
} catch {}

/** The iPhone's speech recogniser. There is one for the whole app: Jarvis' simple voice and the wait for his name take turns. */
export const Ears = Module;
export const LOCALE: Record<Lang, string> = { en: 'en-GB', de: 'de-DE' };
