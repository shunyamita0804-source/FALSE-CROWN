// ラスト・サバイバル：小部屋から戻った後、卓に着いてから「収穫の報告」が開くまで（2026-12-24 本人の録画「会議がスムーズに始まらなかった」）。
// 停電の中で、卓のまわりのどこからでも「座る」が出るか・歩いて座るか・3人そろったら残り時間を待たずに始まるかを見る。実機ではない。
// npm run build → IPHONE=1 sh scripts/with-preview.sh node scripts/check-ls-gather.cjs /tmp/ls-gather
const { chromium } = require('playwright'), fs = require('node:fs');
const { newPhoneContext, untappable } = require('./iphone.cjs');
// SHARE=1：話の中身を「バッグを見せ合う」にして、受けると2人のバッグが並んで開くか・見た数より少ない報告に気づけるかも見る（2026-12-25）
const SHARE = process.env.SHARE === '1';
// ITEMS=1：隠しアイテムの操作だけを見る。ロックの扉の前で「解除する」→小部屋でバッグ→二重底の入れ替え→その場で口にする→黒焦げのキッチンで固形燃料を使うか聞かれる（2026-12-25）
const ITEMS = process.env.ITEMS === '1';
(async () => {
  const out = process.argv[2] || '/tmp/ls-gather'; fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser, { deviceScaleFactor: 1 })).newPage(), errors = [], bad = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message); });
  const ok = (c, m) => { console.log(c ? 'ok  ' : 'NG  ', m); if (!c) bad.push(m); };
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  const tick = async (n = 20) => { await page.evaluate((n) => { for (let k = 0; k < n; k++) window.__fc.G.tick(100); }, n); await page.waitForTimeout(40); };
  const top = () => page.evaluate(() => window.__fc.layer().top);
  const st = () => page.evaluate(() => {
    const G = window.__fc.G, s = G.state?.match?.state; if (!s?.p?.hero) return { hall: !!G.hall, id: G.state?.match?.id, phase: s?.phase };
    const g = s.teams?.[s.p.hero.team]; const h = G.state.actors.hero;
    return { hall: !!G.hall, id: G.state.match.id, phase: s.phase, stage: s.stage, t: s.t, left: 90000 - (s.t - s.phaseAt), alive: s.p.hero.alive, room: s.p.hero.room, out: s.p.hero.out, gather: window.__lsGather?.(), pos: h.pos, seat: h.seat?.id ?? null,
      act: G.hall?.hooks.fieldAct?.()?.act ?? null, top: window.__fc.layer().top, label: document.querySelector('.touch-act .act-label')?.textContent ?? '', board: !!document.querySelector('.ls-board, .ls-chatv'),
      pendAll: s.players.filter((x) => x !== 'hero' && window.__lsNpc?.(x).pend),
      mates: (g?.ids ?? []).filter((x) => x !== 'hero' && s.p[x].alive).map((x) => { const n = window.__lsNpc(x); return { id: x, out: !!s.p[x].out, chat: !!s.p[x].chat, pend: n.pend, walk: n.walk?.state ?? null, seat: !!G.state.actors[x].seat, x: G.state.actors[x].pos.x, y: G.state.actors[x].pos.y }; }) };
  });
  const setPos = (x, y, dir) => page.evaluate(({ x, y, dir }) => { const a = window.__fc.G.state.actors.hero; a.seat = undefined; a.pos.x = x; a.pos.y = y; if (dir) a.pos.dir = dir; a.path = []; a.route = []; a.step = undefined; a.goal = undefined; }, { x, y, dir });
  const walk = async (key, ms = 700) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(200); };
  const pressAct = async () => { const b = await page.locator('.touch-act button').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); };
  /** 扉：歩いて通る版でも、行動ボタンで通る版（部屋の出入りは行動ボタン。2026-12-24 本人）でも進む */
  const door = async (want) => { if ((await page.evaluate(() => document.querySelector('.touch-act .act-label')?.textContent)) === want) await pressAct(); };
  const click = (sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].filter((x) => x.offsetParent && !x.disabled).pop(); if (e) e.click(); return !!e; }, sel);
  const say = (re) => page.evaluate((src) => { const b = [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !e.disabled && new RegExp(src).test(e.textContent.trim())).pop(); if (b) b.click(); return !!b; }, re.source);
  /** 会話・場面の窓を送る */
  const pass = async () => {
    const t = await top();
    if (!t) return false;
    if (t === 'choose' || t === 'confirm') return click('.choose-dlg .choice-row .btn, .choose-dlg .btn');
    if (t === 'story') return click('.dlg-box');
    if (t === 'lsNight') return click('.ls-night-veil');
    if (t === 'lsWall') return click('.ls-wall-box .btn');
    for (const q of ['.lsv', '.lss-stage', '.lss-dead', '.ls-tour-skip', '.dlg-box']) if (await click(q)) return true;
    return false;
  };
  /** 次の「小部屋へ」まで進める */
  const toRooms = async (stage) => {
    for (let k = 0; k < 1500; k++) {
      const s = await st();
      if (!s.alive) throw Error('hero died');
      if (s.stage === stage && s.phase === 'rooms') return s;
      await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.teams[m.p.hero.team].ids) for (const q of ['w', 'f', 't', 'r']) m.p[id].g[q] = Math.max(m.p[id].g[q], 70); });
      if (s.phase === 'meet' && s.gather === 'morning' && !(await top())) { await setPos(10, 5); await walk('ArrowUp', 900); await door('進む'); await page.waitForTimeout(1500); continue; }
      if (s.phase === 'meet' && s.gather === 'walk' && !(await top())) { await setPos(10, 10); await walk('ArrowUp', 300); continue; }
      if (s.phase === 'meet' && (s.gather === 'table' || s.gather === 'talk')) {
        await page.evaluate(() => { window.__fcSubmit({ t: 'plan', dest: 'food' }); window.__fcSubmit({ t: 'ready' }); }); await tick(5); await pass(); await page.waitForTimeout(60); continue;
      }
      if (await pass()) { await page.waitForTimeout(120); continue; }
      if (s.phase === 'next' && !(await top())) { await setPos(17, 7); await walk('ArrowRight', 600); await door('入る'); await page.waitForTimeout(400); continue; }
      if (s.phase === 'sleep') { await page.evaluate(() => window.__fcAuto?.()); await tick(10); continue; }
      if (s.phase === 'meal') { await setPos(10, 9); await tick(5); await click('.ls-meal-go'); await page.waitForTimeout(100); continue; }
      if (!['rooms', 'meet'].includes(s.phase)) await page.evaluate(() => window.__fcAuto?.());
      await tick(5);
    }
    throw Error('did not reach rooms ' + stage + ' ' + JSON.stringify(await st()) + ' top=' + (await top()));
  };
  try {
    await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: 'ラスト・サバイバル', exact: true }).tap();
    for (let k = 0; k < 900; k++) { const s = await st(); if (s.hall && s.id === 'ls') break; await page.evaluate(() => { const b = [...document.querySelectorAll('button')].filter((e) => e.offsetParent && !e.disabled && /^(次へ|OK|閉じる|始める|はじめる|本番へ|2本と言う)$/.test(e.textContent.trim())).pop(); if (b) b.click(); else document.querySelector('.dlg-box')?.click(); }); await page.waitForTimeout(80); }
    const others = await page.evaluate(() => window.__fc.G.state.match.state.players.filter((id) => id !== 'hero').slice(0, 2));
    for (const to of others) { await page.evaluate((to) => window.__fcSubmit({ t: 'form', move: { t: 'invite', to } }), to); await tick(20); }
    for (let k = 0; k < 200 && !(await page.locator('.ls-formed').count()); k++) { if ((await top()) === 'talk' && !(await say(/^一緒に組む$/))) await page.keyboard.press('Escape'); await tick(10); }
    await click('.ls-formed .ls-x'); await page.waitForTimeout(300); await tick(3);
    await page.waitForTimeout(600); await click('.ls-rcp .btn'); await page.waitForTimeout(300);
    await page.getByRole('button', { name: /^締め切る$/ }).click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(2600);
    for (let k = 0; k < 20 && (await st()).pos?.room !== 'ls_common'; k++) { if ((await st()).pos?.room === 'reception') { await setPos(10, 5); await walk('ArrowUp', 1200); } else { await setPos(18, 7); await walk('ArrowUp', 1000); } await tick(10); }
    console.log('arena', JSON.stringify(await st()), await top());
    if ((await st()).pos?.room !== 'ls_common') throw Error('did not enter the common room');
    const N = Number(process.env.STAGES || 2);
    for (let stage = 1; stage <= N; stage++) {
      await toRooms(stage);
      while (await top()) { if (!(await pass())) await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
      if (ITEMS) {
        await page.evaluate(() => { const m = window.__fc.G.state.match.state, h = m.p.hero, g = m.teams[h.team]; g.locks = ['food', 'kitchen']; g.used = {}; g.pot = 2; h.plan = 'water'; h.hid = { key: 1, secret: 1, fuel: 1, thermos: 1 }; Object.assign(h.bag, { water: 2, bread: 2, kairo: 1 }); Object.assign(h.known, { water: 1 }); });
        await setPos(7, 7); await walk('ArrowUp', 1300); await page.waitForTimeout(500); await shot('i1-door'); let x = await st();
        ok(x.label.trim() === '解除する', `ロックの扉の前で「解除する」が出る（${x.label.trim() || '-'}、${x.pos.x.toFixed(1)},${x.pos.y.toFixed(1)}）`);
        await pressAct(); await page.locator('.choose-dlg').waitFor({ timeout: 4000 }); await page.waitForTimeout(800); await shot('i2-ask'); await page.locator('.choose-dlg .btn-primary').first().tap(); await page.waitForTimeout(1800);
        x = await st(); ok(x.room === 'food' && !x.out, `鍵で食糧庫に入った（${x.room}）`); await shot('i3-room');
        const fit = async (sel, label) => { const no = await untappable(page, sel); ok(!no.length, `${label}：指が届く ${no}`); };
        await fit('.ls-rhud-acts .btn', '小部屋のボタン'); await page.locator('.ls-rhud-acts').getByRole('button', { name: 'バッグ' }).tap(); await page.locator('.ls-bagv-bottom').waitFor({ timeout: 4000 }); await page.waitForTimeout(400); await shot('i4-bag'); ok(await page.evaluate(() => { const l = [...document.querySelectorAll('.ls-bagv .ls-bagv-left > *')].map((e) => e.getBoundingClientRect().bottom), n = document.querySelector('.ls-bagv .ls-pane-note').getBoundingClientRect(); return Math.max(...l) <= n.top + 1; }), 'ポケットと下の説明が重ならない'); await fit('.ls-bagv .btn, .ls-bagv-bottom, .ls-bagv-today', 'バッグ');
        await page.locator('.ls-bagv-bottom').tap(); await page.locator('.ls-sec-cand').first().waitFor({ timeout: 4000 }); await page.waitForTimeout(400); await shot('i5-bottom'); await fit('.ls-sec .btn', '二重底');
        await page.locator('.ls-sec-cand').nth(1).tap(); await page.waitForTimeout(300); await page.locator('.ls-sec-cand').first().tap(); await page.waitForTimeout(300); const slot = await page.evaluate(() => window.__fc.G.state.match.state.p.hero.slot); ok(slot === 'water', `底の物を入れ替えられる（${slot}）`);
        await page.getByRole('button', { name: 'バッグに戻る' }).tap(); await page.locator('.ls-bagv-bottom').waitFor({ timeout: 4000 }); await page.waitForTimeout(300); await shot('i6-swapped');
        const n0 = await page.evaluate(() => window.__fc.G.state.match.state.p.hero.bag.bread); await page.locator('.ls-bagv-slot.bread').first().tap(); await page.waitForTimeout(300); await shot('i7-eat'); await page.locator('.ls-bagv-red').first().tap(); await page.waitForTimeout(500); const n1 = await page.evaluate(() => window.__fc.G.state.match.state.p.hero.bag.bread); ok(n1 === n0 - 1, `小部屋のバッグから口にできる（${n0}→${n1}）`);
        for (let q = 0; q < 8 && !(await page.evaluate(() => !document.querySelector('.ls-bagv, .lsv'))); q++) { if (!(await click('.lsv'))) await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
        // 開いたまま時間切れ：画面が残らず、共用部屋へ戻る
        await page.locator('.ls-rhud-acts').getByRole('button', { name: 'バッグ' }).tap(); await page.waitForTimeout(300); await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.phaseAt = m.t - 89000; }); await tick(20); await page.waitForTimeout(1500); await tick(5); await page.waitForTimeout(600);
        x = await st(); ok(x.out && x.pos.room === 'ls_common' && !(await page.locator('.ls-bagv').count()), `バッグを開いたまま時間切れでも、閉じて外へ出る（${x.pos.room}）`);
        for (let q = 0; q < 900; q++) { x = await st(); if (x.phase === 'cook') break; await page.evaluate(() => { const m = window.__fc.G.state.match.state; const g = m.teams[m.p.hero.team]; g.locks = ['food', 'kitchen']; g.pot = Math.max(2, g.pot); }); if (!(await pass())) { if (x.phase !== 'rooms') await page.evaluate(() => window.__fcAuto?.()); else await setPos(10, 10); } await tick(5); }
        for (let q = 0; q < 40 && !(await page.getByRole('button', { name: /固形燃料を使って作る/ }).count()); q++) { await pass(); await tick(1); await page.waitForTimeout(100); }
        await page.waitForTimeout(400); await shot('i8-fuel'); ok((await page.getByRole('button', { name: /固形燃料を使って作る/ }).count()) === 1 && (await page.getByRole('button', { name: /黙っておく/ }).count()) === 1, `固形燃料を使うか、自分に聞かれる（${(await st()).phase}）`); await fit('.ls-c-side .btn', '燃料');
        break;
      }
      // 停電にして、食糧庫へ入って、しばらくして出る
      await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.teams[m.p.hero.team].dark = true; });
      const room = (await page.evaluate(() => window.__fc.G.state.match.state.p.hero.plan));
      await setPos({ water: 3, food: 7, supply: 13 }[room] ?? 7, 4); await walk('ArrowUp', 600); await door('入る'); await page.waitForTimeout(900);
      const a = await st(); console.log(`stage ${stage} in`, a.room, 'left', Math.round(a.left / 1000));
      await tick(200);
      // 仲間は、主人公が出てすぐ戻ってくる（部屋で探す残り時間だけ切り上げる）
      const hurry = () => page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.teams[m.p.hero.team].ids) { const w = id !== 'hero' && window.__lsNpc(id).walk; if (w && w.state === 'inside') w.until = 0; } });
      // 見て回る間に先へ進まないよう、返事待ちの話を1つ置いておく（ほかのチームの人からなので、話しかけては来ない。座る直前に外す）
      const hold = () => page.evaluate(() => { const m = window.__fc.G.state.match.state; if (m.phase !== 'rooms') return; const x = m.players.find((id) => m.p[id].team !== m.p.hero.team); if (!(m.offers ??= []).some((o) => o.from === x)) m.offers.push({ from: x, to: 'hero', kind: 'pact' }); });
      const free = () => page.evaluate(() => { const m = window.__fc.G.state.match.state; const o = (m.offers ?? []).find((q) => q.to === 'hero' && m.p[q.from].team !== m.p.hero.team); if (o) window.__fcSubmit({ t: 'chatReply', from: o.from, yes: false }); });
      await hurry(); await tick(4);
      await hold();
      await page.evaluate(() => window.__fcSubmit({ t: 'leave', eat: { water: 0, bread: 0, can: 0, cook: 0, spoiled: 0, coat: 0, thick: 0, kairo: 0, blanket: 0, heater: 0 } }));
      await page.waitForTimeout(500);
      // 仲間2人が卓に戻るまで、主人公は離れて待つ
      for (let k = 0; k < 400; k++) { await hurry(); await hold(); const s = await st(); if (s.phase !== 'rooms') break; if (s.mates.every((m) => m.out && m.walk !== 'inside' && [8, 10, 12].includes(m.x) && [7, 9].includes(m.y))) break; if (await top()) await page.keyboard.press('Escape'); await setPos(5, 11); await tick(1); }
      const b = await st(); console.log(' mates back', b.phase, 'left', Math.round(b.left / 1000), JSON.stringify(b.mates));
      if (b.phase !== 'rooms') { console.log(' ended before the hero reached the table'); continue; }
      // 偶数のステージ（OFFER=1 なら全部、0 なら無し）：仲間の1人が主人公に話を持ちかける（録画：「ユリアが話したそう」の札が警報の帯に隠れ、返事をしないので始まらなかった）
      const offer = process.env.OFFER ? process.env.OFFER === '1' : stage % 2 === 0;
      if (offer) {
        await page.evaluate((kind) => { const m = window.__fc.G.state.match.state; const from = m.teams[m.p.hero.team].ids.filter((x) => x !== 'hero').sort((a, b) => window.__fc.G.state.actors[b].pos.x - window.__fc.G.state.actors[a].pos.x)[0]; m.pacts = m.pacts.filter((x) => x.stage !== m.stage); m.offers = (m.offers ?? []).filter((o) => o.to !== 'hero' || m.p[o.from].team !== m.p.hero.team); m.offers.push({ from, to: 'hero', kind }); if (kind === 'share') { const p = m.p[from], h = m.p.hero; for (const k of Object.keys(p.bag)) p.bag[k] = p.got[k] = p.hand[k] = 0; Object.assign(p.bag, { water: 3, bread: 3 }); p.got.bread = 2; p.room = 'food'; p.hid = { thermos: 1 }; h.bag.water = 2; h.bag.bread = Math.max(1, h.bag.bread); window.__shareMate = from; } const ev = m.events[m.p.hero.team]; ev.push({ stage: m.stage, kind: 'alarm', alarm: 'blackout', n: 1 }); void window.__lsAlarm(); }, SHARE ? 'share' : 'pact');
        await page.waitForFunction(() => document.querySelector('.ls-alarm.mini') && document.querySelector('.hall-wait-chip'), null, { timeout: 12000 }).catch(() => {});
        await page.waitForTimeout(700); await shot('4-chip');
        const hit = await page.evaluate(() => { const c = document.querySelector('.hall-wait-chip')?.getBoundingClientRect(), a = document.querySelector('.ls-alarm')?.getBoundingClientRect(); return c && a ? { over: !(a.right <= c.left || a.left >= c.right || a.bottom <= c.top || a.top >= c.bottom), c: [c.left, c.top, c.right, c.bottom].map(Math.round), a: [a.left, a.top, a.right, a.bottom].map(Math.round) } : null; });
        ok(hit && !hit.over, `stage ${stage}: 「話したそう」の札が警報の帯に隠れない ${JSON.stringify(hit)}`);
      }
      // 録画と同じ道：卓の左上 → 左 → 手前。どこで「座る」が出るか
      const seen = [];
      // 話のある仲間のそばを通ると、その場で話しかけてくるので、その時は見て回らない
      if (!offer) for (const [x, y, d] of [[8, 6, 'down'], [7, 7, 'right'], [8, 8, 'right'], [9, 9, 'right'], [11, 9, 'right'], [11, 10, 'left'], [10, 10, 'down']]) { await hold(); await setPos(x, y, d); await page.waitForTimeout(260); const s = await st(); seen.push(`${x},${y},${d}:${s.label.trim() || '-'}`); if (stage === 1 && x === 8 && y === 8) await shot('1-beside-table'); if (s.phase !== 'rooms') break; }
      console.log(' act', seen.join(' '));
      if (!offer) ok(seen.length === 7 && seen.every((x) => /(座る|話す)$/.test(x)) && seen.slice(-4).every((x) => x.endsWith('座る')), `stage ${stage}: 卓のまわりのどこでも「座る」（仲間のすぐ横は「話す」）が出る`);
      if ((await st()).phase !== 'rooms') continue;
      await setPos(9, 9, 'right'); await page.waitForTimeout(260);
      const c0 = await st(); await free(); const w0 = Date.now(); await pressAct();
      let asked = 0, closed = 0, sat = 0, decl = 0, board = 0; const pend = new Set();
      while (Date.now() - w0 < 14000) { const s = await st(); if (!sat && s.seat) { sat = Date.now() - w0; if (stage === 1) await shot('2-seated'); } if (!decl && s.phase !== 'rooms') decl = Date.now() - w0; if (s.phase === 'rooms') for (const m of s.pendAll) pend.add(m + (s.mates.some((x) => x.id === m) ? '(team)' : '')); if (offer && s.top === 'choose') { asked ||= Date.now() - w0; await shot('5-offer');
        if (SHARE) {
          await page.waitForTimeout(800);
          await page.locator('.choose-dlg .btn-primary').first().tap(); await page.locator('.ls-share-pane').waitFor({ timeout: 4000 }); await page.waitForTimeout(400); await shot('7-share');
          const sh = await page.evaluate(() => ({ tags: [...document.querySelectorAll('.ls-share-side')].map((e) => [...e.querySelectorAll('.ls-shown-tag')].map((x) => x.textContent).join(',')), fit: [...document.querySelectorAll('.ls-share-side, .ls-share-side .ls-shown-tag, .ls-share-foot')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), over: [...document.querySelectorAll('.ls-share-pane')].map((e) => e.scrollHeight - e.clientHeight) }));
          console.log('share', JSON.stringify(sh)); ok(sh.fit && sh.over[0] <= 1 && sh.tags[0].split(',').length === 6 && sh.tags[0].includes('今回') && sh.tags[0].includes('前から'), `stage ${stage}: 2人のバッグが並び、札が付いて、はみ出さない`);
          const no = await untappable(page, '.ls-share-pane .btn'); ok(!no.length, `stage ${stage}: 閉じるボタンに指が届く ${no}`);
          await page.locator('.ls-share-foot .btn').tap(); await page.waitForTimeout(500); await shot('8-share-said');
          // 仲間は、見せた数より少なく報告する（自分だけが気づける）
          await page.evaluate(() => { const m = window.__fc.G.state.match.state, x = window.__shareMate; window.__shareLie = setInterval(() => { if (m.p[x].decl) { m.p[x].decl.bread = 0; clearInterval(window.__shareLie); } }, 5); });
          for (let q = 0; q < 6 && ['talk', 'choose'].includes(await top()); q++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
          closed = Date.now() - w0; continue;
        }
        await click('.choose-dlg .choice-row .btn, .choose-dlg .btn'); await page.waitForTimeout(500); if (s.board) ok(false, '返事の前に報告が開いた'); await shot('6-reply'); closed = Date.now() - w0; continue; } if (s.board) { board = Date.now() - w0; break; } await page.waitForTimeout(30); }
      if (stage === 1) await shot('3-board');
      console.log(` press at left=${Math.round(c0.left / 1000)}s → seated ${sat}ms ${offer ? `→ asked ${asked}ms → closed ${closed}ms ` : ''}→ declare ${decl}ms → board ${board}ms`, [...pend]);
      ok(sat > 0 && sat < 1500, `stage ${stage}: 押すとすぐ座る（${sat}ms）`);
      if (offer) ok(asked > 0 && asked - sat < 2500, `stage ${stage}: 座ると向こうから話しかけてくる（${asked - sat}ms）`);
      if (SHARE && offer) {
        for (let q = 0; q < 120 && (await st()).phase === 'declare'; q++) { await page.evaluate(() => { const m = window.__fc.G.state.match.state; if (!m.p.hero.decl) window.__fcAuto?.(); }); await tick(5); }
        await page.waitForTimeout(600); await shot('9-short'); const sh = await page.locator('.ls-c-short').allTextContents(); ok((await st()).phase === 'talk' && sh.length === 1, `stage ${stage}: 見た数より少ない報告に気づける ${JSON.stringify(sh)}`);
      }
      ok(board > 0 && board - Math.max(sat, closed) < 3000, `stage ${stage}: ${offer ? '返事をして' : '座って'}から報告が開くまで（${board - Math.max(sat, closed)}ms）`);
    }
  } catch (e) { bad.push(String(e)); console.log(e); await shot('error').catch(() => {}); }
  await browser.close();
  console.log(bad.length || errors.length ? `FAILED ${bad.length} ${errors.length}` : 'PASS');
  process.exit(bad.length || errors.length ? 1 : 0);
})();
