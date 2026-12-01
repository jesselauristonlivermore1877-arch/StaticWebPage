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
