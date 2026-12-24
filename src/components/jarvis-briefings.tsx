import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { scheduleBriefings } from '@/assistant/briefing';

/** Keeps the two daily notifications set, and opens Jarvis with the briefing when one is tapped (also from a closed app). */
export function JarvisBriefings() {
  const db = useSQLiteContext();
  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    scheduleBriefings(db).catch((e) => console.log(`[jarvis] notifications not set: ${String(e)}`));
  }, [db]);
  useEffect(() => {
    const url = tapped?.notification.request.content.data?.url;
    if (url !== '/jarvis?brief=morning' && url !== '/jarvis?brief=evening') return; // task reminders carry no link
    Notifications.clearLastNotificationResponse();
    router.navigate({ pathname: '/jarvis', params: { brief: url.endsWith('morning') ? 'morning' : 'evening' } });
  }, [tapped]);
  return null;
}
