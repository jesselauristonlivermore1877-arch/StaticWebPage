// dev_server.mjs ── 本機跑會員站 Worker（E325 測試用）：node:sqlite 當 D1、資料只在記憶體，不連正式站、不需要任何金鑰。
//   node dev_server.mjs [埠]     金鑰固定是 dev-admin／dev-feed（只在本機有用）。正式站用的程式就是 src/worker.js 同一份。
//   /__sql（POST，本機限定）：直接跑一段 SQL，測試拿來建會員、看資料表。
import http from "node:http";
import {DatabaseSync} from "node:sqlite";
import W from "./dev_entry.mjs";

const db = new DatabaseSync(":memory:");
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({results: db.prepare(sql).all(...args)}),
  run: async () => { const r = db.prepare(sql).run(...args); return {meta: {changes: Number(r.changes)}}; },
});
const DB = {prepare: sql => stmt(sql), batch: async L => { const out = []; db.exec("BEGIN"); try { for (const s of L) out.push(await s.run()); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } return out; }};
const env = {DB, ADMIN_TOKEN: "dev-admin", FEED_TOKEN: process.env.DEV_NO_FEED ? undefined : "dev-feed"};
const srv = http.createServer(async (q, r) => {
  const ch = []; for await (const c of q) ch.push(c);
  const body = Buffer.concat(ch);
  try {
    if (q.url === "/__sql") { const o = JSON.parse(body); r.end(JSON.stringify(db.prepare(o.sql).all(...(o.args || [])))); return; }
    const res = await W.fetch(new Request("http://127.0.0.1" + q.url, {method: q.method, headers: q.headers, body: ["GET", "HEAD"].includes(q.method) ? undefined : body}), env, {waitUntil() {}});
    r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(Buffer.from(await res.arrayBuffer()));
  } catch (e) { r.writeHead(599); r.end(String(e && e.stack || e)); }
});
srv.listen(+process.argv[2] || 0, "127.0.0.1", () => console.log("PORT " + srv.address().port));
