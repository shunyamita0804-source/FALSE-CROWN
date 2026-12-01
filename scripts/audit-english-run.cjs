// 英語で実際に画面を開いて、日本語のまま出ている文字を集める（Playwright の iPhone 横画面相当。実機ではない）。npm run build の後に
//   sh scripts/with-preview.sh node scripts/audit-english-run.cjs 結果.json [写真の保存先] [開発者メニューの項目名の一部…]
// 開発者メニューの項目を 1 つずつ開き、そこから「一番上に見えているボタン」を順に最大 STEPS 回押して進む。
// 各画面で、見えている DOM の文字と、フィールドの文字（Phaser の Text）から、ひらがな・カタカナ・漢字を含む物を拾う。
// 押す順は決め打ちなので、全部の画面には届かない。届いた範囲の「実際に出た漏れ」を数えるための道具。
const fs = require('fs');
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const URL = process.env.AUDIT_URL || 'http://localhost:4173/FALSE-CROWN/';
const STEPS = Number(process.env.STEPS || 8);
const scan = () => {
  const JP = /[぀-ヿ一-鿿]/; const out = new Set();
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { const s = n.nodeValue.trim(); if (!s || !JP.test(s)) continue; const p = n.parentElement; if (!p || !vis(p) || p.closest('.devmenu, [data-dev]')) continue; out.add(`dom:${s.slice(0, 80)}`); }
  try { const sc = window.__fc?.field?.(); if (sc?.children) for (const o of sc.children.list) if (o.type === 'Text' && o.visible && o.alpha > 0.05 && JP.test(o.text)) out.add(`field:${o.text.slice(0, 80)}`); } catch { /* フィールドが無い画面 */ }
  return [...out];
};
(async () => {
  const outFile = process.argv[2]; const shots = process.argv[3] && !process.argv[3].startsWith('-') ? process.argv[3] : null; const only = process.argv.slice(4);
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser, { serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { const k = 'fc.meta'; const m = JSON.parse(localStorage.getItem(k) || '{}'); m.settings = { ...(m.settings || {}), lang: 'en' }; localStorage.setItem(k, JSON.stringify(m)); } catch { /* 初回 */ } });
  const page = await ctx.newPage(); const W = (ms) => page.waitForTimeout(ms);
  const openDev = async () => { await page.goto(URL); await W(1500); await page.getByRole('button', { name: /Developer|開発者/ }).first().tap(); await W(500); };
  await openDev();
  const lang = await page.evaluate(() => document.documentElement.lang);
  const items = (await page.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)))
    .filter((v, i, a) => a.indexOf(v) === i).filter((n) => !only.length || only.some((o) => n.includes(o)));
  console.log(`言語 ${lang}、開発者メニューの項目 ${items.length}`);
  const res = {}; let shotN = 0;
  for (const item of items) {
    try {
      await openDev();
      const b = page.getByRole('button', { name: item, exact: true }).first();
      if (!(await b.count())) continue;
      await b.tap({ timeout: 3000 }); await W(1500);
      const found = new Map(); const pressed = [];
      for (let step = 0; step <= STEPS; step++) {
        const got = await page.evaluate(scan).catch(() => []);
        const fresh = got.filter((g) => !found.has(g));
        for (const g of fresh) found.set(g, step);
        if (fresh.length && shots) await page.screenshot({ path: `${shots}/en_${String(++shotN).padStart(3, '0')}.png` }).catch(() => {});
        // 一番上に見えていて押せるボタンのうち、まだ押していない物を 1 つ押す
        const next = await page.evaluate((done) => {
          for (const e of document.querySelectorAll('button')) {
            const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || e.disabled) continue;
            const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!t || !(e === t || e.contains(t))) continue;
            const name = e.innerText.replace(/\s+/g, ' ').trim(); if (!name || done.includes(name) || /Title|Quit|Delete|Reset|Developer|タイトル|削除/.test(name)) continue;
            e.setAttribute('data-audit-next', '1'); return name;
          }
          return null;
        }, pressed);
        if (!next) break;
        pressed.push(next);
        await page.locator('[data-audit-next]').first().tap({ timeout: 2000 }).catch(() => {});
        await page.evaluate(() => document.querySelectorAll('[data-audit-next]').forEach((e) => e.removeAttribute('data-audit-next'))).catch(() => {});
        await W(900);
      }
      res[item] = { pressed, jp: [...found.keys()] };
      console.log(`${found.size ? 'JP ' : 'ok '} ${item}：${found.size} 件 ${[...found.keys()].slice(0, 3).join(' / ')}`);
    } catch (e) { res[item] = { error: String(e).slice(0, 120) }; console.log(`ERR ${item} ${String(e).slice(0, 100)}`); }
    if (outFile) fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
  }
  await browser.close();
  const all = new Set(); for (const r of Object.values(res)) for (const j of r.jp || []) all.add(j);
  console.log(`日本語のまま出た文字：${all.size} 種類（${Object.values(res).filter((r) => r.jp?.length).length} / ${items.length} 項目）`);
})();
