type MileageRecord = { date: string; odometerKm: number; updatedAt?: string; odometerUpdatedAt?: string };

export function mileageTimestamp(next: Pick<MileageRecord, "date" | "odometerKm">, previous?: MileageRecord | null, now = new Date().toISOString()) {
  if (!previous || next.date !== previous.date || next.odometerKm !== previous.odometerKm) return now;
  return previous.odometerUpdatedAt ?? previous.updatedAt ?? "";
}

export function addCalendarMonths(date: string, months: number) {
  const [year, month, day] = date.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}

export type RecordFilter = { query: string; from: string; to: string; shop: string };
export const emptyRecordFilter: RecordFilter = { query: "", from: "", to: "", shop: "" };
type SearchableRecord = { id: string; date: string; title?: string; shop?: string; station?: string; memo: string; odometerKm: number };
const searchKey = (text: string) => text.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, "");

export function recordFilterError(filter: RecordFilter) {
  for (const value of [filter.from, filter.to]) {
    if (!value) continue;
    const date = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return "날짜를 YYYY-MM-DD 형식으로 입력해주세요.";
    }
  }
  return filter.from && filter.to && filter.from > filter.to ? "시작일은 종료일보다 늦을 수 없습니다." : "";
}

export function filterRecords<T extends SearchableRecord>(records: T[], filter: RecordFilter): T[] {
  if (recordFilterError(filter)) return [];
  const query = searchKey(filter.query);
  return records.filter((record) => {
    const shop = record.shop ?? record.station ?? "";
    return (!filter.from || record.date >= filter.from) && (!filter.to || record.date <= filter.to) &&
      (!filter.shop || shop === filter.shop) && (!query || searchKey(
        `${record.title ?? ""} ${shop} ${record.memo} ${record.odometerKm}`
      ).includes(query));
  }).sort((a, b) => b.date.localeCompare(a.date) || b.odometerKm - a.odometerKm);
}
