# -*- coding: utf-8 -*-
"""site_tools/flow_two.py ── 子產業兩種流向（E54；雲端舊33 2026-11-29 預覽；雲端舊35 2026-11-29 套正式）

同一個子產業並排兩種「流向」，兩種都是我們自己用公開資料算的：

① 量能軌跡流向（H8b，日K 價量推估）
    名單＝程式 repo 當下的 sector_map.csv 全部代號（跟網站其他族群同一份）；子產業＝「細類」。
    🔴 12-27（E294）：以前讀 data/sector_map_snapshot.csv，那是 11-20 做預覽時手動放的一次性複本，沒有程式更新它，名單加了營建也不會跟上。
       現在 daily.yml 用 --sector ../code/sector_map.csv 指定正本；快照改由本檔每班從正本寫出（只給沒有程式 repo 的地方當備份）。
    個股佔比＝當天成交金額 ÷ 名單當天總成交金額。
    H4b＝（今天佔比 − 前 20 個交易日佔比平均）× 100，單位 pp。
    H8b＝H4b 為正、但當天收跌 → 取負（「量增價跌＝流出」）；其他照 H4b。
    子產業值＝成員 H8b 相加。正＝量能比平常集中且沒收跌（流入）；負＝量能比平常少，或量增但收跌（流出）。
    資料：data/bars/daily.npz（close、amt）。

② 主動買賣流向（盤中逐筆內外盤）
    🔴 2027-01-01（E323）：L2 摘要 12-22 起停錄 → 沒有 L2 的日子改用 data/intraday/<日>/flow_final.json（W 盤中資金流同一份，
       內外盤金額直接相減，13:25 以後的收盤撮合不算）；核對＝錄到的成交金額對官方日成交金額（LIVE_LO～LIVE_HI）。以下是 L2 的算法：
    資料：data/l2_sum/<日>/<代號>.json（L2 逐筆每分鐘彙總：外盤量 out_vol、內盤量 in_vol、無法判斷 na_vol，單位張）。
    個股淨主動量比＝（外盤量 − 內盤量）÷ 總量；淨主動金額 ≈ 淨主動量比 × 當天成交金額（daily.npz）。
    子產業值＝有錄到逐筆的成員淨主動金額相加（億元）與淨比（÷ 這些成員成交金額）。
    涵蓋不到 70%（以成交金額計）的子產業標「資料不足」。正＝外盤（主動買）多；負＝內盤（主動賣）多。

核對（verify_*）：用另一份原始資料重算，核對不過的不顯示。
    ① → 證交所、櫃買官方日收盤行情（收盤價、成交金額，跟日K 同口徑＝總量版）重算同一公式，
        子產業值差 ≤ 0.02pp（或 10%，取大者）且正負號相同才算過。官方檔快取在 data/flow_two/official_total/<日>.json。
        🔴 11-29 口徑更正（【舊】總指揮裁示）：日K 除 10-29、11-06、11-17～11-27 共 11 天外都是「總量版」
           （證交所 MI_INDEX 成交金額，含盤後定價、零股、鉅額）→ 核對改用總量版、不再扣鉅額／盤後／零股；
           上櫃照日K 來源（櫃買每日收盤行情〔不含定價〕）。舊快取 data/flow_two/official/（扣過的一般交易版）不再讀。
           證交所收盤後先發一般交易版、約 14:35 後才換總量版 → 抓到一般交易版（整千股比例 > 90%）不寫快取、下一班再抓。
    ② → 每檔逐筆總量必須等於官方「一般交易」成交量（確認整天都有錄到）；
        🔴 11-29 晚（【舊】總指揮驗收）：日K 改成總量版（含盤後定價、零股、鉅額）後，逐筆（只有盤中一般交易）不能再比日K 量 →
           一般交易量＝上市 MI_INDEX 成交股數 − 鉅額（BFIAUU 單一證券；股票組合見 fetch_regular 註解）− 盤後定價（BFT41U）− 盤後零股（TWT53U）− 盤中零股（TWTC7U）；
           上櫃＝櫃買每日收盤行情（不含定價）成交股數。快取 data/flow_two/official_reg/<日>.json（張）；拿不到的那天整欄「核對未過」。
           淨主動金額照舊乘日K（總量版）成交金額。
        再用另一份逐筆留底 data/intraday/<日>/flow_final.json（外盤、內盤金額）算同一批成員，子產業淨額正負號要相同。

    python site_tools/flow_two.py 2026-11-27            印兩種口徑與核對結果
    python site_tools/flow_two.py --fetch 2026-11-27    先抓官方日資料（核對用）再印
    python site_tools/flow_two.py --json docs/data/flow_two.json [--days 5] [--sector ../code/sector_map.csv]
                                                        正式版：最近 N 個交易日（缺的官方日資料先抓）寫成網站要讀的 JSON
本檔只算，不產頁；預覽頁由 site_tools/flow_two_page.py 呼叫同一個 compute()。
"""
import csv
import glob
import json
import os
import re
import sys
import time
import urllib.request

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
OFF = os.path.join(DATA, "flow_two", "official_total")   # 總量版（11-29 起；舊 official/ 是扣過的一般交易版）
STK = re.compile(r"[1-9]\d{3}$").match      # 四碼普通股
NBASE = 20            # 量能軌跡基準：前 20 個交易日
COVER_MIN = 0.70      # 主動買賣：成員成交金額涵蓋率門檻
LIVE_LO, LIVE_HI = 0.85, 1.02   # 盤中資金流錄到的成交金額 ÷ 官方日成交金額（官方含盤後定價、零股、鉅額，所以會少一點）
TOL_PP = 0.02         # 量能軌跡核對容許差（pp）
TOL_REL = 0.10        # 或相對差 10%（取大者）；正負號一定要相同


