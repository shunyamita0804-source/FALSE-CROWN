// 個室の夜の一枚絵（2026-12-02）の画面確認。iPhone 横画面相当（Playwright の Chromium）。実機 iPhone ではない。
// - 好感 90 以上で一番深い夜の話（各人の 3 本目）だけ、立ち絵ではなく一枚絵が会話の窓と選択肢の後ろに出る
// - 1 本目・2 本目の話では一枚絵は出ない。話が終わると一枚絵は消える
// npm run build の後、sh scripts/with-preview.sh node scripts/check-night-cg.cjs [写真の保存先] [人の id ...]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const ids = process.argv.slice(3).length ? process.argv.slice(3) : ['npc_08_dojima', 'npc_11_kisaragi', 'npc_15_helena', 'npc_03_kurose', 'npc_12_kuze'];
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const tapStory = async (max = 30) => { for (let i = 0; i < max; i++) { const n = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click(); return !!b; }); if (!n) break; await W(220); } };
  const cgOn = () => page.evaluate(() => { const c = document.querySelector('.cg-back'); return c ? getComputedStyle(c).backgroundImage : null; });
  const portraitShown = () => page.evaluate(() => { const p = document.querySelector('.dlg-screen .dlg-portrait'); return !!p && p.style.display !== 'none'; });

  // 参加者は大会ごとに抽選なので、その回にいる人だけを確かめる
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: 'DAY1 消灯', exact: true }).first().tap(); await W(1500);
  const cast = await page.evaluate(() => Object.keys(window.__fc.G.state.actors));
  // 1 本目の確認では差し入れの窓が出ないように持ち物を空に（下の各回で設定）
  const pick = ids.filter((x) => cast.includes(x));
  console.log('確かめる人', pick.join(' '), '（いない人', ids.filter((x) => !cast.includes(x)).join(' ') || 'なし', '）');
  for (const [k, id] of pick.entries()) {
    for (const deep of [false, true]) {
      // 開発者メニューから始め直す（読み込みが遅くて始まらない時は、もう一度）
      for (let tries = 0; tries < 3; tries++) {
        await page.evaluate(() => { if (window.__fc) window.__fc.G.state = null; });
        await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1800);
        await page.getByText('開発者メニュー').tap(); await W(500);
        await page.getByRole('button', { name: 'DAY1 消灯', exact: true }).first().tap(); await W(1800);
        for (let i = 0; i < 4; i++) { const b = page.getByRole('button', { name: /^(次へ|OK|閉じる)$/ }); if (await b.count()) { await b.last().tap(); await W(400); } }
        if (await page.evaluate(() => !!window.__fc.G.state)) break;
      }
      await page.evaluate(([id, deep]) => {
        const { G, sim } = window.__fc; const s = G.state;
        s.friend[id] = deep ? 95 : 55; s.flags[`visitTried:${s.day}`] = true;
        const base = id.replace('npc_', '').replace(/^\d+_/, '');
        if (deep) s.seen.push(`night_${base}_1`, `night_${base}_2`);
        s.actors[id].alive = true; s.actors[id].house = 'living'; sim.placeIn(s, id, `bedroom_${id}`);
        sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 });
      }, [id, deep]);
      await W(500);
      await page.evaluate((id) => { const { G, rooms } = window.__fc; const d = rooms.living_hallway.doors.find((x) => x.to === `bedroom_${id}`); G.interact({ kind: 'door', door: d }); }, id);
      await W(2400);
      // 差し入れの窓が出たら閉じる
      const skip = page.getByRole('button', { name: /渡さない|やめる/ }); if (await skip.count()) { await skip.first().tap(); await W(600); }
      const bg = await cgOn(); const por = await portraitShown();
      if (deep) {
        check(`${id}：一番深い夜の話で一枚絵が出る`, bg && bg.includes(`cg/night/${id}`), String(bg));
        check(`${id}：一枚絵の間は立ち絵を出さない`, !por);
        await shot(`cg_${k}_${id}_1_story`);
        await tapStory(); await W(300);
        check(`${id}：選択肢の間も一枚絵のまま`, !!(await cgOn()));
        await shot(`cg_${k}_${id}_2_choice`);
        const opt = page.locator('.choose-dlg button, .overlay button').filter({ hasNotText: /スキップ/ }).first();
        if (await opt.count()) { await opt.tap(); await W(500); }
        await tapStory(); await W(2600);
        check(`${id}：話が終わると一枚絵が消える`, !(await cgOn()));
      } else {
        check(`${id}：1 本目の夜の話では一枚絵は出ない`, !bg, String(bg));
      }
    }
  }
  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
