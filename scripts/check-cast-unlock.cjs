// 初回ロックの 5 人・図鑑のページ送り・すべてのデータを削除・この大会をあきらめる（2026-12-16 本人）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-cast-unlock.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(String(e)));
  const W = (ms) => p.waitForTimeout(ms);
  const shot = async (n) => { if (out) await p.screenshot({ path: `${out}/cu_${n}.png` }); };
  await p.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await p.evaluate(() => { window.__fc.G.meta.castUnlocked = []; });
  // 図鑑：ロック中の 5 人は黒い影に「？」と「特定の条件をクリアしたら解放」。名前は出さない
  await p.getByRole('button', { name: '図鑑' }).tap(); await W(700);
  const locked = await p.locator('.zk-card.zk-locked').evaluateAll((es) => es.map((e) => e.dataset.locked).sort());
  check('図鑑：ロックの 7 人が黒い影', locked.join(',') === 'npc_02_kanzaki,npc_06_kiryu,npc_10_kujo,npc_15_helena,npc_18_lance,npc_19_celine,npc_20_marlene', locked.join(','));
  const names = await p.locator('.zk-grid .zk-card:not(.zk-go):not(.zk-locked) .zk-name').allInnerTexts();
  check('図鑑：ロック中の人の名前は出ない', !names.some((n) => /レオン|マイク|フェリックス|ヘレナ|ランス|セリーヌ|マレーネ/.test(n)) && (await p.locator('.zk-locked .zk-name').allInnerTexts()).every((n) => n === '？？？'));
  check('図鑑：条件は「特定の条件をクリアしたら解放」だけ', (await p.locator('.zk-locked .zk-cond').allInnerTexts()).every((x) => x.replace(/\s/g, '') === '特定の条件をクリアしたら解放'));
  const nx = await p.locator('.zk-next').innerText();
  check('図鑑：右のボタンに行き先の名前', /2周目の参加者/.test(nx), nx);
  await shot('zukan_p1');
  await p.locator('.zk-next').tap(); await W(400);
  check('図鑑：2 ページ目へ行ける・左のボタンに 1 周目', /1周目の参加者/.test(await p.locator('.zk-prev').innerText()) && await p.locator('.zk-grid2 .zk-card').count() === 4);
  await shot('zukan_p2');
  await p.locator('.zk-prev').tap(); await W(300);
  // 解放すると図鑑にふつうに出る
  await p.evaluate(() => { window.__fc.castUnlock.unlockCastBy('confess'); });
  await W(300);
  const meta = await p.evaluate(() => window.__fc.G.meta.castUnlocked);
  check('告白のきっかけでランスとセリーヌが解放', meta.slice().sort().join(',') === 'npc_18_lance,npc_19_celine', meta.join(','));
  check('解放のお知らせが出る', await p.locator('.toast', { hasText: '新しい参加者' }).count() >= 1);
  await shot('unlock_toast');
  const left = await p.evaluate(() => window.__fc.castUnlock.castLockedNow().slice().sort().join(','));
  // 2 周目の 4 人は難易度ごとの優勝で解放（12-23）。それまではロックのまま
  check('残りのロックは 1 周目の 5 人と 2 周目の 4 人', left === 'npc_02_kanzaki,npc_06_kiryu,npc_10_kujo,npc_15_helena,npc_20_marlene,npc_21_noir,npc_22_niveal,npc_23_sebastian'.replace('npc_02_kanzaki', 'npc_02_julius,npc_02_kanzaki'), left);
  await p.keyboard.press('Escape'); await W(400);
  // タイトルの歯車：すべてのデータを削除（赤）
  await p.reload(); await W(1500);
  await p.locator('.title-gear').tap(); await W(500);
  const wipe = p.locator('.title-settings-wipe');
  check('歯車：「すべてのデータを削除」が赤で出る', (await wipe.innerText()).includes('すべてのデータを削除') && /danger/.test(await wipe.getAttribute('class')));
  await wipe.scrollIntoViewIfNeeded(); await shot('title_settings');
  await wipe.tap(); await W(400);
  const msg = await p.locator('.overlay').last().innerText();
  check('押すと説明：解放した参加者も消える', /解放した参加者/.test(msg));
  await shot('wipe_confirm');
  await p.keyboard.press('Escape'); await W(300);
  await p.keyboard.press('Escape'); await W(300);
  // この大会をあきらめる：開発者メニューから DAY1 を始め、手帳の設定から
  await p.reload(); await W(1500);
  await p.getByText('開発者メニュー').tap(); await W(400);
  await p.getByRole('button', { name: '生活棟 廊下', exact: true }).tap();
  for (let i = 0; i < 40; i++) { await W(500); if (await p.evaluate(() => !!window.__fc?.G?.state && !document.querySelector('.overlay.solid'))) break; }
  await W(1500);
  await p.evaluate(() => { window.__fc.G.save(); window.__fc.ui.openMenu('system'); }); await W(700);
  const gu = p.locator('.system-giveup-btn');
  check('ゲーム中の設定に「この大会をあきらめる」', await gu.count() === 1);
  await gu.scrollIntoViewIfNeeded(); await shot('giveup_btn');
  await gu.tap(); await W(400);
  check('1 回目の確認：図鑑・解放は残る', /解放した参加者/.test(await p.locator('.overlay').last().innerText()));
  await p.locator('.overlay').last().getByRole('button', { name: '次へ' }).tap(); await W(400);
  await shot('giveup_confirm2');
  await p.locator('.overlay').last().getByRole('button', { name: 'あきらめる', exact: true }).tap();
  await W(3000);
  const after = await p.evaluate(() => ({ save: !!localStorage.getItem('fc.save.main') || !!localStorage.getItem('fc.save'), unlocked: JSON.parse(localStorage.getItem('fc.meta') || '{}').castUnlocked }));
  const cont = await p.getByRole('button', { name: 'つづきから' }).count();
  check('あきらめた後：つづきからが無い（セーブが消えた）', cont === 0, JSON.stringify(after));
  check('あきらめた後：解放は残る', (after.unlocked || []).length === 2, JSON.stringify(after.unlocked));
  check('あきらめた後のお知らせ', await p.locator('.toast', { hasText: '大会をあきらめました' }).count() >= 1);
  await shot('after_giveup');
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
