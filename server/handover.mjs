import http from "node:http";
import { createHash, randomInt } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const TTL = 48 * 60 * 60 * 1000;
const hash = (token) => createHash("sha256").update(token).digest("hex");
const fail = (status, message) => Object.assign(new Error(message), { status });

function cleanData(data) {
  const bike = data?.bike;
  const validString = (v) => typeof v === "string" && v.length <= 2000;
  const validNumber = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
  if (!bike || ![bike.id, bike.manufacturer, bike.model, bike.year, bike.plate, bike.frameNo].every(validString) ||
      !bike.id || !validNumber(data.currentOdometerKm) || !Array.isArray(data.maintenanceRecords)) {
    throw fail(400, "바이크 정보가 올바르지 않습니다.");
  }
  const recordIds = new Set();
  const records = data.maintenanceRecords.map((record) => {
    if (!record || ![record.id, record.date, record.category, record.title, record.shop, record.memo].every(validString) ||
        !record.id || recordIds.has(record.id) || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
        !Number.isFinite(Date.parse(record.date)) || new Date(record.date).toISOString().slice(0, 10) !== record.date ||
        !validNumber(record.odometerKm) || !validNumber(record.costKrw) || (record.bikeId && record.bikeId !== bike.id)) {
      throw fail(400, "정비 기록이 올바르지 않습니다.");
    }
    recordIds.add(record.id);
    return { id: record.id, bikeId: bike.id, date: record.date, category: record.category,
      title: record.title, shop: record.shop, memo: record.memo, odometerKm: record.odometerKm, costKrw: record.costKrw,
      ...(record.scheduleId === null || validString(record.scheduleId) ? { scheduleId: record.scheduleId } : {}),
      ...(validString(record.updatedAt) && Number.isFinite(Date.parse(record.updatedAt)) ? { updatedAt: record.updatedAt } : {}),
      ...(record.odometerUpdatedAt === "" || (validString(record.odometerUpdatedAt) && Number.isFinite(Date.parse(record.odometerUpdatedAt)))
        ? { odometerUpdatedAt: record.odometerUpdatedAt } : {}) };
  });
  const profile = { id: bike.id, manufacturer: bike.manufacturer, model: bike.model,
    nickname: bike.model, year: bike.year, plate: bike.plate, frameNo: bike.frameNo.slice(-4),
    createdAt: typeof bike.createdAt === "string" ? bike.createdAt : new Date().toISOString().slice(0, 10) };
  return { version: 1, kind: "maintenance-handover", bike: profile, bikes: [profile], activeBikeId: profile.id,
    currentOdometerKm: data.currentOdometerKm, maintenanceRecords: records };
}

async function readJson(req) {
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size > 5 * 1024 * 1024) throw fail(413, "인계 데이터가 너무 큽니다.");
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"); }
  catch { throw fail(400, "JSON 형식이 올바르지 않습니다."); }
}

