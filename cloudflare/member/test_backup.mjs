// test_backup.mjs ── E325 備援的本機模擬測試（不連正式站）
//   node cloudflare/member/test_backup.mjs            自己開 dev_server（node:sqlite）
//   BASE=http://127.0.0.1:8787 node test_backup.mjs   測別的本機服務（例：miniflare 的 workerd＋D1；要有 dev_entry 與 /__sql）
import {spawn} from "node:child_process";
import {gzipSync, gunzipSync} from "node:zlib";
import {createHash} from "node:crypto";
let B = process.env.BASE, child = null, ok = 0, bad = 0;
if (B && !/^http:\/\/127\.0\.0\.1:/.test(B)) { console.error("只准測本機"); process.exit(2); }
if (!B) { child = spawn(process.execPath, [new URL("./dev_server.mjs", import.meta.url).pathname], {stdio: ["ignore", "pipe", "inherit"]});
  B = "http://127.0.0.1:" + await new Promise(r => child.stdout.on("data", d => { const m = String(d).match(/PORT (\d+)/); if (m) r(m[1]); })); }
const t = (n, c, i = "") => { c ? ok++ : bad++; console.log((c ? "✓ " : "✗ ") + n + (c || !i ? "" : "　" + i)); };
const T = s => Date.parse(s.replace(" ", "T") + "Z") / 1000, iso = x => new Date(x * 1000).toISOString().slice(0, 19);   // 台北時間當 UTC
let clock = T("2027-01-05 10:00:00");
const go = (p, o = {}) => fetch(B + p, {...o, headers: {"x-test-now": String((clock - 28800) * 1000), ...o.headers}});
const sql = (q, args) => fetch(B + "/__sql", {method: "POST", body: JSON.stringify({sql: q, args})}).then(r => r.json());
const AD = {authorization: "Bearer dev-admin"}, FD = {authorization: "Bearer dev-feed"};
const J = async r => ({st: r.status, ...(await r.json().catch(() => ({})))});
const feed = async (o, h = FD) => J(await go("/api/feed/txf", {method: "PUT", headers: h, body: JSON.stringify(o)}));
const PX = 30000, bar = (x, d = 0) => [x, PX + d, PX + 5 + d, PX - 5 + d, PX + 1 + d, 10];
const hours = (a, b, d = 0) => { const m = new Map(); for (let x = a; x <= b; x += 60) { const h = x - x % 3600; if (!m.has(h)) m.set(h, []); m.get(h).push(bar(x, d)); } return [...m].map(([h, L]) => [h, L.length * 1000 + d, L]); };
const tick = (x, c = PX) => ({t: x - x % 60 + 60, o: PX, h: PX + 9, l: PX - 9, c, v: 3, at: iso(x)});
const wLive = async (end, k) => J(await go("/api/admin/live" + (k ? "?k=" + k : ""), {method: "PUT", headers: AD, body: gzipSync(JSON.stringify({end, made: clock, who: "W", p: "x".repeat(3000)}))}));
const wTick = x => go("/api/admin/live?k=tick", {method: "PUT", headers: AD, body: JSON.stringify({...tick(x), who: "W"})});
const bk = async (k, end, x = {}) => J(await go(`/api/admin/backup?k=${k}&end=${end}`, {method: "PUT", headers: AD, body: gzipSync(JSON.stringify({end, made: clock, who: "B", ...x}))}));
const st = async () => J(await go("/api/admin/feed", {headers: AD}));
await go("/");                                                                                     // 建表
const mem = async (id, admin, subs) => { const sid = id.repeat(64).slice(0, 64), h = createHash("sha256").update(sid).digest("hex");
  await sql("INSERT INTO members(id, name, exp, on_, admin, created, subs) VALUES(?,?,?,1,?,1,?)", [id, "測試" + id, "2099-12-31", admin, subs]);
  await sql("INSERT INTO sessions(sid, member_id, created, last) VALUES(?,?,?,?)", [h, id, 1767225600 * 2, 1767225600 * 2]); return {cookie: "gea_s=" + sid}; };
