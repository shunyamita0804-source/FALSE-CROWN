// ワード・ファントム（wp、docs/wp.md）の画面確認。iPhone 横画面相当（844×390、IPHONE=1 で 932×430）。実機ではない。
// 開発者メニュー【DAY8】→ 説明 → 演台へ → 出題の順 → 全10問（主人公の出題：受付で 1 枚引いて 2 枚選び、演台で公開。
// 回答：相談・受付で 2 つ目の枠・演台で回答）→ 答え合わせ → 最終順位。締切は早めて進める。npm run build の後
//   IPHONE=1 sh scripts/with-preview.sh node scripts/check-wp.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const STANDS = [{ x: 8, y: 8, dir: 'down' }, { x: 12, y: 9, dir: 'left' }, { x: 11, y: 12, dir: 'up' }, { x: 5, y: 12, dir: 'up' }, { x: 4, y: 9, dir: 'right' }];
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  let total = 0, passed = 0;
  const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
  let n = 0;
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}_${name}.png` }); };
  const snap = () => page.evaluate(() => {
    const G = window.__fc.G, slot = G.state?.match, w = slot?.id === 'wp' ? slot.state : null;
    const r = w?.rounds[w.q];
    return { phase: G.state?.phase, hall: !!G.hall, hallId: G.hall?.slot.id, id: slot?.id, wp: w ? { phase: w.phase, q: w.q, issuer: r?.issuer, shown: !!r?.shown, mine: !!r?.answers.hero, ticket: !!r?.tickets.includes('hero'), hints: !!r?.hints } : null, room: G.state?.actors.hero.pos.room, top: window.__fc.layer().top };
  });
  const tapBtn = async (re) => { const b = page.getByRole('button', { name: re }); const c = await b.count(); for (let i = c - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap(); return true; } } return false; };
  const door = async (from, to) => {
    await page.evaluate(({ from, to }) => {
      const { G, rooms } = window.__fc;
      const a = G.state.actors.hero, d = rooms[from].doors.find((d) => d.to === to);
      a.pos = { room: from, ...d.tiles[0], dir: d.dir }; a.path = []; a.route = []; a.step = undefined;
      G.interact({ kind: 'door', door: d });
    }, { from, to });
    await page.waitForTimeout(1400);
  };
  const toDesk = async () => {
    await door('main_arena', 'reception');
    await page.evaluate(() => {
      const { G, rooms } = window.__fc;
      const ins = rooms.reception.inspects.find((i) => i.event === 'reception_desk');
      G.state.actors.hero.pos = { room: 'reception', x: ins.x, y: ins.y, dir: 'up' };
      G.interact({ kind: 'inspect', ins });
    });
    await page.waitForTimeout(700);
  };
  /** 主人公を自分の演台の後ろへ（検査のため。本編では歩く） */
  const toStand = async (stands) => {
    await page.evaluate((S) => {
      const { G } = window.__fc, st = G.state, w = st.match.state, i = w.order.indexOf('hero'), sp = S[i];
      const h = st.actors.hero;
      h.pos = { room: 'main_arena', x: sp.x, y: sp.y, dir: sp.dir }; h.path = []; h.route = []; h.step = undefined;
    }, stands);
    await page.waitForTimeout(500);
  };
  const act = async (label) => {
    const b = page.locator('.touch-act button');
    for (let i = 0; i < 10; i++) {
      if ((await b.textContent().catch(() => '')).includes(label)) {
        // 行動ボタンは押している間を読む（短いタップだと拾わない）
        const r = await b.boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up();
        await page.waitForTimeout(300);
        return true;
      }
      await page.waitForTimeout(200);
    }
    return false;
  };
  const xHits = async (sel) => page.evaluate((sel) => {
    const x = document.querySelector(sel);
    if (!x) return 'no x';
    const r = x.getBoundingClientRect();
    const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return e === x || x.contains(e) ? 'ok' : `hit ${e?.className}`;
  }, sel);
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /ワード・ファントム/ }).tap();
    let slideShots = 0;
    for (let i = 0; i < 900; i++) {
      const s = await snap().catch(() => ({}));
      if (s.hall && s.hallId === 'wp' && s.phase === 'rules') break;
      if (await page.locator('.vt .wp-slide').count() && slideShots < 7) { const id = await page.locator('.vt .wp-slide').first().evaluate((e) => e.querySelector('[data-f]')?.dataset.f ?? 't'); if (id !== (globalThis.__last ?? '')) { globalThis.__last = id; slideShots++; await shot(`slide_${slideShots}`); } }
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else await tapBtn(/^(次へ|OK|閉じる|始める|はじめる|本番へ|説明を飛ばす|ルールを確認した)$/);
      await page.waitForTimeout(150);
    }
    let s = await snap();
    check('DAY8：説明の後、演台へ歩く時間になる', s.hall && s.phase === 'rules' && s.id === 'wp', JSON.stringify(s));
    check('説明のスライドが出る', slideShots >= 3, String(slideShots));
    const furn = await page.evaluate(() => (window.__fc.sim.furnitureOf('main_arena')?.props ?? []).filter((p) => /high_table/.test(p.src ?? p.img ?? p.asset ?? JSON.stringify(p))).length);
    check('ホールに演台（仮の絵）が 5 台', furn >= 5, String(furn));
    // NPC が演台へ歩き終えるまで進める
    const parked = await page.evaluate((S) => {
      const G = window.__fc.G, st = G.state, w = st.match.state;
      const ok = () => w.order.every((p, i) => p === 'hero' || (st.actors[p].pos.x === S[i].x && st.actors[p].pos.y === S[i].y && !st.actors[p].step));
      for (let k = 0; k < 600 && !ok(); k++) G.tick(100);
      return ok();
    }, STANDS);
    check('NPC は全員、自分の演台へ歩いて着く', parked);
    await page.waitForTimeout(600);
    await shot('arrival');
    await toStand(STANDS);
    check('演台の後ろで「演台に立つ」', await act('演台に立つ'));
    for (let i = 0; i < 60; i++) { s = await snap(); if (s.wp?.phase === 'order' && !s.hall) break; await page.waitForTimeout(300); }
    await page.waitForTimeout(600);
    await shot('order');
    check('出題の順の画面が出る', (await page.locator('.wp-order-item').count()) === 5, JSON.stringify(await snap()));
    let bad = await offscreen(page, '.wp-order-item, .wp-screen .btn');
    check('出題の順が画面の中', !bad.length, bad.slice(0, 3).join(' | '));
    await tapBtn(/^次へ$/);
    let issued = 0, answered = 0, reveals = 0, ticketTried = false, talkTried = false, npcIssueSeen = false, boardTried = false;
    const t0 = Date.now();
    for (let k = 0; k < 1500 && Date.now() - t0 < 420_000; k++) {
      s = await snap();
      if (!s.wp || s.wp.phase === 'done') break;
      const w = s.wp;
      if (w.phase === 'order' || w.phase === 'reveal') {
        if (w.phase === 'reveal' && reveals++ < 1) {
          await page.waitForTimeout(500); await shot(`reveal_q${w.q + 1}`);
          bad = await offscreen(page, '.wp-result, .wp-row, .wp-screen .btn');
          check('答え合わせが画面の中', !bad.length, bad.slice(0, 3).join(' | '));
        }
        await tapBtn(/^次へ$/); await page.waitForTimeout(400); continue;
      }
      if (!s.hall) { await page.waitForTimeout(300); continue; }
      if (w.phase === 'issue' && w.issuer === 'hero') {
        if (!w.hints) {
          await page.waitForTimeout(500);
          if (issued === 0) await shot('issue_hero_hall');
          await toDesk();
          const opened = await page.locator('.wp-pick').isVisible().catch(() => false);
          check('出題者：受付係に話すと出題カードの画面が開く', opened);
          if (issued === 0) {
            await shot('pick_cards');
            check('出題カードの×がその位置で押せる', (await xHits('.wp-pick-panel .panel-x')) === 'ok', await xHits('.wp-pick-panel .panel-x'));
            bad = await offscreen(page, '.wp-facedown, .wp-pick-panel');
            check('裏向きの 20 枚が画面の中', !bad.length && (await page.locator('.wp-facedown').count()) === 20, bad.slice(0, 3).join(' | '));
          }
          await page.locator('.wp-facedown').nth(3).tap();
          await page.waitForTimeout(400);
          await page.locator('.wp-hint-btn.r-B').first().tap();
          await page.locator('.wp-hint-btn.r-C').first().tap();
          await page.waitForTimeout(300);
          if (issued === 0) {
            await shot('pick_hints');
            bad = await offscreen(page, '.wp-hint-btn, .wp-pick-ok, .wp-topic');
            check('お題と 18 枚と「この2枚で決める」が画面の中', !bad.length && (await page.locator('.wp-hint-btn').count()) === 18, bad.slice(0, 3).join(' | '));
          }
          await page.locator('.wp-pick-ok').tap();
          await page.waitForTimeout(400);
          await tapBtn(/^この2枚で決める$/);
          await page.waitForTimeout(600);
          s = await snap();
          check('2 枚を決めると閉じる（公開はまだ）', s.wp.hints && !s.wp.shown && !(await page.locator('.wp-pick').count()), JSON.stringify(s.wp));
          await door('reception', 'main_arena');
        }
        await toStand(STANDS);
        check('演台で「公開する」', await act('公開する'));
        await page.waitForTimeout(600);
        s = await snap();
        check('公開すると回答の段になる', s.wp.phase === 'answer' && s.wp.shown, JSON.stringify(s.wp));
        if (issued === 0) { await shot('issuer_answer_hall'); }
        issued++;
        continue;
      }
      if (w.phase === 'issue') {
        // NPC の出題者：受付へ歩いて選び、演台へ戻って公開する
        const r = await page.evaluate(() => {
          const G = window.__fc.G, st = G.state, w = st.match.state, iss = w.rounds[w.q].issuer;
          let visited = false;
          for (let k = 0; k < 900 && w.phase === 'issue'; k++) { G.tick(100); if (st.actors[iss].pos.room === 'reception') visited = true; }
          return { visited, phase: w.phase };
        });
        if (!npcIssueSeen) { npcIssueSeen = true; check('NPC の出題者は受付へ歩いて選び、演台で公開する', r.visited && r.phase === 'answer', JSON.stringify(r)); await page.waitForTimeout(400); await shot('npc_issued'); }
        await page.waitForTimeout(300);
        continue;
      }
      if (w.phase === 'answer' && w.issuer !== 'hero' && !w.mine) {
        if (!talkTried) {
          talkTried = true;
          const npc = await page.evaluate(() => {
            const G = window.__fc.G, st = G.state, w = st.match.state, iss = w.rounds[w.q].issuer;
            const id = w.players.find((p) => p !== 'hero' && p !== iss);
            const a = st.actors[id];
            st.actors.hero.pos = { room: 'main_arena', x: a.pos.x, y: a.pos.y + 1, dir: 'up' };
            void G.ui.talkTo(id, { match: st.match });
            return id;
          });
          await page.waitForTimeout(900);
          await shot('talk_menu');
          check('回答者どうしの会話に「何だと思う？」「自分の予想を話す」', (await page.getByRole('button', { name: /何だと思う？$/ }).count()) > 0 && (await page.getByRole('button', { name: /自分の予想を話す$/ }).count()) > 0, npc);
          await tapBtn(/何だと思う？$/);
          await page.waitForTimeout(900);
          await shot('talk_ask');
          for (let i = 0; i < 6; i++) { const t0 = await snap(); if (t0.top === 'hallPanel' || !t0.top) break; const x = page.locator('.talk-cmd-x, .talk .closex, [aria-label="会話を終える"]').first(); if (await x.isVisible().catch(() => false)) await x.tap(); else await page.mouse.click(400, 200); await page.waitForTimeout(400); }
        }
        if (!boardTried) {
          boardTried = true;
          await tapBtn(/^得点$/);
          await page.waitForTimeout(500);
          await shot('board');
          const xr = await xHits('.choose-dlg .panel-x, .dialog .panel-x');
          check('得点の一覧の×がその位置で押せる', xr === 'ok', xr);
          await page.locator('.choose-dlg .panel-x, .dialog .panel-x').first().tap().catch(() => {});
          await page.waitForTimeout(300);
        }
        if (!ticketTried) {
          ticketTried = true;
          const have = await page.evaluate(() => window.__fc.G.state.actors.hero.pieces);
          await toDesk();
          await shot('desk');
          const ok = await tapBtn(/2つ目の回答枠/);
          await page.waitForTimeout(600);
          s = await snap();
          const after = await page.evaluate(() => window.__fc.G.state.actors.hero.pieces);
          check('受付で 2 つ目の回答枠を買える（メダル 1 枚）', have < 1 || (ok && s.wp.ticket && after === have - 1), JSON.stringify({ have, after, ticket: s.wp.ticket }));
          await shot('desk_bought');
          for (let i = 0; i < 4; i++) { if (!(await tapBtn(/^(閉じる|OK|用はない|立ち去る)$/))) break; await page.waitForTimeout(300); }
          await door('reception', 'main_arena');
        }
        await toStand(STANDS);
        if (!(await act('回答する'))) { check('演台で「回答する」', false); break; }
        await page.waitForTimeout(400);
        if (answered === 0) await shot('answer_type');
        await page.locator('.type-dock-input').fill('くるま');
        await page.locator('.type-dock-ok').tap();
        await page.waitForTimeout(300);
        s = await snap();
        if (s.wp.ticket && await page.locator('.type-dock-input').isVisible().catch(() => false)) { await page.locator('.type-dock-input').fill('でんしゃ'); await page.locator('.type-dock-ok').tap(); await page.waitForTimeout(300); }
        if (answered === 0) await shot('answer_confirm');
        await tapBtn(/^確定する$/);
        await page.waitForTimeout(500);
        s = await snap();
        if (answered === 0) { check('演台で答えを書いて確定できる', s.wp.mine, JSON.stringify(s.wp)); await shot('answered_hall'); bad = await offscreen(page, '.hall-side, .hall-side .btn, .hud-match'); check('会場の札とボタンが画面の中', !bad.length, bad.slice(0, 3).join(' | ')); }
        answered++;
        continue;
      }
      // 待つだけ：締切を早める
      await page.evaluate(() => { const sl = window.__fcSlot; if (sl && sl.stageLeft > 400) sl.stageLeft = 400; });
      await page.waitForTimeout(500);
    }
    s = await snap();
    await page.waitForTimeout(600);
    await shot('final');
    check('全10問を終えて最終順位が出る', s.wp?.phase === 'done' && (await page.locator('.wp-score-row').count()) >= 5, JSON.stringify(s));
    check('主人公も 2 回出題した', issued === 2, String(issued));
    bad = await offscreen(page, '.wp-score-row');
    check('最終順位が画面の中', !bad.length, bad.slice(0, 3).join(' | '));
  } catch (e) {
    check('途中で止まらない', false, String(e).slice(0, 300));
    await shot('error');
  }
  check('画面のエラーが無い', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(`${passed}/${total}`);
  if (passed !== total) process.exitCode = 1;
  await browser.close();
})();
