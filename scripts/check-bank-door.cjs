// クラウン・バンク（DAY6）：主人公が歩く番で、部屋に入ってすぐ出口に触れても戻らないか、用を済ませた後は待たずに戻れるか（iPhone 横画面相当。実機ではない）。
// npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-bank-door.cjs [写真の保存先]
const { chromium } = require('playwright'), fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2]; if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(), page = await (await newPhoneContext(browser, { deviceScaleFactor: 1 })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  let bad = 0; const check = (name, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
  const at = () => page.evaluate(() => { const S = window.__cbk.scene.S; return { room: S.room, x: Math.round(S.act?.x ?? 0), y: Math.round(S.act?.y ?? 0) }; });
  const put = (x, y) => page.evaluate(([x, y]) => { const a = window.__cbk.scene.S.act; a.x = x; a.y = y; }, [x, y]);
  const push = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
  // 部屋の切り替え（暗転）が終わって、また歩けるようになるまで待つ
  const inRoom = async (room) => { await page.waitForFunction((r) => window.__cbk.scene.S.room === r && !document.querySelector('.cbk-walkui')?.classList.contains('busy'), room, { timeout: 6000 }).catch(async () => { throw Error(`${room} に移れない ${JSON.stringify(await at())}`); }); };
  const act = async () => { await page.locator('.cbk-act').waitFor({ state: 'visible', timeout: 4000 }); await page.locator('.cbk-act').click(); };
  const main = async () => { await page.locator('.cbk-pan .main, .cbk-modal .main').last().click({ timeout: 5000 }); };
  const shot = (n) => (out ? page.screenshot({ path: `${out}/${n}.png` }) : null);
  try {
    await page.addInitScript(() => localStorage.setItem('fc_dev_cast', 'random'));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /^クラウン・バンク（/ }).tap();
    for (let i = 0; i < 1500 && !(await page.locator('.cbk-walkui').count()); i++) {
      await page.evaluate(() => {
        const vis = (b) => !!b && !!b.offsetParent && !b.disabled, G = window.__fc.G, s = G.state;
        if (window.__cbk) {
          window.__cbkRate = 10;
          const b = [...document.querySelectorAll('.cbk-modal .main, .cbk-cmd [data-v="n"], .cbk-cmd [data-v="ok"], .cbk-cmd [data-v="fast"], .cbk-cmd button')].find(vis);
          if (b) b.click(); else window.__cbk.next();
          return;
        }
        if (G.cutscene) for (let k = 0; k < 20 && G.cutscene; k++) { s.simTime += 50; G.cutscene(50); }
        const b = [...document.querySelectorAll('button')].filter(vis).reverse().find((x) => /^(次へ|OK|閉じる|始める|はじめる|本番へ|練習せず本番へ|ルールを確認した|会場へ移動|準備できた|席に着く|座る)$/.test(x.textContent.trim()));
        if (b) b.click(); else document.querySelector('.dlg-box')?.click();
      });
      await page.waitForTimeout(60);
    }
    await page.evaluate(() => { window.__cbkRate = 1; });
    await inRoom('recep'); await put(640, 200); await push('ArrowUp', 250); await inRoom('doors');
    const a = await at(); check('扉の部屋：出口から離れて立つ', a.y <= 620, JSON.stringify(a)); await shot('doors-in');
    await push('ArrowDown', 300); await page.waitForTimeout(300); check('扉の部屋：0.3秒下へ動いても戻らない', (await at()).room === 'doors', JSON.stringify(await at()));
    await push('ArrowDown', 700); await inRoom('recep'); check('扉の部屋：出口へ押し続ければ戻れる', true, JSON.stringify(await at())); await shot('recep-back');
    await push('ArrowUp', 280); await page.waitForTimeout(300); check('受付室：0.3秒上へ動いても入り直さない', (await at()).room === 'recep', JSON.stringify(await at()));
    await push('ArrowUp', 700); await inRoom('doors');
    await put(467, 306); await act(); await inRoom('vault'); await shot('vault-in');
    await push('ArrowDown', 350); await page.waitForTimeout(300); check('金庫室：0.35秒下へ動いても戻らない', (await at()).room === 'vault', JSON.stringify(await at()));
    await put(830, 420); await page.waitForTimeout(1200); await shot('vault-door'); await put(830, 330); await act(); await main(); await page.waitForTimeout(3500);
    await put(773, 900); await push('ArrowDown', 230); await inRoom('doors'); check('金庫室：貯めた後は待たずに出られる', true, JSON.stringify(await at()));
    await put(640, 404); await act(); await main(); await page.waitForTimeout(3500);
    await put(640, 640); await push('ArrowDown', 230); await inRoom('recep'); check('扉の部屋：書いた後は待たずに戻れる', true, JSON.stringify(await at()));
    await push('ArrowDown', 900); await page.locator('.cbk-walkui').waitFor({ state: 'detached', timeout: 8000 }); check('枠に戻ると番が終わる', true);
    check('例外が出ない', !errors.length, errors.join(' / '));
  } catch (e) { check('最後まで動く', false, String(e.message).split('\n')[0]); if (out) await shot('error'); }
  await browser.close(); process.exit(bad ? 1 : 0);
})();
