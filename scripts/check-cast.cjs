// 参加者の抽選（2026-12-01）：マルタ・ノーラが入り、ココ・アルバートがいない顔ぶれで、開会式と自己紹介が壊れずに進むか。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-cast.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const CAST = ['npc_02_kanzaki', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_13_marta', 'npc_14_nora'];
  await ctx.addInitScript((c) => { localStorage.setItem('fc_dev_cast', c); }, CAST.join(','));
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const ev = (f) => page.evaluate(f);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '開会式から（本編の始まり）' }).tap(); await page.waitForTimeout(1500);
  const ids = await ev(() => Object.keys(window.__fc.G.state.actors).sort());
  check('顔ぶれが指定どおり（主人公＋11 人）', JSON.stringify(ids) === JSON.stringify(['hero', ...CAST].sort()), ids.join(','));
  // 開会式：話した人の名前を集める
  const speakers = new Set();
  for (let i = 0; i < 60; i++) {
    const n = await page.locator('.cer-bubble b').first().innerText().catch(() => '');
    speakers.add(n);
    if (n === 'ノーラ' && out) await page.screenshot({ path: out + '/cast_0_ceremony_nora.png' });
    const end = page.getByRole('button', { name: '開会式を終える' });
    if (await end.count()) { await end.tap(); break; }
    await page.getByRole('button', { name: '次へ' }).first().tap(); await page.waitForTimeout(120);
  }
  check('開会式：いない人（ココ・アルバート）は話さず、ノーラ・マルタが話す', !speakers.has('ココ') && !speakers.has('アルバート') && speakers.has('ノーラ') && speakers.has('マルタ'), [...speakers].join(','));
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: /(ゲーム|中央)ホールへ/ }).tap(); await page.waitForTimeout(1200);
  for (let i = 0; i < 40 && !(await page.locator('.intro-name').count()); i++) await page.waitForTimeout(500);
  if (out) await page.screenshot({ path: out + '/cast_1_ring.png' });
  const named = new Set(); const reacts = [];
  for (let i = 0; i < 120; i++) {
    if (!(await page.locator('.intro-name').count())) break;
    const nm = await page.locator('.intro-name b').innerText().catch(() => '');
    if (await page.locator('.intro-card.react').count()) reacts.push(nm + ':' + (await page.locator('.intro-card .intro-text').innerText()).slice(0, 30));
    else {
      if (!named.has(nm) && (nm === 'マルタ' || nm === 'ノーラ') && out) await page.screenshot({ path: `${out}/cast_2_intro_${nm === 'マルタ' ? 'marta' : 'nora'}.png` });
      named.add(nm);
    }
    if (await page.locator('.intro-card.talk').count()) await page.locator('.intro-card.talk').tap(); else await page.mouse.click(420, 120);
    await page.waitForTimeout(250);
  }
  check('自己紹介：12 人全員が名乗る（マルタ・ノーラを含む）', named.size >= 12 && named.has('マルタ') && named.has('ノーラ'), [...named].join(','));
  console.log('反応', reacts.length, reacts.filter((r) => /マルタ|ノーラ/.test(r)).join(' / '));
  await page.waitForTimeout(1500);
  if (out) await page.screenshot({ path: out + '/cast_3_after.png' });
  const rooms = await ev(() => { const s = window.__fc.G.state; return Object.keys(s.actors).map((id) => [id, s.rooms?.[id]]); });
  console.log('部屋', JSON.stringify(rooms));
  check('画面のエラーがない', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAIL');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
