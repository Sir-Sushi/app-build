import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { AiError, type AiFailure } from '@/ai';
import { ask } from '@/assistant/ask';
import { readBriefing } from '@/assistant/briefing';
import type { Here } from '@/assistant/context';
import { describe, runActions, type Preview } from '@/assistant/tools';
import { canListen, getVoice, hush, listen, setVoice, speak, type ListenFailure, type Listening, type VoiceSettings } from '@/assistant/voice';
import { isDestructive, parseConfirm, type Action, type BriefingKind, type Lang } from '@/lib/assistant';

export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
export type Trouble = AiFailure | ListenFailure;
/** What the user has to say yes to, with the words for each change. */
export type Proposal = { actions: Action[]; previews: Preview[]; destructive: boolean };

/** What the sheet shows. `said` = the user's words, `answer` = Jarvis' words. */
type View = { said: string; answer: string; proposal: Proposal | null; trouble: Trouble | null; done: Preview[] | null; show?: 'sent' };
const EMPTY: View = { said: '', answer: '', proposal: null, trouble: null, done: null };

const HEARD_NOTHING: Record<ListenFailure, string> = {
  'no-build': 'Listening needs the next build of the app. You can type to me here.',
  denied: 'I can’t hear you: the microphone is off for this app. Turn it on in Settings, or type.',
  language: 'This iPhone can’t understand that language offline yet. Turn on Dictation for it under Settings → General → Keyboard, or type.',
  silence: 'I didn’t hear anything. Tap the key and try again.',
  other: 'The microphone didn’t start. Another app may be using it. Try again, or type.',
};
const tick = () => Haptics.selectionAsync();

