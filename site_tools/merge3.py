# -*- coding: utf-8 -*-
"""merge3.py ── 三方合併：把「這一班改了什麼」套到最新的檔上（E232，2026-12-27）

給不能重跑的回補用（重跑要再連網抓一次）。由 push_retry.sh 呼叫：
    python3 site_tools/merge3.py <這班開始時的檔> <這班改完的檔> <最新 main 的根目錄>
只套這一班真的有動到的格子，其他一律用最新 main 的：
  .npz   日期 × 代號 的表（dates、codes 兩軸）；新的日子、新的代號都會補進去，日期由舊到新
  .json  一層一層比對，有改的鍵才寫
  其他   一方沒動就用另一方；兩邊都動：這班是「接在檔尾」就把那段接上去，不是就報錯
兩班改到同一格：以這一班為準（較晚推的），並印出有幾格。看不懂的格式直接報錯，不猜。
"""
import json
import os
import sys
import zipfile

import numpy as np

MISSING = object()


def _npz(p):
    with np.load(p, allow_pickle=False) as z:
        return {k: z[k] for k in z.files}


def _blank(shape, dtype):
    return np.full(shape, np.nan if dtype.kind == "f" else ("" if dtype.kind in "US" else 0), dtype=dtype)


def _ne(a, b):
    d = a != b
    return d & ~(np.isnan(a) & np.isnan(b)) if a.dtype.kind == "f" and b.dtype.kind == "f" else d


def _on(z, k, dates, codes):
    """把 z[k] 攤到新的 日期 × 代號 軸；回 (值, 這格原本在不在)。"""
    a = z[k]
    di = {d: i for i, d in enumerate(z["dates"].tolist())}
    ci = {c: i for i, c in enumerate(z["codes"].tolist())}
    axes = [(dates, di), (codes, ci)] if a.ndim == 2 else [(codes, ci)]
    if a.shape != tuple(len(ix) for _, ix in axes):
        raise ValueError("%s 的形狀 %s 不是 日期×代號，不會合" % (k, a.shape))
    to = [np.array([i for i, x in enumerate(ax) if x in ix], int) for ax, ix in axes]
    fr = [np.array([ix[x] for x in ax if x in ix], int) for ax, ix in axes]
    out, has = _blank([len(ax) for ax, _ in axes], a.dtype), np.zeros([len(ax) for ax, _ in axes], bool)
    out[np.ix_(*to)] = a[np.ix_(*fr)]
    has[np.ix_(*to)] = True
    return out, has


def merge_npz(b, m, t, out):
    B, M, T = _npz(b), _npz(m), _npz(t)
    if not (set(B) == set(M) == set(T)) or "dates" not in T or "codes" not in T:
        raise ValueError("npz 欄位對不上：%s／%s／%s" % (sorted(B), sorted(M), sorted(T)))
    dates = sorted(set(T["dates"].tolist()) | set(M["dates"].tolist()))
    codes = T["codes"].tolist()
    codes += [c for c in M["codes"].tolist() if c not in set(codes)]       # 新代號接在後面，原本的順序不動
    R, clash = {}, 0
    for k in T:
        if k in ("dates", "codes"):
            R[k] = np.array(dates if k == "dates" else codes, dtype=np.promote_types(T[k].dtype, M[k].dtype))
            continue
        (vb, hb), (vm, hm), (vt, ht) = (_on(z, k, dates, codes) for z in (B, M, T))
        mine = hm & (~hb | _ne(vb, vm))
        # 這班新增的一整天／一整檔裡的空格不算「改」，不能拿空值蓋掉別班的數字
        blank = np.isnan(vm) if vm.dtype.kind == "f" else (vm == _blank((), vm.dtype))
        mine &= hb | ~blank | ~ht
        clash += int((mine & ht & (~hb | _ne(vb, vt)) & _ne(vm, vt) & ~(~hb & _isblank(vt))).sum())
        vt = vt.astype(np.promote_types(vt.dtype, vm.dtype))
        vt[mine] = vm[mine]
        R[k] = vt
    tmp = out + ".tmp.npz"
    with zipfile.ZipFile(t) as z:                                          # 原本有沒有壓縮就照原本（正式庫不壓縮，雷區 105）
        packed = any(i.compress_type for i in z.infolist())
    (np.savez_compressed if packed else np.savez)(tmp, **R)
    os.replace(tmp, out)
    return clash


def _isblank(a):
    return np.isnan(a) if a.dtype.kind == "f" else a == _blank((), a.dtype)


def merge_obj(b, m, t):
    """回 (合併結果, 撞到幾格)。"""
    if m == b or m == t:
        return t, 0
    if t == b:
        return m, 0
    if isinstance(m, dict) and isinstance(t, dict):
        b = b if isinstance(b, dict) else {}
        out, n = dict(t), 0
        for k in list(m) + [k for k in b if k not in m]:
            v, c = merge_obj(b.get(k, MISSING), m.get(k, MISSING), t.get(k, MISSING))
            n += c
            if v is MISSING:
                out.pop(k, None)
            else:
                out[k] = v
        if list(m) == sorted(m) and list(t) == sorted(t):
            out = dict(sorted(out.items()))
        return out, n
    return m, 1


def merge_json(b, m, t, out):
    raw = open(t, encoding="utf-8").read()
    B = json.load(open(b, encoding="utf-8")) if os.path.exists(b) else MISSING
    R, n = merge_obj(B, json.load(open(m, encoding="utf-8")), json.loads(raw))
    fmt = {"indent": 1} if raw.startswith(("{\n", "[\n")) else {"separators": (",", ":")}
    with open(out + ".tmp", "w", encoding="utf-8") as f:
        json.dump(R, f, ensure_ascii=False, **fmt)
    os.replace(out + ".tmp", out)
    return n


def merge_file(b, m, t):
    rd = lambda p: open(p, "rb").read() if os.path.exists(p) else None
    B, M, T = rd(b), rd(m), rd(t)
    if M == T or M == B:
        return 0
    if T == B or T is None:
        if M is None:
            os.remove(t)
            return 0
        os.makedirs(os.path.dirname(t) or ".", exist_ok=True)
        open(t, "wb").write(M)
        return 0
    if M is None:
        raise ValueError("這班刪掉、別班有改，不會合")
    if t.endswith(".npz") and B is not None:
        return merge_npz(b, m, t, t)
    if t.endswith(".json"):
        return merge_json(b, m, t, t)
    if M.startswith(B or b"") and B:
        open(t, "ab").write(M[len(B):])
        return 0
    raise ValueError("兩邊都改了，這種檔不會合")


def main(base, mine, root):
    names = sorted({os.path.relpath(os.path.join(d, f), top) for top in (base, mine) for d, _, fs in os.walk(top) for f in fs})
    for n in names:
        try:
            c = merge_file(os.path.join(base, n), os.path.join(mine, n), os.path.join(root, n))
        except Exception as e:
            print("✗ %s 合併失敗：%s: %s" % (n, type(e).__name__, e), flush=True)
            return 1
        print("✓ %s 三方合併%s" % (n, "（%d 格兩班都改過，以這班為準）" % c if c else ""), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:4]))
