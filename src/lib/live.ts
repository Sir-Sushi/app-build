// Live conversation with Gemini, the pure part (no React Native), so scripts/selfcheck.ts can test it: the messages of the Live API
// (BidiGenerateContent over a WebSocket) and sound to and from base64. Rules: docs/research/08-assistant.md.

/** Tried in this order: Google lists Live 1 with a free quota in one place and as paid only in another, so the older one stands by. */
export const LIVE_MODELS = ['gemini-live-1', 'gemini-4-live'] as const;
export type LiveModel = (typeof LIVE_MODELS)[number];

/** Voices to pick from, with Google's own one-word description. */
export const LIVE_VOICES = { Charon: 'informative', Kore: 'firm', Puck: 'upbeat', Aoede: 'breezy', Leda: 'youthful', Orus: 'steady' } as const;
export type LiveVoice = keyof typeof LIVE_VOICES;

export const LIVE_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
export const SPEAKER_RATE = 24000; // what the Live API sends back
export const MIC_RATE = 16000; // what it wants to hear

// ---------- messages to Gemini ----------

export type LiveTool = { name: string; description: string; parameters?: object };
export type LiveSetup = { model: LiveModel; voice: LiveVoice; instructions: string; tools: LiveTool[]; words: string[]; resume: string | null };

/** The first message. `resume` continues an earlier connection of the same conversation. */
export const setupMessage = ({ model, voice, instructions, tools, words, resume }: LiveSetup) => ({
  setup: {
    model: `models/${model}`,
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    systemInstruction: { parts: [{ text: instructions }] },
    // Live 1 can wait for a tool's answer before it talks on. The stand-in gets the plainest setup, so an option it doesn't know can't refuse it
    tools: [{ functionDeclarations: model === 'gemini-live-1' ? tools.map((t) => ({ ...t, behavior: 'BLOCKING' })) : tools }],
    inputAudioTranscription: model === 'gemini-live-1' ? { customVocabulary: words } : {},
    outputAudioTranscription: {},
    sessionResumption: resume ? { handle: resume } : {},
    contextWindowCompression: { slidingWindow: {} },
  },
});
export const audioMessage = (data: string, rate: number) => ({ realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${Math.round(rate)}` } } });
export const textMessage = (text: string) => ({ realtimeInput: { text } });
export type ToolCall = { id: string; name: string; args: Record<string, unknown> };
export const toolMessage = (call: ToolCall, result: string) => ({ toolResponse: { functionResponses: [{ id: call.id, name: call.name, response: { result } }] } });

// ---------- messages from Gemini ----------

export type LiveEvent =
  | { type: 'ready' }
  | { type: 'audio'; data: string }
  | { type: 'heard'; text: string } // the user's words
  | { type: 'said'; text: string } // Jarvis' words
  | { type: 'interrupted' }
  | { type: 'turn-done' }
  | { type: 'tool'; call: ToolCall }
  | { type: 'tool-cancelled'; ids: string[] }
  | { type: 'resume'; handle: string }
  | { type: 'closing' };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textOf = (v: unknown) => obj(v).text;

/** One message can carry several things at once, so it becomes a list. Whatever isn't understood is skipped. */
export function readLive(raw: string): LiveEvent[] {
  let msg: Json;
  try {
    msg = obj(JSON.parse(raw));
  } catch {
    return [];
  }
  const out: LiveEvent[] = [];
  if (msg.setupComplete) out.push({ type: 'ready' });
  const c = obj(msg.serverContent);
  if (c.interrupted) out.push({ type: 'interrupted' }); // first: it ends the turn before the words that caused it
  const heard = textOf(c.inputTranscription);
  if (typeof heard === 'string' && heard) out.push({ type: 'heard', text: heard });
  for (const p of list(obj(c.modelTurn).parts)) {
    const { data, mimeType } = obj(obj(p).inlineData);
    if (typeof data === 'string' && String(mimeType).startsWith('audio/')) out.push({ type: 'audio', data });
  }
  const said = textOf(c.outputTranscription);
  if (typeof said === 'string' && said) out.push({ type: 'said', text: said });
  if (c.turnComplete) out.push({ type: 'turn-done' });
  for (const f of list(obj(msg.toolCall).functionCalls)) {
    const { id, name, args } = obj(f);
    if (typeof name === 'string') out.push({ type: 'tool', call: { id: String(id ?? ''), name, args: obj(args) } });
  }
  const gone = list(obj(msg.toolCallCancellation).ids).map(String);
  if (gone.length) out.push({ type: 'tool-cancelled', ids: gone });
  const update = obj(msg.sessionResumptionUpdate);
  if (update.resumable && typeof update.newHandle === 'string') out.push({ type: 'resume', handle: update.newHandle });
  if (msg.goAway) out.push({ type: 'closing' });
  return out;
}

/** Why the connection ended, from the close message or the failed handshake. */
export function closeReason(code: number | undefined, reason: string): 'bad-key' | 'limit' | 'offline' | 'model' | 'other' {
  const s = reason.toLowerCase();
  if (/api.?key|unauthenticated|\b401\b/.test(s)) return 'bad-key';
  if (/quota|exhausted|rate.?limit|billing|too many|\b429\b/.test(s)) return 'limit';
  if (/not found|not supported|permission|not available|unsupported|\b40[034]\b/.test(s) || code === 1007 || code === 1008) return 'model';
  return code == null || code === 1006 ? 'offline' : 'other'; // 1006 = it broke without a goodbye
}

// ---------- sound ----------

const CHUNK = 8192; // String.fromCharCode takes only so many arguments

/** Microphone samples (−1…1) as base64 16-bit PCM, little-endian. */
export function toPcm(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  let s = '';
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(s);
}

/** Base64 16-bit PCM as samples to play. */
export function fromPcm(data: string): Float32Array<ArrayBuffer> {
  const s = atob(data);
  const out = new Float32Array(s.length >> 1);
  for (let i = 0; i < out.length; i++) {
    const v = s.charCodeAt(i * 2) | (s.charCodeAt(i * 2 + 1) << 8);
    out[i] = (v > 32767 ? v - 65536 : v) / 32768;
  }
  return out;
}

/** Loudness of a chunk for the dot band, 0–1: normal speech fills about half. */
export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return samples.length ? Math.min(1, Math.sqrt(sum / samples.length) * 6) : 0;
}
