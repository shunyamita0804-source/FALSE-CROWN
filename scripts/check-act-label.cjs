// 右下の丸い行動ボタンの文字が、輪の真ん中にあり、輪の内側に収まっているか（iPhone 横画面相当。実機ではない）。
// クラウン・パークの演台へ歩く場面で本物の「演台に立つ」を測り、続けて同じボタンにゲーム中の行動の言葉を全部入れて測る。npm run build の後
//   IPHONE=1 sh scripts/with-preview.sh node scripts/check-act-label.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { newPhoneContext } = require('./iphone.cjs');
const STANDS = [{ x: 8, y: 8, dir: 'down' }, { x: 12, y: 9, dir: 'left' }, { x: 10, y: 11, dir: 'up' }, { x: 6, y: 11, dir: 'up' }, { x: 4, y: 9, dir: 'right' }];
// 行動ボタンに出る言葉の鍵（hud の act.* と、会場ごとの fieldAct・tableAct）。新しい言葉を足したらここへ
const KEYS = ['cin.tableAct', 'ct2.tableAct', 'fort.arr.stand', 'ls.cook.act', 'ls.door.go', 'ls.door.out', 'ls.rm.search', 'ls.sleep.lie', 'ls.sleep.withBtn', 'ls.term.use', 'park.act.seat', 'park.act.start', 'park.arr.stand', 'pks.arr.act', 'tb.arr.sit', 'wp.act.answer', 'wp.act.present', 'wp.arr.stand'];
const labels = (lang) => {
  const dir = path.join(__dirname, '../src/locales', lang), all = Object.assign({}, ...fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
  return [...Object.keys(all).filter((k) => /^act\.[a-z]+$/.test(k)), ...KEYS].map((k) => { if (!all[k]) throw new Error(`${lang} に ${k} が無い`); return all[k]; });
};
const LABELS = [...new Set([...labels('ja'), ...labels('en')])];
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  let total = 0, passed = 0;
  const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
  // 輪の大きさを 1 とした、文字の中心のずれと、輪の中心からいちばん遠い角までの距離（輪の内側の縁は約 0.39。字の枠には少し余白がある）
  const measure = () => page.evaluate(() => {
    const b = document.querySelector('.touch-act button'), l = b.querySelector('.act-label'), a = b.getBoundingClientRect(), r = l.getBoundingClientRect();
    const g = document.createRange(); g.selectNodeContents(l); const lines = [...g.getClientRects()].filter((x) => x.width);
    const cx = a.x + a.width / 2, cy = a.y + a.height / 2;
    return { text: l.textContent, dx: (r.x + r.width / 2 - cx) / a.width, dy: (r.y + r.height / 2 - cy) / a.width, w: r.width / a.width, far: Math.max(...lines.map((x) => Math.hypot(Math.max(cx - x.left, x.right - cx), Math.max(cy - x.top - x.height * 0.12, x.bottom - x.height * 0.12 - cy)))) / a.width, lines: new Set(lines.map((x) => Math.round(x.top))).size, px: lines[0] ? parseFloat(getComputedStyle(l).fontSize) * a.width / b.offsetWidth : 0 };
  });
  const judge = (m, want) => check(`「${want}」`, m.text.replace(/\s/g, '') === want.replace(/\s/g, '') && Math.abs(m.dx) < 0.015 && Math.abs(m.dy) < 0.02 && m.far <= 0.4, `ずれ ${(m.dx * 100).toFixed(1)}%/${(m.dy * 100).toFixed(1)}% 札の幅 ${(m.w * 100).toFixed(0)}% 角まで ${m.far.toFixed(2)} ${m.lines}行 ${m.px.toFixed(1)}px`);
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /クラウン・パーク/ }).tap();
    for (let i = 0; i < 300; i++) {
      if (await page.evaluate(() => { const G = window.__fc?.G; return !!G?.hall && G.state?.match?.id === 'park' && G.state.phase === 'rules'; })) break;
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap({ timeout: 1000 }).catch(() => {});
      else { const b = page.getByRole('button', { name: /^(次へ|OK|閉じる|始める|はじめる|本番へ|練習せず本番へ|ルールを確認した)$/ }).last(); if (await b.isVisible().catch(() => false)) await b.tap({ timeout: 1000 }).catch(() => {}); }
      await page.waitForTimeout(100);
    }
    await page.evaluate((S) => { const { G } = window.__fc, st = G.state, sp = S[st.match.state.players.indexOf('hero')], h = st.actors.hero; h.pos = { room: 'main_arena', x: sp.x, y: sp.y, dir: sp.dir }; h.path = []; h.route = []; h.step = undefined; }, STANDS);
    await page.waitForFunction(() => document.querySelector('.touch-act .act-label')?.textContent.replace(/\s/g, '') === '演台に立つ', null, { timeout: 8000 });
    judge(await measure(), '演台に立つ');
    if (out) await page.screenshot({ path: `${out}/real.png` });
    const box = await page.locator('.touch-act button').boundingBox();
    for (const [i, act] of LABELS.entries()) {
      await page.evaluate((act) => { window.__fc.G.hall.hooks.fieldAct = () => ({ act, prompt: act, run: () => {} }); }, act);
      await page.waitForFunction((act) => document.querySelector('.touch-act .act-label')?.textContent.replace(/\s/g, '') === act.replace(/\s/g, ''), act, { timeout: 4000 });
      judge(await measure(), act);
      if (out) await page.screenshot({ path: `${out}/b${String(i).padStart(2, '0')}.png`, clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } });
    }
  } catch (e) { check('最後まで動く', false, String(e.message)); if (out) await page.screenshot({ path: `${out}/error.png` }); }
  console.log(`${passed}/${total}`);
  await browser.close();
  process.exit(passed === total ? 0 : 1);
})();
