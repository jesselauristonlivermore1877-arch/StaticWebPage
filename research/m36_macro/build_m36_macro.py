# -*- coding: utf-8 -*-
"""M36 第二階段：Market Insight「總經政治」的事件卡＋連續風險卡資料（預覽與正式版同一段程式）。

輸入（都是現成檔，容器不需要 FRED 金鑰）：
  - StaticWebPage docs/data/macro.json：macro.yml 用 FRED_API_KEY 每天抓的 FRED 序列（CPILFESL、DGS2、
    DTWEXBGS、VIXCLS、BAMLH0A0HYM2）與官方公布行事曆 releases。
  - StaticWebPage docs/data/world_idx.json：world_idx.py 已算好的公司債利差警示（高收益債利差的
    百分位、5／20 日變化、警示規則）→ 連續風險卡直接引用，不重複算。
  - CustomerServiceANDSales research/m36/out/m36_baseline.json：M36 第一階段台指期夜盤 5／15／30／60 分反應基準。
  - CustomerServiceANDSales research/m36/react.py：分組統計 stats()（直接 import，跟第一階段同一段程式）。
  - CustomerServiceANDSales data/nq/*.csv：NQ 1 分K。
    🔴 時區已驗證＝美國中部時間（芝加哥，CME Globex 作息 17:00 開、16:00 收），時間＝K棒結束分鐘：
       2026-11-10、2026-10-14、2024-11-13 CPI（08:30 美東）都是 07:31 那根暴量（4,098／3,534／3,082 口，
       前一根 288／437／307 口）；08:31 那根暴量＝09:30 美東現貨開盤。
算法：
  - 意外方向沒有免費市場預期值 → 兩種代理並列：
      ① 「實際 − 前值」（第一階段同一種，月增率由指數水準自算；另列四捨五入到 0.1 後的版本）；
      ② 公布後第一分鐘 NQ 方向（07:30→07:31 芝加哥時間那根收盤，|漲跌| < NQ_FLAT % 算「不明」）。
         NQ 跌＝市場第一時間解讀「偏熱」，NQ 漲＝解讀「偏冷」。美債 2 年（US2Y）與美元指數沒有 1 分資料 → 標「待補」。
  - 信心分級（G-M36b）：高＝US2Y、美元、NQ、台指夜盤四項同向；中＝可得的同向但有待補，或彼此分歧；
    低＝第一分鐘資料待補，或前 15 分鐘劇烈洗刷（+5 與 +15 分反向且都超過 WHIP_BP）。
  - 判讀句只用條件句（若…則…），不寫預測、不給買賣建議。
用法：python research/m36_macro/build_m36_macro.py [--code ../customerserviceandsales] [--out docs/data/m36_macro.json]
正式版（12-03 雲端新39）：macro.yml「總經事件卡（M36）」每班跑 → docs/data/m36_macro.json；畫面在 CustomerServiceANDSales template.html
（M36 IIFE＋tabMacroPol「事件與風險」）。另含：FRED 已公布但基準沒收的那一場 → 用 data/txf 當場補算，1 分K 還沒到就標「待補」；
夜間經濟數據事件卡 13 項（night()，卡片表＝research/m36/build_preview.py 同一份）。
"""
import argparse, bisect, glob, json, math, os, sys
from datetime import datetime, timedelta, date
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, "..", ".."))
ET, CT, TW = ZoneInfo("America/New_York"), ZoneInfo("America/Chicago"), ZoneInfo("Asia/Taipei")
NQ_FLAT = 0.05     # 第一分鐘 NQ 漲跌在 ±0.05% 以內算「不明」（門檻寫死在這裡，預覽與正式版共用）
WHIP_BP = 10       # 前 15 分鐘洗刷：+5 與 +15 分台指反向，且兩者絕對值都 ≥ 10 bp
HIST_N = 12        # 事件卡底下列最近幾次


def find_code(arg):
    for p in [arg, os.environ.get("CODE_DIR"), os.path.join(SITE, "..", "customerserviceandsales"),
              os.path.join(SITE, "..", "CustomerServiceANDSales"), os.path.join(SITE, "code")]:
        if p and os.path.isfile(os.path.join(p, "research", "m36", "react.py")):
            return os.path.abspath(p)
    sys.exit("找不到 CustomerServiceANDSales（要有 research/m36/react.py）；用 --code 指定")


