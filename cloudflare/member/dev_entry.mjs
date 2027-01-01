// dev_entry.mjs ── 本機測試用的入口（E325）：只在測試時用，不部署（wrangler.toml 的 main 是 src/worker.js）。
//   多做一件事：請求帶 x-test-now（毫秒）就把「現在」改成那個時間，帶 x-test-main 就改主從設定（FEED_MAIN），這樣夜盤跨日、休市、W 停幾分鐘都測得到。
import W from "./src/worker.js";
const real = Date.now.bind(Date); let fix = null;
Date.now = () => fix ?? real();
export default {fetch(req, env, ctx) { const t = req.headers.get("x-test-now"); fix = t ? +t : null; const m = req.headers.get("x-test-main"); return W.fetch(req, m ? {...env, FEED_MAIN: m} : env, ctx); }};
