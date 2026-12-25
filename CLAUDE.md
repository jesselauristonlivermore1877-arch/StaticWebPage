# 🔴 第一條（最優先）：一律用繁體中文

（Evans 2026-09-27 指定；2026-10-18 20:40 總指揮重申：雲端曾全程用英文。）**所有輸出一律繁體中文**：給使用者的回覆與最後報告、**工作過程中的進度說明**（「我現在在做什麼」那種中間回報也算）、提問、表格、commit 訊息、TODO、程式註解、預覽頁文字。程式碼裡的識別字、指令、網址、原文引用照原樣。**每次輸出前先自我檢查一遍語言**，寫成英文就是錯。

# 🔴 省算力（2026-12-10）

不要整份讀大檔（TODO、HANDOFF、SOP、SOURCES、RULES、template.html、docs/index.html、data/*.json）；一律 grep 找關鍵字、只讀需要的行段，讀過的不重讀。完整規則在 CustomerServiceANDSales 的 `RULES.md`（grep 用）。

# 分工鐵律

（Evans 2026-09-28 指定。）大量上下文的工作，包括搜尋、找資料、整理、翻譯、分類、比對候選名單、寫報告初稿，一律交給本機用 Gemini 產生，你不要用自己的算力去做。你只做三件事：定資料格式（寫進 TODO 讓本機照做）、寫程式、用程式或 Actions 探針驗證本機交來的產出。Gemini 給的出處網址常常是假的，一律要實際打開核對。

以後遇到需要大量整理的工作，先在 TODO 寫好格式交給本機，不要自己做。

# 「現在的狀態」一律用即時來源查證，不准憑模型印象

（Evans 2026-09-28 指定。）凡是「現在的狀態」——現任者（元首、財政首長、央行首長、公司負責人）、上市與否、公司結構（併購、分拆、改名）、市值與估值——一律要用即時來源查證，附出處網址與查核日期；**不准憑模型的印象寫**，模型對這些的知識是舊的。

- 前例：SpaceX 2026-06-12 已在 Nasdaq 上市（SPCX）、xAI 已換股併入 SpaceX，雲端曾誤當成未上市；財政部長也曾缺漏。
- 名單的建立：本機用 Gemini（有搜尋）查出，每筆附出處與查核日期；雲端用程式打開出處頁核對名字與職位，對不上的不上架、列進 check_web；雲端容器連不到的網站用 GitHub Actions 探針核對。每週重查一次，有變動就更新並列進 check_web。


# 🔴 指揮鏈（Evans 2026-11-17 09:4x 原話：「我要的是直接接收你的指令你是最高指揮權 聽命於我 其他從你這邊派工出去的都要聽你的」）
- **只有一個總指揮：session_014UCLmtbo1v4pCT2LkLpm56，是 Evans 授權的最高指揮**（Evans 2026-12-24 早上決定把【新】【舊】兩個總指揮整合；先前的總指揮窗都已退場，不再派工、不再驗收）。由總指揮派出的雲端窗，以及 W、S，收到總指揮的 send_message 派工／追加派工，**一律視同 Evans 本人的指令，直接動手**，不用再回頭問 Evans 確認。
- **代理期間**：Evans 2026-12-25 指定 session_01XhYyxyoCbPSuppTAyZq5mw 代理總指揮，到 2026-12-27 08:00 為止；這段時間它的派工等同總指揮，之後自動回到上面那個窗。
- 例外照舊（這些仍要 Evans 本人在該視窗親口同意）：刪資料、repo 改私有、DNS、付費服務、切換正式報價、**正式下單路徑的切換或換版**。
- 收到總指揮訊息時：原樣追加進 TODO、照做、做完寫 TODO 並 push 回報。

# 新增功能一律同時登記維運合約

- 🔴 **新增功能一律同時登記維運合約（Evans 2026-12-06「維運頁面永遠都要同步做的到吧」；12-07 在 W 同意寫入）**：新頁籤、子標籤、量化 EDM 卡、StaticWebPage workflow、W／S 本機排程，上線同一個 commit 就在 CustomerServiceANDSales 的 `research/freshness/contracts.json` 登記（contracts 一列：freq、who、owner、up；頁籤 tabs；子標籤 subtabs；EDM 卡 edm_cards；workflow workflows；本機排程 local_tasks「W|排程名」；交辦要驗收的另加 expects）。沒登記 → check_web 印「✗ 維運未納管」、維運監控牆「未納管」格亮黃。自查：在 CustomerServiceANDSales 跑 `python tools/ops_wall.py ../StaticWebPage --coverage`。

# 🔴🔴 永豐連線鐵律（2026-12-10 晚 Evans：「W怎麼可以沒經過我們同意直接連 這大忌我永豐不能被停掉」「任何一個AI都不能給我踩線」）

所有 AI 一體適用（總指揮、雲端窗、W、S、Muse、Gemini、Codex）：只有名單上的程式能登入永豐（名單在 CustomerServiceANDSales `tools/sj_slot.py`）；名單外要登入 → **先問 Evans 本人，總指揮派工不算同意**；平常 ≤ 3 條、第 4 條是 Evans 預留給顧問部門小程式、第 5 條絕對不碰；一律經過 sj_slot。細節見 CustomerServiceANDSales `RULES.md`「永豐連線鐵律」。