def r1(x, n=1):
    """官方公布的四捨五入（0.05 → 0.1，不用銀行家捨入）。"""
    if x is None:
        return None
    q = 10 ** n
    return math.floor(abs(x) * q + 0.5) / q * (1 if x >= 0 else -1)


def obs(M, sid):
    return [(d, v) for d, v in (((M.get("fred") or {}).get(sid) or {}).get("obs") or []) if v is not None]


# ───────────── NQ 1 分K ─────────────
def load_nq(code, days):
    """只讀需要的日期（芝加哥時間）→ [(檔名, {naive 芝加哥 datetime: 收盤})]，依檔案起始日排序（新檔在後）。"""
    keys = {f"{d.year}/{d.month}/{d.day}," for d in days}
    out = []
    for f in glob.glob(os.path.join(code, "data", "nq", "*.csv")):
        bars, first = {}, None
        with open(f, encoding="utf-8-sig") as fh:
            next(fh)
            for line in fh:
                if first is None:
                    first = line.split(",")[0]
                k = line[:line.find(",") + 1]
                if k not in keys:
                    continue
                p = line.split(",")
                y, m, d = map(int, p[0].split("/"))
                hh, mm, _ = map(int, p[1].split(":"))
                bars[datetime(y, m, d, hh, mm)] = float(p[5])
        y, m, d = map(int, first.split("/"))
        out.append((date(y, m, d), os.path.basename(f), bars))
    out.sort()
    return [(n, b) for _, n, b in out]


def nq_at(bars, t, back=3):
    for k in range(back + 1):
        v = bars.get(t - timedelta(minutes=k))
        if v is not None:
            return v
    return None


def nq_react(nq, d, et_hhmm="08:30"):
    """公布那一分鐘（芝加哥時間K棒結束分鐘）為基準 → 第一分鐘、+15、+30、+60 分漲跌%。同一檔內取價（連續月價差調整不混檔）。"""
    hh, mm = map(int, et_hhmm.split(":"))
    t0 = datetime(*map(int, d.split("-")), hh, mm, tzinfo=ET).astimezone(CT).replace(tzinfo=None)
    for name, bars in reversed(nq):
        base, a1 = bars.get(t0) or nq_at(bars, t0), bars.get(t0 + timedelta(minutes=1))
        if base is None or a1 is None:
            continue
        r = dict(file=name, t_ct=t0.strftime("%H:%M"), base=base, r1=round((a1 / base - 1) * 100, 3))
        for h in (15, 30, 60):
            c = nq_at(bars, t0 + timedelta(minutes=h))
            r[f"r{h}"] = None if c is None else round((c / base - 1) * 100, 3)
        return r
    return None


def nq_dir(r):
    if r is None:
        return None
    return "偏熱" if r["r1"] <= -NQ_FLAT else "偏冷" if r["r1"] >= NQ_FLAT else "不明"


NQ_GRP = {"偏熱": "第一分鐘 NQ 跌（解讀偏熱）", "偏冷": "第一分鐘 NQ 漲（解讀偏冷）", "不明": f"第一分鐘 NQ 在 ±{NQ_FLAT}% 內（不明）"}


def sgn(x, eps=0.0):
    return 0 if x is None or abs(x) <= eps else (1 if x > 0 else -1)


