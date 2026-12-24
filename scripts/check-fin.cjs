// 決勝（DAY11、docs/fin.md）を、開発者メニューから最後まで指で遊ぶ。Playwright の iPhone 横画面相当。実機ではない。
// npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-fin.cjs <写真の保存先> [all|hb|mon|rush] [fast]
// fast を付けると、演出を押して早送りする。付けなければ、演出も NPC の間もそのまま
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const fs = require('fs');
const dir = process.argv[2] || '/tmp/fin-shots', which = process.argv[3] || 'all', fast = process.argv[4] === 'fast';
const LIMIT = Number(process.env.FIN_LIMIT || 900) * 1000;
fs.mkdirSync(dir, { recursive: true });
let no = 0; const seen = new Set();
const shot = async (p, name, always) => { if (!always && seen.has(name)) return; seen.add(name); await p.screenshot({ path: `${dir}/${String(++no).padStart(3, '0')}_${name}.jpg`, type: 'jpeg', quality: 82 }); };
/** 文字の大きさ・はみ出し・枠の真ん中からのずれ */
const audit = (p) => p.evaluate(() => {
  const root = document.querySelector('.fin'); if (!root) return [];
  const bad = [], k = document.querySelector('.fn-box').getBoundingClientRect().width / 1480;
  const vis = (e) => { for (let x = e; x && x !== root; x = x.parentElement) { const c = getComputedStyle(x); if (c.display === 'none' || c.visibility === 'hidden' || Number(c.opacity) < 0.15) return false; } return e.getBoundingClientRect().width > 0; };
  for (const e of root.querySelectorAll('*')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !vis(e)) continue;
    const f = parseFloat(getComputedStyle(e).fontSize) * k; if (f < 11) bad.push(`文字が小さい「${e.textContent.slice(0, 14)}」 ${f.toFixed(1)}px`);
    const r = e.getBoundingClientRect(); if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) bad.push(`画面の外「${e.textContent.slice(0, 14)}」`);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline') bad.push(`横にはみ出す「${e.textContent.slice(0, 18)}」${e.scrollWidth}>${e.clientWidth}`);
  }
  for (const b of root.querySelectorAll('.fn-btn')) { if (!vis(b)) continue; const r = b.getBoundingClientRect(), s = b.firstElementChild.getBoundingClientRect(); const dx = (s.left + s.right - r.left - r.right) / 2, dy = (s.top + s.bottom) / 2 - (r.top + r.height * 0.486); if (Math.abs(dx) > 1 || Math.abs(dy) > 1.6) bad.push(`ボタンの文字のずれ「${b.textContent}」 ${dx.toFixed(1)},${dy.toFixed(1)}`); if (s.width > r.width - 10) bad.push(`ボタンの文字が枠いっぱい「${b.textContent}」`); if (Math.min(r.width, r.height) < 32) bad.push(`ボタンが小さい「${b.textContent}」 ${r.height.toFixed(0)}px`); }
  return bad;
});
(async () => {
  const b = await chromium.launch(), ctx = await newPhoneContext(b), p = await ctx.newPage(), errors = [], issues = new Set();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${r.url()}`); });
  const look = async (name) => { if (seen.has(name)) return; for (const x of await audit(p)) issues.add(`${name}: ${x}`); await shot(p, name); };
  const tap = async (sel) => { const l = p.locator(sel).first(); await l.tap({ timeout: 2500 }); };
  const boxAt = (x, y) => p.evaluate(([x, y]) => { const r = document.querySelector('.fn-box').getBoundingClientRect(); return [r.left + (x / 1480) * r.width, r.top + (y / 720) * r.height]; }, [x, y]);
  try {
    await p.goto(process.env.FIN_URL || 'http://localhost:4173/FALSE-CROWN/');
    await p.getByText('開発者メニュー', { exact: true }).tap();
    await p.getByRole('button', { name: { all: '決勝（全体）', hb: 'ヒット＆ブロー', mon: 'モンスターの盤上戦', rush: '直感の早解き勝負' }[which], exact: true }).tap();
    const t00 = Date.now();
    for (let i = 0; i < 700 && !(await p.locator('.fin').count()); i++) {
      if (Date.now() - t00 > 200000) break;
      const bs = p.getByRole('button', { name: /^(次へ|説明を飛ばす|ルールを確認した|本番へ|スタート|始める|競技を始める|OK|閉じる|決勝へ|はじめる)$/ });
      let hit = false;
      for (let n = 0; n < await bs.count(); n++) { const x = bs.nth(n); if (await x.isVisible() && await x.isEnabled()) { if (i % 3 === 0 && no < 24) await shot(p, `intro${i}`); await x.tap({ timeout: 1500 }).catch(() => {}); hit = true; break; } }
      if (!hit) await p.touchscreen.tap(466, 200).catch(() => {});
      await p.waitForTimeout(260);
    }
    if (!(await p.locator('.fin').count())) { await shot(p, 'stuck', true); throw Error('競技の画面まで進めませんでした'); }
    const t0 = Date.now(); let last = '', n = 0; const when = {};
    while (Date.now() - t0 < LIMIT) {
      const st = await p.evaluate(() => { const s = window.__fcSlot?.state; if (!s) return null; const g = s.order[s.idx], u = s.sub; return { phase: s.phase, g, wins: s.wins, idx: s.idx, sp: u?.phase, serial: u?.serial, u: g === 'hb' ? { sent: !!(u?.phase === 'set' ? u.secret[0] : u?.guess?.[0]), k: u?.log.length, no: u?.no, h: u?.log.at(-1)?.r.map((x) => x.h).join('') } : g === 'mon' ? { set: u?.set, turn: u?.turn, ply: u?.ply, how: u?.how, ev: u?.ev && { k: u.ev.k, b: !!u.ev.battle, c: u.ev.battle?.crown.some(Boolean), goal: u.ev.goal } } : { kind: u?.puzzle?.kind, pos: u?.pos, q: u?.q, last: u?.last && { who: u.last.who, ok: u.last.ok } } }; });
      if (!st || st.phase === 'done') break;
      const key = `${st.phase}|${st.idx}|${st.serial}`;
      if (key !== last) { last = key; n = 0; }
      n++;
      const id = `${st.g}_${st.phase === 'play' ? st.sp : st.phase}`;
      if (st.phase !== 'play') {
        if (n % 4 === 1) await shot(p, `${id}_${st.idx}_${n}`);
        const go = p.locator('.fn-go');
        if (fast && n === 3) { await p.waitForTimeout(500); await p.touchscreen.tap(...(await boxAt(740, 690))); }
        if (await go.count() && await go.evaluate((e) => getComputedStyle(e).opacity === '1' && getComputedStyle(e).pointerEvents !== 'none')) { await look(`${id}_${st.idx}_end`); await go.tap().catch(() => {}); }
        await p.waitForTimeout(260); continue;
      }
      const skipIt = async () => { if (fast && n > 2) await p.touchscreen.tap(...(await boxAt(740, 708))); };
      if (st.g === 'hb') {
        if ((st.sp === 'set' || st.sp === 'guess') && !st.u.sent) {
          await p.waitForTimeout(260); await look(`${id}_a`); if (st.u.k === 2) await look(`${id}_log2`); if (st.u.k === 5) await look(`${id}_log5`); if (st.u.k === 8) await look(`${id}_log8`);
          const m = await p.evaluate(() => window.__fcHint()); if (!m?.d) continue;
          for (const d of m.d) await tap(`.hb-key[data-key="${d}"]`);
          await look(`${id}_filled`); await tap('.hb-ok');
        } else if (st.sp === 'reveal' || st.sp === 'setend') { if (!fast || !seen.has(`${id}_${st.u.h}_9`)) { if (n < 40 && (n % 3 === 0)) await shot(p, `${id}_${st.u.h}_${n}`); } else await skipIt(); if (fast && n > 20) await skipIt(); }
        else await look(`${id}_wait`);
      } else if (st.g === 'mon') {
        if (st.sp === 'pick' && !st.u.set[0]) {
          const m = await p.evaluate(() => window.__fcHint()); if (!m?.seats) continue;
          await p.waitForTimeout(300); await look(`${id}_a`);
          for (const s of m.seats) { await tap(`.mo-card[data-mon="${s.t}"]`); }
          await look(`${id}_five`);
          const c = m.seats.find((s) => s.crown).t; await tap(`.mo-card[data-mon="${c}"]`).catch(() => {});
          if (!(await p.locator('.mo-crownbtn:not([disabled])').count())) await tap(`.mo-card[data-mon="${c}"]`);
          await tap('.mo-crownbtn'); await look(`${id}_ready`); await tap('.mo-okbtn');
        } else if (st.sp === 'turn' && st.u.turn === 0) {
          if (n > 6) { issues.add(`手が出せない ${JSON.stringify(st.u)}`); await shot(p, 'mon_stuck', true); await p.evaluate(() => window.__fcAuto()); continue; }
          const m = await p.evaluate(() => { const h = window.__fcHint(); const s = window.__fcSlot.state.sub; if (h?.t !== 'move') return null; const a = s.pieces[0][h.i]; return { ...h, ax: a.x, ay: a.y }; }); if (!m) { await p.waitForTimeout(300); continue; }
          await look(`${id}_a`); if (st.u.ply > 16) await look(`${id}_mid`);
          const foot = (x, y) => p.evaluate(([x, y]) => { const s = document.querySelector('.mo-cells'); void s; const Q = [[274, 197], [1209, 197], [1365, 690], [115, 690]]; const u = (x + 0.5) / 7, v = (y + 0.55) / 5; const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = Q, dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3, D = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / D, h = (dx1 * dy3 - dx3 * dy1) / D, w = g * u + h * v + 1; return [((x1 - x0 + g * x1) * u + (x3 - x0 + h * x3) * v + x0) / w, ((y1 - y0 + g * y1) * u + (y3 - y0 + h * y3) * v + y0) / w]; }, [x, y]);
          { const r = await p.evaluate((i) => { const e = document.querySelector(`[data-piece="0${i}"] .mo-body`).getBoundingClientRect(); return [e.left + e.width / 2, e.top + e.height * 0.3]; }, m.i); await p.touchscreen.tap(...r); } await p.waitForTimeout(120); await look(`${id}_sel`);
          // 相手の駒がいるマスは、その駒の上の方を押す（足もとは、手前の自分の駒に隠れている事がある）
          const foe = await p.evaluate(([x, y]) => { const j = window.__fcSlot.state.sub.pieces[1].findIndex((q) => q.alive && q.x === x && q.y === y); if (j < 0) return null; const e = document.querySelector(`[data-piece="1${j}"] .mo-body`).getBoundingClientRect(); return [e.left + e.width / 2, e.top + e.height * 0.2]; }, [m.x, m.y]);
          await p.touchscreen.tap(...(foe ?? await boxAt(...(await foot(m.x, m.y))))); await p.waitForTimeout(150);
          if (await p.locator('.mo-pop.on').count()) { await look(`${id}_pop_${m.k}`); await tap(`.mo-do[data-k="${m.k}"]`); }
        } else if (st.sp === 'show' || st.sp === 'first') { const tag = `${id}_${st.u.ev?.k}${st.u.ev?.b ? '_b' : ''}${st.u.ev?.c ? '_crown' : ''}${st.u.ev?.goal || ''}${st.u.how || ''}`; if (n % 2 === 0 && n < 90 && (st.u.how || !seen.has(`${tag}_done`))) await shot(p, `${tag}_${n}`); else if (seen.has(`${tag}_done`)) await skipIt(); if (n === 24) seen.add(`${tag}_done`); if (st.sp === 'first' && n > 14) seen.add(`${tag}_done`); if (fast && n > 40) await skipIt(); }
      } else {
        if (st.sp === 'solve') {
          await p.waitForTimeout(200); await look(`${id}_${st.u.kind}`); if (st.u.q > 14) await look(`${id}_${st.u.kind}_hard`);
          if (process.env.FIN_WATCH) { await p.waitForTimeout(400); continue; }
          const think = fast ? 700 : 4000 + Math.random() * 5000;
          const m = await p.evaluate(() => window.__fcHint()); if (m?.t !== 'ans') continue;
          await p.waitForTimeout(think);
          if (Array.isArray(m.a)) {
            const pts = await p.evaluate((a) => a.map((c) => { const r = document.querySelector(`.ru-tile[data-c="${c}"]`)?.getBoundingClientRect(); return r && [r.left + r.width / 2, r.top + r.height / 2]; }), m.a);
            if (pts.some((x) => !x)) continue;
            await p.mouse.move(...pts[0]); await p.mouse.down(); for (const [i, q] of pts.entries()) { await p.mouse.move(...q, { steps: 2 }); if (i === 5) await look(`${id}_trace`); } await p.mouse.up();
          } else await p.locator(`.ru-board [data-a="${m.a}"]`).tap({ timeout: 1200 }).catch(() => {});
        } else { const tag = `${id}_${st.u.kind}_${st.u.last ? `${st.u.last.who}${st.u.last.ok ? 'o' : 'x'}` : ''}`; if (n < 60 && !seen.has(`${tag}_done`)) await shot(p, `${tag}_${n}`); else await skipIt(); if (n === 12) seen.add(`${tag}_done`); if (Math.abs(st.u.pos) === 5) await shot(p, `rush_last_${n}`); }
      }
      await p.waitForTimeout(110);
    }
    for (let i = 0; i < 24; i++) { await p.waitForTimeout(420); if (i % 3 === 0) await shot(p, `done_${i}`, true); }
    for (const x of await audit(p)) issues.add(`done: ${x}`);
    const r = await p.evaluate(() => { const s = window.__fcSlot.state; return { phase: s.phase, order: s.order, wins: s.wins, results: s.results }; });
    console.log(JSON.stringify(r), `${((Date.now() - t0) / 60000).toFixed(1)}分`, when);
    const off = await offscreen(p, '.fn-btn,.fn-chip,.fn-rules'); if (off.length) issues.add(`安全な範囲の外: ${off.join(' / ')}`);
    if (r.phase !== 'done') throw Error('最後まで進まない');
    await p.locator('.fn-go').tap(); await p.waitForTimeout(1500); await shot(p, 'after', true);
    if (await p.locator('.fin').count()) throw Error('結果へ進めない');
  } catch (e) { await shot(p, 'error', true); console.log('FAIL', e.message); process.exitCode = 1; } finally {
    if (errors.length) { console.log('エラー', [...new Set(errors)].slice(0, 12).join('\n')); process.exitCode = 1; }
    console.log(issues.size ? [...issues].join('\n') : '見た目の点検 OK');
    await b.close();
  }
})();