# ───────────────────────── 共用 ─────────────────────────
SNAP = os.path.join(DATA, "sector_map_snapshot.csv")
SECTOR = None         # --sector 指定的名單正本；沒指定就找旁邊的程式 repo


def sector_path():
    """名單正本：--sector ＞ ../code（Actions）＞ ../CustomerServiceANDSales（本機）。都沒有才用快照，並印出來。"""
    for p in (SECTOR, os.path.join(ROOT, "..", "code", "sector_map.csv"), os.path.join(ROOT, "..", "CustomerServiceANDSales", "sector_map.csv")):
        if p and os.path.exists(p):
            return p
    if SECTOR:
        raise SystemExit("找不到名單正本 %s" % SECTOR)
    print("  ! 找不到名單正本 sector_map.csv，用快照 %s（可能是舊的）" % SNAP, flush=True)
    return SNAP


def sector_map():
    with open(sector_path(), encoding="utf-8-sig") as f:
        return [(r["code"], r["name"], r["大類"], r["細類"]) for r in csv.DictReader(f) if r.get("大類")]


def write_snapshot():
    """快照＝名單正本的複本，內容不同才寫。"""
    p = sector_path()
    if os.path.abspath(p) == os.path.abspath(SNAP):
        return False
    new = open(p, "rb").read()
    if os.path.exists(SNAP) and open(SNAP, "rb").read() == new:
        return False
    with open(SNAP, "wb") as f:
        f.write(new)
    print("  名單快照更新：%d 檔" % len(sector_map()), flush=True)
    return True


def groups(sm):
    g = {}
    for code, name, big, sub in sm:
        g.setdefault(sub, {"big": big, "codes": [], "names": []})
        g[sub]["codes"].append(code)
        g[sub]["names"].append(name)
    return g


def h8b_from(amt_rows, close_today, close_prev, uni_idx, i):
    """amt_rows：(NBASE+1, N) 成交金額（最後一列＝今天）；回傳 (H4b, H8b, 漲跌%)。公式兩條路徑共用。"""
    tot = np.nansum(amt_rows[:, uni_idx], axis=1)
    sh = np.nan_to_num(amt_rows[:, i]) / tot
    h4b = float(sh[-1] - sh[:-1].mean()) * 100
    r = float(close_today[i] / close_prev[i] - 1) * 100 if close_prev[i] and close_today[i] else float("nan")
    h8b = -abs(h4b) if (h4b > 0 and r < 0) else h4b
    return h4b, h8b, r


