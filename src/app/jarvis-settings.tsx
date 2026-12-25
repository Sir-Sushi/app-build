import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { router } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { getBriefingSettings, setBriefingSettings, type BriefingSettings } from '@/assistant/briefing';
import { canTalkLive } from '@/assistant/live-audio';
import { getShares, lastSent, setShares } from '@/assistant/store';
import { canListen, getVoice, hush, setVoice, speak, voicesFor, type VoiceSettings } from '@/assistant/voice';
import { PickerRow, Row, Section, SwitchRow } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { SHARES, type BriefingKind, type Lang, type Share, type VoiceInfo } from '@/lib/assistant';
import { fmtTime } from '@/lib/dates';
import { LIVE_VOICES, type LiveVoice } from '@/lib/live';
import { paper, space, type } from '@/lib/theme';

const SHARE_LABEL: Record<Share, string> = { plan: 'Calendar and tasks', school: 'School', food: 'Food and water', gym: 'Workouts', body: 'Body weight', mail: 'Important mail' };
const SAMPLE: Record<Lang, string> = { en: 'Good morning. Maths first, then chest at five.', de: 'Guten Morgen. Erst Mathe, dann Brust um fünf.' };
const AUTO = 'auto';

const toDate = (hm: string) => new Date(new Date().setHours(Number(hm.slice(0, 2)), Number(hm.slice(3, 5)), 0, 0));

