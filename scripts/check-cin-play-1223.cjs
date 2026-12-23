// インサイトを最初から最後まで（3 つのお題）通しで動かし、出た台詞・知らせ・効果音・画面を記録する。人の試遊や実機の代わりではない。
// 時計を速めて（WARP 倍）進める。主人公は CPU と同じ考え方の手を出し、ときどき部屋を出て話す。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-play-1223.cjs [保存先]（SEED は無く、毎回ちがう試合になる）
const { chromium } = require('playwright');
const fs = require('fs');
const W = Number(process.env.WARP || 6);
const TAG = process.env.TAG || 'p';
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  await page.addInitScript((k) => {
    const st = window.setTimeout.bind(window), si = window.setInterval.bind(window), dn = Date.now.bind(Date), pn = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    const d0 = dn(), p0 = pn();
    window.setTimeout = (f, ms, ...a) => st(f, (ms || 0) / k, ...a);
    window.setInterval = (f, ms, ...a) => si(f, (ms || 0) / k, ...a);
    Date.now = () => d0 + (dn() - d0) * k;
    performance.now = () => p0 + (pn() - p0) * k;
    window.requestAnimationFrame = (f) => raf((t) => f(p0 + (t - p0) * k));
    window.__rec = []; window.__realSI = si;
  }, W);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  await page.evaluate(() => {
    const rec = window.__rec; const seen = new WeakSet(); const bub = {}; let logN = 0, phase = '';
    const at = () => { const s = window.__fcSlot?.state; return s ? `${s.phase}${s.show ? '*' : ''} Q${s.qi + 1}R${s.stage} ${Math.round((window.__fcSlot.stageLeft || 0) / 1000)}s` : '-'; };
    const add = (k, x) => rec.push(`${at()} | ${k} | ${x}`);
    const S = window.__fc?.Sound; if (S && S.se) { const o = S.se.bind(S); S.se = (n, ...a) => { add('SE', n); return o(n, ...a); }; }
    const text = (e) => (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
    window.__realSI(() => {
      const G = window.__fc?.G; if (!G?.state) return;
      for (const [id, a] of Object.entries(G.state.actors)) { const t = a.bubble ? (a.bubble.text ?? JSON.stringify(a.bubble)) : ''; if (t && bub[id] !== t) add(`泡 ${id}@${a.pos.room}${G.state.actors.hero.pos.room === a.pos.room ? '' : '（別室）'}`, t); bub[id] = t; }
      for (const e of document.querySelectorAll('#toasts > *, .cin-msg, .cnf-say, .cnf-note, .cnf-truth, .cnf-nx, .cnf-team, .cnf-res, .cin-pop, .dlg-text, .dlg-name, .modal')) { if (seen.has(e) && !e.matches('.dlg-text, .cnf-nx, .cnf-res, .cnf-team')) continue; const t = text(e); if (!t) continue; if (seen.has(e) && e.__t === t) continue; seen.add(e); e.__t = t; add(e.className.toString().split(' ').slice(0, 2).join('.') || e.id, t.slice(0, 160)); }
      const s = window.__fcSlot?.state; if (s?.phase && `${s.phase}${s.qi}${s.stage}` !== phase) { phase = `${s.phase}${s.qi}${s.stage}`; add('段', `${phase} pts=${JSON.stringify(s.pts)}`); }
    }, 60);
  });
  // 時計を速めているので、指の動きは待たずにボタンを直に押す
  const tapIf = (re) => page.evaluate((src) => { const r = new RegExp(src); const xs = [...document.querySelectorAll('button, [role=button]')].filter((e) => e.offsetParent !== null && !e.disabled && r.test((e.innerText || e.textContent || e.getAttribute('aria-label') || '').trim())); if (!xs.length) return false; xs[xs.length - 1].click(); return true; }, re.source).catch(() => false);
  const t0 = Date.now(); let last = ''; let n = 0; let ended = false; let chats = 0; let stuck = 0, stuckKey = '';
  while (Date.now() - t0 < Number(process.env.MAX || 540) * 1000) {
    await page.waitForTimeout(260);
    const v = await page.evaluate(() => { const s = window.__fcSlot; if (s?.id !== 'cin') return null; const S = s.state; const G = window.__fc.G; const x = S.team?.hero; return { ph: S.phase, qi: S.qi, stage: S.stage, left: s.stageLeft, show: !!S.show, tm: S.teams?.find((y) => y.id === x)?.status, room: G.state.actors.hero.pos.room, cnf: !!document.querySelector('.cnf'), seat: !!G.state.actors.hero.seat, dlg: !!document.querySelector('.dlg-box'), fin: S.phase === 'done' }; });
    if (!v) { if (last) { ended = true; break; } await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    const key = `${v.ph}${v.show ? '*' : ''}${v.qi}${v.stage}${v.cnf ? 'c' : ''}`;
    if (key !== last) { last = key; if (out) await page.screenshot({ path: `${out}/${TAG}_${String(++n).padStart(2, '0')}_${key.replace('*', 'x')}.jpg`, type: 'jpeg', quality: 70 }).catch(() => {}); }
    const sk = `${key}${Math.round(v.left / 1000)}`; if (sk === stuckKey) stuck++; else { stuck = 0; stuckKey = sk; }
    if (stuck === 60) { console.log('止まっている？', JSON.stringify(v)); if (out) await page.screenshot({ path: `${out}/${TAG}_stuck.jpg`, type: 'jpeg' }); }
    if (v.fin) { await page.waitForTimeout(2500); if (out) await page.screenshot({ path: `${out}/${TAG}_99_done.jpg`, type: 'jpeg', quality: 80 }); ended = true; break; }
    if (v.cnf) { if (stuck % 6 === 5) await tapIf(/^(賛成|次へ|休憩へ|結果へ|順位|点を分ける)/); continue; }
    if (v.ph === 'brief') { await tapIf(/^始める$/); continue; }
    if (await page.locator('.cin-pop').isVisible().catch(() => false)) { await page.evaluate(() => document.querySelector('.cin-pop')?.click()); continue; }
    if (v.dlg || stuck > 8) { if (!(await tapIf(/^(閉じる|×|やめる|また後で|何でもない|話を終える|次へ|OK)/))) await page.evaluate(() => document.querySelector('.dlg-box')?.click()); }
    await page.evaluate(({ v, r }) => {
      const { G, sim, talk } = window.__fc; const S = window.__fcSlot.state; const room = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[S.team.hero];
      if (v.ph === 'prep' && !S.team.hero) { window.__fcSubmit({ t: 'draw' }); return; }
      if (v.ph === 'answer') {
        const away = v.stage === 2 && v.left > 120000 && v.left < 170000;
        if (!away && v.room !== room) sim.placeIn(G.state, 'hero', room, { x: 6, y: 8 });
        if (away && v.room === room) { sim.standAll?.(G.state); G.state.actors.hero.seat = undefined; sim.placeIn(G.state, 'hero', 'main_arena', { x: 14, y: 12 }); }
      }
      if (v.ph !== 'reveal' && (v.ph !== 'break' || v.left < 60000)) { const m = r < 0.5 ? window.__fcHint?.() : null; if (m && !['stepout', 'hold'].includes(m.t)) window.__fcSubmit(m); }
    }, { v, r: Math.random() }).catch(() => {});
  }
  const rec = await page.evaluate(() => window.__rec);
  fs.writeFileSync(`${out || '/tmp'}/${TAG}_log.txt`, rec.join('\n'));
  console.log(ended ? '最後まで進んだ' : '途中で時間切れ', `${Math.round((Date.now() - t0) / 1000)}s`, '記録', rec.length, 'エラー', errs.length, errs.slice(0, 3).join(' | '));
  await b.close();
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