# ───────────────────────── 主計算 ─────────────────────────
def load_daily():
    z = np.load(os.path.join(DATA, "bars", "daily.npz"), allow_pickle=True)
    return {"codes": [str(c) for c in z["codes"]], "dates": [str(d) for d in z["dates"]],
            "close": z["close"], "amt": z["amt"], "vol": z["vol"]}


def trail_flow(day, sm, D):
    """① 量能軌跡（H8b）：回傳 {代號: (H4b, H8b, 漲跌%)}"""
    ci = {c: i for i, c in enumerate(D["codes"])}
    t = D["dates"].index(day)
    uni = [c for c, *_ in sm if c in ci]
    U = np.array([ci[c] for c in uni])
    amt = D["amt"][t - NBASE:t + 1]
    out = {}
    for c in uni:
        out[c] = h8b_from(amt, D["close"][t], D["close"][t - 1], U, ci[c])
    return out


def l2_stock(day, code):
    f = os.path.join(DATA, "l2_sum", day, code + ".json")
    if not os.path.exists(f):
        return None
    j = json.load(open(f, encoding="utf-8"))
    k = {n: j["cols"].index(n) for n in ("out_vol", "in_vol", "na_vol")}
    o = sum(r[k["out_vol"]] for r in j["min"])
    i = sum(r[k["in_vol"]] for r in j["min"])
    n = sum(r[k["na_vol"]] for r in j["min"])
    return {"out": o, "in": i, "na": n, "tot": o + i + n, "last": j["min"][-1][0] if j["min"] else ""}


def live_stock(day):
    """盤中資金流的收盤留底（W tools/breadth_live.py，每檔外盤／內盤金額，億元；13:25 以後的收盤撮合不算）。沒有檔回 {}。"""
    f = os.path.join(DATA, "intraday", day, "flow_final.json")
    return (json.load(open(f, encoding="utf-8")).get("stocks") or {}) if os.path.exists(f) else {}


def active_flow(day, sm, D):
    """② 主動買賣：回傳 {代號: {...}}，只含有錄到逐筆的個股。
    當天有 L2 摘要就用 L2；12-22 起 L2 停錄（E323），改用盤中資金流的內外盤金額：淨額＝外盤−內盤，淨比＝淨額 ÷（外盤＋內盤）。"""
    ci = {c: i for i, c in enumerate(D["codes"])}
    t = D["dates"].index(day)
    out = {}
    for c, *_ in sm:
        s = l2_stock(day, c)
        if s is None or s["tot"] <= 0 or c not in ci:
            continue
        amt = float(D["amt"][t, ci[c]])
        ratio = (s["out"] - s["in"]) / s["tot"]
        out[c] = dict(s, ratio=ratio, net=ratio * amt / 1e8, amt=amt / 1e8)
    if out:
        return out
    for c, v in live_stock(day).items():
        b, n = v.get("buy") or 0.0, v.get("sell") or 0.0
        if c not in ci or b + n <= 0 or not any(c == x[0] for x in sm):
            continue
        out[c] = {"src": "live", "ratio": (b - n) / (b + n), "net": b - n, "amt": float(D["amt"][t, ci[c]]) / 1e8, "rec": v.get("amt") or 0.0}
    return out


def compute(day, D=None):
    """正式版與預覽共用。回傳子產業列表（未經核對）。"""
    D = D or load_daily()
    sm = sector_map()
    G = groups(sm)
    tf = trail_flow(day, sm, D)
    af = active_flow(day, sm, D)
    ci = {c: i for i, c in enumerate(D["codes"])}
    t = D["dates"].index(day)
    rows = []
    for sub, g in G.items():
        codes = [c for c in g["codes"] if c in tf]
        if not codes:
            continue
        amt_all = sum(float(D["amt"][t, ci[c]]) for c in codes) / 1e8
        cov = [c for c in codes if c in af]
        cov_amt = sum(af[c]["amt"] for c in cov)
        a = None
        if cov and amt_all > 0 and cov_amt / amt_all >= COVER_MIN:
            net = sum(af[c]["net"] for c in cov)
            a = {"net": net, "ratio": net / cov_amt if cov_amt else 0.0}
        rows.append({
            "sub": sub, "big": g["big"], "codes": codes,
            "names": [g["names"][g["codes"].index(c)] for c in codes],
            "ret": float(np.nanmean([tf[c][2] for c in codes])),
            "amt": amt_all,
            "h4b": sum(tf[c][0] for c in codes), "h8b": sum(tf[c][1] for c in codes),
            "act": a, "act_cov": [len(cov), len(codes), cov_amt / amt_all if amt_all else 0.0], "act_codes": cov,
        })
    rows.sort(key=lambda r: -r["h8b"])
    return {"day": day, "base_from": D["dates"][t - NBASE], "base_to": D["dates"][t - 1],
            "n_uni": len(tf), "rows": rows, "stock_tf": tf, "stock_af": af}


