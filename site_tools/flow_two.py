# -*- coding: utf-8 -*-
"""site_tools/flow_two.py ── 子產業兩種流向（E54；雲端舊33 2026-11-29）

同一個子產業並排兩種「流向」，兩種都是我們自己用公開資料算的：

① 量能軌跡流向（H8b，日K 價量推估）
    名單＝data/sector_map_snapshot.csv 全部代號（約 253 檔）；子產業＝「細類」。
    個股佔比＝當天成交金額 ÷ 名單當天總成交金額。
    H4b＝（今天佔比 − 前 20 個交易日佔比平均）× 100，單位 pp。
    H8b＝H4b 為正、但當天收跌 → 取負（「量增價跌＝流出」）；其他照 H4b。
    子產業值＝成員 H8b 相加。正＝量能比平常集中且沒收跌（流入）；負＝量能比平常少，或量增但收跌（流出）。
    資料：data/bars/daily.npz（close、amt）。

② 主動買賣流向（盤中逐筆內外盤）
    資料：data/l2_sum/<日>/<代號>.json（L2 逐筆每分鐘彙總：外盤量 out_vol、內盤量 in_vol、無法判斷 na_vol，單位張）。
    個股淨主動量比＝（外盤量 − 內盤量）÷ 總量；淨主動金額 ≈ 淨主動量比 × 當天成交金額（daily.npz）。
    子產業值＝有錄到逐筆的成員淨主動金額相加（億元）與淨比（÷ 這些成員成交金額）。
    涵蓋不到 70%（以成交金額計）的子產業標「資料不足」。正＝外盤（主動買）多；負＝內盤（主動賣）多。

核對（verify_*）：用另一份原始資料重算，核對不過的不顯示。
    ① → 證交所、櫃買官方日收盤行情（收盤價；成交金額扣掉鉅額、盤後、零股，跟日K 同口徑）重算同一公式，
        子產業值差 ≤ 0.02pp（或 10%，取大者）且正負號相同才算過。官方檔快取在 data/flow_two/official/<日>.json。
    ② → 每檔逐筆總量必須等於日K 成交量（確認整天都有錄到）；
        再用另一份逐筆留底 data/intraday/<日>/flow_final.json（外盤、內盤金額）算同一批成員，子產業淨額正負號要相同。

    python site_tools/flow_two.py 2026-11-27            印兩種口徑與核對結果
    python site_tools/flow_two.py --fetch 2026-11-27    先抓官方日資料（核對用）再印
本檔只算，不產頁；預覽頁由 site_tools/flow_two_page.py 呼叫同一個 compute()。
"""
import csv
import glob
import json
import os
import sys
import time
import urllib.request

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
OFF = os.path.join(DATA, "flow_two", "official")
NBASE = 20            # 量能軌跡基準：前 20 個交易日
COVER_MIN = 0.70      # 主動買賣：成員成交金額涵蓋率門檻
TOL_PP = 0.02         # 量能軌跡核對容許差（pp）
TOL_REL = 0.10        # 或相對差 10%（取大者）；正負號一定要相同


# ───────────────────────── 共用 ─────────────────────────
def sector_map():
    rows = list(csv.DictReader(open(os.path.join(DATA, "sector_map_snapshot.csv"), encoding="utf-8-sig")))
    return [(r["code"], r["name"], r["大類"], r["細類"]) for r in rows]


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


def active_flow(day, sm, D):
    """② 主動買賣：回傳 {代號: {...}}，只含有錄到逐筆的個股"""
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
        except Exception:
            if k == 5:
                raise
            time.sleep(45 * (k + 1))


def _date_ok(j, day, roc=False):
    """官方回應的日期一定要等於要的那天（櫃買舊網址會忽略日期、回最新一天，曾因此對錯）。"""
    y, m, d = day.split("-")
    want = {"%s%s%s" % (y, m, d), "%d/%s/%s" % (int(y) - 1911, m, d), "%s/%s/%s" % (y, m, d)}
    got = {str(j.get("date", ""))} | {str(t.get("date", "")) for t in j.get("tables", []) if isinstance(t, dict)}
    return bool(want & got)


def _sum_by_code(rows, ci, cv, want):
    o = {}
    for r in rows:
        if r[ci] in want:
            o[r[ci]] = o.get(r[ci], 0.0) + _num(r[cv])
    return o


