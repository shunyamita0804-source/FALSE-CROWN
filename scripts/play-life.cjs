// 館の生活を「遊ぶ人」の代わりに通しで遊び、出た文を全部、日・時刻つきで書き出す（止まる所・つじつま・繰り返し・何も起きない時間帯を読んで探す用）。
// 競技だけは CPU で終わらせ（autoAdvance）、朝・棟分けの後・速報・夜・消灯後は本物の画面で進める。Playwright の iPhone 横画面相当（実機ではない）。
//   npm run build の後  sh scripts/with-preview.sh node scripts/play-life.cjs <出力先>
//   GENDER=m|f  SEED=1  FROM=1 TO=11  CAST=id,id…（11 人）  TARGET=id（口説く相手。無ければ同じ棟の恋人候補から選ぶ）
//   GIFT=1（毎日 1 枚で差し入れ、2=メダルも渡す）  FRIEND=90（相手の友好度を始めにそろえる）  WIN=1（決勝まで主人公を残す。keepHero）
//   LOVE=1（友好度 100 で恋人を切り出す）/ ALLY=1（真同盟を選ぶ）  SPEED=40  JOB=student  SECRETS=1（謎を両方解いた端末）
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
const E = process.env, out = E.OUT ?? process.argv[2]; fs.mkdirSync(out, { recursive: true });
const cfg = { gender: E.GENDER ?? 'm', seed: Number(E.SEED ?? 1), from: Number(E.FROM ?? 1), to: Number(E.TO ?? 11), cast: E.CAST?.split(','), target: E.TARGET ?? null, gift: Number(E.GIFT ?? 2), friend: E.FRIEND ? Number(E.FRIEND) : null, win: E.WIN !== '0', love: E.LOVE !== '0' && !E.ALLY, ally: !!E.ALLY, speed: Number(E.SPEED ?? 40), job: E.JOB ?? 'student', secrets: !!E.SECRETS, flags: E.FLAGS ? JSON.parse(E.FLAGS) : {}, prefer: E.PREFER ?? '', answer: E.ANSWER ?? '' };
cfg.loves = Object.fromEntries(Object.entries(require('../src/data/life.json').people).map(([k, v]) => [k, v.love ?? []]));
const URL_ = E.URL ?? 'http://localhost:4173/FALSE-CROWN/';
/** ページの中：文を集めて、1 つだけ先へ進める */
const install = (cfg) => {
  let rs = cfg.seed * 7919 + 1; const rnd = () => { rs = (rs * 48271) % 2147483647; return rs / 2147483647; };
  const L = { buf: [], last: {}, talks: 0, acts: {}, idleFrom: null };
  const clock = (s) => { const m = document.querySelector('.hud-timer')?.parentElement?.textContent?.match(/\d{1,2}:\d\d/); return m?.[0] ?? ''; };
  const tag = () => { const s = window.__fc.G.state; if (!s) return '[-]'; return `[D${s.day} ${clock(s)} ${s.phase} ${s.actors.hero.pos.room}]`; };
  const say = (k, x) => { x = x.replace(/\s+/g, ' ').trim(); if (!x || L.last[k] === x) return false; L.last[k] = x; L.buf.push(`${tag()} ${x}`); return true; };
  const slotOf = (s) => `${s.day}:${s.phase}:${L.who}`;
  const vis = (e) => e.getClientRects().length > 0;
  const lab = (b) => b.textContent.replace(/\s+/g, ' ').trim();
  const click = (b) => { L.buf.push(`${tag()}    → ${lab(b).slice(0, 60) || b.getAttribute('aria-label') || b.className}`); b.click(); };
  window.__life = { L, tag, step() {
    const G = window.__fc.G, s = G.state;
    if (!s) return { gone: true };
    const r = { at: `${s.day}:${s.phase}`, day: s.day, phase: s.phase, alive: s.actors.hero.alive, house: s.actors.hero.house, left: Math.round(s.phaseLeft), top: window.__fc.layer().top };
    document.querySelectorAll('#toasts .toast').forEach((e) => { const x = e.textContent.trim(); if (!e.dataset.lg) { e.dataset.lg = '1'; L.buf.push(`${tag()} （お知らせ）${x}`); } });
    document.querySelectorAll('.fx .fx-text, .fr-float').forEach((e) => { if (!e.dataset.lg) { e.dataset.lg = '1'; L.buf.push(`${tag()} （演出）${e.textContent.trim()}`); } });
    const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter(vis);
    const top = layers[layers.length - 1];
    if (top) {
      const box = top.querySelector('.dlg-text'), nm = top.querySelector('.dlg-name');
      if (box && vis(box)) { if (say('dlg', `${nm?.textContent ?? ''}：${box.textContent}`)) return r; }
      const bs = [...top.querySelectorAll('button:not([disabled])')].filter(vis);
      const x = top.querySelector('.talk-x, .btn-x');
      if (!box && r.top !== 'match') say('panel', `〈${r.top}〉${top.innerText}`);
      const menu = top.querySelector('.talk-menu');
      if (menu) {
        // 会話の画面：話題を順に試し、決めた回数で閉じる
        const mb = [...menu.querySelectorAll('button:not([disabled])')].filter(vis);
        const beat = top.querySelector('.dlg-more, .beat-next'); if (beat && vis(beat)) { top.querySelector('.dlg-box')?.click(); }
        const want = (re) => mb.find((b) => re.test(lab(b)));
        L.talks++;
        const special = (cfg.love || cfg.ally) && (want(/真同盟を結ぶ|恋人になってほしい/) ?? null);
        if (special) { click(special); return r; }
        const fr = s.friend?.[L.who] ?? 0;
        if (cfg.love && fr >= 100 && !s.lover?.id && L.talks < 14) { const g = want(/^組む/); if (g) { click(g); return r; } }
        if (L.talks > (L.pair ? 14 : 5) || !mb.length) { if (x) { L.talks = 0; click(x); } else top.click(); return r; }
        const fresh = mb.filter((b) => (L.acts[`${s.day}:${L.who}:${lab(b)}`] ?? 0) < 1 && !/戻る|終える|閉じる/.test(lab(b)));
        const b = fresh[Math.floor(rnd() * fresh.length)] ?? want(/戻る/) ?? null;
        if (b) { L.acts[`${s.day}:${L.who}:${lab(b)}`] = 1; click(b); } else if (x) { L.talks = 0; click(x); }
        return r;
      }
      if (!bs.length) { top.click(); (top.querySelector('.dlg-screen, .dlg-box, .overlay') ?? top).click(); return r; }
      // 台詞の場面は、窓を押して 1 文ずつ送る（スキップは押さない）
      if (box && vis(box) && bs.every((b) => /スキップ|飛ばす|履歴|ログ|早送り|オート|^$/.test(lab(b)))) { (top.querySelector('.dlg-box, .dlg-screen') ?? top).click(); return r; }
      const by = (re) => bs.find((b) => re.test(lab(b)));
      const pref = cfg.prefer ? by(new RegExp(cfg.prefer)) : null;
      const love = cfg.love ? by(/^(恋人になってほしい|付き合う)$/) : cfg.ally ? by(/^(真同盟を結ぶ|結ぶ|約束する)$/) : null;
      const key = `n:${top.innerText.slice(0, 60)}`; L.acts[key] = (L.acts[key] ?? 0) + 1;
      const pickable = bs.filter((b) => !/スキップ|飛ばす|履歴|ログ|（話した）|声を|音声|聞き直す/.test(lab(b)) && b !== x);
      let b = pref ?? love ?? (cfg.answer ? by(new RegExp(cfg.answer)) : null);
      if (!b && (L.acts[key] > 6 || (/動向を聞く/.test(top.innerText) && (L.acts[`ask:${slotOf(s)}`] = (L.acts[`ask:${slotOf(s)}`] ?? 0) + 1) > 2))) b = x ?? bs[bs.length - 1];
      if (!b) b = by(/^(次へ|OK|決定|進む|続ける|すぐ進む|始める|受け取る)$/) ?? pickable[Math.floor(rnd() * pickable.length)] ?? x ?? bs[0];
      click(b); return r;
    }
    const dlg = [...document.querySelectorAll('.dlg-screen, .dlg-box')].find(vis);
    if (dlg) { say('dlg', dlg.innerText); dlg.click(); return r; }
    const scene = document.querySelector('.scene-hint, .lse, .fhs, .rks, .aby'); if (scene && vis(scene)) { say('scene', scene.closest('div')?.innerText ?? ''); scene.click(); return r; }
    if (!['morning', 'house', 'watch', 'night', 'curfew'].includes(s.phase) || G.heroBusy) { return r; }
    // 自由時間：相手と話す・差し入れ・ほかの人と話す・ぶらつく
    const h = s.actors.hero, sim = window.__fc.sim, min = Math.floor(s.phaseLeft / 1000 / 20), slot = `${s.day}:${s.phase}:${min}`;
    if (!G.inFreePhase()) return r;
    if (s.phase === 'curfew') { G.skipFree(); return r; }
    if (!L.acts[slot] && G.fieldActive) {
      L.acts[slot] = 1;
      const near = Object.values(s.actors).filter((a) => a.id !== 'hero' && a.alive && a.house === h.house && !/toilet|shower|esc_/.test(a.pos.room));
      let tgt = cfg.target && s.actors[cfg.target]?.alive ? cfg.target : null;
      const n = L.acts[`${s.day}:${s.phase}`] = (L.acts[`${s.day}:${s.phase}`] ?? 0) + 1;
      const who = (n % 3 === 1 && tgt && near.some((a) => a.id === tgt)) ? tgt : near[Math.floor(rnd() * near.length)]?.id;
      if (who && n <= 6 && (s.day > 1 || s.phase !== 'morning')) {
        const a = s.actors[who], home = who === tgt && n % 3 === 1;
        if (cfg.gift && who === tgt && h.pieces > 0 && !(s.life?.bag?.length)) { const g = cfg.loves[who]?.[(s.day + cfg.seed) % cfg.loves[who].length]; if (g) { h.pieces -= 1; (s.life ??= { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} }).bag.push({ id: g, day: s.day }); } }
        try { sim.placeIn(s, 'hero', a.pos.room, { x: a.pos.x, y: a.pos.y + 1 }); } catch { /* 置けない所 */ }
        L.who = who; L.pair = home; L.talks = 0;
        L.buf.push(`${tag()} ==== ${a.name ?? who} に話しかける（${home ? '2人で' : '人前'}）友好度${s.friend?.[who] ?? 0} メダル${h.pieces}`);
        void G.ui.talkTo(who, home ? { pair: true } : {});
        return r;
      }
    }
    const p0 = s.phase; let t = 0;
    for (; t < cfg.speed && G.state === s && s.phase === p0; t++) { G.tick(100); if (document.querySelector('.dlg-screen, .dlg-box, .layer:not(.layer-passive)')) break; }
    return r;
  } };
};
(async () => {
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 });
  const page = await ctx.newPage(); const errs = [];
  const log = fs.createWriteStream(`${out}/life.txt`); const put = (x) => log.write(x + '\n');
  page.on('pageerror', (e) => { errs.push(e.message); put(`!!ERR ${String(e.stack ?? e).slice(0, 500)}`); });
  await page.addInitScript(install, cfg);
  await page.goto(URL_); await page.waitForTimeout(800);
  /** 保存してある大会を until まで CPU で進めて開き直す */
  const jump = async (mk, day, phase) => {
    const ok = await page.evaluate(async ([cfg, mk, day, phase]) => {
      const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
      const make = (i) => { const s = a.useNewDay1(a.newGame({ gender: cfg.gender, name: '三浦 薫', seed: cfg.seed * 100 + i, castMode: 'random', cast: cfg.cast })); Object.assign(s.flags, { heroJob: cfg.job, rules: 'v11', openingDone: true, introDone: true, 'tour:living': true, 'tour:prison': true }, cfg.flags); return s; };
      for (let i = 0; i < (mk ? 60 : 1); i++) {
        const s = mk ? make(i) : JSON.parse(JSON.parse(localStorage.getItem('fc.save.main')).data);
        if (!mk) { if (['gather', 'strategy', 'main'].includes(s.phase)) s.phase = 'rules'; if (s.phase === 'gatherPrison') s.phase = 'prison'; s.match = null; s.gather = undefined; s.strategy = undefined; }
        else s.phase = 'morning';
        if (!(s.day === day && s.phase === phase) && !(await a.autoAdvance(s, day, phase, { keepHero: cfg.win }))) { if (mk) continue; return false; }
        if (mk && cfg.friend !== null && cfg.target) s.friend[cfg.target] = cfg.friend;
        a.saveGame(s); return true;
      }
      return false;
    }, [cfg, mk, day, phase]);
    await page.reload(); await page.waitForTimeout(500);
    for (let i = 0; i < 40; i++) { const b = page.getByRole('button', { name: 'つづきから', exact: true }); if (await b.count() && await b.tap({ timeout: 1500 }).then(() => true, () => false)) break; if (i % 3 === 2) await page.touchscreen.tap(400, 200).catch(() => {}); await page.waitForTimeout(200); }
    await page.waitForFunction(() => !!window.__fc?.G?.state, null, { timeout: 20000 }).catch(() => {});
    return ok;
  };
  if (cfg.secrets) await page.evaluate(() => { const m = window.__fc.G.meta; m.secrets = { living: true, prison: true }; });
  if (!(await jump(true, cfg.from, cfg.from === 1 ? 'house' : 'morning'))) { console.log('始まりの状態を作れない'); process.exit(1); }
  let key = '', since = Date.now(), shots = 0, last = null; const t0 = Date.now();
  while (Date.now() - t0 < Number(E.MAX ?? 900) * 1000) {
    await page.waitForTimeout(25);
    let r; try { r = await page.evaluate(() => { const r = window.__life.step(); r.buf = window.__life.L.buf.splice(0); return r; }); } catch (e) { put('!!step ' + String(e).slice(0, 300)); await page.waitForTimeout(300); continue; }
    for (const x of r.buf ?? []) put(x);
    if (r.gone) { if (last && Date.now() - since > 5000) { put('== タイトルへ戻った'); break; } continue; }
    if (['gather', 'rules', 'strategy', 'main'].includes(r.phase)) { await page.evaluate(() => window.__fc.G.save()); if (r.day === 11 || !(await jump(false, r.day, 'reward'))) { put(`== DAY${r.day} の競技を CPU で越えられない`); if (r.day !== 11) break; const w = await page.evaluate(async (win) => { const s = window.__fc.G.state; return { id: s.match?.id }; }, cfg.win); put(JSON.stringify(w)); break; } key = ''; since = Date.now(); continue; }
    if (['gatherPrison', 'prison'].includes(r.phase) && r.house === 'prison') { await page.evaluate(() => window.__fc.G.save()); if (!(await jump(false, r.day, 'elimination'))) { put('== 奈落で終わった'); break; } key = ''; since = Date.now(); continue; }
    if (r.phase === 'ending') { last = r; }
    if (r.day > cfg.to) break;
    const k = JSON.stringify([r.at, r.left, r.top, r.buf?.length ? Math.random() : 0]);
    if (k !== key) { key = k; since = Date.now(); } else if (Date.now() - since > 25000) { put(`!!25秒進まない ${JSON.stringify(r)}`); await page.screenshot({ path: `${out}/stuck${++shots}.png` }); if (shots > 2) break; since = Date.now(); await page.evaluate(() => { document.querySelector('.layer:last-child button')?.click(); }); }
    last = r;
  }
  await page.evaluate(() => window.__fc.G.save?.()).catch(() => {});
  put('== 終わり ' + JSON.stringify(await page.evaluate(() => { const G = window.__fc.G, s = G.state; return { day: s?.day, phase: s?.phase, friend: s?.friend, lover: s?.lover, ta: s?.trueAllies, unlocked: G.meta.castUnlocked }; }).catch(() => null)));
  console.log(`${out}：エラー ${errs.length} 止まり ${shots} ${Math.round((Date.now() - t0) / 1000)}秒 最後 ${JSON.stringify(last)}`);
  log.end(); await browser.close();
})();
