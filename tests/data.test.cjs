const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadAppHelpers, loadAppCallback } = require("./load.cjs");
const { createPersistentStore } = require("../src/persistentStore.ts");
const { encodeBackup, decodeBackup, parseNonNegativeNumber } = require("../src/dataSafety.ts");
const { nextReminderTime } = require("../src/reminderPlan.ts");
const api = loadAppHelpers();
const bike = { id: "b1", nickname: "ADV160", manufacturer: "HONDA", model: "ADV160", year: "2024", plate: "test", frameNo: "1234", createdAt: "2026-01-01" };
const data = () => api.normalizeData({ ...api.emptyData, bike, bikes: [bike], activeBikeId: bike.id, schedules: api.schedulesForBike(bike) });
const record = (patch = {}) => ({ id: "r1", bikeId: bike.id, date: "2026-01-01", odometerKm: 8000, category: "브레이크", title: "브레이크 패드 점검", shop: "", costKrw: 0, memo: "", ...patch });
function memory(value = null) {
  const values = new Map(value === null ? [] : [["data", value]]);
  return { values, async getItem(key) { return values.get(key) ?? null; }, async setItem(key, value) { values.set(key, value); } };
}

test("unreadable data is never overwritten and recovery preserves the original", async () => {
  const storage = memory("{broken");
  storage.values.set("data-backup", JSON.stringify(data()));
  const store = createPersistentStore(storage, "data", api.parseStoredData);
  await assert.rejects(store.load());
  await assert.rejects(store.save(data()));
  assert.equal(storage.values.get("data"), "{broken");
  assert.equal((await store.recover()).bikes[0].id, bike.id);
  assert.equal(storage.values.get("data-recovery-original"), "{broken");
});

test("a failed read blocks writes without touching existing data", async () => {
  const storage = memory(JSON.stringify(data()));
  storage.getItem = async () => { throw new Error("read failure"); };
  const store = createPersistentStore(storage, "data", api.parseStoredData);
  await assert.rejects(store.load());
  await assert.rejects(store.save(api.emptyData));
  assert.equal(JSON.parse(storage.values.get("data")).bikes.length, 1);
});

test("writes are ordered, retain the previous version, and recover after write failure", async () => {
  const storage = memory("0");
  const set = storage.setItem.bind(storage);
  let fail = false;
  storage.setItem = async (key, value) => {
    if (fail && key === "data") throw new Error("disk full");
    await new Promise((resolve) => setTimeout(resolve, 2));
    await set(key, value);
  };
  const store = createPersistentStore(storage, "data", JSON.parse);
  await store.load();
  await Promise.all([store.save(1), store.save(2)]);
  assert.equal(storage.values.get("data"), "2");
  assert.equal(storage.values.get("data-backup"), "1");
  fail = true; await assert.rejects(store.save(3));
  assert.equal(storage.values.get("data"), "2");
  fail = false; await store.save(4);
  assert.equal(storage.values.get("data"), "4");
});

test("brake pad service cannot reset brake fluid or another bike", () => {
  const schedules = [
    { id: "pad", bikeId: "b1", title: "브레이크 패드 점검", category: "브레이크", intervalKm: 6000, warningKm: 500 },
    { id: "fluid", bikeId: "b1", title: "브레이크액 교환", category: "브레이크", intervalKm: 20000, warningKm: 500 }
  ];
  const alerts = api.buildScheduleAlerts(schedules, [record(), record({ id: "r2", bikeId: "b2", title: "브레이크액 교환" })], 9000);
  assert.equal(alerts.find((item) => item.id === "pad").lastServiceKm, 8000);
  assert.equal(alerts.find((item) => item.id === "fluid").lastServiceKm, null);
  const linked = api.buildScheduleAlerts(schedules, [record({ title: "개인 정비명", scheduleId: "fluid" })], 9000);
  assert.equal(linked.find((item) => item.id === "fluid").lastServiceKm, 8000);
  assert.equal(linked.find((item) => item.id === "pad").lastServiceKm, null);
});