# ───────────────────────── 核對：官方日資料 ─────────────────────────
def _num(s):
    s = str(s).replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return float("nan")


def _get(url):
    """官方站偶爾會擋太密的請求（回 307），等一下再試，最多 6 次。"""
    for k in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            print("  · 官方站第 %d 次失敗：%s %s　%s" % (k + 1, type(e).__name__, str(e)[:100], url[:90]), flush=True)
            if k == 5:
                raise
            time.sleep(45 * (k + 1))


def _date_ok(j, day, roc=False):
    """官方回應的日期一定要等於要的那天（櫃買舊網址會忽略日期、回最新一天，曾因此對錯）。"""
    y, m, d = day.split("-")
    want = {"%s%s%s" % (y, m, d), "%d/%s/%s" % (int(y) - 1911, m, d), "%s/%s/%s" % (y, m, d)}
    got = {str(j.get("date", ""))} | {str(t.get("date", "")) for t in j.get("tables", []) if isinstance(t, dict)}
    return bool(want & got)


FILL = os.path.join(DATA, "flow_two", "official_fill.json")   # 12-27（E294）：名單新增的檔，舊快取沒有存 → 從別的來源補的 {src, rows:{日:{代號:[收盤, 成交金額]}}}


def fetch_official(day, codes):
    """官方收盤行情＋補值檔（只補快取沒有的代號，不蓋官方值）。"""
    res = _fetch_official(day, codes)
    if any(c not in res for c in codes) and os.path.exists(FILL):
        with open(FILL, encoding="utf-8") as f:
            for c, v in ((json.load(f).get("rows") or {}).get(day) or {}).items():
                res.setdefault(c, v)
    return res


