// gea-signal-relay ── 下單訊號雲端中繼（Evans 2026-10-11 15:50 派工）
// 協定（兩端照做，不准各自改；全文在 CustomerServiceANDSales TODO.md「2026-10-11 15:50 總指揮派工」）：
//   連線  wss://<host>/ws?ch=<頻道>&role=pub|sub&id=<用戶代號>[&v=2]，Header「Authorization: Bearer <token>」
//         pub token＝Worker secret RELAY_PUB_TOKEN；sub token 每位用戶一組，存在該頻道 DO 的 SQLite（只存 SHA-256）。
//         v=2＝11-01 新接收端（認得 4012、會送 hello／snap／recon／tg）；沒帶＝舊接收端（照舊 403／4003）。
//   發送  pub 送訊號 JSON（Seq、TsMs、…、Sig；11-01 起另有 Sig2＝ECDSA 公鑰簽章）→ DO 檢查格式、Seq 必須遞增 → 存最近 500 則 → 原文廣播給所有 sub。
//         回 pub：{"ctl":"ack","seq":N}；重送（Seq ≤ 最後一則）回 {"ctl":"dup","seq":N}、不再廣播；格式錯回 {"ctl":"err","why":…}。
//   補發  sub 連上後送 {"since":<最後收到的 Seq>[, "snap":1]} → 有 snap 先送 {"ctl":"snap","items":[每支策略最新一則原文…]}（11-01 部位快照），
//         再依序補發 Seq > since 的原文，最後送 {"ctl":"replayed","n":筆數,"last":最後 Seq}。
//   心跳  兩端送文字 "ping" → 自動回 "pong"（setWebSocketAutoResponse，不喚醒 DO、不計費）；90 秒沒回應就重連（指數退避上限 30 秒，用戶端負責）。
//   同代號只留一條（總指揮 2026-10-19 00:50）：同 role＋同 id 新連線進來 → 舊連線以 4009 replaced 關閉（新的贏）；
//         用戶端收到 4009 不重連、直接結束並通知「同代號在別處登入」。
//   清理  每次有人連上、廣播或查狀態時，把超過 STALE_S（150 秒）沒有任何心跳或訊息的連線以 1001 stale 關掉（殭屍連線）。
//   停權  /admin/disable 之後，該用戶在線連線立刻關閉、之後不再轉送。
//   監看  GET /health?ch=<頻道> → 最後一則發送時間、在線接收端數、最近 1 小時訊號數。
//   管理  Authorization: Bearer RELAY_ADMIN_TOKEN：
//         POST /admin/user?ch=&id=     新增或重發該用戶 token（回 {"token":…}，只回這一次，中繼只存雜湊）
//         POST /admin/disable?ch=&id=  停權；POST /admin/enable?ch=&id= 復權；GET /admin/users?ch=  列用戶
//         POST /admin/reset?ch=        清掉已存訊號（發送端序號重新從 1 開始時用）；POST /admin/purge?ch= 整個頻道刪除（測試用）
//   訂閱控管（Evans 2026-10-18 20:40 派工第 1 項）：傳送端把所有策略都送上來；中繼依「用戶 → 訂閱清單」只轉送他訂的，
//         客戶改本機設定也拿不到沒訂的。規則（routing）：
//           停權 → 不送；不在服務期間（開始前／到期後）→ 不送；連續下單風控暫停的策略 → 不送；訂閱＝"*"（全部）→ 只送已上架的（11-02 13:45 裁示：即時、快照、補發同一條規則）；"**"（全部含下架）→ 全送，只給 GEA 自己的機器、只能在管理頁設（TG、開通碼不給）；
//           否則策略要「上架」而且在他的訂閱清單裡才送。補發（since）照同一規則過濾（序號會跳號，接收端只記最大序號，不受影響）。
//         新策略第一次送上來自動登記成「下架」，管理頁按上架才會送給一般客戶。舊用戶（升級前就有的）訂閱＝"*"；新用戶預設什麼都沒訂。
//         GET  /admin/state?ch=           用戶（訂閱、服務期間、在線、版本、最後對帳）＋策略（上下架、暫停、最後訊號、保留則數）＋開通碼＋風控參數
//         POST /admin/user?ch=&id=        新增或重發 token；body 可帶 {subs, start, exp, note, tg}
//         POST /admin/set?ch=&id=         改 {subs, start, exp, note, tg}；改成不在服務期間 → 在線連線踢掉
//         POST /admin/strategy?ch=&code=  {listed, name, paused:false＝解除風控暫停}；POST /admin/strategy_delete?ch=&code=
//         POST /admin/simulate?ch=        {strategy} → 每個用戶會不會收到、為什麼（不送任何東西）
//         GET  /admin/replay?ch=&id=&since=  這個用戶重連時會補到哪些序號
//         POST /admin/testpub?ch=test…    只限 test 開頭的測試頻道：送一則假訊號（Sig 不是真的，真接收端會以簽章不符拒單），回實際送給誰
//   11-01（【舊】總指揮第 2 項）：
//     a 服務期間：用戶 start／exp（"YYYY-MM-DD"＝台北那天整天；或 "YYYY-MM-DDTHH:MM" 台北時間）。不在期間或停用 → 不再轉送；
//       v=2 接收端以 4012 關閉（接收端顯示「服務期限已到，請聯絡營業員」＋TG），**不平倉**；到期前 3 天（每天 09:00 排程）TG 給 Evans 和客戶（用戶 tg＝客戶的 Telegram chat id）。
//     b 開通碼：POST /admin/invite?ch=&id=（body 同 /admin/user）產 8 碼（排除 0 O 1 I），一次性、24 小時有效；
//       GET /contracts?ch=&id=  Bearer＝該用戶 token → 本文＝ContractList.csv 原文、X-Gea-Sig＝W 的 ECDSA 簽章、X-Gea-Ver＝產表版本（11-01 補充三 3）
//       POST /redeem?ch=  {code} 不用 token → 回 {id, token, ch}，開通碼當場作廢（換 token 會踢掉舊連線）；錯太多次（每分鐘 20）回 429。
//     c 部位快照：每支策略最新一則「已轉送」的已簽章訊號（latest 表）；sub 帶 snap:1 時先送快照，接收端拿來對帳。
//     d 連續下單風控：同一策略 RISK_WIN 秒內部位變動超過 RISK_MAX 次（預設 60 秒 4 次，POST /admin/risk {max, win} 可調）→ 暫停轉送該策略＋TG Evans；
//       暫停中照樣存（序號連續、標 held），不廣播、不進快照、斷線補發也不補；管理頁按「解除暫停」才恢復：
//       解除時把該策略最新一則（暫停期間最後一則）當目標部位，送 {"ctl":"align","strat":…,"items":[原文]} 給有權收的 v2 接收端對齊（11-01 14:15 裁示：不逐筆補送）。
//     e 客戶端 TG：v=2 接收端送 {"tg":"文字"} → 中繼用 Worker secret TG_BOT_TOKEN 轉發給 Evans（TG_CHAT_ID）；客戶電腦不放 bot token。每人 10 分鐘最多 30 則。
//       接收端另送 {"hello":{"ver":…}}、{"recon":{"ok":true|false,"detail":…}}，管理頁顯示版本與最後對帳結果。
//     f 管理頁 GET /admin 或 /console（手機可看）：貼 RELAY_ADMIN_TOKEN 後操作。
//     g 身分證綁定（11-01 21:00 B）：客戶端送 idh＝SHA-256("GEA-ID|"+身分證大寫)（不送明碼）＋本機遮好的 idm（F12****789）＋模式 real|sim
//       （/redeem body 的 idh／idm；ws 用 header X-Gea-Idh／X-Gea-Idm／X-Gea-Mode）。中繼再加頻道 salt：sh＝SHA-256(salt+"|"+idh)，只存 sh＋遮罩。
//       ① 代號還沒綁 → 第一次帶 idh 的兌換或連線就綁上；已綁 → 帶的對不上（或沒帶）→ 兌換回 403、連線以 4013 關閉（接收端顯示「身分證與開通時不同，請聯絡營業員」）＋TG Evans。
//       ② 同一個 sh、兩個代號同時在線、訂閱有重疊 → 兩台都是 real 才以 4014 關閉後連上的＋TG（11-09 起不分管理者；其他台用 sim 可以）。
//       ③ 一個代號多個身分證：只有 Evans 在管理頁加（POST /admin/bind {idh, idm}，管理頁在瀏覽器算 idh、不送明碼）；POST /admin/unbind {sh} 解除。
//     h 管理頁登入（11-01 21:00 C）：管理頁按「用 TG 登入」（POST /login_req）或 Evans 傳 bot「/登入」→ 一次性連結 /login?t=…（10 分鐘、用一次；GET 只顯示按鈕，POST 才用掉）
//       → 12 小時 cookie gea_radm（HttpOnly、SameSite=Strict；寫入動作另要 header x-gea-admin: 1）。Bearer RELAY_ADMIN_TOKEN 照舊可用（Actions 用）。
//       TG 指令：Telegram webhook POST /tg_hook（header 驗 Worker secret TG_HOOK_SECRET），只認 TG_CHAT_ID（Evans），別人傳的一律不回：
//       /開通碼 <代號或姓名> <策略逗號分隔或 全部> <到期日>、/客戶 [代號]、/停用 <代號>、/恢復 <代號>、/登入。自動測試用 POST /admin/tgcmd（只限測試頻道、回覆不發 TG）。
//     i 傳送端開通碼（11-01 23:40 第 3 項）：開通碼多一種類型 pub（invites.kind）——只能由管理頁（POST /admin/invite?id=… body {kind:"pub"}）
//       或 TG「/開通碼 傳送端 <代號> [備註]」產生；/redeem 兌換 pub 開通碼 → 回 {role:"pub", id, token}（中繼只存雜湊在 pubtok 表）。
//       ws role=pub：Bearer＝RELAY_PUB_TOKEN（訊號主機現行）或 pubtok 裡這個 id 的 token（已停用的不收）；pub 不綁身分證、不受訂閱控管。
//       sub token 不能當 pub 連、pub token 也不能當 sub 連（各查各的表）。POST /admin/pub_disable|pub_enable?id= 停用／恢復（停用時在線的踢掉）。
//     免費方案 CPU 10ms：快照、計數都在 Durable Object 的 SQLite（每頻道一個），不掃 D1。
// 簽章金鑰只在兩端：中繼不驗簽、不改內容，只管轉送與補發。
import { DurableObject } from "cloudflare:workers";
import CONSOLE_HTML from "./console.html";
const ROOT_HTML = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>GEA 下單訊號中繼</title></head>
<body style="margin:0;font-family:system-ui,'Microsoft JhengHei',sans-serif;background:#f5f6f8;display:flex;align-items:center;justify-content:center;min-height:100vh">
<a href="/admin" style="display:block;padding:28px 56px;font-size:28px;font-weight:bold;color:#fff;background:#1f6feb;border-radius:14px;text-decoration:none">進入管理頁</a></body></html>`;
import CONTRACTS from "../contracts.json";
import VERSION from "../version.json";            // 11-01 18:35 第 4 項：下單機最新版號／下載網址／SHA256／更新說明＋W 的 ECDSA 簽章（ordermachine make_dist.py --release 產）        // 11-01 補充三 3：W 用 ordermachine/tools/contracts.py 產表＋簽章；部署時打包

const KEEP = 500;               // 每個頻道保留最近幾則
const MAX_BYTES = 8192;         // 單則訊號上限
const NAME_RE = /^[A-Za-z0-9_-]{1,40}$/;
const WHEN_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
const INVITE_ABC = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";   // 排除 0、O、1、I
const INV_KEEP = 7 * 86400e3;   // 11-02 08:00 二、2：用過（used_at）、過期的開通碼留 7 天，重填時才分得出「已經用過／已過期／不對」
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);   // 台北日期
const tpe = ms => new Date(ms + 8 * 3600e3).toISOString().slice(5, 16).replace("T", " ");                 // 台北 MM-DD HH:MM（P37 作者離線 TG）
// 台北時間字串 → UTC 毫秒；日期（沒有時分）：end=true 取那天結束（隔天 00:00），否則那天 00:00
function tpMs(s, end) {
  if (!s) return null;
  const d = s.length === 10 ? s + "T00:00" : s;
  const ms = Date.parse(d + ":00+08:00");
  return Number.isFinite(ms) ? ms + (end && s.length === 10 ? 86400e3 : 0) : null;
}
// 不在服務期間的原因；null＝正常
function offWhy(u, now = Date.now()) {
  if (!u) return "沒有這個用戶";
  if (!u.enabled) return "停用";
  const s = tpMs(u.start, false), e = tpMs(u.exp, true);
  if (s && now < s) return "尚未開始（" + u.start + "）";
  if (e && now >= e) return "已到期（" + u.exp + "）";
  return null;
}
const expired = u => !!(u && tpMs(u.exp, true) && Date.now() >= tpMs(u.exp, true));

// 20261218a（E99 1.0.5；總指揮派工）：顧問電腦收盤沒回報警示。RELAY_REPORT_IDS（預設 advisor-feed）的 POST /tg 收到「日盤／夜盤 … 收：」收盤摘要 → 記台北日期；
//   cron「15 6 * * 1-5」＝台北 14:15、「30 21 * * 1-5」＝台北 05:30 查：該盤有開（日盤看當天、夜盤看前一天是交易日，同 sjfeed_watch 發摘要的規則）卻沒收到 → 發 Evans 一則 TG（一盤只發一次）。
//   休市日＝證交所開休市表（W C:\\GEA_feed\\holidays_YYYY.json）；表外年份只排除週末（保守：可能多發，不會漏發）。每年 12 月要補下一年（維運合約 relay_holidays）。
const TW_CLOSED = new Set(["2026-01-01", "2026-02-12", "2026-02-13", "2026-02-15", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-02-27", "2026-02-28", "2026-04-03", "2026-04-04", "2026-04-05", "2026-04-06", "2026-05-01", "2026-06-19", "2026-09-25", "2026-09-28", "2026-10-09", "2026-10-10", "2026-10-25", "2026-10-26", "2026-12-25", "2027-01-01", "2027-02-02", "2027-02-03", "2027-02-04", "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-02-10", "2027-02-28", "2027-03-01", "2027-04-04", "2027-04-05", "2027-04-06", "2027-04-30", "2027-05-01", "2027-06-09", "2027-09-15", "2027-09-28", "2027-10-10", "2027-10-11", "2027-10-25", "2027-12-24", "2027-12-25", "2027-12-31"]);
const isTwTrading = d => { const w = new Date(d + "T00:00:00Z").getUTCDay(); return w >= 1 && w <= 5 && !TW_CLOSED.has(d); };
const tpDate = ms => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
const reportIds = env => String(env.RELAY_REPORT_IDS || "advisor-feed").split(",").map(x => x.trim()).filter(Boolean);
const REPORT_CRONS = ["15 6 * * 1-5", "30 21 * * 1-5"];

const J = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

function bearer(req) {
  const h = req.headers.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

function same(a, b) {            // 定時比較
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

function newToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

function newInvite() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return [...b].map(x => INVITE_ABC[x & 31]).join("");          // 32 個字元 → 取低 5 位元，分布均勻
}

const PAGE_HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
  "x-robots-tag": "noindex", "x-frame-options": "DENY", "referrer-policy": "no-referrer" };

// ── 11-01 21:00 C：管理頁 TG 一次性登入＋TG 指令（只認 Evans 的 chat_id）。登入狀態、一次性連結存在專用的 Durable Object「__admin」的 meta 表（只存雜湊）。
const ADMIN_COOKIE = "gea_radm";
const OTL_MS = 10 * 60e3, SESS_MS = 12 * 3600e3;
const adminDo = env => env.RELAY.get(env.RELAY.idFromName("__admin"));
const doCall = async (stub, path, body) => (await stub.fetch(new Request("https://relay.internal" + path,
  { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }))).json().catch(() => ({}));
const cookieOf = (req, n) => { const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + n + "=([0-9a-f]{96})")); return m ? m[1] : null; };
async function sessOk(req, env) {
  const sid = cookieOf(req, ADMIN_COOKIE);
  if (!sid) return false;
  if (req.method !== "GET" && req.headers.get("x-gea-admin") !== "1") return false;   // cookie 登入的寫入動作要帶自訂 header（擋跨站表單）
  return !!(await doCall(adminDo(env), "/_sess", { sid })).ok;
}
const LOGIN_PAGE = (msg, form) => new Response(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>GEA 下單訊號管理登入</title><style>body{margin:0;background:#0b0f14;color:#d5dde7;font:16px/1.6 "Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center}
.c{background:#121821;border:1px solid #26303d;border-radius:12px;padding:24px;max-width:420px;margin:16px}button{font:inherit;background:#f0b429;color:#111;font-weight:700;border:0;border-radius:8px;padding:10px 18px;cursor:pointer}a{color:#f0b429}</style></head>
<body><div class="c"><h3 style="margin-top:0">GEA 下單訊號管理</h3><p>${msg}</p>${form || '<p><a href="/admin">回管理頁</a></p>'}</div></body></html>`, { headers: PAGE_HEADERS });