const M = await mem("a", 0, "AAA"), ADM = await mem("b", 1, "");
const see = async (k, h = M, v = "") => { const r = await go(`/api/live?v=${v}${k ? "&k=" + k : ""}`, {headers: h}); const b = Buffer.from(await r.arrayBuffer());
  return {st: r.status, src: r.headers.get("x-live-src") || "", ts: r.headers.get("x-live-ts"), o: r.status === 200 ? JSON.parse(b[0] === 0x1f ? gunzipSync(b) : b) : null}; };
let r, s;

console.log("── 金鑰與權限");
t("沒帶金鑰 → 401", (await feed({hello: 1}, {})).st === 401);
t("金鑰錯 → 401", (await feed({hello: 1}, {authorization: "Bearer dev-feeX"})).st === 401);
t("管理 token 不能當 S 金鑰用", (await feed({hello: 1}, AD)).st === 401);
for (const p of ["/api/admin/members", "/api/admin/files", "/api/admin/feed", "/api/admin/feed?since=0", "/api/admin/bake?name=data_watch.js", "/api/admin/usage"]) t("S 金鑰打不開 " + p, (await go(p, {headers: FD})).status === 401);
t("S 金鑰不能寫 W 那一格", (await go("/api/admin/live", {method: "PUT", headers: FD, body: "x"})).status === 401);
t("S 金鑰不能寫備援那一格", (await go("/api/admin/backup?k=live&end=1", {method: "PUT", headers: FD, body: "x"})).status === 401);
t("S 金鑰不能救援", (await go("/api/admin/rescue", {method: "POST", headers: FD})).status === 401);
t("S 金鑰讀不到會員 API", (await go("/api/live", {headers: FD})).status === 401 && (await go("/api/me", {headers: FD})).status === 401);
t("一般會員讀不到 S 的 K 棒原始檔", (await go("/api/admin/feed?since=0", {headers: M})).status === 401);
t("沒登入讀不到即時", (await go("/api/live")).status === 401);
t("烘焙接口只給看盤區那兩種檔", (await go("/api/admin/bake?name=data_adm_lab.js", {headers: AD})).status === 400);

console.log("── 第一次補送");
const D0 = T("2027-01-05 08:46:00");
clock = T("2027-01-05 09:31:03");
r = await feed({hello: 1}); t("一開始是空的", r.g === 0 && r.hours.length === 0);
r = await feed({g: 1, begin: 1, hours: hours(T("2027-01-04 15:01:00"), T("2027-01-05 05:00:00"))});
t("還沒 commit 前不算數", r.g === 0 && (await st()).g === 0);
r = await feed({g: 1, hours: hours(D0, T("2027-01-05 09:31:00"))}); r = await feed({commit: 1});
t("commit 後才切過去", r.g === 1 && r.bt === T("2027-01-05 09:31:00"), JSON.stringify(r));
r = await J(await go("/api/admin/feed?since=0", {headers: AD}));
t("雲端讀得到完整 K 棒", r.rows.reduce((a, x) => a + x[2].length, 0) === 840 + 46 && r.more === false);
t("不合理的 K 棒被擋（高低顛倒、未來、分鐘不對）", (await feed({g: 1, hours: [[T("2027-01-05 09:00:00"), 1, [[T("2027-01-05 09:31:00"), 5, 1, 9, 5, 1]]]]})).st === 400
  && (await feed({g: 1, hours: hours(T("2027-01-05 11:00:00"), T("2027-01-05 11:01:00"))})).st === 400 && (await feed({g: 1, hours: [[T("2027-01-05 09:00:00"), 1, [bar(T("2027-01-05 10:01:00"))]]]})).st === 400);

console.log("── W 正常：S 照送，會員看到的全是 W 的");
for (let i = 0; i < 5; i++) { clock = T("2027-01-05 09:32:02") + i * 60; const e = clock - 2;
  await wTick(clock - 4); r = await feed({g: 1, hours: hours(T("2027-01-05 09:00:00"), e), tick: tick(clock - 1)}); clock += 10; await wLive(e); await wLive(e, "s_AAA"); await wLive(e, "adm");
  s = await st(); if (r.fast || s.w.live.down || s.w.adm.down) bad++; if ((await bk("live", e)).st !== 409) bad++; }
