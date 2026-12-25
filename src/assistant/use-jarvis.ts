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
import { startLive, type Live, type LiveState } from '@/assistant/live';
import { allowMic, canTalkLive } from '@/assistant/live-audio';
import { describe, runActions, type Preview } from '@/assistant/tools';
import { canListen, getVoice, hush, listen, micAllowed, setVoice, speak, type ListenFailure, type Listening, type VoiceSettings } from '@/assistant/voice';
import { stopWake } from '@/assistant/wake';
import { agrees, isDestructive, parseConfirm, type Action, type BriefingKind, type Lang } from '@/lib/assistant';

export type Phase = 'idle' | LiveState;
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
const BACKUP: Partial<Record<AiFailure, string>> = {
  limit: 'The free live quota is used up for now, so I’m using the simple voice.',
  offline: 'No connection for a live conversation, so I’m using the simple voice.',
  timeout: 'The live conversation didn’t start in time, so I’m using the simple voice.',
};
const LIMIT_MS = 30 * 60000; // a used-up quota isn't tried again on every tap
let liveAgainAt = 0;
const tick = () => Haptics.selectionAsync();

/** One conversation in the sheet: listening, asking, speaking and confirming. */
export function useJarvis(here: Here | null) {
  const db = useSQLiteContext();
  const [phase, setPhase] = useState<Phase>('idle');
  const [view, setView] = useState<View>(EMPTY);
  const [voice, setVoiceState] = useState<VoiceSettings | null>(null);
  const level = useSharedValue(0); // the microphone's level, 0–1
  const ears = useRef<Listening | null>(null);
  const live = useRef<Live | null>(null);
  const [isLive, setIsLive] = useState(false); // the microphone stays open between the turns
  const [note, setNote] = useState(''); // why it isn't a live conversation right now
  const offer = useRef<Proposal | null>(null); // what the live conversation may confirm; the view can be a render behind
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
    live.current?.end();
    live.current = null;
    offer.current = null;
    setIsLive(false);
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

  /** Writes the previews. What can't be done any more (a task finished meanwhile) is said instead of shown. */
  const preview = async (list: Action[]) => {
    const previews: Preview[] = [];
    const actions: Action[] = [];
    const gone: string[] = [];
    for (const a of list) {
      try {
        previews.push(await describe(db, a));
        actions.push(a);
      } catch (e) {
        gone.push(e instanceof Error ? e.message : String(e));
      }
    }
    const proposal: Proposal | null = actions.length ? { actions, previews, destructive: actions.some(isDestructive) } : null;
    return { proposal, gone };
  };

  /** A question in words. `aloud` = answered by voice, in the live conversation where there is one. */
  const send = async (text: string, aloud: boolean) => {
    const said = text.trim();
    if (!said) return;
    if (aloud && live.current) return live.current.ask(said);
    const v = voice ?? (await getVoice(db)); // a question that opens the sheet comes before it is loaded
    if (aloud && wantsLive(v) && (await micAllowed()) && !(await AccessibilityInfo.isScreenReaderEnabled())) {
      await converse(v, { first: { said }, simple: () => void sendSimple(said, true) });
      return live.current?.ask(said);
    }
    return sendSimple(said, aloud);
  };

  const sendSimple = async (said: string, aloud: boolean) => {
    const id = begin();
    lastTry.current = () => sendSimple(said, aloud);
    setView({ ...EMPTY, said });
    try {
      const reply = await ask(db, said, here);
      if (id !== turn.current) return;
      const { proposal, gone } = await preview(reply.actions);
      if (id !== turn.current) return;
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
    if (live.current) {
      const result = await confirmLive(p);
      return live.current?.tell(`The user tapped the confirm key. ${result} Say so in a few words.`);
    }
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
      lastTry.current = () => sendSimple(view.said, aloud); // ask again: the preview no longer fits
      fail(id, view.said, e);
    } finally {
      busy.current = false;
    }
  };

  /** The live conversation goes on after a change. Returns what the AI should know about it. */
  const confirmLive = async (p: Proposal): Promise<string> => {
    if (busy.current) return 'That is already being done.';
    busy.current = true;
    offer.current = null;
    const id = turn.current;
    const leaves = p.actions.some((a) => a.tool === 'start_workout');
    try {
      if (leaves) {
        stop();
        router.back(); // the workout opens over the screen below, not over this sheet
      }
      await runActions(db, p.actions);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (id === turn.current) setView((v) => ({ ...v, proposal: null, done: p.previews }));
      return 'The changes are made. The codes in DATA are out of date now.';
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      if (id === turn.current) setView((v) => ({ ...v, proposal: null }));
      return `It didn’t work and nothing was changed: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      busy.current = false;
    }
  };

  /** Opens a live conversation. When it can't start, says why and does it the `simple` way. `opening` tells the AI how to begin, `first` is shown meanwhile. */
  const converse = async (v: VoiceSettings, { opening, first = {}, simple = () => talkSimple(v.lang).auto() }: { opening?: string; first?: Partial<View>; simple?: () => void } = {}) => {
    stop();
    stopWake();
    const id = turn.current;
    lastTry.current = () => {
      void converse(v, { opening, first, simple });
    };
    level.set(0);
    setPhase('connecting');
    setView({ ...EMPTY, ...first });
    if (!(await allowMic())) {
      if (id !== turn.current) return;
      setPhase('idle');
      setView({ ...EMPTY, ...first, answer: first.answer || HEARD_NOTHING.denied, trouble: 'denied' });
      return;
    }
    if (id !== turn.current) return;
    setIsLive(true);
    let opened = false;
    const current = () => id === turn.current;
    live.current = startLive(
      db,
      { here, voice: v.liveVoice, words: HINTS, opening },
      {
        onState: (s) => {
          if (!current()) return;
          if (s !== 'connecting' && !opened) {
            opened = true;
            tick();
          }
          if (s !== 'listening') level.set(0);
          setPhase(s);
        },
        onTurn: (said, answer) => current() && setView((old) => ({ ...old, said, answer: answer || (first.answer && !said ? first.answer : ''), trouble: null, done: said && !answer ? null : old.done })),
        onLevel: (x) => level.set(x),
        propose: async (list) => {
          const { proposal, gone } = await preview(list);
          if (!current()) return 'The conversation is over.';
          if (!proposal) return `Nothing was shown. ${gone.join(' ')}`;
          offer.current = proposal;
          setView((old) => ({ ...old, proposal, done: null }));
          return [`On the screen, waiting for the user: ${proposal.previews.map((x) => `${x.title} (${x.detail})`).join('; ')}.`, ...gone, 'Now say it and ask.'].join(' ');
        },
        confirm: async (heard) => {
          const p = offer.current;
          if (!p) return 'There is nothing on the screen to confirm.';
          // removing something also needs the key, so a misheard word can't do it
          if (p.destructive) return 'Nothing was deleted yet. Ask the user to tap the orange key; a delete needs that.';
          if (!agrees(heard)) return 'The app didn’t hear a clear yes, so nothing was changed. Ask the user to say yes or tap the orange key.';
          return confirmLive(p);
        },
        cancel: () => {
          offer.current = null;
          setView((old) => ({ ...old, proposal: null }));
          return 'Taken off the screen. Nothing was changed.';
        },
        onEnd: (end) => {
          if (!current()) return;
          live.current = null;
          offer.current = null;
          setIsLive(false);
          setPhase('idle');
          if (end.why === 'quiet') return setView((old) => ({ ...old, proposal: null }));
          const { kind } = end.error;
          if (kind === 'limit') liveAgainAt = Date.now() + LIMIT_MS;
          if (opened || kind === 'no-key' || kind === 'bad-key') return fail(id, '', end.error);
          setNote(BACKUP[kind] ?? `${end.error.message} I’m using the simple voice.`);
          simple();
        },
      },
    );
  };
  const wantsLive = (v: VoiceSettings) => canTalkLive && v.live && v.aloud && Date.now() >= liveAgainAt;

  const decline = () => {
    if (live.current) {
      offer.current = null;
      setView((v) => ({ ...v, proposal: null }));
      return live.current.tell('The user tapped “Not now”. Nothing was changed. Say okay in a word or two.');
    }
    stop();
    setView({ ...EMPTY, said: view.said, answer: 'Okay, I left it as it is.' });
  };

  const hear = (text: string) => {
    const reply = view.proposal ? parseConfirm(text) : null;
    if (reply === 'no') return decline();
    // removing something also needs the key, so a misheard word can't do it
    if (reply === 'yes' && !view.proposal?.destructive) return void confirm(true);
    if (reply === 'yes') return void answer(turn.current, { ...view, answer: 'To delete it, tap the orange key too.' }, true);
    sendSimple(text, true); // already heard by the simple voice, so it is answered by it
  };

  /** Starts a live conversation, or listens once with the simple voice. Tap: call `auto()` on the result. Hold: call `stop()` when the finger lifts. */
  const talk = (v: VoiceSettings | null = voice): Pick<Listening, 'auto' | 'stop'> => {
    if (!v || !wantsLive(v)) return talkSimple(v?.lang);
    setNote('');
    void converse(v);
    return { auto: () => {}, stop: () => {} }; // it stays open either way
  };

  const talkSimple = (lang: Lang = 'en') => {
    stop();
    lastTry.current = () => {
      talkSimple(lang).auto();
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
    setNote('');
    const id = begin();
    lastTry.current = () => brief(kind);
    const said = kind === 'morning' ? 'Morning briefing' : 'Evening briefing';
    setView({ ...EMPTY, said });
    try {
      const text = await readBriefing(db, kind);
      const [v, mic, screenReader] = await Promise.all([getVoice(db), micAllowed(), AccessibilityInfo.isScreenReaderEnabled()]);
      if (id !== turn.current) return;
      if (wantsLive(v) && mic && !screenReader) {
        const opening = `The user opened the ${kind} briefing. Read it to them in your own natural way, leaving nothing out, then let them ask about it:\n${text}`;
        return void converse(v, { opening, first: { said, answer: text }, simple: () => void answer(turn.current, { ...EMPTY, said, answer: text }, true) });
      }
      await answer(id, { ...EMPTY, said, answer: text }, true);
    } catch (e) {
      fail(id, said, e);
    }
  };

  const setLang = async (lang: Lang) => {
    stop();
    await setVoice(db, { lang });
    await reloadVoice();
  };

  return { phase, isLive, note, view, voice, level, canListen: canListen || canTalkLive, reloadVoice, talk, stop, interrupt: () => live.current?.interrupt(), send, confirm, decline, brief, setLang, finish: () => (live.current ? stop() : ears.current?.stop()), retry: () => lastTry.current() };
}

/** Names the recogniser should expect: subjects, muscles and words of this app that dictation gets wrong. */
const HINTS = ['Jarvis', 'WebUntis', 'Untis', 'skyr', 'whey', 'creatine', 'push day', 'pull day', 'leg day', 'Klausur', 'Mathe', 'Hausaufgaben'];
