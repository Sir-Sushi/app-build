import { useAppIntents, removePendingInvocationAsync, type AppIntentInvocation } from 'expo-app-intents';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { getVoice, micAllowed, onVoiceChange } from '@/assistant/voice';
import { getPlace, onWakeReady, startWake, wakeReady } from '@/assistant/wake';
import { hereParams } from '@/components/jarvis-key';

const STALE_MS = 60000; // a press the app didn't get to in time isn't answered later

/** Opens the sheet listening, or with a question. If it is open already, it goes on there: `talk` is new each time. */
function talk(say?: string) {
  const here = getPlace();
  router.navigate({ pathname: '/jarvis', params: { ...(here && hereParams(here)), talk: String(Date.now()), ...(say && { say }) } });
}

/** Jarvis without his key: the Action button, Siri and Shortcuts (app-intents/), and his name while the app is open. */
export function JarvisWake() {
  useAppIntents(async (pending: AppIntentInvocation[]) => {
    const presses = pending.filter((p) => p.name === 'talk');
    await Promise.all(pending.map((p) => removePendingInvocationAsync(p.id)));
    if (presses.some((p) => Date.now() - p.createdAt < STALE_MS)) talk();
  });
  return <WakeWord />;
}

function WakeWord() {
  const db = useSQLiteContext();
  const ready = useSyncExternalStore(onWakeReady, wakeReady);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [round, setRound] = useState(0); // the settings changed
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    const off = onVoiceChange(() => setRound((n) => n + 1));
    return () => {
      sub.remove();
      off();
    };
  }, []);
  useEffect(() => {
    if (!ready || !active) return;
    let stop = () => {};
    let gone = false;
    (async () => {
      const [v, mic, screenReader] = await Promise.all([getVoice(db), micAllowed(), AccessibilityInfo.isScreenReaderEnabled()]);
      if (gone || !v.wake || !mic || screenReader) return; // VoiceOver says "Jarvis" itself
      stop = startWake(v.lang, { onName: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium), onHeard: (words) => talk(words) });
    })();
    return () => {
      gone = true;
      stop();
    };
  }, [db, ready, active, round]);
  return null;
}
