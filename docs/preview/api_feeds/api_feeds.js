/* api_feeds.js ── 雲端新51（12-11）已申請金鑰接上線的呈現（預覽＝日後併進 template 的同一段程式，不另寫一套）
   資料：data/api_feeds/cal.json（EIA 公布日＋重點聽證，給「總經行事曆」併入）、hearings.json、eia_wpsr.json、yt_new.json
   產生：CustomerServiceANDSales tools/api_feeds.py（StaticWebPage api_feeds.yml 每小時）。
   併進 template 時：macroCal() 的 E 陣列在去重前加一行 `afCalEvents(AFCAL).forEach(e => E.push(e))`；其餘三張卡掛在總經頁籤「事件與風險」下。 */
const AF_WK = "日一二三四五六";
function afEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c])); }
function afLoad(p) { return fetch(p + "?v=" + Date.now(), {cache: "no-cache"}).then(r => r.ok ? r.json() : null).catch(() => null); }

/* 總經行事曆要併入的列：格式跟 macroCal() 的 E 一樣 {d, t, k, b, x} */
function afCalEvents(C) {
  return ((C && C.events) || []).map(e => ({d: e.d, t: e.t, k: e.k, b: e.b, x: e.x || "", u: e.u || "", lv: e.lv || 0}));
}

function afCalTable(rows, today) {
  const R = rows.filter(e => e.d >= today).sort((a, b) => a.d.localeCompare(b.d) || (b.lv || 0) - (a.lv || 0));
  if (!R.length) return '<div class="af-empty">沒有日程（資料還沒產生，或都已過去）。</div>';
  return `<div class="af-tbl"><table><thead><tr><th>日期</th><th>星期</th><th>事件</th><th>類別</th><th>備註</th><th>依據</th></tr></thead><tbody>` +
    R.map(e => `<tr><td class="num">${afEsc(e.d)}</td><td>${AF_WK[new Date(e.d + "T00:00:00Z").getUTCDay()]}</td>` +
      `<td style="font-weight:${e.lv >= 3 ? 800 : 600}">${e.u ? `<a href="${afEsc(e.u)}" target="_blank" rel="noopener">${afEsc(e.t)}</a>` : afEsc(e.t)}${e.lv >= 3 ? ' <span class="af-hot">重點</span>' : ""}</td>` +
      `<td><span class="af-chip">${afEsc(e.k)}</span></td><td class="af-wrap">${afEsc(e.x)}</td><td class="af-dim af-wrap">${afEsc(e.b)}</td></tr>`).join("") +
    `</tbody></table></div>`;
}

function afEiaCard(E) {
  if (!E) return '<div class="af-empty">載不到 data/api_feeds/eia_wpsr.json</div>';
  const L = E.latest || {}, f = v => v == null ? "—" : (v / 1000).toFixed(1), g = v => v == null ? "—" : (v > 0 ? "+" : "") + (v / 1000).toFixed(1);
  const nx = (E.releases || []).find(r => r.release_tw >= (E.asof || ""));
  const rows = [["商業原油（不含 SPR）", L.crude, L.crude_chg], ["庫欣原油", L.cushing, L.cushing_chg], ["汽油", L.gasoline, L.gasoline_chg],
                ["餾分油", L.distillate, L.distillate_chg], ["戰略儲備 SPR", L.spr, L.spr_chg]];
  return `<div class="af-sub">下一次公布：${nx ? `台灣 ${afEsc(nx.release_tw)}（美東 ${afEsc(nx.release_et)}${nx.holiday ? "，" + afEsc(nx.holiday) + " 改期" : ""}）` : "—"}</div>` +
    (L.period ? `<div class="af-tbl"><table><thead><tr><th>項目（週結束 ${afEsc(L.period)}）</th><th class="num">庫存（百萬桶）</th><th class="num">週變動</th></tr></thead><tbody>` +
      rows.map(([n, v, c]) => `<tr><td>${n}</td><td class="num">${f(v)}</td><td class="num ${c > 0 ? "af-up" : c < 0 ? "af-dn" : ""}">${g(c)}</td></tr>`).join("") + `</tbody></table></div>`
      : '<div class="af-empty">還沒有數字（等 EIA_KEY 那一班跑完）。</div>') +
    `<div class="af-note">資料：美國能源資訊署 EIA 官方 API（api.eia.gov v2）；公布時間：EIA 官方時間表（平常週三 10:30 美東，假日週改期）。抓取時間 ${afEsc(E.asof || "—")}。庫存增加＝紅、減少＝綠只表示方向，不代表利多利空。</div>`;
}

