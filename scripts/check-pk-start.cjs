// クラウン・ホールデム（DAY9）の始まり：説明のスライド → 受付でメダルをチップに → 卓の席につく → 練習 2 回 → 本番の最初の画面。
// 主人公は setRouteTo で実際に歩かせる（瞬間移動しない）。Playwright の iPhone 横画面相当。実機ではない。
// npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-pk-start.cjs <写真の保存先>
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const fs = require('fs');
const dir = process.argv[2] || '/tmp/pk-start'; fs.mkdirSync(dir, { recursive: true });
(async () => {
  const b = await chromium.launch(), p = await (await newPhoneContext(b)).newPage(), errors = []; let no = 0;
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = async (n) => { await p.screenshot({ path: `${dir}/${String(++no).padStart(3, '0')}_${n}.jpg`, type: 'jpeg', quality: 84 }); };
  const tapText = async (re) => { const bs = p.getByRole('button', { name: re }); for (let n = await bs.count() - 1; n >= 0; n--) { const x = bs.nth(n); if (await x.isVisible() && await x.isEnabled()) { await x.tap({ timeout: 1500 }).catch(() => {}); return true; } } return false; };
  const walk = async (room, x, y, near) => {
    for (let i = 0; i < 400; i++) {
      if (near && await near()) return true;
      const at = await p.evaluate(([room, x, y]) => { const { G, sim } = window.__fc, a = G.state.actors.hero, idle = !a.step && !a.path.length && !a.route.length; if (a.pos.room === room && a.pos.x === x && a.pos.y === y && idle) return true; if (idle) sim.setRouteTo(G.state, a, room, { x, y }); return false; }, [room, x, y]);
      if (at) return true; await p.waitForTimeout(120);
    }
    return false;
  };
  try {
    await p.goto(process.env.PK_URL || 'http://localhost:4173/FALSE-CROWN/');
    await p.getByText('開発者メニュー', { exact: true }).tap({ timeout: 60000 });
    await p.getByRole('button', { name: /クラウン・ホールデム/ }).first().tap();
    let last = '';
    for (let i = 0; i < 400; i++) {
      const s = await p.evaluate(() => { const g = window.__fc.G.state; return { flags: Object.keys(g?.flags ?? {}).filter((k) => /^pk(Told|Sat|Trained)/.test(k)), hall: !!window.__fc.G.hall, slide: document.querySelector('.vt')?.innerText?.slice(0, 40) ?? '' }; });
      if (s.hall) break;
      if (s.slide && s.slide !== last) { last = s.slide; await p.waitForTimeout(700); await shot('slide'); }
      await tapText(/^(次へ|ルールを確認した|本番へ|練習せず本番へ|スタート|始める|競技を始める|OK)$/); await p.waitForTimeout(220);
    }
    await p.waitForTimeout(1500); await shot('hall');
    await p.waitForTimeout(4000); await shot('hall_walk');
    const svc = await p.evaluate(() => window.__fc.reception.SERVICE_TILE);
    console.log('受付へ', await walk('reception', svc.x, svc.y)); await shot('reception');
    await p.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; }); await p.waitForTimeout(400); await shot('reception_up');
    for (let i = 0; i < 20 && !(await p.locator('.pk-desk').count()); i++) { await p.keyboard.press('Enter'); await p.waitForTimeout(250); }
    if (!(await p.locator('.pk-desk').count())) throw Error('受付の画面が開かない');
    await p.waitForTimeout(500); await shot('desk');
    await p.locator('.pk-desk .stp').first().tap(); await p.waitForTimeout(200); await shot('desk_minus');
    await p.locator('.pk-desk [data-k="exGo"]').tap(); await p.waitForTimeout(500); await shot('desk_done');
    await walk('main_arena', 18, 15, () => p.getByRole('button', { name: "座る" }).first().isVisible()); console.log('卓へ'); await p.waitForTimeout(1500); await shot('table');
    console.log('席', await tapText(/^(座る|替えずに席につく)$/));
    for (let i = 0; i < 60 && !(await p.locator('.pks').count()); i++) { await p.waitForTimeout(200); if (i % 10 === 9) await tapText(/^(座る|替えずに席につく)$/); }
    let guide = '';
    for (let i = 0; i < 1500; i++) {
      const s = await p.evaluate(() => { const r = document.querySelector('.pks'); return { on: !!r && !!document.querySelector('.pk-practice'), busy: !!r?.dataset.busy, tut: document.querySelector('.pks-tut p')?.textContent ?? '', key: document.querySelector('.pks .guide')?.dataset.k ?? '', go: document.querySelector('.pks [data-k="raiseGo"]') ? 'raiseGo' : document.querySelector('.pks [data-k="next"]') ? 'next' : '' }; });
      if (!s.on) break;
      if (s.tut && s.tut !== guide && !s.busy) { guide = s.tut; await p.waitForTimeout(350); await shot('practice'); }
      if (process.env.PK_FILM && i % 5 === 0) await shot('film');
      if (!s.busy && (s.go || s.key)) { await p.locator(`.pks [data-k="${s.go || s.key}"]`).first().tap({ timeout: 1000 }).catch(() => {}); if (s.key === 'raise' && !s.go) { await p.waitForTimeout(200); await shot('practice_raise'); } }
      await p.waitForTimeout(110);
    }
    await p.waitForTimeout(2500); await shot('match');
    const r = await p.evaluate(() => { const s = window.__fcSlot?.state; return s && { phase: s.phase, chips: s.chips, ex: s.exchanged, medals: Object.fromEntries(s.players.map((q) => [q, window.__fc.G.state.actors[q].pieces])) }; });
    console.log(JSON.stringify(r)); if (!r) throw Error('本番が始まらない'); if (errors.length) throw Error(errors.join('\n')); console.log('OK');
  } catch (e) { await shot('fail'); throw e; } finally { await b.close(); }
})().catch((e) => { console.error(String(e).slice(0, 600)); process.exit(1); });
