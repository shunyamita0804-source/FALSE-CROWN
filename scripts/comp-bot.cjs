// クラウン・カンパニー（DAY5）を画面の上で勝手に遊ぶ手。確認用（check-resume.cjs など）で、本編には入らない。
//   await page.evaluate(compBot, 10)   数字は早回しの倍率。開き直すと消えるので、画面が開くたびに入れる（2 回入れても 1 つだけ動く）
// 押せる物を、人と同じように押す。会社の状態には触らない。仕事の盤は、盤が持っている答えの 8 割までを並べる。
module.exports.compBot = (rate) => {
  if (window.__compBot || !window.__comp) return;
  window.__compBot = true; window.__cbkRate = rate;
  const { U, WD, FR, JOB, BO, E8, RL, alive } = window.__comp;
  const vis = (s) => { const e = document.querySelector(s); return e && !e.hidden && getComputedStyle(e).display !== 'none' ? e : null; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)], choices = (e) => [...e.querySelectorAll('[data-v]')].filter((b) => !b.disabled && !b.dataset.why);
  // 出来事の遊び：台紙の座標（844×390）で指を置く・離す
  const touch = (type, x, y, el) => { const r = document.querySelector('#cp_st').getBoundingClientRect(), k = r.width / 844; (el ?? document.querySelector('#cp_big')).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: r.left + x * k, clientY: r.top + y * k, pointerId: 9 })); };
  const tap = () => { touch('pointerdown', 400, 200); touch('pointerup', 400, 200, window); };
  const hold = (S, start, stop) => { if (!S.hold && start) touch('pointerdown', 400, 200); if (S.hold && stop) touch('pointerup', 400, 200, window); };
  function eventPlay(e, S) {
    if (e.querySelector('.rope')) { if (S.tired || Math.random() < 0.1) tap(); }
    else if (e.querySelector('.st8')) {
      const d = [...e.querySelectorAll('.st8')].find((x) => x.style.opacity === '' || +x.style.opacity !== 0); if (!d) return;
      const x = parseFloat(d.style.left), y = parseFloat(d.style.top); touch('pointerdown', x - 30, y); for (let i = 0; i < 4; i++) touch('pointermove', x + (i % 2 ? -30 : 30), y, window); touch('pointerup', x, y, window);
    }
    else if (e.querySelector('.lane8')) { if (S.next != null && Math.abs(S.next - S.t) < 0.15) tap(); }
    else if (e.querySelector('.wg8')) hold(S, S.G > 0.3 && S.A > 0.3, S.A < 0.06);
    else if (e.querySelector('.bar9')) { if (S.go) tap(); }
    else if (e.querySelector('.nt8')) hold(S, !S.warn, S.warn);
    else if (S.t > 4) e.querySelector(`[data-i="${S.who}"]`)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 1, clientY: 1 }));
  }
  let working = false, wait = 0, bowed = false;
  async function job(e) {
    if (working) return;
    working = true;
    try {
      const b = JOB.bot, sol = b.m.sol, part = (a) => a.slice(0, Math.max(1, Math.round(a.length * 0.8)));
      if (sol.pos) b.set(sol.pos.map((p) => (Math.random() < 0.8 ? p : null))); else for (const i of part(sol.seq ?? sol.L)) await b.go(i);
      await new Promise((r) => setTimeout(r, 250)); e.querySelector('[data-f]')?.click();
    } finally { working = false; }
  }
  /** 自由時間：社長の列に並び、話し、気の向いた所へ寄ってから、会議を始める */
  function free(h, S, b) {
    const c = FR.cur; S.bt = (S.bt ?? 0) + 1;
    // 金庫は少しつかんだら離れる（ずっと押していると、そこから動かない）
    // 上納箱：まず自分の部署の箱へ納める。専務は3つ集めて、会議室の箱へ入れる
    const box = !S.paid ? RL.dep(U.g.people[0]) : !S.put && S.qd ? ['sales', 'dev', 'pr'].find((d) => !S.col[d]) ?? 'hub' : null;
    if (box) {
      if (b && ['pay', 'col', 'put'].includes(c?.id)) { if (c.id === 'col' && vis('#cp_act2') && Math.random() < 0.05) WD.press2(); else WD.press(); return; }
      const [r, x, y] = FR.BX[box]; if (!h.path) WD.go(h, r, x, y); return;
    }
    {
      WD.held = false;
      if (b && c && (c.id === 'end' ? S.qd || S.bt > 300 : c.id === 'safe' ? S.qd && Math.random() < 0.05 : Math.random() < 0.5)) { WD.press(); return; }
    }
    if (!S.pl || Math.random() < 0.02) S.pl = pick(['rest', 'desk', 'hub']);
    const want = S.zz ? 'bed' : !S.qd ? 'queue' : S.n <= 0 || S.bt > 200 ? 'end' : S.pl, me = U.g.people[0].role === 'pres';
    const to = { bed: ['pres', 420, 500], queue: me ? ['pres', 640, 352] : ['pres', 640, 560], rest: ['rest', 640, 480], hub: ['hub', 860, 590], end: ['hub', 640, 560] }[want] ?? FR.desk(pick(RL.on(U.g)));
    if (!(h.path || h.nap || h.sit) && (h.room !== to[0] || Math.hypot(h.x - to[1], h.y - to[2]) > 40)) WD.go(h, ...to);
  }
  async function act() {
    if (window.__cbkPause) return; // 画面を1つだけ撮る時に止める
    // 望む役があれば、受付で1回だけそれを選ぶ（check-comp-tap.cjs の ROLE）
    const seat = window.__cbkRole && document.querySelector(`.comp-root [data-v="${window.__cbkRole}"]`); if (seat) { window.__cbkRole = null; seat.click(); return; }
    let e = vis('#cp_modal'); if (e) { (choices(e).at(-1) ?? e.querySelector('.x'))?.click(); return; }
    e = vis('#cp_big'); if (e) {
      if (FR.rub) { FR.rub(140); return; }
      if (e.querySelector('.sn8')) { pick([...e.querySelectorAll('.it8:not(.go8)')].concat(Math.random() < 0.2 ? [e.querySelector('.cl8')] : []))?.click(); return; }
      if (E8.S) { eventPlay(e, E8.S); return; }
      const c = choices(e); if (c.length && e.querySelector('.gz')) { if (+(e.querySelector('u').dataset.v || 0) > 0.85) c[0].click(); } else (c.length ? pick(c) : e).click();
      return;
    }
    e = vis('#cp_cmd'); if (e) { pick(choices(e))?.click(); return; }
    e = vis('#cp_cast'); if (e && U.meeting) {
      const q = choices(document.querySelector('#cp_mp') ?? e), who = [...e.querySelectorAll('.p.pk')], env = e.querySelector('#cp_env:not(.op)');
      (env ?? (who.length && (!q.length || Math.random() < 0.6) ? pick(who) : q.length ? pick(q) : e)).click(); return;
    }
    e = vis('#cp_dlg'); if (e) { e.click(); return; }
    e = vis('#cp_nws'); if (e) { e.querySelector('[data-ok]').click(); return; }
    e = vis('#cp_pc'); if (e) { if (e.className === 'put') { const n = Math.floor(BO.bot.F / 3); BO.bot.put([n, n, 0, 0, 0, 0]); e.querySelector('[data-ok]').click(); } return; }
    e = vis('#cp_job'); if (e && JOB.bot) { await job(e); return; }
    const h = WD.hero, b = vis('#cp_act'); if (!h || !WD.tick || WD.lock) return;
    if (WD.room === 'recep') { if (b) WD.press(); else if (!h.path) WD.go(h, 'recep', 640, 440); return; }
    if (!U.g) return;
    if (b?.textContent.includes('頭を')) { if (!bowed) { bowed = true; WD.press(); setTimeout(() => { WD.held = false; }, 5000 / rate); } return; }
    bowed = false;
    if (FR.S?.on && WD.over) { free(h, FR.S, b); return; }
    if (b && !b.classList.contains('dim8')) { WD.press(); return; }
    if (WD.aim && !h.path && --wait < 0) {
      wait = 6; const a = WD.aim, d = WD.RM[a.room].d.find((q) => Math.abs((q[0] + q[2]) / 2 - a.x) < 120 && Math.abs((q[1] + q[3]) / 2 - a.y) < 130);
      if (d) WD.go(h, d[4], d[5], d[6]); else WD.go(h, a.room, a.x, a.y + 10);
    }
  }
  const id = setInterval(() => { if (!alive() || !document.querySelector('.comp-root')) { clearInterval(id); window.__compBot = false; } else void act().catch((x) => console.error('comp-bot', x.stack)); }, 40);
};
