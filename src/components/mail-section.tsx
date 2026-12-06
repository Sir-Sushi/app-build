import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { SectionHead } from '@/components/section-head';
import { acceptMailTask, getGmailStatus, hideMail, importantMail, mailUrl, onGmailSynced, type GmailStatus, type Mail } from '@/gmail';
import { fmtAgo, fmtShortDay } from '@/lib/dates';
import { orange, paper, radius, space, type } from '@/lib/theme';

/**
 * Important email from the last 7 days (DESIGN.md, Mail section): sender and age, subject, the AI's one-line reason,
 * and its suggested task as a "+ Task" key. Tap opens the email in Gmail; the cross hides it. Hidden until Gmail is linked.
 */
export function MailSection() {
  const db = useSQLiteContext();
  const [mail, setMail] = useState<Mail[]>([]);
  const [status, setStatus] = useState<GmailStatus | null>(null);
  const load = useCallback(() => {
    importantMail(db).then(setMail);
    getGmailStatus(db).then(setStatus);
  }, [db]);
  useFocusEffect(load);
  useEffect(() => onGmailSynced(load), [load]);

  if (!status && !mail.length) return null; // Gmail not linked yet

  const accept = async (m: Mail) => {
    await acceptMailTask(db, m);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    load();
  };
  const hide = async (m: Mail) => {
    await hideMail(db, m.id);
    Haptics.selectionAsync();
    load();
  };

  return (
    <>
      <SectionHead
        title="Mail"
        right={
          <Pressable onPress={() => router.push('/gmail')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Gmail settings and last sync">
            <Text style={{ ...type.caps, color: status?.error ? orange.bottom : paper.mute }}>{status?.error ? 'Sync failed ›' : `${mail.length} important`}</Text>
          </Pressable>
        }
      />
      {mail.length ? (
        <Glass style={{ marginHorizontal: space.l, borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden' }}>
          {mail.map((m, i) => (
            <MailRow key={m.id} mail={m} last={i === mail.length - 1} onAccept={() => accept(m)} onHide={() => hide(m)} />
          ))}
        </Glass>
      ) : (
        <Text style={{ ...type.small, paddingHorizontal: space.l }}>
          {status?.error ? status.error : 'Nothing important in the last 7 days. New mail is checked each time the app opens.'}
        </Text>
      )}
    </>
  );
}

function MailRow({ mail: m, last, onAccept, onHide }: { mail: Mail; last: boolean; onAccept: () => void; onHide: () => void }) {
  const due = m.task_due ? fmtShortDay(new Date(`${m.task_due}T12:00`)) : null;
  return (
    <View style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: paper.hair }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <Pressable
          onPress={() => Linking.openURL(mailUrl(m.id))}
          accessibilityRole="link"
          accessibilityLabel={`${m.subject}, from ${m.sender}, ${fmtAgo(new Date(m.received))}. ${m.reason ?? ''}`}
          accessibilityHint="Opens the email in Gmail"
          style={({ pressed }) => ({ flex: 1, gap: 2, paddingLeft: space.m, paddingVertical: space.m, backgroundColor: pressed ? 'rgba(0,0,0,0.04)' : 'transparent' })}
        >
          <Text numberOfLines={1} style={type.caps}>
            {m.sender} · {fmtAgo(new Date(m.received))}
          </Text>
          <Text numberOfLines={1} style={type.item}>
            {m.subject}
          </Text>
          {m.reason ? <Text style={{ ...type.small, color: paper.ink }}>{m.reason}</Text> : null}
        </Pressable>
        <Pressable
          onPress={onHide}
          accessibilityRole="button"
          accessibilityLabel={`Hide: ${m.subject}`}
          style={({ pressed }) => ({ width: 44, height: 44, marginTop: space.xs, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}
        >
          <SymbolView name="xmark" size={13} weight="semibold" tintColor={paper.mute} />
        </Pressable>
      </View>
      {m.task_title ? (
        <Pressable
          onPress={onAccept}
          accessibilityRole="button"
          accessibilityLabel={`Add task: ${m.task_title}${due ? `, due ${due}` : ''}`}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            minHeight: 44,
            marginHorizontal: space.m,
            marginBottom: space.m,
            paddingHorizontal: space.m,
            borderRadius: radius.s,
            borderCurve: 'continuous',
            backgroundColor: pressed ? orange.soft : paper.key,
            borderWidth: 1,
            borderColor: paper.keyEdge,
          })}
        >
          <SymbolView name="plus.circle.fill" size={17} tintColor={orange.base} />
          <Text numberOfLines={1} style={{ ...type.body, flex: 1 }}>
            {m.task_title}
          </Text>
          {due ? <Text style={type.caps}>{due}</Text> : null}
        </Pressable>
      ) : null}
    </View>
  );
}
