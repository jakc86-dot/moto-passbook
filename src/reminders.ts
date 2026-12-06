import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { planReminders, type ReminderBike } from "./reminderPlan";

const CHANNEL = "mileage-reminders";
const PREFIX = "moto-odometer-";
let queue: Promise<void> = Promise.resolve();

Notifications.setNotificationHandler({ handleNotification: async () => ({
  shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false
}) });

export async function requestReminderPermission() {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: "키로수 및 기간 정비 알림", importance: Notifications.AndroidImportance.DEFAULT,
      enableVibrate: false, sound: null
    });
  }
  const permission = await Notifications.requestPermissionsAsync();
  return permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

export function syncReminders(enabled: boolean, bikes: ReminderBike[]) {
  const run = queue.catch(() => undefined).then(async () => {
    const permission = await Notifications.getPermissionsAsync();
    const allowed = permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    const desired = enabled && allowed ? planReminders(bikes) : [];
    const ids = new Set(desired.map((bike) => `${PREFIX}${bike.id}`));
    for (const item of pending) {
      if (item.identifier.startsWith(PREFIX) && !ids.has(item.identifier)) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
    for (const bike of desired) {
      const identifier = `${PREFIX}${bike.id}`;
      const when = bike.when;
      const current = pending.find((item) => item.identifier === identifier);
      if (current?.content.data?.when === when && current.content.data?.name === bike.name) continue;
      await Notifications.scheduleNotificationAsync({ identifier,
        content: { title: bike.dueDate ? "정비 예정일" : "키로수 입력", body: bike.dueDate ? `${bike.name} · ${bike.dueDate}` : `${bike.name}의 현재 주행거리를 기록해주세요.`,
          data: { bikeId: bike.bikeId ?? bike.id, when, name: bike.name } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(when), channelId: CHANNEL }
      });
    }
  });
  queue = run;
  return run;
}
