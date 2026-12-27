// 監獄棟のトイレ・シャワー（監獄 水回り v1、2026-11-30、docs/prison_wc.md）と、第零牢への隠し通路が開く絵の画面確認。
// iPhone 横画面相当（Playwright）。実機 iPhone ではない。
// - 共同牢の下の小さな扉（トイレ・シャワー）まで歩いて、下へ進むと前室に入る（キー操作で実際に歩く）
// - 前室：背景 1 枚、案内板 2 枚と文字、1 画面、扉が操作の部品に隠れない、人物 0.65 倍
// - 男女の内部：前室の扉から入る、反対の性別の扉からは入れない、部品の層（納品の phase と sort_y）、引き戸が途中を通って開く、
//   施錠・使用中、中の人は扉の奥、使用中の個室に入れない、洗面台・タオル棚・返却かご、出口から前室へ、前室から共同牢へ
// - NPC 4 人（監獄棟に移った人）がトイレの用事でそろって来る
// - 隠し通路：h04_open で石板が途中の絵を送って開き、開口部の扉のマスから下へ進むと第零牢へ
// npm run build の後、sh scripts/with-preview.sh node scripts/check-prison-wc.cjs [写真の保存先]
// IPHONE=1 でノッチのある iPhone の横画面
const { chromium } = require('playwright');
const { newPhoneContext, seeStories } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const tag = process.env.IPHONE ? 'notch_' : '';
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${tag}${name}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900); await seeStories(page);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
    s.actors.hero.house = 'prison';
    s.flags.h04_open = false;
    for (const k of ['toilet', 'shower']) s.flags[`wash:${k}:${s.day}`] = true; // 水回りの出来事（壊れたトイレなど）は確認をさえぎるので、済んだことにする
    if (!s.claimed.includes('esc:soap')) s.claimed.push('esc:soap'); // 個室に入る前に出る、脱獄の石鹸の話も同じ
  });
  const hero = () => page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return { room: a.pos.room, x: a.pos.x, y: a.pos.y, dir: a.pos.dir, moving: !!a.step || (a.path || []).length > 0 }; });
  const walkTo = async (tx, ty) => {
    await page.evaluate(([tx, ty]) => { const { G, sim } = window.__fc; sim.setPathTo(G.state, G.state.actors.hero, tx, ty); }, [tx, ty]);
    for (let i = 0; i < 160; i++) { await W(200); const p = await hero(); if (!p.moving) return p; }
    return null;
  };
  const hold = async (key, ms) => { await page.keyboard.down(key); await W(ms); await page.keyboard.up(key); await W(300); };
  const imgs = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Image' && o.visible).map((o) => ({ key: o.texture.key.replace('asset:', ''), x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.displayWidth), h: Math.round(o.displayHeight), depth: o.depth })));
  const texts = () => page.evaluate(() => window.__fc.G.field.children.list.filter((o) => o.type === 'Text' && o.visible).map((o) => o.text));
  const toScreen = (pts) => page.evaluate((pts) => {
    const F = window.__fc.G.field; const cam = F.cameras.main; const c = F.game.canvas.getBoundingClientRect();
    const sx = c.width / F.game.scale.width, sy = c.height / F.game.scale.height;
    return pts.map(([x, y]) => [Math.round(c.left + (cam.x + (x - cam.worldView.x) * cam.zoom) * sx), Math.round(c.top + (cam.y + (y - cam.worldView.y) * cam.zoom) * sy)]);
  }, pts);
  const covered = (pts) => page.evaluate((pts) => pts.map(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    const ui = el && el.tagName !== 'CANVAS' ? (el.closest('.touch-stick') ? 'stick' : (el.className || el.tagName)) : '';
    const st = document.querySelector('.stick-base'); const r = st && st.getBoundingClientRect();
    const inStick = r && r.width ? Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)) <= r.width / 2 : false;
    return { x, y, ui: String(ui).slice(0, 40), inStick };
  }), pts);
  const heroView = () => page.evaluate(() => { const v = window.__fc.G.field.actors.get('hero'); return { x: Math.round(v.sprite.x), y: Math.round(v.sprite.y), depth: v.sprite.depth, h: v.sprite.displayHeight, w: v.sprite.displayWidth, label: v.label.visible }; });
  const phaseOf = (IR, c) => page.evaluate(([k]) => window.__fc.G.state.toilets?.[k]?.phase, [`${IR}:${c}`]);
  const waitPhase = async (IR, ph, c = 'cubicle_1') => { for (let i = 0; i < 400; i++) { if ((await phaseOf(IR, c)) === ph) return true; await W(20); } return false; };
  const freeze = (on) => page.evaluate(([on]) => { const { G } = window.__fc; G.cutscene = on ? (dt) => { G.state.simTime -= dt; } : null; }, [on]);
  const closeText = async () => { for (let i = 0; i < 3; i++) { const b = page.getByRole('button', { name: /^(次へ|閉じる|OK)$/ }); if (await b.count()) { await b.last().tap(); await W(300); } else { await page.touchscreen.tap(422, 300); await W(300); } } };
  const inspectHere = async (dir) => {
    if (dir) await page.evaluate(([d]) => { window.__fc.G.state.actors.hero.pos.dir = d; }, [dir]);
    await W(400);
    const tg = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
    if (tg) await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
    await W(700);
    return tg;
  };

  for (const kind of ['toilet', 'shower']) {
    const V = `prison_${kind}`;
    const name = kind === 'toilet' ? 'トイレ' : 'シャワー';
    // 1. 共同牢の下の小さな扉まで歩いて、下へ進む
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'prison_cells', { x: 20, y: 15 }); });
    await W(1500);
    const dx = kind === 'toilet' ? 9 : 32;
    let p = await walkTo(dx, 15);
    check(`共同牢：${name}の扉の前へ歩ける`, p && p.room === 'prison_cells' && p.x === dx && p.y === 15, JSON.stringify(p));
    await shot(`${kind}_00_cells_door`);
    // 直し v2：前室に入った時、通った中央の扉が開いた絵になる（0.65 秒）
    let doorOpen = false;
    const holding = hold('ArrowDown', 700);
    for (let i = 0; i < 40 && !doorOpen; i++) { await W(30); const L0 = await imgs(); if (L0.some((o) => o.key === 'props/prison_wc/v_entry_1_open')) { doorOpen = true; await shot(`${kind}_01b_door_open`); } }
    await holding;
    await W(1500);
    check(`${name}前室：通った中央の扉が開いた絵になる`, doorOpen);
    p = await hero();
    check(`下へ進むと監獄棟の${name}の前室に入り、上の中央の扉の前に立つ`, p.room === V && [9, 10].includes(p.x) && p.y === 4, JSON.stringify(p));
    await W(600);
    const L = await imgs();
    const bg = L.filter((o) => o.key.startsWith('maps/'));
    check(`${name}前室：背景は 1 枚（1280×720）`, bg.length === 1 && bg[0].key === 'maps/b1/prison_wc_vestibule' && bg[0].w === 1280 && bg[0].h === 720, JSON.stringify(bg));
    const doors = L.filter((o) => /v_entry_\d_closed$/.test(o.key)).map((o) => [o.x, o.y, o.w, o.h]);
    check(`${name}前室：入口の扉 3 枚が閉じた絵で納品の位置・原寸`, JSON.stringify(doors.sort((a, b) => a[0] - b[0])) === JSON.stringify([[304, 56, 184, 230], [548, 56, 184, 230], [792, 56, 184, 230]]), JSON.stringify(doors));
    const signs = L.filter((o) => o.key.includes('_sign_')).map((o) => [o.key.split('/').pop(), o.x, o.y, o.w, o.h]);
    check(`${name}前室：案内板 2 枚が納品の位置・原寸`, JSON.stringify(signs.sort()) === JSON.stringify([['v_sign_female_blank', 988, 126, 108, 36], ['v_sign_male_blank', 184, 126, 108, 36]]), JSON.stringify(signs));
    const tx = await texts();
    check(`${name}前室：案内板の文字（男性用・女性用）をゲームが描く`, tx.includes('男性用') && tx.includes('女性用'), JSON.stringify(tx.slice(0, 20)));
    const hv = await heroView();
    check(`${name}前室：人物の大きさは 0.65 倍（約 125×166）`, Math.abs(hv.h - 166.4) < 0.5 && Math.abs(hv.w - 124.8) < 0.5, JSON.stringify(hv));
    const view = await page.evaluate(() => { const c = window.__fc.G.field.cameras.main; return { x: c.worldView.x, y: c.worldView.y, w: c.worldView.width, h: c.worldView.height }; });
    check(`${name}前室：左の壁から右の壁までを画面いっぱいに写す（maps.ts の closeUp、D-3273。縦は主人公に付いて動く）`, view.w < 1300 && Math.abs(view.x + view.w / 2 - 640) < 1.5, JSON.stringify(view));
    const marks = { 男性の扉: [396, 230], 共同牢の扉: [640, 230], 女性の扉: [884, 230], 男性の案内板: [256, 144], 女性の案内板: [1078, 144] };
    const cov = await covered(await toScreen(Object.values(marks)));
    Object.keys(marks).forEach((k, i) => check(`${name}前室：${k}が操作の部品に隠れない`, !cov[i].inStick && (!cov[i].ui || cov[i].ui === 'stick'), JSON.stringify(cov[i])));
    await shot(`${kind}_01_vestibule`);

    // 2. 男女の内部
    for (const [g, label, door] of [['m', '男性', 5], ['f', '女性', 13]]) {
      const IR = `${V}_${g === 'm' ? 'male' : 'female'}`;
      const tg = `${kind}_${g === 'm' ? 'male' : 'female'}`;
      await page.evaluate(([g]) => { const { G, art } = window.__fc; G.state.hero.gender = g; art.setHeroGender(g); }, [g]);
      await walkTo(g === 'm' ? 13 : 5, 4);
      await hold('ArrowUp', 700); await W(900);
      p = await hero();
      check(`${name}・${label}の主人公：反対の扉からは入れない`, p.room === V, JSON.stringify(p));
      await walkTo(door, 4);
      await hold('ArrowUp', 700); await W(1600);
      p = await hero();
      check(`${name}・${label}：扉から上へ進むと${label}用に入り、出口の前で上を向く`, p.room === IR && [9, 10].includes(p.x) && p.y === 9 && p.dir === 'up', JSON.stringify(p));
      await W(600);
      const L2 = await imgs();
      check(`${name}・${label}：背景は共通の絵 1 枚（不透過なので下敷きは無い）`, L2.filter((o) => o.key.startsWith('maps/')).map((o) => o.key).join() === `maps/b1/prison_${kind}_interior` && !L2.some((o) => o.key.startsWith('under:')), '');
      const dep = Object.fromEntries(L2.filter((o) => o.key.includes('prison_wc/')).map((o) => [o.key.split('/').pop(), o.depth]));
      const p1 = kind === 'toilet' ? 't' : 's';
      check(`${name}・${label}：壁の前景は 190・200、出口の壁 500、灯りは左右の 2 つ（まん中は引き戸が来るので外した）300.282`, dep[`${p1}_cubicle_side_foreground`] === 190 && dep[`${p1}_cubicle_front_foreground`] === 200 && dep.t_exit_wall_foreground === 500 && dep.t_lamp_right_on === 300.282 && !dep.t_lamp_center_on && dep.t_lamp_left_on === 300.282, JSON.stringify(dep));
      const doors = L2.filter((o) => /_cubicle_door$/.test(o.key));
      check(`${name}・${label}：扉は 2 枚とも閉じた位置（壁の手前の層 204）`, doors.length === 2 && doors.every((o) => o.depth === 204 && o.y === 32), JSON.stringify(doors));
      const ind = L2.filter((o) => o.key.includes('indicator')).map((o) => [o.key.split('_').pop(), o.x, o.y, o.depth]).sort((a, b) => a[1] - b[1]);
      const want = kind === 'toilet' ? [[324, 140], [674, 140]] : [[319, 140], [684, 140]];
      void want;
      check(`${name}・${label}：空きの時は印を出さない（使用中だけ札を出す。2026-12-01）`, ind.length === 0, JSON.stringify(ind));
      const hs = await heroView();
      check(`${name}・${label}：人物は 0.65 倍、共用部の層（300 台）`, Math.abs(hs.h - 166.4) < 0.5 && hs.depth > 300 && hs.depth < 301, JSON.stringify(hs));
      await shot(`${tg}_10_enter`);
      const m3 = kind === 'toilet' ? { 出口: [640, 660], 個室1の扉: [467, 170], 個室2の扉: [817, 170], 表示1: [346, 151], 表示2: [696, 151], 洗面台1: [1085, 250], 洗面台2: [1190, 250] } : { 出口: [640, 660], 個室1の扉: [458, 170], 個室2の扉: [823, 170], 表示1: [341, 151], 表示2: [706, 151], タオル棚: [1160, 250], 返却かご: [1160, 440] };
      // 縦は主人公に付いて動く（closeUp）。出口は入ってすぐの所で、返却かごはその横で、ほかは奥の壁に近づいた所で見る
      const near = new Set(['出口', '返却かご']);
      const covIn = await covered(await toScreen(Object.values(m3)));
      p = await walkTo(9, 5); await W(500);
      const covUp = await covered(await toScreen(Object.values(m3)));
      const cov3 = Object.keys(m3).map((k, i) => (near.has(k) ? covIn[i] : covUp[i]));
      await shot(`${tg}_10b_near`);
      Object.keys(m3).forEach((k, i) => check(`${name}・${label}：${k}が操作の部品に隠れない`, !cov3[i].inStick && (!cov3[i].ui || cov3[i].ui === 'stick'), JSON.stringify(cov3[i])));

      // 使う前の設備（シャワー：タオル棚）
      if (kind === 'shower') {
        p = await walkTo(16, 5);
        const t = await inspectHere('right');
        check(`${name}・${label}：タオル棚の前へ歩けて調べると「棚から乾いたタオルを一枚取った。」`, p && p.x === 16 && p.y === 5 && t && t.id.endsWith('_towel') && (await page.locator('body').innerText()).includes('棚から乾いたタオルを一枚取った。'), JSON.stringify(p) + JSON.stringify(t));
        await shot(`${tg}_11_towel`);
        await closeText();
        const d = (await heroView()).depth;
        check(`${name}・${label}：タオル棚の前の人は棚（sort_y 360）より手前`, d > 300.36 && d < 500, String(d));
      }

      // 個室 1
      p = await walkTo(7, 5);
      await hold('ArrowUp', 250); await W(400);
      p = await hero();
      check(`${name}・${label}：個室 1 の扉の前へ歩ける`, p.room === IR && p.x === 7 && p.y === 4, JSON.stringify(p));
      const t1 = await page.evaluate(() => { const a = window.__fc.G.field.target; return a ? { kind: a.kind, id: a.ins && a.ins.id } : null; });
      check(`${name}・${label}：個室の前で「調べる」が出る`, t1 && t1.kind === 'inspect' && /cubicle_1$/.test(t1.id), JSON.stringify(t1));
      await page.evaluate(() => { const { G } = window.__fc; G.interact(G.field.target); });
      const x0 = kind === 'toilet' ? 369 : 360; // 引き戸の板 1 枚（cubicle_door）の、閉じた時の絵の左端
      const sl = kind === 'toilet' ? 166 : 168;
      const leafAt = (v) => v.filter((o) => o.key.endsWith('_cubicle_door') && o.x <= x0 && o.x >= x0 - sl);
      let mid = null;
      for (let i = 0; i < 120 && !mid; i++) { const v = await imgs(); const lf = leafAt(v).filter((o) => o.x < x0 - 20 && o.x > x0 - sl + 20); if (lf.length === 1) mid = { v, lf: lf[0] }; else await W(15); }
      if (mid) { await freeze(true); await W(150); await shot(`${tg}_12_door_sliding`); await freeze(false); }
      check(`${name}・${label}：引き戸は途中の位置を通る（板を左へ動かす、壁の手前の層 204）`, mid && mid.lf.depth === 204 && mid.lf.y === 32, JSON.stringify(mid && mid.lf));
      await waitPhase(IR, 'in');
      await freeze(true); await W(500);
      const v1 = await imgs();
      await shot(`${tg}_13_entering`);
      await freeze(false);
      check(`${name}・${label}：入る間は、開き切った板が壁の前に見えている`, leafAt(v1).length === 1 && leafAt(v1)[0].x === x0 - sl, '');
      await waitPhase(IR, 'use');
      await W(150);
      const v2 = await imgs(); const h2 = await heroView();
      check(`${name}・${label}：閉めて施錠・使用中の表示`, leafAt(v2).some((o) => o.x === x0) && v2.some((o) => o.key.endsWith('indicator_occupied')), '');
      check(`${name}・${label}：中の人は扉より奥の層（100 台）、名札なし`, h2.depth >= 100 && h2.depth < 150 && !h2.label, JSON.stringify(h2));
      await shot(`${tg}_14_occupied`);
      if (kind === 'shower') {
        let at = null;
        for (let i = 0; i < 250 && !at; i++) { const h = await heroView(); if (h.y === 174) at = h; else await W(20); }
        check(`${name}・${label}：閉めた扉の奥でシャワーの位置 (460,174) へ`, at && at.x === 460 && at.depth < 150, JSON.stringify(at));
      }
      // 主人公は「出る」を押すまで中にいる（2026-11-30）
      await page.evaluate(() => window.__fc.toilet.requestLeave(window.__fc.G.state));
      await waitPhase(IR, 'out');
      await W(2400);
      p = await hero();
      const v3 = await imgs();
      check(`${name}・${label}：出て扉を閉め、空きに戻る（空きの印は出さない。施錠中の印も消える）`, !(await phaseOf(IR, 'cubicle_1')) && p.x === 7 && p.y === 4 && v3.filter((o) => o.key.endsWith('indicator_vacant')).length === 0 && v3.filter((o) => o.key.endsWith('indicator_occupied')).length === 0, JSON.stringify(p));

      // 個室 2 を NPC が使用中
      const nid = await page.evaluate(([IR, g, kind]) => {
        const { G, sim } = window.__fc; const s = G.state;
        const id = g === 'm' ? 'npc_02_kanzaki' : 'npc_03_kurose';
        sim.placeIn(s, id, IR, { x: kind === 'toilet' ? 13 : 12, y: 4 });
        const a = s.actors[id]; a.busyUntil = 1e15; a.goal = undefined; a.path = [];
        s.toilets = s.toilets || {}; s.toilets[`${IR}:cubicle_2`] = { who: id, phase: 'use', t: s.simTime, useMs: 1e9 };
        return id;
      }, [IR, g, kind]);
      await W(500);
      const n4 = await page.evaluate(([id]) => { const v = window.__fc.G.field.actors.get(id); return v ? { depth: v.sprite.depth, label: v.label.visible } : null; }, [nid]);
      check(`${name}・${label}：使用中の個室 2 の中の NPC は扉の奥（名札なし）`, n4 && n4.depth < 150 && !n4.label, JSON.stringify(n4));
      await page.evaluate(([IR, kind]) => { const { G, rooms } = window.__fc; const ins = rooms[IR].inspects.find((i) => i.event === `${kind}_cubicle_2`); G.interact({ kind: 'inspect', ins }); }, [IR, kind]);
      await W(700);
      check(`${name}・${label}：使用中の個室を調べると「使用中だ。鍵がかかっている。」`, (await page.locator('body').innerText()).includes('使用中だ。鍵がかかっている。'), '');
      await shot(`${tg}_15_npc_occupied`);
      await closeText();
      await page.evaluate(([IR, id]) => { const { G, sim } = window.__fc; const s = G.state; delete s.toilets[`${IR}:cubicle_2`]; sim.placeIn(s, id, `bedroom_${id}`); s.actors[id].busyUntil = 0; }, [IR, nid]);

      // 使った後の設備（トイレ：洗面台 2 台、シャワー：返却かご）
      if (kind === 'toilet') {
        // 監獄 1201b：洗面台は奥の壁の右寄りに 2 台（横 16・18、縦 4 で上を向く）
        for (const [x, sy] of [[16, 290], [18, 290]]) {
          p = await walkTo(x, 4);
          const t = await inspectHere('up');
          check(`${name}・${label}：洗面台（横 ${x}）の前で調べると「手を洗った。」`, p && p.x === x && p.y === 4 && t && /basin_\d$/.test(t.id) && (await page.locator('body').innerText()).includes('手を洗った。'), JSON.stringify(p) + JSON.stringify(t));
          if (x === 18) await shot(`${tg}_16_basin`);
          await closeText();
          const d = (await heroView()).depth;
          check(`${name}・${label}：洗面台の前の人は洗面台（下の端 ${sy}）より手前`, d > 300 + sy / 1000 && d < 500, String(d));
        }
      } else {
        p = await walkTo(17, 8);
        const t = await inspectHere('up');
        check(`${name}・${label}：返却かごの前で調べると「使ったタオルを返却かごに入れた。」`, p && p.x === 17 && p.y === 8 && t && t.id.endsWith('_basket') && (await page.locator('body').innerText()).includes('使ったタオルを返却かごに入れた。'), JSON.stringify(p) + JSON.stringify(t));
        await shot(`${tg}_16_basket`);
        await closeText();
        const d = (await heroView()).depth;
        check(`${name}・${label}：返却かごの前の人は、かご（sort_y 502）より手前、出口の壁より奥`, d > 300.502 && d < 500, String(d));
      }

      // 出口から前室へ
      await walkTo(9, 9);
      await hold('ArrowDown', 700); await W(1600);
      p = await hero();
      check(`${name}・${label}：出口から下へ進むと前室の${label}用の扉の前に戻る`, p.room === V && (p.x === door || p.x === door + 1) && p.y === 4, JSON.stringify(p));
    }
    await page.evaluate(() => { const { G, art } = window.__fc; G.state.hero.gender = 'm'; art.setHeroGender('m'); });

    // NPC 4 人（監獄棟に移った人）がそろって来る
    if (kind === 'toilet') {
      await walkTo(3, 8);
      const IR = 'prison_toilet_male';
      const npcs = await page.evaluate(([IR]) => {
        const { G, sim } = window.__fc; const s = G.state;
        const men = Object.keys(s.actors).filter((x) => /^npc_0[2468]_/.test(x)).slice(0, 4);
        men.forEach((id, i) => {
          sim.placeIn(s, id, 'prison_cells', { x: 18 + i, y: 22 });
          const a = s.actors[id]; a.house = 'prison'; a.busyUntil = 0; a.nextThink = s.simTime + 1e9;
          a.goal = { kind: 'goto', room: IR, note: 'toilet', until: s.simTime + 1e9 };
          sim.setRouteTo(s, a, IR);
        });
        return men;
      }, [IR]);
      await walkTo(5, 4);
      await hold('ArrowUp', 700); await W(1200);
      const used = new Set();
      for (let i = 0; i < 400; i++) {
        await W(250);
        const st = await page.evaluate(([ids, IR]) => { const s = window.__fc.G.state; return ids.map((id) => { const c = Object.entries(s.toilets || {}).find(([, u]) => u.who === id); return { id, room: s.actors[id].pos.room, ph: c ? c[1].phase : null }; }); }, [npcs, IR]);
        for (const a of st) if (a.ph === 'use') used.add(a.id);
        if (i === 60) await shot('toilet_male_20_npcs');
        if (used.size === npcs.length && st.every((a) => a.room !== IR)) break;
      }
      check('NPC 4 人：監獄棟のトイレの用事でそろって来て、3 人以上が個室を使う（2 回待っても空かない人は列を延ばさずに出ていく）', used.size >= 3, JSON.stringify([...used]));
      await page.evaluate(([ids]) => { const { G, sim } = window.__fc; for (const id of ids) sim.placeIn(G.state, id, `bedroom_${id}`); }, [npcs]);
      await walkTo(9, 9);
      await hold('ArrowDown', 700); await W(1500);
    }

    // 前室の中央の扉から共同牢へ
    await walkTo(9, 4);
    await hold('ArrowUp', 700); await W(1500);
    p = await hero();
    check(`${name}前室：上の中央の扉から上へ進むと、共同牢の${name}の扉の前に戻る`, p.room === 'prison_cells' && (p.x === dx || p.x === dx + 1) && p.y === 15, JSON.stringify(p));
  }

  // 隠し通路
  await walkTo(30, 24);
  await W(800);
  let hw = (await imgs()).filter((o) => o.key.includes('hidden_wall'));
  check('隠し通路：ふだんは閉じた壁の絵（256×256、下の壁の前景より上の層）', hw.length === 1 && hw[0].key.endsWith('hidden_wall_closed') && hw[0].x === 1792 && hw[0].y === 1024 && hw[0].depth === 1021, JSON.stringify(hw));
  await walkTo(30, 15);
  await hold('ArrowDown', 500); await W(800);
  let p = await hero();
  check('隠し通路：h04_open の前は下へ進んでも第零牢へ行けない', p.room === 'prison_cells', JSON.stringify(p));
  await shot('hidden_00_closed');
  await page.evaluate(() => { window.__fc.G.state.flags.h04_open = true; });
  const seen = new Set();
  for (let i = 0; i < 80; i++) { await W(30); for (const o of (await imgs()).filter((o) => o.key.includes('hidden_wall'))) seen.add(o.key.split('/').pop()); if (i === 12) await shot('hidden_01_opening'); }
  check('隠し通路：h04_open で石板が途中の絵を送って開く（25・50・75%）', ['hidden_wall_open_25', 'hidden_wall_open_50', 'hidden_wall_open_75', 'hidden_wall_open'].every((k) => seen.has(k)), JSON.stringify([...seen]));
  hw = (await imgs()).filter((o) => o.key.includes('hidden_wall'));
  check('隠し通路：開き切った絵で止まる', hw.length === 1 && hw[0].key.endsWith('hidden_wall_open'), JSON.stringify(hw));
  await shot('hidden_02_open');
  await hold('ArrowDown', 700); await W(1500);
  p = await hero();
  check('隠し通路：開口部の扉のマスから下へ進むと第零牢へ', p.room === 'cell_zero', JSON.stringify(p));

  check('画面のエラーなし', errs.length === 0, errs.join(' / '));
  const ng = res.filter((x) => !x).length;
  console.log(`${res.length - ng}/${res.length} OK`);
  await browser.close();
  process.exit(ng ? 1 : 0);
})();
