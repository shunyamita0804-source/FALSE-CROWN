import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { $, BO, FX, LINES, OF, U, WD, depName, line } from './ctx';

/** 社長室の列で、自分の番の続きに起きる場面。全員が部屋に立ったまま、アップ絵と台詞で進む。毎月1つ、同じ物は続けて出ない */
export function initOffice(): void {
  const { se } = U,
    R = RL.rand,
    ri = Math.round,
    pick = RL.pick,
    cl = RL.cl,
    sea = (g: any) => RL.P.sea[RL.q(g)];
  const L0 = (p: any, k: any, x?: any) => line(p, '0' + k, x),
    L9 = (p: any, k: any, x?: any) => line(p, '9' + k, x),
    L8 = (p: any, k: any) => LINES[p.id]['8' + k];
  const tr = (_g: any, x: any, d: any) => {
      x.t = cl(x.t + d, 3, 97);
    },
    rel = (x: any, y: any, d: any) => {
      if (x.i) x.rel[y.i] = cl((x.rel[y.i] || 0) + d, 0, 1);
    };
  const mark = (a: any, r: any) => {
    if (a) WD.pop(a.x, a.y - 150, [tt('comp.stage.no9'), '♥', '♥♥'][r], r ? '#ff9ab0' : '#cfd6f3', 42);
    se(['ng', 'tick', 'ok'][r], 0.6);
  };
  // 場面の人を、扉から歩いて入れる
  const walk = (a: any, x: any, y: any, d = 1) => {
    WD.halt(a);
    a.busy = 1;
    if (a.room !== 'pres') {
      a.room = 'pres';
      a.x = 640;
      a.y = 640;
      se('door', 0.4);
    }
    return Promise.race([WD.go(a, 'pres', x, y), U.sleep(3600)]).then(() => {
      a.dir = d;
    });
  };
  // 好みの飲み物と服（台詞と同じ所に、人ごとに書いてある）
  const cup = (id: string) => LINES[id].cup,
    CUP = [tt('comp.office.11'), tt('comp.office.12'), tt('comp.office.13'), tt('comp.office.14'), tt('comp.office.15')];

  const S = (OF.S = {
    // しかられている人がいる
    scold: {
      side: 1,
      ok: (g: any) => RL.on(g).filter((x: any) => x.i && x.role !== 'pres').length > 2,
      run: async (g: any, c: any) => {
        const pr = c.pr,
          me = g.people[0],
          x =
            RL.on(g)
              .filter((z: any) => z.i && z !== pr && RL.dep(z))
              .sort((a: any, b: any) => (a.a[g.k] ?? 0.5) - (b.a[g.k] ?? 0.5))[0] || pick(RL.on(g).filter((z: any) => z.i && z !== pr)),
          a = c.ac(x);
        await U.say(null, tt('comp.office.in1', { name: x.name }));
        await walk(a, 640, 396);
        a.bow = 0.7;
        await U.say(pr, L0(pr, 's0', x), 'anger');
        await U.say(x, L9(x, 'tired'), 'sad');
        await U.say(pr, L0(pr, 's1', x), 'wary');
        const v = await FX.TK(x, tt('comp.office.27'), 'pale', [
          ['d', tt('comp.office.28'), tt('comp.office.29')],
          ['j', tt('comp.office.30'), tt('comp.office.31')],
          ['k', tt('comp.office.32'), ''],
        ]);
        if (v === 'd') {
          rel(x, me, 0.15);
          const ok = pr.warm > 0.55 || me.t > 62;
          c.fav(ok ? 1 : -2.5);
          await U.say(me, tt('comp.office.33'), 'normal');
          await U.say(pr, ok ? L9(pr, 'm0') : L0(pr, 's2', x), ok ? 'normal' : 'wary');
          mark(c.h, ok ? 1 : 0);
          await U.say(x, L9(x, 'tk'), 'smile');
        } else if (v === 'j') {
          rel(x, me, -0.16);
          c.fav(2.5);
          await U.say(me, tt('comp.office.34'), 'smirk');
          await U.say(pr, L9(pr, 'g1'), 'smirk');
          mark(c.h, 1);
          await U.say(x, L9(x, 'wb'), 'wary');
        } else {
          rel(x, me, -0.03);
          await U.say(null, tt('comp.office.35'));
        }
        a.bow = 0;
      },
    },
    // 飲み物。2回目からは「いつもの」としか言わない
    drink: {
      ok: () => 1,
      run: async (_g: any, c: any) => {
        const pr = c.pr,
          n = (pr.cup8 = (pr.cup8 || 0) + 1);
        await U.say(pr, L0(pr, n > 1 ? 'c0' : 'c'), 'normal');
        const O = RL.shuf([cup(pr.id), ...RL.shuf(CUP.slice()).slice(0, 2)]),
          v = await FX.TK(
            pr,
            tt('comp.office.37'),
            'think',
            O.map((k: any) => [k, k]),
          );
        se('ok', 0.4);
        const ok = v === cup(pr.id);
        c.fav(ok ? 2.5 : -2);
        await U.say(pr, L0(pr, ok ? 'c1' : 'c2'), ok ? 'smile' : 'wary');
        mark(c.h, ok ? 2 : 0);
      },
    },
    wear: {
      ok: () => 1,
      run: async (_g: any, c: any) => {
        const pr = c.pr;
        await U.say(pr, L0(pr, 'w0'), 'think');
        const o = pick(Object.keys(RL.WHO).filter((i: any) => i !== pr.id && LINES[i]?.wear)),
          O = RL.shuf([pr.id, o]),
          v = await FX.TK(pr, tt('comp.office.38'), 'normal', [...O.map((i: any) => [i, LINES[i].wear]), ['n', tt('comp.office.39'), tt('comp.office.40')]]),
          r = v === pr.id ? 2 : v === 'n' ? (pr.read > 0.6 ? 0 : 1) : 0;
        c.fav([-2, 1, 3][r]);
        await U.say(pr, r === 2 ? L0(pr, 'w1') : r ? L9(pr, 'm0') : L0(pr, 'w2'), ['wary', 'normal', 'smile'][r]);
        mark(c.h, r);
      },
    },
    // 2人の言い争い。社長は、好きな方の味方をする
    quarrel: {
      side: 1,
      ok: (g: any) => RL.on(g).length > 4,
      run: async (g: any, c: any) => {
        const pr = c.pr,
          me = g.people[0],
          C = RL.shuf(RL.on(g).filter((x: any) => x.i && x !== pr)),
          a = C.sort((p: any, q: any) => q.amb - p.amb)[0],
          b = C.slice(1).sort((p: any, q: any) => (p.rel[a.i] || 0) - (q.rel[a.i] || 0))[0],
          A = c.ac(a),
          B = c.ac(b);
        await U.say(null, tt('comp.office.in2', { name: a.name, name2: b.name }));
        await Promise.all([walk(A, 580, 396, 3), walk(B, 704, 396, 2)]);
        await U.say(a, L9(a, 'tell', b), 'anger');
        await U.say(b, line(b, 'df', a), 'anger');
        if (pr !== me) await U.say(pr, L0(pr, 'p0'), 'wary');
        if (pr === me) {
          const v = await FX.TK(a, tt('comp.office.41', { name: b.name }), 'anger', [
            ['a', tt('comp.office.42', { name: a.name })],
            ['b', tt('comp.office.42', { name: b.name })],
            ['s', tt('comp.office.43')],
          ]);
          if (v === 's') {
            tr(g, a, -2);
            tr(g, b, -2);
            g.S += 1;
            await U.say(me, tt('comp.office.44'), 'normal');
            await U.say(a, L9(a, 'wb'), 'wary');
          } else {
            const w = v === 'a' ? a : b,
              l = v === 'a' ? b : a;
            tr(g, w, 6);
            tr(g, l, -7);
            rel(l, me, -0.08);
            rel(w, me, 0.06);
            await U.say(w, L9(w, 'wg'), 'smile');
            await U.say(l, L9(l, 'wb'), l.sch > 0.55 ? 'smirk' : 'anger');
            if (l.sch > 0.55) await U.say(null, tt('comp.office.45', { name: l.name }));
          }
        } else {
          const v = await FX.TK(pr, tt('comp.office.46'), 'think', [
              ['a', tt('comp.office.47', { name: a.name })],
              ['b', tt('comp.office.47', { name: b.name })],
              ['n', tt('comp.office.48')],
            ]),
            w = a.t + R() * 14 > b.t + R() * 14 ? a : b,
            l = w === a ? b : a;
          tr(g, w, 3);
          tr(g, l, -3);
          if (v !== 'n') {
            const y = v === 'a' ? a : b,
              n = v === 'a' ? b : a;
            rel(y, me, 0.12);
            rel(n, me, -0.12);
            c.fav(y === w ? 2.5 : -1.5);
          }
          await U.say(pr, L0(pr, 'p1', w), 'smirk');
          await U.say(l, L9(l, 'wb'), 'anger');
          if (v !== 'n') mark(c.h, (v === 'a') === (w === a) ? 1 : 0);
        }
      },
    },
    // 新聞の相談：当てると、来月の投資がよくなる
    paper: {
      ok: (g: any) => g.k < 11,
      run: async (g: any, c: any) => {
        const pr = c.pr,
          w = BO.world(RL.tier(g)),
          at = (i: any) => w.A.find((a: any) => BO.N[w.S[i]] && [...BO.N[w.S[i]].u, ...BO.N[w.S[i]].d, ...BO.N[w.S[i]].x].some((n: any) => n[0] === a.h)),
          up = RL.shuf([0, 1, 2, 3, 4, 5].filter((i: any) => w.k[i] > 0))[0],
          dn = RL.shuf([0, 1, 2, 3, 4, 5].filter((i: any) => w.k[i] <= 0)).slice(0, 2),
          O = RL.shuf([up, ...dn]);
        await U.say(pr, L0(pr, 'n'), 'think');
        const v = await OF.paper(O.map((i: any) => at(i))),
          ok = O[v] === up;
        g.tip = ok ? 0.16 : -0.14;
        c.fav(ok ? 2.5 : -1);
        await U.say(pr, ok ? L9(pr, 'm0') : L0(pr, 'n1'), 'normal');
        se(ok ? 'ok' : 'tick', 0.5);
        await U.say(null, tt('comp.office.50', { v: w.S[O[v]] }));
        U.log(tt('comp.office.51', { v: w.S[O[v]] }), tt('comp.office.52'));
      },
    },
    // 予算のお願い：自分の部署のレベル
    budget: {
      ok: (g: any, me: any) => RL.dep(me) && g.k % 3 > 0,
      run: async (g: any, c: any) => {
        const pr = c.pr,
          me = g.people[0],
          d = RL.dep(me)!,
          a = me.a[g.k] ?? 0.5;
        const v0 = await FX.TK(pr, L0(pr, 'b0'), 'normal', [
          ['w', tt('comp.office.53', { d: depName(d) }), tt('comp.office.54', { v: ri(a * 100) })],
          ['p', tt('comp.office.55'), tt('comp.office.56')],
          ['n', tt('comp.office.57')],
        ]);
        if (v0 === 'n') {
          await U.say(pr, L9(pr, 'm0'), 'normal');
          return;
        }
        const ok = R() < (v0 === 'w' ? cl((a - 0.45) * 1.6, 0.05, 0.85) * cl(RL.type(g).work, 0.6, 1.4) : cl(0.2 + pr.greed * 0.4 + pr.amb * 0.25 - pr.read * 0.2, 0.1, 0.8)) + (me.t - 50) / 160;
        await U.say(pr, L0(pr, ok ? 'b1' : 'b2'), ok ? 'smile' : 'wary');
        mark(c.h, ok ? 2 : 0);
        if (ok) {
          g.plead[d] = (g.plead[d] || 0) + 0.6;
          c.fav(1);
          U.toast(tt('comp.office.58', { d: depName(d) }), 2400);
        } else c.fav(-1.5);
        U.log(tt('comp.office.61', { d: depName(d), v: ok ? tt('comp.office.59') : tt('comp.office.60') }), tt('comp.office.62'));
      },
    },
    // 社長が寝ている
    nap: {
      ok: (g: any) => RL.type(g).nap > 0.2,
      pre: (c: any) => {
        const P = c.P0;
        P.sit = 0;
        P.nap = 1;
        P.x = 236;
        P.y = 520;
        P.zy = 521;
      },
      run: async (g: any, c: any) => {
        const pr = c.pr,
          me = g.people[0],
          P = c.P0;
        await Promise.race([WD.go(c.h, 'pres', 420, 500), U.sleep(3000)]);
        c.h.dir = 2;
        await U.say(null, tt('comp.office.63'));
        const v = await FX.TK(pr, tt('comp.office.64'), 'smile', [
          ['b', tt('comp.office.65')],
          ['w', tt('comp.office.66'), tt('comp.office.67')],
          ['l', tt('comp.office.68'), tt('comp.office.69')],
        ]);
        if (v === 'b') {
          c.fav(1.5);
          se('paper', 0.5);
          await U.say(pr, tt('comp.office.70'), 'smile');
          mark(c.h, 1);
        } else if (v === 'w') {
          const ok = RL.type(g).work > 1.2 || pr.honest > 0.85;
          c.fav(ok ? 3 : -2.5);
          await U.say(pr, L0(pr, 'z'), ok ? 'surprise' : 'anger');
          mark(c.h, ok ? 2 : 0);
          if (g.lazy) g.lazy = 0;
        } else {
          await Promise.race([WD.go(c.h, 'pres', 1010, 420), U.sleep(3200)]);
          se('latch', 0.6);
          if (R() < 0.3 + pr.sus * 0.2) {
            WD.seat(P);
            await U.say(pr, L0(pr, 'z'), 'anger');
            await U.say(me, tt('comp.office.71'), 'pale');
            c.fav(-7);
            mark(c.h, 0);
          } else if (pr.bag > 0) await c.got(pr.i, 'steal', tt('comp.office.73'));
          else await U.say(null, tt('comp.office.74'));
        }
        WD.seat(P);
      },
    },
    shoe: {
      ok: (g: any) => RL.type(g).shoe > 0.25,
      run: async (_g: any, c: any) => {
        await U.say(null, tt('comp.office.75'));
        await c.shine();
      },
    },
    // ---- 主人公が社長の時 ----
    gift: {
      boss: 1,
      ok: () => 1,
      run: async (g: any, c: any) => {
        const me = g.people[0],
          x = RL.on(g)
            .filter((z: any) => z.i)
            .sort((a: any, b: any) => b.gold * (0.5 + b.sch) - a.gold * (0.5 + a.sch))[0],
          a = c.ac(x),
          n = ri(12 * sea(g));
        await walk(a, 640, 400);
        a.bow = 0.6;
        await U.say(x, L8(x, 'fl'), 'smirk');
        await U.say(null, tt('comp.office.76', { name: x.name }));
        const v = await FX.TK(x, L9(x, 'gv'), 'smile', [
          ['y', tt('comp.office.78'), tt('comp.office.79', { n })],
          ['r', tt('comp.office.80'), tt('comp.office.81')],
          ['s', tt('comp.office.82'), tt('comp.office.83')],
        ]);
        if (v === 'y') {
          x.gold = Math.max(0, x.gold - n);
          me.gold += n;
          tr(g, x, 5);
          g.S -= 3;
          g.W += 3;
          se('coin2');
          await U.say(x, L9(x, 'gk'), 'smirk');
          x.next8 = 1;
        } else if (v === 'r') {
          tr(g, x, -4);
          g.S += 4;
          await U.say(x, L9(x, 'wb'), 'wary');
        } else {
          x.gold = Math.max(0, x.gold - n);
          g.co.cash += n;
          tr(g, x, -1);
          g.S += 2;
          await U.say(x, L9(x, 'wb'), 'normal');
        }
        a.bow = 0;
      },
    },
    plead: {
      boss: 1,
      ok: () => 1,
      run: async (g: any, c: any) => {
        const me = g.people[0],
          x = RL.on(g)
            .filter((z: any) => z.i)
            .sort((a: any, b: any) => a.gold - b.gold)[0],
          a = c.ac(x),
          n = ri(18 * sea(g));
        await walk(a, 640, 400);
        a.bow = 0.85;
        await U.say(x, L9(x, 'pay'), 'sad');
        await U.say(null, tt('comp.office.85', { name: x.name, gold: x.gold }));
        const v = await FX.TK(x, L9(x, 'pl'), 'sad', [
          ['g', tt('comp.office.87'), `${n} G`, me.gold < n],
          ['c', tt('comp.office.88'), `${n} G`],
          ['n', tt('comp.office.89')],
        ]);
        if (v === 'g') {
          me.gold -= n;
          x.gold += n;
          tr(g, x, 16);
          rel(x, me, 0.25);
          x.pal = 1;
          se('coin2');
          await U.say(x, L9(x, 'gs'), 'smile');
        } else if (v === 'c') {
          g.leak += n;
          x.gold += n;
          tr(g, x, 8);
          g.S -= 1.5;
          se('coin2');
          await U.say(x, L9(x, 'wg'), 'smile');
          await U.say(null, tt('comp.office.90'));
        } else {
          tr(g, x, -8);
          await U.say(x, L9(x, 'wb'), 'wary');
        }
        a.bow = 0;
      },
    },
    boast: {
      boss: 1,
      ok: (g: any) => !!RL.sen(g)?.i,
      run: async (g: any, c: any) => {
        const x = RL.sen(g),
          a = c.ac(x);
        await walk(a, 640, 400);
        await U.say(x, L9(x, 'idea'), 'smirk');
        const v = await FX.TK(x, tt('comp.office.91'), 'normal', [
          ['y', tt('comp.office.92'), tt('comp.office.93')],
          ['m', tt('comp.office.94'), tt('comp.office.95')],
          ['t', tt('comp.office.96'), ''],
        ]);
        if (v === 'y') {
          tr(g, x, 9);
          g.W -= 5;
          g.S -= 2;
          await U.say(x, L9(x, 'wg'), 'smirk');
        } else if (v === 'm') {
          tr(g, x, -9);
          g.W += 7;
          g.S += 3;
          await U.say(x, L9(x, 'wb'), x!.sch > 0.5 ? 'smirk' : 'anger');
        } else {
          tr(g, x, 3);
          g.W -= 1;
          await U.say(x, L9(x, 'm0'), 'normal');
        }
      },
    },
  });
  // 新聞の切り抜きを3枚ならべて、1枚を選ぶ
  OF.paper = (L: any) => {
    const e = $('#big');
    e.innerHTML = `<div class="bd2 m8 pp9"><h2>${tt('comp.office.97')}</h2><div>${L.map((a: any, i: any) => `<button data-v="${i}"><h4>${a.h}</h4><p>${a.b.join('')}</p></button>`).join('')}</div></div>`;
    e.hidden = false;
    return U.choose(e).then((v: any) => {
      e.hidden = true;
      return +v;
    });
  };
  OF.pick = (g: any, boss: any) => {
    const me = g.people[0],
      K = boss ? ['quarrel', 'gift', 'plead', 'boast'] : ['scold', 'drink', 'wear', 'quarrel', 'paper', 'budget', 'nap', 'shoe'],
      u = (g.off8 = g.off8 || []),
      L = K.filter((k: any) => (S as any)[k].ok(g, me));
    const old = (k: any) => {
      const n = u.lastIndexOf(k);
      return n < 0 ? 99 : u.length - n;
    };
    L.sort((a: any, b: any) => old(b) - old(a) || R() - 0.5);
    const k = pick(L.slice(0, Math.max(2, L.length - 4)));
    u.push(k);
    return k;
  };
}
