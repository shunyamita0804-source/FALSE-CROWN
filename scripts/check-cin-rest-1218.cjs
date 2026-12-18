// インサイトの休憩の小さな出来事（2026-12-18 本人）を画面で確かめる（Playwright の iPhone 横画面相当。実機ではない）。
// ① 主人公が「これだと思う」を教えた相手が、休憩に自分から話しかけてくる ② まずお礼（やり取りの話）→ タップ → 人となりの話
// ③ 返し方（乗る・流す・探る）の選択が出て、選ぶと返事と気持ちの動き ④ 嘘を渡した相手は問い詰め → 謝る・とぼける・開き直る で終わる
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-rest-1218.cjs [保存先]
const { chromium, devices } = require('playwright');
setTimeout(() => { console.log('FAIL 時間切れ'); process.exit(1); }, 240_000);
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, qi: x.qi, hero: x.team.hero || null }; });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(400);
    const s = await st();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
    if (s.phase === 'prep' || s.phase === 'plan') { await page.evaluate(() => { document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); const s = window.__fcSlot.state; for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } }); await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
    if (s.phase === 'answer') break;
  }
  for (let i = 0; i < 10; i++) { const open = await page.evaluate(() => { const e = document.querySelector('.cin-shot-layer'); e?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return !!e; }); if (!open && i > 2) break; await page.waitForTimeout(300); }
  await page.waitForTimeout(1500);
  // 主人公が別チームの 2 人に渡した記録を作る：a には当たった答え、b には×の言葉（嘘）。お題を終えて休憩へ
  const who = await page.evaluate(() => {
    const s = window.__fcSlot.state;
    const os = s.players.filter((p) => p !== 'hero' && s.team[p] && s.team[p] !== s.team.hero);
    const tm = s.teams.find((x) => x.members.includes('hero'));
    return { a: os[0], b: os[1], team: tm.id };
  });
  await page.evaluate(({ a, b }) => {
    const { G } = window.__fc; const s = window.__fcSlot.state;
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: a, text: 'てすとのこたえ' });
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: b, text: 'ぜったいちがう', sure: true });
    s.phase = 'break'; s.ready = {}; s.live = true;
    void G;
  }, who);
  await page.waitForTimeout(600);
  // 休憩：ホールで主人公の隣に来るのを待つ
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.actors.hero.seat = null; sim.placeIn(s, 'hero', 'main_arena', { x: 12, y: 10 }); });
  let opened = false;
  for (let t = 0; t < 120; t++) {
    await page.waitForTimeout(500);
    if (await page.locator('.dlg-box').isVisible().catch(() => false)) { opened = true; break; }
  }
  check('休憩に誰かが自分から話しかけてくる', opened);
  await page.waitForTimeout(500);
  await shot('01_rest_open');
  const first = await page.evaluate(() => document.querySelector('.dlg-box')?.textContent ?? '');
  console.log('   最初の台詞:', first);
  // 嘘を渡した相手（b）がいちばん先に来る：問い詰め → 謝る・とぼける・開き直る
  const dlg = page.locator('.choose-dlg');
  /** 休憩の返しの選択（札「乗る」などの付いた選択）が出るまで、台詞をタップで送る。組む話の持ちかけが先に来たら断る */
  const toRestChoice = async () => {
    for (let i = 0; i < 16; i++) {
      const hs = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .hint')].map((e) => e.textContent));
      if (hs.length >= 3) return true;
      if (await dlg.isVisible().catch(() => false)) { console.log('   ほかの選択が先に出た:', await page.evaluate(() => document.querySelector('.choose-dlg .title, .choose-dlg h2')?.textContent ?? '')); await tapIf(/^断る$/); }
      else if (await page.locator('.dlg-tapnext').isVisible().catch(() => false)) await page.locator('.dlg-box').tap().catch(() => {});
      await page.waitForTimeout(500);
    }
    return false;
  };
  // 前の場面から待っていた人の会話が先に開くことがある：閉じて、休憩の出来事の人が来るのを待つ
  for (let k = 0; k < 4 && !(await toRestChoice()); k++) {
    console.log('   休憩の出来事ではない会話:', await page.evaluate(() => document.querySelector('.dlg-box')?.textContent ?? ''));
    await page.locator('.talk-x, .closex, button[aria-label="閉じる"]').first().tap().catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(6500);
  }
  const hints1 = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .hint')].map((e) => e.textContent));
  await shot('02_rest_choose_lie');
  check('嘘の話：謝る・とぼける・開き直る が出る', hints1.join(',') === '謝る,とぼける,開き直る', hints1.join(','));
  if (hints1.length) await page.locator('.choose-dlg button').first().tap().catch(() => {});
  await page.waitForTimeout(700);
  const after1 = await page.evaluate(() => document.querySelector('.dlg-box')?.textContent ?? '');
  console.log('   返事:', after1);
  await shot('03_rest_reply_lie');
  check('返事が出る', after1 && after1 !== first, after1);
  // 閉じて、次の休憩（もう一度お題を終えたことにして、今度は a が来る）
  await page.keyboard.press('Escape').catch(() => {});
  await tapIf(/^(閉じる|×|会話を終える)$/);
  await page.waitForTimeout(800);
  await page.evaluate(({ a }) => { const s = window.__fcSlot.state; s.phase = 'answer'; s.qi += 1; s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: a, text: 'てすとのこたえ' }); }, who);
  await page.waitForTimeout(800);
  await page.evaluate(() => { const s = window.__fcSlot.state; s.phase = 'break'; s.ready = {}; });
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; s.actors.hero.seat = null; sim.placeIn(s, 'hero', 'main_arena', { x: 12, y: 10 }); });
  opened = false;
  for (let t = 0; t < 120; t++) { await page.waitForTimeout(500); if (await page.locator('.dlg-box').isVisible().catch(() => false)) { opened = true; break; } }
  check('次の休憩にも話しかけてくる', opened);
  const t2 = await page.evaluate(() => document.querySelector('.dlg-box')?.textContent ?? '');
  console.log('   最初の台詞:', t2);
  await shot('04_rest_thx');
  await toRestChoice();
  const quote = await page.evaluate(() => document.querySelector('.choose-dlg .text')?.textContent ?? '');
  const hints2 = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .hint')].map((e) => e.textContent));
  console.log('   人となりの話:', quote);
  await shot('05_rest_choose');
  check('お礼の後に人となりの話：乗る・流す・探る が出る', hints2.join(',') === '乗る,流す,探る', hints2.join(','));
  // ×が押せる位置にあるか（選択の画面は×なし・必ず選ぶ）。ボタンが画面に収まっている
  const fit = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg button')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
  check('選択のボタンが画面に収まる', fit);
  if (hints2.length) await page.locator('.choose-dlg button').nth(2).tap().catch(() => {});
  await page.waitForTimeout(700);
  const after2 = await page.evaluate(() => document.querySelector('.dlg-box')?.textContent ?? '');
  console.log('   返事:', after2);
  await shot('06_rest_reply');
  check('返事が出る', !!after2, after2);
  check('ページのエラーなし', errs.length === 0, errs.join(' / '));
  await b.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