# ───────────── 信心分級（G-M36b） ─────────────
def confidence(nqd, tx5, tx15, us2y=None, dxy=None):
    """回傳 (等級, 理由)。us2y／dxy＝第一分鐘方向（+1 殖利率／美元升、−1 降；None＝待補）。"""
    if nqd is None:
        return "低", "第一分鐘 NQ 資料待補，第一反應無法確認"
    if sgn(tx5) and sgn(tx15) and sgn(tx5) != sgn(tx15) and abs(tx5) >= WHIP_BP and abs(tx15) >= WHIP_BP:
        return "低", f"前 15 分鐘劇烈洗刷（台指 +5 分 {tx5:+.0f} bp、+15 分 {tx15:+.0f} bp 反向）"
    if nqd == "不明":
        return "低", f"第一分鐘 NQ 漲跌在 ±{NQ_FLAT}% 內，方向不明"
    eq = -1 if nqd == "偏熱" else 1      # 偏熱 → 股跌
    if sgn(tx15) != eq:
        return "中", "NQ 與台指期夜盤 +15 分方向分歧（G-M36b：分歧＝中）"
    if us2y is not None and dxy is not None and us2y == -eq and dxy == -eq:
        return "高", "US2Y、美元、NQ、台指夜盤四項同向"
    return "中", "NQ 與台指夜盤同向，但 US2Y、美元第一分鐘資料待補 → 最多到「中」"


# ───────────── 核心 CPI 事件卡 ─────────────
def tw_time(d, et_hhmm="08:30"):
    hh, mm = map(int, et_hhmm.split(":"))
    return datetime(*map(int, d.split("-")), hh, mm, tzinfo=ET).astimezone(TW)


def day_chg(o, d):
    """日資料在公布日 d 當天的變化（d 當天值 − 前一筆）；d 沒資料回 None。"""
    ds = [x[0] for x in o]
    i = bisect.bisect_left(ds, d)
    if i >= len(ds) or ds[i] != d or i == 0:
        return None
    return dict(date=d, v=o[i][1], chg=round(o[i][1] - o[i - 1][1], 4))


def prev_month(d):
    y, m = int(d[:4]), int(d[5:7]) - 1
    return f"{y - (m == 0)}-{12 if m == 0 else m:02d}-01"


def mom_series(o):
    """月增率；前一筆不是上個月（例 2025-10 美國政府停擺沒公布）就跳過，不拿兩個月的變化充數。"""
    return [(o[i][0], (o[i][1] / o[i - 1][1] - 1) * 100) for i in range(1, len(o)) if o[i - 1][0] == prev_month(o[i][0])]


def yoy_at(o, d):
    m = dict(o)
    y, mo = int(d[:4]), d[5:7]
    p = m.get(f"{y - 1}-{mo}-01")
    return None if p is None else (m[d] / p - 1) * 100


def group_stats(rows, keyf, react):
    g = {}
    for r in rows:
        k = keyf(r)
        if k is not None:
            g.setdefault(k, []).append(r)
    return {k: react.stats(v) for k, v in g.items()}


