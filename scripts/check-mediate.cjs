// 仲介（2026-12-28、app/mediate.ts・data/mediate.json）を、開発者メニューの入口から実際に流して確かめる。
// 断られた後：仲介役に話しかけて頼む → 相手の所へ歩く → 話す → 戻って報告。話がついた後：会いに行って組む。頼みに来る：受ける・条件・断る。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-mediate.cjs [写真の保存先]
// IPHONE=1 で 932×430、無ければ 844×390。SHARD=0/4 で人を分ける。ALL=1 で全員、KS=1,2 で番号（無ければ 4 人）
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:4173/FALSE-CROWN/';
(async () => {
  const out = process.argv[2] || null;
  const dev = { ...devices[process.env.IPHONE ? 'iPhone 14 Pro landscape' : 'iPhone 13 landscape'], viewport: process.env.IPHONE ? { width: 932, height: 430 } : { width: 844, height: 390 } };
  const [si, sn] = (process.env.SHARD || '0/1').split('/').map(Number);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let fails = 0, oks = 0;
  const check = (n, ok, d = '') => { if (ok) oks++; else fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async (k, label) => {
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: out ? 2 : 1 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(BASE);
    await page.waitForFunction(() => !!window.__fc, null, { timeout: 30000 });
    await page.getByText('開発者メニュー').tap({ timeout: 30000 });
    await page.waitForTimeout(300);
    const title = await page.evaluate(({ k, label }) => {
      const row = () => [...document.querySelectorAll('small')].find((e) => /^仲介 /.test(e.textContent)).parentElement;
      for (let i = 0; i < k; i++) [...row().querySelectorAll('button')].pop().click();
      const b = [...row().querySelectorAll('button')].find((x) => x.textContent === label), name = row().querySelector('small').textContent;
      if (!b) return null;
      b.click();
      return name;
    }, { k, label });
    if (!title) { await ctx.close(); return null; }
    await page.waitForFunction(() => !!window.__fc.G.state && !!window.__fc.G.fieldActive, null, { timeout: 60000 });
    await page.evaluate(async () => {
      const h = await window.__fc.audit(); const G = window.__fc.G; window.__h = h; window.__seen = [];
      // 関係のない人は立ち止まらせておく。時間は速めに進める
      setInterval(() => {
        const s = G.state; if (!s) return;
        const m = h.medOf(s), cast = [m.cur?.med, m.cur?.who].filter((n) => n && s.actors[n]);
        for (const n of h.NPC_IDS) if (s.actors[n]?.alive && !cast.includes(n)) { s.actors[n].busyUntil = s.simTime + 4000; s.actors[n].goal = undefined; s.actors[n].path = []; s.actors[n].route = []; }
        for (const n of cast) if (n && s.actors[n].bubble && !window.__seen.includes(s.actors[n].bubble.text)) window.__seen.push(s.actors[n].bubble.text);
        for (let i = 0; i < 5 && !h.anyModal() && !G.heroBusy; i++) G.tick(33);
      }, 60);
    });
    return { ctx, page, errs, title };
  };
  const LAYOUT = () => {
    const bad = [];
    for (const e of document.querySelectorAll('.dlg-screen .dlg-box, .choose-dlg, .choose-dlg .btn, .choose-dlg .text, .choose-dlg h2, .choose-dlg .hint')) {
      const b = e.getBoundingClientRect();
      if (b.width && (b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.left < -1 || b.top < -1)) bad.push(`はみ出し:${e.className}:${e.textContent.slice(0, 24)}`);
      if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth && !e.matches('.dlg-box, .choose-dlg')) bad.push(`切れ:${e.className}:${e.textContent.slice(0, 24)}`);
    }
    return bad;
  };
  /** 読んで押して選ぶ。picks は選択肢の文の一部（順に使う）。done が真になったら終わる */
  const run = async (page, picks, done, { shot, max = 900 } = {}) => {
    const texts = [], chosen = [], bad = new Set(); let last = '';
    for (let i = 0; i < max; i++) {
      await page.waitForTimeout(60);
      const st = await page.evaluate((layout) => {
        const dlg = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop(), ch = [...document.querySelectorAll('.choose-dlg')].pop();
        // eslint-disable-next-line no-eval
        return { t: dlg ? dlg.innerText : '', tap: !!document.querySelector('.dlg-screen.tapwait'), ch: ch ? [...ch.querySelectorAll('.choices .btn')].map((b) => b.innerText.trim()) : [], note: ch ? ch.innerText : '', bad: dlg || ch ? eval(`(${layout})()`) : [] };
      }, LAYOUT.toString());
      for (const b of st.bad) bad.add(b);
      if (st.ch.length) {
        await page.waitForTimeout(350);
        if (shot) await page.screenshot({ path: `${shot}_choose${chosen.length}.png` });
        const want = picks[chosen.length] ?? '';
        const k = Math.max(0, st.ch.findIndex((x) => x.includes(want)));
        chosen.push(st.note.replace(/\s+/g, ' '));
        await page.evaluate((n) => [...document.querySelectorAll('.choose-dlg')].pop()?.querySelectorAll('.choices .btn')[n]?.click(), k);
        await page.waitForTimeout(150);
        continue;
      }
      if (st.t && st.t !== last) { last = st.t; texts.push(st.t.replace(/\s+/g, ' ')); if (shot && texts.length <= 3) await page.screenshot({ path: `${shot}_say${texts.length}.png` }); }
      if (await page.evaluate(done)) return { texts, chosen, bad: [...bad], ended: true };
      if (st.t) {
        const p = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.getBoundingClientRect(); return b && { x: b.left + b.width * 0.4, y: b.top + b.height * 0.5 }; });
        if (p) await page.touchscreen.tap(p.x, p.y).catch(() => {});
      }
    }
    return { texts, chosen, bad: [...bad], ended: false };
  };
  const idle = `!window.__h.anyModal() && !window.__fc.G.heroBusy && !window.__h.medHolding()`;
  const st = (page) => page.evaluate(() => { const s = window.__fc.G.state, m = window.__h.medOf(s); return { cur: m.cur ?? null, open: m.open, asked: m.asked, day: s.day, medal: s.actors.hero.pieces, pacts: m.pacts, ally: s.alliances.filter((a) => a.endedDay === undefined && a.members.includes('hero')).flatMap((a) => a.members), pledge: s.deals.filter((d) => d.kind === 'pledge' && d.status === 'active' && (d.from === 'hero' || d.to === 'hero')).map((d) => [d.from, d.to]) }; });
  const talkTo = (page, id) => page.evaluate((n) => { const s = window.__fc.G.state; const a = s.actors[n]; a.goal = undefined; a.path = []; a.route = []; void window.__fc.talk(n); }, id);
  const wrap = (r, x, name) => { check(`${name} 画面のはみ出しなし`, !r.bad.length, r.bad.slice(0, 3).join(' / ')); check(`${name} エラーなし`, !x.errs.length, x.errs[0] || ''); };

  /** 仲介役に話しかけて頼み、報告を聞いて、相手と組むまで */
  const askFlow = async (k, label, shot) => {
    const x = await open(k, label);
    if (!x) return;
    const { page } = x, name = `${x.title} ${label}`;
    const m = await page.evaluate(() => { const s = window.__fc.G.state, m = window.__h.medOf(s); const who = m.refused[0]?.who; return { who, med: window.__h.NPC_IDS.find((n) => window.__h.medTargets(s, n).length) }; });
    await talkTo(page, m.med);
    await page.waitForTimeout(700);
    // 会話のコマンド：話をする → 仲介を頼む
    let begun = false;
    for (let i = 0; i < 60 && !begun; i++) {
      begun = await page.evaluate(() => { const c = [...document.querySelectorAll('.choose-dlg .choices .btn')].pop(); if (c) { c.click(); return false; } const b = [...document.querySelectorAll('.dlg-screen button')].find((e) => /話をする/.test(e.textContent) && e.offsetParent); if (!b || b.closest('.beat-wait')) return false; b.click(); return true; });
      if (!begun) { const p = await page.evaluate(() => { const b = [...document.querySelectorAll('.dlg-screen .dlg-box')].pop()?.getBoundingClientRect(); return b && { x: b.left + b.width * 0.4, y: b.top + b.height * 0.4 }; }); if (p) await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(150); }
    }
    check(`${name} 会話が開く`, begun);
    const r = await run(page, ['仲介', '', '頼む'], `!!window.__h.medOf(window.__fc.G.state).cur && ${idle}`, { shot: shot && `${shot}_ask`, max: 300 });
    check(`${name} 頼める`, r.ended, r.chosen.join(' | '));
    wrap(r, x, `${name} 頼む`);
    if (!r.ended) { console.log(r.texts); await ctxClose(x); return; }
    let talked = false;
    for (let i = 0; i < 700; i++) { const q = await st(page); if (q.cur?.step === 'talk' && !talked) { talked = true; await page.waitForTimeout(500); if (shot) await page.screenshot({ path: `${shot}_talk.png` }); } if (!q.cur || q.cur.step === 'back') break; await page.waitForTimeout(80); }
    const q0 = await st(page);
    check(`${name} 歩いて行って話す`, talked, JSON.stringify(q0.cur));
    const b = await run(page, [], `!window.__h.medOf(window.__fc.G.state).cur && ${idle}`, { shot: shot && `${shot}_back` });
    const q = await st(page);
    check(`${name} 戻って報告`, b.ended && b.texts.length > 0, b.texts.join(' ／ '));
    wrap(b, x, `${name} 報告`);
    if (q.open.length) check(`${name} 礼の枚数`, q0.medal - q.medal === (q0.cur?.fee ? Math.min(q0.cur.fee, q0.medal) : 0), `${q0.medal}→${q.medal}`);
    console.log('     吹き出し', (await page.evaluate(() => window.__seen)).join(' ／ '), '結果', q0.cur?.result);
    await ctxClose(x);
  };
  const ctxClose = (x) => x.ctx.close();
  const openFlow = async (k, pick, shot) => {
    const x = await open(k, '話がついた後');
    const { page } = x, name = `${x.title} 会いに行く（${pick}）`, who = await page.evaluate(() => window.__h.medOf(window.__fc.G.state).open[0].who);
    let got = false;
    for (let i = 0; i < 40 && !got; i++) { got = await page.evaluate((n) => { const s = window.__fc.G.state, a = s.actors[n], h = s.actors.hero; if (a.pos.room !== h.pos.room) window.__fc.sim.placeIn(s, n, h.pos.room, { x: h.pos.x - 2, y: h.pos.y }); return window.__h.medInteract(n); }, who); if (!got) await page.waitForTimeout(150); }
    check(`${name} 始まる`, got);
    const r = await run(page, [pick], `!window.__h.medOf(window.__fc.G.state).open.length && ${idle}`, { shot, max: 300 });
    const q = await st(page), joined = q.ally.includes(who);
    check(`${name} 終わる`, r.ended && (pick === 'やめて' ? !joined : /そんな約束/.test(r.chosen[0]) && pick === 'そんな' ? true : joined), `${r.texts.join(' ／ ')} 組めた=${joined}`);
    wrap(r, x, name);
    await ctxClose(x);
  };
  const pleaFlow = async (k, label, pick, shot) => {
    const x = await open(k, label);
    const { page } = x, name = `${x.title} ${label}（${pick}）`;
    const r = await run(page, [pick, '条件なし'], `!window.__h.medOf(window.__fc.G.state).cur && ${idle}`, { shot, max: 1500 });
    const q = await st(page);
    check(`${name} 来て終わる`, r.ended, `${r.texts.join(' ／ ')}`);
    check(`${name} 約束`, pick === '断る' ? !q.pledge.length : q.pledge.length === 1 && q.pacts.length === 1, JSON.stringify(q.pledge));
    wrap(r, x, name);
    await ctxClose(x);
  };
  const jobs = [];
  const ks = process.env.ALL ? [...Array(22).keys()] : (process.env.KS || '0,5,9,13').split(',').map(Number);
  for (const [i, k] of ks.entries()) {
    const shot = (n) => (out && i < 2 ? `${out}/${n}${k}` : null);
    jobs.push(() => askFlow(k, '断られた後', shot('ask')), () => askFlow(k, '断られた後・奈落棟', shot('askp')), () => askFlow(k, '恋人に頼む', shot('lover')));
    jobs.push(() => openFlow(k, '組む', shot('open')), () => openFlow(k, 'やめて'), () => openFlow(k, 'そんな'));
    jobs.push(() => pleaFlow(k, '頼みに来る', '受ける', shot('plea')), () => pleaFlow(k, '頼みに来る・奈落棟', 'メダル', shot('pleam')), () => pleaFlow(k, '頼みに来る', '情報', shot('pleai')), () => pleaFlow(k, '頼みに来る', '断る'));
  }
  for (const [i, j] of jobs.entries()) if (i % sn === si) { try { await j(); } catch (e) { check(`${i} 番目`, false, String(e).slice(0, 200)); } }
  console.log(`${oks} OK / ${fails} FAIL`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
