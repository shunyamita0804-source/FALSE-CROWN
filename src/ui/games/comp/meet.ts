import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { $, AU, FX, M8, TB, U, WD, art, later, line, roleName, short } from './ctx';

/** 毎月の定例会と、四半期の役員会議。1つの画面に、伝える事は1つだけ */
export function initMeet(): void {
  const { se } = U,
    R = RL.rand,
    ri = Math.round,
    L8 = (p: any, k: any, x?: any) => line(p, '8' + k, x);
  const board = (t: any, b: any, ms = 9000) => U.big(`<div class="bd2 m8"><h2>${t}</h2>${b}</div>`, ms),
    nm = (p: any) => (p.i ? p.name : tt('comp.meet.1'));
  // 画面の中のボタンを選んでもらう
  const ask = (M8.ask = (t: any, b: any) =>
    new Promise((ok: any) => {
      const e = $('#big');
      e.innerHTML = `<div class="bd2 m8 ask"><h2>${t}</h2>${b}</div>`;
      e.hidden = false;
      const f = (x: any) => {
        const q = x.target.closest('[data-v]');
        if (!q || q.disabled) return;
        se('sel');
        e.removeEventListener('click', f);
        e.hidden = true;
        ok(q.dataset.v);
      };
      e.addEventListener('click', f);
    }));
  const room = (n: any) => {
      WD.show = false;
      U.bg(n);
      $('#bg').hidden = false;
    },
    say = (p: any, k: any, ex: any, x?: any) => (p.i ? U.say(p, L8(p, k, x), ex) : Promise.resolve());
  const some = (L: any, n: any) => RL.shuf(L.slice()).slice(0, n);

  async function bust(_g: any, x: any, b: any, by: any) {
    se('warn');
    const e = $('#big');
    e.innerHTML = `<div class="spill">${Array.from({ length: 26 }, (_: any, i: any) => `<i style="left:${50 + (R() - 0.5) * 60}%;animation-delay:${i * 0.03}s;--x:${(R() - 0.5) * 420}px"></i>`).join('')}<img src="${U.pic(x, 'pale')}" alt=""><p><small>${by ? nm(by) + tt('comp.meet.3') : ''}</small>${tt('comp.meet.4', { name: nm(x), b })}</p></div>`;
    for (let i = 0; i < 5; i++) later(() => se('coin', 0.6), i * 130);
    await U.big(e.innerHTML, 3200);
    if (x.i) await say(x, 'ac', 'pale');
    else await U.say(null, tt('comp.meet.5'));
    U.log(tt('comp.meet.6', { name: nm(x), b }), tt('comp.meet.7'));
  }

  M8.bust = bust;

  // ---- 役員会議：役員だけが卓を囲む。社員は扉の外 ----
  const T = TB,
    sit = (g: any, more: any = []) => {
      const L = M8.seats(g).filter((p: any) => RL.off(g).includes(p) || more.includes(p));
      T.open(L, { bg: 'r_meet', steps: [tt('comp.meet.8'), tt('comp.meet.9'), tt('comp.meet.10'), tt('comp.meet.11')] });
    };
  // はい・いいえ：卓が開いていれば、卓の上で聞く
  const yn = async (p: any, t: any, n: any, y: any) => {
    const v = await T.ask(t, T.act('n', tt('comp.meet.12'), n[0], n[1] || '') + T.act('y', tt('comp.meet.13'), y[0], y[1] || ''), p);
    return v === 'y';
  };
  const votes = async (g: any, t: any, V: any, yes: any, no: any, ok: any, note: any, shut: any) => {
    const K = Object.keys(V).map((i: any) => g.people[i]);
    if (!shut && T.list().length) {
      T.step(tt('comp.meet.11'));
      T.clear();
      T.wait(t + tt('comp.meet.14'));
      for (const o of K) {
        await U.sleep(760);
        T.badge(o, [V[o.i] ? yes : no, V[o.i] ? 'vy' : 'vn'], 1);
        T.mood(o, V[o.i] ? (o.i ? 'wary' : 'normal') : 'normal');
      }
      await U.sleep(400);
      se(ok ? 'bell' : 'ng', 0.6);
      await T.say(null, note + tt('comp.meet.15'));
      T.clear();
      return;
    }
    se('chip');
    const p = board(
      t,
      `<div class="vt8">${K.map((o: any, i: any) => `<figure style="--d:${0.5 + i * 0.55}s">${shut && o.i ? `<img src="${art('p_env')}" class="q" alt="">` : U.face(o)}<figcaption>${shut && o.i ? tt('comp.meet.16') : nm(o)}<small>${shut ? '' : short(o)}</small></figcaption><b class="${V[o.i] ? 'y' : 'n'}">${V[o.i] ? yes : no}</b></figure>`).join('')}</div><p class="nb late" style="--d:${0.9 + K.length * 0.55}s">${note}</p>`,
      11000,
    );
    K.forEach((_: any, i: any) => later(() => se('vote', 0.6), (500 + i * 550)));
    await p;
    se(ok ? 'bell' : 'ng', 0.6);
  };
  const change = async (g: any, up: any) => {
    const L = up.filter((u: any) => u.from !== u.to);
    if (!L.length) return;
    se('jingle', 0.5);
    await board(
      tt('comp.meet.17'),
      `<div class="mv8">${L.map((u: any) => {
        const p = g.people[u.i];
        return `<div class="${u.i ? '' : 'me'}">${U.face(p)}<strong>${nm(p)}</strong><span>${u.from ? roleName(u.from) : tt('comp.meet.18')}</span><i>→</i><b>${roleName(u.to)}</b></div>`;
      }).join('')}</div>`,
      7000,
    );
  };
  M8.board = async (g: any) => {
    const me = g.people[0],
      isOff = () => RL.off(g).includes(me);
    let pr = RL.pres(g);
    U.clk(tt('comp.meet.19'));
    AU.bgm('watch', 0.4);
    if (isOff()) sit(g);
    else {
      T.close();
      room('r_rules');
    }
    se('bell');
    if (isOff()) await U.big(`<small>${tt('comp.meet.20', { v: RL.MON[g.k] })}</small>${tt('comp.meet.19')}<small>${tt('comp.meet.21')}</small>`, 2800);
    else await U.big(`<small>${tt('comp.meet.20', { v: RL.MON[g.k] })}</small>${tt('comp.meet.19')}<small>${me.role ? tt('comp.meet.22') : tt('comp.meet.23')}</small>`, 3200);
    // 社長を下ろす動き
    const sn = RL.sen(g);
    g.ev.forEach((e: any) => {
      if (e.who === pr.i && me === sn) g.weak = (g.weak || 0) + 1;
    });
    let out: any = null;
    const both = me !== pr && RL.bothWant(g);
    if (both) {
      se('warn');
      const H = RL.on(g).filter((x: any) => RL.head(x) && x.i);
      await U.big(`<small>${tt('comp.meet.24')}</small>${tt('comp.meet.25')}`, 3200);
      await say(H[0], 'fa', 'anger');
      out = RL.drop(g, true);
    } else {
      let go = sn && sn.i && RL.coupWant(g),
        mine = false;
      if (g.split) {
        g.split = 0;
        if (isOff()) await U.say(null, tt('comp.meet.26'));
      }
      if (me === sn && me !== pr) {
        const n = g.ev.filter((e: any) => e.who === pr.i).length;
        T.step(tt('comp.meet.8'));
        mine = go = await yn(pr, tt('comp.meet.27', { n }), [tt('comp.meet.28'), tt('comp.meet.29')], [tt('comp.meet.30'), tt('comp.meet.31')]);
      }
      if (go) {
        se('warn');
        if (mine) await U.big(`<small>${tt('comp.meet.32')}</small>${tt('comp.meet.33')}`, 2600);
        else await say(sn, 'cp', 'anger');
        let v = true;
        if (isOff() && me !== sn && me !== pr) v = await yn(pr, tt('comp.meet.34', { name: pr.name }), [tt('comp.meet.35'), tt('comp.meet.36')], [tt('comp.meet.8'), tt('comp.meet.37')]);
        const c = RL.coupVotes(g, v);
        await votes(g, tt('comp.meet.38'), c.V, tt('comp.meet.39'), tt('comp.meet.40'), c.ok, c.ok ? tt('comp.meet.41') : tt('comp.meet.42'), !isOff());
        if (c.ok) out = RL.drop(g);
        else {
          RL.coupFail(g);
          if (me === pr) {
            await say(sn, 'gu', 'pale');
            U.toast(tt('comp.meet.43'));
          } else if (pr.i) await U.big(`<div class="rep"><img src="${U.pic(pr, 'smirk')}" alt=""><div>${tt('comp.meet.44')}<small>${tt('comp.meet.45', { name: pr.name })}</small></div></div>`, 3000);
          if (mine && pr.i) {
            me.t = Math.max(3, me.t - 16);
          }
        }
      }
    }
    if (out) {
      T.close();
      await fall(g, out);
      if (isOff()) sit(g);
      else room('r_rules');
    }
    pr = RL.pres(g);
    // 指名 → 弁明 → 多数決
    let c: any,
      boss = me === pr;
    if (isOff()) {
      T.step(tt('comp.meet.9'));
      T.clear();
    }
    if (boss) {
      const L = RL.cands(g);
      const v = await ask(
        tt('comp.meet.46'),
        `<div class="pk8">${L.map((x: any) => {
          const n = x.a.filter((z: any) => z != null).slice(-3),
            a = n.length ? ri((n.reduce((s: any, z: any) => s + z, 0) / n.length) * 100) : null;
          return `<button data-v="${x.i}">${U.face(x)}<strong>${nm(x)}</strong><small>${short(x)}</small><em>${a == null ? tt('comp.meet.47') : tt('comp.meet.48', { a })}</em>${x.caught ? `<u>${tt('comp.meet.7')}</u>` : ''}${x.known8 != null ? `<u class="v">${tt('comp.meet.49')}</u>` : ''}</button>`;
        }).join('')}</div><p class="nb">${tt('comp.meet.50')}</p>`,
      );
      c = g.people[+(v as string)];
    } else c = RL.nominate(g);
    if (isOff() && !T.has(c)) {
      sit(g, [c]);
      T.step(tt('comp.meet.9'));
      if (!boss) await T.say(null, tt('comp.meet.51', { name: nm(c) }));
    }
    if (!boss) {
      if (T.has(pr)) await say(pr, 'nm', 'smirk', c);
      else await U.big(`<small>${tt('comp.meet.52', { name: pr.name })}</small>${tt('comp.meet.53', { v: L8(pr, 'nm', c) })}`, 3600);
    }
    const defend = async (x: any) => {
      if (T.has(x)) T.step(tt('comp.meet.10'));
      if (x !== me) {
        if (isOff()) await say(x, 'pl', 'sad');
        return 0;
      }
      return beg(pr);
    };
    const vote = async (x: any) =>
      !isOff() || x === me || boss
        ? boss
        : await yn(x, tt('comp.meet.54', { name: nm(x), name2: pr.name }), [tt('comp.meet.55'), tt('comp.meet.56')], [tt('comp.meet.57'), tt('comp.meet.58', { name: nm(x) })]);
    let pl: any = await defend(c),
      hv = await vote(c),
      v = RL.fireVotes(g, c, hv, pl);
    if (isOff()) {
      const Y = RL.off(g).filter((o: any) => o.i && o !== pr && o !== c),
        a = Y.find((o: any) => v.V[o.i]),
        b = Y.find((o: any) => !v.V[o.i]);
      if (a) await say(a, 'fy', 'wary');
      if (b) await say(b, 'fn', 'normal');
    }
    await votes(g, tt('comp.meet.59', { name: nm(c) }), v.V, tt('comp.meet.60'), tt('comp.meet.61'), v.ok, v.ok ? tt('comp.meet.62', { name: nm(c) }) : tt('comp.meet.63'), !isOff());
    if (pr.i && isOff() && me !== c && !hv && v.ok) {
      me.t = Math.max(3, me.t - 5);
    }
    if (!v.ok) {
      g.S -= 8;
      if (me === c) await U.say(null, tt('comp.meet.64'));
      const d = RL.second(g, c);
      if (d) {
        c = d;
        if (boss) {
          await U.big(`<small>${tt('comp.meet.65')}</small>${nm(c)}<small>${tt('comp.meet.66')}</small>`, 3000);
        } else {
          await U.big(`<small>${tt('comp.meet.67')}</small>${nm(c)}`, 3000);
          if (c === me) {
            const p2: any = await beg(pr);
            if (p2 > 9) {
              const z = RL.cands(g)
                .filter((x: any) => x !== me && x !== d)
                .sort((a: any, b: any) => a.t - b.t)[0];
              if (z) {
                c = z;
                await U.big(`<small>${tt('comp.meet.68')}</small>${tt('comp.meet.69', { name: nm(c) })}`, 3000);
              }
            }
          }
        }
      }
    }
    const was = c.role,
      f = RL.fire(g, c);
    T.close();
    room('r_out');
    await box(g, c, f.b);
    room('r_rules');
    U.log(tt('comp.meet.70', { name: nm(c), was: roleName(was) }), tt('comp.meet.71'));
    await change(g, f.up);
    if (g.k < 11) {
      const b = RL.rehire(g, g.beg || 0);
      if (b) {
        se('win');
        await U.big(
          `<div class="rep"><img src="${U.pic(b, b.i ? 'smirk' : 'smile')}" alt=""><div><small>${tt('comp.meet.72')}</small>${nm(b)}<small>${tt('comp.meet.73', { role: roleName(b.role) })}</small></div></div>`,
          3000,
        );
        if (b.i) await say(b, 're', 'smirk');
      }
    }
    const mb = $('#mb').getBoundingClientRect(),
      n = me.role ? RL.keep(g) : (RL.keep(g), 0);
    if (n > 0) {
      se('win');
      await U.big(`<small>${tt('comp.meet.74')}</small>${tt('comp.meet.75', { n })}<small>${tt('comp.meet.76')}</small>`, 3600);
      U.log(tt('comp.meet.77', { n }), tt('comp.meet.7'));
    }
    if (n > 0 && mb.width) {
      // 隠し金の札から、手持ちへ移る
      const q = U.pt({ clientX: mb.left + mb.width / 2, clientY: mb.bottom });
      U.from(q.x, q.y + 30);
    }
    U.top();
    if (n > 0) await U.sleep(1300);
  };
  // 社長が落ちる：全員が手のひらを返す
  async function fall(g: any, o: any) {
    const p = g.people[o.p],
      me = g.people[0],
      np = RL.pres(g);
    room('r_meet');
    se('over');
    AU.bgm('lose', 0.4);
    U.log(tt('comp.meet.78', { name: nm(p), name2: nm(np) }), roleName('pres'));
    await U.big(
      `<div class="fall"><img src="${U.pic(p, 'pale')}" alt=""><p><small>${tt('comp.meet.80')}</small>${tt('comp.meet.81', { name: nm(p) })}<small>${g.spill ? tt('comp.meet.79', { spill: g.spill }) : ''}</small></p></div>`,
      4200,
    );
    for (const x of some(
      RL.on(g).filter((x: any) => x.i && x !== p && x !== np),
      3,
    ))
      await say(x, 'fa', 'smirk');
    g.dogI = null;
    AU.bgm('win', 0.4);
    await FX.CEO(g);
    if (!np.i) await U.say(null, tt('comp.meet.82'));
    await change(g, o.up);
    if (me !== np && g.thank && me.t > 80) await U.big(`<small>${tt('comp.meet.83')}</small>${tt('comp.meet.84')}<small>${tt('comp.meet.85', { thank: g.thank })}</small>`, 3200);
    g.thank = 0;
    AU.bgm('watch', 0.4);
  }
  // クビ：段ボール箱を抱えて出て行く。隠し金がこぼれる
  async function box(g: any, x: any, b: any) {
    se('shut', 0.9);
    await U.big(
      `<div class="fire8"><div class="wk"><img src="${U.pic(x, x.i ? 'sad' : 'pale')}" alt=""><img class="bx" src="${art('p_carton')}" alt=""></div>${b ? Array.from({ length: 14 }, (_: any, i: any) => `<i class="cn" style="left:${22 + i * 4.4}%;animation-delay:${0.5 + i * 0.1}s"></i>`).join('') : ''}<p>${tt('comp.meet.88', { name: nm(x) })}<small>${b ? tt('comp.meet.86', { b }) : tt('comp.meet.87')}</small></p></div>`,
      4600,
    );
    if (x.i) await say(x, 'fi', 'anger');
    if (!x.i) {
      g.dogI = g.dogI === 0 ? null : g.dogI;
    }
    if (g.dogI === x.i) g.dogI = null;
  }
  // 土下座：額が床につく瞬間で止める
  const beg = (_pr: any, o: any = {}) =>
    new Promise((ok: any) => {
      const e = $('#big'),
        g = U.g;
      let t = 0,
        st = false;
      e.innerHTML = `<div class="bd2 m8"><h2>${o.t || tt('comp.meet.89')}</h2><div class="dgz"><img src="${U.pic(g.people[0], 'pale')}" alt=""><div class="gz"><i></i><u></u></div></div><p class="nb">${tt('comp.meet.91', { v: o.s || tt('comp.meet.90') })}</p><button class="bigb" data-v="go">${tt('comp.meet.92')}</button></div>`;
      e.hidden = false;
      const u = e.querySelector('u'),
        im = e.querySelector('.dgz img');
      const off = U.loop((d: any) => {
        if (st) return false;
        t += d;
        const v = (1 - Math.cos(t * 3.1)) / 2;
        u.style.left = v * 100 + '%';
        im.style.transform = `rotate(${v * 62}deg) translateY(${v * 26}px)`;
        u.dataset.v = v;
        if (t > 9) fin();
      });
      const fin = () => {
        if (st) return;
        st = true;
        off();
        e.onclick = null;
        const v = +u.dataset.v || 0,
          n = v > 0.93 ? 12 : v > 0.8 ? 7 : v > 0.5 ? 3 : 0;
        se(n > 9 ? 'shut' : n > 5 ? 'ok' : 'ng', 0.9);
        e.querySelector('.nb').textContent = n > 9 ? tt('comp.meet.93') : n > 5 ? tt('comp.meet.94') : n ? tt('comp.meet.95') : tt('comp.meet.96');
        M8.beg = n;
        later(() => {
          e.hidden = true;
          ok(n);
        }, 1500);
      };
      e.onclick = (x: any) => {
        if (x.target.closest('[data-v]')) fin();
      };
    });
  M8.begg = beg;
  M8.fall = fall;
  M8.change = change;
  M8.votes = votes;
}
