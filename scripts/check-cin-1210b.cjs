// インサイト 12-10 夜の実機指摘（個別チャットの並び・会議室のカメラとスクリーン・ヒントの買い出しの帰り・メダル配分）を画面で確かめる。
// Playwright の iPhone 横画面相当（実機ではない）。npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-1210b.cjs [保存先] [before]
// before を付けると、直す前の版でも落ちないよう、写真だけ撮って確認は数えない。
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const before = process.argv[3] === 'before';
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, qi: x.qi, stage: x.stage, hero: x.team.hero || null }; });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(400);
    const s = await st();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
    if (s.phase === 'prep' || s.phase === 'plan' || s.phase === 'break') { await page.evaluate(() => { document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); const s = window.__fcSlot.state; for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } }); await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
    if (s.phase === 'answer') break;
  }
  for (let i = 0; i < 10; i++) { const open = await page.evaluate(() => { const e = document.querySelector('.cin-shot-layer'); e?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return !!e; }); if (!open && i > 2) break; await page.waitForTimeout(300); }
  await page.waitForTimeout(3500);
  const s0 = await st();
  const rooms = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' };
  // ① 会議室 A・B・C：部屋名の札とカメラ・スクリーンの文字（部屋ごとに主人公を置いて写す）
  for (const tid of ['A', 'B', 'C']) {
    await page.evaluate((rid) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: 10, y: 3 }); }, rooms[tid]);
    await page.waitForTimeout(1800);
    await shot(`room_${tid}`);
    // スクリーンの文字の左端が、枠の内側にあるか（DOM ではなく描画なので、FieldScene が出す値を見る）
    const m = await page.evaluate(() => {
      const w = [...document.querySelectorAll('.cin-wall')].find((e) => e.getBoundingClientRect().width > 0);
      if (!w) return null;
      const box = w.getBoundingClientRect();
      const kids = [...w.querySelectorAll('.cin-wall-title > *, .cin-wall-lane, .cin-lboard')].map((e) => ({ c: e.className, r: e.getBoundingClientRect() }));
      const out = kids.filter((k) => k.r.left < box.left - 1 || k.r.right > box.right + 1 || k.r.top < box.top - 1 || k.r.bottom > box.bottom + 1).map((k) => k.c);
      // 左の文字（見出し）の右端と、右の表の左端が重ならない
      const title = w.querySelector('.cin-wall-title')?.getBoundingClientRect();
      const q = w.querySelector('.cin-wall-q')?.getBoundingClientRect();
      const board = w.querySelector('.cin-lboard, .cin-board')?.getBoundingClientRect();
      const texts = [...w.querySelectorAll('.cin-wall-title > *')].map((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
      const clipped = texts.filter((x) => x.sw > x.cw + 1).length;
      const overlap = (title && q && title.right > q.left + 1) || (q && board && q.right > board.left + 1);
      return { ok: !out.length && !overlap && !clipped, out, overlap: !!overlap, clipped, w: Math.round(box.width) };
    });
    if (!before) check(`会議室 ${tid}：スクリーンの文字が枠に収まり、表と重ならない`, m && m.ok, JSON.stringify(m));
  }
  // 自分の会議室へ戻って座る
  const room = rooms[s0.hero];
  for (let k = 0; k < 6; k++) {
    if (await page.locator('.cin-chat').isVisible().catch(() => false)) break;
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== rid) sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, room);
    await page.waitForTimeout(1500);
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (!G.state.actors.hero.seat) for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, room);
    await page.waitForTimeout(900);
    if (!(await page.locator('.cin-chat').isVisible().catch(() => false))) await tapIf(/^相談の画面を開く$/);
    await page.waitForTimeout(500);
  }
  check('相談の画面が開く', await page.locator('.cin-chat').isVisible().catch(() => false));
  await shot('consult');
  // ①' 受け取ったヒントの報告：別チームの人から届いたヒントが報告の選択肢の一番上に出る。会場の時間は「受付で買う」ボタンが無い
  if (!before) {
    const from = await page.evaluate(() => { const s = window.__fcSlot.state; const me = s.team.hero; const o = s.players.find((x) => x !== 'hero' && s.team[x] && s.team[x] !== me); (s.xhints ??= []).push({ q: s.qi, stage: s.stage, lane: s.focus?.hero ?? s.teams.find((x) => x.members.includes('hero')).cur ?? 0, from: o, to: 'hero', text: '泳ぐ' }); window.__fcRender?.(); return o; });
    await tapIf(/^ヒント$/); await page.waitForTimeout(500);
    await shot('hint_menu');
    const buy = await page.locator('.choose-dlg button', { hasText: '受付で買う' }).count();
    check('会場の時間のヒントの画面に「受付で買う」が無い', buy === 0, `buy=${buy}`);
    await tapIf(/^チームに報告する$/); await page.waitForTimeout(500);
    await shot('report_menu');
    const firstBtn = await page.evaluate(() => document.querySelector('.choose-dlg .choices button')?.textContent ?? '');
    check('報告の選択肢の一番上は受け取ったヒント（誰から・どのチームか付き）', /泳ぐ/.test(firstBtn) && /から/.test(firstBtn), firstBtn);
    await page.locator('.choose-dlg .choices button').first().tap(); await page.waitForTimeout(600);
    const told = await page.evaluate(() => { const s = window.__fcSlot.state; return s.log.filter((x) => x.kind === 'report' && x.who === 'hero').map((x) => `${x.text}:${x.info ?? ''}:${x.reason ?? ''}`); });
    check('選ぶとチームに報告され、どのチームのヒントかが付く', told.some((x) => x.startsWith('泳ぐ:') && x.endsWith(':heard')), JSON.stringify(told));
    await shot('report_done');
    void from;
  }
  // ② ヒントの買い出し：仲間に頼む → 受付へ → 戻ったら共有するか黙るか（黙ったら問い詰めの件に出る）
  const ask = await page.evaluate(() => {
    const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero'));
    const mate = tm.members.find((m) => m !== 'hero');
    window.__fcSubmit({ t: 'askbuy', to: mate });
    s.acts = {}; const r = window.__fcNpc(mate, { t: 'buy' });
    return { mate, r };
  });
  // 早送り：40 秒で戻る
  let back = null;
  for (let t = 0; t < 70 && !back; t++) {
    await page.waitForTimeout(1000);
    back = await page.evaluate((mate) => { const s = window.__fcSlot.state; const e = s.log.find((x) => x.kind === 'back' && x.who === mate); if (!e) return null; const i = s.log.indexOf(e); return { after: s.log.slice(i, i + 4).map((x) => `${x.kind}:${x.who}:${x.text ?? ''}`), errand: (s.errands ?? []).find((x) => x.who === mate) ?? null }; }, ask.mate);
  }
  await page.waitForTimeout(1500);
  await shot('errand_back');
  const after = await page.evaluate((mate) => { const s = window.__fcSlot.state; return { errand: (s.errands ?? []).find((x) => x.who === mate) ?? null, report: s.log.some((x) => x.kind === 'report' && x.who === mate), chat: [...document.querySelectorAll('.cin-chat > *')].slice(-4).map((e) => e.textContent) }; }, ask.mate);
  if (!before) check('戻った仲間は、報告するか・黙るか・言い訳するかが決まる（何も起きないままにならない）', after.errand && (after.report || ['quiet', 'met', 'nobuy'].includes(after.errand.kind)), JSON.stringify(after));
  // 黙った・言い訳した時は「問い詰める」に件が出る
  if (!before && after.errand && !after.report) {
    const topics = await page.evaluate(() => (window.__fcView?.()?.grillTopics ?? []).map((x) => x.kind));
    check('黙って戻った件は問い詰めの件に出る', topics.includes('errand'), JSON.stringify(topics));
  }
  // ③ メダル配分：配分の欄が見えたまま、チャットを読んでいる位置が保たれる・▲を押しても画面が上に戻らない
  await page.evaluate(() => {
    const st = window.__fcSlot.state;
    const tm = st.teams.find((x) => x.members.includes('hero'));
    tm.status = 'split'; tm.solvedStage = st.stage; tm.adopted.push({ stage: st.stage, cid: null, text: null, ok: true });
    tm.split = { pool: 30, offer: null, resp: {}, offers: {}, final: null, how: null, nextId: 1 };
    for (let i = 0; i < 18; i++) st.log.push({ q: st.qi, stage: st.stage, team: tm.id, who: tm.members[1 + (i % 3)], kind: 'pass' });
    window.__fcRender?.();
  });
  await page.waitForSelector('.cin-splitbox', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(600);
  await shot('split_open');
  const vis = () => page.evaluate(() => { const e = document.querySelector('.cin-splitbox'); if (!e) return null; const r = e.getBoundingClientRect(); const sc = document.querySelector('.cin-screen'); const cs = getComputedStyle(sc); const ch = document.querySelector('.cin-chat'); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, screenTop: sc.scrollTop, sh: sc.scrollHeight, chh: sc.clientHeight, ov: cs.overflowY, cls: sc.className, chat: ch.clientHeight, chatMin: getComputedStyle(ch).minHeight, par: sc.parentElement.className, parH: sc.parentElement.clientHeight }; });
  const v1 = await vis();
  if (!before) check('配分の欄が画面の中に見えている（スクロールしなくてよい）', v1 && v1.bottom <= v1.vh && v1.top >= 0, JSON.stringify(v1));
  // チャットを少し上に戻して読む → ▲を押す → チャットの位置と画面の位置がそのまま
  await page.evaluate(() => { const c = document.querySelector('.cin-chat'); c.scrollTop = Math.max(0, c.scrollHeight - c.clientHeight - 120); c.dispatchEvent(new Event('scroll')); });
  await page.waitForTimeout(300);
  const c1 = await page.evaluate(() => document.querySelector('.cin-chat').scrollTop);
  await page.locator('.cin-step.up').first().tap().catch(() => {});
  await page.waitForTimeout(500);
  await page.locator('.cin-step.down').nth(1).tap().catch(() => {});
  await page.waitForTimeout(500);
  const c2 = await page.evaluate(() => document.querySelector('.cin-chat').scrollTop);
  const v2 = await vis();
  if (!before) check('分け前を動かしてもチャットの位置が戻らない', Math.abs(c2 - c1) < 4, JSON.stringify({ c1, c2 }));
  if (!before) check('分け前を動かしても画面が上に戻らない（配分の欄が同じ所）', v1 && v2 && Math.abs(v1.top - v2.top) < 4, JSON.stringify({ v1, v2 }));
  await shot('split_after_tap');
  // 新しい発言が来ても、過去を読んでいる間は動かない
  await page.evaluate(() => { const st = window.__fcSlot.state; const tm = st.teams.find((x) => x.members.includes('hero')); st.log.push({ q: st.qi, stage: st.stage, team: tm.id, who: tm.members[1], kind: 'pass' }); window.__fcRender?.(); });
  await page.waitForTimeout(600);
  const c3 = await page.evaluate(() => document.querySelector('.cin-chat').scrollTop);
  if (!before) check('新しい発言が来ても、読んでいる位置のまま', Math.abs(c3 - c1) < 4, JSON.stringify({ c1, c3 }));
  // 配分を戻す（個別チャットを写すため）
  await page.evaluate(() => { const st = window.__fcSlot.state; const tm = st.teams.find((x) => x.members.includes('hero')); tm.status = 'solving'; tm.split = null; window.__fcRender?.(); });
  await page.waitForTimeout(400);
  // ④ 個別チャット：最後にやりとりした順
  const order = await page.evaluate(() => {
    const s = window.__fcSlot.state;
    const others = s.players.filter((x) => x !== 'hero');
    const pick = others[others.length - 1];
    (s.pms ??= []).push({ id: 9000 + s.pms.length, q: s.qi, stage: s.stage, phase: s.phase, from: pick, to: 'hero', key: 'cin.pm.n.hi', read: false });
    return pick;
  });
  await page.evaluate(() => window.__fcOpenPm?.());
  await tapIf(/^個別チャット/);
  await page.waitForTimeout(900);
  await shot('pm_list');
  const first = await page.evaluate(() => document.querySelector('.pm-list .pm-row')?.dataset.id ?? null);
  if (!before) check('個別チャットの一覧：最後に届いた人がいちばん上', first === order, JSON.stringify({ first, order }));
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await b.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
