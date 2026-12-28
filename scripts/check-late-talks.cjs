// 終盤（DAY9〜）に同じ棟へ残った人との会話（core/lateTalks.ts）を、実際の画面で本物のタップで進める。Playwright の iPhone 横画面相当（実機ではない）。
// 2回目の話しかけで話が始まる・返事を選べる・話し終えたら会話の画面が続く・はみ出さない・画面が止まらない、を見る。
//   npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-talks.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const DATA = require('../src/data/late_talks.json').npcs;
const out = process.argv[2];
const CAST = process.env.CAST || 'npc_02_kanzaki,npc_06_kiryu,npc_10_kujo,npc_17_allen,npc_24_watt,npc_25_rex,npc_03_kurose,npc_11_kisaragi,npc_15_helena,npc_19_celine,npc_26_monica';
// at：話しかける時刻 pick：選ぶ返事 how：mourn＝脱落の翌日に一人で過ごしている人／call＝相手から来る
const CASES = [
  { name: '夜に一緒に何かをする', btn: 'DAY9 の夜（生活棟）', at: [21, 0], key: 'do', pick: 0, room: 'dining' },
  { name: '奈落棟の頼み事', btn: 'DAY9 の午後（奈落棟）', at: [14, 50], key: 'if', pick: 1, room: 'prison_cells' },
  { name: '一人で過ごしている人', btn: 'DAY9 の午後（生活棟）', at: [14, 50], key: 'g1', how: 'mourn', room: 'dining' },
  { name: '相手から話しかけてくる', btn: 'DAY9 の朝（生活棟）', at: [8, 40], key: 'quiet', how: 'call', room: 'dining' },
];
const END = { morning: 12 * 60, house: 18 * 60, night: 24 * 60 };
let total = 0, passed = 0;
const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
const bare = (x) => x.replace(/\s+/g, ' ').replace(/\{[^}]*\}/g, '\n').split('\n').sort((a, b) => b.length - a.length)[0].slice(0, 16);

