import type { ReminderBike } from "./reminderPlan";
export async function requestReminderPermission() { return false; }
export async function syncReminders(_enabled: boolean, _bikes: ReminderBike[]) {}
