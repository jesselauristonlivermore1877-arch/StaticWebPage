/* M36 第二階段：總經政治「事件卡＋連續風險卡」渲染（前綴 m36-）。
   資料＝research/m36_macro/build_m36_macro.py 產生的 JSON（預覽放 docs/preview/m36_macro/m36_macro.json；
   正式版改由 macro.yml 跑同一支程式、寫進 docs/data）。預覽與正式版用這同一段程式，沒有任何強制參數。
   不給買賣建議、不寫預測：判讀一律條件句，數字都是歷史統計或當次實際值。 */
(function (G) {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const sg = (x, d = 1, u = "") => x == null ? "—" : (x > 0 ? "+" : "") + Number(x).toFixed(d) + u;
  const cl = x => x == null || x === 0 ? "" : x > 0 ? "m36-up" : "m36-dn";        // 台股習慣：紅漲綠跌
  const num = (x, d = 1, u = "") => `<span class="${cl(x)}">${sg(x, d, u)}</span>`;

  function css() {
    if (document.getElementById("m36-css")) return;
    const s = mk("style"); s.id = "m36-css";
    s.textContent = `
.m36-wrap{--m36-ink:var(--ink,#1d1d1f);--m36-sub:var(--sub,#6b6b70);--m36-line:var(--line,#e3e3e0);--m36-card:var(--card,#fff);--m36-hl:var(--hl,#f4f2ec);--m36-acc:var(--acc,#b0842f);--m36-up:var(--pos,#c0392b);--m36-dn:var(--neg,#1e7d4f);min-width:0}
.m36-card{background:var(--m36-card);border:1px solid var(--m36-line);border-radius:10px;padding:14px 16px;margin:12px 0;min-width:0}
.m36-card h3{font-size:17px;margin:0 0 2px;line-height:1.4}.m36-sub{color:var(--m36-sub);font-size:12.5px;margin:2px 0 8px}
.m36-conf{display:inline-block;font-size:12px;padding:1px 8px;border-radius:999px;margin-left:6px;vertical-align:2px;border:1px solid currentColor}
.m36-conf.c高{color:var(--m36-up)}.m36-conf.c中{color:var(--m36-acc)}.m36-conf.c低{color:var(--m36-sub)}
.m36-kpi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}
@media (max-width:560px){.m36-kpi{grid-template-columns:1fr}}
.m36-k{background:var(--m36-hl);border-radius:8px;padding:8px 10px;min-width:0}.m36-k b{display:block;font-size:20px;font-variant-numeric:tabular-nums;line-height:1.3}
.m36-k small{color:var(--m36-sub);font-size:12px;display:block}
.m36-concl{font-weight:600;margin:8px 0;padding:8px 10px;border-left:4px solid var(--m36-acc);background:var(--m36-hl);border-radius:0 6px 6px 0}
.m36-five{margin:6px 0;padding:0;list-style:none}.m36-five li{margin:6px 0;padding-left:0;overflow-wrap:anywhere}
.m36-five b{display:inline-block;min-width:6.5em;color:var(--m36-acc)}
.m36-up{color:var(--m36-up)}.m36-dn{color:var(--m36-dn)}.m36-mu{color:var(--m36-sub)}
.m36-tw{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:6px 0;max-width:100%}
.m36-tw table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}
.m36-tw th,.m36-tw td{padding:4px 7px;border-bottom:1px solid var(--m36-line);text-align:right;white-space:nowrap}
.m36-tw tbody th{text-align:left;font-weight:500;white-space:normal;min-width:8em;max-width:14em}.m36-tw thead th{text-align:center;color:var(--m36-sub);font-weight:500}
.m36-tag{display:inline-block;font-size:11px;padding:0 6px;border-radius:4px;background:var(--m36-hl);color:var(--m36-sub);margin-left:4px}
.m36-tag.on{background:var(--m36-acc);color:#fff}
.m36-card details{margin-top:8px}.m36-card summary{cursor:pointer;color:var(--m36-acc);font-size:14px}
.m36-post{font-size:13.5px;margin:6px 0;padding:6px 10px;border:1px dashed var(--m36-line);border-radius:6px}
.m36-risk{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}@media (max-width:700px){.m36-risk{grid-template-columns:1fr}}
.m36-ri{border:1px solid var(--m36-line);border-radius:8px;padding:10px 12px;min-width:0}
.m36-ri .m36-big{font-size:22px;font-weight:600;font-variant-numeric:tabular-nums}
.m36-st{font-size:12px;padding:1px 8px;border-radius:999px;margin-left:6px;background:var(--m36-hl)}.m36-st.s警示{background:var(--m36-up);color:#fff}
.m36-sp{display:block;width:100%;height:56px;margin:6px 0 2px}
.m36-link{display:block;border:1px solid var(--m36-line);border-radius:8px;padding:10px 12px;color:inherit;text-decoration:none;background:var(--m36-card)}
.m36-link b{color:var(--m36-acc)}
.m36-note{font-size:12.5px;color:var(--m36-sub);margin:8px 0 0}`;
    document.head.appendChild(s);
  }

  function table(head, rows, first = true) {
    const w = mk("div", "m36-tw");
    w.innerHTML = `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>` +
      rows.map(r => `<tr>${r.map((c, i) => i === 0 && first ? `<th>${c}</th>` : `<td>${c}</td>`).join("")}</tr>`).join("") + "</tbody></table>";
    return w;
  }

  function grpTable(G, H, small, extra) {
    const head = ["分組", "樣本"].concat(H.map(h => `+${h} 分<br><small>中位 bp／上漲%</small>`));
    if (extra) head.push("台指 +60 與<br>NQ 同向", "NQ +60<br>仍同向");
    return table(head, Object.entries(G).map(([k, s]) => {
      const r = [esc(k) + (s.n < small ? '<span class="m36-tag">樣本少、僅參考</span>' : ""), s.n]
        .concat(H.map(h => `${num(s["med_bp" + h])}／${s["up" + h] ?? "—"}%`));
      if (extra) r.push(s.same60 == null ? "—" : s.same60 + "%", s.nq_hold60 == null ? "—" : s.nq_hold60 + "%");
      return r;
    }));
  }

  /* 事件卡（核心 CPI 先做；其他指標用同一個版型，資料到了就自動出現） */
  function eventCard(e, J) {
    const c = mk("div", "m36-card"), L = e.latest, F = e.first, T = e.tx, H = e.horizons;
    c.id = "m36-ev-" + e.key;
    c.appendChild(mk("h3", "", `${esc(e.head)}<span class="m36-conf c${esc(e.confidence)}" title="${esc(e.conf_why)}">信心：${esc(e.confidence)}</span>`));
    c.appendChild(mk("div", "m36-sub", `${esc(L.release)} 台灣 ${esc(L.t_tw)} 公布（資料期間 ${esc(L.period.slice(0, 7))}）・` +
      `下次 ${esc(e.next.date || "—")} 台灣 ${esc(e.next.t_tw || "—")}${e.next.dst === false ? "（冬令）" : e.next.dst ? "（夏令）" : ""}`));
    // 三個關鍵數字（G-M36b 版面要素②）
    const k = mk("div", "m36-kpi");
    k.innerHTML =
      `<div class="m36-k"><small>核心 CPI 月增（前值）</small><b>${L.mom.toFixed(3)}%</b><small>前值 ${L.prior.toFixed(3)}%・實際−前值：${esc(L.dir)}</small></div>` +
      `<div class="m36-k"><small>第一分鐘 NQ（意外方向代理）</small><b>${F.nq ? num(F.nq.r1, 2, "%") : '<span class="m36-mu">待補</span>'}</b><small>市場解讀：${esc(F.nq_dir || "待補")}・US2Y：${esc(F.us2y)}</small></div>` +
      `<div class="m36-k"><small>台指期夜盤 +5／+15 分</small><b>${num(T.bp5, 0)} <small style="display:inline">bp</small>／${num(T.bp15, 0)}</b><small>${sg(T.p5, 0)} 點／${sg(T.p15, 0)} 點（基準 ${Number(T.base).toLocaleString("en")}）</small></div>`;
    c.appendChild(k);
    c.appendChild(mk("div", "m36-concl", esc(e.conclusion)));
    const ul = mk("ul", "m36-five");
    ul.innerHTML = e.five.map(([a, b]) => `<li><b>${esc(a)}</b>${esc(b)}</li>`).join("");
    c.appendChild(ul);
    c.appendChild(mk("div", "m36-sub", `信心分級：${esc(e.conf_why)}。規則（G-M36b）：高＝US2Y、美元、NQ、台指夜盤四項同向；中＝分歧或有待補；低＝前 15 分鐘劇烈洗刷、第一反應資料待補或方向不明。`));
    if (e.post) c.appendChild(mk("div", "m36-post", `<b>盤後檢查</b>：${esc(e.post.text)}。`));
    // 本次反應在歷史上的位置（第一階段 score）
    const d1 = mk("details");
    d1.innerHTML = `<summary>台指期夜盤 5／15／30／60 分反應（本次＋歷史分組）</summary>`;
    d1.appendChild(table(["", ...H.map(h => `+${h} 分`), "30 分振幅"],
      [["本次（點）", ...H.map(h => num(T["p" + h], 0)), "—"], ["本次（bp）", ...H.map(h => num(T["bp" + h], 0)), (T.rng30_bp ?? "—") + " bp"]]
        .concat(T.score ? [[`同方向歷史百分位<br><small>（${esc(T.score.dir)}，${T.score.n_same} 次）</small>`, ...H.map(h => (T.score["pct" + h] ?? "—") + "%"), (T.score.pct_rng30 ?? "—") + "%"]] : [])));
    d1.appendChild(mk("div", "m36-sub", `① 依第一分鐘 NQ 方向分組（${e.n.nq} 次，NQ 1 分K 自 ${esc(e.n.nq_from)} 起；±${J.nq_flat}% 內算不明）`));
    d1.appendChild(grpTable(e.groups.by_nq, H, e.small, true));
    d1.appendChild(mk("div", "m36-sub", `② 依「實際 − 前值」分組（第一階段基準，${e.n.all} 次）`));
    d1.appendChild(grpTable(e.groups.by_raw, H, e.small));
    d1.appendChild(mk("div", "m36-sub", "③ 月增率先四捨五入到 0.1（官方公布的位數）再分組"));
    d1.appendChild(grpTable(e.groups.by_r1, H, e.small));
    d1.appendChild(mk("div", "m36-note", `兩種代理一致的只有 ${e.n.agree}／${e.n.agree_base} 次（排除 NQ 方向不明）——「實際 − 前值」常跟市場真正的意外相反，所以本卡以第一分鐘 NQ 為主。` +
      "台指 +5 分本身就包含第一分鐘，分組統計是「描述第一反應之後的走勢」，不是事前預測。"));
    c.appendChild(d1);
    const d2 = mk("details");
    d2.innerHTML = `<summary>最近 ${e.hist.length} 次公布</summary>`;
    d2.appendChild(table(["公布日", "月增 實際／前值", "實際−前值", "四捨五入後", "第一分鐘 NQ", ...H.map(h => `台指 +${h}`)],
      e.hist.map(h => [`${esc(h.date)} <small class="m36-mu">${esc(h.t_tw)}</small>`, `${h.actual.toFixed(3)}／${h.prior.toFixed(3)}`, esc(h.dir.replace("月增率", "")),
        esc(h.dir_r1.replace("月增率", "")), h.nq1 == null ? '<span class="m36-mu">待補</span>' : `${num(h.nq1, 2, "%")} <small>${esc(h.nq_dir)}</small>`,
        ...H.map(x => num(h["bp" + x], 0))])));
    d2.appendChild(mk("div", "m36-note", "台指單位 bp（萬分之一）。月增率由 FRED 指數水準自算到 3 位小數（首次公布值，ALFRED）；官方公布只到 0.1，「四捨五入後」欄就是官方位數的方向。"));
    c.appendChild(d2);
    c.appendChild(mk("div", "m36-note", `資料：FRED CPILFESL（BLS）、聖路易聯準銀行 ALFRED（首次公布值）、NQ 與台指期 1 分K（${esc(J.nq_tz)}）。` +
      "US2Y、美元沒有 1 分資料 → 標「待補」，當日收盤變化只當參考。研究用，不構成預測或買賣建議。"));
    return c;
  }

  function spark(o) {
    const v = o.map(x => x[1]), lo = Math.min(...v), hi = Math.max(...v), n = v.length;
    if (n < 2) return "";
    const p = v.map((y, i) => `${(i / (n - 1) * 300).toFixed(1)},${(54 - (y - lo) / ((hi - lo) || 1) * 50).toFixed(1)}`).join(" ");
    return `<svg class="m36-sp" viewBox="0 0 300 56" preserveAspectRatio="none" role="img" aria-label="近一年走勢"><polyline fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${p}"/></svg>`;
  }

  /* 連續風險卡：高收益債利差（引用 world_idx.json 的警示結果，不重算）＋VIX */
  function riskCard(R) {
    const c = mk("div", "m36-card");
    c.id = "m36-risk";
    c.appendChild(mk("h3", "", "連續風險：信用與波動"));
    c.appendChild(mk("div", "m36-sub", esc(R.summary)));
    const g = mk("div", "m36-risk");
    R.items.forEach(x => {
      const u = x.unit, d = u === "%" ? 2 : 2;
      const it = mk("div", "m36-ri");
      it.innerHTML = `<div>${esc(x.name)}<span class="m36-st s${esc(x.state)}">${esc(x.state)}</span></div>` +
        `<div class="m36-big">${Number(x.last).toFixed(2)}${esc(u)}</div>` +
        `<div class="m36-sub">${esc(x.date)}・近一年第 <b>${x.pct ?? "—"}</b> 百分位・1 日 ${num(x.d1, d)}・5 日 ${num(x.d5, d)}・20 日 ${num(x.d20, d)}</div>` +
        `<div style="color:var(--m36-acc)">${spark(x.spark)}</div>` +
        `<div class="m36-note">${esc(x.src)}；${esc(x.rule)}${x.why ? "；" + esc(x.why) : ""}${x.hi != null ? `；近一年高 ${x.hi}、低 ${x.lo}` : ""}</div>`;
      g.appendChild(it);
    });
    c.appendChild(g);
    c.appendChild(mk("div", "m36-note", "信用風險屬總經，放這裡；產業頁只留連結，不重複算。百分位＝在近一年資料裡的位置，只描述水準，不是預測。利差（OAS）上升＝公司債相對公債要求的補償變高。"));
    return c;
  }

  /* 指標總表：哪些指標已經有事件卡（點了跳到卡），以及第一階段台指 30 分振幅中位數（該指標公布時夜盤通常動多大） */
  function indTable(list) {
    const c = mk("div", "m36-card");
    c.appendChild(mk("h3", "", "經濟指標總表"));
    c.appendChild(mk("div", "m36-sub", "公布值／前值取自 FRED（BLS、BEA 官方）；「台指 30 分振幅」＝M36 第一階段，該指標公布後 30 分鐘台指期高低差的歷史中位數。"));
    const f = (x, u) => x == null ? "—" : u === "千人" ? `${Math.round(x[1]).toLocaleString("en")} <small class="m36-mu">${esc(x[0].slice(0, 7))}</small>` : `${x[1].toFixed(u === "%" ? 1 : 2)}% <small class="m36-mu">${esc(x[0].slice(0, 7))}</small>`;
    c.appendChild(table(["指標", "最新", "前值", "最新月增", "本次公布", "下次公布", "台指 30 分振幅", "事件卡"], list.map(x => [
      esc(x.name) + ` <small class="m36-mu">${esc(x.unit)}</small>`, f(x.last, x.unit), f(x.prev, x.unit),
      x.mom && x.mom.length ? `${x.mom.at(-1)[1].toFixed(2)}%` : "—", esc(x.release || "—"), esc(x.next || "—"),
      x.rng30 == null ? "—" : `${x.rng30} bp <small class="m36-mu">${x.n} 次</small>`,
      x.card === "已做" ? `<a href="#m36-ev-${esc(x.key)}" class="m36-tag on">看事件卡</a>` : '<span class="m36-tag">待做</span>'])));
    c.appendChild(mk("div", "m36-note", "CPI 類年增率：2025-10 美國政府停擺沒有公布，2026-10 的年增率算不出來，暫列到 2026-09；月增率照常。"));
    return c;
  }

  /* 產業頁那邊只放一個連結（取代原本「公司債利差」子列），go＝跳頁函式（正式版傳 GO_TAB） */
  function industryLink(R, go) {
    const hy = (R.items || []).find(x => x.sid === "BAMLH0A0HYM2");
    const a = mk("a", "m36-link");
    a.href = "#m36-risk";
    a.innerHTML = `<b>公司債利差 → 已整合到「總經政治 › 事件與風險 › 連續風險」</b><br><span class="m36-sub">` +
      (hy ? `高收益債利差 ${hy.last.toFixed(2)}%（近一年第 ${hy.pct} 百分位，${esc(hy.state)}）・` : "") + "同一份資料，這裡不重複算</span>";
    if (go) a.onclick = ev => { ev.preventDefault(); go(); };
    return a;
  }

  function render(J) {
    css();
    const w = mk("div", "m36-wrap");
    (J.events || []).forEach(e => w.appendChild(eventCard(e, J)));
    if (J.todo && J.todo.length) w.appendChild(mk("div", "m36-note", `其他指標事件卡依序做：${J.todo.map(esc).join("、")}（同一版型）。`));
    if (J.risk) w.appendChild(riskCard(J.risk));
    return w;
  }

  G.M36 = {render, eventCard, riskCard, indTable, industryLink, css};
})(window);