async function play(browser, c, i) {
  const t0 = Date.now();
  const ctx = await newPhoneContext(browser), page = await ctx.newPage(), errors = [], cut = new Set();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((v) => { localStorage.setItem('fc_dev_cast', v); localStorage.setItem('fc.devDayLimitOff', '1'); }, CAST);
  await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー', { exact: true }).tap();
  await page.getByRole('button', { name: c.btn, exact: true }).tap();
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.dlg-screen, .dlg-box, .layer:not(.layer-passive)')].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ')).join(' '));
  // 始まりの案内を閉じる
  for (let k = 0, calm = 0; k < 80 && calm < 6; k++) {
    await page.waitForTimeout(120);
    calm = await page.evaluate(() => { const G = window.__fc?.G; if (!G?.state) return false; const top = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => l.getClientRects().length).at(-1); if (top) { const b = [...top.querySelectorAll('button:not([disabled])')].filter((x) => x.offsetParent); (b.at(-1) ?? top).click(); return false; } const d = document.querySelector('.dlg-screen, .dlg-box'); if (d) { d.click(); return false; } return G.fieldActive && !G.heroBusy; }) ? calm + 1 : 0;
  }
  const npc = await page.evaluate(({ c, end }) => {
    const G = window.__fc.G, s = G.state, h = s.actors.hero;
    const m = Object.values(s.actors).find((a) => a.id !== 'hero' && a.alive && a.house === h.house);
    s.phaseLeft = (end[s.phase] - c.at[0] * 60 - c.at[1]) * 1000;
    window.__fc.sim.placeIn(s, 'hero', c.room, c.room === 'dining' ? { x: 35, y: 8 } : { x: 21, y: 9 });
    window.__fc.sim.placeIn(s, m.id, c.room, c.room === 'dining' ? { x: 37, y: 8 } : { x: 23, y: 9 });
    Object.assign(m.rel?.hero ?? {}, { wary: 0, hostility: 0 });
    for (const k of ['table', 'duel', 'wait', 'cells', 'guard']) s.flags[`late:${k}:${s.day}`] = true;
    if (c.how === 'mourn') s.flags[`mournWho:${s.day}`] = m.id; else { s.flags[`mournWho:${s.day}`] = ''; s.flags[`heroTalk:${s.day}:${m.id}`] = c.at[0] * 60 + c.at[1] - 10; }
    // 館内の案内と朝の番組は、もう済んだ事にする（話しかける前に始まってしまう）
    for (const w of ['living', 'prison']) s.flags[`tour:${w}`] = true;
    (s.tv ??= { votes: {}, shown: [], heat: {}, conf: {}, confCalled: [], confSkipped: [], confNpc: {} }).shown.push(s.day);
    return m.id;
  }, { c, end: END });
  const tp = DATA[npc][c.key], seen = [], want = [...tp.lines[0], ...(tp.replies ? tp.replies[c.pick][0] : [])];
  // 出来事への反応や試合の感想が残っている間は、そちらが先に出る。済むまで話しかけ直す（6回まで）
  const talk = () => page.evaluate(({ n, call }) => { const s = window.__fc.G.state; if (!call && !s.flags[`mournWho:${s.day}`]) s.flags[`heroTalk:${s.day}:${n}`] ??= 1; void window.__fc.talk(n, call ? { event: { type: 'approach', npc: n, other: 'hero', chat: true } } : {}); }, { n: npc, call: c.how === 'call' });
  const said = () => page.evaluate((n) => !!window.__fc.G.state.flags[`lateTalkAt:${n}`], npc);
  let picked = false, tries = 1;
  await talk();
  for (let k = 0, last = ''; k < 160 && Date.now() - t0 < 60_000; k++) {
    await page.waitForTimeout(200);
    const now = await shown();
    if (now !== last) { seen.push(now); last = now; if (out) await page.screenshot({ path: `${out}/${i + 1}_${c.key}_${String(seen.length).padStart(2, '0')}.png` }); (await offscreen(page, '.dlg-text, .choose-dlg button, .talk-menu button')).forEach((x) => cut.add(x)); }
    const opt = page.locator('.choose-dlg .choices button:visible');
    if (tp.replies && !picked && seen.some((x) => x.includes(bare(tp.lines[0].at(-1)))) && (await opt.count()) === tp.replies.length) { await opt.nth(c.pick).tap(); await page.waitForTimeout(500); if (await opt.count()) await opt.nth(c.pick).tap().catch(() => {}); picked = true; continue; }
    if (want.every((w) => seen.some((x) => x.includes(bare(w)))) && (c.how === 'call' ? !now : await page.locator('.talk-menu button:visible').count())) break;
    // 別の話で終わった：閉じて話しかけ直す
    if (!(await said()) && tries < 6) {
      const x = page.locator('.talk-x:visible');
      if (await page.locator('.talk-menu button:visible').count() && await x.count()) { await x.first().tap(); await page.waitForTimeout(500); }
      // 画面に何も無く、主人公の手が空いてから話しかけ直す（開きかけの話に重ねない）
      if (!(await shown())) { await page.waitForTimeout(700); if (!(await shown()) && !(await page.evaluate(() => window.__fc.G.heroBusy))) { tries++; await talk(); } continue; }
    }
    const other = page.locator('.choose-dlg .choices button:visible');
    if (await other.count()) { await other.last().tap().catch(() => {}); await page.waitForTimeout(150); await other.last().tap({ timeout: 300 }).catch(() => {}); continue; }
    await page.touchscreen.tap(422, 300);
  }
  if (c.how === 'call') await page.waitForFunction(() => !window.__fc.G.heroBusy, null, { timeout: 5000 }).catch(() => {});
  const all = seen.join('\n');
  check(`${c.name}（${npc}）：台詞が全部出る`, want.every((w) => all.includes(bare(w))), want.filter((w) => !all.includes(bare(w))).join(' / '));
  if (tp.replies) check(`${c.name}：返事を選べる`, picked);
  const st = await page.evaluate((n) => { const s = window.__fc.G.state; return { menu: document.querySelectorAll('.talk-menu button').length, busy: window.__fc.G.heroBusy, grief: !!s.flags[`griefTold:${s.day}`], at: !!s.flags[`lateTalkAt:${n}`] }; }, npc);
  check(`${c.name}：話した印が残る`, st.at && (c.how !== 'mourn' || st.grief), JSON.stringify(st));
  check(`${c.name}：${c.how === 'call' ? '話し終えたら館に戻る' : 'いつもの会話の画面が続く'}`, c.how === 'call' ? !st.menu && !st.busy : st.menu > 0, JSON.stringify(st));
  check(`${c.name}：はみ出さない・エラーが無い`, !cut.size && !errors.length, [...cut, ...errors].slice(0, 3).join(' / '));
  await ctx.close();
}

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  await Promise.all(CASES.map((c, i) => play(browser, c, i)));
  await browser.close();
  console.log(`${passed}/${total}`);
  process.exit(passed === total ? 0 : 1);
})();
