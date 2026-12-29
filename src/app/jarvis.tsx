import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Linking, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUnreadBriefing } from '@/assistant/briefing';
import type { Here } from '@/assistant/context';
import { useJarvis, type Trouble } from '@/assistant/use-jarvis';
import { getVoice, micAllowed, type Listening } from '@/assistant/voice';
import { setSheet } from '@/assistant/wake';
import { DotBand } from '@/components/dot-band';
import { Led } from '@/components/led';
import { setAiKey } from '@/food';
import type { Action, Lang } from '@/lib/assistant';
import { font, keys, keyText, paper, radius, space, type, type KeyTone } from '@/lib/theme';
import { undo, useUndo } from '@/lib/undo';

const HOLD_MS = 350; // longer than this is holding to talk; shorter is a tap

const ASK: Record<Lang, string[]> = {
  en: ['What’s left today?', 'What should I eat to hit my protein?', 'Log a glass of water'],
  de: ['Was steht heute noch an?', 'Was soll ich essen, um mein Protein zu schaffen?', 'Trage ein Glas Wasser ein'],
};

/** The confirm key says what it does. */
const CONFIRM: Record<Action['tool'], string> = {
  add_task: 'Add it',
  complete_task: 'Complete it',
  move_task: 'Move it',
  delete_task: 'Delete it',
  move_event: 'Move it',
  log_water: 'Log it',
  log_food: 'Log it',
  quick_food: 'Log it',
  confirm_meal: 'I ate it',
  log_weight: 'Log it',
  edit_task: 'Change it',
  plan_workout: 'Plan it',
  replan: 'Replan it',
  keep_free: 'Keep it free',
  use_again: 'Use it again',
  gym_rules: 'Change it',
  day_hours: 'Change it',
  study_sessions: 'Plan it',
  start_workout: 'Start it',
};

const TROUBLE: Partial<Record<Trouble, string>> = {
  offline: 'No connection',
  timeout: 'No answer',
  limit: 'Limit reached',
  'no-key': 'Key missing',
  'bad-key': 'Key not accepted',
  denied: 'Microphone off',
  language: 'Language missing',
  'no-build': 'Typing only',
  silence: 'Nothing heard',
};

