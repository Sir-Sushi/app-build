import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text } from 'react-native';
import { Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { fmtAgo, fmtTime } from '@/lib/dates';
import { getGmailStatus, gmailAvailable, gmailWeek, gmailSignedIn, gmailSignIn, gmailSignOut, syncGmail, type GmailStatus } from '@/gmail';
import { colors, paper, space } from '@/lib/theme';

/** Gmail sign-in and the last sync. Important mail shows on Today; suggested tasks go to Tasks when accepted. */
export default function Gmail() {
  const db = useSQLiteContext();
  const [email, setEmail] = useState<string | null>(null);
  const [status, setStatus] = useState<GmailStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [week, setWeek] = useState<{ seen: number; important: number } | null>(null);

  useEffect(() => {
    gmailSignedIn().then(setEmail);
    getGmailStatus(db).then(setStatus);
    gmailWeek(db).then(setWeek);
  }, [db, status]);

  const run = async (step: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await step();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setBusy(false);
    }
  };

  const sync = () =>
    run(async () => {
      setError(null);
      const s = await syncGmail(db);
      setStatus(s);
      Haptics.notificationAsync(s?.error ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
    });

  const signIn = () =>
    run(async () => {
      const e = await gmailSignIn();
      if (!e) return;
      setEmail(e);
      setError(null);
      setStatus(await syncGmail(db));
    });

  const signOut = () =>
    Alert.alert('Sign out of Gmail?', 'Mail already sorted and tasks you added stay. New mail stops coming in until you sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await gmailSignOut(db);
            setEmail(null);
            setStatus(null);
          }),
      },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Gmail',
          headerLeft: () => <HeaderButton label="Close" onPress={() => router.back()} />,
          headerRight: () => (busy ? <ActivityIndicator /> : email ? <HeaderButton label="Sync" filled onPress={sync} /> : null),
        }}
      />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={{ padding: space.l, gap: space.xl }}>
        <Section title="Account">
          {email ? (
            <Row label="Signed in" last>
              <Text style={{ fontSize: 16, color: colors.secondaryLabel }} numberOfLines={1}>
                {email}
              </Text>
            </Row>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="Sign in with Google" disabled={!gmailAvailable || busy} onPress={signIn} style={{ opacity: gmailAvailable ? 1 : 0.4 }}>
              <Row label="Sign in with Google" last>
                <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.tertiaryLabel} />
              </Row>
            </Pressable>
          )}
        </Section>
        <Text style={{ fontSize: 13, color: colors.secondaryLabel, paddingHorizontal: space.l }}>
          Read-only: the app never sends, deletes or marks mail. Each time the app opens it checks only mail that arrived since last time, skips what Gmail filed under Promotions, Social or Forums, and asks the AI about the rest once. Important emails show on Today with a suggested task. Google asks you to sign in again about once a week.
        </Text>
        {!gmailAvailable ? (
          <Text style={{ fontSize: 15, color: colors.danger, paddingHorizontal: space.l }}>
            This build can’t sign in to Google yet. Install the next dev build, then sign in here.
          </Text>
        ) : null}
        {error ? (
          <Text selectable style={{ fontSize: 15, color: colors.danger, paddingHorizontal: space.l }}>
            {error}
          </Text>
        ) : null}
        {status ? (
          <Text selectable style={{ fontSize: 15, color: status.error ? colors.danger : paper.ink, paddingHorizontal: space.l }}>
            {status.error
              ? `Last sync failed ${fmtAgo(new Date(status.at))} at ${fmtTime(new Date(status.at))}: ${status.error}`
              : `Synced ${fmtAgo(new Date(status.at))} at ${fmtTime(new Date(status.at))}: ${status.judged} new ${status.judged === 1 ? 'email' : 'emails'} sorted${status.waiting ? `, ${status.waiting} waiting for the next sync` : ''}.`}
            {week ? `
Last 7 days: ${week.seen} ${week.seen === 1 ? 'email' : 'emails'} checked, ${week.important} important.` : ''}
          </Text>
        ) : null}
        {email ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Sign out of Gmail" onPress={signOut} style={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
            <Text style={{ fontSize: 16, color: colors.danger }}>Sign out of Gmail</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </>
  );
}
