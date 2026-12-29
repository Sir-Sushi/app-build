// A live conversation with Jarvis: the microphone stays open, Gemini hears and answers by voice, and it can be interrupted. Nothing is
// changed from here: the AI can only put changes on the screen, and they run after a key tap or a "yes" that was really heard.
import type { SQLiteDatabase } from 'expo-sqlite';
import { AiError } from '@/ai';
import { access, CHANGES, COACHING, FACTS, soFar } from '@/assistant/ask';
import { buildContext, runLookup, type Here } from '@/assistant/context';
import { openLiveAudio, type LiveAudio } from '@/assistant/live-audio';
import { saveTurn } from '@/assistant/store';
import { MEAL_IDS, readReply, TOOL_NAMES, type Action } from '@/lib/assistant';
import { fmtTime, ymd } from '@/lib/dates';
import { audioMessage, closeReason, LIVE_MODELS, LIVE_URL, readLive, setupMessage, textMessage, toolMessage, type LiveEvent, type LiveTool, type LiveVoice, type ToolCall } from '@/lib/live';

const READY_MS = 8000; // no answer to the first message by then: give up
const QUIET_MS = 45000; // nobody says anything: close the microphone, and spare the quota
const EARLY = 30; // chunks (3 s) kept while connecting, so the first words aren't lost
const TRANSCRIPT_MS = 1500; // the written words can arrive after the AI already acted on them
const RECONNECTS = 5; // a connection lasts about ten minutes

const str = (description: string) => ({ type: 'STRING', description });
const num = { type: 'NUMBER' };
const CHANGE = {
  type: 'OBJECT',
  required: ['tool'],
  properties: {
    tool: { type: 'STRING', enum: TOOL_NAMES },
    ref: str('Code from the newest DATA'),
    title: { type: 'STRING' },
    date: str('YYYY-MM-DD'),
    time: str('HH:MM, 24 h'),
    end: str('HH:MM, 24 h'),
    days: num,
    day_type: { type: 'STRING', enum: ['school', 'free'] },
    all: { type: 'BOOLEAN' },
    priority: num,
    meal: { type: 'STRING', enum: [...MEAL_IDS] },
    amount: num,
    minutes: num,
    kcal: num,
    protein: num,
    carbs: num,
    fat: num,
  },
};

const TOOLS: LiveTool[] = [
  { name: 'propose_changes', description: 'Shows changes on the screen for the user to approve. Nothing is changed yet.', parameters: { type: 'OBJECT', required: ['changes'], properties: { changes: { type: 'ARRAY', items: CHANGE } } } },
  { name: 'confirm_changes', description: 'Makes the changes on the screen. Call it only after the user said yes to them.' },
  { name: 'cancel_changes', description: 'Takes the proposed changes off the screen, when the user says no.' },
  { name: 'refresh_data', description: 'Returns the newest DATA. Use it after changes were made, before you name a code again.' },
  { name: 'look_up_exercise', description: 'Past sets and records of one exercise.', parameters: { type: 'OBJECT', required: ['name'], properties: { name: str('English name of the exercise') } } },
  { name: 'look_up_food_days', description: 'What was eaten on the last 14 days, in totals per day.' },
];

const RULES = `You are Jarvis, the voice assistant inside one person's planner app. They are a student who lifts weights. You are in a live spoken conversation with them.
Talk like a calm, friendly person: natural, short sentences, usually one or two, more only when asked to explain. No lists, and never read out codes like "t3". Lead with the answer. Speak English or German, whichever the user is speaking, and switch when they do. When the user cuts in, drop what you were saying.
${FACTS}
Messages that start with [app] come from the app itself and tell you what happened on the screen.

To change something, call propose_changes, then say in one sentence what would change and end with "Shall I?" or "Soll ich?". When the user agrees, call confirm_changes; when they don't, call cancel_changes. If propose_changes refuses something, correct what it names and call it again at once, before you speak. Don't announce that you are about to do something; call the function. Never say that something is done before confirm_changes says so. Only propose what was asked for. If it's unclear which item is meant, ask. Kinds of change and their fields:
${CHANGES}

For the sets and records of an exercise call look_up_exercise, for what was eaten on past days look_up_food_days. If the user asks what is sent to Google, say that it is listed word for word in Jarvis' settings.
${COACHING}`;