test("deleted schedules, an empty schedule list, and edited intervals survive reopening", () => {
  const saved = data();
  saved.schedules = saved.schedules.slice(1);
  saved.schedules[0].intervalKm = 1234;
  saved.schedules[0].memo = "my custom memo";
  const reopened = api.parseStoredData(JSON.stringify(saved));
  assert.equal(reopened.schedules.length, saved.schedules.length);
  assert.equal(reopened.schedules[0].intervalKm, 1234);
  assert.equal(api.normalizeData({ ...saved, schedules: [] }).schedules.length, 0);
});

test("latest mileage corrections win without letting backdated entries replace current mileage", () => {
  const saved = data();
  saved.odometerRecords = [
    record({ id: "old", date: "2026-01-01", odometerKm: 80000 }),
    record({ id: "correct", date: "2026-01-02", odometerKm: 8000, updatedAt: "2026-01-02T08:00:00Z" }),
    record({ id: "same-day", date: "2026-01-02", odometerKm: 7900, updatedAt: "2026-01-02T09:00:00Z" })
  ];
  assert.equal(api.latestOdometerFrom(api.buildActivities(saved)), 7900);
  const exported = api.buildMaintenanceHandoverData(saved, "123456789012");
  assert.equal(exported.currentOdometerKm, 7900);
  const imported = api.mergeImportedMaintenanceData(api.emptyData, exported);
  assert.equal(api.latestOdometerFrom(api.buildActivities(imported)), 7900);
  assert.ok(imported.schedules.length);
});

test("backup round trip keeps logs and omits transfer credentials; malformed imports fail", () => {
  const saved = data();
  saved.handoverSession = { ownerToken: "secret", buyerToken: "secret" };
  const backup = encodeBackup(saved);
  assert.ok(!backup.includes("secret"));
  assert.equal(decodeBackup(backup).bikes[0].id, bike.id);
  assert.throws(() => decodeBackup("{}"));
  saved.maintenanceRecords = [record({ costKrw: null })];
  assert.throws(() => encodeBackup(saved));
  for (const input of ["1..2", "-100", "NaN", "Infinity", "1e309"]) assert.ok(Number.isNaN(parseNonNegativeNumber(input)));
  assert.equal(parseNonNegativeNumber("1,000.5"), 1000.5);
  assert.equal(parseNonNegativeNumber(""), 0);
});

test("buyer completion is never sent before durable local storage", async () => {
  let completed = false;
  const { context, ast } = loadAppHelpers({
    commitData: async () => { throw new Error("disk full"); },
    handoverClient: { complete: async () => { completed = true; } }
  });
  const receive = loadAppCallback("receiveHandover", context, ast);
  const payload = api.buildMaintenanceHandoverData(data(), "123456789012");
  await assert.rejects(receive({ code: "123456789012", buyerToken: "token" }, { data: payload }));
  assert.equal(completed, false);
});

test("monthly reminders use calendar days and choose a future date", () => {
  const now = new Date(2026, 0, 1, 9);
  assert.equal(nextReminderTime("2026-01-01", now), new Date(2026, 0, 31, 10).getTime());
  assert.ok(nextReminderTime("2025-01-01", now) > now.getTime());
});

test("pending seller retries cannot switch bikes and delete the wrong bike", async () => {
  let writes = 0;
  const { context, ast } = loadAppHelpers({
    activeBike: { ...bike, id: "other-bike" }, handoverConfigured: true,
    storage: { ref: { current: { handoverSession: { role: "seller", code: "", bikeId: bike.id, ownerToken: "token" } } } },
    runHandover: (action) => action(),
    commitData: async () => { writes += 1; }
  });
  await assert.rejects(loadAppCallback("generateTransfer", context, ast)(), /바이크/);
  assert.equal(writes, 0);
});

test("recovery is serialized with writes and preserves the replaced version", async () => {
  const storage = memory("0");
  const store = createPersistentStore(storage, "data", JSON.parse);
  await store.load();
  await Promise.all([store.save(1), store.recover(2), store.save(3)]);
  assert.equal(storage.values.get("data"), "3");
  assert.equal(storage.values.get("data-backup"), "2");
  assert.equal(storage.values.get("data-recovery-original"), "1");
});
