// 奈落マッチの速報をリビングで見る場面（2026-12-26 本人の実機の指摘 3 点）を、本編の流れのまま画面で確かめる。実機ではない。
//   1. 観戦の人がソファと脇に散らばり、台詞は一度に 1 人  2. ソファに座った人が座面にいて、画面の下で切れない
//   3. 19:00 の発表・脱落者のコメントの後、廊下へ飛ばず、リビングで見ていた所（席）のまま夜が始まる
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-watch-living.cjs [保存先]。SIT=0 で主人公は立ったまま、AWAY=1 は自分の個室で過ごす
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null; if (out) fs.mkdirSync(out, { recursive: true });
  const mode = process.env.AWAY ? 'away' : process.env.SIT === '0' ? 'stand' : 'sit';
  const b = await chromium.launch(); const ctx = await newPhoneContext(b); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = (n) => (out ? page.screenshot({ path: `${out}/${mode}_${n}.png` }) : null);
  const tapIf = async (re) => { const q = page.getByRole('button', { name: re }); const n = await q.count(); for (let i = 0; i < n; i++) { const v = q.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap({ timeout: 1500 }).catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fc.G.state; const h = s.actors.hero; return { phase: s.phase, room: h.pos.room, x: h.pos.x, y: h.pos.y, seat: h.seat?.id ?? null }; });
  /** 出ている画面を押して進める */
  const step = async () => { if (await tapIf(/^(次へ|OK|閉じる|はい|進む|続ける|断る|会話を終える|リビングで速報を見る|スキップ|結果へ|聞いている|そっとしておく|もう大丈夫.*)$/)) return; const v = await page.evaluate(() => [innerWidth / 2, innerHeight * 0.8]); if (!(await page.evaluate(() => window.__fc.layer().modal || !!document.querySelector('.dlg-box')))) return; if (await page.evaluate(() => { const q = [...document.querySelectorAll('.panel button')].filter((e) => e.offsetParent && !e.disabled); q.at(-1)?.click(); return q.length > 0; })) return; await page.touchscreen.tap(v[0], v[1]); };
  const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await step(); await page.waitForTimeout(250); } return false; };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(300);
  // クラウン・マッチの後の、棟に入った所（本編の 'house'）から始める。案内は閉じる
  await page.getByRole('button', { name: /^生活棟へ（初めての案内）/ }).first().tap(); await page.waitForTimeout(900);
  await until(async () => { const q = await st(); return q.phase === 'house' && q.room !== 'reception' && !(await page.evaluate(() => window.__fc.layer().modal || !!document.querySelector('.dlg-box'))); }, 40000);
  console.log('    始まり', JSON.stringify(await st()));
  // 主人公は生活棟、奈落棟は 4 人にそろえて、自由時間の終わりへ（ここから先は本編の流れ）
  await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; const ids = Object.keys(s.actors).filter((p) => p !== 'hero' && s.actors[p].alive); s.actors.hero.house = 'living'; ids.forEach((id, i) => { s.actors[id].house = i < 4 ? 'prison' : 'living'; s.actors[id].goal = undefined; if (i < 4) sim.placeHome(s, id); else sim.placeIn(s, id, 'dining'); }); s.phaseLeft = 200; });
  check('奈落マッチの時間（生活棟側）になった', await until(async () => (await st()).phase === 'watch', 25000), JSON.stringify(await st()));
  // 速報の案内に答える（away だけ「見ない」）
  const ask = page.getByRole('button', { name: mode === 'away' ? /^見ない/ : /^リビングで速報を見る/ }).first();
  await ask.waitFor({ timeout: 15000 }).then(() => ask.tap()).catch(() => check('速報の案内が出た', false));
  await page.waitForTimeout(8000);
  // 来た人が芸を始めるなど、会話の画面が開いていたら終わらせる
  await until(async () => !(await page.evaluate(() => window.__fc.layer().modal || !!document.querySelector('.dlg-box'))), 15000);
  await page.waitForTimeout(3000);
  if (mode === 'sit') await page.evaluate(() => { const { G, sim } = window.__fc; for (const id of ['sofa_2_1', 'sofa_2_2', 'sofa_1_3', 'sofa_2_3', 'sofa_1_2']) if (!G.state.seatsTaken?.[`dining:${id}`] && sim.seatActor(G.state, 'hero', 'dining', id)) break; });
  if (mode === 'away') await page.evaluate(() => window.__fc.G.warpHero('bedroom_hero'));
  let most = 0; const rows = [];
  for (let i = 0; i < 40; i++) { rows.push(await page.evaluate(() => { const s = window.__fc.G.state; return Object.values(s.actors).filter((a) => a.pos.room === 'dining' && a.id !== 'hero').map((a) => ({ id: a.id, x: a.pos.x, y: a.pos.y, seat: a.seat?.id, watch: a.goal?.note === 'watching', say: !!a.bubble && !['…', '！', '🔍', '🤝', '🍽'].includes(a.bubble.text) && a.bubble.until > s.simTime && (a.bubble.from ?? 0) <= s.simTime, text: a.bubble?.text })); })); most = Math.max(most, rows[i].filter((r) => r.say).length); if (i % 5 === 2) await shot(`watch${i}`); await page.waitForTimeout(400); }
  const w = rows[rows.length - 1].filter((r) => r.watch);
  check('観戦の人がソファと脇に散らばる', w.some((r) => r.seat) && !w.some((r) => !r.seat && r.y <= 7 && r.x > 30 && r.x < 46), JSON.stringify(w.map((r) => [r.id, r.x, r.y, r.seat])));
  const two = rows.map((r) => r.filter((x) => x.say).map((x) => `${x.id}「${x.text}」`)).find((r) => r.length > 1);
  check('台詞は一度に 1 人', most <= 1, `最大 ${most} ${two ?? ''}`);
  if (mode === 'sit') { const v = await page.evaluate(() => { const f = window.__fc.field(); const c = f.cameras.main.worldView; const h = f.actors.get('hero').sprite; return { bottom: c.bottom, hip: h.y, zoom: f.cameras.main.zoom }; }); check('座った主人公とソファの下の端が画面に入る', v.bottom >= 825, JSON.stringify(v)); }
  await until(async () => !(await page.evaluate(() => window.__fc.layer().modal || !!document.querySelector('.dlg-box'))), 8000);
  await page.evaluate(() => { window.__fc.G.state.phaseLeft = 8 * 60000; }); await page.waitForTimeout(3000); await shot('final');
  const before = await st();
  await page.evaluate(() => { window.__fc.G.state.phaseLeft = 100; });
  check('発表とコメントの後、夜になった', await until(async () => (await st()).phase === 'night' && await page.evaluate(() => !document.getElementById('fade')?.classList.contains('on')), 60000), JSON.stringify(await st()));
  const a = await st(); await page.waitForTimeout(700); await shot('night');
  check('廊下へ飛ばず、リビングにいる', a.room === 'dining', JSON.stringify([before, a]));
  if (mode !== 'away') check('見ていた所・席のまま', a.x === before.x && a.y === before.y && a.seat === before.seat);
  else check('スクリーンの前', Math.abs(a.x - 35) + Math.abs(a.y - 8) <= 2);
  check('画面のエラーなし', !errs.length, errs.join(' / '));
  await b.close(); process.exit(bad ? 1 : 0);
})();
