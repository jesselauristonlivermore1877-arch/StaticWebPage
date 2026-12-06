/* 市場脈絡週報（E101，雲端舊47 12-06）—— 網頁＋EDM 圖卡共用同一段程式（預覽與正式版都呼叫 WCTX.mount）。
   資料：tools/weekly_ctx.py 產的 <base>/index.json＋<base>/<週五>.json。前綴 wc-（網頁）、wce-（圖卡補充）；圖卡沿用 pe- 樣式。
   正文全部是資料檔裡的欄位（程式組句、出處原標題），這裡不另寫評論；頁尾固定「整理公開資訊，非投資建議」。 */
(function () {
  "use strict";
  const H2C = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const md = s => { s = String(s || ""); return s.length >= 10 ? s.slice(5, 7) + "/" + s.slice(8, 10) + (s.length > 11 ? " " + s.slice(11, 16) : "") : s; };
  const sg = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + "%";
  const ud = v => v > 0 ? "wc-up" : v < 0 ? "wc-dn" : "";
  const num = (v, unit) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : String(v)) + (unit ? " " + unit : "");
  const GC = {"官方證實": "g0", "權威媒體": "g1", "權威媒體轉述": "g2", "名單外媒體": "g3", "傳聞": "g4"};
  const cut = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const STY = `
.wc{--wc-bg:#F6F2E8;--wc-card:#fff;--wc-ink:#1B2A4A;--wc-dim:#6B6452;--wc-line:#E7DFCC;--wc-gold:#B8862B;--wc-up:#C8361E;--wc-dn:#1E7B4F;--wc-soft:#FBF8F1;
  color:var(--wc-ink);font-size:15px;line-height:1.65;max-width:1100px;margin:0 auto;white-space:normal;overflow-wrap:anywhere}
[data-theme="dark"] .wc{--wc-bg:#1d2330;--wc-card:#252c3b;--wc-ink:#E8EAF0;--wc-dim:#A9AEBB;--wc-line:#3a4356;--wc-gold:#E0B357;--wc-up:#FF7A66;--wc-dn:#5FD39B;--wc-soft:#2b3344}
.wc a{color:inherit}
.wc-hd{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px;margin:4px 0 10px}
.wc-hd h2{margin:0;font-size:22px}.wc-hd small{color:var(--wc-dim)}
.wc-one{background:var(--wc-card);border:1px solid var(--wc-line);border-left:6px solid var(--wc-gold);border-radius:10px;padding:12px 16px;margin-bottom:12px}
.wc-one b{display:block;font-size:13px;color:var(--wc-gold);letter-spacing:.05em}
.wc-one p{margin:4px 0 0;font-size:16.5px;font-weight:700}.wc-one p+p{font-size:14.5px;font-weight:500;color:var(--wc-dim)}
.wc-kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:14px}
.wc-kpi div{background:var(--wc-card);border:1px solid var(--wc-line);border-radius:10px;padding:8px 10px;min-width:0}
.wc-kpi small{display:block;color:var(--wc-dim);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-kpi b{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.wc-kpi em{display:block;font-style:normal;font-size:12px;color:var(--wc-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wc-up{color:var(--wc-up)}.wc-dn{color:var(--wc-dn)}
.wc-sec{margin:18px 0 8px;font-size:18px;font-weight:800;display:flex;align-items:center;gap:8px}
.wc-sec::before{content:"";width:6px;height:18px;border-radius:2px;background:var(--wc-gold)}
.wc-line{background:var(--wc-card);border:1px solid var(--wc-line);border-radius:12px;padding:12px 14px;margin-bottom:12px}
.wc-lh{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.wc-rk{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:var(--wc-ink);color:var(--wc-card);font-weight:800;font-size:14px;flex:none}
.wc-lh h3{margin:0;font-size:16.5px;flex:1 1 260px}
.wc-tag{display:inline-block;font-size:12px;border-radius:6px;padding:0 7px;border:1px solid var(--wc-line);color:var(--wc-dim);white-space:nowrap}
.wc-g{display:inline-block;font-size:12px;font-weight:700;border-radius:6px;padding:0 7px;white-space:nowrap;color:#fff}
.wc-g.g0{background:#1E7B4F}.wc-g.g1{background:#3D5A8A}.wc-g.g2{background:#B8862B}.wc-g.g3{background:#7A7468}.wc-g.g4{background:#C8361E}
.wc-meta{color:var(--wc-dim);font-size:13px;margin:4px 0 6px}
.wc-tl{list-style:none;margin:6px 0 0;padding:0 0 0 14px;border-left:2px solid var(--wc-line)}
.wc-tl li{position:relative;padding:4px 0 6px 6px}
.wc-tl li::before{content:"";position:absolute;left:-21px;top:11px;width:10px;height:10px;border-radius:50%;background:var(--wc-dim)}
.wc-tl li.g0::before{background:#1E7B4F}.wc-tl li.g2::before{background:#B8862B}.wc-tl li.g3::before,.wc-tl li.g4::before{background:#C8361E}
.wc-tl li.pre{opacity:.8}
.wc-tl .t{font-weight:700;font-variant-numeric:tabular-nums;margin-right:6px}
.wc-tl .l{display:block;font-weight:600}
.wc-tl .s{display:block;font-size:12.5px;color:var(--wc-dim)}
.wc-px{margin-top:8px;background:var(--wc-soft);border-radius:8px;padding:6px 10px;font-size:13.5px}
.wc-px b{margin-right:6px}
.wc-mk{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}
.wc-mk span{background:var(--wc-soft);border:1px solid var(--wc-line);border-radius:8px;padding:2px 8px;font-size:13px}
.wc-tb{width:100%;border-collapse:collapse;font-size:14px;background:var(--wc-card);border:1px solid var(--wc-line);border-radius:10px;overflow:hidden}
.wc-tb th,.wc-tb td{padding:6px 8px;border-bottom:1px solid var(--wc-line);text-align:left;vertical-align:top}
.wc-tb th{font-size:12.5px;color:var(--wc-dim);font-weight:600;background:var(--wc-soft)}
.wc-tb td.d{white-space:nowrap;font-weight:700}
.wc-tb tr.k0 td{font-weight:700}
.wc-edm{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.wc-edm figure{margin:0;background:var(--wc-card);border:1px solid var(--wc-line);border-radius:10px;padding:8px}
.wc-edm figcaption{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:13.5px;font-weight:700;margin-bottom:6px}
.wc-edm button,.wc-btn{font:inherit;font-size:12.5px;border:1px solid var(--wc-line);background:var(--wc-soft);color:var(--wc-ink);border-radius:999px;padding:2px 10px;cursor:pointer;white-space:nowrap}
.wc-fr{width:100%;overflow:hidden;border-radius:6px;position:relative}.wc-fr>.pe-card{transform-origin:0 0;position:absolute;left:0;top:0}
.wc-src{margin:0;padding-left:22px;font-size:13px;color:var(--wc-dim)}.wc-src li{margin:2px 0}
.wc-det{font-size:13px;color:var(--wc-dim);margin:8px 0}.wc-det summary{cursor:pointer;font-weight:700}
.wc-det table{font-size:12.5px}
.wc-foot{margin:16px 0 8px;padding:10px 12px;border-radius:8px;background:var(--wc-soft);font-size:13.5px;font-weight:700;text-align:center}
@media (max-width:640px){.wc-kpi{grid-template-columns:repeat(2,minmax(0,1fr))}.wc-hd h2{font-size:19px}.wc-tb{font-size:13px}.wc-tb .hm{display:none}}
/* 圖卡補充（pe- 之外，wce-） */
.wce-one{margin:0 36px;background:#fff;border:1px solid #E7DFCC;border-radius:14px;padding:14px 22px}
.wce-one h4{margin:0 0 6px;font-size:27px;font-weight:900;color:#1B2A4A}
.wce-li{display:flex;gap:14px;align-items:flex-start;padding:10px 0;border-top:1px dashed #E7DFCC}.wce-li:first-of-type{border-top:0}
.wce-n{flex:none;width:44px;height:44px;border-radius:50%;background:#1B2A4A;color:#fff;font-size:26px;font-weight:900;display:flex;align-items:center;justify-content:center}
.wce-li b{display:block;font-size:26px;font-weight:900;line-height:1.35;color:#1B2A4A}
.wce-li small{display:block;font-size:18px;font-weight:700;color:#6B6452;margin-top:2px}
.wce-g{display:inline-block;color:#fff;font-size:17px;font-weight:900;border-radius:6px;padding:1px 9px;margin-right:8px;vertical-align:3px}
.wce-g.g0{background:#1E7B4F}.wce-g.g1{background:#3D5A8A}.wce-g.g2{background:#B8862B}.wce-g.g3{background:#7A7468}.wce-g.g4{background:#C8361E}
.wce-tl{margin:0 36px;background:#fff;border:1px solid #E7DFCC;border-radius:14px;padding:12px 22px 8px;flex:1 1 auto;overflow:hidden}
.wce-tl h4{margin:0 0 6px;font-size:26px;font-weight:900;color:#1B2A4A}
.wce-n2{display:grid;grid-template-columns:150px 1fr;gap:4px 14px;padding:8px 0;border-top:1px dashed #E7DFCC}.wce-n2:first-of-type{border-top:0}
.wce-n2 .t{font-size:21px;font-weight:900;color:#1B2A4A;font-variant-numeric:tabular-nums;line-height:1.3}
.wce-n2 .t small{display:block;font-size:15px;color:#6B6452;font-weight:700}
.wce-n2 b{display:block;font-size:22px;font-weight:800;line-height:1.4;color:#1B2A4A}
.wce-n2 i{display:block;font-style:normal;font-size:16px;font-weight:700;color:#6B6452;margin-top:2px}
.wce-px{margin:0 36px;background:#1B2A4A;color:#fff;border-radius:12px;padding:12px 22px;font-size:21px;font-weight:800;line-height:1.5}
.wce-px small{display:block;font-size:15px;font-weight:700;opacity:.8}
.wce-px .u{color:#FF8E7A}.wce-px .d{color:#7FE0AE}
.wce-nx{width:100%;border-collapse:collapse}
.wce-nx td{font-size:21px;font-weight:700;padding:8px 6px;border-bottom:1px solid #F0EADB;vertical-align:top;color:#1B2A4A;line-height:1.4}
.wce-nx td.d{white-space:nowrap;font-weight:900;width:110px}.wce-nx td small{display:block;font-size:15px;color:#6B6452}
.wce-nx tr.wk td{font-size:17px;color:#fff;background:#B8862B;font-weight:900;padding:4px 10px}
.wce-sm .wce-n2 b{font-size:19px}.wce-sm .wce-n2 .t{font-size:18px}.wce-sm .wce-n2 i{font-size:14px}.wce-sm .wce-nx td{font-size:18px}
`;
  function style() { if (document.getElementById("wc-sty")) return; const s = document.createElement("style"); s.id = "wc-sty"; s.textContent = STY; document.head.appendChild(s); }
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const g = gr => `<span class="wc-g ${GC[gr] || "g3"}">${esc(gr)}</span>`;
  const lnk = (src, u) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(src || "出處")}</a>` : esc(src || "");

  /* ---------- 網頁 ---------- */
  function page(root, D, base) {
    style();
    const W = D.week;
    root.innerHTML = "";
    const w = el("div", "wc");
    w.appendChild(el("div", "wc-hd", `<h2>市場脈絡週報｜${esc(W.label)}</h2><small>台北時間；含週五美股收盤（台北週六清晨）｜產出 ${esc(D.built)}｜主線 ${D.lines.length} 條、出處 ${D.sources.length} 筆、數字核對 ${D.verify.ok}／${D.verify.n} 通過（沒過的不顯示）</small>`));
    w.appendChild(el("div", "wc-one", `<b>本週一句話</b><p>${esc(D.headline)}</p>${D.headline2 ? `<p>${esc(D.headline2)}</p>` : ""}`));
    const k = el("div", "wc-kpi");
    D.kpi.forEach(x => { const d = el("div", "", `<small>${esc(x.name)}</small><b class="${ud(x.pct)}">${sg(x.pct)}</b><em>${num(x.v, x.unit)}（${esc(md(x.to))}）</em><em>前 ${num(x.v0)}（${esc(md(x.from))}）</em>${x.low_note ? `<em>${esc(x.low_note)}</em>` : ""}`);
      d.title = `${x.src}；核對：${x.ref_src}`; k.appendChild(d); });
    w.appendChild(k);
    w.appendChild(el("div", "wc-sec", "本週主線（起點 → 節點 → 價格 → 官方證實與否）"));
    D.lines.forEach(L => w.appendChild(lineCard(L)));
    w.appendChild(el("div", "wc-sec", "下週要看的官方行程"));
    w.appendChild(nextTable(D.next));
    w.appendChild(el("div", "wc-sec", "EDM 圖卡（1080×1350，下載 PNG 含浮水印）"));
    const gal = el("div", "wc-edm"), zb = el("button", "wc-btn", "全部下載（逐張 PNG）");
    const cards = buildCards(D);
    cards.forEach(c => {
      const f = el("figure"), cap = el("figcaption", "", `<span>${esc(c.name)}</span>`), b = el("button", "", "下載 PNG");
      b.onclick = () => png(c.mk, D, `GEA_市場脈絡週報_${W.fri}_${c.fn}`, b);
      cap.appendChild(b); f.appendChild(cap);
      const fr = el("div", "wc-fr"); let card = c.mk(); fr.appendChild(card); f.appendChild(fr); gal.appendChild(f);
      requestAnimationFrame(() => { card = fitH(card, c.mk); fit(card, fr); });
    });
    zb.onclick = async () => { for (const c of cards) await png(c.mk, D, `GEA_市場脈絡週報_${W.fri}_${c.fn}`, zb); };
    w.appendChild(zb); w.appendChild(el("div", "", "")).style.height = "8px"; w.appendChild(gal);
    window.addEventListener("resize", () => gal.querySelectorAll(".wc-fr").forEach(fr => fit(fr.firstChild, fr)));
    w.appendChild(el("div", "wc-sec", "出處清單"));
    w.appendChild(el("ol", "wc-src", D.sources.map(s => `<li><span class="wc-g ${GC[s.grade] || "g3"}" style="font-size:11px">${esc(s.grade)}</span> ${esc(md(s.when))}｜${lnk(s.src, s.u)}｜${esc(cut(s.t, 90))}</li>`).join("")));
    const det = el("details", "wc-det", `<summary>怎麼產生的、數字怎麼核對（${D.verify.ok}／${D.verify.n} 通過）</summary><ul>${D.rules.map(r => `<li>${esc(r)}</li>`).join("")}</ul>` +
      `<table class="wc-tb"><tr><th>項目</th><th>數值</th><th>另一份資料</th><th class="hm">來源 → 核對來源</th><th>結果</th></tr>${D.verify.checks.map(c =>
        `<tr><td>${esc(c.k)}</td><td>${esc(c.v)}</td><td>${esc(c.ref == null ? "—" : c.ref)}</td><td class="hm">${esc(c.src)} → ${esc(c.ref_src)}（${esc(c.tol)}）</td><td>${c.ok ? "✓" : "✗ 不顯示"}</td></tr>`).join("")}</table>`);
    w.appendChild(det);
    w.appendChild(el("div", "wc-foot", esc(D.foot) + "｜只陳述事件與時間先後，價格與事件不代表因果；不寫目標價、買賣建議"));
    root.appendChild(w);
  }
  function lineCard(L) {
    const c = el("div", "wc-line");
    c.appendChild(el("div", "wc-lh", `<span class="wc-rk">${L.rank}</span><h3>${esc(L.name)}</h3><span class="wc-tag">${esc(L.kind)}</span>${g(L.grade)}`));
    c.appendChild(el("div", "wc-meta", `${esc(L.official_note)}｜本週 ${L.days.map(md).join("、")}｜節點 ${L.n_nodes}｜${esc(L.src_note)}${L.rc_days && L.rc_days.length ? `｜根因追蹤點名：${L.rc_days.map(md).join("、")}` : ""}`));
    if (L.text && L.text.length) c.appendChild(el("ul", "", L.text.map(t => `<li>${esc(t)}</li>`).join(""))).style.cssText = "margin:4px 0;padding-left:20px;font-size:14px";
    if (L.kpi && L.kpi.length) c.appendChild(el("div", "wc-mk", L.kpi.map(k => `<span>${esc(k.k)} <b class="${k.c === "dn" ? "wc-dn" : k.c === "up" ? "wc-up" : ""}">${esc(k.s)}${esc(k.u)}</b>${k.note ? `（${esc(k.note)}）` : ""}</span>`).join("")));
    const ul = el("ul", "wc-tl");
    if (L.start && L.start.t < (L.days[0] || "")) ul.appendChild(el("li", "pre " + (GC[L.start.grade] || ""), `<span class="t">${esc(md(L.start.t))}</span>${g(L.start.grade)} <span class="wc-tag">起點（前情）</span><span class="l">${esc(L.start.label)}</span><span class="s">${lnk(L.start.src, L.start.u)}</span>`));
    L.nodes.forEach(n => ul.appendChild(el("li", GC[n.grade] || "", `<span class="t">${esc(md(n.t))}</span>${g(n.grade)}${n.kind ? ` <span class="wc-tag">${esc(n.kind)}</span>` : ""}${n.confirmed ? ` <span class="wc-tag">${esc(n.confirmed)}</span>` : ""}` +
      `<span class="l">${esc(n.label)}</span><span class="s">${lnk(n.src, n.u)}${n.orig ? "｜原標題：" + esc(cut(n.orig, 90)) : ""}${n.cap ? "｜" + esc(n.cap) : ""}${n.more ? `｜另 ${n.more} 則同時段${n.grade === "官方證實" ? "官方" : "已核對"}出處` : ""}</span>`)));
    c.appendChild(ul);
    const px = [];
    if (L.daily && L.daily.rows && L.daily.rows.length) px.push(`<b>${esc(L.daily.sym)} 每日</b>${L.daily.rows.map(r => `${esc(md(r.date))} <span class="${ud(r.pct)}">${sg(r.pct)}</span>`).join("、")}${L.n_jumps ? `｜分鐘級「價格先動」${L.n_jumps} 次，見根因追蹤 › 跨日事件鏈卡` : ""}`);
    (L.price || []).forEach(p => px.push(`<b>${esc(md(p.day))} ${L.kind === "重大數據" ? "公布日" : "根因當天"}</b>${esc(p.text)}`));
    if (px.length) c.appendChild(el("div", "wc-px", px.join("<br>") + `<br><small style="opacity:.75">價格只陳述時間先後，不代表因果；數字已用另一份資料核對。</small>`));
    return c;
  }
  function nextTable(N) {
    const t = el("table", "wc-tb");
    t.innerHTML = `<tr><th>日期</th><th>行程</th><th class="hm">時間</th><th>出處</th></tr>` + N.map(x =>
      `<tr class="k${x.tier}"><td class="d">${esc(x.wk)} ${esc(md(x.d))}</td><td>${esc(x.what)}</td><td class="hm">${esc(x.when)}</td><td>${lnk(x.src, x.u)}</td></tr>`).join("");
    return t;
  }

  /* ---------- EDM 圖卡（pe- 版型） ---------- */
  const WK = ["日", "一", "二", "三", "四", "五", "六"];
  function top(D, tag, title, hl, subt) {
    const d = new Date(D.week.fri + "T12:00:00+08:00");
    return `<div class="pe-top"><div class="pe-date"><small>${d.getFullYear() - 1911} 年</small><b>${d.getMonth() + 1}/${d.getDate()}</b><em>週報</em></div>` +
      `<div class="pe-brand">GEA 戰情<small>市場脈絡週報</small></div><span class="pe-tag">市場脈絡週報｜${esc(tag)}</span>` +
      `<div class="pe-title">${esc(title)}${hl ? `<span>${esc(hl)}</span>` : ""}</div><div class="pe-subt">${esc(subt)}</div></div>`;
  }
  const foot = D => `<div class="pe-foot">${esc(D.foot)}｜資料 ${esc(D.week.label)}（台北時間）｜正文由程式從已核對資料組成，標題為出處原文；價格與事件只陳述時間先後</div>`;
  function card(D, html, smallCls) { const c = el("div", "pe-card" + (smallCls ? " " + smallCls : ""), html); c.dataset.date = D.week.fri; return c; }
  function buildCards(D) {
    const out = [];
    const L3 = D.lines.slice(0, 3);
    out.push({name: "① 本週一句話＋價格", fn: "1_本週", mk: () => card(D,
      top(D, "本週一句話", `${md(D.week.mon)}～${md(D.week.fri)} `, `${L3.length} 條主線`, D.headline2 || "") +
      `<div class="pe-kpi">${D.kpi.slice(0, 8).map(x => `<div class="${x.pct > 0 ? "up" : x.pct < 0 ? "dn" : ""}"><small>${esc(x.name)}</small><b>${sg(x.pct).replace("%", "")}<u>%</u></b><em>${esc(md(x.from))}→${esc(md(x.to))} ${num(x.v)}</em></div>`).join("")}</div>` +
      `<div class="wce-one"><h4>本週三條主線</h4>${L3.map((L, i) => `<div class="wce-li"><span class="wce-n">${i + 1}</span><div><b><span class="wce-g ${GC[L.grade] || "g3"}">${esc(L.grade)}</span>${esc(cut(L.name, 46))}</b><small>${esc(L.kind)}｜${esc(L.official_note)}｜${L.days.map(md).join("、")}</small></div></div>`).join("")}</div>` +
      `<div class="wce-one"><h4>下週焦點（官方行程）</h4>${D.next.filter(x => x.tier === 0 && x.wk === "下週").slice(0, 3).map(x => `<div class="wce-li"><span class="wce-n" style="width:auto;padding:0 12px;border-radius:10px;font-size:22px">${esc(md(x.d))}</span><div><b>${esc(cut(x.what, 40))}</b><small>${esc(x.when)}</small></div></div>`).join("")}</div>` +
      foot(D))});
    L3.forEach((L, i) => out.push({name: `${"②③④"[i]} 主線 ${i + 1}`, fn: `${i + 2}_主線${i + 1}`, mk: (nmax) => {
      const ns = L.nodes.slice(0, nmax || 8);
      const pre = L.start && L.start.t < (L.days[0] || "") ? `<div class="wce-n2"><div class="t">${esc(md(L.start.t))}<small>起點（前情）</small></div><div><b>${esc(cut(L.start.label, 64))}</b><i><span class="wce-g ${GC[L.start.grade]}">${esc(L.start.grade)}</span>${esc(L.start.src)}</i></div></div>` : "";
      const px = [];
      if (L.daily && L.daily.rows.length) px.push(`${esc(L.daily.sym)} 每日：` + L.daily.rows.map(r => `${esc(md(r.date))} <span class="${r.pct >= 0 ? "u" : "d"}">${sg(r.pct)}</span>`).join("　"));
      (L.price || []).forEach(p => px.push(esc(p.text).replace(/([+−-]\d+\.\d+%)/g, m => `<span class="${m[0] === "+" ? "u" : "d"}">${m}</span>`)));
      const kp = (L.kpi || []).length ? `<div class="pe-kpi">${L.kpi.slice(0, 4).map(k => `<div class="${k.c === "dn" ? "dn" : k.c === "up" ? "up" : ""}"><small>${esc(k.k)}</small><b>${esc(k.s)}<u>${esc(k.u)}</u></b><em>${esc(cut(k.note, 16))}</em></div>`).join("")}</div>` : "";
      return card(D, top(D, `主線 ${i + 1}｜${L.kind}`, "", cut(L.short || L.name, 24), `${cut(L.name, 60)}｜${L.official_note}｜本週 ${L.days.map(md).join("、")}`) + kp +
        `<div class="wce-tl"><h4>時間軸（台北時間）</h4>${pre}${ns.map(n => `<div class="wce-n2"><div class="t">${esc(md(n.t))}</div><div><b>${esc(cut(n.label, 64))}</b><i><span class="wce-g ${GC[n.grade] || "g3"}">${esc(n.grade)}</span>${n.kind && n.kind !== "出處" ? esc(n.kind) + "｜" : ""}${esc(cut(n.src, 30))}${n.more ? `｜另 ${n.more} 則` : ""}</i></div></div>`).join("")}</div>` +
        ((L.text || []).length ? `<div class="wce-tl" style="flex:0 0 auto"><h4>官方數字重點<small style="font-size:16px;color:#6B6452;margin-left:10px">重大數據自產報告（數字已與官方 API 逐項核對）</small></h4>${L.text.map(t => `<div class="wce-n2" style="grid-template-columns:1fr"><b>${esc(t)}</b></div>`).join("")}</div>` : "") +
        (px.length ? `<div class="wce-px"><small>價格（已用另一份資料核對；只陳述時間先後）</small>${px.join("<br>")}</div>` : "") + foot(D)); }, shrink: true}));
    out.push({name: "⑤ 下週官方行程", fn: "5_下週行程", mk: () => {
      const nx = D.next.filter(x => x.wk === "下週"), far = D.next.filter(x => x.wk !== "下週");
      const cbs = far.filter(x => /央行/.test(x.what));
      const tr = `<tr class="wk"><td colspan="2">下週</td></tr>` + nx.map(x => `<tr><td class="d">${esc(md(x.d))}</td><td>${esc(x.what)}<small>${esc(x.when)}｜${esc(cut(x.src, 26))}</small></td></tr>`).join("") +
        (far.length ? `<tr class="wk"><td colspan="2">再下週（預告）</td></tr>` + far.filter(x => !/央行/.test(x.what)).map(x => `<tr><td class="d">${esc(md(x.d))}</td><td>${esc(x.what)}<small>${esc(x.when)}</small></td></tr>`).join("") +
          (cbs.length ? `<tr><td class="d">央行</td><td>${cbs.map(x => esc(x.what.replace(" 利率決策", "")) + " " + esc(md(x.d))).join("、")}<small>利率決策（官方日程；台灣央行為預估日）</small></td></tr>` : "") : "");
      const rest = D.lines.slice(3);
      return card(D, top(D, "下週行程", "下週要看的", "官方行程", "總經數據、央行、官方申報期限、台股月營收與法說會（台北時間）") +
        `<div class="pe-box pe-mx" style="flex:1 1 auto;overflow:hidden"><h4>行程<small>時間＝美東換算台北</small></h4><table class="wce-nx">${tr}</table></div>` +
        (rest.length ? `<div class="pe-line"><b>其他主線</b>${rest.map(L => `${esc(cut(L.name, 30))}（${esc(L.grade)}）`).join("；")}</div>` : "") + foot(D), "wce-sm"); }});
    return out;
  }
  function fit(card, fr) { const s = fr.clientWidth / 1080; card.style.transform = `scale(${s})`; fr.style.height = Math.round(1350 * s) + "px"; }
  function wm(cv, date) {
    const gx = cv.getContext("2d"), t = `GEA 戰情 ・ 市場脈絡週報 ・ ${date}`;
    gx.save(); gx.setTransform(1, 0, 0, 1, 0, 0); gx.globalAlpha = .13; gx.fillStyle = "#7a7468"; gx.font = "bold 30px sans-serif"; gx.rotate(-Math.PI / 7);
    for (let y = -cv.width; y < cv.height + cv.width; y += 260) for (let x = -cv.width; x < cv.width * 2; x += 520) gx.fillText(t, x, y);
    gx.restore();
  }
  const loadH2c = () => window.html2canvas ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = H2C; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  // 太高就少放節點、再縮字（主線卡）；回傳實際高度
  function fitH(c, mk) {
    if (c.scrollHeight <= 1350) return c;
    for (let n = 7; n >= 3 && mk.length; n--) { const d = mk(n); c.replaceWith(d); c = d; if (c.scrollHeight <= 1350) return c; }
    c.classList.add("wce-sm"); return c;
  }
  async function render(mk) {
    await loadH2c(); if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const host = el("div"); host.style.cssText = "position:fixed;left:-10000px;top:0;width:1080px"; document.body.appendChild(host);
    try {
      let c = mk(); host.appendChild(c); c = fitH(c, mk);
      const cv = await window.html2canvas(c, {scale: 1, width: 1080, height: 1350, backgroundColor: "#ffffff", useCORS: true, logging: false});
      wm(cv, c.dataset.date); return await new Promise(ok => cv.toBlob(ok, "image/png"));
    } finally { host.remove(); }
  }
  async function png(mk, D, name, btn) {
    const t0 = btn.textContent; btn.textContent = "產生中…"; btn.disabled = true;
    try { const b = await render(mk); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name + ".png"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
    catch (e) { alert("下載失敗：" + (e && e.message || e)); }
    btn.textContent = t0; btn.disabled = false;
  }
  async function mount(root, base, fri) {
    root.innerHTML = `<div class="wc" style="padding:8px">載入市場脈絡週報…</div>`;
    try {
      const idx = await (await fetch(base + "index.json", {cache: "no-cache"})).json();
      const f = fri || ((idx.list || []).slice(-1)[0] || {}).fri;
      if (!f) throw new Error("還沒有週報");
      const D = await (await fetch(base + f + ".json", {cache: "no-cache"})).json();
      page(root, D, base);
      return D;
    } catch (e) { root.innerHTML = `<div class="wc" style="padding:8px">載不到市場脈絡週報（${esc(e.message || e)}）</div>`; }
  }
  window.WCTX = {mount, page, buildCards, render, fitH};
})();
