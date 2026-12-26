# -*- coding: utf-8 -*-
"""pub_log.py ── 公開 repo 的執行紀錄誰都看得到：用戶代號、訂閱、策略狀態不印原文（12-26 Evans：「刪紀錄並改流程」）

tag(代號)   → 「用戶-a1b2c3」：用管理金鑰打散，同一個代號每次相同、能前後比對，外人對不回原本的代號。
subs(訂閱)  → 「全部」「26 支（a1b2c3）」：只有支數與打散碼；兩人碼相同＝訂閱相同。
strat(策略) → 「上架 26 支（a1b2c3）、下架 14 支」。
要看原文：開中繼管理頁（console），不要改回直接印。
"""
import hashlib
import hmac
import json
import os


def _h(s):
    k = os.environ.get("RELAY_ADMIN_TOKEN") or ""
    if not k:
        raise SystemExit("✗ 沒有 RELAY_ADMIN_TOKEN，不印任何明細")
    return hmac.new(k.encode(), str(s).encode(), hashlib.sha256).hexdigest()[:6]


def tag(i):
    return "用戶-" + _h("u|" + str(i))


def subs(s):
    if isinstance(s, (list, tuple, set)):
        s = ",".join(s)
    L = sorted({x.strip() for x in str(s or "").replace("，", ",").split(",") if x.strip()})
    if not L:
        return "（空）"
    if "**" in L:
        return "全部含下架"
    if "*" in L:
        return "全部"
    return "%d 支（%s）" % (len(L), _h("s|" + ",".join(L)))


def strat(xs):
    up = sorted(x["code"] for x in xs if x.get("listed"))
    return "上架 %d 支（%s）、下架 %d 支、暫停 %d 支" % (len(up), _h("s|" + ",".join(up)), len(xs) - len(up), sum(bool(x.get("paused")) for x in xs))


def inputs():
    """手動執行填的欄位從事件檔讀，不放 env（env 會整段印在紀錄開頭）。"""
    try:
        return json.load(open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8")).get("inputs") or {}
    except (KeyError, OSError, ValueError):
        return {}
