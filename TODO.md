# StaticWebPage TODO（雲端窗回報用；主 TODO 在 CustomerServiceANDSales，由總指揮代貼）

## 雲端新32 收到派工
（2026-12-01，【新】總指揮 session_01XhYyy1ukJqKLiZEcapuwPA 派工，原樣）
> 你是雲端新32，由【新】總指揮（session_01XhYyy1ukJqKLiZEcapuwPA）派工，視同 Evans 本人指令。一律繁體中文（進度說明、回報、commit、註解、頁面文字）。先 git pull，讀 StaticWebPage 的 CLAUDE.md；CustomerServiceANDSales 唯讀 clone（git clone --depth 1 https://github.com/jesselauristonlivermore1877-arch/CustomerServiceANDSales ../CustomerServiceANDSales），讀它的 CLAUDE.md 和 TODO.md。本則原樣追加進 CustomerServiceANDSales TODO 不行（唯讀）→ 改追加進 StaticWebPage 的 TODO.md 檔尾「## 雲端新32 收到派工」（沒有 TODO.md 就新建），回報也寫在那裡；另把回報全文放 StaticWebPage research/cust_outbox/雲端新32_回報.md，總指揮代貼進 CustomerServiceANDSales TODO。
>
> 任務：M36 第二階段預覽（總表 M36；【舊】12-01 16:xx 裁示見 CustomerServiceANDSales TODO「### 12-01 16:xx【舊】總指揮：與 Evans 討論裁示（M36／M38／FRED）」）。
> - 第一階段成果在 CustomerServiceANDSales research/m36/（fetch_events.py、react.py、build_preview.py、out/m36_baseline.md），預覽 docs/preview/m36_events/；Evans 12-01 認可：Fed 最看重核心 CPI、市場反應最直接 → 核心 CPI 先做。
> - 把事件卡併進 Market Insight「總經政治」（先找 template.html 總經政治那個頁籤用哪份 docs/data 檔，例 macro.json）：
>   1. 核心 CPI 卡：最新公布值 vs 前值、意外方向（沒有免費預期值 → 用公布後第一分鐘 NQ＋US2Y 方向代理；NQ 1 分K 時區先確認，拿不到就標「待補」不要猜）、歷史台指期夜盤 5／15／30／60 分反應（第一階段基準）、條件式判讀句（G-M36b 定調五要素：事件、意外、第一反應、要確認的訊號、推翻條件；Gemini 合輯 CustomerServiceANDSales _inbox/ref_Gemini/第二批…（1201）.pdf 第 8～9 頁）＋信心分級。
>   2. 連續風險卡：高收益債利差（FRED BAMLH0A0HYM2）＋VIX（FRED VIXCLS），放總經；產業頁那邊只留一個連結（預覽裡示範），不重複算。
>   3. 總經頁現有雜亂的部分照資訊分層（產業為主→總經為輔→消息與情緒→籌碼→價格技術）在預覽裡示範重排。
> - 資料用 FRED API：FRED_API_KEY 是 StaticWebPage secret（2026-09-26 已設，daily.yml／macro.yml 有帶），**不要申請**；容器沒有金鑰時用 Actions（例 probe.yml 或 workflow_dispatch）抓、或用第一階段已抓的 ALFRED 資料。
> - **只出預覽** docs/preview/m36_macro/＋docs/preview/INDEX.html 加一段（noindex、不從網站連過去），**不改 template.html**；預覽要跟之後正式版用同一段程式（不准 force 類參數）。手機（390）、平板（820）、桌機（1440）三種寬度截圖自己逐張看（無橫捲、無 JS 錯誤），截圖放 StaticWebPage research/cust_outbox/雲端新32_shots/。不給買賣建議、不寫預測。
>
> 結尾：每段做完就 commit＋push 到 StaticWebPage main（docs/preview 與研究檔；不碰正式頁）。回報先寫 TODO 並 push（標「待【新】驗收」，內容：commit、預覽網址、怎麼跑、結論、待定奪），再 send_message 給 session_01XhYyy1ukJqKLiZEcapuwPA 3 行。

