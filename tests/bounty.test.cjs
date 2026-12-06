const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppHelpers, loadAppCallback } = require("./load.cjs");
const { mileageTimestamp, addCalendarMonths, filterRecords, emptyRecordFilter, recordFilterError } = require("../src/recordTools.ts");
const { encodeBackup, decodeBackup } = require("../src/dataSafety.ts");
const { planReminders } = require("../src/reminderPlan.ts");
const { createPersistentStore } = require("../src/persistentStore.ts");
const api = loadAppHelpers();
const bike = { id: "b1", manufacturer: "HONDA", model: "ADV160", nickname: "ADV160", year: "2026", plate: "TEST", frameNo: "0001", createdAt: "2026-01-01" };
const base = () => api.normalizeData({ ...api.emptyData, bike, bikes: [bike], activeBikeId: bike.id, schedules: api.schedulesForBike(bike) });
const record = (patch = {}) => ({ id: "r1", bikeId: bike.id, date: "2026-10-09", odometerKm: 7900, title: "Oil service", category: "oil", shop: "Alpha", costKrw: 10000, memo: "", updatedAt: "2026-10-09T01:00:00Z", ...patch });
const schedule = (patch = {}) => ({ id: "s1", bikeId: bike.id, title: "Oil service", category: "oil", intervalKm: 5000, warningKm: 500, memo: "", ...patch });
const seller = { role: "seller", code: "123456789012", bikeId: bike.id, ownerToken: "test", status: "waiting" };

test("B1: a pending handover locks only the transferred bike's records", () => {
  const current = { ...base(), handoverSession: seller };
  assert.throws(() => api.protectHandover(current, { ...current, maintenanceRecords: [record()] }));
  assert.throws(() => api.archiveBike(current, bike.id));
  const other = { ...bike, id: "b2", model: "CB650R" };
  assert.doesNotThrow(() => api.protectHandover(current, { ...current, bikes: [...current.bikes, other] }));
  assert.doesNotThrow(() => api.protectHandover(current, { ...current, preferences: { ...current.preferences, themeMode: "dark" } }));
});

test("B1: completion archives all local records, including legacy post-code edits", async () => {
  let current = { ...base(), maintenanceRecords: [record(), record({ id: "post-code", odometerKm: 8100 })], handoverSession: seller };
  const { context, ast } = loadAppHelpers({
    cancelled: false, handoverBusy: { current: false }, storage: { ref: { get current() { return current; } } },
    runHandover: (action) => action(), commitData: async (update) => { current = update(current); return current; },
    handoverClient: { get: async () => ({ status: "completed" }), cancel: async () => {} },
    setTransferText() {}, setHandoverStatus() {}
  });
  await loadAppCallback("sync", context, ast)();
  assert.equal(current.bikes.length, 0);
  assert.equal(current.trash.length, 1);
  assert.ok(current.trash[0].payload.maintenanceRecords.some((item) => item.id === "post-code"));
  const restored = api.restoreTrash(current, current.trash[0].id);
  assert.equal(restored.maintenanceRecords.length, 2);
});

test("B2: memo and cost edits cannot roll back current mileage; actual corrections can", () => {
  for (const key of ["maintenanceRecords", "fuelRecords", "odometerRecords"]) {
    const data = base();
    const old = record({ station: "A", liters: 1 });
    data[key] = [{ ...old, memo: "edited", costKrw: 20000, updatedAt: "2026-10-09T09:00:00Z", odometerUpdatedAt: mileageTimestamp(old, old) }];
    data.odometerRecords.push({ id: "later", bikeId: bike.id, date: old.date, odometerKm: 8100, memo: "", updatedAt: "2026-10-09T03:00:00Z" });
    assert.equal(api.latestOdometerFrom(api.buildActivities(data)), 8100);
    data[key][0] = { ...data[key][0], odometerKm: 8200, odometerUpdatedAt: mileageTimestamp({ ...old, odometerKm: 8200 }, old, "2026-10-09T10:00:00Z") };
    assert.equal(api.latestOdometerFrom(api.buildActivities(data)), 8200);
  }
  assert.equal(mileageTimestamp(record(), { ...record(), updatedAt: undefined }), "");
});

test("restoring an older record does not replace the latest maintenance on the home screen", () => {
  const data = { ...base(), maintenanceRecords: [record(), record({ id: "older", date: "2026-09-01", odometerKm: 7000 })] };
  const archived = api.archiveRecords(data, "maintenanceRecords", "older");
  const restored = api.restoreTrash(archived, archived.trash[0].id);
  const { context, ast } = loadAppHelpers({ data: restored });
  assert.equal(loadAppCallback("recentMaintenance", context, ast).id, "r1");
});

test("B3: deleting an unrelated bike preserves the live handover token", () => {
  const other = { ...bike, id: "b2", model: "CB650R" };
  const result = api.archiveBike({ ...base(), bikes: [bike, other], handoverSession: seller }, other.id);
  assert.equal(result.handoverSession.ownerToken, seller.ownerToken);
  assert.equal(result.handoverSession.bikeId, bike.id);
});

test("B4: explicit unlink survives save and backup; legacy name matching remains compatible", () => {
  const data = { ...base(), schedules: [schedule()], maintenanceRecords: [record({ scheduleId: null })] };
  const restored = api.normalizeData(decodeBackup(encodeBackup(data)));
  assert.equal(restored.maintenanceRecords[0].scheduleId, null);
  assert.equal(api.buildScheduleAlerts(restored.schedules, restored.maintenanceRecords, 8100)[0].lastServiceKm, null);
  assert.equal(api.buildScheduleAlerts([schedule()], [record()], 8100)[0].lastServiceKm, 7900);
});

