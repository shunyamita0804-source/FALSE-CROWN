// NPC が開く集会（core/gathering.ts）を、実際の画面で本物のタップで進める。Playwright の iPhone 横画面相当（実機ではない）。
// 集会が始まる・選べる・裏で伝えに来る・廊下にいた時・リビングへ行かなかった時・消灯の前・はみ出さない・止まらない、を見る。
//   npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-gathering.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen, untappable } = require('./iphone.cjs');
const out = process.argv[2];
// 顔ぶれは 11 人（足りないと館に入れない）
const CASTS = (process.env.CASTS || 'npc_04_mido,npc_06_kiryu,npc_05_shiraishi,npc_20_marlene,npc_18_lance,npc_02_kanzaki,npc_10_kujo,npc_11_kisaragi,npc_15_helena,npc_16_yulia,npc_17_allen|npc_24_watt,npc_03_kurose,npc_25_rex,npc_26_monica,npc_19_celine,npc_21_noir,npc_22_niveal,npc_02_julius,npc_23_sebastian,npc_07_tachibana,npc_09_asahina').split('|');
// pick：選ぶ文 then：そのあと tell＝伝えに来る start：hall＝始まる時に廊下にいて後から入る／skip＝最後まで行かない／curfew＝行かずに消灯まで進める
const CASES = [
  { name: '糾弾・弁明する', btn: '糾弾集会・自分が対象', pick: 'そうした理由を話す', then: 'tell' },
  { name: '包囲網・席を立つ', btn: '包囲網・自分が対象', pick: '席を立って出ていく', then: 'tell' },
  { name: 'NPCをかばう', btn: '糾弾集会・NPCが対象', pick: 'をかばう' },
  { name: '賛成して後で知らせる', btn: '包囲網・NPCが対象', pick: '知らせる' },
  { name: '廊下にいて後から入る', btn: '糾弾集会・自分が対象', pick: '謝る', start: 'hall', then: 'tell' },
  { name: 'リビングへ行かずに消灯', btn: '包囲網・自分が対象', start: 'curfew', then: 'tell' },
];
let total = 0, passed = 0;
const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${ok ? '' : d}`); };

async function play(browser, c, i) {
  const ctx = await newPhoneContext(browser), page = await ctx.newPage(), errors = [], cut = new Set(), seen = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((v) => { localStorage.setItem('fc_dev_cast', v); localStorage.setItem('fc.devDayLimitOff', '1'); }, CASTS[i % CASTS.length]);
  await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー', { exact: true }).tap();
  await page.getByRole('button', { name: c.btn, exact: true }).tap();
  await page.waitForFunction(() => window.__fc?.G?.state?.gathering?.plan && window.__fc.G.fieldActive, null, { timeout: 40000 }).catch(async (e) => { throw new Error(`始まらない：${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 200)} ${errors} ${e.message.slice(0, 60)}`); });
  const go = (room, m) => page.evaluate(({ room, m }) => { const s = window.__fc.G.state; if (room) window.__fc.sim.placeIn(s, 'hero', room); if (m) s.phaseLeft = (1440 - m) * 1000; }, { room, m });
  if (c.start) await go('living_hallway');
  const st = () => page.evaluate(() => { const G = window.__fc.G, p = G.state.gathering?.plan; return { done: !!p?.done, left: !!p?.left, told: !!p?.teller?.told, busy: !!G.heroBusy, phase: G.state.phase, near: !!G.state.flags[`gather:near:${G.state.day}`], big: G.state.flags[`big:${G.state.day}`], cg: !!document.querySelector('.cg, .scene-cg, [class*=cg]') }; });
  const text = () => page.evaluate(() => [...document.querySelectorAll('.dlg-screen, .dlg-box, .layer:not(.layer-passive)')].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ')).join(' '));
  let picked = !c.pick, reach = [], moved = false, tellAt = false, gap = 0;
  const t0 = Date.now();
  for (let k = 0, last = ''; k < 900 && Date.now() - t0 < 110_000; k++) {
    await page.waitForTimeout(90);
    const now = await text(), s = await st();
    if (now && now !== last) { seen.push(now); last = now; if (out) await page.screenshot({ path: `${out}/${i + 1}_${String(seen.length).padStart(2, '0')}.png` }); (await offscreen(page, '.dlg-text, .choose-dlg, .choose-dlg button')).forEach((x) => cut.add(x)); }
    if (c.start === 'hall' && !moved && s.near) { moved = true; await page.waitForTimeout(600); await go('dining'); continue; }
    if (c.start === 'curfew' && !moved && s.near) { moved = true; await go(null, 1439); continue; }
    const opt = page.locator('.choose-dlg .choices button:visible');
    if (await opt.count()) {
      const hit = c.pick && !picked ? opt.filter({ hasText: c.pick }) : opt.last();
      if (c.pick && !picked && await hit.count()) { await page.waitForTimeout(320); reach = await untappable(page, '.choose-dlg .choices button'); await hit.first().tap(); picked = true; } else { await page.waitForTimeout(280); await opt.last().tap().catch(() => {}); }
      continue;
    }
    if (now) { await page.touchscreen.tap(422, 300); continue; }
    if (s.done && !s.busy) {
      if (c.then !== 'tell' || s.told) break;
      if (!tellAt && c.start !== 'curfew') { tellAt = true; await go('living_hallway', 21 * 60 + 46); }
    }
  }
  const s = await st(), all = seen.join('\n');
  if (process.env.LOG) console.log(`--- ${c.name}\n${all}`);
  check(`${c.name}：集会が終わる`, s.done && picked, JSON.stringify(s));
  if (c.pick) check(`${c.name}：全部の返事に指が届く`, !reach.length, reach.join(' / '));
  if (c.start === 'hall') check(`${c.name}：話し声が止まる`, all.includes('ぴたりと止まった'));
  if (c.then === 'tell') check(`${c.name}：裏で伝えに来る`, s.told && all.includes('近づいてきた'), JSON.stringify(s));
  check(`${c.name}：手が空いて館に戻る`, c.start === 'curfew' || !s.busy, JSON.stringify(s));
  check(`${c.name}：はみ出さない・エラーが無い`, !cut.size && !errors.length, [...cut, ...errors].slice(0, 3).join(' / '));
  await ctx.close();
}

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const list = CASES.map((c, i) => [c, i]).filter(([, i]) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(i + 1)));
  for (let k = 0; k < list.length; k += 3) await Promise.all(list.slice(k, k + 3).map(([c, i]) => play(browser, c, i).catch((e) => check(c.name, false, String(e).slice(0, 300)))));
  await browser.close();
  console.log(`${passed}/${total}`);
  process.exit(passed === total ? 0 : 1);
})();
