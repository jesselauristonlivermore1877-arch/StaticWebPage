#!/usr/bin/env bash
# push_retry.sh ── 回補類 workflow 的「提交＋推送」：撞到別班先推，就換最新 main 重新合併再推（E232，2026-12-27）
#
# 為什麼：原本只有「git pull --rebase、git push」各一次，兩班同時推就整班失敗、抓好的資料全丟。
#   而且 .npz 與單行 JSON 兩邊都改時 git 自己合不起來，光重推沒有用 → 要用回補程式在最新的檔上重併。
# 作法：第一次照常提交，之後最多推 5 次（中間等 10、20、30、40 秒）。每次都先看最新 main：
#   main 沒動 → 直接推；別班改的是別的檔 → rebase 再推；
#   別班改了同一批檔 → 換成最新 main，跑「重併指令」把這一班的資料併進去再推（兩邊都在，不互相蓋掉）。
# 5 次都沒成功、或重併失敗 → 印 ::error::、結束碼 1，不假裝成功。
#
# 用法（在 StaticWebPage 根目錄）：bash site_tools/push_retry.sh "commit 訊息" "重併指令" 檔案或資料夾…
#   重併指令在最新 main 上跑，要能重複跑、只補空格。沒辦法重跑的（要重新連網抓）用：
#     python3 site_tools/merge3.py "$BASE_DIR" "$MINE_DIR" .
#   BASE_DIR＝這班開始時的檔、MINE_DIR＝這班改完的檔（只放這班動到的），本腳本準備好。
#   ONLY=資料夾/ → 推之前再確認這個 commit 沒有動到那個資料夾以外的檔（preview_data 用）。
set -uo pipefail

main() {                                    # 包成函式：整段先讀進來，中途 git reset 換掉這支檔也不影響
  local msg=$1 cmd=$2; shift 2
  local files=("$@") nap=${NAP:-10} max=5 i f base mine bad
  git config user.name  "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git add -- "${files[@]}" || { echo "::error::git add 失敗"; return 1; }
  if git diff --staged --quiet; then echo "沒有變化，不提交。"; return 0; fi
  base=$(git rev-parse HEAD) || return 1
  git commit -qm "$msg" || { echo "::error::提交失敗"; return 1; }
  mine=$(git rev-parse HEAD)

  BASE_DIR=$(mktemp -d); MINE_DIR=$(mktemp -d); export BASE_DIR MINE_DIR
  while IFS= read -r -d '' f; do
    mkdir -p "$BASE_DIR/$(dirname "$f")" "$MINE_DIR/$(dirname "$f")"
    git show "$base:$f" > "$BASE_DIR/$f" 2>/dev/null || rm -f "$BASE_DIR/$f"
    git show "$mine:$f" > "$MINE_DIR/$f" 2>/dev/null || rm -f "$MINE_DIR/$f"
  done < <(git diff --name-only --no-renames -z "$base" "$mine")

  for i in $(seq 1 $max); do
    if one_try; then echo "✓ 第 $i 次推上 main：$(git log -1 --format='%h %s')"; return 0
    else
      case $? in
        2) return 1 ;;                                       # 重推也沒用的錯，已印原因
        3) echo "最新 main 已經有這班的資料，不用再提交。"; return 0 ;;
      esac
    fi
    if [ "$i" -lt "$max" ]; then echo "第 $i 次沒推成，$((i * nap)) 秒後重新合併再推"; sleep $((i * nap)); fi
  done
  echo "::error::推了 $max 次都沒成功，這班的資料沒有上 main"
  return 1
}

# 推一次。0＝成功、1＝沒推成（可再試）、2＝重試也沒用、3＝不需要推
one_try() {
  git rebase --abort 2>/dev/null
  git fetch -q origin main || return 1
  git reset -q --hard "$mine" || return 2
  if [ "$(git rev-parse origin/main)" != "$base" ]; then
    if git diff --quiet "$base" origin/main -- "${files[@]}"; then
      echo "main 有別班的新提交（別的檔），接在後面"
      git rebase -q origin/main || { git rebase --abort 2>/dev/null; return 1; }
    else
      echo "別班也改了同一批檔，換最新 main 重新合併"
      git reset -q --hard origin/main || return 2
      bash -c "$cmd" || { echo "::error::重新合併失敗，不推"; return 2; }
      git add -- "${files[@]}" || return 2
      git diff --staged --quiet && return 3
      git commit -qm "$msg" || return 2
    fi
  fi
  if [ -n "${ONLY:-}" ]; then
    bad=$(git diff --name-only origin/main HEAD | grep -v "^$ONLY" || true)
    if [ -n "$bad" ]; then echo "::error::有 $ONLY 以外的差異，不推：$bad"; return 2; fi
  fi
  git push -q origin HEAD:main || return 1
}

main "$@"; exit $?