/** How Jarvis sounds, when it briefs, and what it may send to Google, with the last message it sent word for word. */
export default function JarvisSettings() {
  const db = useSQLiteContext();
  const [voice, setVoiceState] = useState<VoiceSettings | null>(null);
  const [brief, setBrief] = useState<BriefingSettings | null>(null);
  const [shares, setSharesState] = useState<readonly Share[]>([]);
  const [sent, setSent] = useState<{ at: string; sent: string } | null>(null);
  const [choices, setChoices] = useState<Record<Lang, VoiceInfo[]>>({ en: [], de: [] });

  useEffect(() => {
    Promise.all([getVoice(db), getBriefingSettings(db), getShares(db), lastSent(db), voicesFor('en'), voicesFor('de')]).then(([v, b, s, l, en, de]) => {
      setSharesState(s);
      setSent(l);
      setChoices({ en, de });
      setBrief(b);
      setVoiceState(v);
    });
    return hush;
  }, [db]);

  const changeVoice = async (v: Partial<VoiceSettings>) => {
    setVoiceState((old) => old && { ...old, ...v });
    await setVoice(db, v);
  };
  const pickVoice = async (lang: Lang, id: string) => {
    const next = { ...voice!, lang, voice: { ...voice!.voice, [lang]: id === AUTO ? undefined : id } };
    await changeVoice({ voice: next.voice });
    speak(SAMPLE[lang], next, () => {}); // hear it at once
  };
  const changeBrief = (b: Partial<BriefingSettings>) => {
    const next = { ...brief!, ...b };
    setBrief(next);
    setBriefingSettings(db, next);
  };
  const live = canTalkLive && !!voice?.live && voice.aloud;
  const share = (s: Share, on: boolean) => {
    const next = SHARES.filter((x) => (x === s ? on : shares.includes(x)));
    setSharesState(next);
    setShares(db, next);
  };

  return (
    <>
      <Stack.Screen options={{ headerRight: () => <HeaderButton label="Done" filled onPress={() => router.back()} /> }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: paper.body }} contentContainerStyle={{ padding: space.l, gap: space.xl, paddingBottom: space.xxl }}>
        {voice && brief ? (
          <>
            <View style={{ gap: space.s }}>
              <Section title="Voice">
                {canListen ? <SwitchRow label="Say “Jarvis” to start" value={voice.wake} onChange={(wake) => changeVoice({ wake })} /> : null}
                <SwitchRow label="Read answers out loud" value={voice.aloud} onChange={(aloud) => changeVoice({ aloud })} />
                {canTalkLive && voice.aloud ? (
                  <>
                    <SwitchRow label="Live conversation" value={voice.live} onChange={(live) => changeVoice({ live })} />
                    {voice.live ? <PickerRow label="Jarvis’ voice" value={voice.liveVoice} options={(Object.keys(LIVE_VOICES) as LiveVoice[]).map((x) => ({ value: x, label: `${x} (${LIVE_VOICES[x]})` }))} onChange={(liveVoice) => changeVoice({ liveVoice })} /> : null}
                  </>
                ) : null}
                <SwitchRow label="Listen as soon as it opens" value={voice.listenOnOpen} onChange={(listenOnOpen) => changeVoice({ listenOnOpen })} last={!choices.en.length && !choices.de.length} />
                {(['en', 'de'] as const).map((l) =>
                  choices[l].length ? (
                    <PickerRow
                      key={l}
                      label={`${live ? 'Backup voice' : 'Voice'}, ${l === 'en' ? 'English' : 'German'}`}
                      value={voice.voice[l] ?? AUTO}
                      options={[{ value: AUTO, label: 'Best available' }, ...choices[l].map((v) => ({ value: v.identifier, label: `${v.name} (${v.language.slice(3)}${/premium/i.test(v.identifier) ? ', premium' : v.quality === 'Enhanced' ? ', enhanced' : ''})` }))]}
                      onChange={(id) => pickVoice(l, id)}
                      last={l === 'de' || !choices.de.length}
                    />
                  ) : null,
                )}
              </Section>
              <Text style={{ ...type.small, paddingHorizontal: space.l }}>{voice.wake && canListen ? 'His name works while the app is open. The phone listens for it by itself, so the orange microphone dot stays on and the battery drains a little faster; nothing it hears is kept or sent unless you say the name. ' : ''}{live ? 'In a live conversation you talk freely and can interrupt. The microphone closes after 45 seconds of silence. Without a connection, or when Google’s free quota is used up, the backup voice takes over. ' : ''}Typed questions are always answered silently. For a more natural {live ? 'backup ' : ''}voice, download one under Settings → Accessibility → Spoken Content → Voices.</Text>
            </View>

            <View style={{ gap: space.s }}>
              <Section title="Briefings">
                <SwitchRow label="Morning and evening briefing" value={brief.on} onChange={(on) => changeBrief({ on })} last={!brief.on} />
                {brief.on
                  ? (['morning', 'evening'] as BriefingKind[]).map((k) => (
                      <Row key={k} label={k === 'morning' ? 'Morning' : 'Evening'} last={k === 'evening'}>
                        <DateTimePicker value={toDate(brief[k])} mode="time" display="compact" onChange={(_, d) => d && changeBrief({ [k]: d.toTimeString().slice(0, 5) })} />
                      </Row>
                    ))
                  : null}
              </Section>
              <Text style={{ ...type.small, paddingHorizontal: space.l }}>Made when you open the app after that time. A notification reminds you.</Text>
            </View>

            <View style={{ gap: space.s }}>
              <Section title="What Jarvis may send to Google">
                {SHARES.map((s, i) => (
                  <SwitchRow key={s} label={SHARE_LABEL[s]} value={shares.includes(s)} onChange={(on) => share(s, on)} last={i === SHARES.length - 1} />
                ))}
              </Section>
              <Text style={{ ...type.small, paddingHorizontal: space.l }}>Sent with each question that needs the AI. Of a mail only the sender, the subject and a one-line reason. {live ? 'In a live conversation the sound of your voice goes to Google too, as long as it is open. Switch it off above to keep your voice on the phone.' : 'Your voice stays on the phone.'}</Text>
            </View>

            <View style={{ gap: space.s }}>
              <Section title={sent ? `Last sent · ${fmtTime(new Date(sent.at))}` : 'Last sent'}>
                <Text selectable style={{ ...type.small, color: paper.ink, padding: space.l }}>
                  {sent?.sent ?? 'Nothing has been sent yet.'}
                </Text>
              </Section>
            </View>
          </>
        ) : null}
      </ScrollView>
    </>
  );
}