function afHearCard(H) {
  if (!H) return '<div class="af-empty">載不到 data/api_feeds/hearings.json（要 CONGRESS_API_KEY 那一班跑完才有）</div>';
  const today = (H.asof || "").slice(0, 10), R = (H.items || []).filter(x => x.d >= today && x.lv >= 1);
  return (R.length ? `<div class="af-tbl"><table><thead><tr><th>台灣時間</th><th>重點</th><th>委員會</th><th>會議</th><th>證人</th><th>狀態</th></tr></thead><tbody>` +
    R.map(x => `<tr><td class="num">${afEsc(x.tw)}</td><td>${"★".repeat(x.lv)}${x.tags.length ? "<br><span class='af-dim'>" + afEsc(x.tags.join("、")) + "</span>" : ""}</td>` +
      `<td class="af-wrap">${afEsc((x.committees || []).join("／"))}</td><td class="af-wrap"><a href="${afEsc(x.u)}" target="_blank" rel="noopener">${afEsc(x.title)}</a></td>` +
      `<td class="af-wrap">${(x.witnesses || []).slice(0, 4).map(w => afEsc([w.name, w.organization].filter(Boolean).join("，"))).join("<br>") || "<span class='af-dim'>未公布</span>"}</td>` +
      `<td>${afEsc(x.status || "")}</td></tr>`).join("") + `</tbody></table></div>` : '<div class="af-empty">未來 60 天沒有財經相關的委員會會議。</div>') +
    `<div class="af-note">資料：congress.gov 官方 API（committee-meeting），抓取 ${afEsc(H.asof || "—")}。${afEsc(H.rule || "")}。證人名單通常開會前一週內才公布。</div>`;
}

function afYtCard(Y) {
  if (!Y) return '<div class="af-empty">載不到 data/api_feeds/yt_new.json（要 YOUTUBE_API_KEY 那一班跑完才有）</div>';
  const V = Y.videos || [], up = V.filter(v => v.live === "upcoming" || v.live === "live").sort((a, b) => (a.sched_tw || "").localeCompare(b.sched_tw || ""));
  const rec = V.filter(v => v.live !== "upcoming" && v.live !== "live").slice(0, 30);
  const row = v => `<tr><td class="num">${afEsc(v.live === "upcoming" ? v.sched_tw : v.live === "live" ? (v.start_tw || v.sched_tw) : v.pub_tw)}</td>` +
    `<td>${afEsc(v.group || "")}</td><td>${afEsc(v.ch)}${v.code ? " <span class='af-dim'>" + afEsc(v.code) + "</span>" : ""}</td>` +
    `<td class="af-wrap"><a href="${afEsc(v.u)}" target="_blank" rel="noopener">${afEsc(v.title)}</a>${v.live === "live" ? ' <span class="af-hot">直播中</span>' : ""}</td></tr>`;
  return `<h4 class="af-h4">直播預告／直播中（${up.length}）</h4>` +
    (up.length ? `<div class="af-tbl"><table><thead><tr><th>開始（台灣）</th><th>分組</th><th>頻道</th><th>標題</th></tr></thead><tbody>${up.map(row).join("")}</tbody></table></div>` : '<div class="af-empty">目前沒有排定的直播。</div>') +
    `<h4 class="af-h4">最近上架</h4>` +
    (rec.length ? `<div class="af-tbl"><table><thead><tr><th>上架（台灣）</th><th>分組</th><th>頻道</th><th>標題</th></tr></thead><tbody>${rec.map(row).join("")}</tbody></table></div>` : '<div class="af-empty">沒有資料。</div>') +
    `<div class="af-note">資料：YouTube Data API v3（官方），${(Y.channels || []).length} 個頻道（意見領袖＋法說），抓取 ${afEsc(Y.asof || "—")}，這班用 ${Y.units_this_run != null ? Y.units_this_run : "—"} 單位（每天上限 10,000）。</div>`;
}