export function createHandoverServer({ databasePath = ":memory:", now = Date.now,
  origins = ["http://localhost:19006", "http://127.0.0.1:19006"] } = {}) {
  if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS handovers (code TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL, buyer TEXT, status TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, data TEXT NOT NULL)");
  const rates = new Map();
  const purge = () => {
    const deleted = db.prepare("DELETE FROM handovers WHERE expires <= ?").run(now());
    if (deleted.changes) db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    for (const [key, entry] of rates) if (entry.until <= now()) rates.delete(key);
  };
  const timer = setInterval(purge, 30000);
  timer.unref();
  const metadata = (row, token) => ({ code: row.code, status: row.status,
    createdAt: new Date(row.created).toISOString(), expiresAt: new Date(row.expires).toISOString(),
    ...((row.owner === token || (row.buyer === token && ["seller_approved", "completed"].includes(row.status)))
      ? { data: JSON.parse(row.data) } : {}) });

  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const origin = req.headers.origin;
      if (origin && !origins.includes(origin)) throw fail(403, "허용되지 않은 요청입니다.");
      if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      }
      if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
      purge();
      const path = new URL(req.url, "http://localhost").pathname;
      if (path === "/health" && req.method === "GET") { res.end(JSON.stringify({ ok: true })); return; }
      const bucket = `${req.socket.remoteAddress}:${req.method === "GET" ? "read" : "write"}`;
      const rate = rates.get(bucket) ?? { count: 0, until: now() + 60000 };
      rate.count += 1; rates.set(bucket, rate);
      if (rate.count > (req.method === "GET" ? 120 : 30)) throw fail(429, "잠시 후 다시 시도해주세요.");
      const rawToken = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      if (!rawToken) throw fail(401, "인계 접근 정보가 필요합니다.");
      const token = hash(rawToken);
      let row;
      if (path === "/handovers" && req.method === "POST") {
        const body = await readJson(req);
        row = db.prepare("SELECT * FROM handovers WHERE owner = ?").get(token);
        if (!row) {
          const payload = cleanData(body.data);
          let code;
          do { code = String(randomInt(0, 1e12)).padStart(12, "0"); }
          while (db.prepare("SELECT code FROM handovers WHERE code = ?").get(code));
          const created = now();
          db.prepare("INSERT INTO handovers VALUES (?, ?, NULL, 'waiting', ?, ?, ?)")
            .run(code, token, created, created + TTL, JSON.stringify(payload));
          row = db.prepare("SELECT * FROM handovers WHERE code = ?").get(code);
        }
        res.writeHead(201); res.end(JSON.stringify(metadata(row, token))); return;
      }
      const match = path.match(/^\/handovers\/(\d{12})(?:\/(request|approve|complete|withdraw))?$/);
      if (!match) throw fail(404, "인계 요청을 찾을 수 없습니다.");
      const [, code, action] = match;
      row = db.prepare("SELECT * FROM handovers WHERE code = ?").get(code);
      if (!row) throw fail(404, "인계 코드가 없거나 만료되었습니다.");
      if (req.method === "POST" && action === "request") {
        if (row.owner === token) throw fail(409, "판매자는 구매자 요청을 보낼 수 없습니다.");
        if (row.buyer && row.buyer !== token) throw fail(409, "이미 다른 구매자가 요청한 인계입니다.");
        if (!row.buyer) db.prepare("UPDATE handovers SET buyer = ?, status = 'buyer_requested' WHERE code = ?").run(token, code);
      } else if (req.method === "POST" && action === "approve") {
        if (row.owner !== token) throw fail(403, "판매자만 승인할 수 있습니다.");
        if (row.status !== "buyer_requested" && row.status !== "seller_approved") throw fail(409, "구매자의 요청을 먼저 확인해주세요.");
        db.prepare("UPDATE handovers SET status = 'seller_approved' WHERE code = ?").run(code);
      } else if (req.method === "POST" && action === "complete") {
        if (row.buyer !== token) throw fail(403, "승인된 구매자만 완료할 수 있습니다.");
        if (!["seller_approved", "completed"].includes(row.status)) throw fail(409, "판매자 승인이 필요합니다.");
        db.prepare("UPDATE handovers SET status = 'completed' WHERE code = ?").run(code);
      } else if (req.method === "POST" && action === "withdraw") {
        if (row.buyer !== token) throw fail(403, "요청한 구매자만 취소할 수 있습니다.");
        if (row.status === "completed") throw fail(409, "이미 완료된 인계입니다.");
        db.prepare("UPDATE handovers SET buyer = NULL, status = 'waiting' WHERE code = ?").run(code);
        res.end(JSON.stringify({ code, status: "waiting" })); return;
      } else if (req.method === "DELETE" && !action) {
        if (row.owner !== token) throw fail(403, "판매자만 삭제할 수 있습니다.");
        db.prepare("DELETE FROM handovers WHERE code = ?").run(code);
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
        res.end(JSON.stringify({ code, status: row.status })); return;
      } else if (req.method !== "GET" || action || (row.owner !== token && row.buyer !== token)) {
        throw fail(403, "인계 접근 권한이 없습니다.");
      }
      row = db.prepare("SELECT * FROM handovers WHERE code = ?").get(code);
      res.end(JSON.stringify(metadata(row, token)));
    } catch (error) {
      res.writeHead(error.status ?? 500);
      res.end(JSON.stringify({ error: error.status ? error.message : "인계 서버 오류입니다. 잠시 후 다시 시도해주세요." }));
    }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  server.on("close", () => { clearInterval(timer); db.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = createHandoverServer({
    databasePath: resolve(process.env.HANDOVER_DB_PATH ?? "server/data/handovers.sqlite"),
    origins: (process.env.ALLOWED_ORIGINS ?? "http://localhost:19006,http://127.0.0.1:19006").split(",")
  });
  const port = Number(process.env.PORT ?? 19007);
  server.listen(port, process.env.HOST ?? "127.0.0.1", () => console.log(`Handover server listening on port ${port}`));
}