// TG 指令（Evans 傳給 bot）：回要回覆的訊息陣列。ch＝頻道（正式 gea；自動測試用 t<時間>）
async function tgCommand(env, origin, text, ch) {
  const P = String(text || "").trim().split(/\s+/), cmd = (P[0] || "").replace(/@\w+$/, "");
  const stub = env.RELAY.get(env.RELAY.idFromName(ch));
  const call = async (path, body) => {
    const r = await stub.fetch(new Request("https://relay.internal/admin/" + path + (path.includes("?") ? "&" : "?") + "ch=" + ch,
      body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    return { status: r.status, j: await r.json().catch(() => ({})) };
  };
  const st = async () => (await call("state")).j;
  const find = (S, who) => S.users.find(u => u.id === who) || S.users.find(u => u.note && u.note === who);
  // 11-15 晚（總指揮「客戶代號好找」）：完整代號 → 備註名稱（完全相同）→ 代號末 4 碼以上；多筆符合就列出來請 Evans 選，不猜。/開通碼 仍用 find（只認完全相同）
  const findAll = (S, who) => {
    const w = String(who || "").trim(); if (!w) return [];
    let r = S.users.filter(u => u.id === w); if (r.length) return r;
    r = S.users.filter(u => u.note && u.note === w); if (r.length) return r;
    return w.length >= 4 ? S.users.filter(u => String(u.id).toLowerCase().endsWith(w.toLowerCase())) : [];
  };
  const subsTxt = u => u.subs === "**" ? "全部含下架" : u.subs === "*" ? "全部" : u.subs || "（沒有）";
  const pick = (S, who) => {
    const r = findAll(S, who);
    if (!r.length) return { msg: "找不到客戶 " + who + "（/客戶 看全部；可用完整代號、備註名稱或代號末 4 碼）" };
    if (r.length > 1) return { msg: `「${who}」有 ${r.length} 位客戶符合，請改用完整代號：\n` + r.map(u => `${u.online ? "●" : "○"} ${u.id}${u.note ? "（" + u.note + "）" : ""}｜訂閱 ${subsTxt(u)}`).join("\n") };
    return { u: r[0] };
  };
  const HELP = "GEA 下單中繼指令：\n/開通碼 <代號或姓名> <策略逗號分隔或 全部> <到期日 YYYY-MM-DD>\n/開通碼 傳送端 <代號> [備註]（管理者開通碼，訊號主機用）\n/客戶 [代號、姓名或代號末 4 碼]（不加＝全部：代號、名稱、在線、訂閱）\n/策略（全部策略：上架／下架、最後訊號、訂閱人數）\n/上架 <策略>　/下架 <策略>\n/訂閱 <代號、姓名或代號末 4 碼> <策略逗號分隔或 全部>（改訂閱，不用重發開通碼）\n/停用 <代號、姓名或末 4 碼>\n/恢復 <代號、姓名或末 4 碼>\n/登入（管理頁一次性登入連結）";
  if (cmd === "/開通碼" && P[1] === "傳送端") {                             // 11-01 23:40：管理者（傳送端）開通碼
    if (P.length < 3 || !NAME_RE.test(P[2])) return ["格式：/開通碼 傳送端 <代號（英數）> [備註]\n例：/開通碼 傳送端 signal_host 訊號主機"];
    const r = await call("invite?id=" + encodeURIComponent(P[2]), { kind: "pub", note: P.slice(3).join(" ") });
    if (r.status !== 200) return ["產開通碼失敗：" + (r.j.error || "HTTP " + r.status)];
    return [`✓ 管理者開通碼（傳送端）${r.j.code.slice(0, 4)}-${r.j.code.slice(4)}｜代號 ${P[2]}｜24 小時內有效、只能用一次。\n在要當傳送端的電腦打開設定精靈，第 0 步「這台電腦的角色」按「我有管理者開通碼」輸入。⚠ 不要轉給客戶。`];
  }
  if (cmd === "/開通碼") {
    if (P.length < 4) return ["格式：/開通碼 <代號或姓名> <策略逗號分隔或 全部> <到期日 YYYY-MM-DD>\n例：/開通碼 王小明 GEA5,GEA6 2027-12-31"];
    const who = P[1], exp = P[3].replace(/\//g, "-");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || !Number.isFinite(Date.parse(exp))) return ["到期日要寫 YYYY-MM-DD（例 2027-12-31）"];
    const S = await st();
    let subs;
    if (["全部", "*", "all"].includes(P[2])) subs = "*";
    else {
      subs = P[2].split(/[,，、]/).map(x => x.trim()).filter(Boolean);
      const listed = S.strategies.filter(s => s.listed).map(s => s.code);
      const bad = subs.filter(c => !listed.includes(c));
      if (!subs.length || bad.length) return [`策略 ${bad.join(",") || "（空白）"} 沒有上架。已上架：${listed.join(",") || "（沒有）"}；或寫「全部」`];
    }
    let u = find(S, who), id, note;
    if (u) id = u.id;
    else if (NAME_RE.test(who)) { id = who; note = who; }
    else {                                                                    // 姓名 → 自動代號 c<yymmdd><3 碼>
      const d = today().slice(2).replace(/-/g, "");
      do { id = "c" + d + String(Math.floor(Math.random() * 1000)).padStart(3, "0"); } while (S.users.some(x => x.id === id));
      note = who;
    }
    const r = await call("invite?id=" + encodeURIComponent(id), { subs, exp, ...(note ? { note } : {}) });
    if (r.status !== 200) return ["產開通碼失敗：" + (r.j.error || "HTTP " + r.status)];
    const code = r.j.code.slice(0, 4) + "-" + r.j.code.slice(4);
    return [`✓ 開通碼 ${code}（${u ? "既有" : "新"}客戶 ${id}${note || (u && u.note) ? "，" + (note || u.note) : ""}；訂閱 ${subs === "*" ? "全部" : subs.join(",")}；到期 ${exp}；開通碼 24 小時內有效、只能用一次）\n下一則可以直接轉給客戶。`,
            `GEA 下單機開通資料\n1. 下載安裝：${VERSION.url || origin}\n2. 開通碼：${code}（24 小時內有效、只能用一次）\n3. 安裝後打開「GEA 下單機設定精靈」，照畫面一步一步填（需要國票憑證、身分證、電子交易密碼）。\n有問題請聯絡營業員。`];
  }
  if (cmd === "/客戶") {
    const S = await st();
    if (P.length < 2) return [S.users.length ? "客戶（" + S.users.length + "）：\n" + S.users.map(u => `${u.online ? "●" : "○"} ${u.id}${u.note ? "（" + u.note + "）" : ""} ${u.off || "正常"}｜訂閱 ${subsTxt(u)}｜到期 ${u.exp || "不限"}`).join("\n") + "\n\n● 在線　○ 離線；/客戶、/訂閱、/停用、/恢復 可用完整代號、名稱或代號末 4 碼" : "還沒有客戶"];
    const pk = pick(S, P[1]); if (pk.msg) return [pk.msg];
    const u = pk.u;
    const inv = (S.invites || []).find(x => x.id === u.id);
    return [[`客戶 ${u.id}${u.note ? "（" + u.note + "）" : ""}`, `狀態：${u.off || "正常"}${u.enabled ? "" : "（已停用）"}`, `訂閱：${u.subs === "**" ? "全部含下架（GEA 自己的機器）" : u.subs === "*" ? "全部（已上架）" : u.subs || "（沒有）"}`,
             `期間：${u.start || "不限"} ～ ${u.exp || "不限"}`, `在線：${u.online ? "是（" + u.online + " 條）" : "否"}`, `版本：${u.ver || "—"}`,
             `身分證：${(u.ids || []).map(x => x.mask + (x.admin ? "（管理者）" : "")).join("、") || "還沒綁"}`, `最後對帳：${u.recon || "—"}`,
             inv ? `開通碼待用：${new Date(inv.exp_ms + 8 * 3600e3).toISOString().slice(5, 16).replace("T", " ")} 前` : ""].filter(Boolean).join("\n")];
  }
  if (cmd === "/停用" || cmd === "/恢復") {
    if (P.length < 2) return ["格式：" + cmd + " <代號>"];
    const S = await st(), pk = pick(S, P[1]);
    if (pk.msg) return [pk.msg];
    const u = pk.u;
    const r = await call((cmd === "/停用" ? "disable" : "enable") + "?id=" + encodeURIComponent(u.id), {});
    return [r.status === 200 ? `✓ ${u.id} 已${cmd.slice(1)}` + (cmd === "/停用" ? `（踢掉在線連線 ${r.j.kicked || 0} 條；只停送訊號、不平倉）` : "") : "失敗：" + (r.j.error || r.status)];
  }
  // 11-02 12:15 第 2 項：/策略、/上架、/下架、/訂閱（只認 Evans，同 tgHook）
  if (cmd === "/策略") {
    const S = await st();
    if (!S.strategies.length) return ["還沒有策略（傳送端送出第一則訊號後會自動登記、預設下架）"];
    const tw = ms => ms ? new Date(ms + 8 * 3600e3).toISOString().slice(5, 16).replace("T", " ") : "—";
    return ["策略（" + S.strategies.length + "）：\n" + S.strategies.map(s => {
      const n = S.users.filter(u => u.subs !== "*" && u.subs !== "**" && String(u.subs || "").split(",").includes(s.code)).length;
      const all = S.users.filter(u => u.subs === "**" || s.listed && u.subs === "*").length;
      return `${s.listed ? "✅ 上架" : "⛔ 下架"} ${s.code}${s.paused ? "（⏸ 風控暫停）" : ""}｜最後訊號 ${tw(s.last)}｜訂閱 ${n} 人${all ? "＋全部 " + all + " 人" : ""}`;
    }).join("\n") + "\n\n上架：/上架 <策略>　下架：/下架 <策略>　改客戶訂閱：/訂閱 <代號或姓名> <策略逗號分隔或 全部>"];
  }
  if (cmd === "/上架" || cmd === "/下架") {
    if (P.length < 2) return ["格式：" + cmd + " <策略>（先用 /策略 看代號）"];
    const S = await st(), s = S.strategies.find(x => x.code === P[1]);
    if (!s) return [`沒有策略 ${P[1]}（傳送端還沒送過訊號？）。目前有：${S.strategies.map(x => x.code).join(",") || "（沒有）"}`];
    const on = cmd === "/上架";
    if (s.listed === on) return [`${s.code} 本來就是${on ? "上架" : "下架"}`];
    const r = await call("strategy?code=" + encodeURIComponent(s.code), { listed: on });
    return [r.status === 200 ? `✓ ${s.code} 已${on ? "上架（訂閱它或訂閱全部的客戶，下單機下次重連的快照會多出這支，預設「不跟單」）" : "下架（客戶下單機不會自動平倉）"}` : "失敗：" + (r.j.error || r.status)];
  }
  if (cmd === "/訂閱") {
    if (P.length < 3) return ["格式：/訂閱 <代號、姓名或代號末 4 碼> <策略逗號分隔或 全部>\n例：/訂閱 王小明 GEA5,GEA_S_V2　或　/訂閱 8751 GEA5\n（/客戶 看全部客戶的代號與訂閱）"];
    const S = await st(), pk = pick(S, P[1]);
    if (pk.msg) return [pk.msg];
    const u = pk.u;
    let subs;
    if (["全部", "*", "all"].includes(P[2])) subs = "*";
    else {
      subs = P[2].split(/[,，、]/).map(x => x.trim()).filter(Boolean);
      const listed = S.strategies.filter(s => s.listed).map(s => s.code), bad = subs.filter(c => !listed.includes(c));
      if (!subs.length || bad.length) return [`策略 ${bad.join(",") || "（空白）"} 沒有上架。已上架：${listed.join(",") || "（沒有）"}；或寫「全部」`];
    }
    const listedOf = x => x === "*" ? S.strategies.filter(s => s.listed).map(s => s.code) : String(x || "").split(",").filter(Boolean);
    const before = listedOf(u.subs), after = listedOf(subs === "*" ? "*" : subs.join(","));
    const r = await call("set?id=" + encodeURIComponent(u.id), { subs });
    if (r.status !== 200) return ["失敗：" + (r.j.error || r.status)];
    const add = after.filter(c => !before.includes(c)), del = before.filter(c => !after.includes(c));
    return [`✓ ${u.id}${u.note ? "（" + u.note + "）" : ""} 訂閱改成 ${subs === "*" ? "全部" : subs.join(",")}（不用重發開通碼）` +
      (add.length ? `\n新增：${add.join(",")}（在線的下單機已即時推送 ${r.j.pushed || 0} 台；不在線的下次連上時多出；預設「只收訊號、不跟單」）` : "") +
      (del.length ? `\n取消：${del.join(",")}（不再收訊號；帳上還有部位的照「客戶保留部位」處理，不自動平倉）` : "")];
  }
  if (cmd === "/登入") {
    const r = await doCall(adminDo(env), "/_otl_new", { origin, quiet: true });
    return [r.link ? `管理頁一次性登入連結（10 分鐘內、用一次就失效；在要登入的裝置打開、按「進入」）：\n${r.link}` : "產生失敗：" + (r.error || "")];
  }
  return [HELP];
}
// 11-02 14:15 二、6：TG 指令閘門——chat_id＝TG_CHAT_ID 而且傳訊者 user id＝TG_ADMIN_UID（Evans）兩個都符合才執行（run）；
//   同一個群組裡別人下的「/指令」→ warn（不理，TG 給 Evans 一行）；其他（別的聊天室、一般聊天、不是文字）→ drop（不回）。
export function tgGate(m, env) {
  const adminUid = String(env.TG_ADMIN_UID || env.TG_CHAT_ID || "");
  if (!m || !m.chat || String(m.chat.id) !== String(env.TG_CHAT_ID) || typeof m.text !== "string") return { act: "drop" };
  if (m.from && String(m.from.id) === adminUid) return { act: "run" };
  if (!m.text.trim().startsWith("/")) return { act: "drop" };
  const who = String((m.from && (m.from.username || m.from.first_name)) || "不明").slice(0, 40);
  return { act: "warn", warn: `⚠ TG：${who}（user id ${m.from ? m.from.id : "?"}）下了指令「${m.text.trim().split(/\s+/)[0].slice(0, 30)}」→ 不理（只認 Evans）` };
}
async function tgHook(req, env, u) {
  if (!env.TG_HOOK_SECRET || !same(req.headers.get("x-telegram-bot-api-secret-token") || "", env.TG_HOOK_SECRET)) return J({ error: "unauthorized" }, 401);
  const up = await req.json().catch(() => ({})) || {}, m = up.message || {};
  // 只認 Evans：chat_id＝TG_CHAT_ID 而且傳訊者 from.id＝TG_ADMIN_UID（11-02 01:10 一、2；沒設 TG_ADMIN_UID 時退回要求 from.id＝TG_CHAT_ID＝私訊本人）
  const g = tgGate(m, env);
  if (g.act === "drop") return J({ ok: true });
  if (g.act === "warn") {                                           // 11-02 14:15 二、6：群組裡別人下指令 → 不理，TG 給 Evans 一行
    await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: env.TG_CHAT_ID, text: g.warn }) }).catch(() => null);
    return J({ ok: true, ignored: true });
  }
  for (const t of await tgCommand(env, u.origin, m.text, "gea"))
    await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: env.TG_CHAT_ID, text: t.slice(0, 3500), disable_web_page_preview: true }) }).catch(() => null);
  return J({ ok: true });
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    const ch = u.searchParams.get("ch") || "";
    // 11-02 14:15 三、1：瀏覽器開根網址（Evans 開成沒有 /admin 的網址）→ 一頁只有一個大按鈕「進入管理頁」；程式照舊拿 JSON
    if (u.pathname === "/" && (req.headers.get("accept") || "").includes("text/html")) return new Response(ROOT_HTML, { headers: PAGE_HEADERS });
    if (u.pathname === "/") return J({ ok: true, name: "gea-signal-relay", paths: ["/ws", "/health", "/redeem", "/contracts", "/tg", "/version", "/admin", "/admin/*", "/console", "/login", "/tg_hook"] });
    if (u.pathname === "/console" || u.pathname === "/admin") return new Response(CONSOLE_HTML, { headers: PAGE_HEADERS });
    if (u.pathname === "/tg_hook" && req.method === "POST") return tgHook(req, env, u);
    if (u.pathname === "/login_req" && req.method === "POST") {
      const r = await doCall(adminDo(env), "/_otl_new", { origin: u.origin });
      return J(r.ok ? { ok: true, sent: !!r.sent } : { error: r.error || "失敗" }, r.ok ? 200 : 429);
    }
    if (u.pathname === "/login") {
      const again = "請在 TG 傳「/登入」給 bot，或在管理頁按「用 TG 登入」重新產生。";
      if (req.method === "POST") {
        const f = await req.formData().catch(() => null), t = f ? String(f.get("t") || "") : "";
        const r = await doCall(adminDo(env), "/_otl_use", { t });
        if (!r.sid) return LOGIN_PAGE("這個一次性登入連結已用過或已過期（10 分鐘）。" + again);
        return new Response(null, { status: 302, headers: { location: "/admin", "cache-control": "no-store",
          "set-cookie": `${ADMIN_COOKIE}=${r.sid}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESS_MS / 1000}` } });
      }
      const t = u.searchParams.get("t") || "";
      const r = /^[0-9a-f]{48}$/.test(t) ? await doCall(adminDo(env), "/_otl_peek", { t }) : {};
      if (!r.ok) return LOGIN_PAGE("這個一次性登入連結已用過、已過期（10 分鐘）或不完整。" + again);
      return LOGIN_PAGE(`一次性登入：按下後就失效，${r.min} 分鐘內有效；登入後這台裝置 12 小時內不用再登入。`,
        `<form method="post" action="/login"><input type="hidden" name="t" value="${t}"><button type="submit">在這台裝置進入管理頁</button></form>`);
    }
    if (u.pathname === "/logout") {
      const sid = cookieOf(req, ADMIN_COOKIE);
      if (sid) await doCall(adminDo(env), "/_sess_del", { sid });
      return new Response(null, { status: 302, headers: { location: "/admin", "cache-control": "no-store", "set-cookie": `${ADMIN_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` } });
    }
    if (u.pathname === "/version") return new Response(JSON.stringify(VERSION), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });   // 不用 token：內容有簽章，客戶端驗簽才採用
    if (!["/ws", "/health", "/redeem", "/contracts", "/tg"].includes(u.pathname) && !u.pathname.startsWith("/admin/")) return J({ error: "not found" }, 404);
    if (!env.RELAY_PUB_TOKEN || !env.RELAY_ADMIN_TOKEN) return J({ error: "relay secrets not set" }, 503);
    if (!NAME_RE.test(ch)) return J({ error: "bad ch" }, 400);
    if (u.pathname.startsWith("/admin/") && !same(bearer(req), env.RELAY_ADMIN_TOKEN) && !(await sessOk(req, env))) return J({ error: "unauthorized" }, 401);
    if (u.pathname === "/admin/tggate") {                                     // 自動測試：TG 指令閘門（假的 chat／from；只回判斷、不發 TG）
      if (!/^t\d+$|^test/.test(ch)) return J({ error: "tggate 只限測試頻道" }, 403);
      const b = await req.json().catch(() => ({})) || {};
      const fake = { TG_CHAT_ID: "-100777", TG_ADMIN_UID: "555" };
      return J(tgGate({ chat: { id: b.chat }, from: b.from == null ? undefined : { id: b.from, username: b.name }, text: b.text }, fake));
    }
    if (u.pathname === "/admin/tgcmd") {                                      // 自動測試：TG 指令跑在測試頻道、回覆直接回傳（不發 TG）
      if (!/^t\d+$|^test/.test(ch)) return J({ error: "tgcmd 只限測試頻道" }, 403);
      const b = await req.json().catch(() => ({})) || {};
      if (/^\/登入/.test(String(b.text || "").trim())) return J({ replies: ["（測試頻道不產登入連結）"] });
      return J({ replies: await tgCommand(env, u.origin, b.text, ch) });
    }
    if (u.pathname === "/redeem" && req.method !== "POST") return J({ error: "POST only" }, 405);
    if (u.pathname === "/contracts" && (!bearer(req) || !NAME_RE.test(u.searchParams.get("id") || ""))) return J({ error: "unauthorized" }, 401);
    // 11-01 21:00 A2：客戶端沒連 WebSocket 的行程（設定精靈、GeaApiCheck）要給 Evans 的 TG → POST /tg?ch=&id=（客戶 token；跟 ws 的 tg 同一套限量）
    if (u.pathname === "/tg" && (req.method !== "POST" || !bearer(req) || !NAME_RE.test(u.searchParams.get("id") || ""))) return J({ error: "unauthorized" }, 401);
    if (u.pathname === "/ws") {
      if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") return J({ error: "expected websocket" }, 426);
      const role = u.searchParams.get("role"), id = u.searchParams.get("id") || "";
      if (!["pub", "sub"].includes(role) || !NAME_RE.test(id)) return J({ error: "bad role or id" }, 400);
      if (role === "pub" && !bearer(req)) return J({ error: "unauthorized" }, 401);   // 11-01 23:40：RELAY_PUB_TOKEN 或 pubtok（DO 裡驗）
      if (role === "sub" && !bearer(req)) return J({ error: "unauthorized" }, 401);
    }
    const stub = env.RELAY.get(env.RELAY.idFromName(ch));
    return stub.fetch(req);
  },
  // 每小時：踢掉剛到期的在線連線；台北 09:00 那一班另外發到期前 3 天提醒
  async scheduled(ev, env, ctx) {
    for (const ch of String(env.RELAY_CHANNELS || "gea").split(",").map(x => x.trim()).filter(x => NAME_RE.test(x))) {
      const stub = env.RELAY.get(env.RELAY.idFromName(ch));
      ctx.waitUntil(stub.fetch("https://relay.internal/cron?ch=" + ch + (REPORT_CRONS.includes(ev.cron) ? "&k=rep" : "")));   // 20261218a：收盤回報檢查那兩班只查回報
    }
  },
};

