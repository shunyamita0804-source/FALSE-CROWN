// 水漏れの夜（app/leakNight.ts）：開発メニューから始めて、断られる・泊まる・話す・ソファ・閉じて開き直す・翌朝までを本物のタップで通す。
// iPhone 横画面相当（Chromium、844×390 は男性・932×430 は女性の主人公）。実機ではない。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-leak-night.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const one = async (w, h, entry, mode) => {
    const tag = `${w}${mode}`;
    const ctx = await newPhoneContext(browser, { viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    const W = (ms) => page.waitForTimeout(ms);
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/leak_${tag}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    if (w === 932) await page.evaluate(() => localStorage.setItem('fc.devGender', 'f'));
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: entry, exact: true }).tap(); await W(1500);
    const st = () => page.evaluate(() => { const s = window.__fc.G.state; const l = s.life?.leak; return { day: s.day, phase: s.phase, room: s.actors.hero.pos.room, stage: l?.stage, host: l?.host, refused: l?.refused?.length, love: l?.love, wary: l?.wary, woke: l?.woke, talk: l?.talk, g: s.hero.gender }; });
    const box = () => page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(); return b ? `${b.querySelector('.dlg-name')?.textContent || ''}：${b.querySelector('.dlg-text')?.textContent || ''}` : null; });
    const cho = page.locator('.choose-dlg .choices button');
    const seen = [], menus = [];
    const guide = () => page.evaluate(() => document.querySelector('.life-guide')?.textContent ?? '');
    /** 台詞を送り、選択肢は pick で選ぶ。until が真になるまで */
    const run = async (until, pick = () => 0, max = 260) => {
      let idle = 0;
      for (let i = 0; i < max; i++) {
        if (await until()) return true;
        if (await cho.count()) {
          const labels = await cho.allTextContents(); const k = Math.min(labels.length - 1, pick(labels));
          const bad = await offscreen(page, '.choose-dlg .choices button'); if (bad.length) check(`${tag} 選択肢が画面に収まる`, false, bad.join());
          menus.push(labels.join('／')); await shot(`c${menus.length}`);
          await cho.nth(k).tap().catch(() => {}); await W(350); idle = 0; continue;
        }
        const b = await box();
        if (b) { if (seen.at(-1) !== b) { seen.push(b); if (seen.length <= 14) await shot(`s${String(seen.length).padStart(2, '0')}`); } await page.evaluate(() => [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click()); await W(230); idle = 0; continue; }
        const n = page.getByRole('button', { name: /^(次へ|OK)$/ }); if (await n.count()) { await n.last().tap().catch(() => {}); await W(300); continue; }
        await W(150); if (++idle > 60) return false;
      }
      return false;
    };
    const quiet = async () => { for (let i = 0; i < 6; i++) { if (await box() || await cho.count()) return false; await W(150); } return page.evaluate(() => !window.__fc.G.heroBusy); };
    check(`${tag} 水漏れが始まり、探す段階になる`, await run(async () => (await st()).stage === 'search' && seen.length > 5 && await quiet()), JSON.stringify(await st()));
    const g1 = await guide(); await shot('room'); check(`${tag} 左上の案内`, /廊下へ出て/.test(g1), g1);
    // 自分の寝台では眠れない
    await page.evaluate(() => { const { G, rooms } = window.__fc; const r = rooms[G.state.actors.hero.pos.room]; G.interact({ kind: 'inspect', ins: r.inspects.find((i) => i.event === 'rest_bed') }); }); await W(500); await shot('bed');
    check(`${tag} 自分の寝台では眠れない`, await page.evaluate(() => document.body.textContent.includes('今夜はここでは眠れない'))); 
    for (let i = 0; i < 6 && !(await page.evaluate(() => !window.__fc.layer().modal)); i++) { await page.touchscreen.tap(w / 2, h / 2); await W(400); }
    const door = async (from, to) => { await page.evaluate(([from, to]) => { const { G, rooms, sim } = window.__fc; const r = rooms[from ?? G.state.actors.hero.pos.room]; const d = r.doors.find((x) => x.to === to); sim.placeIn(G.state, 'hero', r.id, d.tiles[0]); G.state.actors.hero.pos.dir = d.dir; G.interact({ kind: 'door', door: d }); }, [from, to]); };
    await door(null, 'living_hallway'); await W(1500);
    const g2 = await guide(); await shot('hall'); check(`${tag} 廊下の案内`, /ノック/.test(g2) && (await st()).room === 'living_hallway', g2);
    const who = await page.evaluate(() => { const s = window.__fc.G.state; const homes = s.rooms ?? {}; return Object.values(s.actors).filter((a) => a.id !== 'hero' && a.alive && a.house !== 'prison').map((a) => ({ id: a.id, room: a.pos.room, home: homes[a.id] })); });
    const same = await page.evaluate(async () => { const s = window.__fc.G.state; const M = ['npc_02_kanzaki', 'npc_04_mido', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_24_watt', 'npc_25_rex', 'npc_02_julius', 'npc_23_sebastian', 'npc_08_dojima', 'npc_12_kuze']; return Object.keys(s.actors).filter((x) => x !== 'hero' && (M.includes(x) === (s.hero.gender === 'm'))); });
    const other = who.find((x) => !same.includes(x.id)); if (other) { await door('living_hallway', other.room); await W(500); await shot('gender'); check(`${tag} 異性の部屋には泊まれない`, (await st()).stage === 'search' && await page.evaluate(() => document.body.textContent.includes('同性の部屋だけ'))); await W(800); }
    // 今の顔ぶれにいない人（開発メニューの大会だけに出る）には台詞が無い
    const hosts = who.filter((x) => same.includes(x.id) && !['npc_08_dojima', 'npc_12_kuze'].includes(x.id));
    if (mode === 'sofa') {
      for (const x of hosts) await page.evaluate((id) => { window.__fc.G.state.actors[id].rel.hero.hostility = 50; }, x.id);
      for (const x of hosts) { await door('living_hallway', x.room); await W(1100); await run(quiet); }
      const g3 = await guide(); check(`${tag} 全員に断られたら、ソファの案内`, /ソファ/.test(g3) && (await st()).refused === hosts.length, `${g3} ${hosts.length}`);
      await door('living_hallway', 'dining'); await W(600);
    } else {
      await door('living_hallway', hosts[0].room); await W(1100);
      check(`${tag} 入れてもらえる`, await run(async () => (await st()).stage === 'in' && await quiet()), JSON.stringify(await st()));
      const g4 = await guide(); await shot('in'); check(`${tag} 部屋の中の案内`, /話しかけると/.test(g4), g4);
      // 閉じて開き直す
      await page.evaluate(() => window.__fc.G.save()); await page.reload(); await W(1800); await shot('title');
      await page.getByRole('button', { name: /つづき|続き/ }).first().tap(); await W(2500);
      const r = await st(); await run(quiet); await shot('resume'); check(`${tag} 開き直しても、泊まっている部屋から続く`, r.stage === 'in' && r.room === hosts[0].room && /話しかけると/.test(await guide()), JSON.stringify(r));
      await page.evaluate(() => { const { G, rooms } = window.__fc; G.interact({ kind: 'door', door: rooms[G.state.actors.hero.pos.room].doors[0] }); }); await W(500); check(`${tag} 途中で部屋を出ない`, (await st()).room === hosts[0].room);
      await page.evaluate(() => { const { G, rooms } = window.__fc; G.interact({ kind: 'inspect', ins: rooms[G.state.actors.hero.pos.room].inspects.find((i) => i.event === 'leak_futon') }); }); await W(500);
    }
    const f0 = await page.evaluate((id) => window.__fc.G.state.friend[id], hosts[0].id); const d0 = (await st()).day;
    check(`${tag} 翌朝まで進む`, await run(async () => { const x = await st(); return x.day === d0 + 1 && x.woke && await quiet(); }), JSON.stringify(await st()));
    await shot('morning'); const e = await st();
    check(`${tag} 朝は自分の部屋`, e.room === 'bedroom_hero' && e.phase === 'morning', JSON.stringify(e));
    if (mode !== 'sofa') { const f1 = await page.evaluate((id) => window.__fc.G.state.friend[id], hosts[0].id); check(`${tag} 友好度が上がる`, f1 > f0, `${f0}→${f1}`); check(`${tag} 競技と異性の話の両方がある`, menus.length >= 5, menus.join(' | ')); }
    check(`${tag} 印が残らない・差し込みの残りなし`, !seen.some((x) => /[{}]|undefined|leak\./.test(x)) && await page.evaluate(() => !Object.keys(window.__fc.G.state.flags).some((k) => /^leak(Wet|Futon|Fold):/.test(k))));
    check(`${tag} 画面のエラーなし`, errs.length === 0, errs.join(' | ').slice(0, 300));
    if (out) require('fs').writeFileSync(`${out}/leak_${tag}.txt`, seen.join('\n'));
    await ctx.close();
  };
  const jobs = [[844, 390, '水漏れの夜', 'stay'], [932, 430, '水漏れの夜', 'stay'], [844, 390, '水漏れの夜・他人のまま', 'sofa']].filter((x) => !process.env.ONLY || `${x[0]}${x[3]}` === process.env.ONLY);
  await Promise.all(jobs.map((j) => one(...j).catch((e) => check(`${j[0]}${j[3]} 最後まで動く`, false, String(e).slice(0, 300)))));
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