def core_cpi(M, B, react, nq):
    E = B["events"]["CORE_CPI"]
    rows = E["rows"]
    # 每一場補第一分鐘 NQ 與四捨五入後方向
    for r in rows:
        x = nq_react(nq, r["date"])
        r["nq"] = x
        r["nq_dir"] = nq_dir(x)
        a, p = r1(r["actual"]), r1(r["prior"])
        r["dir_r1"] = "月增率加速" if a > p else "月增率放緩" if a < p else "持平"
    with_nq = [r for r in rows if r["nq_dir"]]
    by_nq = group_stats(with_nq, lambda r: NQ_GRP[r["nq_dir"]], react)
    # 每組補「台指 +h 分與第一分鐘 NQ 同向」的比例（第一反應延續率）
    for k, s in by_nq.items():
        rr = [r for r in with_nq if NQ_GRP[r["nq_dir"]] == k]
        for h in react.HORIZONS:
            ok = [r for r in rr if sgn(r["nq"]["r1"]) and sgn(r[f"bp{h}"])]
            s[f"same{h}"] = round(sum(sgn(r[f"bp{h}"]) == sgn(r["nq"]["r1"]) for r in ok) / len(ok) * 100) if ok else None
        nq60 = [r for r in rr if r["nq"].get("r60") is not None]
        s["nq_hold60"] = round(sum(sgn(r["nq"]["r60"]) == sgn(r["nq"]["r1"]) for r in nq60) / len(nq60) * 100) if nq60 else None
    by_r1 = group_stats(rows, lambda r: r["dir_r1"], react)
    by_raw = {k: v for k, v in E["groups"].items() if k != "全部"}
    # 兩種代理一致與否
    agree = [r for r in with_nq if r["nq_dir"] != "不明"]
    n_agree = sum((r["dir"] == "月增率加速") == (r["nq_dir"] == "偏熱") for r in agree)

    o = obs(M, "CPILFESL")
    mom = mom_series(o)
    period, act = mom[-1]
    prior = mom[-2][1]
    R = (M.get("releases") or {}).get("CPI") or {}
    last_rel, next_rel = R.get("last"), R.get("next")
    # 🟢 12-03（雲端新39，正式化）：FRED 已公布、但第一階段基準（m36_baseline.json）還沒收這一場 →
    #    當場用 data/txf 台指期 1 分K 補算這一場（react.reaction 同一段）；1 分K 還沒推上（本機每週推）就標「待補」，
    #    事件卡照舊顯示上一場，另掛一張「已公布、反應待補」提示。不拿上一場的反應冒充這一場。
    pending = None
    if last_rel and last_rel > rows[-1]["date"] and not any(r["date"] == last_rel for r in rows):
        rx = None
        try:
            t0 = react.tw_time(last_rel, "08:30")
            bars = react.load_txf()
            if min(bars) <= t0 <= max(bars):
                rx = react.reaction(bars, t0)
        except Exception as e:          # 沒有 data/txf 或讀檔失敗 → 待補
            print(f"  ! 補算 {last_rel} 台指反應失敗：{type(e).__name__} {e}")
        sur = round(act - prior, 6)
        if rx:
            rx.update(date=last_rel, actual=round(act, 6), prior=round(prior, 6), surprise=sur, period=period,
                      dir="月增率加速" if sur > 0 else "月增率放緩" if sur < 0 else "持平")
            x = nq_react(nq, last_rel)
            rx["nq"], rx["nq_dir"] = x, nq_dir(x)
            a_, p_ = r1(rx["actual"]), r1(rx["prior"])
            rx["dir_r1"] = "月增率加速" if a_ > p_ else "月增率放緩" if a_ < p_ else "持平"
            rows.append(rx)
            print(f"  · {last_rel} 不在第一階段基準 → 用 data/txf 當場補算台指反應（+5 分 {rx['bp5']:+.1f} bp）")
        else:
            pending = dict(date=last_rel, t_tw=tw_time(last_rel).strftime("%H:%M"), period=period, mom=r1(act, 3), prior=r1(prior, 3),
                           why="台指期 1 分K（data/txf，本機每週推上）還沒涵蓋這一晚；推上後下一班自動補算")
            print(f"  · {last_rel} 已公布但台指 1 分K 還沒到 → 事件卡標「反應待補」")
    L = next((r for r in rows if r["date"] == last_rel), rows[-1])   # 最新公布那場的台指反應（第一階段基準）
    nqL = L.get("nq")
    us2y_day = day_chg(obs(M, "DGS2"), last_rel) if last_rel else None
    dxy_day = day_chg(obs(M, "DTWEXBGS"), last_rel) if last_rel else None
    conf, why = confidence(L["nq_dir"], L["bp5"], L["bp15"])
    if pending:                                      # 事件卡顯示的是上一場 → 數字一律用上一場的
        period, act, prior = L.get("period") or period, L["actual"], L["prior"]
        last_rel = L["date"]
        us2y_day = day_chg(obs(M, "DGS2"), last_rel)
        dxy_day = day_chg(obs(M, "DTWEXBGS"), last_rel)
    pm = int(period[5:7])
    d_raw = "加速" if act - prior > 1e-9 else "放緩" if act - prior < -1e-9 else "持平"
    d_r1 = "加速" if r1(act) > r1(prior) else "放緩" if r1(act) < r1(prior) else "持平"
    nd = L["nq_dir"]
    # 事後檢查（盤後）：+60 分 NQ 是否仍在第一分鐘的方向
    post = None
    if nqL and nqL.get("r60") is not None and nd in ("偏熱", "偏冷"):
        held = sgn(nqL["r60"]) == sgn(nqL["r1"])
        post = dict(held=held, text=(f"+60 分 NQ {nqL['r60']:+.2f}%、台指 {L['bp60']:+.0f} bp："
                                    + ("仍在第一分鐘的方向，第一反應沒有被推翻" if held else "已回到公布前價位的另一側，第一反應被推翻")))
    t_next = tw_time(next_rel) if next_rel else None
    eq_word = {"偏熱": "下跌", "偏冷": "上漲"}.get(nd)
    grp = by_nq.get(NQ_GRP[nd]) if nd else None
    head = f"{pm} 月核心 CPI：" + ({"偏熱": "市場解讀偏熱", "偏冷": "市場解讀偏冷", "不明": "第一反應不明"}.get(nd) or "第一反應待補")
    # 判讀句：五要素（事件、意外、第一反應、要確認的訊號、推翻條件），一律條件句
    tw0 = tw_time(L["date"])
    tw_open = (datetime(*map(int, L["date"].split("-")), 9, 30, tzinfo=ET).astimezone(TW))
    five = [
        ("事件", f"美國 {pm} 月核心 CPI 月增 {r1(act, 3):.3f}%（前值 {r1(prior, 3):.3f}%；四捨五入到 0.1 為 {r1(act):.1f}% 對 {r1(prior):.1f}%），"
               + (f"年增 {yoy_at(o, period):.2f}%；" if yoy_at(o, period) is not None else "年增：—（去年同月官方沒有公布，例 2025-10 美國政府停擺）；")
               + f"{last_rel} 台灣 {tw0:%H:%M} 公布。"),
        ("意外", "沒有免費的市場預期值，用兩種代理："
               f"①「實際 − 前值」＝{d_raw}（四捨五入後：{d_r1}）；"
               + (f"② 公布後第一分鐘 NQ {nqL['r1']:+.2f}% → 市場第一時間解讀「{nd}」。" if nqL else "② 第一分鐘 NQ：待補。")
               + ("兩種代理不一致，以市場第一反應為主、判讀打折。" if nqL and nd != "不明" and ((d_raw == "加速") != (nd == "偏熱")) else "")),
        ("第一反應", (f"NQ 第一分鐘 {nqL['r1']:+.2f}%、+15 分 {nqL['r15']:+.2f}%；" if nqL else "NQ：待補；")
                  + f"台指期夜盤 +5 分 {L['p5']:+.0f} 點（{L['bp5']:+.0f} bp）、+15 分 {L['p15']:+.0f} 點（{L['bp15']:+.0f} bp）；"
                  + "US2Y、美元第一分鐘：待補（沒有 1 分資料）"
                  + (f"；當日收盤 US2Y {us2y_day['chg'] * 100:+.0f} bp（日資料，僅參考）" if us2y_day else "") + "。"),
        ("要確認的訊號", (f"若美股現貨開盤後 30 分鐘（台灣 {tw_open:%H:%M}～{tw_open + timedelta(minutes=30):%H:%M}），"
                    f"NQ 仍在公布前價位（{nqL['base']:,.2f}）的{'下' if nd == '偏熱' else '上'}方、台指夜盤沒有{'收復' if nd == '偏熱' else '跌破'}公布前 {L['base']:,.0f}，"
                    f"代表第一反應延續。") if nd in ("偏熱", "偏冷") else "第一反應方向不明，先看 NQ 與台指 +15 分是否同向。"),
        ("推翻條件", (f"若 NQ {'收復' if nd == '偏熱' else '跌回'}公布前價位，或 US2Y 回吐一半以上第一波變動，本次「{nd}」解讀失效。"
                   + (f"歷史上同一組（{grp['n']} 次）+60 分 NQ 仍同向 {grp['nq_hold60']}%、台指 +60 分與 NQ 同向 {grp['same60']}%。" if grp else ""))
                  if nd in ("偏熱", "偏冷") else "—"),
    ]
    concl = (f"月增率{d_raw}，但第一分鐘 NQ 與台指夜盤同步{eq_word}，市場第一時間解讀{nd}；信心{conf}。"
             if nd in ("偏熱", "偏冷") and ((d_raw == "加速") != (nd == "偏熱")) else
             f"月增率{d_raw}，第一分鐘 NQ{eq_word or '方向不明'}，市場第一時間解讀{nd or '待補'}；信心{conf}。")
    hist = [dict(date=r["date"], t_tw=r["t_tw"][11:], actual=r1(r["actual"], 3), prior=r1(r["prior"], 3), dir=r["dir"], dir_r1=r["dir_r1"],
                 nq1=(r["nq"] or {}).get("r1"), nq_dir=r["nq_dir"], **{f"bp{h}": r[f"bp{h}"] for h in react.HORIZONS})
            for r in rows[-HIST_N:]][::-1]
    return dict(
        key="CORE_CPI", name="核心 CPI", sid="CPILFESL", head=head, conclusion=concl, five=five,
        confidence=conf, conf_why=why, post=post, pending=pending,
        latest=dict(period=period, mom=r1(act, 3), prior=r1(prior, 3), mom_raw=round(act, 3), prior_raw=round(prior, 3), mom_r1=r1(act), prior_r1=r1(prior),
                    yoy=None if yoy_at(o, period) is None else round(yoy_at(o, period), 2), dir=d_raw, dir_r1=d_r1, release=last_rel, t_tw=tw0.strftime("%H:%M")),
        first=dict(nq=nqL, nq_dir=nd, us2y="待補", dxy="待補", us2y_day=us2y_day, dxy_day=dxy_day),
        tx=dict(base=L["base"], **{f"p{h}": L[f"p{h}"] for h in react.HORIZONS}, **{f"bp{h}": L[f"bp{h}"] for h in react.HORIZONS},
                rng30_bp=L["rng30_bp"], score=E.get("last_score") if E["last"]["date"] == L["date"] else None),
        next=dict(date=next_rel, t_tw=t_next.strftime("%H:%M") if t_next else None,
                  dst=bool(t_next and t_next.astimezone(ET).dst()) if t_next else None),
        groups=dict(by_raw=by_raw, by_r1=by_r1, by_nq=by_nq),
        n=dict(all=len(rows), nq=len(with_nq), agree=n_agree, agree_base=len(agree),
               nq_from=min((r["date"] for r in with_nq), default=None)),
        hist=hist, horizons=list(react.HORIZONS), small=react.SMALL)