const STALE_S = 150;   // 用戶端每 30 秒 ping；150 秒＝連漏 4 次以上才算殭屍（測試可用 var RELAY_STALE_S 縮短）
// 20261127a 作者斷線提示（【新】總指揮 11-26 第 4 項）：頻道裡沒有任何傳送端（pub）連線持續 AUTHOR_GRACE_S（60 秒）→ 送 {"ctl":"author","on":false,"since":<離線時間 ms>}；
//   pub 連著但 STALE_S（150 秒）沒心跳也沒訊息 → sweep 關掉、算離線（所以「沒心跳」最晚 150＋60 秒內通知）。pub 重新連上 → 立刻送 {"ctl":"author","on":true}。
//   只送給 hello 帶 caps:["author"] 的接收端（20261127a 起）；舊版收到不認得的 ctl 會發 TG，所以不送。接收端送 hello 時中繼回一則現況。
//   偵測靠 DO alarm：pub 在線時每 60 秒醒一次看心跳；最後一條 pub 斷線時排在 60 秒後確認。
const AUTHOR_GRACE_S = 60;
// P37（【舊】總指揮 11-29 裁示）：作者離線「連續」超過 AUTHOR_TG_S（300 秒，從最後一條 pub 斷線算）→ 中繼發 TG 給 Evans（只給 Evans、一次離線只發一則）；
//   之後 pub 重新連上 → 再發一則「恢復」（附離線多久）。60～300 秒內就回來的不發。自動測試頻道 t<時間> 用 90 秒（tg() 只計數、不真的發）。
const AUTHOR_TG_S = 300, AUTHOR_TG_TEST_S = 90;

