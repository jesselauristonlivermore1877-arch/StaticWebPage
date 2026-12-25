#!/usr/bin/env bash
# merge_after_daily.sh ── 回補類 workflow 的「併檔＋推送」，不佔每日戰情更新的排隊位（E205-16，2026-12-25）
#
# 為什麼：GitHub 一個 concurrency 佇列只留 1 個等待中。回補的併檔步驟排進 daily-build，就把等待中的 daily 擠掉。
#   12-18～12-25 daily 被取消 24 次：內部人 12 次、個股補充資料 9 次。
# 作法：不排 daily-build，改成
#   ① 等所有還沒結束的 daily（跑著的、排隊的）跑完 → ② 換成最新 main、併檔、推送
#   ③ 推完再看：有沒有「推之前就派出、現在還沒結束」的 daily。它的底稿沒有這次的資料，推送時又用 -X theirs，會把資料蓋回去
#      → 等它結束，檔案真的變了就重併一次（最多 3 輪）。
#
# 用法（在 StaticWebPage 根目錄；要 GH_TOKEN 與 actions: read）：
#   bash site_tools/merge_after_daily.sh "commit 訊息（不含時間）" "併檔指令" 檔案或資料夾…
set -uo pipefail
MSG=$1; CMD=$2; shift 2; FILES=("$@")
NAP=${NAP:-30}; TRIES=${TRIES:-110}                     # 每輪最多等 55 分鐘（測試會改小）

# 還沒結束的 daily 有幾班；$1 有給＝只算在那個時間以前派出的。查不到印 ?
busy() {
  gh api "repos/$GITHUB_REPOSITORY/actions/workflows/daily.yml/runs?per_page=20" \
    --jq "[.workflow_runs[] | select(.status != \"completed\" and .created_at <= \"${1:-9999}\")] | length" 2>/dev/null || echo "?"
}
wait_daily() {
  local i n
  for i in $(seq 1 "$TRIES"); do
    n=$(busy "${1:-}")
    [ "$n" = "0" ] && return 0
    echo "每日戰情更新還有 ${n} 班沒結束，${NAP} 秒後再看（$i／$TRIES）"; sleep "$NAP"
  done
  echo "::warning::等太久，每日戰情更新還沒結束（或查不到），照樣併檔"
}
# 換成最新 main → 併檔 → commit。回 0＝有新 commit、3＝沒有變化、1＝失敗
redo() {
  git rebase --abort 2>/dev/null || true
  git fetch -q origin main && git reset -q --hard origin/main || return 1
  bash -c "$CMD" || return 1
  git add -- "${FILES[@]}" || return 1
  git diff --staged --quiet && return 3
  git commit -qm "$MSG $(TZ=Asia/Taipei date '+%F %H:%M')" || return 1
}

main() {                                               # 包成函式：整段先讀進來，中途 git reset 換掉這支檔也不影響
  git config user.name  "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  for round in 1 2 3; do
    [ "$round" = 1 ] && wait_daily
    ok=0
    for i in 1 2 3 4; do
      redo; rc=$?
      [ "$rc" = 3 ] && { echo "沒有變化，不提交。"; exit 0; }
      [ "$rc" = 0 ] || { echo "::error::併檔失敗"; exit 1; }
      git push -q origin HEAD:main && { ok=1; break; }      # 被別班搶先 → 換最新 main 重併再推
      echo "推送第 $i 次沒成功，重併再推"; sleep $((i * NAP / 3))
    done
    [ "$ok" = 1 ] || { echo "::error::推不上 main"; exit 1; }
    at=$(date -u +%Y-%m-%dT%H:%M:%SZ); mine=$(git rev-parse HEAD)
    echo "✓ 第 $round 輪推上 main：$(git log -1 --format='%h %s')"
    [ "$(busy "$at")" = "0" ] && exit 0
    echo "有每日戰情更新是在這次推送前派出的，等它結束再確認資料沒有被蓋回去"
    wait_daily "$at"
    git fetch -q origin main || exit 1
    git diff --quiet "$mine" origin/main -- "${FILES[@]}" && { echo "✓ 資料沒有被動到"; exit 0; }
    echo "檔案變了，用最新 main 重併"
  done
  echo "::warning::重併 3 輪後仍有每日戰情更新在跑；沒補到的，下一輪回補會再抓"
}
main; exit $?