def _fetch_official(day, codes):
    """抓官方收盤行情 {代號: [收盤, 成交金額]}；已有快取就不抓。
    12-27（E294）起整個市場的四碼股票都存（以前只存當時的名單，名單一加新股票，舊快取就缺、核對永遠過不了）。
    跟日K 同口徑（總量版）：
      上市＝MI_INDEX（ALLBUT0999）成交金額原值（含盤後定價、零股、鉅額；不扣）
      上櫃＝櫃買「每日收盤行情（不含定價）」成交金額（日K 也是讀這份）
    證交所剛收盤時先發一般交易版（成交股數幾乎都是整千股），抓到就丟出例外、不寫快取。"""
    os.makedirs(OFF, exist_ok=True)
    f = os.path.join(OFF, day + ".json")
    if os.path.exists(f):
        return json.load(open(f, encoding="utf-8"))
    want = set(codes)
    res = {}
    y, m, d = day.split("-")
    ymd = y + m + d
    j = _get("https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=%s&type=ALLBUT0999" % ymd)
    if not _date_ok(j, day):
        raise RuntimeError("%s 上市行情日期不符" % day)
    n_all = n_k = 0
    for tb in j.get("tables", []):
        fl = tb.get("fields") or []
        if "證券代號" in fl and "成交金額" in fl and "收盤價" in fl:
            a, b, c = fl.index("證券代號"), fl.index("收盤價"), fl.index("成交金額")
            sv = fl.index("成交股數") if "成交股數" in fl else None
            for r in tb["data"]:
                if sv is not None:
                    q = _num(r[sv])
                    if q == q and q > 0:
                        n_all += 1
                        n_k += (q % 1000 == 0)
                if STK(r[a]) or r[a] in want:
                    res[r[a]] = [_num(r[b]), _num(r[c])]
    kr = n_k / n_all if n_all else 1.0
    print("  %s 上市 MI_INDEX：%d 檔有量，整千股比例 %.1f%%" % (day, n_all, kr * 100), flush=True)
    if kr > 0.9:
        raise RuntimeError("%s 上市行情還是一般交易版（整千股 %.0f%%），總量版還沒發布，不寫快取" % (day, kr * 100))
    time.sleep(10)
    j = _get("https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s%%2F%s%%2F%s&type=EW&response=json" % (y, m, d))
    if not _date_ok(j, day):
        raise RuntimeError("%s 上櫃行情日期不符" % day)
    for tb in j.get("tables", []):
        fl = [x.strip() for x in (tb.get("fields") or [])]
        if "代號" in fl and "收盤" in fl and "成交金額(元)" in fl:
            a, b, c = fl.index("代號"), fl.index("收盤"), fl.index("成交金額(元)")
            for r in tb["data"]:
                if (STK(r[a]) or r[a] in want) and r[a] not in res:
                    res[r[a]] = [_num(r[b]), _num(r[c])]
    time.sleep(10)
    res = {c: v for c, v in res.items() if v[0] == v[0] and v[1] == v[1]}      # 沒成交的（收盤是 --）不存
    hit = len(want & set(res))
    if hit < len(want) * 0.9:
        raise RuntimeError("%s 官方資料只對到 %d／%d 檔，不寫快取" % (day, hit, len(want)))
    json.dump(res, open(f, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    return res


def verify_trail(res, D, fetch=False):
    """① 用官方日收盤行情重算 H8b。回傳 {子產業: (官方值, 通過與否, 原因)}"""
    day = res["day"]
    t = D["dates"].index(day)
    days = D["dates"][t - NBASE:t + 1]
    codes = sorted(res["stock_tf"])
    offs = []
    for d in days:
        f = os.path.join(OFF, d + ".json")
        if not os.path.exists(f) and not fetch:
            return {r["sub"]: (None, False, "官方日資料未取得（%s）" % d) for r in res["rows"]}
        try:
            offs.append(fetch_official(d, codes))
        except Exception as e:                     # 抓不到就整天標「核對未過」，下一班再抓（不手動放行）
            print("  ! 官方日資料 %s 抓取失敗：%s" % (d, str(e)[:120]), flush=True)
            return {r["sub"]: (None, False, "官方日資料 %s 未取得" % d) for r in res["rows"]}
    prev_day = D["dates"][t - 1]
    ci = {c: i for i, c in enumerate(codes)}
    amt = np.full((len(days), len(codes)), np.nan)
    for k, o in enumerate(offs):
        for c, (cl, a) in o.items():
            if c in ci:
                amt[k, ci[c]] = a
    close_t = np.array([offs[-1].get(c, [np.nan])[0] for c in codes])
    close_p = np.array([offs[-2].get(c, [np.nan])[0] for c in codes]) if days[-2] == prev_day else None
    U = np.arange(len(codes))
    out = {}
    for r in res["rows"]:
        miss = [c for c in r["codes"] if np.isnan(amt[-1, ci[c]]) or np.isnan(close_t[ci[c]])]
        if miss:
            out[r["sub"]] = (None, False, "官方資料缺 " + "、".join(miss))
            continue
        v = sum(h8b_from(amt, close_t, close_p, U, ci[c])[1] for c in r["codes"])
        same = (abs(v) < TOL_PP and abs(r["h8b"]) < TOL_PP) or np.sign(v) == np.sign(r["h8b"])
        ok = same and abs(v - r["h8b"]) <= max(TOL_PP, TOL_REL * abs(r["h8b"]))
        out[r["sub"]] = (v, bool(ok), "" if ok else "官方重算 %+.3f 與主計算 %+.3f 不符" % (v, r["h8b"]))
    return out


# ───────────────────────── 核對：官方一般交易量＋另一份逐筆 ─────────────────────────
REG = os.path.join(DATA, "flow_two", "official_reg")


def _shares(rows, fl, want, key="證券代號"):
    # 盤後定價（BFT41U）的量欄叫「成交數量」、單位是「張」（11-27 台積電 39 張：總量 − 鉅額 − 零股 − 39,000 股＝逐筆 37,646 張，實證）
    vk, mul = ("成交股數", 1) if "成交股數" in fl else ("成交數量", 1000)
    if key not in fl or vk not in fl:
        raise RuntimeError("欄位缺 %s／成交股數：%s" % (key, fl))
    a, v = fl.index(key), fl.index(vk)
    o = {}
    for r in rows:
        c = str(r[a]).strip()
        if c in want:
            o[c] = o.get(c, 0.0) + _num(r[v]) * mul
    return o


def fetch_regular(day, codes):
    """官方「一般交易」成交量（張）{代號: 張}，只留 codes；已有快取就不抓。
    上市＝MI_INDEX 成交股數 − 鉅額 BFIAUU（單一證券＋股票組合）− 盤後定價 BFT41U − 盤後零股 TWT53U − 盤中零股 TWTC7U；
    上櫃＝櫃買每日收盤行情（不含定價）成交股數。任何一份拿不到就丟例外、不寫快取。"""
    os.makedirs(REG, exist_ok=True)
    f = os.path.join(REG, day + ".json")
    if os.path.exists(f):
        return json.load(open(f, encoding="utf-8"))
    want = set(codes)
    y, m, d = day.split("-")
    ymd = y + m + d
    j = _get("https://www.twse.com.tw/exchangeReport/MI_INDEX?response=json&date=%s&type=ALLBUT0999" % ymd)
    if not _date_ok(j, day):
        raise RuntimeError("%s 上市行情日期不符" % day)
    tw = {}
    for tb in j.get("tables", []):
        fl = tb.get("fields") or []
        if "證券代號" in fl and "成交股數" in fl and "收盤價" in fl:
            tw = _shares(tb["data"], fl, want)
    if not tw:
        raise RuntimeError("%s 上市行情沒有個股表" % day)
    # 鉅額有兩類：單一證券（S，逐檔）、股票組合（M，只有每籃總股數，個股要另開明細頁）。
    #   11-27 只扣 S 時聯電、鴻海等 13 檔官方量仍比逐筆多（差合計約 2 萬張，當天組合 2 籃共 27,014,000 股）→ 就是組合。
    #   組合的個股明細網址還沒查到（11-29 本機被證交所安全阻擋）→ 先記當天籃數與總股數，不符的個股照樣「核對未過」並寫明原因（不放寬）。
    mb = {"n": 0, "shares": 0.0}
    time.sleep(10)
    k = _get("https://www.twse.com.tw/rwd/zh/block/BFIAUU?date=%s&selectType=M&response=json" % ymd)
    if "沒有符合" not in str(k.get("stat", "")):
        if k.get("stat") != "OK" or not _date_ok(k, day):
            raise RuntimeError("%s 鉅額股票組合回應異常：%s" % (day, k.get("stat")))
        fl = k.get("fields") or []
        if "成交總股數" not in fl:
            raise RuntimeError("%s 鉅額股票組合欄位變了：%s" % (day, fl))
        v = fl.index("成交總股數")
        for r in k.get("data", []):
            if not isinstance(r[0], int) and not str(r[0]).isdigit():   # 「總計」列
                continue
            mb["n"] += 1
            mb["shares"] += _num(r[v])
    print("  %s 鉅額股票組合：%d 籃、%.0f 股" % (day, mb["n"], mb["shares"]), flush=True)
    for path, q in (("block/BFIAUU", "&selectType=S"),
                    ("afterTrading/BFT41U", "&selectType=ALL"), ("afterTrading/TWT53U", ""), ("afterTrading/TWTC7U", "")):
        time.sleep(10)
        # 11-29 實測：盤後定價（BFT41U）不帶 selectType 只回「01 水泥類」→ 一定要 ALL；
        #   零股兩表不帶也是全部（回應 type＝ALL）。回應的類別不是全部就當失敗（不可安靜少扣）。
        k = _get("https://www.twse.com.tw/rwd/zh/%s?date=%s%s&response=json" % (path, ymd, q))
        if "沒有符合" in str(k.get("stat", "")):            # 當天沒有這類交易
            continue
        if k.get("stat") != "OK" or not _date_ok(k, day):
            raise RuntimeError("%s %s 回應異常：%s" % (day, path, k.get("stat")))
        kind = str(k.get("selectType") or k.get("type") or "")
        if not path.startswith("block") and kind and kind.upper() != "ALL":
            raise RuntimeError("%s %s 回的不是全部類別（%s），不寫快取" % (day, path, kind))
        sub = _shares(k.get("data", []), k.get("fields") or [], want)
        print("  %s %s%s：扣 %d 檔（台積電 %.0f 股、聯電 %.0f 股）" % (day, path, q, len(sub), sub.get("2330", 0), sub.get("2303", 0)), flush=True)
        for c, v in sub.items():
            if c in tw:
                tw[c] -= v
    time.sleep(10)
    j = _get("https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s%%2F%s%%2F%s&type=EW&response=json" % (y, m, d))
    if not _date_ok(j, day):
        raise RuntimeError("%s 上櫃行情日期不符" % day)
    ot = {}
    for tb in j.get("tables", []):
        fl = [x.strip() for x in (tb.get("fields") or [])]
        if "代號" in fl and "成交股數" in fl and "收盤" in fl:
            ot = _shares(tb["data"], fl, want, key="代號")
    res = {c: round(v / 1000, 3) for c, v in ot.items()}
    res.update({c: round(v / 1000, 3) for c, v in tw.items()})
    n_codes = len(res)
    res["_basket"] = mb
    if n_codes < len(want) * 0.9:
        raise RuntimeError("%s 一般交易量只對到 %d／%d 檔，不寫快取" % (day, n_codes, len(want)))
    json.dump(res, open(f, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    return res


def verify_active(res, D, fetch=False):
    """② 逐筆總量＝官方一般交易成交量；另一份逐筆留底同成員淨額正負號相同。回傳 {子產業: (留底淨額億, 通過與否, 原因)}"""
    day = res["day"]
    if not any(r["act"] is not None for r in res["rows"]):
        return {}
    if any(v.get("src") == "live" for v in res["stock_af"].values()):      # 盤中資金流：錄到的成交金額要對得上官方日成交金額（沒錄滿整天的不放）
        out = {}
        for r in res["rows"]:
            if r["act"] is None:
                continue
            af = res["stock_af"]
            bad = [c for c in r["act_codes"] if not LIVE_LO <= af[c]["rec"] / max(af[c]["amt"], 1e-9) <= LIVE_HI]
            out[r["sub"]] = (None, not bad, "" if not bad else "盤中錄到的成交金額跟官方日成交金額差太多：" + "、".join(
                "%s（錄到 %.1f／官方 %.1f 億）" % (c, af[c]["rec"], af[c]["amt"]) for c in bad))
        return out
    reg, why = None, ""
    f = os.path.join(REG, day + ".json")
    if os.path.exists(f) or fetch:
        try:
            reg = fetch_regular(day, sorted(res["stock_af"]))
        except Exception as e:                     # 抓不到就整欄「核對未過」，下一班再抓（不放寬）
            print("  ! 官方一般交易量 %s 抓取失敗：%s" % (day, str(e)[:120]), flush=True)
            why = "官方一般交易成交量 %s 未取得" % day
    else:
        why = "官方一般交易成交量 %s 未取得" % day
    ff_path = os.path.join(DATA, "intraday", day, "flow_final.json")
    ff = json.load(open(ff_path, encoding="utf-8"))["stocks"] if os.path.exists(ff_path) else {}
    out = {}
    for r in res["rows"]:
        if r["act"] is None:
            continue
        if reg is None:
            out[r["sub"]] = (None, False, why)
            continue
        bad = [c for c in r["act_codes"] if c not in reg or abs(res["stock_af"][c]["tot"] - reg[c]) > 1]
        if bad:
            mb = reg.get("_basket") or {}
            note = ("；當天有鉅額股票組合 %d 籃、共 %.0f 張，個股明細未取得，官方量可能還含組合交易" % (mb["n"], mb["shares"] / 1000)
                    if mb.get("n") and all(c in reg and reg[c] > res["stock_af"][c]["tot"] for c in bad) else "")
            out[r["sub"]] = (None, False, "逐筆總量與官方一般交易成交量不符：" + "、".join(
                "%s（逐筆 %.0f／官方 %s 張）" % (c, res["stock_af"][c]["tot"], ("%.0f" % reg[c]) if c in reg else "缺") for c in bad) + note)
            continue
        miss = [c for c in r["act_codes"] if c not in ff]
        if miss:
            out[r["sub"]] = (None, False, "另一份逐筆留底沒有 " + "、".join(miss))
            continue
        net2 = sum(ff[c]["net"] for c in r["act_codes"])
        ok = np.sign(net2) == np.sign(r["act"]["net"])
        out[r["sub"]] = (net2, bool(ok), "" if ok else "兩份逐筆方向相反（L2 %+.2f 億、留底 %+.2f 億）" % (r["act"]["net"], net2))
    return out


# ───────────────────────── 輸出（預覽頁與正式網站共用） ─────────────────────────
def build_day(day, D, fetch=False):
    """compute()＋兩個核對 → 頁面要的資料；核對沒過的數字不放（只留原因）。預覽頁、正式 JSON 都呼叫這一段。"""
    res = compute(day, D)
    vt = verify_trail(res, D, fetch=fetch)
    va = verify_active(res, D, fetch=fetch)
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


def write_json(out, ndays=5):
    """正式版：最近 ndays 個交易日（新→舊）寫成 docs/data/flow_two.json。每班重新核對（官方日資料缺的先抓），通過才有數字。"""
    import datetime as dt
    D = load_daily()
    days = D["dates"][-ndays:][::-1]
    write_snapshot()
    data = [build_day(d, D, fetch=True) for d in days]
    # 名單對帳：最新一天算進去的檔數要等於名單檔數；少的列出代號。對得上才給 match（維運牆 contracts.json expects 沒看到它就亮燈）
    sm, have = sector_map(), {m["c"] for r in data[0]["rows"] for m in r["mem"]}
    lost = [c + " " + n for c, n, *_ in sm if c not in have]
    lst = {"n": len(sm), "used": len(have), "src": os.path.basename(sector_path()), "lost": lost}
    if not lost and sector_path() != SNAP:
        lst["match"] = "%d＝%d" % (len(have), len(sm))
    print("  名單 %d 檔，算進 %d 檔%s" % (len(sm), len(have), "；漏 " + "、".join(lost) if lost else ""), flush=True)
    made = dt.datetime.now(dt.timezone(dt.timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    tmp = out + ".tmp"
    json.dump({"made": made, "list": lst, "verify": {"stk": {"list.match": lost or ([] if "match" in lst else ["用的是快照、不是名單正本"])}}, "days": data}, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, out)
    for d in data:
        print(d["day"], d["stat"], flush=True)
    print("寫出", out, "%.0f KB" % (os.path.getsize(out) / 1024), flush=True)


def main(argv):
    global SECTOR
    if "--sector" in argv:
        k = argv.index("--sector")
        SECTOR = argv[k + 1]
        argv = argv[:k] + argv[k + 2:]
    if "--json" in argv:
        k = argv.index("--json")
        nd = int(argv[argv.index("--days") + 1]) if "--days" in argv else 5
        write_json(argv[k + 1], nd)
        return
    fetch = "--fetch" in argv
    days = [a for a in argv if not a.startswith("--")] or [load_daily()["dates"][-1]]
    D = load_daily()
    for day in days:
        res = compute(day, D)
        vt = verify_trail(res, D, fetch=fetch)
        va = verify_active(res, D, fetch=fetch)
        print("== %s 名單 %d 檔，基準 %s～%s" % (day, res["n_uni"], res["base_from"], res["base_to"]))
        for r in res["rows"]:
            if len(r["codes"]) < 2:
                continue
            a = r["act"]
            print("%-14s H8b %+6.2f %s | 主動 %s %s" % (
                r["sub"], r["h8b"], "✓" if vt.get(r["sub"], (0, 0))[1] else "✗",
                ("%+.2f億(%+.0f%%)" % (a["net"], a["ratio"] * 100)) if a else "資料不足(%d/%d)" % tuple(r["act_cov"][:2]),
                ("✓" if va[r["sub"]][1] else "✗ " + va[r["sub"]][2]) if r["sub"] in va else ""))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main(sys.argv[1:])