# ───────────── 連續風險卡 ─────────────
def pct_rank(vals, x):
    return round(sum(1 for v in vals if v <= x) / len(vals) * 100) if vals else None


def risk(M, W):
    out = []
    c = ((W or {}).get("credit") or {}).get("BAMLH0A0HYM2")
    o = obs(M, "BAMLH0A0HYM2")
    if c:
        state = "警示" if c.get("alert") else "高檔持平" if (c.get("lv_pct") or 0) >= 80 and abs(c.get("d5") or 0) < (c.get("p90_d5") or 9) else "一般"
        out.append(dict(sid="BAMLH0A0HYM2", name="美國高收益債利差", unit="%", last=c["last"], date=c["date"], d1=c.get("d1"), d5=c.get("d5"),
                        d20=c.get("d20"), pct=c.get("lv_pct"), state=state, why=c.get("why") or "",
                        rule="引用 world_idx.json（world_idx.py 同一套「有變化才警示」規則），本卡不重算",
                        spark=[[d, v] for d, v in o[-250:]], src="FRED BAMLH0A0HYM2（ICE BofA OAS）"))
    v = obs(M, "VIXCLS")
    if v:
        vs = [x[1] for x in v[-252:]]
        last = v[-1]
        d5 = round(last[1] - v[-6][1], 2) if len(v) > 5 else None
        p = pct_rank(vs, last[1])
        state = "高檔" if p >= 80 else "低檔" if p <= 20 else "一般"
        out.append(dict(sid="VIXCLS", name="VIX 波動率指數", unit="", last=last[1], date=last[0], d1=round(last[1] - v[-2][1], 2), d5=d5,
                        d20=round(last[1] - v[-21][1], 2) if len(v) > 20 else None, pct=p, state=state,
                        hi=max(vs), lo=min(vs), why="", rule="近一年百分位（本卡自算：VIX 不在 world_idx.json）",
                        spark=[[d, x] for d, x in v[-250:]], src="FRED VIXCLS（Cboe）"))
    both = [x for x in out if (x.get("pct") or 0) >= 80]
    summary = ("高收益債利差與 VIX 都在近一年第 80 百分位以上：信用與波動同時在高檔。" if len(both) == 2 else
               f"{both[0]['name']}在近一年第 80 百分位以上，另一項沒有。" if len(both) == 1 else "兩項都不在近一年高檔。")
    return dict(items=out, summary=summary)


