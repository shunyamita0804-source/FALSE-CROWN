// 棟の会話が、試合の感想・いまの事から始まるか（2026-12-24 本人）を実際の画面で確かめる。Playwright の iPhone 横画面相当で、実機ではない。
// npm run build の後：sh scripts/with-preview.sh node scripts/check-match-talk.cjs [スクリーンショットの保存先]
//   IPHONE=1 で 932×430（ノッチ）。SEED=1  CASES=house,cell,night,morning,watch
// 競技は CPU で終わらせ（autoAdvance）、同じ棟の人に順に話しかけて、箱を 1 つずつ送り、最後に話題のメニューが出る所まで見る。
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const D = require('../src/data/match_impressions.json');
const HK = require('../src/data/hitokoto.json').characters, VL = require('../src/data/voice_lines.json').characters;
const E = process.env, out = process.argv[2], N = Number(E.PEOPLE ?? 3);
const CASES = { house: [2, 'house', 'living'], cell: [2, 'house', 'prison'], night: [4, 'night', 'living'], morning: [3, 'morning', 'living'], watch: [2, 'house', 'living'] };
/** 台本の文を、名前などの差し込みを「何でもよい」にした形へ */
const lines = {};
const walk = (npc, v) => { if (typeof v === 'string') (lines[npc] ??= []).push(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(npc, x); };
for (const [id, v] of Object.entries(D.npcs)) walk(id, v);
const RE = Object.fromEntries(Object.entries(lines).map(([id, xs]) => [id, xs.filter((x) => x.length > 5).map((x) => new RegExp('^' + x.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+') + '$'))]));
const known = (id, t) => RE[id].some((r) => r.test(t));
/** 鳴った声の文（一言集）。録音の無い人は null */
const said = (id, url) => {
  if (!Object.keys(VL[id]?.hitokoto ?? {}).length) return null;
  const file = /hitokoto\/([^/?]+)\.mp3/.exec(url)?.[1], key = Object.entries(VL[id].hitokoto).find(([, e]) => file && e.file.includes(`/${file}.`))?.[0];
  return key ? HK[id][key].t : url ? '台詞の声' : '';
};
/** 自分から声をかける時の言い方 */
const CALL = /^…*(ねえねえ|ねぇねぇ|ねえ、|なあ、|なあなあ|あのさ|あのね|あのですね|あの……|おい|えっとね|実は|す、すみません|ちょっと、|.*(いい[？?]|時間ある|いいですか))/;
(async () => {
  const browser = await chromium.launch(); const res = []; const errs = [];
  const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await Promise.all((E.CASES?.split(',') ?? Object.keys(CASES)).map(async (name) => {
    const [day, phase, house] = CASES[name];
    const ctx = await newPhoneContext(browser); const page = await ctx.newPage(); const W = (ms) => page.waitForTimeout(ms);
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(800);
    const made = await page.evaluate(async ([day, phase, house, seed]) => {
      const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
      for (let i = 0; i < 80; i++) {
        const s = a.useNewDay1(a.newGame({ gender: 'm', name: '三浦 薫', seed: seed * 100 + i, castMode: 'random' }));
        Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true, 'tour:living': true, 'tour:prison': true }); s.phase = 'morning';
        if (!(await a.autoAdvance(s, day, phase, { keepHero: true }))) continue;
        const mates = Object.values(s.actors).filter((x) => x.alive && x.id !== 'hero' && x.house === house);
        if (s.actors.hero.house !== house || mates.length < 2) continue;
        a.saveGame(s); return true;
      }
      return false;
    }, [day, phase, house, Number(E.SEED ?? 1)]);
    if (!made) { check(`${name}：始まりの状態`, false); return; }
    await page.reload(); await W(500);
    for (let i = 0; i < 40 && !(await page.evaluate(() => !!window.__fc?.G?.state)); i++) { const b = page.getByRole('button', { name: 'つづきから', exact: true }); if (await b.count()) await b.tap({ timeout: 1500 }).catch(() => {}); else await page.touchscreen.tap(400, 200); await W(250); }
    // 番組・案内などの画面を閉じて、歩ける所まで（しばらく何も出なければ終わり）
    const clear = async (quiet = 8) => { for (let i = 0, q = 0; i < 160 && q < quiet; i++) { q = (await page.evaluate(() => { const l = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((e) => e.offsetParent !== null || e.getClientRects().length).pop(); if (!l) return false; (l.querySelector('.talk-x, .btn-x, .btn-primary') ?? [...l.querySelectorAll('button:not([disabled])')].pop() ?? l.querySelector('.dlg-box') ?? l).click(); return true; })) ? 0 : q + 1; await W(120); } };
    // その日の出来事（頼まれごと・誕生日）は済んだことにする：あいさつの代わりに出るので
    await page.evaluate(() => { const s = window.__fc.G.state; s.life ??= { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} }; s.life.talk = { done: [], errands: [], rumors: [], vouch: [], aims: [], foes: [], ...s.life.talk, plan: { day: s.day, id: '', npc: '', done: true } }; });
    // 棟分けの後の説明の窓は少し遅れて出る：出るのを待ってから閉じる
    if (phase === 'house') await page.waitForFunction(() => [...document.querySelectorAll('.layer')].some((l) => /19:00 まで|奈落棟へ送られました/.test(l.textContent)), null, { timeout: 15000 }).catch(() => {});
    await clear(12);
    if (name === 'watch') {
      // 速報のモニターの前：並んで見ている 2 人の一言（席に着くのを待つ間は時計を早送り）
      let hit = null; const t0 = Date.now();
      await page.evaluate(() => { window.__fc.G.state.phaseLeft = 3000; });
      while (!hit && Date.now() - t0 < 60000) {
        hit = await page.evaluate(() => {
          const { G } = window.__fc, s = G.state;
          for (let k = 0; k < 40; k++) {
            if (document.querySelector('.layer:not(.layer-passive)')) return null;
            G.tick(100);
            const xs = Object.values(s.actors).filter((a) => a.bubble && a.bubble.until > s.simTime && s.life?.small?.used.includes(`once:im:watch:${a.id}`));
            if (xs.length) return { room: xs[0].pos.room, hero: s.actors.hero.pos.room, all: Object.values(s.actors).filter((a) => a.bubble && a.bubble.until > s.simTime).map((a) => [a.id, a.bubble.text]) };
          }
          return ['house', 'watch'].includes(s.phase) ? null : { end: s.phase, all: [] };
        });
        await clear(1);
      }
      check('watch：モニターの前で並んで一言', hit?.room && hit.all.some(([id, t]) => known(id, t)), JSON.stringify(hit));
      if (out) await page.screenshot({ path: `${out}/watch.png` });
      await ctx.close(); return;
    }
    const mates = await page.evaluate((house) => { const s = window.__fc.G.state; return Object.values(s.actors).filter((x) => x.alive && x.id !== 'hero' && x.house === house).map((x) => x.id); }, house);
    let opened = 0;
    for (const id of mates.slice(0, N)) {
      // 話しかけた時の最初の声も見る（最初の一言は必ず声を出す決まり。声と声の間 0.7 秒をあける）
      await W(800);
      await page.evaluate((id) => { const { G, sim, Sound: S } = window.__fc, s = G.state, h = s.actors.hero.pos, a = s.actors[id]; s.flags[`jobFirst_${id}`] = true; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.seat = undefined; a.busyUntil = 0; a.nextThink = 1e15; sim.placeIn(s, id, h.room, { x: Math.round(h.x) + 1, y: Math.round(h.y) }); if (!window.__v) { const o = S.voice.bind(S); S.voice = (u, ...a) => { window.__v.push(u); return o(u, ...a); }; } window.__v = []; void G.ui.talkTo(id); }, id);
      const boxes = [];
      for (let i = 0; i < 14; i++) {
        await W(350);
        const b = await page.evaluate(() => {
          const l = [...document.querySelectorAll('.dlg-screen')].pop(); if (!l) return null;
          const t = l.querySelector('.dlg-text'), m = l.querySelector('.talk-menu'), menu = !!m && !!m.children.length && !m.classList.contains('beat-wait');
          if (!t) return { menu, text: '' };
          const lh = parseFloat(getComputedStyle(t).lineHeight) || 24, r = document.createRange(); r.selectNodeContents(t); const q = r.getBoundingClientRect(), box = (l.querySelector('.dlg-box') ?? t).getBoundingClientRect();
          return { menu, text: t.textContent.replace(/▼/g, '').trim(), rows: Math.round(q.height / lh), out: q.right > box.right + 1 || q.bottom > box.bottom + 1 || box.bottom > innerHeight + 1 };
        });
        if (!b) continue;
        if (b.text && boxes[boxes.length - 1]?.text !== b.text) { boxes.push(b); if (out && opened < 2) await page.screenshot({ path: `${out}/${name}_${opened}_${boxes.length}.png` }); }
        if (b.menu) break;
        await page.touchscreen.tap(400, 250);
      }
      const voice = said(id, await page.evaluate(() => window.__v[0] ?? ''));
      check(`${name}：${id} の最初の声`, voice === null || voice, voice === null ? '録音なし' : `【${voice}】${boxes[0]?.text}`);
      // 話しかけたのは主人公：返ってくる一言に、相手から声をかける時の言い方を付けない（2026-12-25 本人の指摘）
      check(`${name}：${id} の声が、話しかけられた側の声`, !CALL.test(voice ?? ''), `【${voice}】`);
      const hits = boxes.filter((b) => known(id, b.text)).length; if (hits) opened++;
      check(`${name}：${id}`, boxes.length && boxes[boxes.length - 1].menu && !boxes.some((b) => b.out || b.rows > 2), `感想${hits}文 ${boxes.map((b) => `${b.text}${b.out ? '【はみ出し】' : ''}`).join(' / ')}`);
      await clear(4);
    }
    if (name !== 'morning') check(`${name}：試合の感想・いまの事から始まる人がいる`, opened > 0, `${opened}/${Math.min(N, mates.length)}`);
    else console.log(`     ${name}：感想から始まった人 ${opened}/${Math.min(N, mates.length)}（朝は半分ほど）`);
    await ctx.close();
  }));
  check('ページのエラーなし', !errs.length, errs[0] ?? '');
  console.log(`${res.filter(Boolean).length}/${res.length} OK`); await browser.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