t("五分鐘內從沒判 W 停、備援寫不進去（409）", bad === 0);
for (const [k, h] of [["", M], ["tick", M], ["s_AAA", M], ["adm", ADM]]) { s = await see(k, h); t(`W 正常：${k || "整分鐘"} 是 W 的、沒有備援標記`, s.st === 200 && s.o.who === "W" && s.src === ""); }
t("沒變回 204", (await see("", M, (await see("")).ts)).st === 204);

console.log("── W 停（09:36 之後沒再推）");
const Wend = T("2027-01-05 09:36:00");
clock = T("2027-01-05 09:37:02"); r = await feed({g: 1, hours: hours(T("2027-01-05 09:00:00"), clock - 2), tick: tick(clock - 1, 30111)});
t("逐筆落後 > 45 秒 → S 改成每 3 秒送", r.fast === true, JSON.stringify(r));
s = await see("tick"); t("逐筆換成 S 的", s.o.c === 30111 && s.src === "backup"); let lastAt = s.o.at;
clock += 3; await feed({g: 1, tick: tick(clock - 1, 30112)}); r = await see("tick", M, s.ts); t("每 3 秒跟著動", r.st === 200 && r.o.c === 30112 && r.o.at > lastAt); lastAt = r.o.at;
t("整分鐘還沒滿 3 分鐘 → 不接手", (await st()).w.live.down === false && (await bk("live", T("2027-01-05 09:37:00"))).st === 409 && (await see("")).o.who === "W");
clock = T("2027-01-05 09:40:03"); const e1 = T("2027-01-05 09:40:00"); await feed({g: 1, hours: hours(T("2027-01-05 09:00:00"), e1), tick: tick(clock - 1)});
t("滿 3 分鐘 → 判 W 停", (await st()).w.live.down === true);
t("備援可以寫", (await bk("live", e1)).st === 200 && (await bk("s_AAA", e1)).st === 200 && (await bk("s_BBB", e1)).st === 200 && (await bk("adm", e1)).st === 200);
for (const [k, h] of [["", M], ["s_AAA", M], ["adm", ADM]]) { s = await see(k, h); t(`W 停：${k || "整分鐘"} 換成備援`, s.o.who === "B" && s.src === "backup"); }
t("沒訂閱的策略一樣拿不到", (await see("s_BBB")).st === 403 && (await see("adm")).st === 403);
t("盤中資金沒有備援", (await see("dash")).st === 204);
t("時間比現有的舊 → 不寫", (await bk("live", e1 - 60)).st === 409);
t("end 超過 S 的最後一根 → 不寫", (await bk("live", e1 + 60)).st === 400);
t("W 那一格原封不動", (await sql("SELECT COUNT(*) AS n FROM live WHERE id <> 1"))[0].n === 0 && (await st()).w.live.end === Wend);

console.log("── W 恢復 → 讓回");
clock = T("2027-01-05 09:42:02"); const e2 = clock - 2; await feed({g: 1, hours: hours(T("2027-01-05 09:00:00"), e2), tick: tick(clock - 1, 30222)}); await bk("live", e2); await bk("adm", e2);
await wTick(clock - 3); s = await see("tick"); t("W 的逐筆還比 S 舊 2 秒 → 先不換，不倒退", s.o.c === 30222);
r = await feed({g: 1, tick: tick(clock + 1)}); t("W 追上以前 S 不讓", r.fast === true);
clock += 4; await wTick(clock - 1); s = await see("tick"); t("W 追上 → 逐筆是 W 的", s.o.who === "W" && s.src === "");
r = await feed({g: 1, tick: tick(clock)}); t("S 收到通知，改回每分鐘一次", r.fast === false);
await wLive(e2 - 60); t("W 剛恢復推的還比備援舊一分鐘 → 先不換，不倒退", (await see("")).o.end === e2);
clock += 1; await wLive(e2); s = await see(""); t("同一分鐘 → 用 W 的", s.o.who === "W" && s.src === "");
t("讓回後備援寫不進去", (await bk("live", e2)).st === 409);
t("策略：adm 還沒推完以前照備援", (await see("s_AAA")).o.who === "B");
await wLive(e2, "adm"); t("adm 推完 → 策略也是 W 的", (await see("s_AAA")).o.who === "W" && (await see("adm", ADM)).o.who === "W");