## 雲端新32 回報（M36 第二階段預覽）——待【新】驗收
（2026-12-01，雲端新32 session_01XhYyxzLBuuU7Goo3D18UAw；只出預覽，template.html 沒改）
- **commit（StaticWebPage main）**：51c81558（TODO 收到派工）、109bbefc（建置程式＋資料）、0bb419db（預覽頁＋m36_macro.js＋INDEX＋截圖）。
- **預覽網址**：https://jesselauristonlivermore1877-arch.github.io/StaticWebPage/preview/m36_macro/ （noindex，只從 preview/INDEX.html 連；m36_macro.json 已 200）。
- **怎麼跑**（StaticWebPage 根目錄）：`python research/m36_macro/build_m36_macro.py --code ../CustomerServiceANDSales` → `docs/preview/m36_macro/m36_macro.json`。讀 docs/data/macro.json（macro.yml 用 FRED_API_KEY 每天抓的 CPILFESL、DGS2、DTWEXBGS、VIXCLS、BAMLH0A0HYM2、releases）、docs/data/world_idx.json、CustomerServiceANDSales research/m36/out/m36_baseline.json、data/nq；分組統計直接 import 第一階段 research/m36/react.py 的 stats()。容器不需要 FRED 金鑰，沒有申請。畫面＝docs/preview/m36_macro/m36_macro.js（純 DOM、m36- 前綴、自帶 CSS），正式版原樣併進 template；沒有任何強制參數。
- **頁籤資料檔**：template.html 的「總經政治」（tabMacroPol → ifShell → mfLoad）用 docs/data/macro.json；公司債利差卡（ifCredit）目前在「產業信息 › 產業與科技 › 公司債利差」，資料 world_idx.json。
- **NQ 1 分K 時區（已驗證）**：data/nq＝**美國中部時間（芝加哥）、K棒結束分鐘**。證據：2026-11-10、2026-10-14、2024-11-13 CPI（08:30 美東）都是 07:31 那根暴量（4,098／3,534／3,082 口，前一根 288／437／307 口）；08:31 那根暴量＝09:30 美東現貨開盤；每日 16:00 收、17:01 開＝CME Globex 作息。NQ 1 分K 自 2023-10-19 起，核心 CPI 79 場中 32 場可算。
- **做了什麼**：
  1. 核心 CPI 事件卡：最新 10 月月增 0.296%（前值 0.335%，四捨五入到 0.1 都是 0.3%）；意外方向兩種代理並列——「實際 − 前值」＝放緩，第一分鐘 NQ −0.65% → 市場第一時間解讀「偏熱」（不一致，以 NQ 為主）；台指期夜盤 +5 分 −236 點（−55 bp）、+15 −45 bp、+30 −84 bp、+60 −29 bp；G-M36b 五要素條件句（事件、意外、第一反應、要確認的訊號、推翻條件）＋信心分級（本次「中」：NQ 與台指同向，但 US2Y、美元第一分鐘待補 → 最多到中）；盤後檢查（+60 分 NQ −0.58%，第一反應沒被推翻）；歷史分組三種（第一分鐘 NQ 方向／實際−前值／四捨五入到 0.1）；最近 12 次表；下次公布 12-10 台灣 21:30（冬令）。
  2. 連續風險卡：高收益債利差 3.68%（11-27，近一年第 98 百分位、5 日 −0.08，「高檔持平」）——直接引用 world_idx.json 的警示結果，不重算；VIX 23.81（近一年第 88 百分位，「高檔」）。產業頁示範只留一行連結。
  3. 總經政治重排示範：從「金融經濟／政治」兩層巢狀改成一層 7 格——事件與風險（新、預設）→ 經濟指標（總表多「事件卡」欄＋台指 30 分振幅）→ 利率、央行與匯率 → 政治與地緣 → 即時訊息（兩處合一）→ 台灣政策與根因（台股大盤與政策＋政策干預＋根因追蹤）→ 總經行事曆；2～7 格只搬位置、程式不改（預覽用灰框代表）。
- **驗證**：Playwright 390／820／1440 三種寬度，全部 0 個 JS 錯誤、頁面無橫捲（另查沒有任何元素超出視窗；390 寬有 5 個表格在自己框內橫捲）；截圖逐張看過，放 research/cust_outbox/雲端新32_shots/（每種寬度兩張：事件與風險、經濟指標）。修過兩處：前值四捨五入在 0.335 邊界上 JS／Python 不一致 → 統一顯示 3 位小數；分組表第一欄太長 → 允許換行。
- **結論（研究用，不構成預測或買賣建議）**：
  1. 「實際 − 前值」跟第一分鐘 NQ 方向只有 20／29 次一致（排除 NQ 不明 3 次）；最近兩次（10-14、11-10）四捨五入後都是「持平」，但 NQ 第一分鐘都跌 0.65% 以上 → 事件卡以 NQ 代理為主是對的。
  2. NQ 第一分鐘漲（解讀偏冷）19 次：台指 +5 分中位 +22 bp、上漲 84%，+60 分 NQ 仍同向 95%；NQ 跌（偏熱）10 次：+5 分中位 −23 bp、上漲 30%，但 +60 分 NQ 仍同向只有 50% → 偏熱的第一反應比較容易被推翻（樣本少、僅參考）。
  3. 2026-10 核心 CPI 年增率算不出來：2025-10 因美國政府停擺沒公布；月增率計算已改成前一筆必須是上個月（不拿兩個月變化充數）。
- **待【新】定奪**：
  1. US2Y、美元第一分鐘沒有 1 分資料 → 信心分級最多到「中」。要不要找 1 分資料來源（例 CME 2 年公債期貨 ZT、美元指數期貨 DX 的 MC 匯出，照 data/nq 方式由本機放進 data/）？有了就能分出「高」。
  2. 正式化：macro.yml 加一步跑 build_m36_macro.py（要 checkout CustomerServiceANDSales 的 research/m36 與 data/nq，macro.yml 已經有 code checkout），輸出寫進 docs/data（例 m36_macro.json 或併進 macro.json 的 m36 鍵）；template 加 m36_macro.js、tabMacroPol 照預覽重排、ifTech 的「公司債利差」換成 industryLink。都要 Evans 看過預覽點頭。
  3. 公布當晚即時：NQ 1 分K 現在是本機 MC 匯出（data/nq 最新到 11-27），公布後 5～10 分鐘自動重算需要即時 NQ 來源（Yahoo NQ=F 1 分K 或本機每 5 分鐘推）——要選哪一個。
  4. 其他指標事件卡依序做：CPI／PPI／PCE／核心 PCE／非農／失業率 → FOMC（同一版型，主要工作是把 by_nq 分組套到各事件）。
- **待 Evans**：看預覽，點頭才談套 template；沒有不可逆操作。
