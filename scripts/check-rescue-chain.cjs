// 救いのメダルの持ち越しと、同じ日に 2 人が使う流れの画面確認（2026-11-30）。実機ではない。
// DAY2：NPC が 1 位（今日の 1 枚）、主人公は DAY1 の 1 枚を持ち越して 3 位。NPC が先に使い、主人公は結果を見てから選ぶ。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-rescue-chain.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  for (const lang of ['ja', 'en']) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${n}.png` }); };
    const top = () => page.evaluate(() => window.__fc.layer().top);
    const waitTop = async (name) => { for (let i = 0; i < 40; i++) { if ((await top()) === name) return true; await page.waitForTimeout(150); } return false; };
    const next = async () => { await page.locator('.layer').last().getByRole('button', { name: /^(次へ|Next)$/ }).tap(); await page.waitForTimeout(400); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang === 'en') {
      // 友達用タイトル（v0.57.14）：言語は歯車の設定から
      await page.locator('.title-gear').tap(); await page.waitForTimeout(400);
      await page.getByRole('button', { name: 'English', exact: true }).first().tap(); await page.waitForTimeout(300);
      for (const n of [/^(Close|Back|閉じる|戻る)$/]) { const b = page.getByRole('button', { name: n }); if (await b.count()) { await b.last().tap(); await page.waitForTimeout(400); } }
    }
    await page.getByRole('button', { name: /開発者メニュー|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^(生活棟 廊下|Living Wing Hallway)$/ }).first().tap(); await page.waitForTimeout(900);
    for (const n of [/^(断る|Decline)$/, /^(会話を終える|End.*)$/, /^OK$/]) { const b = page.getByRole('button', { name: n }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
    const setup = await page.evaluate(() => {
      const { G, core } = window.__fc; const s = G.state;
      for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.nextThink = 1e15; a.busyUntil = 1e15; }
      const alive = Object.values(s.actors).filter((a) => a.alive).map((a) => a.id);
      // DAY1：主人公が 1 位。使わずに持ち越す
      core.applyMainResult(s, ['hero', ...alive.filter((p) => p !== 'hero')], {});
      core.forgoRescue(s, 'hero');
      s.seen.push('medalAward@1');
      core.endDay(s);
      const al2 = Object.values(s.actors).filter((a) => a.alive).map((a) => a.id);
      const npcs = al2.filter((p) => p !== 'hero');
      const ranking = [npcs[0], npcs[1], 'hero', ...npcs.slice(2)];
      core.applyMainResult(s, ranking, {});
      // 1 位の NPC は監獄棟行きの最後の人と親しい（使うように）
      const fav = ranking.at(-1);
      const r = s.actors[npcs[0]].rel[fav]; r.like = 95; r.trust = 90; r.hostility = 0;
      return { ranking, fav, held: s.medals.filter((m) => m.holder === 'hero' && m.status === 'held').length };
    });
    check(`[${lang}] 主人公は DAY1 のメダルを持ち越している`, setup.held === 1);
    await page.evaluate(() => { window.__flow = window.__fc.G.ui.rescueFlow().then(() => 'done'); });
    check(`[${lang}] 獲得の演出`, await waitTop('rescue-awarded')); await shot('1_awarded'); await next();
    check(`[${lang}] 使う順の発表`, await waitTop('rescue-order'));
    const order = (await page.locator('.rs-order .rs-person').allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
    check(`[${lang}] 順は 1 位の NPC → 主人公`, order.length === 2, order.join(' / '));
    check(`[${lang}] 使う順がはみ出さない`, !(await offscreen(page, '.rs-order, .rs-foot .btn')).length);
    await shot('2_order'); await next();
    check(`[${lang}] NPC が使った発表`, await waitTop('rescue-use'));
    const useTxt = (await page.locator('.rs-title').last().innerText());
    check(`[${lang}] 発表の文`, useTxt.length > 4, useTxt);
    check(`[${lang}] 使った発表がはみ出さない`, !(await offscreen(page, '.rs-top, .rs-title, .rs-foot .btn')).length);
    await shot('3_npc_use'); await next();
    check(`[${lang}] 主人公の番`, await waitTop('rescue-pick'));
    const pickTxt = (await page.locator('.layer').last().innerText()).replace(/\s+/g, ' ');
    check(`[${lang}] 先に使われた救済が見える`, /今日の救済|Rescues today/.test(pickTxt));
    check(`[${lang}] 所持枚数と持ち越しボタン`, /所持 1 枚|Held: 1/.test(pickTxt) && /持ち越す|keep it/.test(pickTxt));
    const st = await page.evaluate(() => { const s = window.__fc.G.state; const d = s.today.rescueDay; return { saved: d.saved, swapped: d.uses[0].swapped, cands: [...document.querySelectorAll('.rs-pick')].length }; });
    check(`[${lang}] 救われた人は候補に出ない`, st.cands === 4, JSON.stringify(st));
    check(`[${lang}] 選択画面がはみ出さない`, !(await offscreen(page, '.rs-head, .rs-uses, .rs-swap, .rs-info, .rs-foot .btn')).length, (await offscreen(page, '.rs-head, .rs-uses, .rs-swap, .rs-info, .rs-foot .btn')).join(' '));
    await shot('4_hero_pick');
    // 代わりに送られた人を救う
    const swappedName = await page.evaluate(() => { const s = window.__fc.G.state; return s.actors[s.today.rescueDay.uses[0].swapped].id; });
    const picks = page.locator('.rs-pick');
    const ids = await page.evaluate(() => { const s = window.__fc.G.state; const d = s.today.rescueDay; return (s.today.mainRanking).filter((id) => s.actors[id].house === 'prison' && id !== 'hero' && !(d.declined.hero ?? []).includes(id)); });
    await picks.nth(ids.indexOf(swappedName)).tap(); await page.waitForTimeout(300);
    await shot('5_hero_selected');
    // 辞退されることがあるので、使うまで何度か
    for (let i = 0; i < 4 && (await top()) === 'rescue-pick'; i++) {
      await page.locator('.layer').last().getByRole('button', { name: /^(この人を救う|Save this person|Rescue.*)$/ }).tap(); await page.waitForTimeout(600);
      if ((await top()) === 'rescue-pick') { await picks.first().tap(); await page.waitForTimeout(300); }
    }
    if ((await top()) === 'rescue-use') { await shot('6_hero_use'); await next(); }
    check(`[${lang}] 確定配属`, await waitTop('rescue-result'));
    const fin = await page.evaluate(() => { const s = window.__fc.G.state; const d = s.today.rescueDay; return { uses: d.uses.length, done: d.done, prison: Object.values(s.actors).filter((a) => a.alive && a.house === 'prison').length, rows: document.querySelectorAll('.rs-uses .rs-use').length }; });
    check(`[${lang}] 2 回使われ、監獄棟は 4 人のまま`, fin.uses === 2 && fin.done && fin.prison === 4 && fin.rows === 2, JSON.stringify(fin));
    check(`[${lang}] 確定配属がはみ出さない`, !(await offscreen(page, '.rs-uses, .rs-wings, .rs-foot .btn')).length, (await offscreen(page, '.rs-uses, .rs-wings, .rs-foot .btn')).join(' '));
    await shot('7_result'); await next();
    check(`[${lang}] 流れが終わる`, (await page.evaluate(() => Promise.race([window.__flow, new Promise((r) => setTimeout(() => r('timeout'), 3000))]))) === 'done');
    // 手帳のアイテム
    await page.evaluate(() => window.__fc.ui.openMenu('items')); await page.waitForTimeout(600);
    await page.locator('.layer .scroll').last().evaluate((e) => { e.scrollTop = e.scrollHeight; }); await page.waitForTimeout(300);
    const items = (await page.locator('.layer').last().innerText()).replace(/\s+/g, ' ');
    check(`[${lang}] アイテム：DAY1 獲得・DAY2 に使用`, /DAY 1 に獲得|Won on DAY 1/.test(items) && /DAY 2 に|On DAY 2/.test(items), items.slice(0, 200));
    await shot('8_items');
    await ctx.close();
  }
  check('コンソールにエラーなし', errs.length === 0, errs.slice(0, 3).join(' / '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