/** One conversation in the sheet: listening, asking, speaking and confirming. */
export function useJarvis(here: Here | null) {
  const db = useSQLiteContext();
  const [phase, setPhase] = useState<Phase>('idle');
  const [view, setView] = useState<View>(EMPTY);
  const [voice, setVoiceState] = useState<VoiceSettings | null>(null);
  const level = useSharedValue(0); // the microphone's level, 0–1
  const ears = useRef<Listening | null>(null);
  const turn = useRef(0); // a stopped or newer turn is never shown
  const busy = useRef(false); // one confirmation runs once, however often the key is tapped
  const lastTry = useRef<() => void>(() => {});

  const reloadVoice = useCallback(async () => {
    const v = await getVoice(db);
    setVoiceState(v);
    return v;
  }, [db]);

  /** Everything stops: microphone, voice, and an answer still on its way. */
  const stop = useCallback(() => {
    turn.current++;
    ears.current?.cancel();
    ears.current = null;
    hush();
    setPhase('idle');
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'background' && stop());
    return () => {
      sub.remove();
      stop();
    };
  }, [stop]);

  /** Shows an answer; reads it out when the question was spoken. VoiceOver reads it instead when it is on, so two voices never talk at once. */
  const answer = async (id: number, next: View, aloud: boolean) => {
    setView(next);
    const [v, screenReader] = await Promise.all([getVoice(db), AccessibilityInfo.isScreenReaderEnabled()]);
    if (id !== turn.current) return;
    if (screenReader) AccessibilityInfo.announceForAccessibility([next.answer, ...(next.proposal?.previews.map((p) => `${p.title}. ${p.detail}`) ?? [])].join(' '));
    if (screenReader || !aloud || !v.aloud) return setPhase('idle');
    setPhase('speaking');
    speak(next.answer, v, () => setPhase('idle'));
  };

  const fail = (id: number, said: string, e: unknown) => {
    if (id !== turn.current) return;
    const text = e instanceof AiError ? e.message : `That didn’t work: ${e instanceof Error ? e.message : String(e)}`;
    setView({ ...EMPTY, said, answer: text, trouble: e instanceof AiError ? e.kind : 'other' });
    setPhase('idle');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    AccessibilityInfo.announceForAccessibility(text);
  };

  const begin = () => {
    stop();
    setPhase('thinking');
    return turn.current;
  };

  const send = async (text: string, aloud: boolean) => {
    const said = text.trim();
    if (!said) return;
    const id = begin();
    lastTry.current = () => send(said, aloud);
    setView({ ...EMPTY, said });
    try {
      const reply = await ask(db, said, here);
      if (id !== turn.current) return;
      const previews: Preview[] = [];
      const actions: Action[] = [];
      const gone: string[] = [];
      for (const a of reply.actions) {
        try {
          previews.push(await describe(db, a));
          actions.push(a);
        } catch (e) {
          gone.push(e instanceof Error ? e.message : String(e)); // e.g. the task was finished meanwhile
        }
      }
      if (id !== turn.current) return;
      const proposal = actions.length ? { actions, previews, destructive: actions.some(isDestructive) } : null;
      // with nothing left to do, an offer ("I'll move it, okay?") would be a question about nothing
      const words = !proposal && gone.length ? gone.join(' ') : [reply.say, ...gone].filter(Boolean).join(' ');
      await answer(id, { ...EMPTY, said, answer: words, proposal, show: reply.show }, aloud);
    } catch (e) {
      fail(id, said, e);
    }
  };

  const confirm = async (aloud: boolean) => {
    const p = view.proposal;
    if (!p || busy.current) return;
    busy.current = true;
    const id = begin();
    const leaves = p.actions.some((a) => a.tool === 'start_workout');
    try {
      if (leaves) router.back(); // the workout opens over the screen below, not over this sheet
      await runActions(db, p.actions);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (leaves || id !== turn.current) return;
      const german = (await getVoice(db)).lang === 'de';
      await answer(id, { ...EMPTY, said: view.said, answer: german ? 'Erledigt.' : 'Done.', done: p.previews }, aloud);
    } catch (e) {
      lastTry.current = () => send(view.said, aloud); // ask again: the preview no longer fits
      fail(id, view.said, e);
    } finally {
      busy.current = false;
    }
  };

  const decline = () => {
    stop();
    setView({ ...EMPTY, said: view.said, answer: 'Okay, I left it as it is.' });
  };

  const hear = (text: string) => {
    const reply = view.proposal ? parseConfirm(text) : null;
    if (reply === 'no') return decline();
    // removing something also needs the key, so a misheard word can't do it
    if (reply === 'yes' && !view.proposal?.destructive) return void confirm(true);
    if (reply === 'yes') return void answer(turn.current, { ...view, answer: 'To delete it, tap the orange key too.' }, true);
    send(text, true);
  };

  /** Starts listening. Tap: call `auto()` on the result. Hold: call `stop()` when the finger lifts. */
  const talk = (lang: Lang = voice?.lang ?? 'en') => {
    stop();
    lastTry.current = () => {
      talk(lang).auto();
    };
    const id = turn.current;
    const before = view;
    level.set(0);
    const l = listen(lang, HINTS, {
      onStart: () => {
        if (id !== turn.current) return;
        tick();
        setPhase('listening');
        setView({ ...EMPTY, answer: before.proposal ? before.answer : '', proposal: before.proposal });
      },
      onWords: (said) => id === turn.current && setView((v) => ({ ...v, said })),
      onLevel: (x) => level.set(x),
      onDone: (text) => {
        if (id !== turn.current) return;
        tick();
        ears.current = null;
        setPhase('idle');
        hear(text);
      },
      onFail: (why) => {
        if (id !== turn.current) return;
        ears.current = null;
        setPhase('idle');
        setView({ ...EMPTY, proposal: why === 'silence' ? before.proposal : null, answer: HEARD_NOTHING[why], trouble: why });
        AccessibilityInfo.announceForAccessibility(HEARD_NOTHING[why]);
      },
    });
    ears.current = l;
    return l;
  };

  const brief = async (kind: BriefingKind) => {
    const id = begin();
    lastTry.current = () => brief(kind);
    const said = kind === 'morning' ? 'Morning briefing' : 'Evening briefing';
    setView({ ...EMPTY, said });
    try {
      const text = await readBriefing(db, kind);
      if (id === turn.current) await answer(id, { ...EMPTY, said, answer: text }, true);
    } catch (e) {
      fail(id, said, e);
    }
  };

  const setLang = async (lang: Lang) => {
    stop();
    await setVoice(db, { lang });
    await reloadVoice();
  };

  return { phase, view, voice, level, canListen, reloadVoice, talk, stop, send, confirm, decline, brief, setLang, finish: () => ears.current?.stop(), retry: () => lastTry.current() };
}

/** Names the recogniser should expect: subjects, muscles and words of this app that dictation gets wrong. */
const HINTS = ['Jarvis', 'WebUntis', 'Untis', 'skyr', 'whey', 'creatine', 'push day', 'pull day', 'leg day', 'Klausur', 'Mathe', 'Hausaufgaben'];
