# -*- coding: utf-8 -*-
"""site_tools/flow_two_page.py ── E54 預覽頁：子產業「量能軌跡流向」與「主動買賣流向」並排

只負責把 site_tools/flow_two.py 的 compute()（正式版同一段）＋兩個核對結果排成頁面；
核對沒過的數字不寫進頁面（只留「核對未過」與原因）。不放任何外站名字或連結。

    python site_tools/flow_two_page.py 2026-11-27 2026-11-26   → docs/preview/flow_two/index.html
（核對要用的官方日資料先用 python site_tools/flow_two.py --fetch <日> 抓進 data/flow_two/official/）
"""
import datetime as dt
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flow_two as F  # noqa: E402

OUT = os.path.join(F.ROOT, "docs", "preview", "flow_two", "index.html")


def build_day(day, D):
    res = F.compute(day, D)
    vt = F.verify_trail(res, D, fetch=False)
    va = F.verify_active(res, D)
    rows = []
    stat = {"tf_ok": 0, "tf_bad": 0, "af_ok": 0, "af_bad": 0, "af_none": 0}
    for r in res["rows"]:
        v = vt.get(r["sub"], (None, False, "未核對"))
        tf = {"v": round(r["h8b"], 3), "h4b": round(r["h4b"], 3)} if v[1] else {"err": v[2]}
        stat["tf_ok" if v[1] else "tf_bad"] += 1
        if r["act"] is None:
            af = {"none": "逐筆涵蓋 %d／%d 檔（成交金額 %.0f%%）" % (r["act_cov"][0], r["act_cov"][1], r["act_cov"][2] * 100)}
            stat["af_none"] += 1
        else:
            a = va.get(r["sub"], (None, False, "未核對"))
            if a[1]:
                af = {"net": round(r["act"]["net"], 2), "ratio": round(r["act"]["ratio"] * 100, 1),
                      "cov": "%d／%d 檔" % tuple(r["act_cov"][:2])}
                stat["af_ok"] += 1
            else:
                af = {"err": a[2]}
                stat["af_bad"] += 1
        mem = []
        for c, n in zip(r["codes"], r["names"]):
            s = res["stock_tf"][c]
            m = {"c": c, "n": n, "ret": round(s[2], 2)}
            if v[1]:
                m["tf"] = round(s[1], 3)
            if "net" in af and c in res["stock_af"]:
                m["af"] = round(res["stock_af"][c]["ratio"] * 100, 1)
            mem.append(m)
        rows.append({"sub": r["sub"], "big": r["big"], "n": len(r["codes"]), "ret": round(r["ret"], 2),
                     "amt": round(r["amt"], 1), "tf": tf, "af": af, "mem": mem})
    return {"day": day, "base": "%s～%s" % (res["base_from"], res["base_to"]), "n_uni": res["n_uni"],
            "n_l2": len(res["stock_af"]), "rows": rows, "stat": stat}


