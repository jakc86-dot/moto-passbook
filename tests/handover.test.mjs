import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHandoverServer } from "../server/handover.mjs";

const token = () => randomBytes(32).toString("hex");
const payload = { currentOdometerKm: 9000,
  bike: { id: "bike-1", manufacturer: "BMW", model: "R1250GS", year: "2024", plate: "test", frameNo: "1234", createdAt: "2026-01-01" },
  maintenanceRecords: [{ id: "record-1", bikeId: "bike-1", date: "2026-01-01", title: "oil", category: "oil", odometerKm: 8000, costKrw: 30000, shop: "shop", memo: "" }],
  fuelRecords: [{ private: "must not transfer" }] };

async function start(t, options = {}) {
  const server = createHandoverServer(options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { if (server.listening) await new Promise((resolve) => server.close(resolve)); });
  const call = async (path, auth, method = "GET", body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json() };
  };
  return { server, call };
}

test("seller approval gates data; only the designated buyer can complete", async (t) => {
  const { call } = await start(t);
  const seller = token(), buyer = token(), other = token();
  const created = await call("/handovers", seller, "POST", { data: payload });
  assert.equal(created.status, 201);
  assert.match(created.body.code, /^\d{12}$/);
  assert.equal(created.body.data.fuelRecords, undefined);
  assert.equal(created.body.ownerToken, undefined);
  const path = `/handovers/${created.body.code}`;
  assert.equal((await call(path, other)).status, 403);
  assert.equal((await call(`${path}/approve`, seller, "POST")).status, 409);
  const requested = await call(`${path}/request`, buyer, "POST");
  assert.equal(requested.body.status, "buyer_requested");
  assert.equal(requested.body.data, undefined);
  assert.equal((await call(path, buyer)).body.data, undefined);
  assert.equal((await call(`${path}/request`, other, "POST")).status, 409);
  assert.equal((await call(`${path}/approve`, buyer, "POST")).status, 403);
  assert.equal((await call(`${path}/complete`, buyer, "POST")).status, 409);
  assert.equal((await call(`${path}/approve`, seller, "POST")).status, 200);
  assert.equal((await call(path, buyer)).body.data.currentOdometerKm, 9000);
  assert.equal((await call(`${path}/complete`, other, "POST")).status, 403);
  assert.equal((await call(`${path}/complete`, buyer, "POST")).body.status, "completed");
  assert.equal((await call(`${path}/complete`, buyer, "POST")).body.status, "completed");
  assert.equal((await call(path, buyer, "DELETE")).status, 403);
  assert.equal((await call(path, seller, "DELETE")).status, 200);
  assert.equal((await call(path, buyer)).status, 404);
});

test("server enforces 48 hour expiry regardless of app clocks", async (t) => {
  let now = Date.UTC(2026, 9, 7);
  const { call } = await start(t, { now: () => now });
  const seller = token();
  const created = await call("/handovers", seller, "POST", { data: payload, expiresAt: "2099-01-01" });
  assert.equal(Date.parse(created.body.expiresAt), now + 48 * 60 * 60 * 1000);
  now += 48 * 60 * 60 * 1000;
  assert.equal((await call(`/handovers/${created.body.code}`, seller)).status, 404);
});

test("handover preserves explicit unlinking and odometer edit timestamps", async (t) => {
  const { call } = await start(t);
  const seller = token(), buyer = token();
  const records = [
    { ...payload.maintenanceRecords[0], scheduleId: null, updatedAt: "2026-10-09T03:00:00.000Z", odometerUpdatedAt: "2026-01-01T01:00:00.000Z" },
    { ...payload.maintenanceRecords[0], id: "legacy-record", odometerUpdatedAt: "" }
  ];
  const created = await call("/handovers", seller, "POST", { data: { ...payload, maintenanceRecords: records } });
  assert.equal(created.status, 201);
  const path = `/handovers/${created.body.code}`;
  await call(`${path}/request`, buyer, "POST");
  await call(`${path}/approve`, seller, "POST");
  const received = (await call(path, buyer)).body.data.maintenanceRecords;
  assert.equal(received[0].scheduleId, null);
  assert.equal(received[0].updatedAt, records[0].updatedAt);
  assert.equal(received[0].odometerUpdatedAt, records[0].odometerUpdatedAt);
  assert.equal(received[1].odometerUpdatedAt, "");
  assert.equal(Object.hasOwn(received[1], "scheduleId"), false);
});

test("creation is idempotent, validation rejects bad logs, and buyers can withdraw", async (t) => {
  const { call } = await start(t);
  assert.equal((await call("/handovers", token(), "POST", { data: { ...payload, currentOdometerKm: -1 } })).status, 400);
  const seller = token(), buyer = token();
  const first = await call("/handovers", seller, "POST", { data: payload });
  const second = await call("/handovers", seller, "POST", { data: payload });
  assert.equal(first.body.code, second.body.code);
  const path = `/handovers/${first.body.code}`;
  await call(`${path}/request`, buyer, "POST");
  assert.equal((await call(`${path}/withdraw`, buyer, "POST")).status, 200);
  assert.equal((await call(path, buyer)).status, 403);
  assert.equal((await call(`${path}/request`, token(), "POST")).status, 200);
});

test("handover survives a server restart", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "moto-handover-test-"));
  const databasePath = join(folder, "test.sqlite");
  const first = await start(t, { databasePath });
  const seller = token();
  const created = await first.call("/handovers", seller, "POST", { data: payload });
  await new Promise((resolve) => first.server.close(resolve));
  const second = await start(t, { databasePath });
  assert.equal((await second.call(`/handovers/${created.body.code}`, seller)).body.data.bike.id, payload.bike.id);
  await new Promise((resolve) => second.server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) rmSync(databasePath + suffix, { force: true });
  rmdirSync(folder);
});
