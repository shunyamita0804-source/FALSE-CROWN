// NPC の方から誘いに来る出来事（2026-12-28、app/callon.ts・data/callon.json）を、開発者メニューの入口から実際に流して確かめる。
// 相手が歩いて来る → 声をかける → 受ける → 後を追う → 場面 → 選ぶ → 終わる、までを全場面で通す。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-callon.cjs [写真の保存先]
// IPHONE=1 で 932×430、無ければ 844×390。SHARD=0/4 で人を分ける。CASES=npc_06_kiryu で人を選ぶ。FLOW=1 で断る・来ない・食事・遊び・個室の扉だけ。BASE で相手先
const { chromium, devices } = require('playwright');
const data = require('../src/data/callon.json');
const BASE = process.env.BASE || 'http://localhost:4173/FALSE-CROWN/';
(async () => {
  const out = process.argv[2] || null;
  const dev = { ...devices[process.env.IPHONE ? 'iPhone 14 Pro landscape' : 'iPhone 13 landscape'], viewport: process.env.IPHONE ? { width: 932, height: 430 } : { width: 844, height: 390 } };
  const [si, sn] = (process.env.SHARD || '0/1').split('/').map(Number);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let fails = 0, oks = 0;
  const check = (n, ok, d = '') => { if (ok) oks++; else fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const list = Object.entries(data.people).flatMap(([npc, p]) => p.scenes.map((x) => ({ npc, ...x })));
  /** 開発者メニューの「誘いに来る」を送って、その場面から始める */
  const open = async (c, label) => {
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: out ? 2 : 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(BASE);
    await page.waitForFunction(() => !!window.__fc, null, { timeout: 30000 });
    await page.getByText('開発者メニュー').tap({ timeout: 30000 });
    await page.waitForTimeout(300);
    await page.evaluate(({ n, label }) => {
      const row = () => [...document.querySelectorAll('small')].find((e) => /誘いに来る \d/.test(e.textContent)).parentElement;
      const btn = (i) => row().querySelectorAll('button')[i];
      for (let i = 0; i < n; i++) btn(btn(0).textContent.trim() === '▶' ? 0 : row().querySelectorAll('button').length - 1).click();
      [...row().querySelectorAll('button')].find((b) => (label ? b.textContent === label : !/[◀▶]/.test(b.textContent))).click();
    }, { n: list.indexOf(c), label });
    // 朝から始めた時は、その日の朝の物語を読み終えてから
    for (let i = 0; i < 900 && !(await page.evaluate(() => { [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click(); return !!window.__fc.G.state && !!window.__fc.G.fieldActive; })); i++) await page.waitForTimeout(100);
    await page.evaluate(async () => {
      const h = await window.__fc.audit(); const G = window.__fc.G; window.__h = h; window.__follow = true;
      // 関係のない人が先に話しかけると確かめたい誘いが始まらないので、立ち止まらせておく。主人公は、連れて行かれる間は後を追う
      setInterval(() => {
        const s = G.state; if (!s) return;
        const cur = h.callOf(s).cur;
        for (const n of h.NPC_IDS) if (s.actors[n]?.alive && n !== cur?.npc) { s.actors[n].busyUntil = s.simTime + 4000; s.actors[n].goal = undefined; s.actors[n].path = []; s.actors[n].route = []; }
        const hero = s.actors.hero;
        if (cur?.phase === 'lead' && window.__follow && !G.heroBusy && !hero.step && !hero.path.length && !hero.route.length) {
          if (hero.pos.room !== cur.room) h.setRouteTo(s, hero, cur.room);
          else { const a = s.actors[cur.npc]; const d = Math.abs(a.pos.x - hero.pos.x) + Math.abs(a.pos.y - hero.pos.y); if (a.pos.room === cur.room && d > 3) h.setPathTo(s, hero, a.pos.x, a.pos.y); else if (a.pos.room !== cur.room && d < 2) h.setPathTo(s, hero, a.pos.x + 3, a.pos.y); }
        }
        for (let i = 0; i < 5 && !h.anyModal() && !G.heroBusy; i++) G.tick(33);
      }, 60);
    });
    return { ctx, page, errs };
  };
  const LAYOUT = () => {
    const bad = [];
    const box = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop();
    if (box) {
      const b = box.getBoundingClientRect();
      if (b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1) bad.push('台詞の枠がはみ出し');
      for (const e of box.querySelectorAll('*')) if (e.scrollHeight > e.clientHeight + 6 && getComputedStyle(e).overflow !== 'visible' && e.clientHeight > 0) bad.push(`文が切れ:${e.textContent.slice(0, 20)}`);
    }
    for (const e of document.querySelectorAll('.choose-dlg .btn, .choose-dlg .text, .choose-dlg h2')) {
      const b = e.getBoundingClientRect();
      if (b.width && (b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1)) bad.push(`選択肢がはみ出し:${e.textContent.slice(0, 20)}`);
      if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth) bad.push(`選択肢が切れ:${e.textContent.slice(0, 20)}`);
    }
    return bad;
  };
  /** 誘いが終わるまで進める。選択肢は picks を順に（足りなければ 0） */
  const run = async (page, picks, { shot, max = 700, stop } = {}) => {
    const texts = [], chosen = [], bad = new Set(); let last = '', idle = 0, began = false;
    for (let i = 0; i < max; i++) {
      await page.waitForTimeout(50);
      const st = await page.evaluate((layout) => {
        const dlg = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop();
        const ch = [...document.querySelectorAll('.choose-dlg .choice-row .btn')];
        // eslint-disable-next-line no-eval
        return { t: dlg ? dlg.innerText : '', ch: ch.map((b) => b.innerText), cur: window.__h.callOf(window.__fc.G.state).cur ?? null, busy: window.__h.callHolding() || window.__fc.G.heroBusy, bad: dlg || ch.length ? eval(`(${layout})()`) : [], top: window.__h.topLayer()?.name };
      }, LAYOUT.toString());
      for (const b of st.bad) bad.add(b);
      if (stop && await page.evaluate(stop)) return { texts, chosen, bad: [...bad], ended: true };
      if (st.ch.length) {
        began = true; idle = 0;
        await page.waitForTimeout(300);
        if (shot) await page.screenshot({ path: `${shot}_choose${chosen.length}.png` });
        const k = Math.min(picks[chosen.length] ?? 0, st.ch.length - 1);
        chosen.push(st.ch);
        await page.evaluate((n) => document.querySelectorAll('.choose-dlg .choice-row .btn')[n]?.click(), k);
        await page.waitForTimeout(120);
        continue;
      }
      if (st.t) {
        began = true; idle = 0;
        if (st.t !== last) {
          texts.push(st.t); last = st.t;
          if (/[{}|]|undefined|さんさん/.test(st.t)) bad.add(`印の残り:${st.t}`);
          if (shot && texts.length <= 4) { await page.waitForTimeout(700); await page.screenshot({ path: `${shot}_line${texts.length}.png` }); }
        }
        await page.evaluate(() => { [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.click(); });
        continue;
      }
      if (shot && st.cur?.phase === 'lead' && !st.busy && chosen.length === 1 && i % 12 === 0) await page.screenshot({ path: `${shot}_lead.png` });
      if (began && !st.busy && !st.cur && ++idle > 5) return { texts, chosen, bad: [...bad], ended: true };
    }
    return { texts, chosen, bad: [...bad], ended: false, st: await page.evaluate(() => JSON.stringify({ c: window.__h.callOf(window.__fc.G.state).cur, hero: window.__fc.G.state.actors.hero.pos, top: window.__h.topLayer()?.name })) };
  };
  const again = (page, npc, id, setup) => page.evaluate(({ npc, id, setup }) => {
    const s = window.__fc.G.state; window.__follow = true;
    // eslint-disable-next-line no-eval
    if (setup) eval(setup)(s, npc);
    window.__h.devCall(s, npc, id);
  }, { npc, id, setup });

  if (!process.env.FLOW) {
    const people = Object.keys(data.people).filter((n, i) => (process.env.CASES ? process.env.CASES.split(',').includes(n) : i % sn === si));
    for (const npc of people) for (const wing of ['living', 'prison']) {
      const mine = list.filter((x) => x.npc === npc && x.wing === wing);
      let { ctx, page, errs } = await open(mine[0]);
      for (const [k, sc] of mine.entries()) {
        if (k) { await page.waitForTimeout(400); await again(page, npc, sc.id, sc.hero ? `((s) => { s.hero.gender = '${sc.hero}'; })` : null); }
        const pick = (k + (process.env.IPHONE ? 1 : 0)) % sc.options.length;
        let r = await run(page, [0, pick], { shot: out && k === 0 ? `${out}/${npc}_${wing}` : null, max: 400 });
        if (r.chosen.length !== 2) {
          // 始めた時にその人がたまたま水回りの個室にいた・ほかの出来事が先に始まった：その場面だけ、入口から 1 度やり直す
          const why = await page.evaluate(() => window.__h.lastDrop);
          await ctx.close();
          ({ ctx, page, errs } = await open(sc));
          r = await run(page, [0, pick], { max: 700 });
          console.log(`     やり直し ${npc} ${sc.id}（${why}）`);
        }
        const want = sc.options[pick].react.length + sc.pre.length;
        check(`${npc} ${sc.id}`, r.ended && r.chosen.length === 2 && r.texts.length >= want - 1 && !r.bad.length, r.ended && !r.bad.length && r.chosen.length === 2 ? '' : JSON.stringify({ ...r, texts: r.texts.slice(-2), drop: await page.evaluate((n) => [window.__h.lastDrop, window.__fc.G.state.afterLines?.[n]?.id, window.__fc.G.state.actors.hero.pos, window.__fc.G.state.actors[n].pos], npc) }));
      }
      check(`${npc} ${wing} ページのエラーなし`, !errs.length, errs.slice(0, 2).join(' / '));
      await ctx.close();
    }
  } else {
    const L = list.find((x) => x.npc === 'npc_06_kiryu' && x.at === 'game.table'), P = list.find((x) => x.npc === 'npc_07_tachibana' && x.wing === 'prison');
    { // 断る・来ない・個室の扉・こちらから話しかける
      const { ctx, page, errs } = await open(L);
      let r = await run(page, [1], {});
      check('断ると一言で終わる', r.ended && r.chosen.length === 1 && r.texts.length >= 2, r.texts.at(-1));
      await again(page, L.npc, L.id);
      await page.evaluate(() => { window.__follow = false; });
      r = await run(page, [0], { max: 1600 });
      const after = await page.evaluate((n) => window.__fc.G.state.afterLines?.[n]?.id, L.npc);
      check('追わないと待つのをやめ、次に話した時の一言が残る', r.ended && after === 'callon:stood', `${after} ${r.st ?? ''}`);
      await again(page, L.npc, L.id, '((s, npc) => { const h = window.__h; const r = h.homeOf(s, "hero"); s.actors.hero.pos = { room: r, x: 10, y: 8, dir: "down" }; s.actors.hero.path = []; s.actors.hero.route = []; })');
      r = await run(page, [0, 0], { shot: out ? `${out}/door` : null });
      check('個室にいると扉をノックし、出て行くと案内する', r.ended && r.chosen.length === 2 && r.texts.some((x) => /ノック/.test(x)), JSON.stringify({ t: r.texts.slice(0, 3), st: r.st }));
      check('ページのエラーなし', !errs.length, errs.join(' / '));
      await ctx.close();
    }
    for (const [c, label] of [[L, '食事'], [P, '食事']]) {
      const { ctx, page, errs } = await open(c, label);
      const r = await run(page, [0], { stop: () => { const s = window.__fc.G.state; return !!s.flags[`meal:${s.day}:pm`]; }, shot: out ? `${out}/meal_${c.wing}` : null });
      check(`食事（${c.wing}）：席に着いて食べる`, r.ended && !errs.length && await page.evaluate((n) => { const s = window.__fc.G.state; return !!s.flags[`meal:${s.day}:pm`] && s.actors[n].pos.room === s.actors.hero.pos.room; }, c.npc), JSON.stringify(r.st ?? r.texts));
      await ctx.close();
    }
    for (const [c, id] of [[L, 's02'], [P, 's07']]) {
      const { ctx, page, errs } = await open(c, '遊び');
      const r = await run(page, [0], { stop: () => !!window.__fc.G.state.match || window.__h.topLayer()?.name === 'tutorial' });
      await page.waitForTimeout(800);
      if (out) await page.screenshot({ path: `${out}/game_${c.wing}.png` });
      check(`遊び（${c.wing}）：${id} が始まる`, r.ended && !errs.length, JSON.stringify(r.st ?? r.chosen[0]));
      await ctx.close();
    }
  }
  await browser.close();
  console.log(`done OK ${oks} / FAIL ${fails}`);
  process.exit(fails ? 1 : 0);
})();
