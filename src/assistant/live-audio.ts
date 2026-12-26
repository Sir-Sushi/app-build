// The sound of a live conversation: microphone and speaker at once. Apple's voice processing takes Jarvis' own voice out of the
// microphone, so he can be interrupted without hearing himself. It plays with the silent switch on, like a call.
import { fromPcm, loudness, MIC_RATE, SPEAKER_RATE, toPcm } from '@/lib/live';

// shortcut: guarded like the speech modules in voice.ts, so an older dev build still runs with the simple voice.
let Audio: typeof import('react-native-audio-api') | null = null;
let Awake: typeof import('expo-keep-awake') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Awake = require('expo-keep-awake');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Audio = require('react-native-audio-api');
} catch {}

export const canTalkLive = !!Audio;
const AWAKE = 'jarvis-live';

type Handlers = {
  onSound: (pcm: string, rate: number) => void;
  onLevel: (level: number) => void;
  /** Everything queued so far has been played. */
  onQuiet: () => void;
  /** A phone call or another app took the sound, or the microphone failed. */
  onLost: () => void;
};
export type LiveAudio = {
  play: (pcm: string) => void;
  /** Stops what is being played at once. */
  hush: () => void;
  close: () => Promise<void>;
};

/** Asks for the microphone if needed. False = the user said no. */
export async function allowMic(): Promise<boolean> {
  if (!Audio) return false;
  return (await Audio.AudioManager.requestRecordingPermissions()) === 'Granted';
}

let closing: Promise<void> = Promise.resolve(); // a conversation that still lets go of the sound

/** The sound settings for waiting for Jarvis' name: other apps' music plays on, and vibrations stay on while the microphone is open. */
export const liveSound = Audio && (async () => {
  await closing; // else its last step would switch this off again
  Audio?.AudioManager.setSystemOptions({ ios: { category: 'playAndRecord', mode: 'default', options: ['mixWithOthers', 'defaultToSpeaker', 'allowBluetoothA2DP', 'allowAirPlay'], allowHaptics: true, notifyOthersOnDeactivation: true } });
  await Audio?.AudioManager.setAudioSessionActivity(true);
});

/** Gives the sound back to the other apps: music that was stopped or turned down for Jarvis plays on. */
export const quietSound = async () => Audio?.AudioManager.setAudioSessionActivity(false).catch(() => {});

export async function openLiveAudio(on: Handlers): Promise<LiveAudio> {
  if (!Audio) throw new Error('This build has no live sound.');
  const { AudioContext, AudioManager, AudioRecorder } = Audio;
  await closing;
  // duckOthers: music gets quieter for the conversation. Without it iOS would stop it, and not every music app starts again by itself.
  AudioManager.setSystemOptions({
    ios: { category: 'playAndRecord', mode: 'voiceChat', options: ['duckOthers', 'defaultToSpeaker', 'allowBluetoothHFP'], allowHaptics: true, notifyOthersOnDeactivation: true },
  });
  await AudioManager.setAudioSessionActivity(true);

  const recorder = new AudioRecorder({ iosVoiceProcessing: true, androidInputPreset: 'voiceCommunication' });
  const speaker = new AudioContext({ sampleRate: SPEAKER_RATE });
  const queue = speaker.createBufferQueueSource();
  AudioManager.observeAudioInterruptions(true);
  const interruption = AudioManager.addSystemEventListener('interruption', (e) => e.type === 'began' && on.onLost());

  Awake?.activateKeepAwakeAsync(AWAKE).catch(() => {}); // a locked screen would end the conversation

  let closed = false;
  const close = () => {
    if (!closed) closing = letGo();
    return closing;
  };
  const letGo = async () => {
    closed = true;
    Awake?.deactivateKeepAwake(AWAKE).catch(() => {});
    interruption.remove();
    recorder.clearOnAudioReady();
    recorder.clearOnError();
    queue.onbufferended = null;
    // each step on its own: whatever fails, the microphone and the session must still be let go
    await recorder.stop().catch(() => {});
    await speaker.close().catch(() => {});
    AudioManager.observeAudioInterruptions(false);
    await quietSound();
  };

  try {
    recorder.onError(() => on.onLost());
    recorder.onAudioReady({ sampleRate: MIC_RATE, bufferLength: MIC_RATE / 10, channelCount: 1 }, ({ buffer }) => {
      const samples = buffer.getChannelData(0);
      on.onLevel(loudness(samples));
      on.onSound(toPcm(samples), buffer.sampleRate);
    });
    const started = await recorder.start(); // first: switching voice processing on restarts the sound engine
    if (started.status === 'error') throw new Error(started.message);
    queue.connect(speaker.destination);
    queue.onbufferended = (e) => e.isLastBufferInQueue && on.onQuiet();
    queue.start();
    await speaker.resume();
  } catch (e) {
    await close();
    throw e;
  }

  return {
    play: (pcm) => {
      const samples = fromPcm(pcm);
      if (closed || !samples.length) return;
      const buffer = speaker.createBuffer(1, samples.length, SPEAKER_RATE);
      buffer.copyToChannel(samples, 0);
      queue.enqueueBuffer(buffer);
    },
    hush: () => {
      if (!closed) queue.clearBuffers();
    },
    close,
  };
}
