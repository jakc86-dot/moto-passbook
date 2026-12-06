export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

export const parseNonNegativeNumber = (input: string) => {
  const value = input.trim().replace(/,/g, "");
  if (!value) return 0;
  if (!/^\d+(\.\d+)?$/.test(value)) return Number.NaN;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed <= Number.MAX_SAFE_INTEGER ? parsed : Number.NaN;
};

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value: unknown) => typeof value === "string";
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const date = (value: unknown) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export function assertAppData(value: unknown, nested = false): asserts value is Record<string, unknown> {
  if (!object(value) || value.version !== 1) throw new Error("지원하지 않는 기록 파일입니다.");
  const bikes = value.bikes ?? (value.bike ? [value.bike] : []);
  if (!Array.isArray(bikes)) throw new Error("바이크 정보 형식을 확인해주세요.");
  const ids = new Set<string>();
  for (const bike of bikes) {
    if (!object(bike) || !text(bike.id) || !bike.id || ids.has(bike.id as string) ||
        ![bike.manufacturer, bike.model, bike.year, bike.plate, bike.frameNo].every(text)) {
      throw new Error("바이크 정보가 올바르지 않습니다.");
    }
    ids.add(bike.id as string);
  }
  for (const key of ["maintenanceRecords", "fuelRecords", "odometerRecords", "schedules"] as const) {
    const records = value[key];
    if (records === undefined && key === "schedules") continue;
    if (!Array.isArray(records)) throw new Error(`${key}: 기록 목록이 올바르지 않습니다.`);
    if (!ids.size && records.length) throw new Error("기록에 연결된 바이크 정보가 없습니다.");
    const recordIds = new Set<string>();
    for (const record of records) {
      if (!object(record) || !text(record.id) || !record.id || recordIds.has(record.id as string) ||
          (record.bikeId && (!text(record.bikeId) || !ids.has(record.bikeId as string))) || !text(record.memo)) {
        throw new Error(`${key}: 기록 형식이 올바르지 않습니다.`);
      }
      recordIds.add(record.id as string);
      if (record.updatedAt !== undefined && (!text(record.updatedAt) || !Number.isFinite(Date.parse(record.updatedAt as string)))) {
        throw new Error("기록 수정 일자가 올바르지 않습니다.");
      }
      if (record.odometerUpdatedAt !== undefined && record.odometerUpdatedAt !== "" &&
          (!text(record.odometerUpdatedAt) || !Number.isFinite(Date.parse(record.odometerUpdatedAt as string)))) {
        throw new Error("주행거리 수정 일자가 올바르지 않습니다.");
      }
      if (key === "schedules") {
        if (!text(record.title) || !text(record.category) || !number(record.intervalKm) || !number(record.warningKm) ||
            (record.intervalMonths !== undefined && (!number(record.intervalMonths) || !Number.isInteger(record.intervalMonths) || (record.intervalMonths as number) > 1200)) ||
            (record.intervalKm === 0 && !record.intervalMonths) ||
            (record.baselineDate !== undefined && !date(record.baselineDate))) {
          throw new Error("정비주기 값이 올바르지 않습니다.");
        }
        continue;
      }
      if (!date(record.date) || !number(record.odometerKm)) throw new Error("날짜 또는 주행거리가 올바르지 않습니다.");
      if (key === "maintenanceRecords" &&
          (![record.title, record.shop, record.category].every(text) || !number(record.costKrw) ||
            (record.scheduleId !== undefined && record.scheduleId !== null && !text(record.scheduleId)))) {
        throw new Error("정비 기록이 올바르지 않습니다.");
      }
      if (key === "fuelRecords" && (!text(record.station) || !number(record.liters) || !number(record.costKrw))) {
        throw new Error("주유 기록이 올바르지 않습니다.");
      }
    }
  }
  if (value.dismissedAlertKeys !== undefined &&
      (!Array.isArray(value.dismissedAlertKeys) || !value.dismissedAlertKeys.every(text))) {
    throw new Error("알림 설정이 올바르지 않습니다.");
  }
  if (value.trash !== undefined) {
    if (nested || !Array.isArray(value.trash)) throw new Error("휴지통 형식이 올바르지 않습니다.");
    const trashIds = new Set();
    for (const entry of value.trash) {
      if (!object(entry) || !text(entry.id) || !entry.id || trashIds.has(entry.id) || !text(entry.label) || !text(entry.bikeId) ||
          !text(entry.deletedAt) || !Number.isFinite(Date.parse(entry.deletedAt as string)) || !object(entry.payload)) {
        throw new Error("휴지통 항목이 올바르지 않습니다.");
      }
      trashIds.add(entry.id);
      assertAppData({ ...entry.payload, version: 1 }, true);
      if (!(entry.payload.bikes as Array<{ id: string }>).some((bike) => bike.id === entry.bikeId)) throw new Error("휴지통 바이크 정보가 없습니다.");
    }
  }
}

export function encodeBackup(data: object) {
  assertAppData(data);
  const clean = { ...data, handoverSession: null };
  return JSON.stringify({ format: "moto-passbook-backup", version: 1, exportedAt: new Date().toISOString(), data: clean }, null, 2);
}

export function decodeBackup(contents: string): Record<string, unknown> {
  if (contents.length > MAX_BACKUP_BYTES) throw new Error("백업 파일은 10 MB 이하만 복원할 수 있습니다.");
  const envelope: unknown = JSON.parse(contents);
  if (!object(envelope) || envelope.format !== "moto-passbook-backup" || envelope.version !== 1) {
    throw new Error("Moto Passbook 백업 파일을 선택해주세요.");
  }
  assertAppData(envelope.data);
  return { ...envelope.data, handoverSession: null,
    preferences: { ...(object(envelope.data.preferences) ? envelope.data.preferences : {}), remindersEnabled: false } };
}
