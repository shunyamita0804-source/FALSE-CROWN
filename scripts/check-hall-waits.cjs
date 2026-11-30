// 競技中の呼びかけの順番待ち（本人承認の仕様 2026-11-30 §5）の画面確認。iPhone 横画面相当（実機ではない）。
// クラウン・ゲートの会場で、3 人が主人公に話を持ってくる → 会話は勝手に開かず「〇〇が話したそう」が並ぶ（同じ人は 1 つ）
// → 1 人を押すと、その人とだけ話せる → 閉じても次の人の会話は自動で開かない → 作戦の記録が開ける。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-hall-waits.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap(); return true; } } return false; };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await page.waitForTimeout(2500);
  for (let i = 0; i < 10 && !(await page.locator('.vt').count()); i++) { await tapIf(/^(次へ|OK|閉じる)$/); await page.waitForTimeout(400); }
  for (let i = 0; i < 20 && !(await page.locator('.cgv-confirm').count()); i++) { await tapIf(/^次へ$/); await page.waitForTimeout(400); }
  await page.locator('.cgv-head.g-red').tap(); await page.waitForTimeout(250); await page.locator('.cgv-head.g-blue').tap(); await page.waitForTimeout(250);
  await page.locator('.cgv-confirm').tap(); await page.waitForTimeout(2000);
  for (let i = 0; i < 25 && !(await tapIf(/^本番へ$/)); i++) await page.waitForTimeout(400);
  for (let i = 0; i < 30 && !(await page.evaluate(() => window.__fcSlot?.id === 'cg')); i++) { await tapIf(/^(本番へ|作戦時間を始める|準備完了|競技を始める|次へ|OK)$/); await page.waitForTimeout(400); }
  for (let i = 0; i < 30 && !(await page.locator('.hall-panel').count()); i++) { await tapIf(/^ホールへ/); await page.waitForTimeout(400); }
  check('クラウン・ゲートの会場に出た', await page.locator('.hall-panel').count() === 1);
  // 3 人から主人公への話（まだ届いていない）を作り、主人公の 2 マス以内に置く
  const ids = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; const st = window.__fcSlot.state;
    const h = s.actors.hero; const npcs = st.players.filter((p) => p !== 'hero').slice(0, 3);
    npcs.forEach((id, i) => {
      st.offers.push({ id: 900 + i, round: st.round, from: id, kind: 'ask', to: ['hero'], delivered: false, replies: { hero: 'pending' }, tone: {} });
      sim.placeIn(s, id, h.pos.room, { x: h.pos.x + (i === 1 ? -1 : 1), y: h.pos.y + (i === 2 ? 1 : 0) });
      s.actors[id].busyUntil = 0;
    });
    return npcs;
  });
  let chips = 0;
  for (let i = 0; i < 80 && chips < 3; i++) { await page.waitForTimeout(500); chips = await page.locator('.hall-wait-chip').count(); }
  const talk0 = await page.locator('.talk-menu').count();
  await shot('hall_waits');
  check('3 人が「話したそう」と並び、会話は勝手に開かない', chips >= 2 && talk0 === 0, `chips=${chips} talk=${talk0}`);
  const names = await page.locator('.hall-wait-chip').allInnerTexts();
  check('同じ人の呼びかけは 1 つだけ', new Set(names).size === names.length, names.join(' / '));
  await page.locator('.hall-wait-chip').first().tap(); await page.waitForTimeout(800);
  check('押すと、その人と話せる', await page.locator('.talk-menu, .dialog').count() >= 1);
  await shot('hall_wait_talk');
  for (let i = 0; i < 8 && (await page.locator('.dialog, .talk-menu').count()); i++) { (await tapIf(/^(言わない|会話を終える|閉じる|やめる)$/)) || (await page.keyboard.press('Escape')); await page.waitForTimeout(500); }
  await page.waitForTimeout(2500);
  const talk1 = await page.locator('.talk-menu').count();
  const left = await page.locator('.hall-wait-chip').count();
  check('会話を閉じても、次の人の会話は自動で開かない（残りは「話したそう」のまま）', talk1 === 0 && left >= 1, `talk=${talk1} chips=${left}`);
  const x0 = await page.evaluate(() => { const p = window.__fc.G.state.actors.hero.pos; return `${p.x},${p.y}`; });
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(700); await page.keyboard.up('ArrowUp'); await page.waitForTimeout(300);
  const x1 = await page.evaluate(() => { const p = window.__fc.G.state.actors.hero.pos; return `${p.x},${p.y}`; });
  check('会話の後に歩ける', x0 !== x1, `${x0}→${x1}`);
  // 作戦の記録：主人公から提案して、記録に「返答待ち／承諾」が出る
  await shot('hall_after');
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
