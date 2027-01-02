// gea-member ── GEA 會員區 Worker（Evans 2026-10-18 17:05 派工「預覽轉正式」；設計見 CustomerServiceANDSales TODO 同日段）
//   · 會員登入：① GEA 給的專屬登入連結（/login?k=…，打開後按「進入」才建 session，避免 LINE 預覽機器人吃掉名額）
//               ② LINE Login（設了 LINE_CHANNEL_ID／LINE_CHANNEL_SECRET 才開；第一次要先用專屬連結登入、按「綁定 LINE」）
//   · 每個會員最多 3 個裝置同時登入（第 4 個登入時踢掉最舊的）；到期或停用 → 所有頁面與資料都拿不到。
//   · 網頁與資料都在 D1 的 files／file_chunks（文字檔存原文、圖片存 base64，切塊 ≤ 1 MB：D1 一列上限 2 MB；10-18 部署時 API token 沒有 KV 權限，改用 D1），只有有效會員拿得到；index.html 送出前塞入 window.GEA_ME（姓名、到期日、是否管理者）。
//   · 管理 API（Bearer ADMIN_TOKEN 或管理者 session）：會員增刪改、重發連結、踢裝置；檔案上傳／列表／刪除；策略上下架表。
//   · 訂閱（Evans 10-19「留給客戶的當然是照訂閱，沒訂的連訊號圖都不能看」）：members.subs＝訂閱的策略代碼（逗號分隔，"*"＝全部）；
//     data_s_<代碼>.js（該策略的交易與權益）只發給有訂閱的會員或管理者，data_adm_*（原型研究完整版）只發給管理者，其他人一律 403。
//   · 在新裝置登入（10-26 18:15 總指揮本機 3）：管理者按「在新裝置登入」→ 一次性登入連結＋QR 碼（/o?t=…，10 分鐘有效、用一次就失效），
//     手機掃了按「進入」就登入；本機 member_push.py --login-link 也能把連結推到 Evans 自己的 TG。管理者與顧問（admin＝2；12-10 Evans：三位顧問共用一個帳號、手機也可能登）最多 MAX_SESS_ADMIN 台裝置。
//   · 會員自己的版面（10-26 19:15 總指揮本機 2）：prefs 表（會員 × 名稱），看盤區「儲存我的版面」PUT /api/prefs?k=watch；
//     送 index.html 時直接塞進 GEA_ME.prefs，任何裝置登入都載入同一份；沒存過才用預設。
//   · 登入連結與 session 只存 SHA-256 雜湊，資料庫外洩也拿不到可用的連結。
//   · 防誤刪（10-29 晚【新】總指揮一；Evans 誤把自己停用、靠 D1 手改救回）：任何人都不能停用、取消管理員、改成已到期、刪除「自己」和 Evans（EVANS_ID）；
//     最後一個有效管理員也不能被停用、取消管理員或刪除 —— 擋下回 403＋原因。刪除改軟刪除（members.deleted＝刪除時間），7 天內管理頁「已刪除」可一鍵還原，
//     超過 7 天才真的刪（管理 API 每次列名單時順手清）。救援：POST /api/admin/rescue（只認 header 的 Bearer ADMIN_TOKEN，不收管理者 session）
//     把 Evans 設回啟用＋管理員（已刪除的也救回、到期的延到 2099-12-31），並把一次性登入連結推到 Evans 的 TG（Worker secrets TG_BOT_TOKEN／TG_CHAT_ID）。
const COOKIE = "gea_s", LCOOKIE = "gea_ls", DAY = 86400, SESS_DAYS = 30, MAX_SESS = 3, MAX_SESS_ADMIN = 6, OTL_SEC = 600;
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
import qrcode from "./qrcode.js";
const rand = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest("SHA-256", typeof s === "string" ? enc.encode(s) : s));
const now = () => Math.floor(Date.now() / 1000);
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);          // 台北日期
const SEC = {"x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "x-robots-tag": "noindex, nofollow"};
const json = (o, st = 200, h = {}) => new Response(JSON.stringify(o), {status: st, headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SEC, ...h}});
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const cookie = (req, n) => { const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + n + "=([^;]+)")); return m ? m[1] : null; };
const setCookie = (n, v, age) => `${n}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const NAME_RE = /^[A-Za-z0-9_\-][A-Za-z0-9_.\-\/]{0,199}$/;
const EVANS_ID = "c00f2e16a59e", TRASH_DAYS = 7;

const SCHEMA = [
  // E325 備援（2027-01-01）：S 送來的台指期 1 分K（每小時一列，g＝第幾版：換月整段平移時換新版）、S 目前狀態、雲端備援算好的內容。會員的 API 只讀 bkp 與 feed_state.tick，K 棒原始檔不給會員
  "CREATE TABLE IF NOT EXISTS feed_hour(g INTEGER NOT NULL, h INTEGER NOT NULL, crc INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(g, h)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS feed_state(id INTEGER PRIMARY KEY, g INTEGER NOT NULL, bt INTEGER NOT NULL, at INTEGER NOT NULL, rx INTEGER NOT NULL, bk INTEGER NOT NULL, tick TEXT, roll TEXT)",
  "CREATE TABLE IF NOT EXISTS bkp(k TEXT PRIMARY KEY, ts INTEGER NOT NULL, e INTEGER NOT NULL, data TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY, name TEXT NOT NULL, contact TEXT, exp TEXT NOT NULL, on_ INTEGER NOT NULL DEFAULT 1, admin INTEGER NOT NULL DEFAULT 0, key_hash TEXT UNIQUE, line_sub TEXT UNIQUE, created INTEGER, last_seen INTEGER)",
  "CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY, member_id TEXT NOT NULL, created INTEGER NOT NULL, last INTEGER NOT NULL, ua TEXT)",
  "CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id, created)",
  "CREATE TABLE IF NOT EXISTS conf(name TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER)",
  "CREATE TABLE IF NOT EXISTS files(name TEXT PRIMARY KEY, ct TEXT, sha TEXT, size INTEGER, ts INTEGER, enc TEXT, chunks INTEGER)",
  "CREATE TABLE IF NOT EXISTS file_chunks(name TEXT NOT NULL, i INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(name, i))",
  "CREATE TABLE IF NOT EXISTS live(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, data TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, poll INTEGER NOT NULL DEFAULT 0, push INTEGER NOT NULL DEFAULT 0)",   // 每天的請求數（UTC 日，跟 Cloudflare 額度同一天）
  "CREATE TABLE IF NOT EXISTS prefs(member_id TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY(member_id, k))",   // 會員版面（10-26）
  "CREATE TABLE IF NOT EXISTS otl(h TEXT PRIMARY KEY, member_id TEXT NOT NULL, exp INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0)",   // 一次性登入連結（10-26）：只存雜湊
  "CREATE TABLE IF NOT EXISTS tg_log(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, prog TEXT NOT NULL, text TEXT NOT NULL, sent INTEGER NOT NULL)",   // E180-2 TG 警示總帳：只存第一行 120 字（不存一次性登入連結），留 30 天；W tg_digest --worker 拉
  "CREATE TABLE IF NOT EXISTS livek(k TEXT PRIMARY KEY, ts INTEGER NOT NULL, data TEXT NOT NULL)",   // 訊號區／原型研究盤中即時（10-19 Evans）：s_<代碼>＝那支策略（照訂閱）、adm＝原型研究全部（只給管理者）   // 看盤區盤中即時（10-19 Evans）：本機 tools/live_push.py 每根新K推一次（gzip JSON，base64）
];

// ───────── 檔案（D1）：文字檔存原文（切 300,000 字，中文全形最多 0.9 MB）、其他存 base64（切 900,000 字）─────────
const isText = ct => /^text\/|^application\/(json|javascript)/.test(ct);
function b64(buf) { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(t) { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
async function filePut(env, name, buf, ct) {
  const text = isText(ct), str = text ? new TextDecoder().decode(buf) : b64(buf), step = text ? 300000 : 900000;
  const parts = []; for (let i = 0; i < str.length || i === 0; i += step) parts.push(str.slice(i, i + step));
  const meta = {ct, sha: await sha(buf), size: buf.byteLength, ts: now()};
  await env.DB.batch([
    env.DB.prepare("DELETE FROM file_chunks WHERE name = ?").bind(name),
    ...parts.map((d, i) => env.DB.prepare("INSERT INTO file_chunks(name, i, data) VALUES(?,?,?)").bind(name, i, d)),
    env.DB.prepare("INSERT INTO files(name, ct, sha, size, ts, enc, chunks) VALUES(?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET ct = excluded.ct, sha = excluded.sha, size = excluded.size, ts = excluded.ts, enc = excluded.enc, chunks = excluded.chunks")
      .bind(name, ct, meta.sha, meta.size, meta.ts, text ? "t" : "b", parts.length),
  ]);
  return meta;
}
async function fileGet(env, name, metaOnly = false) {
  const m = await env.DB.prepare("SELECT * FROM files WHERE name = ?").bind(name).first();
  if (!m || metaOnly) return m ? {meta: m} : null;
  const r = await env.DB.prepare("SELECT data FROM file_chunks WHERE name = ? ORDER BY i").bind(name).all();
  const str = r.results.map(x => x.data).join("");
  return {meta: m, body: m.enc === "t" ? str : unb64(str)};
}
// 12-23 Evans（經總指揮）：訊號價本來就是給已訂閱的、管理者看全部 → 伺服器端依訂閱過濾後下發，沒訂的策略不送出（不是前端藏）。
//   /data_sub_<k>.json ＝ D1 的 data_adm_<k>.json 只留 {made, sig 裡已訂閱的策略代碼}；k 只認白名單（zzsig＝test.mjs 自測用，不碰正式檔）。
//   管理者可帶 ?as=GEA5,GEA6（?as=none＝沒訂閱）模擬會員視角，方便實登驗收；會員帶 ?as 無效。
//   12-26 E237：pair＝會員站「一多一空」清單（{made, end, pairs:[{codes:[多,空], …}]}），兩支都有訂閱的組合才送；其他組連代碼都不送（zzpair＝自測用）。
const SUB_FILES = {sigpx: 1, pair: 1, zzsig: 1, zzpair: 1};
async function subFile(req, env, s, k) {
  const r = await fileGet(env, "data_adm_" + k + ".json");
  if (!r) return json({error: "找不到"}, 404);
  let d;
  try { d = JSON.parse(typeof r.body === "string" ? r.body : new TextDecoder().decode(r.body)); } catch (e) { return json({error: "檔案格式錯"}, 500); }
  const as = s.admin === 1 ? new URL(req.url).searchParams.get("as") : null;
  const subs = as != null ? as.split(",").map(x => x.trim()).filter(x => x && x !== "none") : subsOf(s);
  const all = subs.includes("*"), sig = {};
  if (Array.isArray(d.pairs)) return json({made: d.made, end: d.end, pairs: d.pairs.filter(p => Array.isArray(p.codes) && p.codes.length === 2 && (all || p.codes.every(c => subs.includes(c)))), view: all ? "*" : subs});
  for (const [c, v] of Object.entries(d.sig || {})) if (all || subs.includes(c)) sig[c] = v;
  return json({made: d.made, sig, view: all ? "*" : subs});
}
let ready = false;
async function init(env) {
  if (ready) return;
  await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
  const cols = (await env.DB.prepare("PRAGMA table_info(members)").all()).results.map(c => c.name);
  if (!cols.includes("subs")) await env.DB.prepare("ALTER TABLE members ADD COLUMN subs TEXT NOT NULL DEFAULT ''").run();   // 10-19 加：舊會員預設沒訂閱
  if (!cols.includes("deleted")) await env.DB.prepare("ALTER TABLE members ADD COLUMN deleted INTEGER").run();               // 10-29 加：軟刪除時間（NULL＝沒刪）
  ready = true;
}
const PREF_K = /^[a-z0-9_]{1,30}$/;
const LIVE_K = /^(adm|tick|dash|dbars|rp|s_[A-Za-z0-9_]{1,40})$/;   // tick＝形成中那根（逐筆跳，10-19；所有會員）；dash＝看盤區盤勢儀表側欄、dbars＝側欄個股當日 1 分線（10-28；所有會員）；rp＝盤中即時復盤（12-04 E83；所有會員）
const okDay = d => { const t = /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? Date.parse(d + "T00:00:00Z") : NaN; return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === d; };   // E206：到期日要是真的日期（2026-99-99、2026-02-30 不收）
const SUB_RE = /^(\*|[A-Za-z0-9_]{1,40}(,[A-Za-z0-9_]{1,40}){0,49})?$/;
const subsOf = s => s.admin === 1 ? ["*"] : String(s.subs || "").split(",").filter(Boolean);
const ROLE = a => a === 1 ? "admin" : a === 2 ? "advisor" : "member";            // 12-10 E116：顧問＝admin 2（isAdmin／canFile 只認 1 → 沒有管理權、拿不到 data_adm_*）
const adminVal = v => Number(v) === 2 ? 2 : v ? 1 : 0;
function canFile(s, name) {                                                       // 依訂閱擋檔：策略資料看訂閱、原型研究完整版只給管理者
  if (s.admin === 1) return true;
  if (name.startsWith("data_adm_")) return false;
  if (name.startsWith("img/")) return false;                                      // E206-05：客戶選單的策略績效圖（舊報價單），只有管理者的頁面用得到
  const m = name.match(/^data_s_([A-Za-z0-9_]+)\.js$/);
  if (m) return canCode(s, m[1]);
  return true;
}
function canCode(s, code) { const a = subsOf(s); return a.includes("*") || a.includes(code); }
/* E206-05（總指揮 12-24 裁示：改成後端依訂閱發，前端藏起來不算）：同一個網址，管理者拿原檔，其他人拿依訂閱過濾過的內容。
   data_signal.js＝只留 K 棒（span、k60、k5）＋這位會員看得到的策略代碼；324 格績效、逐月損益不送。用「只挑要的欄位」，以後產檔多了新欄位也不會漏出去。
   data_menu.js＝只留訂閱的策略（拿掉研究格點 id）與成分全部訂閱的組合；沒訂閱＝空清單。 */
const VIEW_FILES = {
  "data_signal.js": async (env, s, body) => {
    const pick = (k, end) => { const i = body.indexOf('"' + k + '":'), j = i < 0 ? -1 : body.indexOf(end, i); return j < 0 ? null : body.slice(i, j + 1); };   // span 是陣列、k60／k5 是一層物件（裡面沒有大括號）→ 到第一個結尾符號為止；不整包解析，2 MB 解析會吃太多 CPU
    const parts = [pick("span", "]"), pick("k60", "}"), pick("k5", "}")];
    if (parts.some(x => !x)) throw new Error("data_signal.js 欄位格式變了，會員版產不出來");
    return "window.SIG={" + parts.join(",") + ',"ids":' + JSON.stringify(await myCodes(env, s)) + "};\n";
  },
  "data_menu.js": async (env, s, body) => {
    const d = JSON.parse(body.slice(body.indexOf("=") + 1).trim().replace(/;$/, ""));
    const strats = (d.strats || []).filter(x => canCode(s, x.code)).map(({id, ...x}) => x);
    return "window.MENU=" + JSON.stringify({strats, infra: [], slots: [], packs: (d.packs || []).filter(p => p.codes.every(c => canCode(s, c))), date: d.date, src: d.src}) + ";\n";
  },
};
async function myCodes(env, s) {                                                  // 這位會員看得到、而且有資料檔的策略代碼（"_" 的下一個字元是 "`" → 用範圍查，不掃整張表）
  const r = await env.DB.prepare("SELECT name FROM files WHERE name >= 'data_s_' AND name < 'data_s`' ORDER BY name").all();
  return r.results.map(x => (x.name.match(/^data_s_([A-Za-z0-9_]+)\.js$/) || [])[1]).filter(c => c && canCode(s, c));
}
async function serveView(req, env, s, name) {
  const m = await fileGet(env, name, true); if (!m) return new Response("找不到", {status: 404, headers: SEC});
  const etag = `"${m.meta.sha}.${(await sha(subsOf(s).join(",") + "|" + (await myCodes(env, s)).join(","))).slice(0, 16)}"`;   // 訂閱或策略清單一變，快取就失效
  const h = {etag, "cache-control": "private, no-cache", ...SEC};
  if (inm(req) === etag) return new Response(null, {status: 304, headers: h});
  return new Response(await VIEW_FILES[name](env, s, (await fileGet(env, name)).body), {headers: {"content-type": m.meta.ct, ...h}});
}

