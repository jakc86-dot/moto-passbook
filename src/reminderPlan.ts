export type ReminderBike = { id: string; name: string; lastDate: string; dueDate?: string; bikeId?: string };

export function planReminders(items: ReminderBike[], now = new Date()) {
  return items.map((item) => {
    const parts = item.dueDate?.split("-").map(Number);
    const when = parts ? new Date(parts[0], parts[1] - 1, parts[2], 10).getTime() : nextReminderTime(item.lastDate, now);
    return { ...item, when };
  }).filter((item) => Number.isFinite(item.when) && item.when > now.getTime())
    .sort((a, b) => a.when - b.when).slice(0, 60);
}

export function nextReminderTime(lastDate: string, now = new Date()) {
  const [year, month, day] = lastDate.split("-").map(Number);
  const due = new Date(year, month - 1, day, 10);
  if (!Number.isFinite(due.getTime())) throw new Error("알림 기준 날짜가 올바르지 않습니다.");
  do { due.setDate(due.getDate() + 30); } while (due.getTime() <= now.getTime());
  return due.getTime();
}
