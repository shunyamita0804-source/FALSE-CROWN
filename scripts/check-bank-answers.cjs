// クラウン・バンク（DAY6）：館で同盟を組んだ人どうしでも NPC が B の扉へ行き、答え合わせの表に出るか（iPhone 横画面相当。実機ではない）。
// npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-bank-answers.cjs [写真の保存先]
const { chromium } = require('playwright'), fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2]; if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(), level = process.env.LEVEL ?? 'easy', games = Number(process.env.GAMES ?? 3);
  const one = async (i) => {
    const page = await (await newPhoneContext(browser, { deviceScaleFactor: 2 })).newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('fc_dev_cast', 'random'));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /^クラウン・バンク（/ }).tap();
    for (let n = 0; n < 4000 && !(await page.locator('.cbk-modal [data-v="end"]').count()); n++) {
      await page.evaluate((lv) => {
        const vis = (b) => !!b && !!b.offsetParent && !b.disabled, G = window.__fc.G, s = G.state;
        if (window.__cbk) {
          window.__cbkRate = 10;
          const v = window.__cbk.view();
          if (!window.__set) { window.__set = true; s.difficulty = lv; const p = v.players; s.alliances = [{ id: 'chk1', name: '', members: p.slice(0, 3), day: 3 }, { id: 'chk2', name: '', members: p.slice(3, 6), day: 3 }]; }
          if (v.phase === 'plan' && v.cur === 'hero') { window.__cbk.send({ t: 'act', door: 'A', time: 30 }); return; }
          const b = [...document.querySelectorAll('.cbk-modal .main, .cbk-cmd [data-v="n"], .cbk-cmd [data-v="ok"], .cbk-cmd [data-v="fast"], .cbk-cmd button')].find((x) => vis(x) && x.dataset.v !== 'end');
          if (b) b.click(); else window.__cbk.next();
          return;
        }
        if (G.cutscene) for (let k = 0; k < 20 && G.cutscene; k++) { s.simTime += 50; G.cutscene(50); }
        const b = [...document.querySelectorAll('button')].filter(vis).reverse().find((x) => /^(次へ|OK|閉じる|始める|はじめる|本番へ|練習せず本番へ|ルールを確認した|会場へ移動|準備できた|席に着く|座る)$/.test(x.textContent.trim()));
        if (b) b.click(); else document.querySelector('.dlg-box')?.click();
      }, level);
      await page.waitForTimeout(60);
    }
    const end = await page.locator('.cbk-modal [data-v="end"]').count();
    const r = await page.evaluate(() => { const v = window.__cbk?.view(); return v && { phase: v.phase, npcB: v.log.filter((l) => l.who !== 'hero' && l.open?.act.door === 'B').length, red: document.querySelectorAll('.cbk-modal td.b').length, laps: v.log.length }; });
    await page.waitForTimeout(400); if (out) await page.screenshot({ path: `${out}/answers-${level}-${i}.png` });
    await page.close(); return { ok: !!end && !errors.length, ...r, errors };
  };
  const rs = await Promise.all(Array.from({ length: games }, (_, i) => one(i).catch((e) => ({ ok: false, errors: [String(e.message).split('\n')[0]] }))));
  rs.forEach((r, i) => console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${i + 1}試合目：答え合わせまで進む`, JSON.stringify(r)));
  const b = rs.filter((r) => r.npcB > 0).length; console.log(`${b ? 'OK  ' : 'FAIL'} NPC が B へ行った試合 ${b}/${games}`);
  await browser.close(); process.exit(rs.every((r) => r.ok) && b ? 0 : 1);
})();
