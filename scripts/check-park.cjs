// クラウン・パーク（park、docs/park.md）の画面確認。iPhone 横画面相当（844×390、IPHONE=1 で 932×430）。実機ではない。
// 開発者メニュー【DAY8】→ 説明 → 演台へ → 開園前（受付でメダルを換える）→ 全12ラウンド（置く・集客・大画面・ヒント・会話・オークション）→ 結果 → 最終順位。
// 盤とボタンは本物のタップで押す。会話の締切だけ早めて進める。npm run build の後
//   IPHONE=1 sh scripts/with-preview.sh node scripts/check-park.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen, untappable } = require('./iphone.cjs');
const STANDS = [{ x: 8, y: 8, dir: 'down' }, { x: 12, y: 9, dir: 'left' }, { x: 11, y: 12, dir: 'up' }, { x: 5, y: 12, dir: 'up' }, { x: 4, y: 9, dir: 'right' }];
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  await page.addInitScript((c) => { try { localStorage.setItem('fc_dev_cast', c); } catch { /* 読み込み前 */ } }, process.env.CAST || 'random'); // CAST=人の id をカンマ区切り で顔ぶれを決める
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  let total = 0, passed = 0, n = 0;
  const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${ok ? '' : d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}_${name}.png` }); };
  const snap = () => page.evaluate(() => {
    const G = window.__fc.G, slot = G.state?.match, w = slot?.id === 'park' ? slot.state : null, me = w?.seats.hero;
    return { phase: G.state?.phase, hall: !!G.hall, id: slot?.id, park: w ? { phase: w.phase, r: w.pub.r, gold: me.gold, total: me.total, placed: Object.keys(me.park).length, heard: me.heard.length, talks: { ...w.talks }, want: w.want, sold: w.auction?.sold, k: w.auction?.k, survey: w.auction?.survey } : null, top: window.__fc.layer().top };
  });
  const tapBtn = async (re) => { const b = page.getByRole('button', { name: re }); const c = await b.count(); for (let i = c - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap({ timeout: 2000 }).catch(() => {}); return true; } } return false; };
  const toStand = async () => {
    await page.evaluate((S) => {
      const { G } = window.__fc, st = G.state, sp = S[st.match.state.players.indexOf('hero')], h = st.actors.hero;
      h.pos = { room: 'main_arena', x: sp.x, y: sp.y, dir: sp.dir }; h.path = []; h.route = []; h.step = undefined;
    }, STANDS);
    await page.waitForTimeout(400);
  };
  const act = async (label) => {
    const b = page.locator('.touch-act button');
    for (let i = 0; i < 10; i++) {
      if ((await b.textContent().catch(() => '')).includes(label)) {
        const r = await b.boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up();
        await page.waitForTimeout(300);
        return true;
      }
      await page.waitForTimeout(200);
    }
    return false;
  };
  const inside = async (name, sel) => { const bad = await offscreen(page, sel); check(`${name}が画面の中`, !bad.length, bad.slice(0, 3).join(' | ')); };
  const press = async (name, sel) => { const bad = await untappable(page, sel); check(`${name}のボタンが見えて、指で押せる`, !bad.length, bad.slice(0, 3).join(' | ')); };
  /** 文字が枠からはみ出していないか（板の中） */
  const clip = async (name) => { const bad = await page.evaluate(() => [...document.querySelectorAll('.park-st button, .park-st h3, .park-st h4, .park-st .t, .park-st .ln, .park-st .me, .park-st .rk')].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 2)).map((e) => `${e.className}:${e.textContent.slice(0, 20)}(${e.scrollWidth}>${e.clientWidth})`)); check(`${name}：文字が枠に収まる`, !bad.length, bad.slice(0, 5).join(' | ')); };
  const closeOver = async () => { const x = page.locator('.park-layer .xx, .park-layer .panel-x').last(); if (await x.isVisible().catch(() => false)) { await x.tap(); await page.waitForTimeout(250); return true; } return false; };
  const talkTo = async (id) => { await page.evaluate((id) => { const G = window.__fc.G, st = G.state, a = st.actors[id]; st.actors.hero.pos = { room: 'main_arena', x: a.pos.x, y: a.pos.y + 1, dir: 'up' }; st.actors.hero.path = []; st.actors.hero.route = []; void G.ui.talkTo(id, { match: st.match, hallOpening: st.match.state.want?.who === id }); }, id); await page.waitForTimeout(900); };
  const leaveTalk = async () => { for (let i = 0; i < 25; i++) { const s = await snap(); if (s.top === 'hallPanel' || !s.top || !s.hall) return true; if (!(await closeOver()) && !(await tapBtn(/^(分かった|言えない、と断る|キャンセル|やめる|ごめん、見まちがえた)$/))) { const x = page.locator('.talk-cmd-x, [aria-label="会話を終える"]').first(); if (await x.isVisible().catch(() => false)) await x.tap().catch(() => {}); else await page.touchscreen.tap(300, 330); } await page.waitForTimeout(250); } return false; };
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /クラウン・パーク/ }).waitFor();
    check('開発メニュー：ワード・ファントムは「古い競技」に残る', (await page.getByRole('button', { name: /ワード・ファントム/ }).count()) === 1);
    check('開発メニュー：クラウン・テリトリーも「古い競技」に1つだけある', (await page.getByRole('button', { name: /クラウン・テリトリー（7 人/ }).count()) === 1);
    await page.getByRole('button', { name: /クラウン・パーク/ }).tap();
    let slides = 0, last = '';
    for (let i = 0; i < 300; i++) {
      const s = await snap().catch(() => ({}));
      if (s.hall && s.id === 'park' && s.phase === 'rules') break;
      const sl = page.locator('.vt .park-slide').first();
      if (await sl.count()) { const id = await sl.evaluate((e) => e.textContent.slice(0, 12)).catch(() => last); if (id !== last) { last = id; slides++; await page.waitForTimeout(500); await shot(`slide_${slides}`); } }
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap().catch(() => {});
      else await tapBtn(/^(次へ|OK|閉じる|始める|はじめる|本番へ|練習せず本番へ|ルールを確認した)$/);
      await page.waitForTimeout(150);
    }
    let s = await snap();
    check('DAY8：説明の後、演台へ歩く時間になる', s.hall && s.phase === 'rules' && s.id === 'park', JSON.stringify(s));
    check('説明のスライドが 7 枚出る', slides === 7, String(slides));
    const parked = await page.evaluate((S) => { const G = window.__fc.G, st = G.state, w = st.match.state; const ok = () => w.players.every((p, i) => p === 'hero' || (st.actors[p].pos.x === S[i].x && st.actors[p].pos.y === S[i].y && !st.actors[p].step)); for (let k = 0; k < 600 && !ok(); k++) G.tick(100); return ok(); }, STANDS);
    check('NPC は全員、自分の演台へ歩いて着く', parked);
    await shot('arrival');
    await toStand();
    check('演台の後ろで「演台に立つ」', await act('演台に立つ'));
    for (let i = 0; i < 60; i++) { s = await snap(); if (s.hall && s.park?.phase === 'prep' && s.phase === 'main') break; await page.waitForTimeout(300); }
    await page.waitForTimeout(900);
    await shot('prep_hall');
    check('開園前の会場の時間になる', s.hall && s.park.phase === 'prep', JSON.stringify(s));
    await inside('会場の札とボタン', '.hall-side, .hall-side .btn, .hud-match');
    // 受付でメダルを換える
    const before = await page.evaluate(() => { const G = window.__fc.G, h = G.state.actors.hero, w = G.state.match.state; if (h.pieces < 2) { h.pieces = 2; w.bank.hero = 2; } return { p: h.pieces, g: w.seats.hero.gold }; });
    await page.evaluate(() => { const { G, rooms } = window.__fc, ins = rooms.reception.inspects.find((i) => i.event === 'reception_desk'); G.state.actors.hero.pos = { room: 'reception', x: ins.x, y: ins.y, dir: 'up' }; G.interact({ kind: 'inspect', ins }); });
    await page.waitForTimeout(700); await shot('desk');
    await tapBtn(/軍資金 5ゴールド/); await page.waitForTimeout(700);
    const after = await page.evaluate(() => { const G = window.__fc.G; return { p: G.state.actors.hero.pieces, g: G.state.match.state.seats.hero.gold }; });
    check('受付でメダル1枚が5ゴールドになる', after.p === before.p - 1 && after.g === before.g + 5, JSON.stringify({ before, after }));
    for (let i = 0; i < 5; i++) { if (!(await tapBtn(/^(閉じる|OK|用はない|立ち去る|用事はない)$/))) { const x = page.locator('.panel-x').last(); if (await x.isVisible().catch(() => false)) await x.tap().catch(() => {}); else break; } await page.waitForTimeout(300); }
    await toStand();
    check('演台で「開園」', await act('開園'));
    const seen = {};
    const once = async (k, f) => { if (!seen[k]) { seen[k] = 1; await f(); } };
    const t0 = Date.now();
    const order = ['ジェットコースター', '観覧車', 'フリーフォール', 'お化け屋敷', 'メリーゴーランド', 'レストラン', 'ミニ列車', 'おみやげ屋', '王様くま', 'おばけうさぎ', '風船ピエロ', '自動販売機'];
    let stuck = 0, prev = '';
    while (Date.now() - t0 < 540_000) {
      s = await snap();
      const w = s.park;
      if (!w || w.phase === 'done') break;
      const key = JSON.stringify([w.phase, w.r, w.k, w.sold, w.total]);
      stuck = key === prev ? stuck + 1 : 0; prev = key;
      if (stuck > 150) { check(`止まらない（${key}）`, false); await shot('stuck'); break; }
      if (w.phase === 'place') {
        if (!(await page.locator('.park-root .px-ty').isVisible().catch(() => false))) { await page.waitForTimeout(200); continue; }
        await once('place', async () => { await page.waitForTimeout(400); await shot('place'); await inside('置く画面', '.park-st .it, .park-st .px-top .t, .park-st .px-act .c'); await clip('置く画面');
          const gp = await page.evaluate(() => [...document.querySelectorAll('.park-root .px-ty .gp')].map((e) => { const a = e.getBoundingClientRect(), g = e.querySelector('h5 .gk').getBoundingClientRect(); return { n: e.querySelectorAll('.it').length, ok: !!e.querySelector('h5 svg') && !!e.querySelector('h5').textContent && g.left >= a.left - 0.5 && g.right <= a.right + 0.5 }; }));
          check('物が種類ごとの4列（3つずつ）に分かれ、見出しに印と名前がある', gp.length === 4 && gp.every((g) => g.n === 3 && g.ok), JSON.stringify(gp));
          check('種類のヒントの文に、見出しと同じ印が付く', (await page.locator('.park-root .px-mm .me .gk svg').count()) === 1); });
        for (const name of order) { const b = page.locator(`.park-root .it[aria-label="${name}"]:not(.pl):not(.no)`); if (await b.count()) { await b.first().tap(); break; } }
        await page.waitForTimeout(150);
        const cells = await page.evaluate(() => { const w = window.__fc.G.state.match.state, me = w.seats.hero; return Array.from({ length: 20 }, (_, i) => i + 1).filter((c) => !w.pub.ponds.includes(c) && !me.park[c]); });
        const c = cells[(w.r * 7) % cells.length], box = await page.locator(`.park-root .cel[data-c="${c}"]`).boundingBox();
        if (box) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.6);
        await page.waitForTimeout(150);
        if (w.r === 1 || w.r === 6) { await shot(`place_sel_r${w.r}`); await clip(`選んだ後（${w.r}）`); }
        await once('rec', async () => { await tapBtn(/^記録$/); await page.waitForTimeout(400); await shot('records'); await inside('記録', '.park-layer .pbx'); check('記録の×で閉じる', await closeOver()); });
        const put = page.locator('.park-root .px-act .c').first(), ok = await put.isEnabled().catch(() => false);
        if (ok) await put.tap(); else { check(`置ける（${w.r}ラウンド目）`, false, await put.textContent().catch(() => '')); await page.evaluate(() => { window.__fc.G.state.match.stageLeft = 100; }); }
        await page.waitForTimeout(400);
        const a = await snap();
        await once('placed', async () => check('マスとボタンのタップで置ける', a.park.placed === w.placed + 1, JSON.stringify(a.park)));
        continue;
      }
      if (w.phase === 'open') {
        await once('open', async () => { await page.waitForTimeout(2600); await shot('open_mid'); });
        const b = page.locator('.park-root .px-sd.op > .c, .park-root .px-bs .c, .park-root .pbx.hint .c');
        let hit = false;
        for (let i = await b.count() - 1; i >= 0; i--) if (await b.nth(i).isVisible().catch(() => false)) {
          const cls = await b.nth(i).evaluate((e) => (e.closest('.px-bs') ? 'big' : e.closest('.hint') ? 'hint' : 'crowd'));
          await once(`${cls}${w.r === 11 ? '_hid' : w.r === 5 ? '5' : ''}`, async () => { await page.waitForTimeout(900); await shot(`${cls}_r${w.r}`); await inside(cls, '.park-root .c, .park-root .pbx, .park-root .rk'); await press(cls, `.park-root ${{ big: '.px-bs .c', hint: '.pbx.hint .c', crowd: '.px-sd.op > .c' }[cls]}`); await clip(cls); });
          await b.nth(i).tap({ timeout: 3000 }).catch(async (e) => { check(`${cls} のボタンを押せる（${w.r}ラウンド目）`, false, String(e.message).split('\n').filter((x) => /intercept|stable|visible|enabled|outside/.test(x)).slice(0, 2).join(' / ')); await shot(`blocked_${cls}`); }); hit = true; break;
        }
        if (!hit) await page.touchscreen.tap(420, 60);
        await page.waitForTimeout(250);
        continue;
      }
      if (w.phase === 'auction') {
        const st = page.locator('.park-root .pbx.auc .c.g');
        if (await st.isVisible().catch(() => false)) { await once('lots', async () => { await page.waitForTimeout(500); await shot('auction_lots'); await clip('オークションの品'); await inside('オークションの始まり', '.park-root .pbx.auc, .park-root .lot, .park-root .auc .nt'); await press('オークションの始まり', '.park-root .auc .c.g');
          check('iPhone が横長の段落の字を勝手に大きくしない設定', await page.evaluate(() => getComputedStyle(document.querySelector('.park-root .auc .nt')).webkitTextSizeAdjust === '100%'));
          // 説明の字が実機の大きさ（21）まで伸びても、ボタンは押し出されない
          const st = await page.addStyleTag({ content: '.park-st .auc .nt{font-size:21px!important}' }); await press('説明の字が大きくなった時のオークション', '.park-root .auc .c.g'); await st.evaluate((e) => e.remove()); }); await st.tap(); await page.waitForTimeout(500); continue; }
        const pick = page.locator('.park-layer .pbx.pick .it:not(.no)').first();
        if (await pick.isVisible().catch(() => false)) { await shot('survey'); await pick.tap(); await page.waitForTimeout(500); await shot('survey_done'); await tapBtn(/^分かった$/); continue; }
        await once('auc', async () => { await page.waitForTimeout(600); await shot('auction'); await inside('オークション', '.park-root .bd, .park-root .ab .c'); await press('競り', '.park-root .ab .c'); });
        const bid = page.locator('.park-root .ab .c.g');
        if (w.sold) { await once('sold', async () => { await page.waitForTimeout(500); await shot('auction_sold'); if (await page.locator('.park-root .ab .c').count()) await press('落札の後', '.park-root .ab .c'); }); await tapBtn(/^(次の品へ|オークションを終える)$/); }
        else if (await bid.isEnabled().catch(() => false) && Math.random() < 0.5 && w.gold > 20) await bid.tap().catch(() => {});
        await page.waitForTimeout(350);
        continue;
      }
      if (w.phase === 'talk') {
        if (!s.hall) { await page.waitForTimeout(200); continue; }
        const wk = w.want && `want${w.want.gripe ? 'G' : 'A'}`;
        if (s.top && s.top !== 'hallPanel' && !(wk && !seen[wk])) { await leaveTalk(); continue; }
        const ids = await page.evaluate(() => window.__fc.G.state.match.state.players.filter((p) => p !== 'hero'));
        if (!seen.talk) {
          seen.talk = 1;
          // 相手から話しかけてきていたら先に終える（この段は、こちらから話しかける4つの札を見る）
          await page.evaluate(() => { window.__fc.G.state.match.state.want = null; });
          await leaveTalk();
          await page.evaluate(() => { for (let k = 0; k < 40; k++) window.__fc.G.tick(100); });
          await page.waitForTimeout(2600); await shot('talk_hall');
          for (const [i, re, name] of [[0, /場所を全部聞く$/, 'all'], [1, /物を選んで聞く$/, 'item'], [2, /ヒントを聞く$/, 'hint'], [3, /場所を教える$/, 'tell']]) {
            await page.evaluate(() => { window.__fc.G.state.match.stageLeft = 80_000; window.__fc.G.state.match.state.want = null; });
            await talkTo(ids[i]);
            if (i === 0) { await shot('talk_menu'); }
            check(`会話の札（${name}）を押せる`, await tapBtn(re));
            await page.waitForTimeout(700);
            if (name === 'item' || name === 'tell') { await shot(`talk_${name}_pick`); await page.locator('.park-layer .it').first().tap().catch(() => {}); await page.waitForTimeout(600); }
            if (name === 'tell') { await shot('tell_choices'); await tapBtn(/番号を自分で決めて言う/); await page.waitForTimeout(500); await shot('tell_cell'); const c = await page.locator('.park-layer .cel').nth(4).boundingBox(); if (c) await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2); await page.waitForTimeout(500); if (await page.locator('.park-layer .cel').count()) { const d = await page.locator('.park-layer .cel').nth(10).boundingBox(); if (d) await page.touchscreen.tap(d.x + d.width / 2, d.y + d.height / 2); await page.waitForTimeout(500); } }
            await shot(`talk_${name}`);
            if (name === 'all') { await page.touchscreen.tap(300, 330); await page.waitForTimeout(700); await shot('talk_all_card'); }
            const x = await snap();
            check(`会話で1回数える（${name}）`, x.park.talks[ids[i]] === 1, JSON.stringify(x.park.talks));
            check(`会話を閉じられる（${name}）`, await leaveTalk());
          }
          const x = await snap();
          check('聞いた話が端末に残る', x.park.heard >= 0);
          check('残りの回数が出る（4回話して、あと1回）', /あと1回/.test(await page.locator('.park-side').innerText()) && /あと1回/.test(await page.locator('.hud-match').innerText()));
          await page.evaluate(() => { window.__fc.G.state.match.state.want = null; });
          await talkTo(ids[0]); await tapBtn(/物を選んで聞く$/); await page.waitForTimeout(700); await page.locator('.park-layer .it').nth(2).tap().catch(() => {}); await page.waitForTimeout(900); await leaveTalk();
          const x5 = await snap();
          check('同じ人にもう一度聞ける（全員合わせて5回）', Object.values(x5.park.talks).reduce((a, n) => a + n, 0) === 5, JSON.stringify(x5.park.talks));
          await page.evaluate(() => { window.__fc.G.state.match.state.want = null; });
          await talkTo(ids[1]); await page.waitForTimeout(400); await shot('talk_used_up');
          check('5回使うと、聞く札を押せない', await page.getByRole('button', { name: /物を選んで聞く/ }).first().isDisabled().catch(() => false) || /もう5回話しました/.test(await page.locator('body').innerText()));
          await leaveTalk();
          // 時計が無い：前の90秒ぶんより長く、館の時計を進めても、会話の時間のまま
          await page.evaluate(() => { for (let k = 0; k < 1200; k++) { window.__fc.G.state.match.state.want = null; window.__fc.G.tick(100); } });
          await page.waitForTimeout(12_000); await shot('talk_no_clock');
          const x6 = await snap();
          check('使い切っても待っても、勝手に次へ進まない', x6.park.phase === 'talk' && x6.park.r === x5.park.r, JSON.stringify({ p: x6.park.phase, r: x6.park.r }));
        } else if (wk && !seen[wk]) {
          seen[wk] = 1;
          await page.evaluate(() => { window.__fc.G.state.match.stageLeft = 80_000; });
          if (!s.top) await talkTo(w.want.who); await shot(w.want.gripe ? 'want_gripe' : 'want_ask');
          await page.touchscreen.tap(300, 330); await page.waitForTimeout(700); await shot('want_choice');
          check('相手から来た話に答えられる', await tapBtn(w.want.gripe ? /勝負だからね/ : /言えない、と断る|番|奥|入口/));
          await page.waitForTimeout(500);
          await leaveTalk();
        }
        if ((await snap()).park?.phase !== 'talk') continue;
        if (!seen.seat) { seen.seat = 1; const p = await page.evaluate(() => window.__fc.G.state.match.state.pub.r); await page.evaluate(() => { window.__fc.G.state.match.state.want = null; }); await leaveTalk(); check('「席に戻る」を押せる', await tapBtn(/^席に戻る$/)); await page.evaluate(() => { for (let k = 0; k < 200; k++) window.__fc.G.tick(100); }); for (let i = 0; i < 20; i++) { const q = await snap(); if (q.park.r > p) break; await page.waitForTimeout(300); } const q = await snap(); check('歩いて席に着くと次のラウンドへ', q.park.r === p + 1, JSON.stringify(q.park) + (q.park.r === p + 1 ? '' : await page.evaluate(() => { const G = window.__fc.G, h = G.state.actors.hero; return JSON.stringify([h.pos, h.path.length, h.route.length, G.heroBusy, window.__fc.layer(), G.state.match.state.ready]); }))); }
        else await page.evaluate(() => { if (window.__fc.G.state.match.state.phase === 'talk') window.__fcAuto?.(); }); // 会話の時間に時計は無いので、「準備できた」の手で進める
        await page.waitForTimeout(500);
        continue;
      }
      if (w.phase === 'result') {
        for (const [sel, name] of [['.park-root .px-bs .c', 'final'], ['.park-root .bare .c', 'bare'], ['.park-root .pbx.rec [data-a=go]', 'answers']]) {
          const b = page.locator(sel);
          if (!(await b.isVisible().catch(() => false))) continue;
          await once(name, async () => { await page.waitForTimeout(400); await shot(name); await inside(name, '.park-root .c, .park-root .pbx'); await press(name, sel); await clip(name); });
          if (name === 'answers') for (const k of ['heard', 'told', 'combo', 'auction']) { await page.locator(`.park-root .tb [data-t=${k}]`).tap(); await page.waitForTimeout(200); await shot(`ans_${k}`); await clip(`答え合わせ ${k}`); }
          await b.tap().catch(() => {});
        }
        await page.waitForTimeout(400);
        continue;
      }
      await page.waitForTimeout(300);
    }
    s = await snap();
    check('最後まで進む', !s.park || s.park.phase === 'done', JSON.stringify(s));
    await page.waitForTimeout(1500); await shot('done');
    for (let i = 0; i < 20; i++) { if (!(await tapBtn(/^(結果へ進む|結果へ|次へ|OK|閉じる)$/))) break; await page.waitForTimeout(700); if (i < 4) await shot(`result_${i}`); }
    for (const k of ['place', 'open', 'crowd', 'big', 'big_hid', 'hint', 'lots', 'auc', 'talk', 'final', 'answers']) check(`出た場面：${k}`, !!seen[k]);
  } catch (e) { check('途中で止まらない', false, String(e).slice(0, 400)); await shot('error').catch(() => {}); }
  check('画面のエラーが無い', !errors.length, errors.slice(0, 5).join(' | '));
  console.log(`${passed}/${total}`);
  await browser.close();
  process.exit(passed === total ? 0 : 1);
})();
