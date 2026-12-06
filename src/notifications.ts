import * as Notifications from 'expo-notifications';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function requestNotificationAccess() {
  const current = await Notifications.getPermissionsAsync();
  const res = current.granted ? current : await Notifications.requestPermissionsAsync();
  return res.granted;
}

/** Schedules a local notification (with the default sound if `sound`); returns its id, or null if the time has passed. */
export async function scheduleAt(date: Date, title: string, body: string, sound = false) {
  if (date.getTime() <= Date.now()) return null;
  return Notifications.scheduleNotificationAsync({
    content: { title, body, sound: sound ? 'default' : undefined },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
  });
}

export function cancelNotification(id: string | null) {
  return id ? Notifications.cancelScheduledNotificationAsync(id) : Promise.resolve();
}