console.log("── W、S 都停 → 不發舊資料");
clock = T("2027-01-05 10:00:02"); await feed({g: 1, hours: hours(T("2027-01-05 10:00:00"), T("2027-01-05 10:00:00")), tick: tick(clock - 1, 30333)});
t("先接手", (await see("tick")).src === "backup"); clock += 40; t("S 也停 30 秒 → 逐筆回 204", (await see("tick")).st === 204);
clock = T("2027-01-05 10:15:00"); t("S 的K超過 10 分鐘 → 不判、不寫", (await st()).w.live.down === false && (await bk("live", T("2027-01-05 10:00:00"))).st === 409);

console.log("── 收盤、休市、夜盤跨日");
clock = T("2027-01-05 13:45:03"); await feed({g: 1, hours: hours(T("2027-01-05 13:00:00"), T("2027-01-05 13:45:00"))}); clock += 10; await wLive(T("2027-01-05 13:45:00")); await wLive(T("2027-01-05 13:45:00"), "adm"); await wTick(T("2027-01-05 13:44:59"));
for (const x of ["2027-01-05 13:50:00", "2027-01-05 14:59:00", "2027-01-05 15:00:30"]) { clock = T(x); t(x.slice(5, 16) + " 收盤後不誤判", (await st()).w.live.down === false); }
clock = T("2027-01-05 15:01:02"); r = await feed({g: 1, hours: hours(T("2027-01-05 15:01:00"), T("2027-01-05 15:01:00")), tick: tick(clock - 1)});
t("夜盤第一根：整分鐘不會因為隔了一個下午就判停", (await st()).w.live.down === false); t("夜盤開盤 W 沒動 → 逐筆馬上接手", r.fast === true);
clock = T("2027-01-06 00:02:02"); const n1 = T("2027-01-06 00:02:00"); await feed({g: 1, hours: hours(T("2027-01-05 15:01:00"), n1), tick: tick(clock - 1)});
t("過午夜照樣接手", (await st()).w.live.down === true && (await bk("live", n1)).st === 200 && (await see("")).o.end === n1);
clock = T("2027-01-09 12:00:00"); t("週末／休市日（S 沒有新資料）→ 不判 W 停", (await st()).w.live.down === false && (await see("tick")).st === 204);
t("週末打開頁面看到的是最後那份，不會倒回 W 的舊資料", (await see("")).o.end === n1);

console.log("── 換月整段平移");
clock = T("2027-01-19 13:52:00"); const R0 = T("2027-01-19 08:46:00"), R1 = T("2027-01-19 13:45:00"), px = async () => (await J(await go("/api/admin/feed?since=0", {headers: AD}))).rows.flatMap(x => x[2]);
await feed({g: 1, hours: hours(R0, R1)}); await feed({g: 2, begin: 1, hours: hours(T("2027-01-18 15:01:00"), T("2027-01-19 05:00:00"), -169)});
t("送到一半：雲端還是完整的舊版", (await px()).every(b => b[1] === PX));
await feed({g: 2, hours: hours(R0, R1, -169)}); await feed({commit: 2});
t("切過去之後全部是新價，沒有新舊混在一起", (await px()).every(b => b[1] === PX - 169) && (await sql("SELECT COUNT(DISTINCT g) AS n FROM feed_hour"))[0].n === 1);
t("版號不對 → 409", (await feed({g: 5, hours: hours(R1, R1)})).st === 409 && (await feed({commit: 2})).st === 409);