// ───────── 頁面（登入、到期、錯誤）─────────
function page(title, body, st = 200, h = {}) {
  return new Response(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title><link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 42 42'><rect width='42' height='42' rx='8' fill='%231F1E1A'/><rect x='2.5' y='27.5' width='11' height='11' rx='1.4' fill='%23E0B158'/><rect x='15.5' y='27.5' width='11' height='11' rx='1.4' fill='%238F7440'/><rect x='15.5' y='14.5' width='11' height='11' rx='1.4' fill='%23E0B158'/><rect x='28.5' y='27.5' width='11' height='11' rx='1.4' fill='%238F7440'/><rect x='28.5' y='14.5' width='11' height='11' rx='1.4' fill='%238F7440'/><rect x='28.5' y='1.5' width='11' height='11' rx='1.4' fill='%23E0B158'/></svg>" type="image/svg+xml"><link rel="apple-touch-icon" href="data:image/png;base64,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">
<style>:root{--bg:#07090c;--panel:#121821;--line:#26303d;--tx:#d5dde7;--mut:#8593a3;--acc:#f0b429}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;background:radial-gradient(circle at 30% 20%,#1d2633,var(--bg));color:var(--tx);font:15px/1.6 "Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif}
.box{width:420px;max-width:100%;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:26px}h1{margin:0 0 4px;font-size:22px;color:var(--acc)}.note{font-size:13px;color:var(--mut)}
.btn{display:block;width:100%;padding:12px;border:none;border-radius:8px;font-weight:700;font-size:15px;margin-top:14px;text-align:center;text-decoration:none;cursor:pointer;font-family:inherit}.line{background:#06c755;color:#fff}.go{background:var(--acc);color:#111}.err{color:#ff6b6b}</style></head>
<body><div class="box"><svg viewBox="17 17 66 66" width="72" height="72" role="img" aria-label="GEA" style="display:block;margin:0 0 14px"><rect x="18.00" y="62.00" width="20.00" height="20.00" rx="2.60" fill="#E0B158"/><path fill="#1F1E1A" transform="translate(21.819 78.000) scale(0.008054 -0.008054)" d="M797 -20C1179 -20 1453 218 1453 616V812H814V553H1112C1108 391 997 290 800 290C575 290 443 457 443 747C443 1035 582 1200 799 1200C946 1200 1046 1127 1080 1004H1437C1400 1301 1135 1510 793 1510C396 1510 82 1229 82 742C82 271 371 -20 797 -20Z"/><rect x="40.00" y="40.00" width="20.00" height="20.00" rx="2.60" fill="#E0B158"/><path fill="#1F1E1A" transform="translate(44.902 56.000) scale(0.008054 -0.008054)" d="M116 0H1149V288H469V612H1096V894H469V1202H1150V1490H116Z"/><rect x="40.00" y="62.00" width="20.00" height="20.00" rx="2.60" fill="#8F7440"/><path fill="#F3E3C2" transform="translate(43.654 78.000) scale(0.008054 -0.008054)" d="M559 0H1031L1529 1490H1137L938 839C888 669 843 488 797 289C749 487 702 670 651 839L444 1490H47Z"/><rect x="62.00" y="18.00" width="20.00" height="20.00" rx="2.60" fill="#E0B158"/><path fill="#1F1E1A" transform="translate(65.654 34.000) scale(0.008054 -0.008054)" d="M47 0H439L536 317H1032L1133 0H1529L1017 1490H544ZM619 587 639 651C688 820 732 1008 777 1209C825 1009 874 821 926 651L946 587Z"/><rect x="62.00" y="40.00" width="20.00" height="20.00" rx="2.60" fill="#8F7440"/><path fill="#F3E3C2" transform="translate(65.686 56.000) scale(0.008054 -0.008054)" d="M116 0H478V617C478 711 468 873 456 1050C539 872 594 760 682 617L1063 0H1452V1490H1090V856C1090 752 1101 581 1111 432C1048 594 986 707 920 817L504 1490H116Z"/><rect x="62.00" y="62.00" width="20.00" height="20.00" rx="2.60" fill="#8F7440"/><path fill="#F3E3C2" transform="translate(66.556 78.000) scale(0.008054 -0.008054)" d="M691 -20C1060 -20 1280 149 1280 432C1280 670 1113 814 825 877L696 907C563 937 476 981 476 1073C476 1156 549 1217 690 1217C832 1217 911 1154 921 1046H1260C1256 1322 1036 1510 691 1510C353 1510 111 1325 111 1049C111 825 267 696 524 637L682 600C845 563 923 518 923 433C923 338 833 273 687 273C526 273 419 347 411 492H72C78 148 318 -20 691 -20Z"/></svg><h1>GEA 量化交易 會員區</h1>${body}</div></body></html>`, {status: st, headers: {"content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...SEC, ...h}});
}
function loginPage(env, msg = "", st = 200) {
  const line = env.LINE_CHANNEL_ID && env.LINE_CHANNEL_SECRET;
  return page("GEA 會員登入", `<div class="note">看盤區、訊號區、程式績效只開放給付費會員。</div>
${msg ? `<p class="err">${msg}</p>` : ""}
${line ? `<a class="btn line" href="/auth/line">用 LINE 登入</a><div class="note" style="margin-top:6px">第一次請先用 GEA 給你的專屬登入連結進入，再按右上角「綁定 LINE」，之後就能直接用 LINE 登入。</div>`
       : `<p>請用 GEA 給你的<b>專屬登入連結</b>進入。</p>`}
<div class="note" style="margin-top:16px;border-top:1px solid var(--line);padding-top:10px">連結遺失、換手機或會員到期，請聯絡 GEA。</div>`, st);
}
const expiredPage = m => { const off = !m.on_ || !!m.deleted;                       // E206：停用的標題與說明跟「到期」分開寫
  return page(off ? "GEA 會員已停用" : "GEA 會員已到期", `<p class="err"><b>${off ? "會員已停用" : "會員已到期"}</b>${off ? "" : `（到期日 ${esc(m.exp)}）`}。</p><p class="note">${off ? "請聯絡 GEA。" : "續約後由 GEA 延長到期日，重新整理就能進入。"}</p><a class="btn go" href="/logout">回登入畫面</a>`, 403); };

// ───────── 身分 ─────────
const valid = m => m && m.on_ === 1 && !m.deleted && m.exp >= today();
async function session(req, env) {
  const sid = cookie(req, COOKIE); if (!sid || !/^[0-9a-f]{64}$/.test(sid)) return null;
  const r = await env.DB.prepare("SELECT s.sid, s.created AS s_created, s.last AS s_last, m.* FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.sid = ?").bind(await sha(sid)).first();
  if (!r) return null;
  const t = now();
  if (t - r.s_created > SESS_DAYS * DAY) { await env.DB.prepare("DELETE FROM sessions WHERE sid = ?").bind(r.sid).run(); return null; }
  if (t - r.s_last > 600) await env.DB.batch([env.DB.prepare("UPDATE sessions SET last = ? WHERE sid = ?").bind(t, r.sid), env.DB.prepare("UPDATE members SET last_seen = ? WHERE id = ?").bind(t, r.id)]);
  return r;
}
async function newSession(env, req, m, to = "/") {
  const sid = rand(), h = await sha(sid), t = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions(sid, member_id, created, last, ua) VALUES(?,?,?,?,?)").bind(h, m.id, t, t, (req.headers.get("user-agent") || "").slice(0, 160)),
    env.DB.prepare("DELETE FROM sessions WHERE member_id = ? AND sid NOT IN (SELECT sid FROM sessions WHERE member_id = ? ORDER BY created DESC LIMIT ?)").bind(m.id, m.id, m.admin === 1 || m.admin === 2 ? MAX_SESS_ADMIN : MAX_SESS),
    env.DB.prepare("UPDATE members SET last_seen = ? WHERE id = ?").bind(t, m.id),
  ]);
  return new Response(null, {status: 302, headers: {location: to, "set-cookie": setCookie(COOKIE, sid, SESS_DAYS * DAY), "cache-control": "no-store", ...SEC}});
}
function same(a, b) { if (!a || !b || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
async function isAdmin(req, env, s) {
  const a = req.headers.get("authorization") || "";
  if (a.startsWith("Bearer ") && env.ADMIN_TOKEN && same(a.slice(7), env.ADMIN_TOKEN)) return true;
  if (s === undefined) s = await session(req, env);
  return !!(s && valid(s) && s.admin === 1 && (req.method === "GET" || (req.headers.get("content-type") || "").startsWith("application/json") || req.headers.get("x-gea") === "1"));
}

// ───────── LINE Login（OpenID Connect）─────────
async function lineStart(req, env, url) {
  if (!(env.LINE_CHANNEL_ID && env.LINE_CHANNEL_SECRET)) return loginPage(env, "LINE 登入尚未開通。", 404);
  let mode = "l";
  if (url.searchParams.get("bind") === "1") { const s = await session(req, env); if (!s || !valid(s)) return loginPage(env, "請先登入再綁定 LINE。", 401); mode = "b"; }
  const st = rand(16);
  const q = new URLSearchParams({response_type: "code", client_id: env.LINE_CHANNEL_ID, redirect_uri: url.origin + "/auth/line/cb", state: st, scope: "openid profile"});
  return new Response(null, {status: 302, headers: {location: "https://access.line.me/oauth2/v2.1/authorize?" + q, "set-cookie": setCookie(LCOOKIE, mode + st, 600), "cache-control": "no-store"}});
}
async function lineCallback(req, env, url) {
  if (!(env.LINE_CHANNEL_ID && env.LINE_CHANNEL_SECRET)) return loginPage(env, "LINE 登入尚未開通。", 404);
  const c = cookie(req, LCOOKIE) || "", code = url.searchParams.get("code"), st = url.searchParams.get("state");
  if (!code || !st || !same(c.slice(1), st)) return loginPage(env, "LINE 登入逾時或來源不符，請再試一次。", 400);
  const tok = await fetch("https://api.line.me/oauth2/v2.1/token", {method: "POST", headers: {"content-type": "application/x-www-form-urlencoded"},
    body: new URLSearchParams({grant_type: "authorization_code", code, redirect_uri: url.origin + "/auth/line/cb", client_id: env.LINE_CHANNEL_ID, client_secret: env.LINE_CHANNEL_SECRET})}).then(r => r.json()).catch(() => ({}));
  if (!tok.id_token) return loginPage(env, "LINE 登入失敗（取不到身分），請再試一次。", 502);
  const v = await fetch("https://api.line.me/oauth2/v2.1/verify", {method: "POST", headers: {"content-type": "application/x-www-form-urlencoded"},
    body: new URLSearchParams({id_token: tok.id_token, client_id: env.LINE_CHANNEL_ID})}).then(r => r.json()).catch(() => ({}));
  if (!v.sub) return loginPage(env, "LINE 身分驗證失敗，請再試一次。", 502);
  const clear = setCookie(LCOOKIE, "", 0);
  if (c[0] === "b") {
    const s = await session(req, env); if (!s || !valid(s)) return loginPage(env, "請先登入再綁定 LINE。", 401);
    const other = await env.DB.prepare("SELECT id FROM members WHERE line_sub = ? AND id <> ?").bind(v.sub, s.id).first();
    if (other) return page("綁定失敗", `<p class="err">這個 LINE 帳號已綁定別的會員。</p><a class="btn go" href="/">回會員區</a>`, 409, {"set-cookie": clear});
    await env.DB.prepare("UPDATE members SET line_sub = ? WHERE id = ?").bind(v.sub, s.id).run();
    return new Response(null, {status: 302, headers: {location: "/#bound", "set-cookie": clear}});
  }
  const m = await env.DB.prepare("SELECT * FROM members WHERE line_sub = ?").bind(v.sub).first();
  if (!m) return loginPage(env, "這個 LINE 帳號還沒綁定會員。請先用 GEA 給你的專屬登入連結進入，再按「綁定 LINE」。", 403);
  if (!valid(m)) return expiredPage(m);
  return newSession(env, req, m);
}

// ───────── 請求數（總指揮 2026-10-19 11:15 本機段 4：Workers 免費額度每天 10 萬次，UTC 00:00＝台灣 08:00 歸零）─────────
//   記在記憶體、每 20 次或 30 秒併一次寫進 D1（isolate 被回收時沒寫進去的會少算，管理頁寫「約」）；poll＝/api/live 輪詢、push＝live_push 上傳。
const USE = {d: "", n: 0, poll: 0, push: 0, at: 0};
const flushUse = (env, u) => env.DB.prepare("INSERT INTO usage(day, n, poll, push) VALUES(?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET n = n + excluded.n, poll = poll + excluded.poll, push = push + excluded.push")
  .bind(u.d, u.n, u.poll, u.push).run().catch(() => {});
function countUse(env, ctx, path) {
  const d = new Date().toISOString().slice(0, 10), now = Date.now(), later = p => ctx && ctx.waitUntil ? ctx.waitUntil(p) : p;
  const take = () => { const u = {...USE}; USE.n = USE.poll = USE.push = 0; USE.at = now; return u; };
  if (USE.d && USE.d !== d && USE.n) later(flushUse(env, take()));
  USE.d = d; USE.n++;
  if (path === "/api/live") USE.poll++; else if (path === "/api/admin/live") USE.push++;
  if (!USE.at) USE.at = now;
  if (USE.n >= 20 || now - USE.at > 30000) later(flushUse(env, take()));
}

// ───────── 備援（E325，2027-01-01）：W 停掉時，看盤區台指期與訊號區改用 S 的行情＋雲端計算 ─────────
//   W、S、雲端各寫各的格子：W 寫 live／livek（照舊，一個字都沒改）；S 寫 feed_hour／feed_state；雲端寫 bkp。讀的時候才決定發哪一份 → 不會搶寫。
//   判斷只比「資料自己的時間」，不看行事曆：S 有比 W 新的 K 棒、而且 W 該推卻超過 3 分鐘沒推＝W 停了。休市日 S 也沒有新資料 → 不會誤判。
//   發哪一份＝資料時間比較新的那份，同時間用 W 的 → 畫面不會倒退；W 一追上就自動讓回。
//   S 的接口 PUT /api/feed/txf 用另一把金鑰 FEED_TOKEN：只能寫 feed_hour／feed_state，回應只有它自己送過的時間與檢查碼；管理 API、會員 API 都不認這把。
const BK_TICK = 45, BK_LIVE = 180, BK_FRESH = 600, BK_ROLL = 1200, BK_TICK_TTL = 30;   // 秒：W 逐筆落後多久算停、整分鐘落後多久算停、S 的K多舊就不接手、W 換月重算中最多等多久、S 逐筆多舊就不發
const FEED_KEEP = 135 * DAY;
// 主從設定（01-01 Evans 希望以後「不再依賴 W」；預設 w，改成 cloud 要 Evans 同意）：wrangler.toml [vars] FEED_MAIN
//   w＝W 主要、雲端備援；cloud＝雲端主要、W 備援：S 有新的就一直算、一直發雲端的，雲端落後 W 超過 BK_LIVE 秒（逐筆 BK_TICK 秒）才改發 W。
const cloudMain = env => env.FEED_MAIN === "cloud";
const twNow = () => now() + 8 * 3600;                                          // 台北時間當 UTC 存（同 live_push 的 t）
const atSec = a => { const t = Date.parse(String(a || "").slice(0, 19) + "Z"); return isNaN(t) ? 0 : t / 1000; };
/* t（K 棒結束時間）屬於哪一盤的開盤；不在交易時段回 0 */
function sessOpen(t) {
  const d = t - t % DAY, m = (t - d) / 60;
  if (m > 525 && m <= 825) return d + 525 * 60;
  if (m > 900) return d + 900 * 60;
  return m <= 300 ? d - DAY + 900 * 60 : 0;
}
/* W 推的內容是 gzip JSON，最前面就是 {"end":…}（換月重算中是 {"rolling":1…}）→ 只解開頭，不整包解；同一份只解一次 */
const HEADS = new Map();
async function gzHead(key, b) {
  if (HEADS.has(key)) return HEADS.get(key);
  let txt = "";
  try {
    const ds = new DecompressionStream("gzip"), w = ds.writable.getWriter(), r = ds.readable.getReader();
    w.write(unb64(b.slice(0, b.length - b.length % 4))).catch(() => {}); w.close().catch(() => {});
    const dec = new TextDecoder();
    while (txt.length < 60) { const x = await r.read(); if (x.done) break; txt += dec.decode(x.value, {stream: true}); }
    r.cancel().catch(() => {});
  } catch (e) { /* 只拿到一半就壞掉也沒關係，前面解出來的夠用 */ }
  const m = txt.match(/^\{"end":\s*(\d+)\D/), o = {end: m ? +m[1] : 0, rolling: txt.startsWith('{"rolling"')}; o.bad = !o.end && !o.rolling;   // bad＝W 推了但讀不出時間 → 一律當 W 正常，不接手
  if (HEADS.size > 200) HEADS.clear();
  HEADS.set(key, o);
  return o;
}
const feedState = env => env.DB.prepare("SELECT g, bt, at, rx, bk, tick, roll FROM feed_state WHERE id = 1").first();
const HEAD_SQL = {live: "SELECT ts, substr(data, 1, 2000) AS hd FROM live WHERE id = 1", k: "SELECT ts, substr(data, 1, 2000) AS hd FROM livek WHERE k = ?"};
/* W 那一格現在的樣子：k＝null 整分鐘那份；其他＝livek 的 k */
async function wHead(env, k) {
  const r = await (k == null ? env.DB.prepare(HEAD_SQL.live) : env.DB.prepare(HEAD_SQL.k).bind(k)).first();
  return r ? {ts: r.ts, ...(await gzHead((k || "") + ":" + r.ts, r.hd))} : {ts: 0, end: 0, rolling: false};
}
/* 要不要雲端算：S 的 K 比 W 新，而且 W 的下一根早就該到了（＝W 停了）；雲端主要時，S 有新的就要 */
function wDown(env, w, f) {
  if (!f || !f.bt || twNow() - f.bt > BK_FRESH) return false;                  // S 也停了（或休市）→ 沒有東西可以接手
  if (cloudMain(env)) return true;
  if (w.bad) return false;
  if (w.rolling) return now() - Math.floor(w.ts / 1000) > BK_ROLL;
  return f.bt > w.end && twNow() - (Math.max(w.end, sessOpen(f.bt)) + 60) >= BK_LIVE;
}
async function feedPut(req, env) {
  const a = req.headers.get("authorization") || "";
  if (!env.FEED_TOKEN) return json({error: "備援接口還沒開"}, 503);
  if (!(a.startsWith("Bearer ") && same(a.slice(7), env.FEED_TOKEN))) return json({error: "金鑰不對"}, 401);
  if (req.method !== "PUT") return json({error: "請用 PUT"}, 405);
  const txt = await req.text();
  if (txt.length > 400 * 1024) return json({error: "一次最多 400 KB"}, 413);
  let o; try { o = JSON.parse(txt); } catch (e) { return json({error: "不是 JSON"}, 400); }
  if (!o || typeof o !== "object") return json({error: "格式不對"}, 400);
  const db = env.DB, f = (await feedState(env)) || {g: 0, bt: 0, at: 0, rx: 0, bk: 0, tick: null, roll: null}, tn = twNow(), ops = [];
  const px = v => Number.isFinite(v) && v > 0 && v < 1e6;
  let g = f.g, bt = f.bt;
  if (o.hours != null) {
    if (!Array.isArray(o.hours) || o.hours.length > 120 || ![f.g, f.g + 1].includes(o.g) || o.g < 1) return json({error: "hours／g 不對", g: f.g}, 409);
    const rows = [];
    for (const x of o.hours) {
      if (!Array.isArray(x) || !Number.isInteger(x[0]) || x[0] % 3600 || !Number.isInteger(x[1]) || !Array.isArray(x[2]) || !x[2].length || x[2].length > 60) return json({error: "hours 格式不對"}, 400);
      let last = 0;
      for (const b of x[2]) {
        if (!Array.isArray(b) || b.length !== 6 || !Number.isInteger(b[0]) || b[0] % 60 || b[0] - b[0] % 3600 !== x[0] || b[0] <= last || b[0] > tn + 120 || b[0] < tn - 2 * FEED_KEEP
            || !px(b[1]) || !px(b[2]) || !px(b[3]) || !px(b[4]) || b[2] < b[3] || !(Number.isInteger(b[5]) && b[5] >= 0)) return json({error: "K 棒不合理"}, 400);
        last = b[0];
      }
      rows.push({h: x[0], c: x[1], d: JSON.stringify(x[2])});
      if (o.g === f.g && last > bt) bt = last;
    }
    if (o.begin === 1) ops.push(db.prepare("DELETE FROM feed_hour WHERE g <> ?").bind(f.g));
    if (rows.length) ops.push(db.prepare("INSERT INTO feed_hour(g, h, crc, data) SELECT ?1, json_extract(value, '$.h'), json_extract(value, '$.c'), json_extract(value, '$.d') FROM json_each(?2) WHERE true ON CONFLICT(g, h) DO UPDATE SET crc = excluded.crc, data = excluded.data")
      .bind(o.g, JSON.stringify(rows)));
  }
  if (o.commit != null) {                                                       // 新的一版送齊了才切過去，切換前雲端讀到的都是完整的舊版
    if (o.commit !== f.g + 1) return json({error: "commit 的版號不對", g: f.g}, 409);
    const m = await db.prepare("SELECT data FROM feed_hour WHERE g = ? ORDER BY h DESC LIMIT 1").bind(o.commit).first();
    if (!m) return json({error: "新的一版是空的", g: f.g}, 409);
    g = o.commit; bt = JSON.parse(m.data).at(-1)[0];
    ops.push(db.prepare("DELETE FROM feed_hour WHERE g <> ?").bind(g));
  }
  // 逐筆：W 的逐筆落後 S 超過 BK_TICK 秒＝W 停了（兩邊的 at 都是 S 那台 datafeed 寫的，同一個時鐘）
  let {at, bk, tick, rx, roll} = f;
  if (o.roll != null) {                                                         // datafeed 的換月紀錄（接縫時間、價差），雲端算「量縮竭盡」要用
    if (!Array.isArray(o.roll) || o.roll.length > 60 || !o.roll.every(x => x && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d$/.test(x.label) && (x.diff == null || Number.isFinite(x.diff)))) return json({error: "換月紀錄不合理"}, 400);
    roll = JSON.stringify(o.roll.map(x => ({label: x.label, diff: x.diff ?? null})));
  }
  const wt = await db.prepare("SELECT data FROM livek WHERE k = 'tick'").first();
  let wat = 0; try { wat = wt ? atSec(JSON.parse(new TextDecoder().decode(unb64(wt.data))).at) : 0; } catch (e) { /* 壞掉當沒有 */ }
  if (o.tick != null) {
    const t = o.tick, ta = atSec(t.at);
    if (!Number.isInteger(t.t) || ![t.o, t.h, t.l, t.c].every(px) || !Number.isFinite(t.v) || Math.abs(ta - tn) > 120) return json({error: "逐筆不合理"}, 400);
    const down = cloudMain(env) || ta - wat > BK_TICK;
    if (down || wat >= at) {                                                    // 後半：W 追過 S 最後發出去的那筆才讓回，不然畫面會倒退幾秒
      bk = down ? 1 : 0; at = ta; rx = Date.now();
      tick = JSON.stringify({t: t.t, o: t.o, h: t.h, l: t.l, c: t.c, v: t.v, at: String(t.at).slice(0, 19)});
    }
  }
  if (o.hours != null || o.commit != null || o.tick != null || roll !== f.roll)
    ops.push(db.prepare("INSERT INTO feed_state(id, g, bt, at, rx, bk, tick, roll) VALUES(1,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET g = excluded.g, bt = excluded.bt, at = excluded.at, rx = excluded.rx, bk = excluded.bk, roll = excluded.roll, tick = excluded.tick").bind(g, bt, at, rx, bk, tick, roll));
  if (bt - bt % DAY > f.bt - f.bt % DAY && f.bt) ops.push(db.prepare("DELETE FROM feed_hour WHERE h < ?").bind(bt - FEED_KEEP));   // 換日時清一次太舊的
  if (ops.length) await db.batch(ops);
  const out = {g, bt, fast: bk === 1};
  if (o.hello === 1) out.hours = (await db.prepare("SELECT h, crc FROM feed_hour WHERE g = ? ORDER BY h").bind(g).all()).results.map(x => [x.h, x.crc]);
  return json(out);
}
/* 會員讀即時：回 {src: "w"|"b", id, load()}；id＝給網頁比對有沒有變的字串（W 的照舊是 ts） */
async function pickLive(env, k) {
  const sql = k == null ? "SELECT ts FROM live WHERE id = 1" : "SELECT ts FROM livek WHERE k = ?", bound = p => k == null ? p : p.bind(k);
  const W = async () => { const m = await bound(env.DB.prepare(sql)).first();
    return m ? {src: "w", id: String(m.ts), load: async () => { const r = await bound(env.DB.prepare(sql.replace("ts", "ts, data"))).first(); return {id: String(r.ts), body: unb64(r.data)}; }} : null; };
  if (k === "tick") {
    const f = await feedState(env);
    if (!f || f.bk !== 1 || !f.tick) return W();
    const r = await env.DB.prepare("SELECT ts, data FROM livek WHERE k = 'tick'").first();
    let wat = 0; try { wat = r ? atSec(JSON.parse(new TextDecoder().decode(unb64(r.data))).at) : 0; } catch (e) { /* 壞掉當沒有 */ }
    if (cloudMain(env) ? wat - f.at > BK_TICK : wat >= f.at) return W();
    if (Date.now() - f.rx > BK_TICK_TTL * 1000) return null;                    // S 也停了：不發舊的
    return {src: "b", id: "b" + f.rx, load: async () => ({id: "b" + f.rx, body: f.tick})};
  }
  if (k != null && k !== "adm" && !k.startsWith("s_")) return W();              // 盤中資金、個股、復盤沒有備援
  const b = await env.DB.prepare("SELECT ts, e FROM bkp WHERE k = ?").bind(k || "live").first();
  if (!b) return W();
  const w = await wHead(env, k);
  let ref = w.end;
  if (k != null && k !== "adm") ref = Math.max(ref, (await wHead(env, "adm")).end);   // s_<代碼> 交易沒變就不重推 → 新舊看同一輪最後推的 adm
  if (cloudMain(env)) { if (ref - b.e >= BK_LIVE) return W(); }                 // 雲端主要：只差一兩根時不換來換去，落後 3 分鐘才當雲端停了
  else {
  const roll = w.rolling && now() - Math.floor(w.ts / 1000) <= BK_ROLL;         // W 換月重算中：照 W 的（網頁顯示「換月重算中」）
  if (roll || w.bad || ref >= b.e) return W();
  }
  return {src: "b", id: "b" + b.ts, load: async () => { const r = await env.DB.prepare("SELECT ts, data FROM bkp WHERE k = ?").bind(k || "live").first(); return {id: "b" + r.ts, body: unb64(r.data)}; }};
}
async function sendLive(env, k, v) {
  const p = await pickLive(env, k), h = {"cache-control": "no-store", ...SEC};
  if (!p) return new Response(null, {status: 204, headers: h});
  const main = cloudMain(env), feedK = k == null || k === "tick" || k === "adm" || k.startsWith("s_");
  if (p.src === "b") h["x-live-src"] = main ? "cloud" : "backup";               // backup＝正在用備援；cloud／w-backup 只有雲端主要時才會出現
  else if (main && feedK) h["x-live-src"] = "w-backup";
  if (p.id === v) return new Response(null, {status: 204, headers: {...h, "x-live-ts": p.id}});
  const r = await p.load();
  return new Response(r.body, {headers: {...h, "content-type": "application/octet-stream", "x-live-ts": r.id}});
}
/* 雲端備援用的管理接口（ADMIN_TOKEN）：讀 S 的 K 棒、讀烘焙那兩個檔、寫備援那一格 */
async function backupApi(req, env, url, path) {
  const db = env.DB;
  if (path === "/api/admin/feed" && req.method === "GET") {
    const f = await feedState(env), w = {live: await wHead(env, null), adm: await wHead(env, "adm")};
    const st = {now: twNow(), g: f ? f.g : 0, bt: f ? f.bt : 0, main: cloudMain(env) ? 1 : 0, roll: f && f.roll ? JSON.parse(f.roll) : null, w: Object.fromEntries(Object.entries(w).map(([k, x]) => [k, {...x, down: wDown(env, x, f)}]))};
    if (!url.searchParams.has("since") || !f) return json(st);
    const r = (await db.prepare("SELECT h, crc, data FROM feed_hour WHERE g = ? AND h >= ? ORDER BY h LIMIT 301").bind(f.g, Number(url.searchParams.get("since")) || 0).all()).results;
    const body = JSON.stringify({...st, more: r.length > 300}).slice(0, -1) + ',"rows":[' + r.slice(0, 300).map(x => `[${x.h},${x.crc},${x.data}]`).join(",") + "]}";
    return new Response(body, {headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SEC}});
  }
  if (path === "/api/admin/bake" && req.method === "GET") {
    const n = url.searchParams.get("name") || "";
    if (!/^data_(watch\.js|w1_\d{1,4}\.bin)$/.test(n)) return json({error: "只給看盤區的烘焙檔"}, 400);
    const r = await fileGet(env, n);
    return r ? new Response(r.body, {headers: {"content-type": "application/octet-stream", "cache-control": "no-store", ...SEC}}) : json({error: "找不到"}, 404);
  }
  if (path === "/api/admin/backup" && req.method === "PUT") {
    const k = url.searchParams.get("k") || "", e = Number(url.searchParams.get("end"));
    if (k !== "live" && k !== "adm" && !/^s_[A-Za-z0-9_]{1,40}$/.test(k)) return json({error: "k 只收 live、adm、s_<代碼>"}, 400);
    const buf = await req.arrayBuffer();
    if (buf.byteLength > 1400 * 1024) return json({error: "超過 1.4 MB"}, 413);
    const f = await feedState(env);
    if (!Number.isInteger(e) || !f || e > f.bt || e < f.bt - 3600) return json({error: "end 跟 S 的K對不上"}, 400);
    if (!wDown(env, await wHead(env, k === "live" ? null : "adm"), f)) return json({error: "W 還在推，備援不寫"}, 409);
    const ts = Date.now();
    const r = await db.prepare("INSERT INTO bkp(k, ts, e, data) VALUES(?,?,?,?) ON CONFLICT(k) DO UPDATE SET ts = excluded.ts, e = excluded.e, data = excluded.data WHERE excluded.e >= bkp.e").bind(k, ts, e, b64(buf)).run();
    return r.meta && r.meta.changes === 0 ? json({error: "比現有的舊，不寫"}, 409) : json({k, ts, size: buf.byteLength});
  }
  return null;
}

// ───────── 管理 API ─────────
function qrSvg(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  return q.createSvgTag({cellSize: 6, margin: 4, scalable: true});
}
/* 防誤刪：回 null＝可以；回字串＝擋下的原因。me＝操作的人（管理者 session 的會員 id；用 ADMIN_TOKEN 時是 null）。
   ch：{off：停用或改成已到期, unadmin：取消管理員, del：刪除} */
async function guard(db, me, m, ch) {
  const what = ch.del ? "刪除" : ch.unadmin ? "取消管理員" : "停用";
  if (m.id === EVANS_ID) return `不能${what} Evans（主管理者）。要救援請用 /api/admin/rescue。`;
  if (me && m.id === me) return `不能${what}自己（避免把自己鎖在外面）；請由另一位管理者操作。`;
  if (m.admin === 1 && valid(m)) {
    const r = await db.prepare("SELECT COUNT(*) AS n FROM members WHERE admin = 1 AND on_ = 1 AND deleted IS NULL AND exp >= ? AND id <> ?").bind(today(), m.id).first();
    if (!r || r.n < 1) return `「${m.name}」是最後一個有效管理員，不能${what}。請先新增或啟用另一位管理員。`;
  }
  return null;
}
async function purgeTrash(db) {                                                   // 軟刪除超過 TRASH_DAYS 天的才真的刪（連 session、版面、一次性連結）
  const cut = now() - TRASH_DAYS * DAY, ids = (await db.prepare("SELECT id FROM members WHERE deleted IS NOT NULL AND deleted < ?").bind(cut).all()).results.map(x => x.id);
  if (!ids.length) return 0;
  await db.batch(ids.flatMap(id => [db.prepare("DELETE FROM sessions WHERE member_id = ?").bind(id), db.prepare("DELETE FROM prefs WHERE member_id = ?").bind(id),
    db.prepare("DELETE FROM otl WHERE member_id = ?").bind(id), db.prepare("DELETE FROM members WHERE id = ? AND deleted IS NOT NULL").bind(id)]));
  return ids.length;
}
async function tgLog(env, text, sent) {                                          // E180-2：送出那一刻記一筆（失敗吞掉，不影響回應）
  try {
    await env.DB.batch([env.DB.prepare("INSERT INTO tg_log(ts, prog, text, sent) VALUES(?,?,?,?)").bind(now(), "member_worker", String(text).split("\n")[0].slice(0, 120), sent ? 1 : 0),
      env.DB.prepare("DELETE FROM tg_log WHERE ts < ?").bind(now() - 30 * DAY)]);
  } catch (e) {}
}
async function tgSend(env, text) {
  if (!env.TG_BOT_TOKEN || !env.TG_CHAT_ID) { await tgLog(env, text, false); return false; }
  const r = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {method: "POST", headers: {"content-type": "application/json"},
    body: JSON.stringify({chat_id: env.TG_CHAT_ID, text, disable_web_page_preview: true})}).catch(() => null);
  await tgLog(env, text, !!(r && r.ok));
  return !!(r && r.ok);
}
async function rescue(req, env, url) {
  const db = env.DB, m = await db.prepare("SELECT * FROM members WHERE id = ?").bind(EVANS_ID).first();
  if (!m) return json({error: "D1 裡找不到 Evans（" + EVANS_ID + "）"}, 404);
  const exp = m.exp >= today() ? m.exp : "2099-12-31";
  await db.prepare("UPDATE members SET on_ = 1, admin = 1, deleted = NULL, exp = ? WHERE id = ?").bind(exp, EVANS_ID).run();
  const t = rand(24), oexp = now() + OTL_SEC;
  await db.batch([db.prepare("DELETE FROM otl WHERE exp < ? OR used = 1").bind(now()), db.prepare("INSERT INTO otl(h, member_id, exp) VALUES(?,?,?)").bind(await sha(t), EVANS_ID, oexp)]);
  const sent = await tgSend(env, `🛟 GEA 看盤區救援：${m.name} 已設回「啟用＋管理員」${m.exp !== exp ? `（到期日改 ${exp}）` : ""}。\n一次性登入連結（10 分鐘內、用一次就失效；在要登入的裝置打開、按「進入」）：\n${url.origin}/o?t=${t}`);
  return json({ok: true, id: EVANS_ID, before: {on: m.on_, admin: m.admin, deleted: m.deleted, exp: m.exp}, after: {on: 1, admin: 1, deleted: null, exp}, tg: sent,
    note: sent ? "一次性登入連結已推到 TG（回應不含連結）" : "TG 沒推成（Worker 沒有 TG_BOT_TOKEN／TG_CHAT_ID secret 或 TG 失敗）；帳號已救回，原本裝置重新整理即可"});
}
async function adminApi(req, env, url, path, s) {
  const db = env.DB, me = s && s.admin === 1 ? s.id : null;
  if (path === "/api/admin/otl" && req.method === "POST") {                       // 一次性登入連結＋QR（10 分鐘、用一次就失效）
    const b = await req.json().catch(() => ({}));
    const m = await db.prepare("SELECT * FROM members WHERE id = ?").bind(b.id || "").first(); if (!m) return json({error: "沒有這個會員"}, 404);
    if (!valid(m)) return json({error: "會員已到期或停用"}, 403);
    const t = rand(24), exp = now() + OTL_SEC;
    await db.batch([db.prepare("DELETE FROM otl WHERE exp < ? OR used = 1").bind(now()), db.prepare("INSERT INTO otl(h, member_id, exp) VALUES(?,?,?)").bind(await sha(t), m.id, exp)]);
    const link = url.origin + "/o?t=" + t;
    return json({id: m.id, link, exp, qr: qrSvg(link)});
  }
  if (path === "/api/admin/members") {
    if (req.method === "GET") {
      const purged = await purgeTrash(db);
      const r = await db.prepare("SELECT m.id, m.name, m.contact, m.exp, m.on_, m.admin, m.line_sub IS NOT NULL AS line, m.subs, m.created, m.last_seen, m.deleted, (SELECT COUNT(*) FROM sessions s WHERE s.member_id = m.id) AS devices FROM members m ORDER BY m.created").all();
      const nAdm = r.results.filter(x => x.admin === 1 && valid(x)).length;   // 10-30 收尾輪三：最後一個有效管理員也標受保護（前端反灰）
      const all = r.results.map(x => ({...x, protect: x.id === EVANS_ID ? "Evans（主管理者）" : x.id === me ? "自己" : x.admin === 1 && valid(x) && nAdm <= 1 ? "最後一個有效管理員" : ""}));
      return json({today: today(), me, evans: EVANS_ID, trash_days: TRASH_DAYS, purged, members: all.filter(x => !x.deleted),
        trash: all.filter(x => x.deleted).map(x => ({...x, purge_at: x.deleted + TRASH_DAYS * DAY}))});
    }
    const b = await req.json().catch(() => ({}));
    if (req.method === "POST") {
      if (!b.name || !okDay(b.exp)) return json({error: "姓名、到期日（YYYY-MM-DD）必填"}, 400);
      if (b.subs != null && !SUB_RE.test(String(b.subs))) return json({error: "訂閱格式：策略代碼用逗號分隔，或 *＝全部"}, 400);
      const id = rand(6), key = rand(24);
      await db.prepare("INSERT INTO members(id, name, contact, exp, on_, admin, key_hash, created, subs) VALUES(?,?,?,?,1,?,?,?,?)").bind(id, String(b.name).slice(0, 60), String(b.contact || "").slice(0, 120), b.exp, adminVal(b.admin), await sha(key), now(), String(b.subs || (adminVal(b.admin) === 2 ? "*" : ""))).run();   // 顧問沒填訂閱＝*（26 支全看）
      return json({id, link: url.origin + "/login?k=" + key});
    }
    if (req.method === "PATCH") {
      const m = await db.prepare("SELECT * FROM members WHERE id = ?").bind(b.id || "").first(); if (!m) return json({error: "沒有這個會員"}, 404);
      const st = [], out = {id: m.id};
      if (b.restore) {                                                             // 回收桶還原
        if (!m.deleted) return json({error: "這個會員沒有被刪除"}, 400);
        await db.prepare("UPDATE members SET deleted = NULL WHERE id = ?").bind(m.id).run();
        return json({id: m.id, restored: true});
      }
      if (m.deleted) return json({error: "這個會員在回收桶裡，請先還原再修改"}, 409);
      const ch = {off: b.on != null && !b.on || b.exp != null && String(b.exp) < today(), unadmin: b.admin != null && adminVal(b.admin) !== 1 && m.admin === 1};   // 管理者改成會員或顧問都算降級，走保護檢查
      if (ch.off || ch.unadmin) { const why = await guard(db, me, m, ch); if (why) return json({error: why, blocked: true}, 403); }
      if (b.name != null) st.push(db.prepare("UPDATE members SET name = ? WHERE id = ?").bind(String(b.name).slice(0, 60), m.id));
      if (b.contact != null) st.push(db.prepare("UPDATE members SET contact = ? WHERE id = ?").bind(String(b.contact).slice(0, 120), m.id));
      if (b.exp != null) { if (!okDay(b.exp)) return json({error: "到期日要是真的日期，格式 YYYY-MM-DD"}, 400); st.push(db.prepare("UPDATE members SET exp = ? WHERE id = ?").bind(b.exp, m.id)); }
      if (b.on != null) st.push(db.prepare("UPDATE members SET on_ = ? WHERE id = ?").bind(b.on ? 1 : 0, m.id));
      if (b.admin != null) st.push(db.prepare("UPDATE members SET admin = ? WHERE id = ?").bind(adminVal(b.admin), m.id));
      if (b.subs != null) { if (!SUB_RE.test(String(b.subs))) return json({error: "訂閱格式：策略代碼用逗號分隔，或 *＝全部"}, 400); st.push(db.prepare("UPDATE members SET subs = ? WHERE id = ?").bind(String(b.subs), m.id)); }
      if (b.unbindLine) st.push(db.prepare("UPDATE members SET line_sub = NULL WHERE id = ?").bind(m.id));
      if (b.rotate) { const key = rand(24); st.push(db.prepare("UPDATE members SET key_hash = ? WHERE id = ?").bind(await sha(key), m.id)); out.link = url.origin + "/login?k=" + key; }
      if (b.kick || b.rotate) st.push(db.prepare("DELETE FROM sessions WHERE member_id = ?").bind(m.id), db.prepare("DELETE FROM otl WHERE member_id = ?").bind(m.id));   // E206：還沒用掉的一次性連結一起作廢
      if (st.length) await db.batch(st);
      return json(out);
    }
    if (req.method === "DELETE") {
      const id = url.searchParams.get("id") || "";                                  // 軟刪除：進回收桶 TRASH_DAYS 天，期間登不進來、可還原
      const m = await db.prepare("SELECT * FROM members WHERE id = ?").bind(id).first(); if (!m) return json({error: "沒有這個會員"}, 404);
      if (m.deleted) {                                                              // 回收桶裡的才能「立即永久刪除」（?purge=1）
        if (url.searchParams.get("purge") !== "1") return json({error: "已經在回收桶裡"}, 409);
        await db.batch([db.prepare("DELETE FROM sessions WHERE member_id = ?").bind(id), db.prepare("DELETE FROM prefs WHERE member_id = ?").bind(id),
          db.prepare("DELETE FROM otl WHERE member_id = ?").bind(id), db.prepare("DELETE FROM members WHERE id = ? AND deleted IS NOT NULL").bind(id)]);
        return json({deleted: id, purged: true});
      }
      const why = await guard(db, me, m, {del: true}); if (why) return json({error: why, blocked: true}, 403);
      const t = now();
      await db.prepare("UPDATE members SET deleted = ? WHERE id = ?").bind(t, id).run();
      return json({deleted: id, soft: true, purge_at: t + TRASH_DAYS * DAY});
    }
  }
  if (path === "/api/admin/file") {
    const name = url.searchParams.get("name") || "";
    if (!NAME_RE.test(name) || name.includes("..")) return json({error: "檔名不合法"}, 400);
    if (req.method === "PUT") {
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 24 * 1024 * 1024) return json({error: "檔案超過 24 MB"}, 413);
      const meta = await filePut(env, name, buf, req.headers.get("x-ct") || "application/octet-stream");
      return json({name, ...meta});
    }
    if (req.method === "DELETE") { await env.DB.batch([env.DB.prepare("DELETE FROM file_chunks WHERE name = ?").bind(name), env.DB.prepare("DELETE FROM files WHERE name = ?").bind(name)]); return json({deleted: name}); }
  }
  if (path === "/api/admin/live" && req.method === "PUT") {
    const buf = await req.arrayBuffer();
    if (buf.byteLength > 1400 * 1024) return json({error: "即時資料超過 1.4 MB"}, 413);
    const ts = Date.now(), k = url.searchParams.get("k");
    if (k != null) {
      if (!LIVE_K.test(k)) return json({error: "k 只收 s_<代碼>、adm、tick、dash、dbars 或 rp"}, 400);
      await env.DB.prepare("INSERT INTO livek(k, ts, data) VALUES(?, ?, ?) ON CONFLICT(k) DO UPDATE SET ts = excluded.ts, data = excluded.data").bind(k, ts, b64(buf)).run();
      return json({k, ts, size: buf.byteLength});
    }
    await env.DB.prepare("INSERT INTO live(id, ts, data) VALUES(1, ?, ?) ON CONFLICT(id) DO UPDATE SET ts = excluded.ts, data = excluded.data").bind(ts, b64(buf)).run();
    return json({ts, size: buf.byteLength});
  }
  if (path === "/api/admin/feed" || path === "/api/admin/bake" || path === "/api/admin/backup") { const r = await backupApi(req, env, url, path); if (r) return r; }   // E325 備援
  if (path === "/api/admin/tg_log" && req.method === "GET") {                // E180-2：TG 警示總帳（W tools/tg_digest.py --worker 拉）
    const since = Number(url.searchParams.get("since")) || now() - 3 * DAY;
    const r = await db.prepare("SELECT id, ts, prog, text, sent FROM tg_log WHERE ts >= ? ORDER BY id LIMIT 500").bind(since).all();
    return json({rows: r.results});
  }
  if (path === "/api/admin/usage" && req.method === "GET") {                 // 最近 14 天的請求數＋這個 isolate 還沒寫進去的
    const r = await env.DB.prepare("SELECT day, n, poll, push FROM usage ORDER BY day DESC LIMIT 14").all();
    return json({days: r.results, pending: {day: USE.d, n: USE.n}, limit: 100000, tz: "UTC"});
  }
  if (path === "/api/admin/files" && req.method === "GET") {
    const r = await env.DB.prepare("SELECT name, ct, sha, size, ts, chunks FROM files ORDER BY name").all();
    return json({files: r.results});
  }
  if (path === "/api/admin/strategies" && req.method === "PUT") {
    const b = await req.json().catch(() => null);
    if (Array.isArray(b) && b.length === 0) { await env.DB.prepare("DELETE FROM conf WHERE name = 'strategies'").run(); return json({saved: 0, reset: true}); }   // 空陣列＝回到網頁內建預設
    if (!Array.isArray(b) || b.length > 100 || b.some(s => !s || typeof s.id !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(s.id))) return json({error: "格式：[{id, name, side, solo, combo, on}]"}, 400);
    const clean = b.map(s => ({id: s.id, name: String(s.name || s.id).slice(0, 40), side: String(s.side || "").slice(0, 8), solo: !!s.solo, combo: !!s.combo, on: !!s.on, note: String(s.note || "").slice(0, 120), ...(s.stats && typeof s.stats === "object" ? {stats: Object.fromEntries(["net","mdd","mar","pf","payoff","win","trades","expectancy"].filter(k => Number.isFinite(s.stats[k])).map(k => [k, s.stats[k]]))} : {})}));
    await env.DB.prepare("INSERT INTO conf(name, value, updated) VALUES('strategies', ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated = excluded.updated").bind(JSON.stringify(clean), now()).run();
    return json({saved: clean.length});
  }
  if (path === "/api/admin/prices" && req.method === "PUT") {   // 客戶選單價格（Evans 10-19：還在定價，要能在管理頁隨時改，不寫死）：{strat:{代碼:年費}, infra:{編號:年費}, pack:{套餐名稱:年費}}
    const b = await req.json().catch(() => null);
    const ok = o => o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).length <= 200 && Object.entries(o).every(([k, v]) => k.length <= 80 && Number.isInteger(v) && v >= 0 && v <= 1e8);
    if (!b || typeof b !== "object" || !["strat", "infra", "pack"].every(k => b[k] == null || ok(b[k]))) return json({error: "格式：{strat:{代碼:年費}, infra:{編號:年費}, pack:{名稱:年費}}，年費是 0 以上的整數"}, 400);
    const clean = {strat: b.strat || {}, infra: b.infra || {}, pack: b.pack || {}};
    const n = Object.keys(clean.strat).length + Object.keys(clean.infra).length + Object.keys(clean.pack).length;
    if (!n) { await env.DB.prepare("DELETE FROM conf WHERE name = 'prices'").run(); return json({saved: 0, reset: true}); }   // 全空＝回到報價單原價
    await env.DB.prepare("INSERT INTO conf(name, value, updated) VALUES('prices', ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated = excluded.updated").bind(JSON.stringify(clean), now()).run();
    return json({saved: n});
  }
  if (path === "/api/admin/packages" && req.method === "PUT") { // 管理者可調整套餐名稱、內容與年費
    const b = await req.json().catch(() => null);
    if (!Array.isArray(b) || b.length > 30 || b.some(p => !p || !/^[A-Za-z0-9_]{1,40}$/.test(p.id || "") || typeof p.name !== "string" || !p.name.trim() || p.name.length > 60 || typeof p.desc !== "string" || p.desc.length > 400 || !Array.isArray(p.codes) || p.codes.length < 1 || p.codes.length > 40 || p.codes.some(c => typeof c !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(c)) || new Set(p.codes).size !== p.codes.length || !Number.isInteger(p.year) || p.year < 0 || p.year > 1e8)) return json({error: "套餐格式錯誤：需包含代號、名稱、說明、策略代碼與年費"}, 400);
    if (new Set(b.map(p => p.id)).size !== b.length) return json({error:"套餐代號不可重複"},400);
    // 11-12（雲端P，套餐上下架 B）：on＝上架（布林，沒給＝true，舊資料照常上架）；src＝來源（"手動"｜"研究組合"，選填）
    if (b.some(p => (p.on != null && typeof p.on !== "boolean") || (p.src != null && !["手動", "研究組合"].includes(p.src)))) return json({error: "on 要是 true／false；src 只能是「手動」或「研究組合」"}, 400);
    if (b.length === 0) { await env.DB.prepare("DELETE FROM conf WHERE name = 'packages'").run(); return json({saved:0,reset:true}); }
    const clean = b.map(p => Object.assign({id:p.id, name:p.name.trim(), desc:p.desc.trim(), codes:p.codes, year:p.year, on:p.on !== false}, p.src ? {src:p.src} : {}));
    await env.DB.prepare("INSERT INTO conf(name, value, updated) VALUES('packages', ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated = excluded.updated").bind(JSON.stringify(clean), now()).run();
    return json({saved: clean.length});
  }
  return json({error: "沒有這個管理功能"}, 404);
}

// ───────── 發檔（只給有效會員）─────────
async function serveFile(req, env, s, name) {
  if (!canFile(s, name)) return new Response("沒有訂閱這個策略", {status: 403, headers: {"cache-control": "no-store", ...SEC}});
  if (s.admin !== 1 && Object.hasOwn(VIEW_FILES, name)) return serveView(req, env, s, name);
  const etag0 = inm(req);
  const r = await fileGet(env, name, !!etag0 && name !== "index.html");            // 帶 ETag 來的先只查 meta，沒變就 304、不讀內容
  if (r && etag0 && !r.body) { if (etag0 === `"${r.meta.sha}"`) return new Response(null, {status: 304, headers: {etag: etag0, "cache-control": "private, no-cache", ...SEC}}); return serveFile(new Request(req.url, {headers: {cookie: req.headers.get("cookie") || ""}}), env, s, name); }
  if (!r) return name === "index.html" ? page("GEA 會員區", "<p>網站資料準備中，請稍後再來。</p>", 503) : new Response("找不到", {status: 404, headers: SEC});
  const m = r.meta;
  if (name === "index.html") {
    const pr = {}; for (const x of (await env.DB.prepare("SELECT k, v FROM prefs WHERE member_id = ?").bind(s.id).all()).results) { try { pr[x.k] = JSON.parse(x.v); } catch (e) {} }
    const me = JSON.stringify({id: s.id, name: s.name, exp: s.exp, admin: s.admin === 1, role: ROLE(s.admin), subs: subsOf(s), line: !!s.line_sub, lineOn: !!(env.LINE_CHANNEL_ID && env.LINE_CHANNEL_SECRET), prefs: pr}).replace(/</g, "\\u003c");
    return new Response(r.body.replace("<!--GEA_ME-->", () => `<script>window.GEA_ME=${me};</script>`), {headers: {"content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...SEC}});
  }
  const etag = m.sha ? `"${m.sha}"` : null;
  if (etag && inm(req) === etag) return new Response(null, {status: 304, headers: {etag, "cache-control": "private, no-cache", ...SEC}});
  return new Response(r.body, {headers: {"content-type": m.ct || "application/octet-stream", "cache-control": "private, no-cache", ...(etag ? {etag} : {}), ...SEC}});
}

// 12-26：Cloudflare 壓縮傳送時會把 "…" 改成 W/"…"，比對前先去掉，不然每次整份重抓
function inm(req) { const v = req.headers.get("if-none-match"); return v ? v.replace(/^W\//, "") : v; }

// E218：W 每 5 分鐘看一次會員站還活著嗎。只回版本與時間，不讀會員表、不看 cookie、不記用量；資料庫沒回應 → 503（內容一樣）。
async function health(req, env) {
  if (req.method !== "GET" && req.method !== "HEAD") return json({error: "method not allowed"}, 405);
  let st = 200;
  try { await env.DB.prepare("SELECT 1").first(); } catch (e) { st = 503; }
  return json({ver: String(env.CF_VERSION_METADATA?.id || "dev").slice(0, 8), now: new Date().toISOString()}, st);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), path = url.pathname;
    if (path === "/health") return health(req, env);
    await init(env);
    countUse(env, ctx, path);
    try {
      if (path === "/login") {
        if (req.method === "GET") {                                                   // 只顯示按鈕；按下才建 session（預覽機器人不會按）
          const k = url.searchParams.get("k") || "";
          if (!/^[0-9a-f]{48}$/.test(k)) return loginPage(env, "登入連結不完整，請整段複製 GEA 給你的連結。", 400);
          return page("GEA 會員登入", `<form method="post" action="/login"><input type="hidden" name="k" value="${esc(k)}"><button class="btn go" type="submit">進入會員區</button></form><div class="note" style="margin-top:10px">這是你的專屬連結，請勿轉傳；同一帳號最多 ${MAX_SESS} 台裝置同時登入。</div>`);
        }
        if (req.method === "POST") {
          const k = String((await req.formData().catch(() => null))?.get("k") || "");
          const m = /^[0-9a-f]{48}$/.test(k) ? await env.DB.prepare("SELECT * FROM members WHERE key_hash = ?").bind(await sha(k)).first() : null;
          if (!m) return loginPage(env, "登入連結無效或已更換，請向 GEA 索取新連結。", 403);
          if (!valid(m)) return expiredPage(m);
          return newSession(env, req, m);
        }
      }
      if (path === "/o") {                                                          // 一次性登入：GET 只顯示按鈕（預覽機器人不會按），POST 才用掉
        const t = req.method === "POST" ? String((await req.formData().catch(() => null))?.get("t") || "") : url.searchParams.get("t") || "";
        if (!/^[0-9a-f]{48}$/.test(t)) return loginPage(env, "一次性登入連結不完整。", 400);
        const h = await sha(t), o = await env.DB.prepare("SELECT * FROM otl WHERE h = ?").bind(h).first();
        if (!o || o.used || o.exp < now()) return loginPage(env, "這個一次性登入連結已用過或已過期（10 分鐘），請在已登入的裝置重新產生。", 403);
        if (req.method !== "POST")
          return page("GEA 會員登入", `<form method="post" action="/o"><input type="hidden" name="t" value="${esc(t)}"><button class="btn go" type="submit">在這台裝置進入會員區</button></form><div class="note" style="margin-top:10px">一次性連結：按下後就失效，${Math.max(1, Math.round((o.exp - now()) / 60))} 分鐘內有效。</div>`);
        const u = await env.DB.prepare("UPDATE otl SET used = 1 WHERE h = ? AND used = 0 AND exp >= ?").bind(h, now()).run();
        if (!u.meta || u.meta.changes !== 1) return loginPage(env, "這個一次性登入連結已用過或已過期，請重新產生。", 403);
        const m = await env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(o.member_id).first();
        if (!m) return loginPage(env, "會員不存在。", 403);
        if (!valid(m)) return expiredPage(m);
        return newSession(env, req, m);
      }
      if (path === "/logout") {
        const sid = cookie(req, COOKIE); if (sid && /^[0-9a-f]{64}$/.test(sid)) await env.DB.prepare("DELETE FROM sessions WHERE sid = ?").bind(await sha(sid)).run();
        return new Response(null, {status: 302, headers: {location: "/", "set-cookie": setCookie(COOKIE, "", 0), "cache-control": "no-store"}});
      }
      if (path === "/auth/line") return lineStart(req, env, url);
      if (path === "/auth/line/cb") return lineCallback(req, env, url);
      if (path === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n", {headers: {"content-type": "text/plain"}});
      if (path === "/api/admin/rescue") {                                          // 救援：只認 header 的 ADMIN_TOKEN（不收 session、不收網址參數）
        const a = req.headers.get("authorization") || "";
        if (req.method !== "POST") return json({error: "請用 POST"}, 405);
        if (!(a.startsWith("Bearer ") && env.ADMIN_TOKEN && same(a.slice(7), env.ADMIN_TOKEN))) return json({error: "需要 ADMIN_TOKEN（header：Authorization: Bearer …）"}, 401);
        return rescue(req, env, url);
      }
      if (path === "/api/feed/txf") return feedPut(req, env);                        // E325：S 送台指期 K 棒（FEED_TOKEN，只能寫這一份）
      if (path.startsWith("/api/admin/")) { const as = await session(req, env); return (await isAdmin(req, env, as)) ? adminApi(req, env, url, path, as) : json({error: "需要管理權限"}, 401); }

      const s = await session(req, env);
      if (path.startsWith("/api/")) {
        if (!s) return json({error: "請先登入"}, 401);
        if (!valid(s)) return json({error: "會員已到期或停用", exp: s.exp}, 403);
        if (path === "/api/me") return json({name: s.name, exp: s.exp, admin: s.admin === 1, role: ROLE(s.admin), subs: subsOf(s), line: !!s.line_sub});
        if (path === "/api/prefs") {                                                // 會員自己的版面：GET 讀、PUT 存（JSON、≤ 64 KB）、DELETE 刪
          const k = url.searchParams.get("k") || "";
          if (!PREF_K.test(k)) return json({error: "k 不合法"}, 400);
          if (req.method === "GET") { const r = await env.DB.prepare("SELECT v, ts FROM prefs WHERE member_id = ? AND k = ?").bind(s.id, k).first(); return json(r ? {k, v: JSON.parse(r.v), ts: r.ts} : {k, v: null}); }
          if (req.method === "PUT") {
            if (!(req.headers.get("content-type") || "").startsWith("application/json")) return json({error: "要 application/json"}, 415);
            const t = await req.text();
            if (t.length > 65536) return json({error: "版面超過 64 KB"}, 413);
            try { JSON.parse(t); } catch (e) { return json({error: "不是 JSON"}, 400); }
            const ts = now();
            await env.DB.prepare("INSERT INTO prefs(member_id, k, v, ts) VALUES(?,?,?,?) ON CONFLICT(member_id, k) DO UPDATE SET v = excluded.v, ts = excluded.ts").bind(s.id, k, t, ts).run();
            return json({k, ts, size: t.length});
          }
          if (req.method === "DELETE") { await env.DB.prepare("DELETE FROM prefs WHERE member_id = ? AND k = ?").bind(s.id, k).run(); return json({k, deleted: true}); }
          return json({error: "方法不支援"}, 405);
        }
        if (path === "/api/strategies") { const r = await env.DB.prepare("SELECT value FROM conf WHERE name = 'strategies'").first(); if (!r) return json(null);
          const a = JSON.parse(r.value); if (s.admin === 1) return json(a);          // E206-05：沒訂的只留代號、名稱、多空、上下架（績效摘要在 note／stats）；研究策略代號本身就是格點座標（LAB_家族_列_欄），沒訂的整列不送
          return json(a.filter(x => canCode(s, x.id) || !String(x.id).startsWith("LAB_")).map(x => canCode(s, x.id) ? x : {id: x.id, name: x.name, side: x.side, on: x.on})); }
        if (path === "/api/live" && url.searchParams.has("k")) {                       // 策略即時：s_<代碼> 照訂閱、adm 只給管理者
          const k = url.searchParams.get("k"), v = url.searchParams.get("v") || "", sm = k.match(/^s_([A-Za-z0-9_]{1,40})$/);
          if (!LIVE_K.test(k)) return json({error: "沒有這個即時資料"}, 404);
          if (k === "adm" ? s.admin !== 1 : k !== "tick" && k !== "dash" && k !== "dbars" && k !== "rp" && !canFile(s, "data_s_" + sm[1] + ".js")) return json({error: "沒有訂閱這支策略"}, 403);
          return sendLive(env, k, v);
        }
        if (path === "/api/live") return sendLive(env, null, url.searchParams.get("v") || "");   // ?v=上次的 ts：沒變回 204（只查 ts，不讀內容）
        if (path === "/api/prices") { const r = await env.DB.prepare("SELECT value, updated FROM conf WHERE name = 'prices'").first(); return json(r ? Object.assign(JSON.parse(r.value), {updated: r.updated}) : null); }
        if (path === "/api/packages") {   // 11-12（雲端P）：非管理者只看上架的（on !== false）；下架不影響已訂閱者（訂閱記的是策略代碼，照常服務到到期日）
          const r = await env.DB.prepare("SELECT value, updated FROM conf WHERE name = 'packages'").first();
          if (!r) return json(null);
          const all = JSON.parse(r.value);
          if (s.admin === 1) return json({packages: all, updated: r.updated});
          return json({packages: all.filter(p => p.on !== false).map(p => p.codes.every(c => canCode(s, c)) ? p : {id: p.id, name: p.name, on: true, codes: [], desc: "", locked: true}), updated: r.updated});   // E206-05：成分沒有全訂的組合，只給名稱，不給成分與說明（說明裡有績效）
        }
        return json({error: "沒有這個功能"}, 404);
      }
      if (!s) return path === "/" ? loginPage(env) : new Response(null, {status: 302, headers: {location: "/", "cache-control": "no-store"}});
      if (!valid(s)) return expiredPage(s);
      let name = "index.html"; if (path !== "/") try { name = decodeURIComponent(path.slice(1)); } catch (e) { return new Response("找不到", {status: 404, headers: SEC}); }   // E206：亂碼網址（例 /%E0%A4%A）回 404，不是 500
      if (!NAME_RE.test(name) || name.includes("..")) return new Response("找不到", {status: 404, headers: SEC});
      const sm = name.match(/^data_sub_([a-z0-9]+)\.json$/);
      if (sm) return SUB_FILES[sm[1]] ? subFile(req, env, s, sm[1]) : new Response("找不到", {status: 404, headers: SEC});
      return serveFile(req, env, s, name);
    } catch (e) {
      console.log("錯誤", path, e && e.stack || e);
      return json({error: "伺服器錯誤"}, 500);
    }
  },
};