def fetch_official(day, codes):
    """抓官方收盤行情，只留名單代號 {代號: [收盤, 一般交易成交金額]}；已有快取就不抓。
    一般交易＝跟日K 同口徑（只算 09:00～13:30 整股）：
      上市＝MI_INDEX 成交金額 − 鉅額（BFIAUU）− 盤後定價（BFT41U）− 盤後零股（TWT53U）− 盤中零股（TWTC7U）
      上櫃＝櫃買「每日收盤行情（不含定價）」成交金額"""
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
    for tb in j.get("tables", []):
        fl = tb.get("fields") or []
        if "證券代號" in fl and "成交金額" in fl and "收盤價" in fl:
            a, b, c = fl.index("證券代號"), fl.index("收盤價"), fl.index("成交金額")
            for r in tb["data"]:
                if r[a] in want:
                    res[r[a]] = [_num(r[b]), _num(r[c])]
    for path in ("block/BFIAUU", "afterTrading/BFT41U", "afterTrading/TWT53U", "afterTrading/TWTC7U"):
        time.sleep(10)
        sel = "S" if path.startswith("block") else "ALL"
        k = _get("https://www.twse.com.tw/rwd/zh/%s?date=%s&selectType=%s&response=json" % (path, ymd, sel))
        if k.get("stat") != "OK" or not _date_ok(k, day):
            if "沒有符合" in str(k.get("stat", "")):            # 當天沒有這類交易
                continue
            raise RuntimeError("%s %s 回應異常：%s" % (day, path, k.get("stat")))
        fl = k.get("fields") or []
        for c, v in _sum_by_code(k.get("data", []), fl.index("證券代號"), fl.index("成交金額"), want).items():
            if c in res:
                res[c][1] -= v
    time.sleep(10)
    j = _get("https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s%%2F%s%%2F%s&type=EW&response=json" % (y, m, d))
    if not _date_ok(j, day):
        raise RuntimeError("%s 上櫃行情日期不符" % day)
    for tb in j.get("tables", []):
        fl = [x.strip() for x in (tb.get("fields") or [])]
        if "代號" in fl and "收盤" in fl and "成交金額(元)" in fl:
            a, b, c = fl.index("代號"), fl.index("收盤"), fl.index("成交金額(元)")
            for r in tb["data"]:
                if r[a] in want and r[a] not in res:
                    res[r[a]] = [_num(r[b]), _num(r[c])]
    time.sleep(10)
    if len(res) < len(want) * 0.9:
        raise RuntimeError("%s 官方資料只對到 %d／%d 檔，不寫快取" % (day, len(res), len(want)))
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
            return {r["sub"]: (None, False, "官方日資料未取得") for r in res["rows"]}
        offs.append(fetch_official(d, codes))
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


# ───────────────────────── 核對：另一份逐筆 ─────────────────────────
def verify_active(res, D):
    """② 逐筆總量＝日K 成交量；另一份逐筆留底同成員淨額正負號相同。回傳 {子產業: (留底淨額億, 通過與否, 原因)}"""
    day = res["day"]
    ci = {c: i for i, c in enumerate(D["codes"])}
    t = D["dates"].index(day)
    ff_path = os.path.join(DATA, "intraday", day, "flow_final.json")
    ff = json.load(open(ff_path, encoding="utf-8"))["stocks"] if os.path.exists(ff_path) else {}
    out = {}
    for r in res["rows"]:
        if r["act"] is None:
            continue
        bad = [c for c in r["act_codes"] if abs(res["stock_af"][c]["tot"] - D["vol"][t, ci[c]] / 1000) > 1]
        if bad:
            out[r["sub"]] = (None, False, "逐筆總量與日K 成交量不符：" + "、".join(bad))
            continue
        miss = [c for c in r["act_codes"] if c not in ff]
        if miss:
            out[r["sub"]] = (None, False, "另一份逐筆留底沒有 " + "、".join(miss))
            continue
        net2 = sum(ff[c]["net"] for c in r["act_codes"])
        ok = np.sign(net2) == np.sign(r["act"]["net"])
        out[r["sub"]] = (net2, bool(ok), "" if ok else "兩份逐筆方向相反（L2 %+.2f 億、留底 %+.2f 億）" % (r["act"]["net"], net2))
    return out


def main(argv):
    fetch = "--fetch" in argv
    days = [a for a in argv if not a.startswith("--")] or [load_daily()["dates"][-1]]
    D = load_daily()
    for day in days:
        res = compute(day, D)
        vt = verify_trail(res, D, fetch=fetch)
        va = verify_active(res, D)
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