/** Why a conversation ended. quiet = nobody said anything for a while. */
export type LiveEnd = { why: 'quiet' } | { why: 'failed'; error: AiError };
export type LiveState = 'connecting' | 'listening' | 'thinking' | 'speaking';
export type LiveHandlers = {
  onState: (s: LiveState) => void;
  /** The words of the current turn, growing. A new turn starts with both empty. */
  onTurn: (heard: string, said: string) => void;
  onLevel: (level: number) => void;
  /** Shows changes to approve; the text tells the AI what happened. */
  propose: (actions: Action[]) => Promise<string>;
  /** `heard` = what the user said since the changes were shown. Decides whether that was a yes, and runs them. */
  confirm: (heard: string) => Promise<string>;
  cancel: () => string;
  onEnd: (end: LiveEnd) => void;
};
export type Live = {
  /** Something typed or tapped, answered out loud. */
  ask: (text: string) => void;
  /** Tells the AI what happened on the screen. */
  tell: (text: string) => void;
  /** Cuts Jarvis off; the microphone stays open. */
  interrupt: () => void;
  /** Ends it without calling onEnd. */
  end: () => void;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const decoder = new TextDecoder();

export function startLive(db: SQLiteDatabase, { here, voice, words, opening }: { here: Here | null; voice: LiveVoice; words: string[]; opening?: string }, on: LiveHandlers): Live {
  const startedAt = new Date();
  let over = false;
  let ws: WebSocket | null = null;
  let audio: LiveAudio | null = null;
  let ready = false;
  let model = 0;
  let handle: string | null = null; // continues the conversation on a new connection
  let reconnects = 0;
  let failure: AiError | null = null; // of the first model, when the second one fails too
  const early: string[] = []; // sound from before the connection stood
  const waiting: string[] = []; // the same for text; none of it may be lost
  let state: LiveState = 'connecting';
  let timer: ReturnType<typeof setTimeout> | undefined; // waiting for the server
  let quiet: ReturnType<typeof setTimeout> | undefined; // waiting for anyone

  // the turn being spoken
  let heard = '';
  let said = '';
  let sent: string[] = []; // everything written that went out since the last saved turn
  let turnOver = false; // the next words start a new turn
  let skipDone = false; // an interrupted turn is still going to report its end
  let cutByText = false; // a typed question cut off an answer that was still coming
  let answering = false; // more sound may come
  let playing = false;
  let muted = false; // cut off by a tap: what still arrives of that answer is dropped
  let typed = false; // this turn was tapped or typed, not spoken
  let offer: { spoken: boolean; heard: string } | null = null; // changes on the screen: was Jarvis' question heard yet, and what was said since
  const unplayed: string[] = []; // an answer that came before the speaker was ready
  const cancelled = new Set<string>();

  let refs: Awaited<ReturnType<typeof buildContext>>['refs'] | null = null;
  let access_: Awaited<ReturnType<typeof access>> | null = null;

  const setState = (s: LiveState) => {
    if (over || s === state) return;
    state = s;
    on.onState(s);
  };
  const alive = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => (state === 'speaking' ? alive() : finish({ why: 'quiet' })), QUIET_MS);
  };
  const post = (message: object) => {
    if (ready && ws?.readyState === 1) ws.send(JSON.stringify(message));
  };
  const write = (text: string) => {
    if (ready) post(textMessage(text));
    else waiting.push(text);
  };

  const save = () => {
    if (!heard && !said) return;
    const note = `Your voice, live. Understood as: “${heard || '…'}”`;
    const first = sent.some((s) => s.startsWith('DATA\n')) ? null : `(DATA was sent when this conversation started, at ${fmtTime(startedAt)}.)`;
    const text = [first, ...sent, heard && !typed ? note : null].filter(Boolean).join('\n\n');
    sent = [];
    saveTurn(db, heard || null, said || '…', text).catch((e) => console.log(`[jarvis] turn not saved: ${String(e)}`));
  };
  const nextTurn = () => {
    typed = false;
    if (offer) offer.heard = '';
    heard = '';
    said = '';
    turnOver = false;
  };
  const endTurn = () => {
    save();
    turnOver = true;
    answering = false;
  };

  const release = () => {
    over = true;
    clearTimeout(timer);
    clearTimeout(quiet);
    if (!turnOver) save();
    if (ws) ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    ws?.close(1000);
    audio?.close();
  };
  const finish = (end: LiveEnd) => {
    if (over) return;
    release();
    on.onEnd(end);
  };
  const fail = (error: AiError) => finish({ why: 'failed', error });

  // ---------- tools ----------

  const runTool = async ({ name, args }: ToolCall): Promise<string> => {
    const { shares } = access_!;
    switch (name) {
      case 'propose_changes': {
        const checked = readReply({ actions: args.changes }, refs!, ymd(new Date()));
        if (checked.problems.length || !checked.actions.length) return `Nothing was shown. ${checked.problems.join(' ') || 'There was no change in it.'}`;
        const result = await on.propose(checked.actions);
        offer = { spoken: false, heard: '' };
        return result;
      }
      case 'confirm_changes': {
        // "Yes, move the homework" is a yes to nothing: only words said after Jarvis asked count
        for (let waited = 0; waited < TRANSCRIPT_MS && !over && !offer?.heard; waited += 100) await sleep(100);
        return on.confirm(offer?.heard ?? '');
      }
      case 'cancel_changes':
        return on.cancel();
      case 'refresh_data': {
        const snapshot = await buildContext(db, new Date(), shares, here);
        refs = snapshot.refs;
        return `DATA\n${snapshot.text}`;
      }
      case 'look_up_exercise':
        return runLookup(db, { kind: 'exercise', name: String(args.name ?? '').slice(0, 60) }, new Date(), shares);
      case 'look_up_food_days':
        return runLookup(db, { kind: 'food_days' }, new Date(), shares);
      default:
        return 'There is no such tool.';
    }
  };
  const answerTool = async (call: ToolCall) => {
    setState('thinking');
    const result = await runTool(call).catch((e) => `That didn’t work: ${e instanceof Error ? e.message : String(e)}`);
    if (over || cancelled.has(call.id)) return;
    sent.push(`Answer to ${call.name}:\n${result}`);
    post(toolMessage(call, result));
  };

  // ---------- the connection ----------

  const receive = (e: LiveEvent) => {
    switch (e.type) {
      case 'ready':
        clearTimeout(timer);
        ready = true;
        early.splice(0).forEach((m) => ws?.send(m));
        // a new connection in the middle of the conversation goes on as it was
        if (state === 'connecting') setState(waiting.length ? 'thinking' : 'listening');
        waiting.splice(0).forEach(write);
        return;
      case 'interrupted':
        audio?.hush();
        playing = muted = false;
        if (cutByText) {
          cutByText = false; // that was the answer before; the new question goes on
          skipDone = true;
          return;
        }
        if (!turnOver) {
          endTurn();
          skipDone = true;
        }
        return setState('listening');
      case 'heard':
        if (turnOver) {
          if (playing) audio?.hush(); // the server was done, but its answer was still being read out
          playing = false;
          nextTurn();
        }
        muted = false;
        if (offer?.spoken) offer.heard += e.text;
        if (!playing) setState('listening');
        heard = (heard + e.text).replace(/\s+/g, ' ').trimStart();
        return on.onTurn(heard.trim(), said.trim());
      case 'audio':
        if (muted) return;
        if (turnOver) nextTurn();
        answering = playing = true;
        skipDone = false;
        if (offer) offer.spoken = true;
        if (audio) audio.play(e.data);
        else unplayed.push(e.data);
        return setState('speaking');
      case 'said':
        if (muted) return;
        if (turnOver) nextTurn();
        said = (said + e.text).replace(/\s+/g, ' ').trimStart();
        return on.onTurn(heard.trim(), said.trim());
      case 'turn-done':
        muted = false;
        if (skipDone || cutByText) {
          skipDone = cutByText = false;
          return;
        }
        endTurn();
        if (!playing) setState('listening');
        return;
      case 'tool':
        void answerTool(e.call);
        return;
      case 'tool-cancelled':
        e.ids.forEach((id) => cancelled.add(id));
        return;
      case 'resume':
        handle = e.handle;
    }
  };

  const connect = (instructions: string) => {
    ready = false;
    const socket = new WebSocket(`${LIVE_URL}?key=${encodeURIComponent(access_!.key)}`);
    ws = socket;
    socket.binaryType = 'arraybuffer';
    let trouble = '';
    const lost = (code: number | undefined, reason: string) => {
      if (over || ws !== socket) return;
      clearTimeout(timer);
      const wasReady = ready;
      ready = false;
      if (wasReady && handle && reconnects < RECONNECTS) {
        reconnects++;
        return connect(instructions);
      }
      const why = closeReason(code, reason);
      console.log(`[jarvis] live closed (${LIVE_MODELS[model]}, ${code}): ${reason}`);
      const error =
        why === 'bad-key'
          ? new AiError('bad-key', 'Gemini didn’t accept the AI key. Check it under Food → ··· → AI photo key.')
          : why === 'limit'
            ? new AiError('limit', 'The free live quota is used up for now.')
            : why === 'offline'
              ? new AiError('offline', 'No connection to Gemini.')
              : new AiError('other', reason ? `Gemini ended the conversation: ${reason}` : 'The live conversation broke off.');
      if (!wasReady && (why === 'limit' || why === 'model') && model < LIVE_MODELS.length - 1) {
        failure = error;
        model++;
        return connect(instructions);
      }
      fail(failure?.kind === 'limit' ? failure : error);
    };
    socket.onopen = () => socket.send(JSON.stringify(setupMessage({ model: LIVE_MODELS[model], voice, instructions, tools: TOOLS, words, resume: handle })));
    socket.onmessage = (m) => {
      if (over || ws !== socket) return;
      for (const e of readLive(typeof m.data === 'string' ? m.data : decoder.decode(m.data))) {
        if (e.type !== 'resume') alive(); // those come by themselves
        receive(e);
      }
    };
    socket.onerror = (e) => {
      trouble = (e as unknown as { message?: string }).message ?? ''; // the handshake's answer; the close message follows
    };
    socket.onclose = (e) => lost(e.code, e.reason || trouble);
    timer = setTimeout(() => {
      socket.close();
      fail(new AiError('timeout', 'Gemini didn’t answer in time.'));
    }, READY_MS);
  };

  const begin = async () => {
    on.onState('connecting');
    access_ = await access(db);
    const [snapshot, history] = await Promise.all([buildContext(db, startedAt, access_.shares, here), soFar(db, startedAt)]);
    if (over) return;
    refs = snapshot.refs;
    const data = [`DATA\n${snapshot.text}`, history].filter(Boolean).join('\n\n');
    sent.push(data);
    alive();
    connect(`${RULES}\n\n${data}`);
    const sound = await openLiveAudio({
      onLevel: on.onLevel,
      onSound: (pcm, rate) => {
        const message = audioMessage(pcm, rate);
        if (ready) return post(message);
        early.push(JSON.stringify(message));
        if (early.length > EARLY) early.shift();
      },
      onQuiet: () => {
        playing = false;
        alive();
        if (!answering) setState('listening');
      },
      onLost: () => fail(new AiError('other', 'Another app took the microphone.')),
    });
    if (over) return void sound.close();
    audio = sound;
    unplayed.splice(0).forEach(sound.play);
  };
  const tell = (text: string) => {
    const line = `[app] ${text}`;
    if (state === 'speaking') interrupt();
    sent.push(line);
    write(line);
    alive();
  };
  if (opening) tell(opening); // waits for the connection
  begin().catch((e) => fail(e instanceof AiError ? e : new AiError('other', `The microphone didn’t start: ${e instanceof Error ? e.message : String(e)}`)));

  return {
    ask: (text) => {
      cutByText = answering;
      if (state === 'speaking') interrupt();
      if (!turnOver) save();
      answering = false;
      nextTurn();
      typed = true;
      heard = text;
      sent.push(`USER SAYS\n${text}`);
      on.onTurn(heard, '');
      if (ready) setState('thinking');
      write(text);
      alive();
    },
    tell,
    interrupt,
    end: () => {
      if (!over) release();
    },
  };

  function interrupt() {
    audio?.hush();
    playing = false;
    muted = answering;
    setState('listening');
  }
}