TPL = r"""<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>子產業兩種流向（預覽）</title>
<!-- 產生：site_tools/flow_two_page.py（呼叫 site_tools/flow_two.py 的 compute()，正式版同一段）；樣式一律 fl2- 前綴 -->
<style>
:root{--fl2-bg:#0b0f14;--fl2-panel:#121821;--fl2-panel2:#18202b;--fl2-line:#26303d;--fl2-tx:#d5dde7;--fl2-mut:#8593a3;--fl2-acc:#f0b429;--fl2-up:#e5484d;--fl2-dn:#2fb36b;--fl2-a:#5aa9ff;--fl2-b:#c58cff}
@media (prefers-color-scheme:light){:root:not([data-theme="dark"]){--fl2-bg:#f6f5f1;--fl2-panel:#fff;--fl2-panel2:#f0eee8;--fl2-line:#dcd9d0;--fl2-tx:#1d1d1b;--fl2-mut:#6b6a65;--fl2-acc:#b0842f;--fl2-up:#c9302c;--fl2-dn:#1d8a4f;--fl2-a:#2f6fd0;--fl2-b:#8a4fd0}}
*{box-sizing:border-box}html,body{margin:0;background:var(--fl2-bg);color:var(--fl2-tx);font:14px/1.6 "Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif}
.fl2-main{max-width:1120px;margin:0 auto;padding:14px 16px 40px}
.fl2-h1{font-size:20px;margin:4px 0 2px}.fl2-sub{color:var(--fl2-mut);font-size:13px;margin:0 0 12px}
.fl2-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 12px}
.fl2-btn{font:inherit;font-size:13px;color:var(--fl2-tx);background:var(--fl2-panel2);border:1px solid var(--fl2-line);border-radius:6px;padding:4px 10px;cursor:pointer}
.fl2-btn.on{background:var(--fl2-acc);border-color:var(--fl2-acc);color:#111;font-weight:700}
.fl2-lab{color:var(--fl2-mut);font-size:12.5px;margin-left:4px}
.fl2-how{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}
.fl2-box{background:var(--fl2-panel);border:1px solid var(--fl2-line);border-radius:10px;padding:12px 14px;border-top:3px solid var(--fl2-a)}
.fl2-box.fl2-b{border-top-color:var(--fl2-b)}
.fl2-box h2{font-size:15.5px;margin:0 0 6px}.fl2-box dl{margin:0;display:grid;grid-template-columns:4.6em 1fr;gap:3px 8px;font-size:13px}
.fl2-box dt{color:var(--fl2-mut)}.fl2-box dd{margin:0}
.fl2-tag{display:inline-block;font-size:11.5px;padding:0 6px;border-radius:4px;border:1px solid var(--fl2-line);color:var(--fl2-mut);margin-left:4px;vertical-align:1px}
.fl2-tbl{background:var(--fl2-panel);border:1px solid var(--fl2-line);border-radius:10px;overflow:hidden}
.fl2-row{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr);gap:10px;padding:8px 12px;border-bottom:1px solid var(--fl2-line);align-items:center}
.fl2-row:last-child{border-bottom:0}
.fl2-head{background:var(--fl2-panel2);color:var(--fl2-mut);font-size:12.5px;position:sticky;top:0;z-index:1}
.fl2-name b{font-size:14.5px}.fl2-name small{color:var(--fl2-mut);font-size:12px;display:block}
.fl2-cell{min-width:0}.fl2-v{font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}
.fl2-up{color:var(--fl2-up)}.fl2-dn{color:var(--fl2-dn)}.fl2-mut{color:var(--fl2-mut)}
.fl2-track{height:6px;background:var(--fl2-panel2);border-radius:3px;position:relative;margin-top:4px;overflow:hidden}
.fl2-track i{position:absolute;top:0;bottom:0;border-radius:3px}
.fl2-track:after{content:"";position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:var(--fl2-mut);opacity:.6}
.fl2-na{font-size:12.5px;color:var(--fl2-mut)}.fl2-na b{color:var(--fl2-acc);font-weight:600}
.fl2-ch{font-size:11.5px;color:var(--fl2-mut);margin-left:6px;font-weight:400}
.fl2-det{grid-column:1/-1;font-size:12.5px;color:var(--fl2-mut)}
.fl2-det summary{cursor:pointer;color:var(--fl2-mut)}
.fl2-mem{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:4px}
.fl2-mem span{white-space:nowrap}
.fl2-colh{display:flex;align-items:center;gap:6px}.fl2-dot{width:9px;height:9px;border-radius:2px;background:var(--fl2-a);display:inline-block}
.fl2-dot.fl2-b{background:var(--fl2-b)}
.fl2-sum{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:12.5px;color:var(--fl2-mut);margin:0 0 10px}
.fl2-sum b{color:var(--fl2-tx)}
.fl2-foot{margin-top:18px;padding-top:12px;border-top:1px solid var(--fl2-line);font-size:12.5px;color:var(--fl2-mut)}
.fl2-foot strong{color:var(--fl2-tx)}
@media (max-width:760px){
 .fl2-how{grid-template-columns:1fr}
 .fl2-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 10px}
 .fl2-name{grid-column:1/-1}.fl2-head .fl2-name{display:none}
}
</style></head><body><main class="fl2-main">
<h1 class="fl2-h1">子產業兩種流向（預覽）</h1>
<p class="fl2-sub">同一個子產業並排兩種算法：<b>①量能軌跡流向</b>（日K 價量推估）與 <b>②主動買賣流向</b>（盤中逐筆內外盤）。兩種都是我們自己用公開日K／逐筆資料算的；每個數字都另用一份原始資料重算核對，核對沒過的不顯示。產生 __MADE__（台北）。</p>
<div class="fl2-bar" id="fl2-days"></div>
<div class="fl2-how">
 <section class="fl2-box"><h2><span class="fl2-dot"></span> ①量能軌跡流向<span class="fl2-tag">我們的做法</span></h2><dl>
  <dt>資料</dt><dd>每日收盤後的日K：收盤價、成交金額（上市＋上櫃公開行情）。</dd>
  <dt>名單</dt><dd>我們自己的產業分類 <span id="fl2-nuni"></span> 檔；子產業＝分類裡的「細類」。</dd>
  <dt>怎麼算</dt><dd>個股成交金額佔名單總額的比重，減掉前 20 個交易日的平均比重（單位 pp）；<b>比重增加但當天收跌，改記為流出</b>（量增價跌＝流出）。子產業＝成員相加。</dd>
  <dt>正負號</dt><dd><span class="fl2-up">正＝流入</span>：量能比平常集中且沒收跌。<span class="fl2-dn">負＝流出</span>：量能比平常少，或量增但收跌。</dd>
  <dt>更新</dt><dd>每個交易日收盤後；基準期 <span id="fl2-base"></span>。</dd>
  <dt>核對</dt><dd>另抓證交所、櫃買官方日收盤行情（成交金額扣掉鉅額、盤後、零股，跟日K 同口徑）重算同一公式，差 ≤ 0.02pp（或 10%，取大者）且正負號相同才顯示。</dd>
  <dt>限制</dt><dd>這是用日K 量價<b>推估</b>的「量能往哪裡集中」，<b>不是真實資金進出</b>；pp 是佔我們名單的比重，跟其他名單不能直接比大小；漲跌很小（±0.3% 內）時正負號容易翻。</dd>
 </dl></section>
 <section class="fl2-box fl2-b"><h2><span class="fl2-dot fl2-b"></span> ②主動買賣流向<span class="fl2-tag">我們的做法</span></h2><dl>
  <dt>資料</dt><dd>盤中逐筆成交：成交在賣價（外盤＝主動買）、成交在買價（內盤＝主動賣），每分鐘彙總。</dd>
  <dt>名單</dt><dd>當天有錄到整天逐筆的個股（本日 <span id="fl2-nl2"></span> 檔）。</dd>
  <dt>怎麼算</dt><dd>（外盤量 − 內盤量）÷ 總量＝淨主動比；乘上當天成交金額＝淨主動金額（億元，近似）。子產業＝有逐筆的成員相加。</dd>
  <dt>正負號</dt><dd><span class="fl2-up">正＝主動買多</span>（外盤大於內盤）。<span class="fl2-dn">負＝主動賣多</span>（內盤大於外盤）。</dd>
  <dt>更新</dt><dd>每個交易日收盤後（13:30 收盤撮合算進去）。</dd>
  <dt>核對</dt><dd>每檔逐筆總量要等於日K 成交量（確認整天都錄到）；再用另一份逐筆留底算同一批成員，方向相同才顯示。</dd>
  <dt>限制</dt><dd><b>只涵蓋有錄到逐筆的個股</b>，成員成交金額涵蓋不到 70% 的子產業標「資料不足」；內外盤是用成交價對買賣價判斷，開收盤集合競價判斷不了的不算進淨額。</dd>
 </dl></section>
</div>
<div class="fl2-sum" id="fl2-sum"></div>
<div class="fl2-bar"><span class="fl2-lab">排序</span><button class="fl2-btn on" data-sort="tf">①量能軌跡</button><button class="fl2-btn" data-sort="af">②主動買賣</button><button class="fl2-btn" data-sort="ret">子產業漲跌</button>
<span class="fl2-lab">｜</span><button class="fl2-btn" id="fl2-one">含單一個股的子產業</button></div>
<div class="fl2-tbl" id="fl2-tbl"></div>
<div class="fl2-foot"><p><strong>量化統計結果，非投資建議。</strong></p>
<p>本頁為待審預覽，網站沒有連過來。兩種流向用不同資料、不同定義，方向不一致很常見：量能軌跡看「量能有沒有比平常集中」，主動買賣看「成交時是誰比較急」。</p></div>
</main>
<script>
const DATA=__DATA__;
let cur=0,sortBy="tf",showOne=false;
const $=s=>document.querySelector(s);
const cls=v=>v>0?"fl2-up":(v<0?"fl2-dn":"fl2-mut");
const sg=(v,d)=>(v>0?"+":"")+v.toFixed(d);
function bar(v,max,color){const w=Math.min(50,Math.abs(v)/max*50);return `<div class="fl2-track"><i style="${v>=0?'left:50%':'right:50%'};width:${w}%;background:${color}"></i></div>`}
function render(){
 const d=DATA[cur];
 $("#fl2-nuni").textContent=d.n_uni;$("#fl2-base").textContent=d.base;$("#fl2-nl2").textContent=d.n_l2;
 const s=d.stat;
 $("#fl2-sum").innerHTML=`<span>資料日 <b>${d.day}</b></span><span>①量能軌跡：核對通過 <b>${s.tf_ok}</b> 個子產業${s.tf_bad?`、未過 ${s.tf_bad}`:""}</span><span>②主動買賣：核對通過 <b>${s.af_ok}</b> 個、資料不足 ${s.af_none} 個${s.af_bad?`、兩份逐筆不一致 ${s.af_bad} 個`:""}</span>`;
 let rows=d.rows.filter(r=>showOne||r.n>1);
 const key=r=>sortBy==="tf"?(r.tf.v??-1e9):sortBy==="af"?(r.af.net??-1e9):r.ret;
 rows.sort((a,b)=>key(b)-key(a));
 const mt=Math.max(.05,...rows.map(r=>Math.abs(r.tf.v||0))),ma=Math.max(.5,...rows.map(r=>Math.abs(r.af.net||0)));
 const css=getComputedStyle(document.documentElement),cu=css.getPropertyValue("--fl2-up"),cd=css.getPropertyValue("--fl2-dn");
 let h=`<div class="fl2-row fl2-head"><div class="fl2-name">子產業（大類・檔數・平均漲跌）</div><div class="fl2-colh"><span class="fl2-dot"></span>①量能軌跡（pp）</div><div class="fl2-colh"><span class="fl2-dot fl2-b"></span>②主動買賣（億元）</div></div>`;
 for(const r of rows){
  let a,b;
  if(r.tf.v!==undefined)a=`<span class="fl2-v ${cls(r.tf.v)}">${sg(r.tf.v,2)}</span><span class="fl2-ch">${r.tf.v>0?"流入":r.tf.v<0?"流出":"持平"}</span>${bar(r.tf.v,mt,r.tf.v>=0?cu:cd)}`;
  else a=`<div class="fl2-na"><b>核對未過，不顯示</b><br>${r.tf.err}</div>`;
  if(r.af.net!==undefined)b=`<span class="fl2-v ${cls(r.af.net)}">${sg(r.af.net,2)}</span><span class="fl2-ch">淨比 ${sg(r.af.ratio,1)}%・${r.af.cov}</span>${bar(r.af.net,ma,r.af.net>=0?cu:cd)}`;
  else if(r.af.none)b=`<div class="fl2-na"><b>資料不足</b><br>${r.af.none}</div>`;
  else b=`<div class="fl2-na"><b>核對未過，不顯示</b><br>${r.af.err}</div>`;
  const mem=r.mem.map(m=>`<span>${m.c} ${m.n} <span class="${cls(m.ret)}">${sg(m.ret,2)}%</span>${m.tf!==undefined?`・①${sg(m.tf,2)}`:""}${m.af!==undefined?`・②${sg(m.af,1)}%`:""}</span>`).join("");
  h+=`<div class="fl2-row"><div class="fl2-name"><b>${r.sub}</b><small>${r.big}・${r.n} 檔・<span class="${cls(r.ret)}">${sg(r.ret,2)}%</span>・成交 ${r.amt} 億</small></div><div class="fl2-cell">${a}</div><div class="fl2-cell">${b}</div>
  <details class="fl2-det"><summary>成分股</summary><div class="fl2-mem">${mem}</div></details></div>`;
 }
 $("#fl2-tbl").innerHTML=h;
}
$("#fl2-days").innerHTML='<span class="fl2-lab">資料日</span>'+DATA.map((d,i)=>`<button class="fl2-btn${i?"":" on"}" data-i="${i}">${d.day}</button>`).join("");
$("#fl2-days").addEventListener("click",e=>{const b=e.target.closest("[data-i]");if(!b)return;cur=+b.dataset.i;document.querySelectorAll("#fl2-days .fl2-btn").forEach(x=>x.classList.toggle("on",x===b));render()});
document.querySelectorAll("[data-sort]").forEach(b=>b.addEventListener("click",()=>{sortBy=b.dataset.sort;document.querySelectorAll("[data-sort]").forEach(x=>x.classList.toggle("on",x===b));render()}));
$("#fl2-one").addEventListener("click",e=>{showOne=!showOne;e.target.classList.toggle("on",showOne);render()});
render();
</script></body></html>
"""


def main(argv):
    D = F.load_daily()
    days = [a for a in argv if not a.startswith("--")] or [D["dates"][-1]]
    data = [build_day(d, D) for d in days]
    made = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")
    html = TPL.replace("__DATA__", json.dumps(data, ensure_ascii=False, separators=(",", ":"))).replace("__MADE__", made)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w", encoding="utf-8").write(html)
    for d in data:
        print(d["day"], d["stat"])
    print("寫出", OUT)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main(sys.argv[1:])