console.log("── W 換月重算中（10 分鐘內不搶）");
clock = T("2027-01-19 15:02:10"); await go("/api/admin/live", {method: "PUT", headers: AD, body: gzipSync(JSON.stringify({rolling: 1, gap: -169, made: clock}))});
clock = T("2027-01-19 15:10:02"); await feed({g: 2, hours: hours(T("2027-01-19 15:01:00"), T("2027-01-19 15:10:00"))});
t("W 重算中 → 不算停、照 W 的", (await st()).w.live.down === false && (await see("")).o.rolling === 1);
clock = T("2027-01-19 15:24:02"); await feed({g: 2, hours: hours(T("2027-01-19 15:01:00"), T("2027-01-19 15:24:00"))});
t("重算超過 20 分鐘還沒好 → 當 W 停", (await st()).w.live.down === true && (await bk("live", T("2027-01-19 15:24:00"))).st === 200 && (await see("")).src === "backup");
await go("/api/admin/live", {method: "PUT", headers: AD, body: "不是 gzip"});
t("W 推的內容讀不出時間 → 當 W 正常，不接手", (await st()).w.live.down === false && (await go("/api/live", {headers: M})).headers.get("x-live-src") === null);

console.log("── 換月紀錄（S 的 TXF_SJ.state.json，只收接縫時間與價差）");
const RL = [{label: "2027-01-19T13:37", diff: -169}];
r = await feed({roll: RL}); t("收下並給雲端讀", r.st === 200 && JSON.stringify((await st()).roll) === JSON.stringify(RL));
t("格式不對 → 400", (await feed({roll: [{label: "x", diff: 1}]})).st === 400 && (await feed({roll: "x"})).st === 400);
await feed({g: 2, hours: hours(T("2027-01-19 15:24:00"), T("2027-01-19 15:25:00"))}); t("之後送K不會把它洗掉", (await st()).roll.length === 1);

console.log("── 雲端主要（FEED_MAIN=cloud；預設 w，上面全部都是預設）");
t("預設是 W 主要", (await st()).main === 0);
const CM = {"x-test-main": "cloud"}, cs = async k => see(k, {...M, ...CM}), cst = async () => J(await go("/api/admin/feed", {headers: {...AD, ...CM}})), cbk = async (k, end) => J(await go(`/api/admin/backup?k=${k}&end=${end}`, {method: "PUT", headers: {...AD, ...CM}, body: gzipSync(JSON.stringify({end, made: clock, who: "B"}))}));
const cf = o => feed(o, {...FD, ...CM}), C0 = T("2027-01-20 10:00:00");
clock = C0 + 2; await wLive(C0); await wLive(C0, "adm"); await wTick(C0); r = await cf({g: 2, hours: hours(C0, C0), tick: tick(C0 + 1)});
t("W 正常也照樣要雲端算、S 每 3 秒送", r.fast === true && (await cst()).w.live.down === true && (await cbk("live", C0)).st === 200 && (await cbk("adm", C0)).st === 200);
let q = await cs(""); t("同時間發雲端的，標 cloud（不顯示備援）", q.o.who === "B" && q.src === "cloud"); t("逐筆也發 S 的", (await cs("tick")).src === "cloud");
clock = C0 + 64; await wLive(C0 + 60); await wTick(C0 + 63); q = await cs(""); t("W 只快一根 → 不換來換去", q.o.who === "B");
for (let i = 2; i <= 3; i++) { clock = C0 + i * 60 + 4; await wLive(C0 + i * 60); await wLive(C0 + i * 60, "adm"); await wTick(clock - 1); }
q = await cs(""); t("雲端落後 3 分鐘 → 換 W，標 w-backup", q.o.who === "W" && q.src === "w-backup"); t("S 逐筆停了 → 換 W 的逐筆", (await cs("tick")).src === "w-backup");
await cf({g: 2, hours: hours(C0, C0 + 180), tick: tick(clock)}); await cbk("live", C0 + 180); q = await cs(""); t("雲端恢復 → 換回雲端", q.o.who === "B" && q.o.end === C0 + 180);
t("改回 w 馬上回到原本行為", (await see("")).o.who === "W" && (await bk("live", C0 + 180)).st === 409);

console.log(`通過 ${ok}，失敗 ${bad}`); child && child.kill(); process.exit(bad ? 1 : 0);
