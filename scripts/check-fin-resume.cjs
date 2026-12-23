// 決勝（DAY11、docs/fin.md）の途中で閉じて開き直しても、同じ所から続けられるか。Playwright の iPhone 横画面相当。実機ではない。
// npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-fin-resume.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const fs = require('fs');
const dir = process.argv[2], URL = process.env.FIN_URL || 'http://localhost:4173/FALSE-CROWN/';
if (dir) fs.mkdirSync(dir, { recursive: true });
let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
const state = (p) => p.evaluate(() => { const s = window.__fcSlot?.state; return s ? { phase: s.phase, sub: s.sub?.phase, wins: s.wins, json: JSON.stringify({ o: s.order, i: s.idx, w: s.wins, p: s.phase, sub: s.sub }) } : null; });
const CASES = [['ヒット＆ブロー', 'hb', 'guess', 3], ['モンスターの盤上戦', 'mon', 'turn', 6], ['直感の早解き勝負', 'rush', 'solve', 2]];
(async () => {
  const b = await chromium.launch();
  await Promise.all(CASES.map(async ([name, id, want, rounds]) => {
    const p = await (await newPhoneContext(b)).newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(URL); await p.getByText('開発者メニュー', { exact: true }).tap(); await p.getByRole('button', { name }).first().tap();
    // 主人公の手も NPC と同じ考え方で出し、演出は早送りして、競技の途中まで進める
    const forward = async (until, ms = 90000) => { const t0 = Date.now(); let s; while (Date.now() - t0 < ms) {
      s = await state(p); if (s && until(s)) return s;
      const btn = p.locator('.fin .fn-go, .vt-wrap button, .layer button').filter({ hasText: /^(次へ|始める|第1競技へ|次の競技へ|決着へ|本番へ|閉じる|説明を飛ばす|結果へ進む)$/ }).last();
      if (await btn.count() && await btn.isVisible().catch(() => false)) await btn.tap({ timeout: 4000 }).catch(() => {});
      else if (s?.phase === 'play') { await p.touchscreen.tap(466, 12); await p.evaluate(() => window.__fcAuto?.()); } else await p.touchscreen.tap(466, 200);
      await p.waitForTimeout(220); } return s; };
    let k = 0, last = '';
    const mid = await forward((s) => { if (s.phase === 'play' && s.sub === want && s.json !== last) { last = s.json; k++; } return k >= rounds && s.sub === want; });
    await p.waitForTimeout(1200);
    const before = await state(p);
    check(`${id}：競技の途中まで進む`, mid?.phase === 'play', `${before?.sub}`);
    if (dir) await p.screenshot({ path: `${dir}/${id}_1_before.jpg`, type: 'jpeg' });
    await p.reload(); await p.waitForTimeout(1200);
    const cont = p.getByRole('button', { name: 'つづきから' });
    check(`${id}：「つづきから」がある`, await cont.count() > 0);
    if (await cont.count()) await cont.first().tap();
    const t0 = Date.now(); let after = null;
    while (Date.now() - t0 < 20000) { await p.waitForTimeout(300); after = await state(p); if (after && await p.locator('.fin').count()) break; const c = p.locator('.layer button').filter({ hasText: /^(つづきから|続ける|次へ|閉じる|はい)$/ }).last(); if (await c.count()) await c.tap({ timeout: 600 }).catch(() => {}); }
    await p.waitForTimeout(1500);
    if (dir) await p.screenshot({ path: `${dir}/${id}_2_after.jpg`, type: 'jpeg' });
    // 閉じる前に主人公がもう出していた時は、開き直した所で相手が出して先へ進む。前の記録がそのまま残っていれば良い
    const pick = (x) => { const o = JSON.parse(x.json); return id === 'hb' ? [o.w, o.sub.sets, o.sub.secret, o.sub.log.slice(0, JSON.parse(before.json).sub.log.length)] : id === 'mon' ? [o.w, o.sub.ply, o.sub.crown, o.sub.pieces] : [o.w, o.sub.q, o.sub.pos]; };
    check(`${id}：開き直しても、同じ競技の同じ状態から続く`, !!after && JSON.stringify(pick(after)) === JSON.stringify(pick(before)), `${before?.phase}/${before?.sub} → ${after?.phase}/${after?.sub}`);
    const end = await forward((s) => s.phase === 'done', 150000);
    check(`${id}：開き直した後も最後まで進む`, end?.phase === 'done', `${end?.phase} ${JSON.stringify(end?.wins)}`);
    check(`${id}：画面のエラーが無い`, !errors.length, errors.slice(0, 3).join(' | '));
    await p.context().close();
  }));
  await b.close(); process.exitCode = bad ? 1 : 0;
})();