# ───────────── 指標總表（重排示範用：每列標出事件卡狀態＋第一階段的台指 30 分振幅） ─────────────
IND = [("CORE_CPI", "核心 CPI", "CPILFESL", "CPI", "yoy"), ("CPI", "CPI", "CPIAUCSL", "CPI", "yoy"),
       ("PPI", "PPI 最終需求", "PPIFIS", "PPI", "yoy"), ("CORE_PCE", "核心 PCE", "PCEPILFE", "個人所得與支出（PCE）", "yoy"),
       ("PCE", "PCE 物價", "PCEPI", "個人所得與支出（PCE）", "yoy"), ("NFP", "非農新增（千人）", "PAYEMS", "就業報告（非農、失業率）", "diff"),
       ("UNRATE", "失業率", "UNRATE", "就業報告（非農、失業率）", "lv")]


def indicators(M, B, done):
    R = M.get("releases") or {}
    out = []
    for key, nm, sid, rel, kind in IND:
        o = obs(M, sid)
        if kind == "yoy":
            v = [(d, yoy_at(o, d)) for d, _ in o[-3:]]
            v = [x for x in v if x[1] is not None]
            unit = "% 年增"
        elif kind == "diff":
            v = [(o[i][0], o[i][1] - o[i - 1][1]) for i in range(len(o) - 2, len(o)) if o[i - 1][0] == prev_month(o[i][0])]
            unit = "千人"
        else:
            v, unit = o[-2:], "%"
        g = ((B["events"].get(key) or {}).get("groups") or {}).get("全部") or {}
        mm = mom_series(o)[-2:] if kind == "yoy" else []
        rd = lambda x: None if x is None else [x[0], round(x[1], 2)]
        out.append(dict(key=key, name=nm, sid=sid, unit=unit, last=rd(v[-1]) if v else None, prev=rd(v[-2]) if len(v) > 1 else None,
                        mom=[rd(x) for x in mm],
                        release=(R.get(rel) or {}).get("last"), next=(R.get(rel) or {}).get("next"),
                        rng30=g.get("med_rng30_bp"), n=g.get("n"), card="已做" if key in done else "待做"))
    return out


