// 英語に無い文の洗い出し（遊んだ道筋で実際に呼ばれた文だけ）。既存の確認スクリプトに差し込む：
//   MISS_OUT=/tmp/miss.json sh scripts/with-preview.sh node -r ./scripts/miss-hook.cjs scripts/check-day1.cjs
// 日本語のまま遊ばせ、i18n の t()・dataText()・lineText() が「英語の表に無い」と記録した鍵を 2 秒ごとに吸い上げて書き出す。
const fs = require('fs');
const pw = require('playwright');
const OUT = process.env.MISS_OUT || '/tmp/miss.json';
const all = new Set(fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : []);
const save = () => fs.writeFileSync(OUT, JSON.stringify([...all].sort(), null, 0));
const origLaunch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (...a) => {
  const b = await origLaunch(...a);
  const nc = b.newContext.bind(b);
  b.newContext = async (...x) => {
    const ctx = await nc(...x);
    await ctx.addInitScript(() => { globalThis.__fcMiss = new Set(); });
    ctx.on('page', (p) => {
      const timer = setInterval(async () => {
        try { const got = await p.evaluate(() => { const s = globalThis.__fcMiss; const v = [...s]; s.clear(); return v; }); got.forEach((k) => all.add(k)); if (got.length) save(); } catch { /* 画面の切り替え中 */ }
      }, 2000);
      p.on('close', () => clearInterval(timer));
    });
    return ctx;
  };
  return b;
};
process.on('exit', save);