export class Relay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.sql = ctx.storage.sql;
    this.schema();
    this.dead = new WeakSet();
    this.tgRate = new Map();
    this.staleMs = (Number(env.RELAY_STALE_S) || STALE_S) * 1e3;
    // 心跳：自動回應，不喚醒 DO、不計 duration
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  schema() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS msgs(seq INTEGER PRIMARY KEY, rts INTEGER NOT NULL, body TEXT NOT NULL);
                   CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, th TEXT NOT NULL, enabled INTEGER NOT NULL, created INTEGER NOT NULL);
                   CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
                   CREATE TABLE IF NOT EXISTS strategies(code TEXT PRIMARY KEY, name TEXT, listed INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
                   CREATE TABLE IF NOT EXISTS latest(strat TEXT PRIMARY KEY, seq INTEGER NOT NULL, rts INTEGER NOT NULL, body TEXT NOT NULL);
                   CREATE TABLE IF NOT EXISTS risk(strat TEXT NOT NULL, ts INTEGER NOT NULL);
                   CREATE INDEX IF NOT EXISTS risk_i ON risk(strat, ts);
                   CREATE TABLE IF NOT EXISTS invites(code TEXT PRIMARY KEY, id TEXT NOT NULL, created INTEGER NOT NULL, exp_ms INTEGER NOT NULL);
                   CREATE TABLE IF NOT EXISTS binds(id TEXT NOT NULL, sh TEXT NOT NULL, mask TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, PRIMARY KEY(id, sh));
                   CREATE TABLE IF NOT EXISTS idadmin(sh TEXT PRIMARY KEY, mask TEXT NOT NULL DEFAULT '');
                   CREATE TABLE IF NOT EXISTS pubtok(id TEXT PRIMARY KEY, th TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);`);
    // 10-18 20:40 升級：users 加訂閱、到期日、備註、最後連線；msgs 加策略欄（舊用戶訂閱＝"*"，照舊全收）
    // 11-01 升級：users 加開始、客戶 TG、版本、最後對帳、到期提醒；strategies 加風控暫停
    for (const [t, c] of [["users", "subs TEXT NOT NULL DEFAULT '*'"], ["users", "exp TEXT NOT NULL DEFAULT ''"], ["users", "note TEXT NOT NULL DEFAULT ''"],
                          ["users", "last_seen INTEGER"], ["msgs", "strat TEXT"],
                          ["users", "start TEXT NOT NULL DEFAULT ''"], ["users", "tg TEXT NOT NULL DEFAULT ''"], ["users", "ver TEXT"],
                          ["users", "recon TEXT"], ["users", "recon_at INTEGER"], ["users", "warned TEXT NOT NULL DEFAULT ''"],
                          ["strategies", "paused INTEGER NOT NULL DEFAULT 0"], ["strategies", "paused_at INTEGER"], ["strategies", "paused_why TEXT"],
                          ["msgs", "held INTEGER NOT NULL DEFAULT 0"], ["invites", "kind TEXT NOT NULL DEFAULT 'sub'"], ["invites", "note TEXT NOT NULL DEFAULT ''"], ["invites", "used_at INTEGER"]]) {
      if (!this.sql.exec(`PRAGMA table_info(${t})`).toArray().some(r => r.name === c.split(" ")[0])) this.sql.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`);
    }
  }

  lastSeq() {
    const r = this.sql.exec("SELECT MAX(seq) AS m FROM msgs").one();
    return r.m == null ? Number(this.meta("floor") || 0) : r.m;
  }

  meta(k, v) {
    if (v === undefined) {
      const r = this.sql.exec("SELECT v FROM meta WHERE k=?", k).toArray();
      return r.length ? r[0].v : null;
    }
    this.sql.exec("INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", k, String(v));
  }
  riskMax() { return Number(this.meta("risk_max")) || 4; }
  riskWin() { return Number(this.meta("risk_win")) || 60; }

  async tg(chat, text) {
    const tok = this.env.TG_BOT_TOKEN;
    if (!tok || !chat) return false;
    if (/^t\d+$/.test(this.chName || (this.chName = this.meta("ch") || ""))) { this.meta("tg_test_n", Number(this.meta("tg_test_n") || 0) + 1); return true; }   // 自動測試頻道 t<時間>：不真的發，只計數
    try {
      const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text: String(text).slice(0, 3500) }) });
      return r.ok;
    } catch (e) { return false; }
  }
  evans(text) { return this.tg(this.env.TG_CHAT_ID, "【下單中繼】" + text); }
  // 客戶端給 Evans 的通知（ws 的 tg 與 POST /tg 共用）：每個代號 10 分鐘最多 30 則
  async relayTg(id, text, who = "客戶 ") {
    const now = Date.now(), L = (this.tgRate.get(id) || []).filter(t => now - t < 600e3);
    if (L.length >= 30) { if (L.length === 30) { L.push(now); this.tgRate.set(id, L); await this.evans(`客戶 ${id} 10 分鐘內通知超過 30 則，之後的先不轉發`); } return false; }
    L.push(now); this.tgRate.set(id, L);
    return await this.evans(`${who}${id}：${String(text || "").slice(0, 1500)}`);
  }

  // ── 身分證綁定（11-01 21:00 B）：idh（客戶端算好的 64 位十六進位）→ 加頻道 salt 的 sh；salt 第一次用到時產生、存 meta（不出 DO）
  async idSh(idh) {
    if (!/^[0-9a-f]{64}$/.test(String(idh || ""))) return null;
    let salt = this.meta("id_salt");
    if (!salt) { salt = newToken(); this.meta("id_salt", salt); }
    return await sha256(salt + "|" + idh);
  }
  static mask(m) { return String(m || "").replace(/[^0-9A-Za-z*]/g, "").slice(0, 12); }
  binds(id) { return this.sql.exec("SELECT sh, mask FROM binds WHERE id=?", id).toArray(); }
  isIdAdmin(sh) { return !!sh && this.sql.exec("SELECT sh FROM idadmin WHERE sh=?", sh).toArray().length > 0; }
  // 對綁定：回 null＝通過（沒綁過就當場綁上）；否則回原因
  async bindCheck(id, sh, mask, note) {
    const B = this.binds(id);
    if (!B.length) {
      if (!sh) return null;                                                   // 舊版客戶端不帶身分證：照舊放行（等新版第一次帶上來再綁）
      this.sql.exec("INSERT INTO binds(id, sh, mask, created) VALUES(?,?,?,?) ON CONFLICT DO NOTHING", id, sh, Relay.mask(mask), Date.now());
      await this.evans(`客戶 ${id}（${note || "沒有備註"}）綁定身分證 ${Relay.mask(mask) || "（沒給遮罩）"}`);
      return null;
    }
    if (sh && B.some(b => b.sh === sh)) return null;
    return `身分證與開通時不同（開通時 ${B.map(b => b.mask).join("、")}，這次 ${sh ? Relay.mask(mask) || "沒給遮罩" : "沒帶身分證（舊版）"}）`;
  }
  static overlap(a, b) {                                                      // 兩份訂閱重疊的策略；"*"＝全部（"**" 也當全部算）
    if (!a || !b) return [];
    if (a === "**") a = "*"; if (b === "**") b = "*";
    if (a === "*" && b === "*") return ["全部"];
    if (a === "*") return b.split(",").filter(Boolean);
    if (b === "*") return a.split(",").filter(Boolean);
    const B = new Set(b.split(","));
    return a.split(",").filter(x => x && B.has(x));
  }
  // 同一身分證、別的代號在線且訂閱重疊 → 回原因（管理者身分證：只擋兩台都是 real）
  dupCheck(id, sh, mode, U) {
    if (!sh) return null;
    // 11-09（Evans 同意）：不分管理者，兩台都是 real 才擋；d11 收到 4014 會自動改 sim 重連
    for (const ws of this.live("sub")) {
      const a = ws.deserializeAttachment() || {};
      if (a.id === id || a.sh !== sh) continue;
      const ov = Relay.overlap(U[id] && U[id].subs, U[a.id] && U[a.id].subs);
      if (!ov.length) continue;
      if (mode !== "real" || a.mode !== "real") continue;
      return `同一身分證的代號 ${a.id} 已在線且是真單，又訂了同一支策略（${ov.slice(0, 5).join(",")}）；同時只能一台真單，其他台要用模擬`;
    }
    return null;
  }

  // ── 路由規則：回 null＝會送；否則回不送的原因（keepPaused＝快照用：風控暫停不算，快照本來就只有暫停前的最新狀態）
  users() { return Object.fromEntries(this.sql.exec("SELECT * FROM users").toArray().map(r => [r.id, r])); }
  strats() { return Object.fromEntries(this.sql.exec("SELECT * FROM strategies").toArray().map(r => [r.code, r])); }
  why(user, strat, S, keepPaused) {
    const off = offWhy(user);
    if (off) return off;
    if (!keepPaused && S[strat] && S[strat].paused) return "連續下單風控暫停";
    if (user.subs === "**") return null;                                      // 全部含下架（GEA 自己的機器）
    if (!S[strat] || !S[strat].listed) return "策略未上架";
    if (user.subs === "*") return null;
    if (!user.subs.split(",").includes(strat)) return "沒訂閱";
    return null;
  }
  static stratOf(body) { try { return String(JSON.parse(body).Strategy || ""); } catch (e) { return ""; } }
  parseSubs(v) {
    if (v === "**" || (Array.isArray(v) && v.includes("**"))) return "**";
    if (v === "*" || (Array.isArray(v) && v.includes("*"))) return "*";
    if (!Array.isArray(v)) v = String(v || "").split(",");
    return v.map(x => String(x).trim()).filter(x => NAME_RE.test(x)).join(",");
  }
  // 最後活動時間：自動回應 ping 的時間（getWebSocketAutoResponseTimestamp）、最後訊息時間、連上時間取最晚
  lastAct(ws) {
    const a = ws.deserializeAttachment() || {}, t = this.ctx.getWebSocketAutoResponseTimestamp(ws);
    return Math.max(a.at || 0, a.rx || 0, t ? t.getTime() : 0);
  }
  sweep() {
    const now = Date.now(); let n = 0;
    for (const ws of this.ctx.getWebSockets()) if (now - this.lastAct(ws) > this.staleMs) { try { ws.close(1001, "stale"); } catch (e) { } this.dead.add(ws); n++; }
    return n;
  }
  live(tag) { return this.ctx.getWebSockets(tag).filter(ws => !this.dead.has(ws)); }   // 剛踢掉、還在關閉中的不算
  // 把這個用戶的在線連線關掉：新接收端（v=2）4012＝服務期限已到（不重連、不平倉）；舊接收端照舊 4003
  kick(id, why) {
    let n = 0;
    for (const ws of this.live("s:" + id)) {
      const a = ws.deserializeAttachment() || {};
      try { ws.close(a.v2 ? 4012 : 4003, a.v2 ? "service ended: " + why.replace(/[^\x20-\x7e]/g, "").slice(0, 60) : why === "停用" ? "disabled" : "expired"); } catch (e) { }
      this.dead.add(ws); n++;
    }
    return n;
  }
  // 風控解除：最新一則（含暫停期間）寫進快照，送 ctl:align 給有權收的 v2 接收端（舊接收端不認得 → 不送，下次連線的快照對帳會發現差異）
  align(strat) {
    const last = this.sql.exec("SELECT seq, body FROM msgs WHERE strat=? ORDER BY seq DESC LIMIT 1", strat).toArray()[0];
    if (!last) return { to: [], seq: null };
    this.sql.exec("INSERT INTO latest(strat, seq, rts, body) VALUES(?,?,?,?) ON CONFLICT(strat) DO UPDATE SET seq=excluded.seq, rts=excluded.rts, body=excluded.body",
                  strat, last.seq, Date.now(), last.body);
    this.sweep();
    const U = this.users(), S = this.strats(), to = [], msg = '{"ctl":"align","strat":"' + strat + '","items":[' + last.body + "]}";
    for (const s of this.live("sub")) {
      const a = s.deserializeAttachment() || {};
      if (a.v2 && this.why(U[a.id], strat, S) === null) { this.send(s, msg); to.push(a.id); }
    }
    return { to, seq: last.seq };
  }

  broadcast(data, strat) {
    this.sweep();
    const U = this.users(), S = this.strats(), to = [];
    let online = 0;
    for (const s of this.live("sub")) {
      online++;
      const a = s.deserializeAttachment() || {};
      if (this.why(U[a.id], strat, S) === null) { this.send(s, data); to.push(a.id); }
    }
    return { to, online };
  }

  state() {
    const swept = this.sweep(), now = Date.now();
    const conns = this.live().map(ws => { const a = ws.deserializeAttachment() || {};
      return { role: a.role, id: a.id, v2: !!a.v2, mode: a.mode || null, idm: a.idm || null, colo: a.colo || null, since: new Date(a.at || 0).toISOString(),
        idle_s: Math.round((now - this.lastAct(ws)) / 1000) }; });
    const online = {};
    for (const ws of this.live("sub")) { const a = ws.deserializeAttachment() || {}; online[a.id] = (online[a.id] || 0) + 1; }
    const stat = Object.fromEntries(this.sql.exec("SELECT strat, COUNT(*) AS n, MAX(rts) AS last FROM msgs GROUP BY strat").toArray().map(r => [r.strat, r]));
    const snap = Object.fromEntries(this.sql.exec("SELECT strat, seq, rts FROM latest").toArray().map(r => [r.strat, r]));
    return { today: today(), last_seq: this.lastSeq(), pubs_online: this.ctx.getWebSockets("pub").length,
      swept, conns, risk: { max: this.riskMax(), win: this.riskWin() },
      users: this.sql.exec("SELECT id, enabled, subs, start, exp, note, tg, ver, recon, recon_at, created, last_seen FROM users ORDER BY id").toArray()
        .map(r => ({ ...r, tg: r.tg ? "已設" : "", enabled: !!r.enabled, expired: expired(r), off: offWhy(r), online: online[r.id] || 0,
          ids: this.binds(r.id).map(b => ({ sh: b.sh, mask: b.mask, admin: this.isIdAdmin(b.sh) })) })),
      strategies: this.sql.exec("SELECT * FROM strategies ORDER BY code").toArray()
        .map(r => ({ ...r, listed: !!r.listed, paused: !!r.paused, kept: stat[r.code] ? stat[r.code].n : 0, last: stat[r.code] ? stat[r.code].last : null,
          snap_seq: snap[r.code] ? snap[r.code].seq : null })),
      invites: this.sql.exec("SELECT code, id, exp_ms, kind FROM invites WHERE exp_ms > ? AND used_at IS NULL ORDER BY exp_ms", now).toArray(),
      pubs: this.sql.exec("SELECT id, enabled, note, created FROM pubtok ORDER BY id").toArray()
        .map(r => ({ ...r, enabled: !!r.enabled, online: this.live("p:" + r.id).length })),
      contracts_ver: CONTRACTS.ver, tg_test: Number(this.meta("tg_test_n") || 0) };
  }

  // 部位快照：每支策略最新一則已轉送的原文（他有權收的）。連上時（sub 帶 snap:1）與 /訂閱 改完（11-15 A5）共用同一段
  snapMsg(user, S) {
    const items = this.sql.exec("SELECT strat, body FROM latest ORDER BY strat").toArray()
      .filter(r => this.why(user, r.strat, S, true) === null).map(r => r.body);
    // 11-02 10:35 第 1 項：快照可能是空的（還沒有任何已轉送的訊號）→ 另給「他訂閱、而且已上架」的策略清單（訂閱全部＝所有已上架），接收端拿來建策略列
    // 11-02 13:45 第 2c 項：順便給服務到期日（下單機「服務到期」燈用）
    return '{"ctl":"snap","n":' + items.length + ',"strats":' + JSON.stringify(this.stratsOf(user, S)) + ',"exp":' + JSON.stringify(user.exp || "") + ',"items":[' + items.join(",") + "]}";
  }
  stratsOf(user, S) {
    return Object.values(S).filter(x => user.subs === "**" || x.listed && (user.subs === "*" || String(user.subs || "").split(",").includes(x.code))).map(x => x.code).sort();
  }
  // 11-15 A5：/訂閱 改完 → 對這個客戶在線的新接收端（v=2）立刻推新快照（下單機收到就跑新增／移除訂閱，不用等重連），再 TG 給 Evans＋客戶
  async subsChanged(id, before) {
    const user = this.users()[id], S = this.strats();
    if (!user) return { pushed: 0 };
    const after = this.stratsOf(user, S), add = after.filter(c => !before.includes(c)), del = before.filter(c => !after.includes(c));
    if (!add.length && !del.length) return { pushed: 0, add, del };
    let pushed = 0;
    for (const ws of this.live("s:" + id)) {
      const a = ws.deserializeAttachment() || {};
      if (!a.v2) continue;                                                    // 舊接收端不認得中途快照 → 照舊等重連
      try { this.send(ws, this.snapMsg(user, S)); pushed++; } catch (e) { }
    }
    const txt = `訂閱已更新：${add.length ? "新增 " + add.join("、") + "（預設只收訊號、不跟單；要跟單請在下單機主畫面自己打開）" : ""}${add.length && del.length ? "；" : ""}${del.length ? "移除 " + del.join("、") + "（不再收訊號；帳上還有部位的不自動平倉）" : ""}`;
    await this.evans(`客戶 ${id}${user.note ? "（" + user.note + "）" : ""} ${txt}｜在線下單機 ${pushed} 台已即時更新${pushed ? "" : "（不在線，下次連上時更新）"}`);
    if (user.tg) await this.tg(user.tg, "【GEA 下單機】" + txt);
    return { pushed, add, del };
  }
  // 新增或改用戶欄位（/admin/user、/admin/set、/admin/invite 共用）；回錯誤字串或 null
  applyUser(id, body, qs) {
    for (const k of ["start", "exp"]) if (k in body && body[k] && !WHEN_RE.test(body[k])) return k + " 格式 YYYY-MM-DD 或 YYYY-MM-DDTHH:MM";
    if ("tg" in body && body.tg && !/^-?\d{1,20}$/.test(String(body.tg))) return "tg 要是 Telegram chat id（數字）";
    if ("subs" in body || qs != null) this.sql.exec("UPDATE users SET subs=? WHERE id=?", "subs" in body ? this.parseSubs(body.subs) : this.parseSubs(qs === "*" ? "*" : qs.split(",")), id);
    if ("start" in body) this.sql.exec("UPDATE users SET start=? WHERE id=?", String(body.start || ""), id);
    if ("exp" in body) this.sql.exec("UPDATE users SET exp=?, warned='' WHERE id=?", String(body.exp || ""), id);
    if ("note" in body) this.sql.exec("UPDATE users SET note=? WHERE id=?", String(body.note).slice(0, 80), id);
    if ("tg" in body) this.sql.exec("UPDATE users SET tg=? WHERE id=?", String(body.tg || ""), id);
    return null;
  }

  async fetch(req) {
    const u = new URL(req.url), p = u.pathname, id = u.searchParams.get("id") || "";
    if (!this.chName && u.searchParams.get("ch")) { this.chName = u.searchParams.get("ch"); if (this.meta("ch") !== this.chName) this.meta("ch", this.chName); }
    if (p.startsWith("/_")) return this.adminInternal(p, await req.json().catch(() => ({})) || {});   // 只有 Worker 自己呼叫得到（外層白名單沒有 /_ 開頭）
    if (p === "/ws") return this.accept(req, u.searchParams.get("role"), id, u.searchParams.get("v") === "2");
    if (p === "/cron") return u.searchParams.get("k") === "rep" ? this.repCheck() : this.cron();
    if (p === "/health") {
      const now = Date.now();
      const n1h = this.sql.exec("SELECT COUNT(*) AS n FROM msgs WHERE rts > ?", now - 3600e3).one().n;
      const last = this.sql.exec("SELECT seq, rts FROM msgs ORDER BY seq DESC LIMIT 1").toArray()[0];
      return J({ ch: u.searchParams.get("ch"), now: new Date(now).toISOString(),
        last_pub: last ? new Date(last.rts).toISOString() : null, last_seq: last ? last.seq : null,
        last_pub_age_s: last ? Math.round((now - last.rts) / 1000) : null,
        subs_online: this.ctx.getWebSockets("sub").length, pubs_online: this.ctx.getWebSockets("pub").length,
        author: this.authorMsg(), signals_1h: n1h, stored: this.sql.exec("SELECT COUNT(*) AS n FROM msgs").one().n });
    }
    if (p === "/redeem") return this.redeem(req);
    if (p === "/tg") {
      const a = this.sql.exec("SELECT id, th FROM users WHERE id=?", u.searchParams.get("id")).toArray()[0];
      if (!a || !same(await sha256(bearer(req)), a.th)) return J({ error: "unauthorized" }, 401);
      let m; try { m = await req.json(); } catch (e) { return J({ error: "bad json" }, 400); }
      this.noteReport(a.id, m && m.tg);                                    // 20261218a：顧問電腦收盤摘要記日期（沒回報警示用）
      return J({ ok: await this.relayTg(a.id, m && m.tg) });
    }
    if (p === "/contracts") {                                                 // 只要 token 對就給（服務期間外也給：合約表不會下單，只是讓到期客戶續約後馬上能用）
      const r = this.sql.exec("SELECT th FROM users WHERE id=?", u.searchParams.get("id")).toArray()[0];
      if (!r || !same(await sha256(bearer(req)), r.th)) return J({ error: "unauthorized" }, 401);
      return new Response(CONTRACTS.csv, { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store",
        "x-gea-sig": CONTRACTS.sig, "x-gea-ver": CONTRACTS.ver } });
    }
    // ── 管理端點（Worker 已驗 RELAY_ADMIN_TOKEN）
    if (p === "/admin/users") {
      return J({ users: this.sql.exec("SELECT id, enabled, created FROM users ORDER BY id").toArray()
        .map(r => ({ id: r.id, enabled: !!r.enabled, created: new Date(r.created).toISOString(),
          online: this.ctx.getWebSockets("s:" + r.id).length })) });
    }
    if (p === "/admin/state") return J({ ch: u.searchParams.get("ch"), ...this.state() });
    if (p === "/admin/replay") {
      const user = this.users()[id], S = this.strats(), since = Number(u.searchParams.get("since") || 0);
      const rows = this.sql.exec("SELECT seq, strat, body FROM msgs WHERE seq > ? ORDER BY seq", since).toArray();
      return J({ id, since, will: rows.filter(r => this.why(user, r.strat || Relay.stratOf(r.body), S) === null).map(r => r.seq),
        skipped: rows.filter(r => this.why(user, r.strat || Relay.stratOf(r.body), S) !== null).map(r => [r.seq, r.strat, this.why(user, r.strat || Relay.stratOf(r.body), S)]) });
    }
    if (req.method !== "POST") return J({ error: "POST only" }, 405);
    const body = await req.json().catch(() => ({})) || {};
    if (p === "/admin/strategy" || p === "/admin/strategy_delete") {
      const code = u.searchParams.get("code") || "";
      if (!NAME_RE.test(code)) return J({ error: "bad code" }, 400);
      if (p === "/admin/strategy_delete") return J({ ok: true, deleted: this.sql.exec("DELETE FROM strategies WHERE code=?", code).rowsWritten });
      this.sql.exec("INSERT INTO strategies(code, name, listed, created) VALUES(?,?,0,?) ON CONFLICT(code) DO NOTHING", code, code, Date.now());
      if ("listed" in body) this.sql.exec("UPDATE strategies SET listed=? WHERE code=?", body.listed ? 1 : 0, code);
      if ("name" in body) this.sql.exec("UPDATE strategies SET name=? WHERE code=?", String(body.name).slice(0, 40), code);
      let aligned = null;
      if ("paused" in body && !body.paused) {
        const was = this.sql.exec("SELECT paused FROM strategies WHERE code=?", code).one().paused;
        this.sql.exec("UPDATE strategies SET paused=0, paused_why=NULL WHERE code=?", code); this.sql.exec("DELETE FROM risk WHERE strat=?", code);
        if (was) aligned = this.align(code);
      }
      return J({ ok: true, strategy: this.sql.exec("SELECT * FROM strategies WHERE code=?", code).one(), aligned });
    }
    if (p === "/admin/risk") {
      const mx = Number(body.max), win = Number(body.win);
      if ("max" in body && !(Number.isInteger(mx) && mx >= 1 && mx <= 100)) return J({ error: "max 1～100" }, 400);
      if ("win" in body && !(Number.isInteger(win) && win >= 5 && win <= 3600)) return J({ error: "win 5～3600 秒" }, 400);
      if ("max" in body) this.meta("risk_max", mx);
      if ("win" in body) this.meta("risk_win", win);
      return J({ ok: true, risk: { max: this.riskMax(), win: this.riskWin() } });
    }
    if (p === "/admin/simulate") {
      const strat = String(body.strategy || ""), U = this.users(), S = this.strats();
      const on = {}; for (const ws of this.ctx.getWebSockets("sub")) on[(ws.deserializeAttachment() || {}).id] = true;
      return J({ strategy: strat, listed: !!(S[strat] && S[strat].listed), paused: !!(S[strat] && S[strat].paused),
        users: Object.values(U).map(x => { const w = this.why(x, strat, S); return { id: x.id, receive: w === null, why: w || (on[x.id] ? "在線，立刻收到" : "離線，上線後補發") }; }) });
    }
    if (p === "/admin/testpub") {
      if (!/^test/.test(u.searchParams.get("ch") || "")) return J({ error: "testpub 只限 test 開頭的測試頻道" }, 403);
      const strat = String(body.strategy || "");
      if (!NAME_RE.test(strat)) return J({ error: "bad strategy" }, 400);
      const seq = this.lastSeq() + 1;
      const data = JSON.stringify({ Seq: seq, TsMs: Date.now(), Strategy: strat, Raw: String(body.raw || "TEST"), Sig: "TEST-UNSIGNED" });
      this.store(seq, strat, data);
      return J({ ok: true, seq, ...this.broadcast(data, strat) });
    }
    if (p === "/admin/reset") {
      const n = this.sql.exec("SELECT COUNT(*) AS n FROM msgs").one().n;
      this.sql.exec("DELETE FROM msgs");
      this.meta("floor", 0);
      return J({ ok: true, deleted: n });
    }
    if (p === "/admin/purge") {
      for (const ws of this.ctx.getWebSockets()) ws.close(4010, "channel purged");
      await this.ctx.storage.deleteAll();
      this.schema();                                                          // 同一個實例清空後還會再用（測試頻道）
      return J({ ok: true });
    }
    if (p === "/admin/bind" || p === "/admin/unbind" || p === "/admin/idadmin") {    // 11-01 21:00 B：一個代號多個身分證、管理者身分證（只有 Evans）
      if (p !== "/admin/idadmin" && !this.sql.exec("SELECT id FROM users WHERE id=?", id).toArray().length) return J({ error: "no such user" }, 404);
      const sh = body.sh && /^[0-9a-f]{64}$/.test(body.sh) ? body.sh : await this.idSh(body.idh);
      if (!sh) return J({ error: "要給 idh（瀏覽器算好的 SHA-256）或 sh" }, 400);
      if (p === "/admin/bind") {
        this.sql.exec("INSERT INTO binds(id, sh, mask, created) VALUES(?,?,?,?) ON CONFLICT(id, sh) DO UPDATE SET mask=excluded.mask", id, sh, Relay.mask(body.idm), Date.now());
        return J({ ok: true, id, ids: this.binds(id) });
      }
      if (p === "/admin/unbind") return J({ ok: true, id, removed: this.sql.exec("DELETE FROM binds WHERE id=? AND sh=?", id, sh).rowsWritten, ids: this.binds(id) });
      if (body.admin === false) this.sql.exec("DELETE FROM idadmin WHERE sh=?", sh);
      else this.sql.exec("INSERT INTO idadmin(sh, mask) VALUES(?,?) ON CONFLICT(sh) DO UPDATE SET mask=excluded.mask", sh,
                         Relay.mask(body.idm) || (this.sql.exec("SELECT mask FROM binds WHERE sh=? LIMIT 1", sh).toArray()[0] || {}).mask || "");
      return J({ ok: true, sh, admin: this.isIdAdmin(sh) });
    }
    if (!NAME_RE.test(id)) return J({ error: "bad id" }, 400);
    if (p === "/admin/invite" && body.kind === "pub") {                     // 11-01 23:40：傳送端開通碼（不建客戶、不綁身分證）
      this.sql.exec("DELETE FROM invites WHERE (id=? AND kind='pub' AND used_at IS NULL) OR exp_ms < ?", id, Date.now() - INV_KEEP);
      let code;
      do { code = newInvite(); } while (this.sql.exec("SELECT code FROM invites WHERE code=?", code).toArray().length);
      const exp = Date.now() + 24 * 3600e3;
      this.sql.exec("INSERT INTO invites(code, id, created, exp_ms, kind, note) VALUES(?,?,?,?,'pub',?)", code, id, Date.now(), exp, String(body.note || "").slice(0, 80));
      return J({ ok: true, id, code, kind: "pub", expires: new Date(exp).toISOString() });
    }
    if (p === "/admin/pub_disable" || p === "/admin/pub_enable") {
      const on = p === "/admin/pub_enable" ? 1 : 0;
      const n = this.sql.exec("UPDATE pubtok SET enabled=? WHERE id=?", on, id).rowsWritten;
      let kicked = 0;
      if (!on) for (const ws of this.live("p:" + id)) { try { ws.close(4003, "pub disabled"); } catch (e) { } this.dead.add(ws); kicked++; }
      return n ? J({ ok: true, id, enabled: !!on, kicked }) : J({ error: "no such pub" }, 404);
    }
    if (p === "/admin/user" || p === "/admin/invite") {
      const tok = newToken();
      const qs = u.searchParams.get("subs");                                  // 新用戶預設什麼都沒訂；body 或 ?subs= 可直接指定
      if (p === "/admin/invite" && (body.subs === "**" || Array.isArray(body.subs) && body.subs.includes("**") || qs === "**"))
        return J({ error: "開通碼不能給「全部含下架」（**）；只有 GEA 自己的機器在管理頁設定" }, 400);   // 11-02 13:45 第 1 項
      const isNew = !this.sql.exec("SELECT id FROM users WHERE id=?", id).toArray().length;
      if (isNew) this.sql.exec("INSERT INTO users(id, th, enabled, created, subs) VALUES(?,?,1,?,'')", id, await sha256(tok), Date.now());
      const bad = this.applyUser(id, body, qs);
      if (bad) { if (isNew) this.sql.exec("DELETE FROM users WHERE id=?", id); return J({ error: bad }, 400); }
      if (p === "/admin/invite") {                                            // 開通碼：token 等客戶用開通碼換（現有 token 不動）
        this.sql.exec("DELETE FROM invites WHERE (id=? AND kind='sub' AND used_at IS NULL) OR exp_ms < ?", id, Date.now() - INV_KEEP);
        let code;
        do { code = newInvite(); } while (this.sql.exec("SELECT code FROM invites WHERE code=?", code).toArray().length);
        const exp = Date.now() + 24 * 3600e3;
        this.sql.exec("INSERT INTO invites(code, id, created, exp_ms) VALUES(?,?,?,?)", code, id, Date.now(), exp);
        return J({ ok: true, id, code, expires: new Date(exp).toISOString() });
      }
      this.sql.exec("UPDATE users SET th=?, enabled=1 WHERE id=?", await sha256(tok), id);
      for (const ws of this.ctx.getWebSockets("s:" + id)) ws.close(4003, "token reissued");   // 舊 token 的連線踢掉
      return J({ ok: true, id, token: tok });
    }
    if (p === "/admin/set") {
      const x = this.sql.exec("SELECT * FROM users WHERE id=?", id).toArray()[0];
      if (!x) return J({ error: "no such user" }, 404);
      const before = this.stratsOf(x, this.strats());
      const bad = this.applyUser(id, body, null);
      if (bad) return J({ error: bad }, 400);
      const y = this.sql.exec("SELECT * FROM users WHERE id=?", id).one();
      const off = offWhy(y);
      const kicked = off ? this.kick(id, off) : 0;
      const sc = !off && "subs" in body ? await this.subsChanged(id, before) : { pushed: 0 };   // 11-15 A5：訂閱一改就推新快照＋TG
      return J({ ok: true, user: { id: y.id, subs: y.subs, start: y.start, exp: y.exp, note: y.note, enabled: !!y.enabled, off }, kicked, pushed: sc.pushed, add: sc.add || [], del: sc.del || [] });
    }
    if (p === "/admin/disable" || p === "/admin/enable") {
      const on = p === "/admin/enable" ? 1 : 0;
      const n = this.sql.exec("UPDATE users SET enabled=? WHERE id=?", on, id).rowsWritten;
      const kicked = on ? 0 : this.kick(id, "停用");
      return n ? J({ ok: true, id, enabled: !!on, kicked }) : J({ error: "no such user" }, 404);
    }
    return J({ error: "not found" }, 404);
  }

  // 11-01 21:00 C：管理頁一次性登入與 cookie（只在 DO「__admin」用；只存雜湊）
  async adminInternal(p, b) {
    const now = Date.now();
    this.sql.exec("DELETE FROM meta WHERE (k LIKE 'otl:%' OR k LIKE 'sess:%') AND CAST(v AS INTEGER) < ?", now);
    if (p === "/_otl_new") {
      const L = JSON.parse(this.meta("otl_rl") || "[]").filter(t => now - t < 600e3);
      if (L.length >= 5) return J({ error: "10 分鐘內最多產 5 次登入連結" });
      L.push(now); this.meta("otl_rl", JSON.stringify(L));
      const t = newToken();
      this.meta("otl:" + await sha256(t), now + OTL_MS);
      const link = String(b.origin || "") + "/login?t=" + t;
      if (b.quiet) return J({ ok: true, link });
      return J({ ok: true, sent: await this.tg(this.env.TG_CHAT_ID, "GEA 下單訊號管理頁：一次性登入連結（10 分鐘內、用一次就失效；在要登入的裝置打開、按「進入」）：\n" + link) });
    }
    if (p === "/_otl_peek" || p === "/_otl_use") {
      if (!/^[0-9a-f]{48}$/.test(String(b.t || ""))) return J({});
      const k = "otl:" + await sha256(b.t), e = Number(this.meta(k) || 0);
      if (e < now) return J({});
      if (p === "/_otl_peek") return J({ ok: true, min: Math.max(1, Math.round((e - now) / 60e3)) });
      this.sql.exec("DELETE FROM meta WHERE k=?", k);                          // 用一次就失效
      const sid = newToken() + newToken();
      this.meta("sess:" + await sha256(sid), now + SESS_MS);
      await this.evans("管理頁已用一次性連結登入（12 小時內有效）。不是你登入的話請馬上告訴 W。");
      return J({ sid });
    }
    if (p === "/_sess") return J({ ok: /^[0-9a-f]{96}$/.test(String(b.sid || "")) && Number(this.meta("sess:" + await sha256(b.sid)) || 0) > now });
    if (p === "/_sess_del") { if (b.sid) this.sql.exec("DELETE FROM meta WHERE k=?", "sess:" + await sha256(String(b.sid))); return J({ ok: true }); }
    return J({ error: "not found" }, 404);
  }

  // 開通碼換 token（不用登入）：一次性、24 小時；每分鐘錯 20 次以上先擋（防猜碼）
  async redeem(req) {
    const now = Date.now(), minute = Math.floor(now / 60e3);
    const fail = JSON.parse(this.meta("redeem_fail") || "[0,0]");
    if (fail[0] === minute && fail[1] >= 20) return J({ error: "嘗試太多次，請一分鐘後再試" }, 429);
    const body = await req.json().catch(() => ({})) || {};
    const code = String(body.code || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    const r = code.length === 8 ? this.sql.exec("SELECT * FROM invites WHERE code=?", code).toArray()[0] : null;
    if (!r || r.used_at || r.exp_ms < now) {                                  // 11-02 08:00 二、2：用過／過期／不對分開回（用過、過期的留 7 天才分得出來）
      this.meta("redeem_fail", JSON.stringify([minute, fail[0] === minute ? fail[1] + 1 : 1]));
      if (!r) return J({ error: "開通碼不對，請核對 8 碼（沒有 0、O、1、I）", why: "bad" }, 404);
      if (r.used_at) return J({ error: "開通碼已經用過（只能用一次）", why: "used" }, 404);
      return J({ error: "開通碼已過期（超過 24 小時），請營業員重新產生", why: "expired" }, 404);
    }
    if ((r.kind === "pub") !== (body.want === "pub"))                        // 11-01 23:40：填錯地方 → 400、開通碼不作廢（舊版客戶端沒帶 want＝客戶開通碼）
      return J({ error: r.kind === "pub" ? "這是管理者開通碼（傳送端用），請在設定精靈第 0 步「我有管理者開通碼」輸入" : "這不是管理者開通碼（客戶的開通碼請在第 3 步「開通碼」填）", why: "wrong kind" }, 400);
    if (r.kind === "pub") {                                                   // 11-01 23:40：傳送端開通碼 → 傳送端 token（換 token 踢掉同代號舊連線）
      this.sql.exec("UPDATE invites SET used_at=? WHERE code=?", now, code);
      const tok = newToken();
      this.sql.exec("INSERT INTO pubtok(id, th, enabled, note, created) VALUES(?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET th=excluded.th, enabled=1, note=excluded.note",
                    r.id, await sha256(tok), r.note || "", Date.now());
      for (const ws of this.live("p:" + r.id)) { try { ws.close(4003, "token reissued"); } catch (e) { } this.dead.add(ws); }
      await this.evans(`傳送端 ${r.id}${r.note ? "（" + r.note + "）" : ""} 已用管理者開通碼開通` + (body.ver ? `，版本 ${String(body.ver).slice(0, 20)}` : ""));
      return J({ ok: true, role: "pub", id: r.id, token: tok, ch: new URL(req.url).searchParams.get("ch") });
    }
    const user = this.sql.exec("SELECT * FROM users WHERE id=?", r.id).toArray()[0];
    if (!user) { this.sql.exec("DELETE FROM invites WHERE code=?", code); return J({ error: "這個開通碼的用戶已被刪除，請聯絡營業員" }, 404); }
    const bad = await this.bindCheck(r.id, await this.idSh(body.idh), body.idm, user.note);   // 11-01 21:00 B：對不上時開通碼不作廢（營業員解除綁定後可再用）
    if (bad) {
      await this.evans(`⚠ 客戶 ${r.id}（${user.note || "沒有備註"}）用開通碼開通被擋：${bad}`);
      return J({ error: "身分證與開通時不同，請聯絡營業員", why: "id mismatch" }, 403);
    }
    this.sql.exec("UPDATE invites SET used_at=? WHERE code=?", now, code);   // 一次性：先作廢再發 token（11-02：留 used_at 7 天，重填才回得出「已經用過」）
    const tok = newToken();
    this.sql.exec("UPDATE users SET th=? WHERE id=?", await sha256(tok), r.id);
    for (const ws of this.ctx.getWebSockets("s:" + r.id)) ws.close(4003, "token reissued");
    await this.evans(`客戶 ${r.id}（${user.note || "沒有備註"}）已用開通碼開通` + (body.ver ? `，接收端版本 ${String(body.ver).slice(0, 20)}` : ""));
    return J({ ok: true, role: "sub", id: r.id, token: tok, ch: new URL(req.url).searchParams.get("ch"), off: offWhy(user) });
  }

  // 每小時：踢掉不在服務期間的在線連線；台北 09 點那班：到期前 3 天（含）內、還沒提醒過這個到期日的 → TG Evans＋客戶
  // 20261218a：顧問電腦收盤摘要 → meta rep:<代號>:day／night＝收到那天的台北日期
  noteReport(id, text) {
    if (!reportIds(this.env).includes(id)) return;
    const m = /永豐 (日|夜)盤[^\n]*?收：/.exec(String(text || "")), k = m ? (m[1] === "日" ? "day" : "night") : null;
    if (k) this.meta(`rep:${id}:${k}`, tpDate(Date.now()));
  }
  async repCheck(nowMs) {
    const now = nowMs || Date.now(), d = tpDate(now), h = new Date(now + 8 * 3600e3).getUTCHours();
    const kind = h >= 12 ? "day" : "night", sess = kind === "day" ? d : tpDate(now - 86400e3);
    if (!isTwTrading(sess)) return J({ ok: true, kind, skip: "非交易日 " + sess });
    const warned = [];
    for (const id of reportIds(this.env)) {
      if (!this.sql.exec("SELECT id FROM users WHERE id=?", id).toArray().length) continue;
      if (this.meta(`rep:${id}:${kind}`) === d || this.meta(`repwarn:${id}:${kind}`) === d) continue;
      this.meta(`repwarn:${id}:${kind}`, d);
      await this.evans(`⚠ 顧問電腦（${id}）${kind === "day" ? "日盤 13:45" : "夜盤 05:00"} 收盤後 30 分鐘沒回報，可能監看程式停了`);
      warned.push(id);
    }
    return J({ ok: true, kind, sess, warned });
  }

  async cron() {
    const now = Date.now(), hourTp = new Date(now + 8 * 3600e3).getUTCHours();
    let kicked = 0, warned = [];
    for (const x of Object.values(this.users())) {
      const off = offWhy(x, now);
      if (off) {
        const k = this.kick(x.id, off);
        kicked += k;
        if (k) await this.evans(`客戶 ${x.id}（${x.note || "沒有備註"}）${off} → 已停止轉送並關閉他的接收端連線（不平倉）。`);
        continue;
      }
      const e = tpMs(x.exp, true);
      if (hourTp === 9 && e && e - now <= 3 * 86400e3 && x.warned !== x.exp) {
        const days = Math.max(0, Math.ceil((e - now) / 86400e3));
        await this.evans(`客戶 ${x.id}（${x.note || "沒有備註"}）服務將於 ${x.exp} 到期（剩 ${days} 天）。到期後只停止送訊號，不會平倉。`);
        if (x.tg) await this.tg(x.tg, `GEA 跟單服務將於 ${x.exp} 到期（剩 ${days} 天）。到期後不再收到新訊號（不會自動平倉），續約請聯絡營業員。`);
        this.sql.exec("UPDATE users SET warned=? WHERE id=?", x.exp, x.id);
        warned.push(x.id);
      }
    }
    this.sql.exec("DELETE FROM invites WHERE exp_ms < ?", now - INV_KEEP);   // 用過、過期的作廢紀錄留 7 天
    this.sql.exec("DELETE FROM risk WHERE ts < ?", now - 3600e3);
    return J({ ok: true, kicked, warned });
  }

  async accept(req, role, id, v2) {
    let sub = {};
    if (role === "pub" && !same(bearer(req), this.env.RELAY_PUB_TOKEN)) {     // 11-01 23:40：不是訊號主機現行 token → 查傳送端開通碼換來的 token
      const r = this.sql.exec("SELECT th, enabled FROM pubtok WHERE id=?", id).toArray()[0];
      if (!r || !r.enabled || !same(await sha256(bearer(req)), r.th)) return J({ error: "unauthorized" }, 401);
    }
    if (role === "sub") {
      const r = this.sql.exec("SELECT * FROM users WHERE id=?", id).toArray()[0];
      const th = await sha256(bearer(req));
      if (!r || !same(th, r.th)) return J({ error: "unauthorized" }, 401);
      const off = offWhy(r);
      if (off && !v2) return J({ error: r.enabled ? "expired" : "disabled" }, 403);   // 舊接收端：照舊 403（連 3 次就停）
      this.sql.exec("UPDATE users SET last_seen=? WHERE id=?", Date.now(), id);
      const sh = await this.idSh(req.headers.get("x-gea-idh")), idm = Relay.mask(req.headers.get("x-gea-idm"));
      const mode = req.headers.get("x-gea-mode") === "sim" ? "sim" : "real";
      if (!off) {                                                             // 11-01 21:00 B：身分證綁定、同身分證重複在線
        const bad = await this.bindCheck(id, sh, idm, r.note);
        let dup = null;
        if (!bad) { this.sweep(); dup = this.dupCheck(id, sh, mode, this.users()); }
        if (bad || dup) {
          const key = (bad ? "idmm_tg:" : "dup_tg:") + id;
          if (this.meta(key) !== today()) { this.meta(key, today()); await this.evans(`⚠ 客戶 ${id}（${r.note || "沒有備註"}）接收端連線被拒：${bad || dup}`); }
          if (!v2) return J({ error: bad ? "id mismatch" : "duplicate" }, 403);
          const pair = new WebSocketPair();
          pair[1].accept();
          pair[1].close(bad ? 4013 : 4014, bad ? "id mismatch" : "duplicate: same id online on another code with the same strategy");
          return new Response(null, { status: 101, webSocket: pair[0] });
        }
      }
      sub = { sh, idm, mode };
      if (off) {                                                              // 新接收端：先接受再以 4012 關閉，讓它顯示「服務期限已到」而不是 token 錯
        if (this.meta("off_tg:" + id) !== today()) {                          // 每人每天只通知 Evans 一次
          this.meta("off_tg:" + id, today());
          await this.evans(`客戶 ${id}（${r.note || "沒有備註"}）接收端連線被擋：${off}。只停送訊號、不平倉；續約請到管理頁改到期日。`);
        }
        const pair = new WebSocketPair();
        pair[1].accept();
        pair[1].close(4012, "service ended: " + (r.enabled ? (tpMs(r.start, false) > Date.now() ? "not started" : "expired") : "disabled"));
        return new Response(null, { status: 101, webSocket: pair[0] });
      }
    }
    this.sweep();
    const tag = role[0] + ":" + id;
    for (const old of this.live(tag)) { try { old.close(4009, "replaced"); } catch (e) { } this.dead.add(old); }   // 同代號只留一條：新的贏
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], [role, tag]);
    pair[1].serializeAttachment({ role, id, v2: !!v2, at: Date.now(), colo: (req.cf && req.cf.colo) || null, ...sub });
    if (role === "pub") await this.pubUp();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  // ── 20261127a 作者斷線提示
  authorMsg() {
    const off = this.meta("author_off") === "1";
    return { ctl: "author", on: !off, since: off ? Number(this.meta("author_off_at") || 0) : null };
  }
  authorSend() {
    const msg = JSON.stringify(this.authorMsg()), to = [];
    for (const s of this.live("sub")) { const a = s.deserializeAttachment() || {}; if (a.author) { this.send(s, msg); to.push(a.id); } }
    return to;
  }
  async pubUp() {
    this.meta("pub_gone_at", "");
    if (this.meta("author_off") === "1") { this.meta("author_off", "0"); this.authorSend(); }
    if (this.meta("author_tg") === "1") {                                      // P37：已經發過「離線 5 分鐘」→ 補一則恢復
      const at = Number(this.meta("author_off_at") || 0), mins = at ? Math.round((Date.now() - at) / 60e3) : 0;
      this.meta("author_tg", "0");
      await this.evans(`頻道 ${this.chName || this.meta("ch") || "?"}：作者（傳送端）已恢復連線` + (at ? `，離線約 ${mins} 分鐘（${tpe(at)} 起）` : ""));
    }
    await this.ctx.storage.setAlarm(Date.now() + AUTHOR_GRACE_S * 1e3);       // 在線期間每 60 秒醒來看心跳
  }
  async alarm() {
    this.sweep();
    const now = Date.now();
    if (this.live("pub").length) { await this.ctx.storage.setAlarm(now + AUTHOR_GRACE_S * 1e3); return; }
    let gone = Number(this.meta("pub_gone_at") || 0);
    if (!gone) { gone = now; this.meta("pub_gone_at", gone); }               // 被 sweep 清掉的殭屍 pub：從現在起算 60 秒
    if (now - gone < AUTHOR_GRACE_S * 1e3 - 1e3) { await this.ctx.storage.setAlarm(gone + AUTHOR_GRACE_S * 1e3); return; }
    if (this.meta("author_off") !== "1") { this.meta("author_off", "1"); this.meta("author_off_at", gone); this.authorSend(); }
    // P37：離線連續 > 5 分鐘 → TG 給 Evans 一次；還沒到就把鬧鐘排到 5 分鐘那一刻
    const at = Number(this.meta("author_off_at") || gone), lim = (/^t\d+$/.test(this.chName || this.meta("ch") || "") ? AUTHOR_TG_TEST_S : AUTHOR_TG_S) * 1e3;
    if (this.meta("author_tg") !== "1") {
      if (now - at >= lim - 1e3) {
        this.meta("author_tg", "1");
        await this.evans(`頻道 ${this.chName || this.meta("ch") || "?"}：作者（傳送端）離線已超過 ${Math.round(lim / 60e3)} 分鐘（${tpe(at)} 起），這段時間客戶收不到新訊號、部位不動。恢復時會再通知。`);
      } else await this.ctx.storage.setAlarm(at + lim);
    }
  }

  send(ws, o) { try { ws.send(typeof o === "string" ? o : JSON.stringify(o)); } catch (e) { /* 已斷線 */ } }

  async webSocketMessage(ws, data) {
    const a = ws.deserializeAttachment() || {};
    if (!a.rx || Date.now() - a.rx > 10e3) { a.rx = Date.now(); ws.serializeAttachment(a); }   // 最後訊息時間（10 秒內不重寫）
    if (typeof data !== "string") return this.send(ws, { ctl: "err", why: "text only" });
    if (data.length > MAX_BYTES) return this.send(ws, { ctl: "err", why: "too large" });
    let m;
    try { m = JSON.parse(data); } catch (e) { return this.send(ws, { ctl: "err", why: "not json" }); }
    if (!m || typeof m !== "object" || Array.isArray(m)) return this.send(ws, { ctl: "err", why: "not object" });

    if (a.role === "sub") return this.subMessage(ws, a, m);
    if (typeof m.tg === "string" && !("Seq" in m)) return this.send(ws, { ctl: "tg", ok: await this.relayTg(a.id, m.tg, "傳送端 ") });   // 11-01 23:40：精靈裝的傳送端沒有 bot token → 經中繼 TG

    // ── 發送端：格式檢查（骨架 Signal：Seq 正整數、TsMs 數字、Sig 非空字串）
    const seq = m.Seq;
    if (!Number.isSafeInteger(seq) || seq <= 0) return this.send(ws, { ctl: "err", why: "Seq must be positive integer" });
    if (typeof m.TsMs !== "number" || !Number.isFinite(m.TsMs)) return this.send(ws, { ctl: "err", why: "TsMs must be number" });
    if (typeof m.Sig !== "string" || !m.Sig) return this.send(ws, { ctl: "err", why: "Sig missing" });
    if (seq <= this.lastSeq()) return this.send(ws, { ctl: "dup", seq, last: this.lastSeq() });
    const strat = NAME_RE.test(String(m.Strategy || "")) ? String(m.Strategy) : "";
    this.store(seq, strat, data);
    const paused = strat ? await this.riskCheck(strat) : false;
    if (paused) { this.sql.exec("UPDATE msgs SET held=1 WHERE seq=?", seq); return this.send(ws, { ctl: "ack", seq, subs: 0, online: this.live("sub").length, paused: true }); }
    if (strat) this.sql.exec("INSERT INTO latest(strat, seq, rts, body) VALUES(?,?,?,?) ON CONFLICT(strat) DO UPDATE SET seq=excluded.seq, rts=excluded.rts, body=excluded.body",
                             strat, seq, Date.now(), data);
    const b = this.broadcast(data, strat);
    this.send(ws, { ctl: "ack", seq, subs: b.to.length, online: b.online });
  }

  // 連續下單風控：回 true＝這支策略（已經或剛剛）暫停，這則不轉送
  async riskCheck(strat) {
    const S = this.sql.exec("SELECT paused FROM strategies WHERE code=?", strat).toArray()[0];
    if (S && S.paused) return true;
    const now = Date.now(), win = this.riskWin() * 1e3, mx = this.riskMax();
    this.sql.exec("INSERT INTO risk(strat, ts) VALUES(?,?)", strat, now);
    this.sql.exec("DELETE FROM risk WHERE strat=? AND ts < ?", strat, now - win);
    const n = this.sql.exec("SELECT COUNT(*) AS n FROM risk WHERE strat=?", strat).one().n;
    if (n <= mx) return false;
    const why = `${this.riskWin()} 秒內部位變動 ${n} 次（上限 ${mx}）`;
    this.sql.exec("UPDATE strategies SET paused=1, paused_at=?, paused_why=? WHERE code=?", now, why, strat);
    await this.evans(`⚠ 策略 ${strat} 連續下單風控觸發：${why} → 已暫停轉送給所有客戶。` +
                     `請確認訊號主機（例：同一策略掛在多張 MC 圖表），確認後到管理頁按「解除暫停」。暫停期間的訊號不會補送。`);
    return true;
  }

  async subMessage(ws, a, m) {
    if ("hello" in m) {
      const h = m.hello || {};
      this.sql.exec("UPDATE users SET ver=? WHERE id=?", String(h.ver || "").slice(0, 30), a.id);
      const au = Array.isArray(h.caps) && h.caps.includes("author");
      if (!a.v2 || (au && !a.author)) { a.v2 = true; if (au) a.author = true; ws.serializeAttachment(a); }
      if (au) this.send(ws, this.authorMsg());                                 // 20261127a：連上先告訴它作者現在在不在
      return;
    }
    if ("recon" in m) {
      const r = m.recon || {};
      this.sql.exec("UPDATE users SET recon=?, recon_at=? WHERE id=?", (r.ok ? "✓ " : "✗ ") + String(r.detail || "").slice(0, 300), Date.now(), a.id);
      return;
    }
    if ("tg" in m) {                                                          // 客戶端要給 Evans 的通知：中繼用 Worker secret 轉發
      const ok = await this.relayTg(a.id, m.tg);
      if (m.ack) this.send(ws, { ctl: "tg", ok });
      return;
    }
    if (!("since" in m)) return this.send(ws, { ctl: "err", why: "sub can only send since/hello/recon/tg" });
    const since = Number(m.since);
    if (!Number.isFinite(since) || since < 0) return this.send(ws, { ctl: "err", why: "bad since" });
    const user = this.users()[a.id], S = this.strats();
    if (m.snap) this.send(ws, this.snapMsg(user, S));                       // 部位快照（連上時；/訂閱 改完也會推，見 /admin/set）
    const rows = this.sql.exec("SELECT seq, strat, body FROM msgs WHERE seq > ? AND held=0 ORDER BY seq", since).toArray()
      .filter(r => this.why(user, r.strat || Relay.stratOf(r.body), S) === null);       // 只補他有權收的
    for (const r of rows) this.send(ws, r.body);
    const oldest = this.sql.exec("SELECT MIN(seq) AS m FROM msgs").one().m;
    // gap：要補的比保留的最舊一則還早（超過 500 則）→ 告訴接收端有缺，由接收端 Telegram 回報
    return this.send(ws, { ctl: "replayed", n: rows.length, last: this.lastSeq(),
      gap: oldest != null && since + 1 < oldest && since < this.lastSeq() ? [since + 1, oldest - 1] : null });
  }

  store(seq, strat, data) {
    this.sql.exec("INSERT INTO msgs(seq, rts, body, strat) VALUES(?,?,?,?)", seq, Date.now(), data, strat);
    this.sql.exec(`DELETE FROM msgs WHERE seq < (SELECT MIN(seq) FROM (SELECT seq FROM msgs ORDER BY seq DESC LIMIT ${KEEP}))`);
    this.meta("floor", seq);
    if (strat) this.sql.exec("INSERT INTO strategies(code, name, listed, created) VALUES(?,?,0,?) ON CONFLICT(code) DO NOTHING", strat, strat, Date.now());  // 新策略自動登記成下架
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code, reason); } catch (e) { /* 已關 */ }
    const a = ws.deserializeAttachment() || {};
    if (a.role === "pub" && !this.live("pub").some(x => x !== ws)) {             // 20261127a：最後一條 pub 斷了 → 60 秒後還沒回來就通知
      this.meta("pub_gone_at", Date.now());
      await this.ctx.storage.setAlarm(Date.now() + AUTHOR_GRACE_S * 1e3);
    }
  }

  async webSocketError(ws) {
    try { ws.close(1011, "error"); } catch (e) { /* 已關 */ }
  }
}