# ───────────── 夜間經濟數據事件卡（第一階段 13 項基準；畫面資料用 research/m36/build_preview.py 同一份卡片表） ─────────────
REL_OF = {"CPI": "CPI", "CORE_CPI": "CPI", "PPI": "PPI", "PCE": "個人所得與支出（PCE）", "CORE_PCE": "個人所得與支出（PCE）",
          "NFP": "就業報告（非農、失業率）", "UNRATE": "就業報告（非農、失業率）"}


def night(M, B, react):
    import build_preview as BP                       # 第一階段預覽同一份：卡片順序、機關、台灣時間、三個即時數字、常見誤判
    R = M.get("releases") or {}
    keep = ("n", "med_rng30_bp", "small") + tuple(f"{a}{h}" for h in react.HORIZONS for a in ("med_bp", "med_p", "up"))
    out = []
    for key, cat, org, freq, et in BP.CARDS:
        ev = B["events"].get(key)
        if not ev or not ev.get("rows"):
            continue
        pri = [react.LABEL[key][1], react.LABEL[key][2], "持平", "不變"]
        order = sorted([g for g in ev["groups"] if g != "全部"], key=lambda g: pri.index(g) if g in pri else 9) + ["全部"]
        last, sc = ev.get("last"), ev.get("last_score")
        rel = R.get(REL_OF.get(key, "")) or {}
        out.append(dict(
            key=key, name=B["meta"][key]["name"], cat=cat, org=org, freq=freq, tw=BP.TWT[et], unit=BP.UNIT.get(key, ""),
            live=BP.LIVE[cat], trap=BP.TRAP[cat], surprise=B["meta"][key].get("surprise"),
            span=f'{ev["rows"][0]["date"]}～{ev["rows"][-1]["date"]}', skipped=len(ev.get("skipped") or []),
            groups=[dict(g=g, **{k: ev["groups"][g].get(k) for k in keep}) for g in order],
            last=None if not last else dict(date=last["date"], t_tw=last["t_tw"], base=last["base"], actual=last.get("actual"),
                                            prior=last.get("prior"), surprise=last.get("surprise"), dir=last.get("dir"),
                                            rng30_bp=last.get("rng30_bp"), **{f"{a}{h}": last.get(f"{a}{h}") for h in react.HORIZONS for a in ("p", "bp")}),
            score=None if not sc else {k: sc.get(k) for k in ["dir", "n_same", "small", "pct_rng30"] + [f"pct{h}" for h in react.HORIZONS]},
            next=rel.get("next"), card="已做" if key == "CORE_CPI" else None))
    return out


