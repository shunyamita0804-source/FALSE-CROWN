// クラウン・カンパニー（DAY5）：1試合を勝手に遊びながら、押す物が全部、ノッチと下の線の内側にあって、真ん中に指が届くかを見る。
//   IPHONE=1 sh scripts/with-preview.sh node scripts/check-comp-tap.cjs [写真の保存先]   （IPHONE=852・付けない 844×390・SEED=数）
// GAME_LANG=en で英語、ROLE=pres|sen|sales_h|dev_h|pr_h|sales|dev|pr で望む役。英語の時は、残った日本語と、枠からはみ出した字も書き出す（不合格には数えない）。
// アップ絵の顔が横に伸びたり、頭やあごが枠で切れたりしていないかも見る。
// compBot は要素を直に押すので、画面の外や別の物の下にあるボタンでも通ってしまう。それをここで見つける。
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const { compBot } = require('./comp-bot.cjs');

const EN = process.env.GAME_LANG === 'en';
/** 英語の時だけ：日本語のまま残った字と、枠より長い字を集める */
const texts = () => {
  const res = (window.__txt = { ja: {}, over: {} });
  setInterval(() => document.querySelectorAll('.comp-root *').forEach((e) => {
    if (!e.offsetParent || !e.firstChild) return;
    const at = `${e.closest('[id]')?.id ?? ''} ${e.tagName}.${String(e.className?.baseVal ?? e.className).slice(0, 24)}`;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.trim()).join(' '); if (!own) return;
    if (/[ぁ-んァ-ヶ一-龥]/.test(own)) res.ja[own.slice(0, 60)] ??= at;
    const cs = getComputedStyle(e), g = document.createRange(); g.selectNodeContents(e); const a = g.getBoundingClientRect(), b = e.getBoundingClientRect(), k = e.offsetWidth ? b.width / e.offsetWidth : 1;
    if (cs.display !== 'inline' && b.width > 8 && (a.width > b.width + 3 * k || a.height > b.height + 8 * k)) res.over[at] ??= `${own.slice(0, 50)}（横 ${Math.round((a.width - b.width) / k)}・縦 ${Math.round((a.height - b.height) / k)}）`;
  }), 200);
};

/** 画面が動いている間は数えない。同じ所で3回（約0.25秒）続いた物だけ不合格にする */
const watch = () => {
  const cnt = {}, probe = getComputedStyle(document.querySelector('#safe-probe')), L = parseFloat(probe.paddingLeft) || 0, B = parseFloat(probe.paddingBottom) || 0;
  const res = (window.__tap = { bad: {}, seen: {} });
  setInterval(() => {
    const now = new Set();
    document.querySelectorAll('.comp-root button, .comp-root [data-v]:not(u), .comp-root .x, .comp-root .t, .comp-root .pk, .comp-root .pt:not(.in):not(.dg) i, .comp-root .st8, .comp-root .it8, .comp-root .sh, .comp-root .nd').forEach((e) => {
      if (!e.offsetParent || e.disabled || getComputedStyle(e).visibility === 'hidden' || e.matches('.out9')) return; // out9：下ろされた社長の札が、下へ落ちていく動き
      const r = e.getBoundingClientRect(); if (r.width < 4) return;
      const box = e.closest('[id]:not(button)')?.id ?? ''; res.seen[box] = (res.seen[box] ?? 0) + 1;
      const q = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2), top = q?.closest('#cp_modal, #cp_big'); let why = '';
      if (!e.matches('.p') && (r.left < L - 1 || r.right > innerWidth - L + 1 || r.top < -1 || r.bottom > innerHeight - B + 1)) why = `端に出ている ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`;
      // 上に窓や大きな場面が開いている間は、下の物に届かなくてよい。会議の人の絵は、押せる時（.pk）だけ見る
      else if (!(q && (e === q || e.contains(q) || q.contains(e))) && !(top && !top.contains(e)) && e.matches('button, [data-v], .x')) why = `指が届かない（上に ${q?.id || q?.className}）`;
      if (!why) return;
      const k = `${box} ${e.tagName}.${e.className}「${e.textContent.trim().slice(0, 12)}」${why}`;
      now.add(k); cnt[k] = (cnt[k] ?? 0) + 1; if (cnt[k] >= 3) res.bad[k] = cnt[k];
    });
    // アップ絵：3:4 のまま、頭のてっぺん（上から4%）からあご（60%）までが、枠と画面の内側にあるか
    document.querySelectorAll('.comp-root img[src*="portrait_"]').forEach((e) => {
      if (!e.offsetParent || !e.naturalWidth || e.offsetWidth < 90 || getComputedStyle(e).visibility === 'hidden' || e.getAnimations({ subtree: false }).length) return;
      const r = e.getBoundingClientRect(), top = r.top + r.height * 0.04, chin = r.top + r.height * 0.6; let hi = 0, lo = innerHeight, why = '';
      for (let q = e.parentElement; q; q = q.parentElement) {
        if (q.getAnimations().some((a) => a.playState === 'running')) return;
        if (getComputedStyle(q).overflowY !== 'visible') { const b = q.getBoundingClientRect(); hi = Math.max(hi, b.top); lo = Math.min(lo, b.bottom); }
      }
      const w = e.offsetWidth / e.offsetHeight; res.faces = (res.faces ?? 0) + 1;
      if (Math.abs(w - 0.75) > 0.02) why = `横に伸びている ${w.toFixed(2)}`; else if (r.top < lo && (top < hi - 1 || chin > lo + 1)) why = `頭かあごが切れている ${[top, chin, hi, lo].map(Math.round)}`;
      if (!why) return;
      const k = `顔 ${e.parentElement.className || e.parentElement.id}「${e.src.match(/portrait_[a-z_]+/)}」${why.replace(/ .*/, '')}`; now.add(k); cnt[k] = (cnt[k] ?? 0) + 1; if (cnt[k] >= 2) res.bad[`${k} ${why}`] = cnt[k];
    });
    for (const k in cnt) if (!now.has(k)) delete cnt[k];
  }, 80);
};