test("B5: ADV160 uses CVT, archives incompatible generated chains, and preserves custom schedules", () => {
  assert.equal(api.drivetrainForBike(bike), "cvt");
  const chainBike = { ...bike, model: "CB650R" };
  const old = api.schedulesForBike(chainBike);
  const chainItems = old.filter((item) => item.category === "체인" || /스프로킷|체인\/대소기어/.test(item.title));
  assert.ok(chainItems.length);
  const custom = schedule({ id: "custom-chain", title: "Manual chain check", category: "체인" });
  const result = api.normalizeData({ ...base(), schedules: [...old, custom] });
  assert.ok(result.schedules.some((item) => item.id === custom.id));
  assert.ok(chainItems.every((chain) => !result.schedules.some((item) => item.id === chain.id)));
  assert.equal(result.trash.length, chainItems.length);
  assert.equal(api.normalizeData(result).trash.length, result.trash.length);
  assert.equal(api.drivetrainForBike({ ...bike, manufacturer: "BMW", model: "R 1250 GS" }), "shaft");
});

test("trash supports undo, backup round trip, expiry, and no-overwrite conflict handling", () => {
  const data = { ...base(), maintenanceRecords: [record()] };
  const deleted = api.archiveRecords(data, "maintenanceRecords", "r1");
  assert.equal(deleted.maintenanceRecords.length, 0);
  const recovered = api.normalizeData(decodeBackup(encodeBackup(deleted)));
  assert.equal(api.restoreTrash(recovered, recovered.trash[0].id).maintenanceRecords.length, 1);
  assert.throws(() => api.restoreTrash({ ...deleted, maintenanceRecords: [record({ costKrw: 20000 })] }, deleted.trash[0].id));
  const expired = { ...deleted.trash[0], deletedAt: new Date(Date.now() - 31 * 86400000).toISOString() };
  assert.equal(api.liveTrash([expired]).length, 0);
  assert.throws(() => api.restoreTrash({ ...deleted, trash: [expired] }, expired.id));
  assert.throws(() => encodeBackup({ ...data, trash: [{ ...deleted.trash[0], payload: {} }] }));
});

test("restore preview reads the prior version without modifying storage", async () => {
  const values = new Map([["data", "2"], ["data-backup", "1"]]);
  const store = createPersistentStore({ getItem: async (key) => values.get(key) ?? null, setItem: async (key, value) => values.set(key, value) }, "data", JSON.parse);
  await store.load();
  assert.equal(await store.previewPrevious(), 1);
  assert.equal(values.get("data"), "2");
  assert.equal(values.get("data-backup"), "1");
});

test("calendar maintenance triggers on either distance or months, including month-end and leap years", () => {
  assert.equal(addCalendarMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addCalendarMonths("2024-01-31", 1), "2024-02-29");
  const schedules = [schedule({ intervalMonths: 6, baselineDate: "2026-04-09" })];
  const due = api.buildScheduleAlerts(schedules, [], 10, "2026-10-09", [bike])[0];
  assert.equal(due.status, "overdue"); assert.equal(due.dueInDays, 0);
  const afterService = api.buildScheduleAlerts(schedules, [record({ scheduleId: "s1" })], 7900, "2026-10-09", [bike])[0];
  assert.equal(afterService.nextDueDate, "2027-04-09"); assert.equal(afterService.status, "upcoming");
  const distanceDue = api.buildScheduleAlerts(schedules, [], 6000, "2026-04-10", [bike])[0];
  assert.equal(distanceDue.status, "overdue");
  const periodOnly = api.buildScheduleAlerts([schedule({ intervalKm: 0, intervalMonths: 1, baselineDate: "2026-01-31" })], [], 999999, "2026-02-01", [bike])[0];
  assert.equal(periodOnly.nextDueDate, "2026-02-28"); assert.equal(periodOnly.status, "upcoming");
  assert.ok(!api.alertDueText(periodOnly).includes("Infinity"));
});

test("period notification plans use due dates without repeatedly postponing overdue reminders", () => {
  const now = new Date(2026, 9, 9, 9);
  const planned = planReminders([
    { id: "due", name: "Service", lastDate: "2026-10-09", dueDate: "2026-10-09" },
    { id: "past", name: "Past", lastDate: "2026-10-01", dueDate: "2026-10-01" }
  ], now);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].when, new Date(2026, 9, 9, 10).getTime());
});

test("record search combines text, inclusive date range and exact shop with clear/reset support", () => {
  const records = [record(), record({ id: "r2", date: "2026-10-08", shop: "Beta", memo: "new tyre" }), record({ id: "r3", date: "2026-10-07", shop: "Alpha" })];
  assert.equal(filterRecords(records, { ...emptyRecordFilter, query: "OIL SERVICE", shop: "Alpha", from: "2026-10-09", to: "2026-10-09" }).length, 1);
  assert.equal(filterRecords(records, { ...emptyRecordFilter, query: "tyre" })[0].id, "r2");
  assert.equal(filterRecords(records, emptyRecordFilter).length, 3);
  assert.ok(recordFilterError({ ...emptyRecordFilter, from: "2026-02-30" }));
  assert.ok(recordFilterError({ ...emptyRecordFilter, from: "2026-10-09", to: "2026-10-01" }));
  assert.equal(filterRecords(records, { ...emptyRecordFilter, query: "missing" }).length, 0);
});
