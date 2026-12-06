import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput } from 'react-native';
import { Row, Section } from '@/components/form';
import { HeaderButton } from '@/components/header-button';
import { fmtAgo, fmtTime } from '@/lib/dates';
import { colors, font, paper, space } from '@/lib/theme';
import { forgetUntis, getUntisLogin, getUntisStatus, hasUntisPassword, saveUntisLogin, syncUntis, untisAvailable, type UntisStatus } from '@/webuntis';

/** WebUntis login + last sync. Lessons show on Today, homework goes to Tasks. */
export default function WebUntis() {
  const db = useSQLiteContext();
  const [server, setServer] = useState('');
  const [school, setSchool] = useState('');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [status, setStatus] = useState<UntisStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([getUntisLogin(db), getUntisStatus(db), hasUntisPassword()]).then(([l, s, p]) => {
      if (l) {
        setServer(l.server);
        setSchool(l.school);
        setUser(l.user);
      }
      setStatus(s);
      setHasPassword(p);
    });
  }, [db]);

  const ready = untisAvailable && server.trim() && school.trim() && user.trim() && (password || hasPassword);

  const saveAndSync = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await saveUntisLogin(db, { server, school, user }, password || undefined);
      setPassword('');
      setHasPassword(true);
      const s = await syncUntis(db);
      setStatus(s);
      Haptics.notificationAsync(s?.error ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Success);
    } finally {
      setBusy(false);
    }
  };

  const forget = () =>
    Alert.alert('Sign out of WebUntis?', 'Lessons already synced and homework tasks stay; they just stop updating.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await forgetUntis(db);
          router.back();
        },
      },
    ]);

  const field = (label: string, value: string, set: (s: string) => void, placeholder: string, opts: { secure?: boolean; last?: boolean } = {}) => (
    <Row label={label} last={opts.last}>
      <TextInput
        value={value}
        onChangeText={set}
        placeholder={placeholder}
        placeholderTextColor={paper.faint}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={opts.secure}
        textContentType={opts.secure ? 'password' : label === 'Username' ? 'username' : 'none'}
        accessibilityLabel={label}
        style={{ flex: 1, marginLeft: space.l, textAlign: 'right', fontFamily: font.medium, fontSize: 16, color: paper.ink, paddingVertical: 8 }}
      />
    </Row>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: 'WebUntis',
          headerLeft: () => <HeaderButton label="Close" onPress={() => router.back()} />,
          headerRight: () => (busy ? <ActivityIndicator /> : <HeaderButton label="Sync" filled onPress={saveAndSync} />),
        }}
      />
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={{ padding: space.l, gap: space.xl }} keyboardShouldPersistTaps="handled">
        <Section title="School">
          {field('Server', server, setServer, 'mese.webuntis.com')}
          {field('School', school, setSchool, 'as in the WebUntis link', { last: true })}
        </Section>
        <Section title="Login">
          {field('Username', user, setUser, 'username')}
          {field('Password', password, setPassword, hasPassword ? 'saved' : 'password', { secure: true, last: true })}
        </Section>
        <Text style={{ fontSize: 13, color: colors.secondaryLabel, paddingHorizontal: space.l }}>
          Open WebUntis in Safari and sign in: the link shows the server (e.g. mese.webuntis.com) and the school after “school=”. Lessons for the next two weeks show on
          Today and homework goes to Tasks, each time the app opens. The password stays in the iPhone Keychain.
        </Text>
        {!untisAvailable ? (
          <Text style={{ fontSize: 15, color: colors.danger, paddingHorizontal: space.l }}>
            This build of the app cannot store the password yet. Install the next dev build, then sign in here.
          </Text>
        ) : null}
        {status ? (
          <Text selectable style={{ fontSize: 15, color: status.error ? colors.danger : paper.ink, paddingHorizontal: space.l }}>
            {status.error
              ? `Last sync failed ${fmtAgo(new Date(status.at))} at ${fmtTime(new Date(status.at))}: ${status.error}`
              : `Synced ${fmtAgo(new Date(status.at))} at ${fmtTime(new Date(status.at))}: ${status.lessons} lessons, ${status.homework} homework.`}
          </Text>
        ) : null}
        {hasPassword ? (
          <Pressable accessibilityRole="button" onPress={forget} style={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
            <Text style={{ fontSize: 16, color: colors.danger }}>Sign out of WebUntis</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </>
  );
}
