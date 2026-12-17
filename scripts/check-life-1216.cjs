// 2026-12-16 の色恋と共同生活の出来事（data/life_scenes_1216.json）と、朝の番組のメダルの順位（app/tvshow.ts）を、開発者メニューから確かめる。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-life-1216.cjs [写真の保存先]（IPHONE=1 でノッチありの 932×430、無ければ 844×390）
// ONLY=tv で番組だけ、ONLY=pairs で出来事だけ
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const dev = process.env.IPHONE ? devices['iPhone 14 Pro landscape'] : devices['iPhone 13 landscape'];
  const vp = process.env.IPHONE ? '932' : '844';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async () => {
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.evaluate(() => localStorage.setItem('fc_dev_cast', 'npc_02_kanzaki,npc_03_kurose,npc_04_mido,npc_05_shiraishi,npc_06_kiryu,npc_09_asahina,npc_11_kisaragi,npc_16_yulia,npc_17_allen,npc_18_lance,npc_19_celine'));
    await page.reload(); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    return { ctx, page, errs };
  };
  const clickStory = (page) => page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) { b.click(); return true; } return false; });

  // ---- 1. 朝の番組：メダルの順位 ----
  if (!process.env.ONLY || process.env.ONLY === 'tv') {
    const { ctx, page, errs } = await open();
    await page.getByRole('button', { name: '朝の番組（生活棟）' }).tap();
    let shotDone = false, saw = false;
    for (let i = 0; i < 900; i++) {
      await page.waitForTimeout(140);
      const st = await page.evaluate(() => {
        const ov = document.querySelector('.tv-ov');
        const s = window.__fc.G.state;
        if (!ov) return { ov: false, shown: !!s && (s.tv?.shown || []).includes(s.day), modal: !!document.querySelector('.layer:not(.layer-passive)') };
        const md = ov.querySelector('.tv-rk-rows.md');
        const rows = md ? [...md.querySelectorAll('.tv-row')] : [];
        return { ov: true, md: !!md && getComputedStyle(ov.querySelector('.tv-rk')).display !== 'none', rows: rows.length, lit: rows.filter((r) => r.classList.contains('lit')).length, sp: !!ov.querySelector('.tv-rk-sp.on') };
      });
      if (!st.ov && st.shown && !st.modal) break;
      if (st.md) {
        saw = true;
        if (st.rows && st.lit === st.rows && st.sp && !shotDone) {
          shotDone = true;
          await page.waitForTimeout(900);
          // 行が画面とモニターの中に収まり、名前・枚数が切れていない
          const bad = await page.evaluate(() => {
            const out = [];
            const stage = document.querySelector('.tv-stage').getBoundingClientRect();
            for (const r of document.querySelectorAll('.tv-rk-rows.md .tv-row')) {
              const b = r.getBoundingClientRect();
              if (b.right > Math.min(innerWidth, stage.right) + 1 || b.bottom > Math.min(innerHeight, stage.bottom) + 1 || b.left < -1 || b.top < -1) out.push(`はみ出し:${r.textContent}`);
              for (const sel of ['.tv-name', '.tv-votes']) { const e = r.querySelector(sel); if (e && e.scrollWidth > e.clientWidth + 1) out.push(`切れ:${e.textContent}`); }
            }
            // 台詞の枠と行が重ならない
            const tel = document.querySelector('.tv-telop.on, .tv-rk-sp.on');
            const rows = [...document.querySelectorAll('.tv-rk-rows.md .tv-row')].map((r) => r.getBoundingClientRect());
            const tb = document.querySelector('.tv-telop.on')?.getBoundingClientRect();
            if (tb) for (const b of rows) if (b.bottom > tb.top + 2 && b.top < tb.bottom && b.right > tb.left && b.left < tb.right) { out.push('台詞の枠と重なる'); break; }
            return out;
          });
          check(`番組（${vp}）：メダルの順位が全員分出て、はみ出し・切れ・重なりがない`, bad.length === 0 && st.rows >= 8, `${st.rows}人 ${bad.join(' / ')}`);
          if (out) await page.screenshot({ path: `${out}/tv_medal_${vp}.png` });
        }
      }
      await page.evaluate(() => {
        const ov = document.querySelector('.tv-ov'); if (ov) { ov.click(); return; }
        const c = document.querySelector('.choose-dlg .btn'); if (c) { c.click(); return; }
        const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); if (b) b.click();
      });
    }
    check(`番組（${vp}）：メダルの順位のコーナーが出る`, saw);
    const snap = await page.evaluate(() => { const s = window.__fc.G.state; return s.tv?.medals?.[s.day] ? Object.keys(s.tv.medals[s.day]).length : 0; });
    check(`番組（${vp}）：その朝のメダルの枚数が残る（翌朝の上がり下がり用）`, snap >= 8, String(snap));
    check(`番組（${vp}）：エラーなし`, errs.length === 0, errs.join(' / '));
    await ctx.close();
  }

  // ---- 2. 出来事：開発者メニューの ◀ ▶ で選んで始める ----
  if (!process.env.ONLY || process.env.ONLY === 'pairs') {
    const cases = (process.env.CASES || 'yulia_beauty_lma,allen_cool_cce,predict_am,ghost_ecm,push_mido_yulia,brag_lance_mi').split(',');
    for (const id of cases) {
      const { ctx, page, errs } = await open();
      // データの並び（life_scenes_1216.json の pairs）の位置まで ▶ を押す
      const data = require('../src/data/life_scenes_1216.json');
      const idx = data.pairs.findIndex((x) => x.id === id);
      if (idx < 0) { check(`出来事 ${id}：データにある`, false); await ctx.close(); continue; }
      for (let i = 0; i < idx; i++) { await page.getByRole('button', { name: '▶', exact: true }).tap(); await page.waitForTimeout(40); }
      const title = data.pairs[idx].title;
      await page.getByRole('button', { name: new RegExp(`^${title.replace(/[?？()（）]/g, '.')}（.*を始める$`) }).tap();
      // 場面が始まり、選択肢が出るまで台詞を送る
      let chose = null; let mem = null;
      for (let i = 0; i < 200; i++) {
        await page.waitForTimeout(150);
        const st = await page.evaluate(() => ({ choose: [...document.querySelectorAll('.choose-dlg .btn')].map((b) => b.textContent), story: !!document.querySelector('.dlg-screen .dlg-box'), staged: window.__fc.G.state?.life?.scenes?.staged }));
        if (st.choose.length) {
          if (out) await page.screenshot({ path: `${out}/pair_${id}_${vp}.png` });
          chose = st.choose; mem = st.staged;
          await page.evaluate(() => document.querySelector('.choose-dlg .btn').click());
          break;
        }
        if (st.story) await clickStory(page);
      }
      check(`出来事 ${id}（${vp}）：近づくと場面が始まり、選択肢が出る`, !!chose, chose ? chose.join(' / ') : JSON.stringify(mem));
      for (let i = 0; i < 60; i++) { await page.waitForTimeout(150); if (!(await clickStory(page))) { const busy = await page.evaluate(() => window.__fc.G.heroBusy); if (!busy) break; } }
      const after = await page.evaluate(() => { const c = window.__fc.G.state.life.scenes; return { done: !!c.staged?.done, later: (c.later || []).map((x) => x.npc), echo: (c.echo || []).map((x) => x.t), flags: Object.keys(window.__fc.G.state.flags).filter((k) => k.startsWith('predict:')) }; });
      check(`出来事 ${id}（${vp}）：選んだ後に済む`, after.done, JSON.stringify(after));
      // あとで話しかけた時の一言（ユリア・アレン）
      const later = after.later[0];
      if (id.startsWith('yulia_beauty') || id.startsWith('allen_cool')) {
        check(`出来事 ${id}（${vp}）：「そう思う」で、あとで話しかけた時の一言が残る`, !!later, String(later));
        if (later) {
          await page.evaluate((n) => { const { G, sim } = window.__fc; const s = G.state; const h = s.actors.hero; sim.placeIn(s, n, h.pos.room); const a = s.actors[n]; a.pos = { ...h.pos, x: h.pos.x + 1 }; a.path = []; a.route = []; a.goal = undefined; a.busyUntil = s.simTime + 60000; G.interact({ kind: 'npc', id: n }); }, later);
          let text = '';
          for (let i = 0; i < 40; i++) {
            await page.waitForTimeout(200);
            const t = await page.evaluate(() => document.querySelector('.dlg-screen .dlg-box')?.textContent || '');
            if (t) { text += t; if (out && i < 30 && /嬉しかった|悪い気は/.test(t)) await page.screenshot({ path: `${out}/later_${id}_${vp}.png` }); await clickStory(page); }
            else if (text) break;
          }
          check(`出来事 ${id}（${vp}）：話しかけると、その一言が流れる`, /嬉しかった|悪い気はしなかった/.test(text), text.slice(0, 80));
        }
      }
      if (id.startsWith('predict')) check(`出来事 ${id}（${vp}）：予想が残る（試合の後に当たり外れの一言）`, after.flags.length === 1 && after.echo.length >= 1, JSON.stringify(after));
      check(`出来事 ${id}（${vp}）：エラーなし`, errs.length === 0, errs.join(' / '));
      await ctx.close();
    }
  }
  await browser.close();
  const fails = res.filter((x) => !x).length;
  console.log(fails ? `${fails} 件 FAIL` : 'すべて OK');
  process.exit(fails ? 1 : 0);
})();