def build(macro_path, world_path, code):
    sys.path.insert(0, os.path.join(code, "research", "m36"))
    import react                                     # 第一階段同一段 stats()
    M = json.load(open(macro_path, encoding="utf-8"))
    W = json.load(open(world_path, encoding="utf-8")) if os.path.isfile(world_path) else None
    B = json.load(open(os.path.join(code, "research", "m36", "out", "m36_baseline.json"), encoding="utf-8"))
    days = set()
    for r in B["events"]["CORE_CPI"]["rows"]:
        t = tw_time(r["date"]).astimezone(CT)
        days.add(t.date())
    nq = load_nq(code, days)
    cc = core_cpi(M, B, react, nq)
    return dict(generated=datetime.now(TW).strftime("%Y-%m-%d %H:%M"), macro_asof=M.get("asof"), baseline=B.get("generated"),
                nq_tz="美國中部時間（芝加哥）、K棒結束分鐘；已用 CPI 公布分鐘的成交量暴增驗證",
                nq_flat=NQ_FLAT, whip_bp=WHIP_BP, events=[cc], risk=risk(M, W), indicators=indicators(M, B, {"CORE_CPI"}),
                night=night(M, B, react), horizons=list(react.HORIZONS), small=react.SMALL,
                pending_note="US2Y、美元 1 分資料：待補；公布當晚即時 NQ：待補（NQ 1 分K 由本機每週推上，推上後下一班自動補算）",
                todo=["CPI", "PPI", "PCE", "核心 PCE", "非農", "失業率", "FOMC"])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--code", default=None)
    ap.add_argument("--macro", default=os.path.join(SITE, "docs", "data", "macro.json"))
    ap.add_argument("--world", default=os.path.join(SITE, "docs", "data", "world_idx.json"))
    # 12-03（雲端新39）正式化：預設輸出改正式位置 docs/data/m36_macro.json（macro.yml 每班跑；預覽資料夾套版後刪除）
    ap.add_argument("--out", default=os.path.join(SITE, "docs", "data", "m36_macro.json"))
    a = ap.parse_args()
    res = build(a.macro, a.world, find_code(a.code))
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(res, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    e = res["events"][0]
    print(f"輸出 {a.out}（{os.path.getsize(a.out):,} bytes）")
    print(f"  {e['head']}｜信心 {e['confidence']}（{e['conf_why']}）")
    print(f"  NQ 可算場次 {e['n']['nq']}/{e['n']['all']}（{e['n']['nq_from']} 起）；兩種代理一致 {e['n']['agree']}/{e['n']['agree_base']}")
    for k, s in e["groups"]["by_nq"].items():
        print(f"  {k}: n={s['n']} +5 {s['med_bp5']}bp 漲{s['up5']}%  +60 {s['med_bp60']}bp 漲{s['up60']}%  台指+60與NQ同向 {s['same60']}%  NQ+60守住 {s['nq_hold60']}%")
    for x in res["risk"]["items"]:
        print(f"  {x['name']} {x['last']}（{x['date']}）百分位 {x['pct']} 狀態 {x['state']}")
