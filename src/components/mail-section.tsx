import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Glass } from '@/components/glass';
import { SectionHead } from '@/components/section-head';
import { acceptMailTask, getGmailStatus, hideMail, importantMail, mailUrl, onGmailSynced, type GmailStatus, type Mail } from '@/gmail';
import { fmtAgo } from '@/lib/dates';
import { deleteWithUndo, onDeleteCommitted, useUndo } from '@/lib/undo';
import { orange, paper, radius, space, type } from '@/lib/theme';

/**
 * Important email from the last 7 days (DESIGN.md, Mail section): sender and age, subject, the AI's one-line reason,
 * and its suggested task as a "+ Task" key. Tap opens the email in Gmail; the cross hides it. Hide and + Task wait behind the
 * Undo toast before they happen. Hidden until Gmail is linked.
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
  useEffect(() => onDeleteCommitted(load), [load]);
  const { hidden } = useUndo();

  if (!status && !mail.length) return null; // Gmail not linked yet
  const shown = mail.filter((m) => !hidden.has(`mail:${m.id}`));

  const accept = (m: Mail) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    deleteWithUndo(`mail:${m.id}`, m.task_title ?? m.subject, () => acceptMailTask(db, m), 'Added to Tasks');
  };
  const hide = (m: Mail) => {
    Haptics.selectionAsync();
    deleteWithUndo(`mail:${m.id}`, m.subject, () => hideMail(db, m.id), 'Hidden');
  };

  return (
    <>
      <SectionHead
        title="Mail"
        right={
          <Pressable onPress={() => router.push('/gmail')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Gmail settings and last sync">
            <Text style={{ ...type.caps, color: status?.error ? orange.bottom : paper.mute }}>{status?.error ? 'Sync failed ›' : `${shown.length} important`}</Text>
          </Pressable>
        }
      />
      {shown.length ? (
        <Glass style={{ marginHorizontal: space.l, borderRadius: radius.l, borderCurve: 'continuous', overflow: 'hidden' }}>
          {shown.map((m, i) => (
            <MailRow key={m.id} mail={m} last={i === shown.length - 1} onAccept={() => accept(m)} onHide={() => hide(m)} />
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
  // "Fri 11 Dec", day before month like the rest of the app (en-GB, as on the Food tab)
  const due = m.task_due ? new Date(`${m.task_due}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : null;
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
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Text numberOfLines={1} style={{ ...type.item, flexShrink: 1 }}>
              {m.subject}
            </Text>
            <SymbolView name="arrow.up.right" size={11} weight="semibold" tintColor={paper.mute} />
          </View>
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