/** Jarvis: a black glass display over the current screen. One answer at a time; the past is under the clock key. */
export default function Jarvis() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const p = useLocalSearchParams<{ screen?: string; date?: string; meal?: string; exerciseId?: string; taskId?: string; workoutId?: string; brief?: string; talk?: string; say?: string }>();
  const here: Here | null = p.screen ? { screen: p.screen, date: p.date, meal: p.meal, exerciseId: p.exerciseId, taskId: p.taskId ? Number(p.taskId) : undefined, workoutId: p.workoutId ? Number(p.workoutId) : undefined } : null;
  const j = useJarvis(here);
  const { phase, view, voice } = j;
  const { toast } = useUndo();
  const waiting = useUnreadBriefing();
  const [typing, setTyping] = useState(!j.canListen);
  const [draft, setDraft] = useState('');
  const scroll = useRef<ScrollViewInstance>(null);
  const pressed = useRef<{ at: number; ears: Pick<Listening, 'auto' | 'stop'> } | null>(null);
  const lang = voice?.lang ?? 'en';

  const { reloadVoice } = j;
  useFocusEffect(
    useCallback(() => {
      reloadVoice(); // the settings screen may have changed it
    }, [reloadVoice]),
  );

  // How it opens: by his name or the Action button, talking; with the briefing that was asked for or is waiting, else listening, else quietly.
  const open = useRef(async (asked?: string, talk?: string, say?: string) => {
    if (talk) {
      setTyping(false);
      return say ? j.send(say, true) : j.talk(await getVoice(db)).auto();
    }
    const kind = asked === 'morning' || asked === 'evening' ? asked : waiting;
    if (kind) return j.brief(kind);
    const [v, mic, screenReader] = await Promise.all([getVoice(db), micAllowed(), AccessibilityInfo.isScreenReaderEnabled()]);
    if (v.listenOnOpen && mic && !screenReader) j.talk(v).auto();
  });
  const { brief, talk, say } = p;
  useEffect(() => {
    open.current(brief, talk, say);
  }, [brief, talk, say]);

  const busy = phase !== 'idle' || typing;
  useFocusEffect(
    useCallback(() => {
      setSheet(busy ? 'busy' : 'free');
      return () => setSheet('busy'); // the settings or the conversation are on top
    }, [busy]),
  );
  useEffect(() => () => setSheet('closed'), []);

  const more = view.proposal && view.proposal.previews.length > 1;
  useEffect(() => {
    if (more) scroll.current?.flashScrollIndicators(); // there may be more changes below
  }, [more]);

  const toggleTyping = () => {
    j.stop();
    setTyping(!typing);
  };
  const submit = () => {
    j.send(draft, false); // typed in class or a library: the answer stays silent
    setDraft('');
  };
  const pressIn = () => {
    if (phase !== 'idle') {
      pressed.current = null;
      if (j.isLive && phase === 'speaking') return j.interrupt(); // cut in; the microphone stays open
      return phase === 'listening' ? j.finish() : j.stop();
    }
    setTyping(false);
    pressed.current = { at: Date.now(), ears: j.talk() };
  };
  const pressOut = () => {
    const t = pressed.current;
    pressed.current = null;
    if (!t) return;
    if (Date.now() - t.at > HOLD_MS) t.ears.stop();
    else t.ears.auto();
  };

  const askKey = () =>
    Alert.prompt(
      'Gemini API key',
      'Free from aistudio.google.com. Stored on this phone only.',
      async (k) => {
        if (!k?.trim()) return;
        await setAiKey(db, k.trim());
        j.retry();
      },
      'secure-text',
    );
  const fix: { label: string; onPress: () => void } | null = !view.trouble || phase !== 'idle'
    ? null
    : view.trouble === 'no-key' || view.trouble === 'bad-key'
      ? { label: view.trouble === 'no-key' ? 'Add key' : 'Change key', onPress: askKey }
      : view.trouble === 'denied'
        ? { label: 'Open Settings', onPress: () => Linking.openSettings() }
        : view.trouble === 'language' || view.trouble === 'no-build'
          ? { label: 'Type instead', onPress: () => setTyping(true) }
          : { label: 'Try again', onPress: j.retry };

  // in a live conversation the changes stay up while the microphone waits for the yes
  const proposal = !j.isLive && (phase === 'listening' || phase === 'thinking') ? null : view.proposal;
  const changes = proposal?.previews ?? (j.isLive || phase === 'idle' || phase === 'speaking' ? view.done : null) ?? [];
  const status = phase === 'connecting' ? 'Connecting' : proposal && phase !== 'thinking' ? 'Your OK' : phase === 'listening' ? 'Listening' : phase === 'thinking' ? 'Thinking' : phase === 'speaking' ? 'Speaking' : view.trouble ? (TROUBLE[view.trouble] ?? 'Didn’t work') : view.done ? 'Done' : 'Ready';
  const blank = (phase === 'idle' || (j.isLive && phase === 'listening')) && !view.said && !view.answer;

  // collapsable={false} keeps this a real native view. Without it React Native lifts the children out into the sheet itself, and
  // react-native-screens stretches a ScrollView it finds there over the whole sheet, on top of the status row and the dots.
  return (
    <View collapsable={false} style={{ flex: 1, backgroundColor: paper.displayFace, paddingBottom: insets.bottom + space.s }} onAccessibilityEscape={() => router.back()}>
      {/* the glass: light from above, as on every display */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 96, backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 100%)' }} />
      <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, marginTop: space.s, backgroundColor: paper.displayMute }} />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.l + space.xs, paddingRight: space.s }}>
        <View accessible accessibilityRole="header" accessibilityLabel={`Jarvis. ${status}`} accessibilityLiveRegion="polite" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <Led on={phase !== 'idle' || !!proposal} off={paper.displayTrack} />
          <Text numberOfLines={1} style={{ ...type.caps, color: paper.displayText, flexShrink: 1 }}>
            {status}
          </Text>
        </View>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync();
            j.setLang(lang === 'en' ? 'de' : 'en');
          }}
          accessibilityRole="button"
          accessibilityLabel={`Language: ${lang === 'en' ? 'English' : 'German'}`}
          accessibilityHint={`Switches to ${lang === 'en' ? 'German' : 'English'}`}
          style={({ pressed: down }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: down ? 0.6 : 1 })}
        >
          <Text style={{ fontFamily: font.capsBold, fontSize: 14, color: paper.displayText }}>{lang.toUpperCase()}</Text>
        </Pressable>
        <Quiet icon="clock.arrow.circlepath" label="Conversation" onPress={() => router.push('/jarvis-history')} />
        <Quiet icon="slider.horizontal.3" label="Jarvis settings" onPress={() => router.push('/jarvis-settings')} />
      </View>

      {/* the field sits where the band was, near the top, so the keyboard never covers it */}
      {typing || changes.length < 2 ? ( // several changes need the room: you confirm what you can see
        <View style={{ paddingHorizontal: space.l + space.xs, paddingVertical: space.s, minHeight: 84, justifyContent: 'center' }}>
          {typing ? (
            <TextInput
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={submit}
              autoFocus
              keyboardAppearance="dark"
              returnKeyType="send"
              enablesReturnKeyAutomatically
              submitBehavior="submit"
              maxLength={500}
              placeholder={lang === 'en' ? 'Ask or tell Jarvis…' : 'Frag Jarvis…'}
              placeholderTextColor={paper.displayMute}
              accessibilityLabel="Message to Jarvis"
              style={{ fontFamily: font.medium, fontSize: 17, color: paper.displayText, minHeight: 48, paddingHorizontal: space.l, borderRadius: radius.m, borderWidth: 1, borderColor: paper.displayMute }}
            />
          ) : (
            <DotBand phase={phase} level={j.level} />
          )}
        </View>
      ) : null}

      <ScrollView ref={scroll} indicatorStyle="white" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: space.l + space.xs, paddingBottom: space.l, gap: space.s }} keyboardShouldPersistTaps="handled">
        {j.note && !typing ? <Text style={{ ...type.small, color: keyText.black.sub }}>{j.note}</Text> : null}
        {view.said ? (
          <Text style={phase === 'listening' && !view.answer ? SAY : { ...type.body, color: keyText.black.sub }}>{view.said}</Text>
        ) : null}
        {view.answer && (j.isLive || phase !== 'listening') ? (
          <Text selectable style={view.answer.length > 180 ? { ...SAY, fontSize: 18, lineHeight: 25 } : SAY}>
            {view.answer}
          </Text>
        ) : null}
        {changes.length ? (
          <View style={{ borderWidth: 1, borderColor: paper.displayMute, borderRadius: radius.m, borderCurve: 'continuous', paddingHorizontal: space.m, marginTop: space.xs }}>
            {changes.map((x, i) => (
              <View key={i} accessible style={{ paddingVertical: changes.length > 1 ? space.s : space.m, gap: 2, borderTopWidth: i ? 1 : 0, borderTopColor: paper.displayTrack }}>
                <Text style={{ ...type.section, color: paper.displayText }}>{x.title}</Text>
                <Text style={{ ...type.body, color: keyText.black.sub }}>{x.detail}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {blank ? (
          <>
            <Text style={SAY}>{lang === 'en' ? 'Ask me about your day.' : 'Frag mich nach deinem Tag.'}</Text>
            {ASK[lang].map((q) => (
              <Pressable
                key={q}
                onPress={() => j.send(q, !typing)}
                accessibilityRole="button"
                style={({ pressed: down }) => ({ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.m, borderBottomWidth: 1, borderBottomColor: paper.displayTrack, opacity: down ? 0.6 : 1 })}
              >
                <Text style={{ ...type.body, flex: 1, color: paper.displayText, paddingVertical: space.s }}>{q}</Text>
                <SymbolView name="arrow.up.right" size={13} weight="semibold" tintColor={paper.displayMute} />
              </Pressable>
            ))}
          </>
        ) : null}
      </ScrollView>

      {/* the choice stays in reach below a long answer */}
      {proposal ? (
        <Choice>
          <Key tone="black" label="Not now" onPress={j.decline} />
          <Key tone="orange" label={proposal.actions.length > 1 ? `Do all ${proposal.actions.length}` : CONFIRM[proposal.actions[0].tool]} onPress={() => j.confirm(!typing)} />
        </Choice>
      ) : view.done && toast ? (
        <Choice>
          <Key
            tone="black"
            label="Undo"
            onPress={() => {
              j.stop();
              undo();
              router.back();
            }}
          />
        </Choice>
      ) : view.show === 'sent' && phase !== 'thinking' ? (
        <Choice>
          <Key tone="black" label="Show it" onPress={() => router.push('/jarvis-settings')} />
        </Choice>
      ) : fix ? (
        <Choice>
          <Key tone="black" label={fix.label} onPress={fix.onPress} />
        </Choice>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.l + space.xs, paddingTop: space.s }}>
        <Round icon={typing ? 'waveform' : 'keyboard'} label={typing ? 'Hide the text field' : 'Type instead'} onPress={toggleTyping} />
        <Pressable
          onPressIn={pressIn}
          onPressOut={pressOut}
          accessibilityRole="button"
          accessibilityLabel={phase === 'idle' ? 'Talk' : j.isLive && phase === 'speaking' ? 'Interrupt' : j.isLive ? 'End conversation' : 'Stop'}
          accessibilityHint={phase === 'idle' ? 'Tap and speak, or hold while you speak' : undefined}
          style={({ pressed: down }) => ({ ...keys.orange, width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: down ? 2 : 0 }] })}
        >
          <SymbolView name={phase === 'idle' ? 'mic.fill' : 'stop.fill'} size={30} tintColor={keyText.orange.title} />
        </Pressable>
        <Round icon="xmark" label="Close Jarvis" onPress={() => router.back()} />
      </View>
    </View>
  );
}

const SAY = { fontFamily: font.title, fontSize: 22, lineHeight: 28, letterSpacing: -0.3, color: paper.displayText };

const Choice = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', gap: space.m, paddingHorizontal: space.l + space.xs, paddingVertical: space.s }}>{children}</View>;

function Key({ tone, label, onPress }: { tone: KeyTone; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({ ...keys[tone], flex: 1, minHeight: 50, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.s, transform: [{ translateY: pressed ? 2 : 0 }] })}
    >
      {/* 19 pt bold: white on the orange face passes AA as large text */}
      <Text style={{ fontFamily: font.bold, fontSize: 19, color: keyText[tone].title }}>{label}</Text>
    </Pressable>
  );
}

function Round({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ ...keys.black, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', transform: [{ translateY: pressed ? 2 : 0 }] })}
    >
      <SymbolView name={icon} size={19} weight="semibold" tintColor={keyText.black.title} />
    </Pressable>
  );
}

function Quiet({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <SymbolView name={icon} size={18} weight="medium" tintColor={paper.displayText} />
    </Pressable>
  );
}
