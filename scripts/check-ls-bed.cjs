// ラスト・サバイバル：寝室の夜（2026-12-25 本人「途中で強制的に朝になる」）。
// 外された1人が見に来る夜・外へ出て戻った夜・残り2人の夜で、台詞を押して読み終わるまで朝にならないか、見に来てから話すまでの間、入ってすぐ外へ出ないかを見る。実機ではない。
// npm run build → IPHONE=1 sh scripts/with-preview.sh node scripts/check-ls-bed.cjs /tmp/ls-bed
const { chromium } = require('playwright'), fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || '/tmp/ls-gather'; fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser, { deviceScaleFactor: 1 })).newPage(), errors = [], bad = [];
  page.setDefaultTimeout(8000); page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message); });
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
  const bedNow = () => page.evaluate(() => { const G = window.__fc.G, m = G.state.match.state, g = m.teams[m.p.hero.team]; return { phase: m.phase, stage: m.stage, room: G.state.actors.hero.pos.room, x: G.state.actors.hero.pos.x, y: G.state.actors.hero.pos.y, act: document.querySelector('.touch-act .act-label')?.textContent?.trim() ?? '', top: window.__fc.layer().top, bed: m.p.hero.bed, notes: window.__lsBedNotes?.() ?? null, mates: g.ids.filter((x) => x !== 'hero').map((x) => ({ id: x, alive: m.p[x].alive, bed: m.p[x].bed, room: G.state.actors[x].pos.room })) }; });
  /** 食事の後の夜にして、寝室の扉から入る。beds＝布団の数、two＝残り2人 */
  const toBed = async ({ beds, two = false, hold = null, low = null, cast = null, stage = null, gave = false }) => {
    for (let k = 0; k < 200; k++) { const s = await st(); if (s.phase === 'meet' && !s.top && ['walk', 'table', 'talk', 'morning'].includes(s.gather)) break; if (s.top === 'lsNight') await page.locator('.ls-night-veil').click().catch(() => {}); else if (!(await pass())) await page.keyboard.press('Escape'); await tick(3); await page.waitForTimeout(120); }
    await page.evaluate(({ beds, two, low, cast, stage, gave }) => {
      const G = window.__fc.G, m = G.state.match.state, g = m.teams[m.p.hero.team];
      if (stage) m.stage = stage;
      // 前の夜（残り2人）で倒れた仲間が残っていると、見に来る人がいない
      for (const id of g.ids) { m.p[id].alive = true; m.p[id].died = 0; }
      if (two) { const x = g.ids.filter((id) => id !== 'hero')[1]; m.p[x].alive = false; m.p[x].died = Math.max(1, m.stage - 1); }
      for (const id of g.ids) { for (const q of ['w', 'f', 't']) m.p[id].g[q] = 90; m.p[id].next = false; }
      if (low) for (const q of ['w', 'f', 't']) m.p[low === 'mate' ? g.ids.find((x) => x !== 'hero' && m.p[x].alive) : 'hero'].g[q] = 24;
      g.beds = beds.map((good) => ({ good, people: [] }));
      m.phase = 'rooms'; m.phaseAt = m.t; // 集合の印を、いつもの夜と同じ「済み」に
      // 主人公が水を分けた日（食事の後の一言がお礼になる）
      if (gave) (m.events[m.p.hero.team] ??= []).push({ kind: 'gave', stage: m.stage, at: m.t, who: 'hero', to: g.ids.find((x) => x !== 'hero'), bag: { water: 1, bread: 0, can: 0 } });
    }, { beds, two, low, cast, stage, gave });
    await page.waitForFunction(() => window.__lsGather() === 'done', null, { timeout: 5000 }); await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.phase = 'next'; m.phaseAt = m.t; });
    await tick(5); await page.waitForTimeout(300);
    for (let k = 0; k < 40 && (await top()); k++) { if (!(await pass())) await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
    for (let k = 0; k < 5; k++) { await setPos(17, 7, 'right'); await walk('ArrowRight', 500); await page.waitForTimeout(400); if ((await bedNow()).act === '入る') break; }
    await door('入る');
    if (hold) await page.keyboard.down(hold);
    for (let k = 0; k < 60 && (await bedNow()).room !== 'ls_bed'; k++) await page.waitForTimeout(50);
    if ((await bedNow()).room !== 'ls_bed') throw Error('did not enter the bedroom ' + JSON.stringify(await bedNow()));
  };
  /** 主人公と仲間1人が1枚の布団に入った形にする（もう1人は板の床へ） */
  const share = () => page.evaluate(() => {
    const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; const a = g.ids.find((x) => x !== 'hero' && m.p[x].alive);
    const b = g.beds[0]; b.people = [a]; m.p[a].bed = 0;
    return a;
  });
  /** 押さずに待っても朝へ進まないか → 押して読み終えて朝へ。読んだ台詞を返す */
  const read = async (tag, waitMs = 6000) => {
    const said = []; const t0 = Date.now(); let morning = 0;
    while (Date.now() - t0 < 60000) {
      const n = await bedNow();
      if (n.room !== 'ls_bed') { morning = Date.now() - t0; break; }
      if (n.top === 'choose') { const q = await page.locator('.choose-dlg').innerText(); said.push('?' + q.replace(/\n+/g, ' / ').slice(0, 160)); await shot(`${tag}-choose-${said.length}`); await page.waitForTimeout(500); await page.locator('.choose-dlg .btn').nth(said.length % 2 && !/一緒に寝ていい/.test(q) ? 1 : 0).click(); await page.waitForTimeout(300); continue; }
      if (n.top === 'lsWall') { said.push('（ひそひそ話）'); await page.waitForTimeout(9000); await shot(`${tag}-wall`); const m = await bedNow(); ok(m.room === 'ls_bed' && m.top === 'lsWall', `${tag}：ひそひそ話は「目を閉じる」まで残る`); await click('.ls-wall-box .btn'); await page.waitForTimeout(300); continue; }
      const cur = n.notes?.now;
      if (cur && said[said.length - 1] !== cur) {
        said.push(cur); await page.waitForTimeout(200); await shot(`${tag}-${said.length}`);
        // 押さなければ、同じ台詞のまま残る
        if (waitMs) { await page.waitForTimeout(waitMs); const m = await bedNow(); ok(m.room === 'ls_bed' && m.notes?.now === cur, `${tag}：押さなければ「${cur.slice(0, 22)}」が残る`); waitMs = 0; }
      }
      if (cur) { await page.waitForTimeout(400); await page.locator('.ls-night-veil').click({ timeout: 600 }).catch(() => {}); }
      await page.waitForTimeout(100);
    }
    ok(morning > 0, `${tag}：読み終わると朝へ（${morning}ms、${said.length}つ）`); console.log('   ', said.join('\n    '));
    return said;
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
    const ONLY = process.env.ONLY;
    const want = (n) => !ONLY || ONLY.split(',').includes(n);
    if (want('visit')) {
      console.log('— 2人で寝て、外された1人が見に来る夜');
      await toBed({ beds: [true] });
      const a = await share(); await setPos(1, 5, 'up'); await page.waitForTimeout(300);
      await page.evaluate((a) => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; g.beds[0].people = [a, 'hero']; m.p.hero.bed = 0; const x = g.ids.find((q) => q !== 'hero' && q !== a); m.p[x].leftOut = true; window.__left = x; window.__fc.G.state.match.state.p[x].bed = -1; }, a);
      let there = 0, said = 0; const t0 = Date.now(); const all = [];
      while (Date.now() - t0 < 45000) {
        const n = await page.evaluate(() => { const G = window.__fc.G, m = G.state.match.state, x = window.__left; const p = G.state.actors[x].pos; return { lying: window.__lsBedLying?.(x), y: p.y, x: p.x, step: !!G.state.actors[x].step, notes: window.__lsBedNotes?.(), phase: m.phase, room: G.state.actors.hero.pos.room, who: x }; });
        if (n.notes?.now && all[all.length - 1] !== n.notes.now) { all.push(n.notes.now); if (!said && n.notes.who === n.who && !n.lying && n.x === 1 && n.y === 5) { there ||= Date.now() - t0; said = Date.now() - t0; await shot('visit-said'); break; } await page.waitForTimeout(500); await page.locator('.ls-night-veil').click({ timeout: 800 }).catch(() => {}); }
        if (n.room !== 'ls_bed') break;
        if (!there && n.x === 1 && n.y === 5 && !n.step && Date.now() - t0 > 1500) { there = Date.now() - t0; }
        await page.waitForTimeout(40);
      }
      console.log('    足元に着く', there, 'ms → 話す', said, 'ms', JSON.stringify(all));
      ok(there > 0 && said > 0 && said - there < 2200 /* 前の一言を読んで押すまでの約0.6秒を含む */, `見に来てから話すまで ${said - there}ms`);
      await read('visit');
    }
    if (want('out')) {
      console.log('— 移動を押したまま入る・外へ出て40秒して戻ってから寝る夜');
      await toBed({ beds: [true, true, true], hold: 'ArrowDown' });
      await page.waitForTimeout(2500); let n = await bedNow(); ok(n.room === 'ls_bed', `下を押したまま入っても外へ出ない（${n.x},${n.y} ボタン「${n.act}」）`); await page.keyboard.up('ArrowDown'); await shot('out-held');
      for (let k = 0; k < 6; k++) await walk('ArrowDown', 150);
      n = await bedNow(); ok(n.room === 'ls_bed', '下へ何度触れても外へ出ない');
      await setPos(6, 6, 'down'); await page.waitForTimeout(700); await pressAct(); await page.waitForTimeout(1200);
      n = await bedNow(); ok(n.room === 'ls_common', '「外へ出る」を押した時だけ出る'); await tick(400); await page.waitForTimeout(500);
      n = await bedNow(); ok(n.phase === 'sleep', '外にいる間は夜のまま');
      await setPos(17, 7, 'right'); await walk('ArrowRight', 500); await page.waitForTimeout(500); await door('入る'); await page.waitForTimeout(1600);
      n = await bedNow(); ok(n.room === 'ls_bed', 'もう一度入る'); await shot('out-back');
      const free = await page.evaluate(() => { const m = window.__fc.G.state.match.state; return m.teams[m.p.hero.team].beds.findIndex((b) => !b.people.length); });
      console.log('    空きの布団', free, JSON.stringify(await bedNow())); await page.evaluate((i) => window.__lsBed(i), free); const line = await read('out'); ok(line.length >= 1, '戻って寝た夜も、一言を読んでから朝へ');
    }
    if (want('pair')) {
      console.log('— 残り2人で1枚に寝る夜');
      // 最後のステージの夜は、終わると結果発表へ進むので、ほかの夜の後とは別に見る（ONLY=last）
      for (const [k, o] of [{}, { low: 'mate' }].entries()) {
        await toBed({ beds: [true, true], two: k === 0, ...o }); await share(); await setPos(1, 5, 'up'); await page.waitForTimeout(300);
        await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; const a = g.beds[0].people[0]; g.bedAsks = [{ from: a, to: 'hero', bed: 1 }]; g.beds[0].people = []; m.p[a].bed = undefined; g.beds[1].people = ['hero']; m.p.hero.bed = 1; });
        await read(`pair${k + 1}`, k ? 0 : 4000);
      }
    }
    if (want('alone')) {
      console.log('— 残り2人で別々に寝る夜');
      await toBed({ beds: [true, true], two: true }); await page.waitForTimeout(500); await page.evaluate(() => window.__lsBed(0)); await read('alone', 0);
    }
    // 2026-12-25 本人「1人で寝ていたココが、立ち上がって様子を見に来なかった」：布団が余っていても、先に寝ていても後から寝ても来る
    for (const beds of [1, 2, 3]) for (const first of [true, false]) {
      if (!want('come')) continue;
      const tag = `come${beds}${first ? 'a' : 'b'}`;
      console.log(`— 布団${beds}枚、1人の人が${first ? '先に' : '後から'}寝る夜`);
      await toBed({ beds: Array(beds).fill(true) });
      const [a, x] = await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; return g.ids.filter((q) => q !== 'hero'); });
      const npc = (id, mv) => page.evaluate(([id, mv]) => window.__lsNpcDo(id, mv), [id, mv]);
      const alone = { t: 'bed', bed: beds > 1 ? 1 : -1 };
      if (first) ok(await npc(x, alone), `${tag}：1人で寝る`);
      await setPos(1, 5, 'up'); await page.waitForTimeout(200); await page.evaluate(() => window.__lsBed(0));
      ok(await npc(a, { t: 'bed', bed: 0 }), `${tag}：主人公の布団に頼む`);
      for (let k = 0; k < 40 && (await top()) !== 'choose'; k++) { await page.locator('.ls-night-veil').click({ timeout: 300 }).catch(() => {}); await page.waitForTimeout(150); }
      await page.waitForTimeout(500); await page.locator('.choose-dlg .btn').first().click(); await page.waitForTimeout(200);
      if (!first) ok(await npc(x, alone), `${tag}：後から1人で寝る`);
      const seen = { lay: 0, up: 0, foot: 0, said: '', read: 0, back: 0 }; const t0 = Date.now();
      while (Date.now() - t0 < 50000) {
        const n = await page.evaluate((x) => { const G = window.__fc.G, p = G.state.actors[x].pos; return { lying: window.__lsBedLying(x), x: p.x, y: p.y, step: !!G.state.actors[x].step, notes: window.__lsBedNotes(), room: G.state.actors.hero.pos.room, mine: p.room }; }, x);
        if (n.room !== 'ls_bed') break;
        const at = Date.now() - t0;
        if (n.lying && !seen.lay) seen.lay = at;
        if (seen.lay && !n.lying && !seen.up) { seen.up = at; await shot(`${tag}-up`); }
        if (seen.up && !seen.foot && n.x === 1 && n.y === 5 && !n.step) seen.foot = at;
        if (seen.foot && !seen.said && n.notes.who === x && !n.lying) { seen.said = n.notes.now; await page.waitForTimeout(300); await shot(`${tag}-said`); }
        if (seen.said && !seen.read && n.notes.now !== seen.said) seen.read = at;
        if (seen.said && n.lying && !seen.back) { seen.back = at; await shot(`${tag}-back`); }
        if (n.notes.now) { await page.waitForTimeout(400); await page.locator('.ls-night-veil').click({ timeout: 500 }).catch(() => {}); }
        await page.waitForTimeout(60);
      }
      console.log('   ', JSON.stringify(seen));
      ok(seen.back - seen.read < 4000, `${tag}：読んだ後、止まらずに戻る（${seen.back - seen.read}ms）`);
      ok(seen.lay && seen.up && seen.foot && seen.said && seen.back, `${tag}：横になる → 起きる → 足元 → 一言 → 戻って寝る`);
    }
    if (want('cook')) {
      // 2026-12-25 本人「断られて × を押したら誰も作れなかった」：決まるまで相談が続き、× で閉じても戻れる
      const toCook = async () => {
        for (let k = 0; k < 200; k++) { const s = await st(); if (s.phase === 'meet' && !s.top && ['walk', 'table', 'talk', 'morning'].includes(s.gather)) break; if (s.top === 'lsNight') await page.locator('.ls-night-veil').click().catch(() => {}); else if (!(await pass())) await page.keyboard.press('Escape'); await tick(3); await page.waitForTimeout(120); }
        await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.phase = 'rooms'; m.phaseAt = m.t; });
        await page.waitForFunction(() => window.__lsGather() === 'done', null, { timeout: 5000 });
        return page.evaluate(() => {
          const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team];
          for (const id of m.players) Object.assign(m.p[id], { cv: null, cookNo: false, cookAnswered: false });
          for (const q of m.teams) Object.assign(q, { pot: 0, cook: null, cookAsk: null, meal: null, cookRound: 1 });
          g.pot = 3; for (const id of g.ids) { m.p[id].cv = undefined; for (const q of ['w', 'f', 't']) m.p[id].g[q] = 60; }
          m.phase = 'next'; m.phaseAt = m.t;
          return g.ids.filter((q) => q !== 'hero');
        });
      };
      const cookNow = () => page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; return { phase: m.phase, round: g.cookRound, ask: g.cookAsk, cook: g.cook, meal: g.meal, pot: g.pot, left: 20000 - (m.t - m.phaseAt), board: !!document.querySelector('.ls-chatv'), goon: [...document.querySelectorAll('.ls-goon')].some((e) => e.offsetParent), btns: [...document.querySelectorAll('.ls-chatv button')].filter((e) => e.offsetParent).map((e) => e.textContent.trim()), dis: [...document.querySelectorAll('.ls-chatv button:disabled')].map((e) => e.textContent.trim()) }; });
      const refuse = async (to) => {
        const label = await page.evaluate((to) => { const b = [...document.querySelectorAll('.ls-chatv button')].filter((e) => /を推す/.test(e.textContent) && !e.disabled); const g = window.__fc.G.state.match.state; const i = g.teams[g.p.hero.team].ids.filter((q) => q !== 'hero' && !g.p[q].cookNo).indexOf(to); b[i]?.click(); return b[i]?.textContent; }, to);
        for (let k = 0; k < 100; k++) { await page.evaluate(() => { const m = window.__fc.G.state.match.state; if (m.phase === 'cook') for (const id of m.teams[m.p.hero.team].ids) if (id !== 'hero' && m.p[id].alive && m.p[id].cv === undefined) window.__lsNpcDo(id, { t: 'cookVote', vote: 'pass' }); }); const c = await cookNow(); if (c.phase === 'cookAsk') break; await page.waitForTimeout(40); }
        ok((await cookNow()).ask === to, `頼む：${label}`);
      };
      console.log('— 料理を2人に頼んで、2人とも断る（× で閉じる）');
      const two = await toCook(); await page.waitForTimeout(500);
      for (let k = 0; k < 40 && (await top()); k++) { if (!(await pass())) await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
      await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.phase = 'cook'; m.phaseAt = m.t; }); await page.waitForTimeout(700); await shot('cook-1');
      await refuse(two[0]);
      await page.locator('.ls-chatv .ls-x').first().click(); await page.waitForTimeout(150); ok(!(await cookNow()).board, '返事を待つ間に × で閉じる');
      await page.evaluate((x) => window.__lsNpcDo(x, { t: 'cookReply', yes: false }), two[0]); await page.waitForTimeout(700);
      let c = await cookNow(); ok(c.phase === 'cook' && c.round === 2 && c.board, `断られると、卓がまた開いて相談が続く（${JSON.stringify(c)}）`); ok(c.dis.length === 1, '断った人は選べない'); await shot('cook-2');
      await page.locator('.ls-chatv .ls-x').first().click(); await page.waitForTimeout(400); c = await cookNow(); ok(!c.board && c.goon, '× で閉じると「相談に戻る」が出る'); await shot('cook-closed');
      await page.locator('.ls-goon').click(); await page.waitForTimeout(300); ok((await cookNow()).board, '「相談に戻る」で卓に戻る');
      await page.locator('.ls-chatv .ls-x').first().click();
      for (let k = 0; k < 200 && !(await cookNow()).board; k++) { await tick(2); await page.evaluate(() => { const m = window.__fc.G.state.match.state; if (m.phase === 'cook') for (const id of m.teams[m.p.hero.team].ids) if (id !== 'hero' && m.p[id].cv === undefined) window.__lsNpcDo(id, { t: 'cookVote', vote: 'pass' }); }); }
      c = await cookNow(); ok(c.phase === 'cook' && c.board && c.left > 3000, `閉じたままでも、締め切りの前に卓がまた開く（残り ${c.left}ms）`); await shot('cook-recall');
      await refuse(two[1]); await page.evaluate((x) => window.__lsNpcDo(x, { t: 'cookReply', yes: false }), two[1]); await page.waitForTimeout(700); c = await cookNow(); ok(c.phase === 'cook' && c.round === 3 && c.dis.length === 2, '2人に断られても、まだ相談が続く'); await shot('cook-3');
      await page.locator('.ls-chatv button', { hasText: '見送る' }).click();
      for (let k = 0; k < 60 && (await cookNow()).phase === 'cook'; k++) { await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.teams[m.p.hero.team].ids) if (id !== 'hero' && m.p[id].cv === undefined) window.__lsNpcDo(id, { t: 'cookVote', vote: 'pass' }); }); await page.waitForTimeout(60); }
      await page.waitForTimeout(500); c = await cookNow(); ok(c.phase === 'kitchen' && two.includes(c.cook), `見送っても、仲間が渋々作る（${c.cook}）`); await shot('cook-forced'); await setPos(10, 8, 'up');
      for (let k = 0; k < 400 && (await top()) !== 'lsMeal'; k++) { await tick(2); await page.waitForTimeout(40); }
      c = await cookNow(); ok(['ok', 'fail'].includes(c.meal) && c.pot === 0 && (await top()) === 'lsMeal', `料理ができて、食事の画面が開く（${c.meal}）`); await shot('cook-meal');
    }
    if (want('repeat')) {
      console.log('— 同じ仲間が3日続けてお礼を言い、寝る誘いをする（同じ文を続けない）');
      const asks = []; const thanks = []; const heard = [];
      for (const stage of [2, 3, 4]) {
        await toBed({ beds: [true, true, true], stage, gave: true });
        const from = await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; const a = g.ids.find((x) => x !== 'hero'); g.beds[0].people = ['hero']; m.p.hero.bed = 0; g.bedAsks = [{ from: a, to: 'hero', bed: 0 }]; return a; });
        await page.waitForFunction(() => window.__fc.layer().top === 'choose', null, { timeout: 8000 });
        asks.push((await page.locator('.choose-dlg p').first().innerText()).trim()); await shot(`repeat-${stage}`);
        await page.locator('.choose-dlg .btn', { hasText: 'いいよ' }).first().click({ timeout: 3000 });
        const told = await page.evaluate(() => window.__fc.G.state.match.state.told ?? {});
        thanks.push(...Object.entries(told).filter(([k, n]) => n === stage && k.startsWith(`${from}|ev.end.thanks`)).map(([k]) => `${stage}:${k}`));
        const said = (await read(`誘い${stage}`, 0)).filter((x) => !x.startsWith('?'));
        const again = said.filter((x) => heard.includes(x));
        ok(!again.length, `${stage}日目の寝室のつぶやきは、前の夜と同じ文が無い${again.length ? '：' + again.join(' ') : ''}`);
        heard.push(...said);
      }
      console.log('   ', asks.join('\n    '), '\n   ', thanks.join(' '));
      ok(new Set(asks).size === 3, '寝る誘いは3晩とも違う文');
      ok(thanks.length >= 1 && new Set(thanks.map((x) => x.slice(2))).size === thanks.length, `お礼は同じ文を続けない（${thanks.length}回）`);
    }
    if (want('hero')) {
      console.log('— 仲間2人が1枚に寝て、主人公が見に行く夜');
      await toBed({ beds: [true] });
      await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; const two = g.ids.filter((x) => x !== 'hero'); g.beds[0].people = two; for (const x of two) m.p[x].bed = 0; m.p.hero.leftOut = true; });
      await page.waitForTimeout(3000); await page.evaluate(() => window.__lsBed(-1));
      const said = await read('hero'); ok(said.some((x) => x.startsWith('?')) && said.filter((x) => !x.startsWith('?')).length >= 2, '行くか聞かれて、足元で言った一言が出る');
    }
    if (ONLY === 'last') {
      console.log('— 残り2人で1枚に寝る、最後のステージの夜');
      await toBed({ beds: [true, true], two: true, stage: 10 }); await share(); await page.evaluate(() => window.__lsBed(-1)); await read('last', 0);
    }
    if (want('fell')) {
      console.log('— 主人公が夜に倒れる夜（出ている一言だけ読んで、倒れた場面へ）');
      await toBed({ beds: [true] });
      await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team]; const [a, b] = g.ids.filter((x) => x !== 'hero'); g.beds[0].people = [a, 'hero']; m.p[a].bed = 0; m.p.hero.bed = 0; m.p[b].bed = -1; m.p[b].leftOut = true; m.p.hero.g.w = 1; });
      let last = ''; const seen = []; const t0 = Date.now(); let dead = false;
      while (Date.now() - t0 < 45000) { const n = await bedNow(); const alive = await page.evaluate(() => window.__fc.G.state.match.state.p.hero.alive); if (n.notes?.now && n.notes.now !== last) { last = n.notes.now; seen.push(last); if (!alive && !dead) { dead = true; await page.waitForTimeout(3000); const m = await bedNow(); ok(m.notes?.now === last && m.room === 'ls_bed', `倒れた夜も、出ている「${last.slice(0, 16)}」は押すまで残る`); } } if (n.top === 'lsDead' || (!alive && n.room !== 'ls_bed')) break; if (n.notes?.now) { await page.waitForTimeout(450); await page.locator('.ls-night-veil').click({ timeout: 600 }).catch(() => {}); } await page.waitForTimeout(80); }
      await page.waitForTimeout(600); await shot('fell'); console.log('   ', seen.join('\n    ')); ok(/^(lsGain|lsDead)$/.test(await top()), `読んだら「倒れた」へ（${await top()}）`); ok(dead, '倒れた夜の一言が出た');
    }
  } catch (e) { bad.push(String(e)); console.log(e); await shot('error').catch(() => {}); }
  await browser.close();
  console.log(bad.length || errors.length ? `FAILED ${bad.length} ${errors.length}` : 'PASS');
  process.exit(bad.length || errors.length ? 1 : 0);
})();
