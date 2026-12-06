// 図鑑・参加者のカスタマイズ・ショップの並び・タイトルの配置・設定の × （2026-12-06 本人）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-zukan-cast.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  for (const [dev, tag] of [['iPhone 13 landscape', 'i13'], ['iPhone SE landscape', 'se'], ['iPad Pro 11 landscape', 'ipad']]) {
    const ctx = await b.newContext({ ...devices[dev] }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(String(e)));
    const shot = async (n) => { if (out) await p.screenshot({ path: `${out}/zc_${tag}_${n}.png` }); };
    const inView = (sel) => p.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
    await p.goto('http://localhost:4173/FALSE-CROWN/'); await p.waitForTimeout(1500);
    // タイトル：はじめからの下の段に図鑑とショップ。開発者メニューは人には見えない（歯車の中）
    const nb = await p.getByRole('button', { name: 'はじめから' }).boundingBox();
    const zb = await p.getByRole('button', { name: '図鑑' }).boundingBox();
    const sb = await p.getByRole('button', { name: 'ショップ' }).boundingBox();
    check(`${tag}: 図鑑とショップが下の段に横並び`, zb.y > nb.y + nb.height - 2 && Math.abs(zb.y - sb.y) < 2 && zb.x < sb.x);
    await p.evaluate(() => { window.__fc.G.meta.zukan = ['trouble:npc_07_tachibana', 'pair:pair_dany_julius']; });
    await p.getByRole('button', { name: '図鑑' }).tap(); await p.waitForTimeout(700);
    const cards = await p.locator('.zk-card').count(), sec = await p.locator('.zk-card.secret .zk-q').count();
    check(`${tag}: 図鑑は 16 枠（2 周目の 4 人は黒いシルエットに？）`, cards === 16 && sec === 4, `${cards},${sec}`);
    check(`${tag}: 図鑑の全員が 1 画面に収まる`, await inView('.zk-card:last-child'));
    await shot('zukan');
    await p.locator('.zk-card[data-npc="npc_07_tachibana"]').tap(); await p.waitForTimeout(600);
    const open = await p.locator('.zk-ev.open').count(), shut = await p.locator('.zk-ev:not(.open)').count();
    check(`${tag}: 見た出来事だけ題名が出る`, open === 2 && shut > 10 && (await p.locator('.zk-ev.open .zk-ev-title').first().innerText()) !== '？？？', `${open} 開・${shut} 閉`);
    await shot('detail');
    await p.getByRole('button', { name: '一覧へ' }).tap(); await p.waitForTimeout(300);
    await p.locator('.btn-x').first().tap(); await p.waitForTimeout(400);
    // 設定：右上の × が画面に収まる・開発者メニューの入口
    await p.locator('.title-gear').tap(); await p.waitForTimeout(500);
    check(`${tag}: 設定の × が画面に収まる`, await inView('.panel.has-x > .btn-x .btn-x-ring'));
    check(`${tag}: 設定に開発者メニュー`, await p.locator('.title-settings-dev').count() === 1);
    await p.locator('.btn-x').first().tap(); await p.waitForTimeout(400);
    // ショップの並び
    await p.getByRole('button', { name: 'ショップ' }).tap(); await p.waitForTimeout(600);
    const order = await p.locator('.shop-item').evaluateAll((xs) => xs.map((x) => x.dataset.product).join(','));
    check(`${tag}: ショップは 完成パック→カスタマイズ→広告なし→特別な職業`, order === 'complete,cast,noads,job_artist,job_actor,job_host,job_oilheir', order);
    await p.getByRole('button', { name: '閉じる' }).tap(); await p.waitForTimeout(300);
    if (tag === 'i13') {
      // 鍵あり：自分で選ぶ → ショップ（カスタマイズ）
      await p.getByRole('button', { name: /はじめから/ }).first().tap(); await p.waitForTimeout(700);
      await p.getByRole('button', { name: '次へ' }).tap(); await p.waitForTimeout(300);
      await p.getByRole('button', { name: /自分で選ぶ/ }).tap(); await p.waitForTimeout(600);
      check('鍵ありで「自分で選ぶ」を押すとショップの参加者のカスタマイズ', (await p.locator('.shop-item.focus').getAttribute('data-product')) === 'cast');
      await p.getByRole('button', { name: '閉じる' }).tap(); await p.waitForTimeout(300);
      // 鍵なし：選ぶ画面で 1 人入れ替えて、その顔ぶれで始まる
      await p.evaluate(() => localStorage.setItem('fc.devLocks', '0'));
      await p.goto('http://localhost:4173/FALSE-CROWN/'); await p.waitForTimeout(1500);
      await p.getByRole('button', { name: /はじめから/ }).first().tap(); await p.waitForTimeout(700);
      await p.getByRole('button', { name: '次へ' }).tap(); await p.waitForTimeout(300);
      await p.getByRole('button', { name: /自分で選ぶ/ }).tap(); await p.waitForTimeout(600);
      check('選ぶ画面の全員が 1 画面に収まる', await inView('.cp-card:last-child'));
      await p.locator('.cp-card.fixed').first().tap(); await p.waitForTimeout(200);
      check('オープニングの 3 人は外せない', await p.locator('.cp-card.fixed.on').count() === 3);
      const on = await p.locator('.cp-card.on:not(.fixed)').evaluateAll((c) => c.map((x) => x.dataset.npc));
      const off = await p.locator('.cp-card.off').evaluateAll((c) => c.map((x) => x.dataset.npc));
      await p.locator(`.cp-card[data-npc="${on[0]}"]`).tap(); await p.waitForTimeout(150);
      check('10 人では決定できない', await p.getByRole('button', { name: '決定' }).isDisabled());
      await p.locator(`.cp-card[data-npc="${off[0]}"]`).tap(); await p.waitForTimeout(150);
      await shot('pick');
      await p.getByRole('button', { name: '決定' }).tap(); await p.waitForTimeout(400);
      await p.getByRole('button', { name: '大会に参加する' }).tap(); await p.waitForTimeout(1500);
      const ids = await p.evaluate(() => Object.keys(window.__fc.G.state?.actors ?? {}));
      check('選んだ顔ぶれで大会が始まる', ids.includes(off[0]) && !ids.includes(on[0]), `${off[0]} 入り・${on[0]} 外れ`);
      await p.evaluate(() => localStorage.setItem('fc.devLocks', '1'));
    }
    await ctx.close();
  }
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await b.close();
})();
