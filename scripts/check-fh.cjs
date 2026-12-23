// フォールス・ハンド（fh、docs/fh.md）の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430）。実機ではない。
// 開発者メニュー【DAY5】→ 受付でカード → 大画面の説明（練習）→ 会場（対戦する・話す）→ 手札の画面（札は選べない）
// → 締切で対戦画面（相手が上・自分が下、札を選ぶ・これで出す）→ めくる → 結果 → 最後まで。
// 時間は締切を早めて進める（会場を歩く 60 秒を待たない）。npm run build の後
//   IPHONE=1 sh scripts/with-preview.sh node scripts/check-fh.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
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
    const G = window.__fc.G, slot = G.state?.match;
    return { phase: G.state?.phase, hall: !!G.hall, hallId: G.hall?.slot.id, id: slot?.id, fh: slot?.id === 'fh' ? { phase: slot.state.phase, round: slot.state.round, pairs: slot.state.pairs.length, left: slot.state.hands.hero ? Object.values(slot.state.hands.hero).reduce((a, b) => a + b, 0) : null } : null, room: G.state?.actors.hero.pos.room, top: window.__fc.layer().top };
  });
  const door = async (from, to) => {
    await page.evaluate(({ from, to }) => {
      const { G, rooms } = window.__fc;
      const a = G.state.actors.hero, d = rooms[from].doors.find((d) => d.to === to);
      a.pos = { room: from, ...d.tiles[0], dir: d.dir }; a.path = []; a.route = []; a.step = undefined;
      G.interact({ kind: 'door', door: d });
    }, { from, to });
    await page.waitForTimeout(1400);
  };
  const tapBtn = async (re) => { const b = page.getByRole('button', { name: re }); const c = await b.count(); for (let i = c - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap(); return true; } } return false; };
  // 12-23 本人：ラウンドの始まり・対戦の 2 人・開示・順位・結果発表の全画面（タップで早送り→次へ）。種類ごとに初めの数回は撮って、はみ出しを見る
  const seen = {};
  const scene = async () => {
    const top = (await snap()).top;
    const sel = { fhRound: '.fhs-round', fhVs: '.fhs-vs', fhReveal: '.fhs-rev', fhFinale: '.rks' }[top];
    if (!sel) return false;
    // 開示は 1 つの全画面の中で場面が替わる
    const kind = top === 'fhReveal' ? await page.evaluate(() => 'fhReveal' + (['duel', 'other', 'out', 'ranks'].find((x) => document.querySelector(`.fhs-rev .fhs-${x}`)) ?? '')) : top;
    const c = seen[kind] = (seen[kind] ?? 0) + 1;
    if (c <= 2) {
      await page.waitForFunction((q) => !document.querySelector(q) || document.querySelector(q).classList.contains('settled'), sel, { timeout: 15000 });
      if (await page.locator(sel).count()) {
        await page.waitForTimeout(250);
        const bad = await offscreen(page, `${sel} :is(h2,b,small,img,span,em,.fhs-card,.fhs-line,.rks-card)`);
        check(`全画面「${kind}」が画面の中`, !bad.length, bad.slice(0, 3).join(' | '));
        if (kind === 'fhRevealduel' && c === 1) { const said = page.locator('.fhs-said .fh-saidone.off'); check('言った色と違う札を出した事が、めくった後に出る', await said.isVisible().catch(() => false), await said.innerText().catch(() => '')); }
        await shot(`s_${kind}_${c}`);
      }
    }
    await page.locator(sel).first().tap({ timeout: 1500 }).catch(() => {});
    await page.waitForTimeout(200);
    return true;
  };
  const scenes = async () => { for (let k = 0; k < 60; k++) { if (!(await scene())) { await page.waitForTimeout(350); if (!(await scene())) break; } } };
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /フォールス・ハンド/ }).tap();
    for (let i = 0; i < 400; i++) {
      const s = await snap().catch(() => ({}));
      if (s.hall && s.hallId === 'fh' && s.phase === 'rules') break;
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else await tapBtn(/^(次へ|OK|閉じる|始める|はじめる)$/);
      await page.waitForTimeout(100);
    }
    let s = await snap();
    check('DAY5：受付でカードを受け取る時間から始まる', s.hall && s.phase === 'rules' && s.id === 'fh', JSON.stringify(s));
    await shot('reception_hall');
    const got = await page.evaluate(() => {
      const G = window.__fc.G, st = G.state, ids = st.match.players.filter((id) => id !== 'hero');
      for (let k = 0; k < 2500; k++) { G.tick(100); if (ids.every((id) => st.flags[`fhCard:${st.day}:${id}`] && st.actors[id].pos.room === 'main_arena' && !st.actors[id].route.length)) break; }
      return ids.map((id) => ({ id, got: !!st.flags[`fhCard:${st.day}:${id}`], room: st.actors[id].pos.room }));
    });
    check('NPC は全員、受付でカードを受け取ってホールへ戻る', got.every((x) => x.got && x.room === 'main_arena'), JSON.stringify(got.filter((x) => !x.got || x.room !== 'main_arena')));
    await door('main_arena', 'reception');
    await page.evaluate(() => {
      const { G, rooms } = window.__fc;
      const ins = rooms.reception.inspects.find((i) => i.event === 'reception_desk');
      G.state.actors.hero.pos = { room: 'reception', x: ins.x, y: ins.y, dir: 'up' };
      G.interact({ kind: 'inspect', ins });
    });
    await page.waitForTimeout(600);
    await shot('desk');
    check('受付の窓口に「カードを受け取る」がある', await tapBtn(/^カードを受け取る$/));
    await page.waitForTimeout(600);
    await shot('desk_got');
    check('受け取ると 3 色の札が見える', (await page.locator('.fh-hand .fh-card').count()) >= 3);
    for (let i = 0; i < 4; i++) { if (!(await tapBtn(/^(閉じる|OK|戻る|用はない|立ち去る)$/))) break; await page.waitForTimeout(300); }
    await door('reception', 'main_arena');
    await page.locator('.scr-zoom-frame').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1600);
    await shot('zoom');
    // 説明（スライド）：最後の練習まで進める
    let practice = false;
    let ringShot = false;
    for (let i = 0; i < 60; i++) {
      if (await page.locator('.vt .fh-practice .fh-card.c-red').count()) { practice = true; break; }
      await tapBtn(/^次へ$/);
      await page.waitForTimeout(500);
      if (!ringShot && await page.locator('.vt .fh-ring-art').count()) { ringShot = true; await shot('tutorial_ring'); }
    }
    check('説明が練習（緑に勝つ札を押す）まで進む', practice);
    await shot('tutorial_practice');
    await page.locator('.vt .fh-practice .fh-card.c-blue').tap();
    await page.waitForTimeout(400);
    await page.locator('.vt .fh-practice .fh-card.c-red').tap();
    await page.waitForTimeout(2200);
    await shot('tutorial_ok');
    for (let i = 0; i < 40; i++) {
      s = await snap();
      if (s.hall && s.hallId === 'fh' && s.phase === 'main') break;
      await tapBtn(/^(本番へ|はじめる|始める|次へ|OK|閉じる)$/);
      await page.waitForTimeout(400);
    }
    s = await snap();
    check('会場の時間（第1ラウンドの相談）になる', s.hall && s.phase === 'main' && s.fh?.phase === 'talk', JSON.stringify(s));
    await page.waitForTimeout(700);
    await scenes();
    await shot('hall_r1');
    let bad = await offscreen(page, '.hall-side .btn, .hall-pick, .hud-match');
    check('会場の帯とボタンが画面の中', !bad.length, bad.slice(0, 3).join(' | '));
    // 近くの NPC に話しかけて「対戦する」
    const npc = await page.evaluate(() => {
      const G = window.__fc.G, st = G.state, h = st.actors.hero;
      const ids = st.match.players.filter((id) => id !== 'hero' && !st.match.state.pairs.some((p) => p.a === id || p.b === id));
      const id = ids[0];
      const a = st.actors[id];
      h.pos = { room: 'main_arena', x: a.pos.x + 1, y: a.pos.y, dir: 'left' };
      void G.ui.talkTo(id, { match: st.match });
      return id;
    });
    await page.waitForTimeout(900);
    await shot('talk_menu');
    check('会話に「対戦する」「話す」がある', (await page.getByRole('button', { name: /^.*対戦する$/ }).count()) > 0 && (await page.getByRole('button', { name: /^.*話す$/ }).count()) > 0);
    // 受けてもらえるまで、同じ人を何度も試さない（断られたら別の人）。ここでは状態で直接組む
    await tapBtn(/対戦する$/);
    await page.waitForTimeout(800);
    await shot('talk_fight');
    let paired = await page.evaluate(() => window.__fc.G.state.match.state.pairs.some((p) => p.a === 'hero' || p.b === 'hero'));
    check('「対戦する」に返事が返る（受けた・断った）', await page.evaluate((id) => window.__fc.G.state.match.state.challenges.some((c) => c.from === 'hero' && c.to === id && c.reply !== 'pending'), npc));
    if (paired) {
      await tapBtn(/話す$/);
      await page.waitForTimeout(500);
      await shot('talk_sub');
      check('「話す」に 3 つの話がある', (await page.getByRole('button', { name: /何を出すつもり|同じ色|を出す$/ }).count()) >= 3);
      await tapBtn(/何を出すつもり/);
      await page.waitForTimeout(700);
      await shot('talk_ask');
    }
    // 会話を閉じる
    for (let i = 0; i < 4; i++) { const x = page.locator('.talk .closex, .talk-x, .talk-cmd-x, [aria-label="会話を終える"]').first(); if (await x.isVisible().catch(() => false)) await x.tap(); else await tapBtn(/^(会話を終える|やめる|閉じる)$/); await page.waitForTimeout(300); if ((await snap()).top === 'hallPanel' || !(await snap()).top) break; }
    if (!paired) {
      // 断られた：状態で組む（画面の確認を続けるため）
      await page.evaluate(() => {
        const st = window.__fc.G.state.match.state;
        const q = st.players.find((p) => p !== 'hero' && !st.pairs.some((x) => x.a === p || x.b === p));
        st.pairs.push({ a: 'hero', b: q });
      });
      paired = true;
    }
    // 手札の画面
    await tapBtn(/^手札を見る$/);
    await page.waitForTimeout(700);
    await shot('screen_hand');
    bad = await offscreen(page, '.fh-hand, .fh-partner, .fh-table, .fh-ring, .fh-guess, .fh-back');
    check('手札の画面が画面の中（札・相手・全員の残り）', !bad.length, bad.slice(0, 3).join(' | '));
    check('相談では札を選べない（押せる札が無い）', (await page.locator('.fh-mine button.fh-card').count()) === 0);
    const fill = await page.evaluate(() => { const m = document.querySelector('.match-main').getBoundingClientRect(), f = document.querySelector('.fh-talk').getBoundingClientRect(); return Math.round((f.height / m.height) * 100); });
    check('手札の画面が縦いっぱいに広がる', fill >= 85, `${fill}%`);
    await tapBtn(/^ホールへ戻る$/);
    await page.waitForTimeout(400);
    // 締切を早める
    const finishRound = async () => {
      await page.evaluate(() => { window.__fcSlot.stageLeft = 300; });
      for (let i = 0; i < 40; i++) { const t = await snap(); if (t.fh?.phase !== 'talk') break; await page.waitForTimeout(200); }
    };
    await finishRound();
    await page.waitForTimeout(700);
    await scenes();
    await shot('duel_enter');
    s = await snap();
    check('相談の締切で対戦画面になる', s.fh?.phase === 'duel' && (await page.locator('.fh-arena').count()) > 0, JSON.stringify(s));
    const pos = await page.evaluate(() => ({ opp: document.querySelector('.fh-arena-row.opp').getBoundingClientRect().top, me: document.querySelector('.fh-arena-row.me').getBoundingClientRect().top }));
    check('相手が上・自分が下', pos.opp < pos.me, JSON.stringify(pos));
    await page.waitForTimeout(4500);
    check('相手の札が伏せて置かれる', (await page.locator('.fh-arena-row.opp .fh-back-card').count()) === 1);
    await page.locator('.fh-pickarea .fh-card.c-blue').tap();
    await page.waitForTimeout(400);
    check('札を押すと出す札が決まる（まだめくらない）', await page.evaluate(() => window.__fc.G.state.match.state.pick.hero === 'blue' && window.__fc.G.state.match.state.phase === 'duel'));
    await shot('duel_pick');
    // 正式な札の絵（design_1214 v1）：25 枚が読み込める・札に色の文字や「FH」が見えない
    const art = await page.evaluate(async () => {
      const names = ['card_red', 'card_blue', 'card_green', 'card_back', 'card_on', 'ic_red', 'ic_blue', 'ic_green', 'ring', 'ring_arrow', 'duel_frame', 'slot', 'seat_plate', 'vs_line', 'res_win', 'res_lose', 'res_same', 'fx_flip', 'fx_win', 'hand_tray', 'partner_plate', 'bout_plate', 'met_off', 'met_on', 'met_max'];
      const card = document.querySelector('.fh-pickarea .fh-card.c-red');
      const dir = (getComputedStyle(card).backgroundImage.match(/url\("?(.*\/)fh_card_red\.webp/) ?? [])[1] ?? '';
      const bad = dir ? [] : ['(no card art)'];
      await Promise.all(names.map((n) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(); im.onerror = () => { bad.push(n); ok(); }; im.src = `${dir}fh_${n}.webp`; })));
      const name = card.querySelector('.fh-card-name').getBoundingClientRect();
      return { bad, bg: getComputedStyle(card).backgroundImage, nameW: name.width, back: document.querySelector('.fh-back-card')?.textContent ?? '' };
    });
    check('正式な札の絵が読み込める（25 枚）・札に色の文字と「FH」が出ない', !art.bad.length && /fh_card_red/.test(art.bg) && art.nameW <= 1 && art.back === '', JSON.stringify(art));
    bad = await offscreen(page, '.fh-arena-row, .fh-pickarea .fh-card, .fh-lock, .fh-side .fh-row');
    check('対戦画面の札・ボタン・順位が画面の中', !bad.length, bad.slice(0, 3).join(' | '));
    // 相手が「出さない色」を言っていた事にして、言った色と出した色の並びを見る（約束がある組では出ないので外す）
    await page.evaluate(() => {
      const st = window.__fc.G.state.match.state, b = st.pairs.find((x) => x.a === 'hero' || x.b === 'hero'), q = b.a === 'hero' ? b.b : b.a;
      st.deals = st.deals.filter((d) => d.round !== st.round); st.pick[q] ??= 'red';
      st.claims.push({ round: st.round, from: q, to: 'hero', color: ['red', 'blue', 'green'].find((c) => c !== st.pick[q]), asked: true });
    });
    // 締切まで待つ（数秒早める）：めくる
    await page.evaluate(() => { window.__fcSlot.stageLeft = 600; });
    await page.waitForTimeout(900);
    await shot('reveal_down');
    // めくる前に残り枚数が変わって見えると、勝ち負けが先に分かってしまう
    check('めくる前は残り枚数がラウンド前のまま', await page.evaluate(() => [...document.querySelectorAll('.fh-arena .fh-left-chip, .fhs-duel:not(.gained) .fhs-left b')].every((e) => /12/.test(e.textContent))));
    check('めくる前は札が裏向き', await page.evaluate(() => { const d = document.querySelector('.fhs-duel'); return !d || d.classList.contains('flipped') || getComputedStyle(d.querySelector('.fhs-card-in')).transform === 'none'; }));
    await scenes();
    await page.waitForTimeout(300);
    await shot('reveal_r1');
    s = await snap();
    check('締切で 2 人の札がめくれ、結果になる', s.fh?.phase === 'reveal' && (await page.locator('.fh-result').count()) > 0, JSON.stringify(s));
    bad = await offscreen(page, '.fh-result, .fh-side .fh-bout, .fh-side .fh-row, .fh-next');
    check('結果と「次へ」が画面の中', !bad.length, bad.slice(0, 3).join(' | '));
    // 残りのラウンド：主人公は CPU と同じ考え方で組む・札を選ぶ（状態で）、締切を早めて最後まで
    let rounds = 1, extraShot = false, limitShot = false;
    for (let k = 0; k < 400; k++) {
      s = await snap();
      if (s.fh?.phase === 'done' || !s.fh) break;
      if (await scene()) continue;
      if (s.fh.phase === 'reveal') {
        if (await page.locator('.fh-extra').count()) { if (!extraShot) { extraShot = true; await shot('extra'); } await page.locator('.fh-extra .fh-card:not(.dim)').first().tap(); await page.waitForTimeout(300); continue; }
        if (!limitShot && await page.locator('.fh-met.max').count()) { limitShot = true; await shot('limit'); }
        if (await tapBtn(/^次へ$/)) { await page.waitForTimeout(500); continue; }
        await page.waitForTimeout(400);
        continue;
      }
      if (s.fh.phase === 'talk' && s.hall) {
        rounds++;
        // 空いている人に申し込む（NPC はその場で答える）
        await page.evaluate(() => {
          const st = window.__fc.G.state.match.state;
          if (!st.pairs.some((p) => p.a === 'hero' || p.b === 'hero')) {
            const q = st.players.find((p) => p !== 'hero' && Object.values(st.hands[p]).reduce((a, b) => a + b, 0) > 0 && !st.pairs.some((x) => x.a === p || x.b === p) && !st.challenges.some((c) => c.round === st.round && c.from === 'hero' && c.to === p)
              // 同じ相手は 3 回まで（data/fh.json の maxVs）
              && st.log.reduce((k, r) => k + r.bouts.filter((b) => (b.a === 'hero' && b.b === p) || (b.b === 'hero' && b.a === p)).length, 0) < 3);
            if (q) { window.__fcSubmit({ t: 'challenge', to: q }); const c = st.challenges[st.challenges.length - 1]; window.__fcNpc(q, { t: 'answer', id: c.id, yes: true }); }
          }
        });
        await scenes();
        if (rounds === 3) {
          await shot('hall_r3');
          // 同じ相手の上限の見え方：記録の上でレオン役（最初の NPC）と上限まで当たったことにして、手札の画面と会話を見る（確認のためだけ）
          const q = await page.evaluate(() => {
            const st = window.__fc.G.state.match.state, max = 3;
            const q = st.players.find((p) => p !== 'hero' && !st.pairs.some((x) => x.a === p || x.b === p));
            if (!q) return null;
            const n = st.log.reduce((k, r) => k + r.bouts.filter((b) => (b.a === 'hero' && b.b === q) || (b.b === 'hero' && b.a === q)).length, 0);
            for (let i = n; i < max; i++) st.log.unshift({ round: -1, bouts: [{ a: 'hero', b: q, ca: 'red', cb: 'red', winner: null, gain: { hero: 0, [q]: 0 } }], idle: [], out: [] });
            return q;
          });
          if (q) {
            await tapBtn(/^手札を見る$/);
            await page.waitForTimeout(600);
            check('上限の相手は順位表に「上限」と出る', (await page.locator('.fh-met.max').count()) >= 1);
            await shot('limit_screen');
            await tapBtn(/^ホールへ戻る$/);
            await page.waitForTimeout(400);
            await page.evaluate((id) => { const G = window.__fc.G, st = G.state, a = st.actors[id]; st.actors.hero.pos = { room: 'main_arena', x: a.pos.x + 1, y: a.pos.y, dir: 'left' }; void G.ui.talkTo(id, { match: st.match }); }, q);
            await page.waitForTimeout(900);
            await shot('limit_talk');
            check('上限の相手には「対戦する」が押せない', await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => /対戦する$/.test(b.textContent) && b.disabled)) || (await page.getByText(/回対戦しました/).count()) > 0);
            for (let i = 0; i < 4; i++) { const x = page.locator('.talk .closex, .talk-x, .talk-cmd-x, [aria-label="会話を終える"]').first(); if (await x.isVisible().catch(() => false)) await x.tap(); else await tapBtn(/^(会話を終える|やめる|閉じる)$/); await page.waitForTimeout(300); if ((await snap()).top === 'hallPanel' || !(await snap()).top) break; }
          }
        }
        await finishRound();
        await page.waitForTimeout(400);
        continue;
      }
      if (s.fh.phase === 'duel') {
        // 対戦画面：多い色を選んで「これで出す」
        const c = await page.evaluate(() => { const h = window.__fc.G.state.match.state.hands.hero; return ['red', 'blue', 'green'].sort((a, b) => h[b] - h[a])[0]; });
        const card = page.locator(`.fh-pickarea .fh-card.c-${c}`);
        if (await card.count()) { await card.tap(); await page.waitForTimeout(200); await tapBtn(/^これで出す$/); }
        await page.waitForTimeout(300);
        continue;
      }
      // 主人公が上がった後：結果を見守る
      await page.waitForTimeout(300);
    }
    await scenes();
    for (const need of ['fhRound', 'fhVs', 'fhRevealduel', 'fhRevealother', 'fhRevealranks', 'fhFinale']) check(`全画面「${need}」が出る`, !!seen[need]);
    s = await snap();
    await page.waitForTimeout(600);
    await shot('final');
    check('最後まで進み、最終順位が出る', s.fh?.phase === 'done' && (await page.locator('.fh-done').count()) > 0, JSON.stringify(s));
    bad = await offscreen(page, '.fh-done .fh-row');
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
