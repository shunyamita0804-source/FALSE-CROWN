// UI 第5便（フィールドと小さなボタン、2026-12-01 納品 FALSE_CROWN_UI_order5_field_v1）の画面確認。iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 人の名前の札（ふつう・同盟の仲間）、扉の名札、出口の札と矢印、調べる印（近づくと光る）
// - 行動の札（アイコン＋言葉）、トースト 3 種、補助ボタン（スキップ）、移動の円（通常・押している）、選択肢の窓の見出しの帯
// npm run build の後、sh scripts/with-preview.sh node scripts/check-ui-field.cjs [写真の保存先]（LANG_EN=1 で英語）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const en = !!process.env.LANG_EN;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const tag = en ? '_en' : '_ja';
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}${tag}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  if (en) { await page.evaluate(() => { const m = window.__fc.G.meta; m.settings.lang = 'en'; localStorage.setItem('fc.meta', JSON.stringify(m)); }); await page.reload(); await W(1500); check('英語に切り替わる', (await page.evaluate(() => document.documentElement.lang)) === 'en'); }
  if (en) await page.getByRole('button', { name: /Developer|開発者/ }).first().tap(); else await page.getByText('開発者メニュー').first().tap();
  await W(400);
  await page.getByRole('button', { name: en ? /Living Wing Hallway|生活棟 廊下/ : '生活棟 廊下' }).first().tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', 'Decline', 'End conversation']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  const assets = await page.evaluate(() => document.documentElement.dataset.uiAssets || '');
  check('CSS の部品が読み込まれている（行動の札・トースト・補助ボタン・移動の円・見出しの帯）', ['action_caption', 'toast_normal', 'aux_button_normal', 'move_base_normal', 'move_knob_normal', 'event_title_band'].every((n) => assets.includes(`v11/field/${n}`)));
  const tex = await page.evaluate(() => ['person_name_normal', 'person_name_ally', 'door_name_self', 'door_name_away', 'door_name_vacant', 'exit_sign', 'exit_arrow_north', 'exit_arrow_south', 'exit_arrow_east', 'exit_arrow_west', 'inspect_marker_normal', 'inspect_marker_near'].filter((n) => !window.__fc.field().textures.exists(`fld:${n}`)));
  check('フィールドの札の絵が読み込まれている', tex.length === 0, tex.join(','));

  // 1. 個室廊下：何人かを廊下に立たせ、1 人を同盟の仲間にする
  await page.evaluate(() => {
    const { G, sim, bonds } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    const ids = Object.keys(s.actors).filter((id) => id !== 'hero');
    ids.forEach((id, i) => { if (i < 4) sim.placeIn(s, id, 'living_hallway', { x: 8 + i * 4, y: 9 + (i % 2) }); else sim.placeIn(s, id, `bedroom_${id}`); });
    bonds.joinAlliance(s, 'hero', ids[1]);
    sim.placeIn(s, 'hero', 'living_hallway', { x: 15, y: 6 });
  });
  await W(1500);
  const r1 = await page.evaluate(() => {
    const f = window.__fc.field();
    const people = [...f.actors.values()].filter((v) => v.label.visible && v.label.text);
    const bad = []; const kinds = new Set();
    for (const v of people) {
      if (!v.plate || !v.plate.visible) { bad.push(`${v.label.text}:札なし`); continue; }
      kinds.add(v.plate.texture.key);
      const b = v.label.getBounds(); const p = v.plate.getBounds();
      if (Math.abs(b.centerX - p.centerX) > 1 || Math.abs(b.centerY - p.centerY) > 1 || p.width + 0.5 < b.width) bad.push(`${v.label.text}:ずれ`);
    }
    const doors = f.marks.filter((m) => m.type === 'NineSlice').map((m) => m.texture.key);
    const arrows = f.marks.filter((m) => m.type === 'Image' && /exit_arrow/.test(m.texture.key)).length;
    return { n: people.length, bad, kinds: [...kinds], doors, arrows };
  });
  check('名前の札が見えている全員に付き、文字の位置に合っている', r1.n >= 3 && r1.bad.length === 0, `${r1.n}人 ${r1.bad.join(' ')}`);
  // 12-18 本人：同盟の仲間も同じ札（名前の左の印は分かりにくい。同盟の印は頭の上の握手の丸だけ）
  check('同盟の仲間もふつうの札（名前の左に印を出さない）', !r1.kinds.includes('fld:person_name_ally') && r1.kinds.includes('fld:person_name_normal'), r1.kinds.join(','));
  check('個室の扉の名札（自分の部屋・ほか）', r1.doors.includes('fld:door_name_self') && r1.doors.some((k) => /door_name_(away|vacant)/.test(k)), [...new Set(r1.doors)].join(','));
  check('出口の札と向きの矢印', r1.doors.includes('fld:exit_sign') && r1.arrows >= 1, `矢印 ${r1.arrows}`);
  await shot('field_corridor');
  // 「…」の吹き出しは明るい正式の絵（UI 第5便 v2）
  await page.evaluate(() => { const s = window.__fc.G.state; const id = Object.keys(s.actors).find((k) => k !== 'hero' && s.actors[k].pos.room === 'living_hallway'); s.actors[id].bubble = { text: '…', until: s.simTime + 1e9 }; window.__bubbleId = id; });
  await W(500);
  const bub = await page.evaluate(() => { const v = window.__fc.field().actors.get(window.__bubbleId); return { img: !!v.bubbleImg?.visible, tex: v.bubbleImg?.texture.key, textAlpha: v.bubble.alpha }; });
  check('「…」の吹き出しが明るい正式の絵', bub.img && bub.tex === 'fld:conversation_bubble_light' && bub.textAlpha === 0, JSON.stringify(bub));
  await shot('bubble');
  await page.evaluate(() => { window.__fc.G.state.actors[window.__bubbleId].bubble = undefined; });

  // 2. 移動の円を押している間の絵
  const base = await page.locator('.touch-stick .stick-base').boundingBox();
  const cdp = await ctx.newCDPSession(page);
  const bg = () => page.evaluate(() => [getComputedStyle(document.querySelector('.stick-base')).backgroundImage, getComputedStyle(document.querySelector('.stick-knob')).backgroundImage]);
  const [b0, k0] = await bg();
  check('移動の円：通常の絵', /move_base_normal/.test(b0) && /move_knob_normal/.test(k0));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: base.x + base.width / 2 + 10, y: base.y + base.height / 2, id: 1 }] }); await W(200);
  const [b1, k1] = await bg();
  check('移動の円：押している絵', /move_base_pressed/.test(b1) && /move_knob_pressed/.test(k1));
  await shot('stick_pressed');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await W(300);

  // 3. リビングの椅子の前：行動の札（アイコン＋言葉）
  const seat = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    const withSeats = Object.keys(window.__fc.rooms).filter((r) => (sim.furnitureOf(r)?.seats?.length ?? 0) > 0 && !/^bedroom_|cell/.test(r));
    const room = withSeats.find((r) => /dining|living/.test(r)) || withSeats[0];
    for (const st of sim.furnitureOf(room).seats) for (let dy = -2; dy <= 3; dy++) for (const dx of [0, -1, 1]) {
      const x = Math.floor(st.hip[0] / 64) + dx, y = Math.floor(st.hip[1] / 64) + dy;
      sim.placeIn(s, 'hero', room, { x, y });
      for (const dir of ['up', 'down', 'left', 'right']) { s.actors.hero.pos.dir = dir; const t = sim.nearbyAction(s, 'hero'); if (t && t.kind === 'sit') return { room, x, y, dir }; }
    }
    return { room };
  });
  await W(1200);
  const pr = await page.evaluate(() => { const p = document.querySelector('.prompt'); const ic = p?.querySelector('img.fld-ic'); const r = p?.getBoundingClientRect(); return { shown: !!p && p.style.display !== 'none', text: p?.textContent, ic: ic?.getAttribute('src') || '', h: r ? Math.round(r.height) : 0, kind: window.__fc.field().target?.kind }; });
  check('行動の札：左の丸に行動のアイコン、右に言葉', pr.shown && /field\/cmd_/.test(pr.ic) && pr.h >= 20, `${pr.kind} ${pr.text} ${pr.ic.split('/').pop()} 高さ${pr.h} ${JSON.stringify(seat)}`);
  await shot('action_caption');

  // 4. 調べる印：近づくと光る絵
  const ins = await page.evaluate(() => {
    const { G, sim, rooms, marks } = window.__fc; const s = G.state;
    for (const id of Object.keys(rooms)) {
      if (/^bedroom_(?!hero)/.test(id)) continue;
      const list = marks.inspectsOf(rooms[id], s.flags).filter((i) => !i.glow);
      if (list.length) { sim.placeIn(s, 'hero', id, { x: list[0].x, y: list[0].y }); s.actors.hero.pos.dir = list[0].dir || s.actors.hero.pos.dir; return { room: id, id: list[0].id }; }
    }
    return null;
  });
  await W(1500);
  const im = await page.evaluate((id) => { const f = window.__fc.field(); const m = f.inspectMarks.get(id); return { tex: m?.texture.key, target: f.target?.kind, n: f.inspectMarks.size }; }, ins?.id);
  check('調べる印：対象の前では光る絵', im.n > 0 && (im.target !== 'inspect' || im.tex === 'fld:inspect_marker_near'), `${ins?.room} ${JSON.stringify(im)}`);
  await shot('inspect_marker');

  // 5. トースト 3 種（toast() と同じ形の要素を置いて見た目を確かめる）
  await page.evaluate((en) => {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.querySelector('#ui')?.appendChild(box) ?? document.body.appendChild(box); }
    const texts = en ? ['Mike seems to trust you a little more.', 'You gained 2 pieces.', 'Your promise with Coco was broken.'] : ['マイクの信頼が少し上がった', 'ピースを 2 枚もらった', 'ココとの約束が破られた'];
    ['info', 'good', 'bad'].forEach((k, i) => { const t = document.createElement('div'); t.className = `toast toast-${k} show`; t.textContent = texts[i]; box.appendChild(t); });
  }, en);
  await W(400);
  const ts = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].slice(-3).map((t) => { const cs = getComputedStyle(t); return { src: cs.borderImageSource, gem: getComputedStyle(t, '::before').backgroundImage, h: Math.round(t.getBoundingClientRect().height) }; }));
  check('トースト：ふつう・良い・悪いの絵', ts.length === 3 && ts.every((t) => /toast_normal/.test(t.src)) && ['normal', 'good', 'bad'].every((k, i) => ts[i].gem.includes(`gem_${k}`)), ts.map((t) => t.h).join(','));
  const skip = await page.evaluate(() => { const b = document.querySelector('.hud-skip'); if (!b || b.style.display === 'none') return null; const r = b.getBoundingClientRect(); return { src: getComputedStyle(b).borderImageSource, h: Math.round(r.height), w: Math.round(r.width) }; });
  check('補助ボタン（時間を進める）：枠の薄いボタンの絵', !skip || /aux_button_normal/.test(skip.src), JSON.stringify(skip));
  await shot('toasts');

  // 6. 選択肢の窓の見出しの帯（目覚ましの選択）
  page.evaluate(() => window.__fc.life.chooseAlarm()).catch(() => {});
  await W(700);
  const band = await page.evaluate(() => { const t = document.querySelector('.choose-dlg > .panel-title'); return t ? { src: getComputedStyle(t).borderImageSource, h: Math.round(t.getBoundingClientRect().height), text: t.textContent } : null; });
  check('選択肢の窓の見出しに帯', !!band && /event_title_band/.test(band.src), JSON.stringify(band && { h: band.h, text: band.text }));
  await shot('choose_band');

  { const c = page.locator('.choose-dlg .btn').last(); if (await c.count()) { await c.tap(); await W(500); } }
  // 会話：ふつうの会話のコマンドと、話題 → 噂の選択肢にアイコン
  await page.evaluate(() => { const s = window.__fc.G.state; const id = window.__bubbleId; window.__fc.G.ui.talkTo(id); });
  await W(1500);
  for (let k = 0; k < 6 && !(await page.getByRole('button', { name: en ? /^Talk/ : /^話をする/ }).count()); k++) { const box = page.locator('.dlg-box'); if (await box.count()) await box.first().tap(); await W(400); }
  await shot('talk_menu');
  const talkBtn = page.getByRole('button', { name: en ? /^Talk/ : /^話をする/ }).first();
  if (await talkBtn.count()) { await talkBtn.tap(); await W(600); }
  const rumorBtn = page.getByRole('button', { name: en ? /Rumor/i : /噂/ }).first();
  if (await rumorBtn.count()) { await rumorBtn.tap(); await W(600); }
  const icons = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg img.ch-ic')].map((i) => i.getAttribute('src').split('/').pop()));
  check('噂の選択肢に会話コマンドのアイコン（情報を聞く・噂を話す）', icons.includes('cmd_ask_info.png') && icons.includes('cmd_rumor.png'), icons.join(','));
  await shot('talk_rumor');
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  await browser.close();
  process.exit(ok === res.length ? 0 : 1);
})();
