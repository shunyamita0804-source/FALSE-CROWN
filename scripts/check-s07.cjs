// 監獄棟の遊び 2 つ（食卓の「嘘つきダイス」S07・運動の一角の「腕立て勝負」S08、2026-12-01）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 共同牢の食卓の右端を調べる → 誘う相手を選ぶ（同じ部屋の人だけ、1〜3 人）→ 初めては説明と練習 → 本番 → 結果と打ち解け（1 日 1 回）
// - 本番の手は開発版の「CPU と同じ考え方の手」（__fcHint）を読み、画面のタップで入力する。画面がスクロールなしで収まるか
// npm run build の後、sh scripts/with-preview.sh node scripts/check-s07.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/s07_${n}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const st = () => page.evaluate(() => { const s = window.__fcSlot && window.__fcSlot.state; return s ? JSON.parse(JSON.stringify(s)) : null; });
  const hint = () => page.evaluate(() => window.__fcHint && window.__fcHint());
  const M = (sel) => page.locator(`.match ${sel}`);
  const fits = () => page.evaluate(() => { const m = document.querySelector('.match-main'); return m ? m.scrollHeight <= m.clientHeight + 2 && m.scrollWidth <= m.clientWidth + 2 : false; });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.evaluate(() => document.querySelectorAll('details.dev-sec').forEach((d) => { d.open = true; }));
  await page.locator('details.dev-sec').getByRole('button', { name: /^DAY1 朝・遊戯室/ }).first().tap(); await W(2500);
  const A = 'npc_06_kiryu', B = 'npc_03_kurose';
  await page.evaluate(([A, B]) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 300000;
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; a.busyUntil = 1e15; }
    for (const id of ['hero', A, B]) { s.actors[id].house = 'prison'; }
    sim.placeIn(s, 'hero', 'prison_cells', { x: 20, y: 12 }); s.actors.hero.pos.dir = 'left';
    sim.placeIn(s, A, 'prison_cells', { x: 24, y: 11 }); sim.placeIn(s, B, 'prison_cells', { x: 25, y: 13 });
    for (const [id, a] of Object.entries(s.actors)) if (id !== 'hero' && id !== A && id !== B && a.pos.room === 'prison_cells') sim.placeIn(s, id, 'dining');
  }, [A, B]);
  await W(2500);
  await shot('01_table');
  const tgt = await page.evaluate(() => { const a = window.__fc.G.field.findTarget(); return a ? { kind: a.kind, id: a.ins?.id } : null; });
  check('食卓の右端（横 20・縦 12）で左を向くと「調べる」の対象が嘘つきダイス', tgt && tgt.id === 'cells_dice', JSON.stringify(tgt));
  await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.prison_cells.inspects.find((i) => i.id === 'cells_dice'); G.interact({ kind: 'inspect', ins }); });
  await W(700);
  await shot('02_invite');
  check('誘う画面：共同牢にいる 2 人が候補に出る', await page.locator(`.subhub-opp[data-opp="${A}"]`).count() === 1 && await page.locator(`.subhub-opp[data-opp="${B}"]`).count() === 1);
  const startDis = await page.locator('.dice-start').isDisabled();
  await page.locator(`.subhub-opp[data-opp="${A}"]`).tap(); await W(150);
  await page.locator(`.subhub-opp[data-opp="${B}"]`).tap(); await W(150);
  check('誰も選んでいない時は始められない。2 人を選ぶと始められる', startDis && !(await page.locator('.dice-start').isDisabled()));
  const before = await page.evaluate(([A]) => { const s = window.__fc.G.state; return { left: s.phaseLeft, like: s.actors[A].rel.hero ? s.actors[A].rel.hero.like : 0 }; }, [A]);
  await page.locator('.dice-start').tap(); await W(900);
  // 説明 3 画面 → 練習（上げると説明、ダウトで終わる）→ 本番へ
  let maxLen = 0;
  for (let i = 0; i < 3; i++) { maxLen = Math.max(maxLen, (await page.locator('.tut-text').innerText()).length); if (i === 1) await shot('03_tut2'); await page.getByRole('button', { name: /次へ|練習へ/ }).tap(); await W(250); }
  check('説明は 3 画面で、1 画面の文は 120 文字以内', maxLen > 0 && maxLen <= 120, String(maxLen));
  await page.locator('.tut').getByRole('button', { name: '5 個以上' }).tap(); await W(200);
  const mid = await page.getByRole('button', { name: '本番へ', exact: true }).count() === 0;
  await page.locator('.tut').getByRole('button', { name: /ダウト/ }).tap(); await W(300);
  await shot('04_prac');
  check('練習：上げても終わらず、ダウトで終わる', mid && await page.getByRole('button', { name: '本番へ', exact: true }).count() === 1);
  await page.getByRole('button', { name: '本番へ', exact: true }).tap(); await W(900);
  let fitOk = true; let shotBid = false; let shotShow = false; let heroBids = 0; let heroCalls = 0;
  for (let g = 0; g < 400; g++) {
    const s = await st(); if (!s || s.phase === 'done') break;
    const mv = await hint(); if (!mv) { await W(150); continue; }
    if (mv.t === 'ok') { if (!shotShow) { await shot('06_show'); shotShow = true; fitOk = fitOk && await fits(); } await M('.sg-ok').tap(); await W(250); continue; }
    if (!shotBid) { await shot('05_bid'); shotBid = true; fitOk = fitOk && await fits(); }
    if (mv.t === 'call') { await M('.ld-call').tap(); heroCalls++; await W(300); continue; }
    await M(`.ld-face[data-face="${mv.f}"]`).tap(); await W(60);
    for (let k = 0; k < 20; k++) { const n = Number((await M('.ld-n').innerText()).match(/\d+/)[0]); if (n === mv.n) break; await M(n < mv.n ? '.ld-plus' : '.ld-minus').tap(); await W(40); }
    await M('.ld-go').tap(); heroBids++; await W(300);
  }
  const fin = await st();
  await shot('07_end');
  check('本番：宣言とダウトを指で入力して、最後まで遊べる（勝つのは 1 人）', fin && fin.phase === 'done' && fin.count.filter((c) => c > 0).length === 1 && heroBids + heroCalls > 0, `bids=${heroBids} calls=${heroCalls}`);
  check('本番：画面がスクロールなしで収まる', fitOk);
  await page.getByRole('button', { name: /結果へ|結果を見る|次へ/ }).last().tap(); await W(700);
  await shot('08_result');
  const txt = await page.locator('body').innerText();
  const after = await page.evaluate(([A]) => { const s = window.__fc.G.state; return { left: s.phaseLeft, like: s.actors[A].rel.hero.like, flag: !!s.flags[`sub:s07:${s.day}`], match: s.match }; }, [A]);
  check('結果：勝ち負けと「打ち解けた」が出る。20 分進み、好意が上がる（1 日 1 回の印）', /嘘つきダイス　結果/.test(txt) && txt.includes('打ち解けた') && before.left - after.left >= 20000 && after.like > before.like && after.flag && after.match === null, `${before.left - after.left} like ${before.like}→${after.like}`);
  // ---- 腕立て勝負（S08）：マットの前で調べる → 相手を 1 人 → 説明と練習（3 回成功）→ 本番 20 秒 → 結果 ----
  await page.getByRole('button', { name: '次へ' }).last().tap().catch(() => {}); await W(500);
  await page.evaluate(([A]) => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 300000; sim.placeIn(s, 'hero', 'prison_cells', { x: 2, y: 14 }); s.actors.hero.pos.dir = 'up'; sim.placeIn(s, A, 'prison_cells', { x: 4, y: 15 }); }, [A]);
  await W(1800);
  await shot('10_mat');
  const tg2 = await page.evaluate(() => { const a = window.__fc.G.field.findTarget(); return a ? { kind: a.kind, id: a.ins?.id } : null; });
  check('運動用のマットの上（横 2・縦 14）で「調べる」の対象が腕立て勝負', tg2 && tg2.id === 'cells_pushup', JSON.stringify(tg2));
  await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.prison_cells.inspects.find((i) => i.id === 'cells_pushup'); G.interact({ kind: 'inspect', ins }); });
  await W(700);
  await shot('11_pick');
  const b2 = await page.evaluate(([A]) => { const s = window.__fc.G.state; return { left: s.phaseLeft, like: s.actors[A].rel.hero.like }; }, [A]);
  await page.locator(`.subhub-opp[data-opp="${A}"]`).tap(); await W(900);
  for (let i = 0; i < 2; i++) { await page.getByRole('button', { name: /次へ|練習へ/ }).tap(); await W(250); }
  // 計器の印が枠に入った時に押す
  const pressInZone = async (root, until) => {
    for (let k = 0; k < 3000; k++) {
      const r = await page.evaluate((root) => { const m = document.querySelector(`${root} .pu-mark`); const z = document.querySelector(`${root} .pu-zone`); const b = document.querySelector(`${root} .pu-bar`); if (!m || !z || !b) return null; const mb = m.getBoundingClientRect(); const zb = z.getBoundingClientRect(); const inZ = mb.top + mb.height / 2 >= zb.top + 4; if (inZ) document.querySelector(`${root} .pu-press`).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return { inZ, n: Number(document.querySelector(`${root} .pu-count`).textContent) }; }, root);
      if (await until(r)) return r;
      await W(r && r.inZ ? 160 : 15);
    }
    return null;
  };
  const pr = await pressInZone('.tut', async () => await page.getByRole('button', { name: '本番へ', exact: true }).count() === 1);
  await shot('12_prac');
  check('練習：枠の中で 3 回押すと「本番へ」が出る', pr && pr.n >= 3, JSON.stringify(pr));
  await page.getByRole('button', { name: '本番へ', exact: true }).tap(); await W(900);
  await shot('13_start');
  await M('.pu-start').tap(); await W(300);
  let midShot = false;
  await pressInZone('.match', async (r) => { if (r && r.n >= 4 && !midShot) { midShot = true; await shot('14_go'); } return (await st())?.phase !== 'go'; });
  const fit2 = await fits();
  await W(600);
  const f2 = await st();
  await shot('15_show');
  check('本番：20 秒で終わり、両方の回数が出る（主人公は画面の操作の回数）', f2 && f2.phase !== 'go' && f2.reps.every((x) => typeof x === 'number') && f2.reps[f2.players.indexOf('hero')] >= 3 && f2.reps[f2.players.indexOf('hero')] <= 20, JSON.stringify(f2 && f2.reps));
  check('本番：画面がスクロールなしで収まる', fit2);
  await M('.sg-ok').tap().catch(() => {}); await W(600);
  await page.getByRole('button', { name: /結果へ|結果を見る|次へ/ }).last().tap().catch(() => {}); await W(700);
  await shot('16_result');
  const txt2 = await page.locator('body').innerText();
  const a2 = await page.evaluate(([A]) => { const s = window.__fc.G.state; return { left: s.phaseLeft, like: s.actors[A].rel.hero.like, flag: !!s.flags[`sub:s08:${s.day}`] }; }, [A]);
  check('結果：「腕立て勝負　結果」と打ち解け。20 分進む', /腕立て勝負　結果/.test(txt2) && txt2.includes('打ち解けた') && b2.left - a2.left >= 20000 && a2.like > b2.like && a2.flag, `${b2.left - a2.left}`);
  check('ページのエラーが無い', errs.length === 0, errs.join(' / '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