(async () => {
  const out = process.argv[2], seed0 = +(process.env.SEED ?? 3), br = await chromium.launch(), ctx = await newPhoneContext(br), p = await ctx.newPage(), err = [];
  p.on('pageerror', (e) => err.push(String(e.stack ?? e).slice(0, 400)));
  await p.goto(process.env.URL ?? 'http://localhost:4173/FALSE-CROWN/'); await p.waitForFunction(() => window.__fc);
  // 主人公が DAY5 のメインに残っている大会を探して、その直前から始める
  const seed = await p.evaluate(async (seed) => {
    const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
    for (let i = 0; i < 60; i++) {
      const s = a.useNewDay1(a.newGame({ gender: seed % 2 ? 'm' : 'f', name: 'ハル', seed: seed * 100 + i, castMode: 'random' }));
      Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true });
      if (await a.autoAdvance(s, 5, 'main')) { s.actors.hero.pieces = Math.max(4, s.actors.hero.pieces); a.saveGame(s); return seed * 100 + i; }
    }
    return null;
  }, seed0);
  if (EN) await p.evaluate(() => { const k = 'fc.meta', m = JSON.parse(localStorage.getItem(k) || '{}'); m.settings = { ...(m.settings || {}), lang: 'en' }; localStorage.setItem(k, JSON.stringify(m)); });
  await p.reload();
  for (let i = 0; i < 60 && !(await p.evaluate(() => !!window.__comp)); i++) {
    const b = p.getByRole('button', { name: EN ? 'Continue' : 'つづきから', exact: true }); if (await b.count()) await b.tap({ timeout: 1500 }).catch(() => {}); else if (i % 3 === 2) await p.touchscreen.tap(400, 200);
    await p.waitForTimeout(400);
  }
  await p.waitForFunction(() => window.__comp && document.querySelector('.comp-root'), null, { timeout: 20000 });
  await p.evaluate(watch); if (EN) await p.evaluate(texts); await p.evaluate((r) => { window.__cbkRole = r; }, process.env.ROLE); await p.evaluate(compBot, 3);
  const t0 = Date.now(); let n = 0;
  while (Date.now() - t0 < 420000 && !err.length && await p.evaluate(() => !!document.querySelector('.comp-root'))) { if (out && n < +(process.env.SHOTS ?? 60)) await p.screenshot({ path: `${out}/tap${String(n++).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 80 }); await p.waitForTimeout(+(process.env.EVERY ?? 3000)); }
  const done = !(await p.evaluate(() => !!document.querySelector('.comp-root'))), r = await p.evaluate(() => window.__tap), bad = Object.keys(r.bad);
  console.log(`種 ${seed}　${done ? '決算まで進んだ' : '時間切れ'}　見た所 ${Object.keys(r.seen).join(' ')}　顔 ${r.faces ?? 0}回`);
  if (EN) { const x = await p.evaluate(() => window.__txt); for (const k in x.over) console.log('はみ出し', k, '｜', x.over[k]); for (const k in x.ja) console.log('日本語', x.ja[k], '｜', k); }
  bad.forEach((k) => console.log('NG', k)); err.forEach((e) => console.log('NG エラー', e));
  const ok = done && !bad.length && !err.length && Object.keys(r.seen).length > 4;
  console.log(ok ? 'ALL OK' : `NG ${bad.length + err.length}`); await br.close(); process.exit(ok ? 0 : 1);
})();
