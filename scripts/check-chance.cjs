// 日の範囲の中で、確率で起きる出来事（2026-12-28、app/chance.ts・data/chance.json）を、開発者メニューの入口から実際に流して確かめる。
// 知らせ → その部屋へ歩く → 場面 → 選ぶ → 終わる。落とし物と手紙は、持ち主に聞いて当てるところまで。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-chance.cjs [写真の保存先]
// IPHONE=1 で 932×430、無ければ 844×390。CASES=bell,dark で選ぶ。MISS=1 で「行かないと流れる」を見る。BASE で相手先
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:4173/FALSE-CROWN/';
const LABEL = { lost: '落とし物', letter: '手紙', lots: 'くじ', bell: '非常ベル', dark: '停電', hat: '看守の帽子', search: '抜き打ち点検', cold: '冷える夜' };
const PICKS = Number(process.env.PICK ?? 0);
(async () => {
  const out = process.argv[2] || null;
  const dev = { ...devices[process.env.IPHONE ? 'iPhone 14 Pro landscape' : 'iPhone 13 landscape'], viewport: process.env.IPHONE ? { width: 932, height: 430 } : { width: 844, height: 390 } };
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let fails = 0;
  const check = (n, ok, d = '') => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const redo = new Set();
  const list = process.env.CASES ? process.env.CASES.split(',') : Object.keys(LABEL);
  for (let n = 0; n < list.length; n++) {
    const id = list[n];
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: out ? 2 : 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(BASE);
    await page.waitForFunction(() => !!window.__fc, null, { timeout: 30000 });
    await page.getByText('開発者メニュー').tap({ timeout: 30000 });
    await page.waitForTimeout(300);
    await page.evaluate((l) => { const row = [...document.querySelectorAll('small')].find((e) => e.textContent === '確率で起きる').parentElement; [...row.querySelectorAll('button')].find((b) => b.textContent === l).click(); }, LABEL[id]);
    for (let i = 0; i < 900 && !(await page.evaluate(() => { [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click(); if (window.__fc.G.state) [...document.querySelectorAll('#ui .btn')].find((b) => b.textContent.trim() === '次へ')?.click(); return !!window.__fc.G.state && !!window.__fc.G.fieldActive; })); i++) await page.waitForTimeout(100);
    await page.evaluate(async (stay) => {
      const h = await window.__fc.audit(); const G = window.__fc.G; window.__h = h;
      const ROOM = { bell: ['entrance_side', 15, 13], lots: ['dining', 18, 11] };
      setInterval(() => {
        const s = G.state; if (!s) return;
        const hero = s.actors.hero, x = h.chanceOf(s).today, to = x && x.told && !x.done && ROOM[x.id];
        if (!stay && to && !h.anyModal() && !G.heroBusy && !hero.step && !hero.path.length && !hero.route.length) {
          if (hero.pos.room !== to[0]) h.setRouteTo(s, hero, to[0]); else if (Math.abs(hero.pos.x - to[1]) + Math.abs(hero.pos.y - to[2]) > 6) h.setPathTo(s, hero, to[1], to[2]);
        }
        for (let i = 0; i < 5 && !h.anyModal() && !G.heroBusy; i++) G.tick(33);
      }, 60);
    }, !!process.env.MISS);
    const texts = [], chosen = [], bad = new Set(); let last = '', shots = 0, done = false, walk = 0;
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${id}_${n}.png` }); };
    for (let i = 0; i < 900 && !done; i++) {
      await page.waitForTimeout(50);
      const st = await page.evaluate(() => {
        const box = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(), ch = [...document.querySelectorAll('.choose-dlg .choice-row .btn')], bad = [];
        for (const e of [box, ...ch, ...document.querySelectorAll('.choose-dlg h2, .choose-dlg .text')]) {
          if (!e) continue; const b = e.getBoundingClientRect();
          if (b.width && (b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1)) bad.push(`はみ出し:${e.textContent.slice(0, 20)}`);
          if (e !== box && e.scrollWidth > e.clientWidth + 2 && e.clientWidth) bad.push(`切れ:${e.textContent.slice(0, 20)}`);
        }
        const s = window.__fc.G.state, c = window.__h.chanceOf(s);
        return { t: box ? box.innerText : '', ch: ch.map((b) => b.innerText), c: JSON.parse(JSON.stringify(c)), hold: window.__h.chanceHolding(), busy: window.__fc.G.heroBusy, bad };
      });
      for (const b of st.bad) bad.add(b);
      // 済んだ後に、いつもの別の場面（朝の余興など）が続いても、ここで終わる
      if (st.c.today?.done && !st.hold && !st.c.ask) { done = true; continue; }
      if (st.ch.length) { await page.waitForTimeout(350); await shot(`choose${chosen.length}`); const k = Math.min(chosen.length ? 0 : PICKS, st.ch.length - 1); chosen.push(st.ch); await page.evaluate((n) => document.querySelectorAll('.choose-dlg .choice-row .btn')[n]?.click(), k); await page.waitForTimeout(150); continue; }
      if (st.t) {
        if (st.t !== last) { last = st.t; texts.push(st.t.replace(/\s+/g, ' ')); if (/[{}|]|undefined|さんさん/.test(st.t)) bad.add(`印の残り:${st.t}`); if (shots < 12) { await page.waitForTimeout(650); await shot(`line${String(shots++).padStart(2, '0')}`); } }
        await page.evaluate(() => { [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click(); }); continue;
      }
      if (st.c.today?.told && !st.c.today.done && !st.busy && walk++ % 15 === 5 && walk < 60) await shot(`walk${walk}`);
      if (st.c.ask && !st.busy) { // 聞いて回る：違う人に 1 回、持ち主に 1 回
        await page.waitForTimeout(500);
        await page.evaluate(() => {
          const h = window.__h, s = window.__fc.G.state, q = h.chanceOf(s).ask, o = h.NPC_IDS.find((n) => s.actors[n]?.alive && s.actors[n].house === s.actors.hero.house && n !== q.owner);
          const n = q.tried.length ? q.owner : o; const hero = s.actors.hero, a = s.actors[n];
          a.route = []; a.path = []; a.step = undefined; a.goal = undefined; a.busyUntil = s.simTime + 9000; h.standUp?.(s, n);
          a.pos = { ...hero.pos, x: hero.pos.x + 1 };
          hero.pos.dir = 'right'; window.__n = n;
        });
        await page.evaluate(() => window.__h.chanceInteract(window.__n));
        continue;
      }
      if (!st.hold && !st.busy && st.c.today?.done && !st.c.ask) done = true;
    }
    const st = await page.evaluate(() => { const s = window.__fc.G.state; return { log: window.__h.chanceOf(s).log.length, after: window.__h.callOf(s).after.length, seen: (window.__fc.G.meta?.zukan ?? []).filter((x) => x.startsWith('chance:')), held: Object.values(s.actors).filter((a) => a.sceneUntil > s.simTime + 5000).length, veil: document.querySelectorAll('.chance-dark').length, hero: s.actors.hero.pos, today: window.__h.chanceOf(s).today, clock: s.phase + s.phaseLeft }; });
    const miss = !!process.env.MISS;
    // 始まる前に、ふだんの話しかけが先に来て止まった：入口から 1 度だけやり直す
    if (!done && !st.today?.told && !redo.has(id)) { redo.add(id); n--; console.log(`     やり直し ${id}`); await ctx.close(); continue; }
    check(`${id}`, done && !bad.size && !errs.length && st.veil === 0 && (miss ? st.log === 0 : st.log === 1 && chosen.length >= 1), JSON.stringify({ n: texts.length, chosen, bad: [...bad], errs: errs.slice(0, 2), ...st }));
    if (process.env.TEXT) console.log(texts.map((x) => `     ${x}`).join('\n'));
    await shot('end');
    await ctx.close();
  }
  await browser.close();
  console.log(`done FAIL ${fails}`);
  process.exit(fails ? 1 : 0);
})();
