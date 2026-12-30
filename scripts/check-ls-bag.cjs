// ラスト・サバイバル：マス目のバッグと食事（2026-12-25 本人）。整理（押して動かす・回す・置いていく）→報告→見せる→食事→寝室→朝を、指の操作で確かめる。実機ではない。
// npm run build → IPHONE=1 sh scripts/with-preview.sh node scripts/check-ls-bag.cjs /tmp/ls-bag
const { chromium } = require('playwright'), fs = require('node:fs');
const { newPhoneContext, untappable } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || '/tmp/ls-bag'; fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser, { deviceScaleFactor: +(process.env.DPR || 1) })).newPage(), errors = [], bad = [];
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
    for (const q of ['.lsv', '.lss-stage', '.lss-dead', '.ls-tour-skip', '.dlg-box']) if (await click(q)) return true;
    return false;
  };
  /** 次の「小部屋へ」まで進める */
  const toRooms = async (stage) => {
    for (let k = 0; k < 1500; k++) {
      const s = await st();
      if (!s.alive) throw Error('hero died');
      if (s.stage === stage && s.phase === 'rooms') return s;
      await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.teams[m.p.hero.team].ids) for (const q of ['w', 'f', 't']) m.p[id].g[q] = Math.max(m.p[id].g[q], 70); });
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
    const hero = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__fc.G.state.match.state.p.hero)));
    const fit = async (sel, label) => { const no = await untappable(page, sel); ok(!no.length, `${label}：指が届く ${no}`); };
    const drag = async (from, to, n = '') => { await page.mouse.move(from.x, from.y); await page.mouse.down(); for (let k = 1; k <= 8; k++) { await page.mouse.move(from.x + ((to.x - from.x) * k) / 8, from.y + ((to.y - from.y) * k) / 8); await page.waitForTimeout(25); } if (n) await shot(n); await page.mouse.up(); await page.waitForTimeout(300); };
    /** 「バッグ」を押して開く。食事や夜の画面が閉じた直後は、ボタンが出るまで少し待つ */
    const openBag = async () => { for (let q = 0; q < 20 && !(await say(/^バッグ$/)); q++) await page.waitForTimeout(150); await page.locator('.ls-gbv').waitFor({ timeout: 4000 }); await page.waitForTimeout(500); };
    await toRooms(1);
    while (await top()) { if (!(await pass())) await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
    // 散らかったバッグ：空きは5マスあるのに、縦に2つ続く所が無い形も混ぜる
    await page.evaluate(() => { const m = window.__fc.G.state.match.state, h = m.p.hero; h.plan = 'food'; h.hid = { secret: 1 }; Object.assign(h.bag, { water: 1, kairo: 1, coat1: 1 }); Object.assign(h.known, { water: 1 });
      h.lay = [{ k: 'water', x: 0, y: 1 }, { k: 'kairo', x: 1, y: 0 }, { k: 'coat1', x: 2, y: 1 }]; });
    await setPos(7, 4); await walk('ArrowUp', 600); await pressAct(); await page.waitForTimeout(1200);
    let x = await st(); ok(x.room === 'food' && !x.out, `食糧庫に入った（${x.room}）`); await shot('b01-room'); await fit('.ls-rhud-acts .btn', '小部屋のボタン');
    // 全部の棚から山ほど出す
    await page.evaluate(() => { const r = window.__fc.G.state.match.state.p.hero.inRoom; r.spots.forEach((q, i) => { for (const k of Object.keys(q.bag)) q.bag[k] = 0; if (i < 4) q.bag.bread = 2; else if (i === 4) q.bag.cook = 1; }); });
    /** 棚を1つ全部調べて取る */
    const dig = async (i, n = '') => {
      await page.evaluate((i) => window.__lsRoom('open', i), i); await page.locator('.ls-cf-stage').waitFor({ timeout: 5000 });
      for (let k = 0; k < 8 && (await page.locator('.ls-cf-junk').count()); k++) { await page.locator('.ls-cf-junk').first().click(); await page.waitForTimeout(800); }
      for (let k = 0; k < 12 && (await page.locator('.ls-cf-item').count()); k++) { await page.locator('.ls-cf-item').first().click(); await page.waitForTimeout(200); }
      if (n) await shot(n);
      await page.getByRole('button', { name: '終わる', exact: true }).click(); await page.locator('.ls-close').waitFor({ state: 'detached', timeout: 5000 });
    };
    for (let i = 0; i < 5; i++) { await dig(i, i === 2 ? 'b02-dug' : ''); await page.waitForTimeout(900); if (await page.locator('.ls-gbv').count()) break; }
    ok(await page.locator('.ls-gbv').count(), '入らない物が出たら、バッグが自分で開く'); await shot('b03-full');
    let h = await hero(); console.log('lay', JSON.stringify(h.lay), 'floor', JSON.stringify(h.inRoom.floor));
    await fit('.ls-gbv .btn', 'バッグの画面のボタン');
    // 整理：外から描かれた位置を指でたどる
    const box = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; };
    const cell = (x, y, b = 0) => box(`.ls-gb-grid[data-b="${b}"] .ls-gb-cell[data-x="${x}"][data-y="${y}"]`);
    const at = (k) => h.lay.findIndex((q) => q.k === k);
    const item = (k) => box(`.ls-gb-it.grab[data-i="${at(k)}"]`);
    console.log('1マスの幅', Math.round((await cell(0, 0)).w));
    // カイロを二重底へ
    await drag(await item('kairo'), await cell(0, 0, 1), 'b04-drag'); h = await hero(); ok(h.lay.some((q) => q.k === 'kairo' && q.b), 'カイロを二重底へ動かせる'); await shot('b05-bottom');
    // 物を選ぶ → 説明
    await page.mouse.click((await item('water')).x, (await item('water')).y); await page.waitForTimeout(300); await shot('b06-water'); await fit('.ls-gb-acts .btn', '水の説明のボタン');
    await page.mouse.click((await item('water')).x, (await item('water')).y); await page.waitForTimeout(200);
    // 乾パンを1つ足元へ、足元の食材を空いた所へ
    const f0 = h.inRoom.floor.length; await drag(await item('bread'), await box('.ls-gb-tray'), 'b07-tofloor'); h = await hero(); ok(h.inRoom.floor.length === f0 + 1, `足元へ置ける（${f0}→${h.inRoom.floor.length}）`);
    await shot('b08-floor');
    const free = await page.evaluate(() => { const l = window.__fc.G.state.match.state.p.hero.lay.filter((q) => !q.b); const c = new Set(); for (const q of l) { const b = { water: [1, 2], coat1: [1, 2] }[q.k] ?? [1, 1]; const [w, e] = q.r ? [b[1], b[0]] : b; for (let i = 0; i < w; i++) for (let j = 0; j < e; j++) c.add(`${q.x + i},${q.y + j}`); } for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) if (!c.has(`${x},${y}`)) return { x, y }; return null; });
    if (free) { await drag(await box('.ls-gb-tray .ls-gb-it'), await cell(free.x, free.y)); h = await hero(); ok(h.inRoom.floor.length === f0, `足元からバッグへ入れられる（${h.inRoom.floor.length}）`); await shot('b09-back'); }
    await click('.ls-gbv .ls-x'); await page.waitForTimeout(400); await shot('b10-room');
    // 出る：足元の物は置いていく
    await setPos(10, 9); await page.waitForTimeout(300); await walk('ArrowDown', 1200); await pressAct(); await page.waitForTimeout(900); await shot('b11-left');
    h = await hero(); ok(h.out && !h.inRoom, '部屋を出た');
    // 共用部屋のバッグ
    for (let q = 0; q < 10 && (await top()); q++) { await pass(); await page.waitForTimeout(200); }
    await openBag(); await shot('b12-common'); await page.mouse.click((await item('bread')).x, (await item('bread')).y); await page.waitForTimeout(300); await shot('b13-bread');
    await click('.ls-gbv .ls-x'); await page.waitForTimeout(300);
    // 報告
    for (let q = 0; q < 900; q++) { x = await st(); if (x.phase === 'declare' && (await page.locator('.ls-bagrep').count())) break; if (x.phase === 'rooms') { await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.teams[m.p.hero.team].ids) { const w = id !== 'hero' && window.__lsNpc(id).walk; if (w && w.state === 'inside') w.until = 0; } }); await setPos(10, 10); await walk('ArrowUp', 200); if (/座/.test((await st()).label)) await pressAct(); } if (!(await pass())) await tick(5); }
    await page.waitForTimeout(600); await shot('r1-report'); ok(await page.locator('.ls-bagrep').count(), `報告の画面（${(await st()).phase}）`); await fit('.ls-bagrep button.ls-gb-it, .ls-board .btn', '報告');
    { const n = (c) => page.locator(`.ls-bagrep button.ls-gb-it.${c}`).count(), n0 = await n('tell'); await page.locator('.ls-bagrep button.ls-gb-it.tell').last().click(); await page.waitForTimeout(300); await shot('r2-hide'); ok((await n('quiet')) === 1 && (await n('tell')) === n0 - 1, `押すと「黙る」に替わる（報告 ${n0}→${await n('tell')}）`);
      await page.locator('.ls-bagrep button.ls-gb-it.quiet').first().click(); await page.waitForTimeout(300); ok((await n('tell')) === n0, 'もう一度押すと「報告」に戻る'); }
    await page.evaluate(() => window.__fcAuto?.()); 
    let k = 0; const seenPh = new Set();
    for (let q = 0; q < 900; q++) { x = await st(); if (x.phase === 'next') break;
      if (x.phase !== 'meal' && !seenPh.has(x.phase)) { seenPh.add(x.phase); await page.waitForTimeout(400); await shot(`p-${x.phase}`); }
      if (await page.locator('.lsm').count()) { for (let z = 0; z < 60 && (await page.locator('.lsm').count()); z++) { await page.waitForTimeout(1300); await shot(`m-${k++}`); await fit('.lsm .btn', '食事のボタン'); await click('.lsm .btn'); await page.waitForTimeout(300); } continue; }
      if (x.phase === 'meal') { if (!x.seat && !(await top())) await setPos(10, 9); await tick(5); await page.waitForTimeout(60); continue; }
      if (await pass()) { await page.waitForTimeout(100); continue; }
      await page.evaluate(() => window.__fcAuto?.()); await tick(5); }
    ok(k >= 2, `食事の画面を ${k} 段見た`); ok((await st()).phase === 'next', `食事を終えると寝室へ向かう（${(await st()).phase}）`);
    // 共用部屋で口にする：全員に見える
    for (let q = 0; q < 10 && (await top()); q++) { await pass(); await page.waitForTimeout(200); }
    await page.evaluate(() => { const h = window.__fc.G.state.match.state.p.hero; Object.assign(h.g, { w: 50, f: 50, t: 50 }); });
    await openBag(); h = await hero(); await shot('n0-bag'); { const a = await item('water'); await page.mouse.click(a.x, a.y); } await page.waitForTimeout(300); await shot('n1-common'); await page.locator('.ls-gb-acts .btn').first().tap(); await page.waitForTimeout(900); await shot('n2-gain'); for (let q = 0; q < 12 && (await top()); q++) { if (!(await click('.lsv'))) await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    ok((await hero()).bag.water === h.bag.water - 1, '共用部屋で水を口にできる');
    // 寝室：横になる前にバッグから使う
    for (let q = 0; q < 40 && (await st()).pos.room !== 'ls_bed'; q++) { if ((await st()).phase === 'next') { await setPos(17, 7); await walk('ArrowRight', 600); await pressAct(); await page.waitForTimeout(800); } else await tick(5); while (await pass()) await page.waitForTimeout(100); }
    await page.waitForTimeout(500); await shot('n3-bed'); await openBag(); h = await hero(); { const it = ['kairo', 'bread'].find((z) => h.bag[z]); const a = await item(it); await page.mouse.click(a.x, a.y); await page.waitForTimeout(300); await shot('n4-bedbag'); await page.locator('.ls-gb-acts .btn').first().tap(); await page.waitForTimeout(900); await shot('n5-bedgain'); ok((await hero()).bag[it] === h.bag[it] - 1, `寝室で${it}を使える`); }
    for (let q = 0; q < 12 && (await top()); q++) { if (!(await click('.lsv'))) await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    await page.evaluate(() => { const m = window.__fc.G.state.match.state, b = m.teams[m.p.hero.team].beds; window.__lsBed(b.length < 3 ? -1 : b.findIndex((x) => !x.people.length)); }); let g = 0;
    for (let q = 0; q < 600; q++) { const z = await top(); if ((await st()).stage === 2 && !z) break; if (z === 'lsNight') { await page.waitForTimeout(400); await click('.ls-night-veil'); } else if (z === 'lsWall') await say(/^目を閉じる$/); else if (z === 'lsGain') { await page.waitForTimeout(1500); await shot(`n6-morning-${g++}`); await click('.lsv'); } else if (!(await pass())) await tick(5); await page.waitForTimeout(100); }
    ok(g > 0, `朝のゲージを ${g} 回見た`);
    // 見せて・見せ合う・変電室の報告の見た目
    await page.evaluate(() => { const G = window.__fc.G, m = G.state.match.state, a = m.teams[m.p.hero.team].ids.find((q) => q !== 'hero'); const z = { water: 0, bread: 0, can: 0, cook: 0, spoiled: 0, coat1: 0, coat2: 0, kairo: 0, blanket: 0, heater: 0 }; window.__ph = m.phase; m.phase = 'answer'; /* 見せてもらう段の間だけ開く画面 */
      window.__lsShown(a, { bag: { ...z, bread: 2 }, bag2: { ...z, water: 1, can: 1 }, open: { ...z, kairo: 1 }, hids: ['key'], lay: [{ k: 'water', x: 0, y: 0 }, { k: 'can', x: 2, y: 2 }, { k: 'kairo', x: 1, y: 0 }, { k: 'key', x: 2, y: 0 }] }); });
    await page.waitForTimeout(700); await shot('s1-shown'); ok(await page.locator('.ls-shown').count(), '見せてもらったバッグが開く'); await page.evaluate(() => { window.__fc.G.state.match.state.phase = window.__ph; }); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await page.evaluate(() => { const m = window.__fc.G.state.match.state, a = m.teams[m.p.hero.team].ids.find((q) => q !== 'hero'); const z = { water: 0, bread: 0, can: 0, cook: 0, spoiled: 0, coat1: 0, coat2: 0, kairo: 0, blanket: 0, heater: 0 };
      window.__lsShare({ stage: m.stage, kind: 'share', who: a, to: 'hero', bag: { ...z, water: 1, bread: 2 }, bag2: { ...z, water: 1, coat2: 1 }, fresh: { ...z, bread: 2 }, fresh2: { ...z, water: 1 }, lay: [{ k: 'water', x: 0, y: 0 }, { k: 'bread', x: 1, y: 0 }, { k: 'bread', x: 2, y: 1 }], lay2: [{ k: 'water', x: 0, y: 0 }, { k: 'coat2', x: 1, y: 1 }] }); });
    await page.waitForTimeout(700); await shot('s2-share');
  } catch (e) { bad.push(String(e)); console.log(e); await shot('error').catch(() => {}); }
  await browser.close();
  console.log(bad.length || errors.length ? `FAILED ${bad.length} ${errors.length}` : 'PASS');
  process.exit(bad.length || errors.length ? 1 : 0);
})();
