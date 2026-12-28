import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { COMP_CONF } from '../../../matches/comp';
import { sinking } from './facts';
import { $, AU, E8, FR, FX, art, M8, U, WD, later, line, listen, plain, unlisten } from './ctx';
import { speak } from './voice';

/** 会社の出来事：四半期の会議が無い月に1つずつ起きる、短い遊び。社長で始まった時は、笑顔の中から裏切り者を見つける遊びになる */
export function initEvent(): void {
  const { se } = U,
    R = RL.rand,
    ri = Math.round,
    nm = (p: any) => (p.i ? p.name : tt('comp.event.1')),
    cl = (v: any, a: any, b: any) => Math.max(a, Math.min(b, v));
  const L8 = (p: any, k: any) => (p.i ? line(p, '8' + k) : '');
  // 1画面の遊びの台。step が true を返したら終わり
  const play = (html: any, sec: any, step: any, o: any = {}) =>
    new Promise((ok: any) => {
      const e = $('#big');
      e.innerHTML = `<div class="ev8 ${o.cls || ''}" ${o.bg ? `style="background-image:linear-gradient(#05070f60,#05070f60),url(${art(o.bg)})"` : ''}>${html}<div class="tb8"><u></u></div></div>`;
      e.hidden = false;
      const S = (E8.S = { t: 0, hold: false, taps: 0, e, q: null });
      let dead = false;
      const dn = (x: any) => {
          S.hold = true;
          S.taps++;
          S.q = U.pt(x);
          o.down && o.down(S, S.q, x);
        },
        mv = (x: any) => {
          const p = U.pt(x);
          if (S.hold && o.move) o.move(S, p, S.q);
          S.q = p;
        },
        up = () => {
          S.hold = false;
        };
      e.addEventListener('pointerdown', dn);
      listen('pointermove', mv);
      listen('pointerup', up);
      listen('pointercancel', up);
      const off = U.loop((d: any) => {
        if (dead) return false;
        S.t += d;
        e.querySelector('.tb8 u').style.width = cl(1 - S.t / sec, 0, 1) * 100 + '%';
        if (step(S, d) || S.t >= sec) {
          dead = true;
          off();
          e.removeEventListener('pointerdown', dn);
          unlisten('pointermove', mv);
          unlisten('pointerup', up);
          unlisten('pointercancel', up);
          later(() => {
            E8.S = null;
            e.hidden = true;
            ok(S);
          }, 650);
          return false;
        }
      });
    });
  const intro = (t: any, s: any, d: any) => {
    se('warn', 0.6);
    return U.big(`<small>${t}</small>${s}<small>${d}</small>`, 4200);
  };
  const shot = (p: any, ex: any, t: any, s: any) => U.big(`<div class="rep"><img src="${U.pic(p, ex)}" alt=""><div>${t}<small>${s}</small></div></div>`, 3000);

  // 醜い争い：社長の鞄の奪い合い。相手が息をついた瞬間に引くと、大きく動く
  E8.tug = async (g: any) => {
    const me = g.people[0],
      dg = RL.dog(g),
      b = dg && dg.i ? dg : RL.line(g).find((x: any) => x.i)!;
    await intro(tt('comp.event.2'), tt('comp.event.3', { name: b.name }), tt('comp.event.4'));
    let x = 0,
      c = 0,
      sw = 1.4,
      tired = false;
    const S: any = await play(
      `<img class="l" src="${U.pic(me, 'normal')}" alt=""><img class="r" src="${U.pic(b, 'anger')}" alt=""><div class="rope"><img class="bag8" src="${art('p_bag')}" alt=""></div><p class="tx8">${tt('comp.event.5')}</p>`,
      11,
      (S: any, d: any) => {
        sw -= d;
        if (sw <= 0) {
          tired = !tired;
          sw = tired ? 0.9 : 1.1 + R() * 0.9;
          S.e.querySelector('.r').src = U.pic(b, tired ? 'pale' : 'anger');
          S.e.querySelector('.tx8').textContent = tired ? tt('comp.event.6') : tt('comp.event.7');
          if (tired) se('tick', 0.6);
        }
        S.tired = tired;
        x -= (tired ? 0.02 : 0.13 + b.amb * 0.05) * d;
        const n = S.taps - c;
        c = S.taps;
        if (n > 0) {
          x += n * (tired ? 0.1 : 0.018);
          se(tired ? 'shut' : 'step1', 0.6);
        }
        x = cl(x, -1, 1);
        S.e.querySelector('.bag8').style.left = 50 - x * 38 + '%';
        S.x = x;
        return Math.abs(x) >= 1;
      },
      { bg: 'r_meet' },
    );
    const win = S.x > 0;
    se(win ? 'win' : 'over');
    if (win) {
      b.t = Math.max(3, b.t - 6);
      b.rel[0] = Math.max(0, b.rel[0] - 0.06);
    } else b.t = Math.min(97, b.t + 3);
    await shot(win ? b : me, win ? 'sad' : 'pale', win ? tt('comp.event.8') : tt('comp.event.9', { name: b.name }), win ? tt('comp.event.10') : tt('comp.event.11'));
    return win ? 5 : -1.5;
  };
  // 汚れ仕事：社長室の床みがき
  E8.floor = async (g: any) => {
    const me = g.people[0],
      pr = RL.pres(g);
    await intro(tt('comp.event.12'), tt('comp.event.13'), tt('comp.event.14'));
    const D = Array.from({ length: 6 }, (_: any, i: any) => ({ x: 170 + (i % 3) * 210 + R() * 80, y: 120 + ((i / 3) | 0) * 110 + R() * 50, h: 1 }));
    let left = 6;
    await play(
      `${D.map((d: any, i: any) => `<img class="st8" src="${art(i % 2 ? 'p_spill2' : 'p_spill1')}" alt="" data-i="${i}" style="left:${d.x}px;top:${d.y}px">`).join('')}<img class="rag8" src="${art('p_rag')}" alt=""><img class="bs8" src="${U.pic(pr, 'smirk')}" alt=""><p class="tx8">${tt('comp.event.15')}</p>`,
      11,
      () => left <= 0,
      {
        cls: 'fl8',
        bg: 'm_pres',
        move: (S: any, p: any, q: any) => {
          const c = S.e.querySelector('.rag8');
          c.style.left = p.x + 'px';
          c.style.top = p.y + 'px';
          D.forEach((d: any, i: any) => {
            if (d.h <= 0 || Math.hypot(p.x - d.x, p.y - d.y) > 62) return;
            d.h -= Math.min(50, Math.hypot(p.x - q.x, p.y - q.y)) / 420;
            if (R() < 0.1) se('paper', 0.25);
            S.e.querySelector(`[data-i="${i}"]`).style.opacity = Math.max(0, d.h);
            if (d.h <= 0) {
              left--;
              se('ok', 0.6);
              S.e.querySelector('.tx8').textContent = `${tt('comp.event.16')} ` + left;
            }
          });
        },
        down: (S: any, p: any) => {
          const c = S.e.querySelector('.rag8');
          c.style.left = p.x + 'px';
          c.style.top = p.y + 'px';
        },
      },
    );
    E8.D = null;
    const ok = left <= 0,
      n = ri((ok ? 14 : 4) * RL.P.sea[RL.q(g)]);
    g.leak += n;
    me.gold += n;
    U.top();
    se(ok ? 'coin2' : 'ng');
    await shot(pr, ok ? 'smirk' : 'wary', ok ? tt('comp.event.17') : tt('comp.event.18'), tt('comp.event.19', { n }));
    U.log(tt('comp.event.20', { n }), tt('comp.event.21'));
    return ok ? 3.5 : 0;
  };
  // 社長をほめる：歌の会。調子はずれの歌に、手拍子を合わせる
  E8.song = async (g: any) => {
    const pr = RL.pres(g),
      L = RL.on(g)
        .filter((x: any) => x.i && x !== pr)
        .slice(0, 4);
    await intro(tt('comp.event.22'), tt('comp.event.23'), tt('comp.event.24'));
    const B = Array.from({ length: 12 }, (_: any, i: any) => 1.6 + i * 0.78 + (i % 4 === 3 ? 0.2 : 0));
    let hit = 0,
      k = 0,
      c = 0,
      sung = 0;
    const NOTE = [262, 330, 311, 392, 370, 440, 415, 349];
    await play(
      `<img class="sg8" src="${U.pic(pr, 'smile')}" alt=""><img class="mic8" src="${art('p_mic')}" alt=""><div class="lane8"><em></em>${B.map((_: any, i: any) => `<i data-i="${i}"></i>`).join('')}</div><div class="cr8">${L.map((x: any) => `<img src="${U.pic(x, 'smile')}" alt="">`).join('')}</div><p class="tx8">${tt('comp.event.25')}</p>`,
      12.2,
      (S: any, _d: any) => {
        B.forEach((b: any, i: any) => {
          const e = S.e.querySelector(`[data-i="${i}"]`),
            z = b - S.t;
          e.style.left = 90 + z * 210 + 'px';
          e.style.opacity = z < -0.3 || z > 2.9 || e.dataset.d ? 0 : 1;
        });
        while (sung < 12 && S.t > B[sung]) {
          AU.tone(NOTE[sung % 8] * (0.94 + R() * 0.14), NOTE[(sung + 1) % 8] * (0.93 + R() * 0.16), 0.55, 0.16, 'sawtooth');
          sung++;
          S.e.querySelector('.sg8').classList.toggle('b');
        }
        while (k < 12 && S.t > B[k] + 0.24) {
          k++;
        }
        S.next = k < 12 ? B[k] : null;
        if (S.taps > c) {
          c = S.taps;
          se('step2', 0.9);
          const z = k < 12 ? Math.abs(S.t - B[k]) : 9,
            t = S.e.querySelector('.tx8');
          if (z < 0.22) {
            hit++;
            S.e.querySelector(`[data-i="${k}"]`).dataset.d = 1;
            t.textContent = z < 0.09 ? tt('comp.event.26') : tt('comp.event.27');
            S.e.querySelector('.lane8 em').classList.toggle('h');
            k++;
          } else {
            hit -= 0.5;
            t.textContent = tt('comp.event.28');
            se('ng', 0.3);
          }
        }
      },
      { bg: 'r_party' },
    );
    const v = cl(hit / 12, 0, 1);
    se(v > 0.7 ? 'win' : v > 0.4 ? 'ok' : 'over');
    await shot(
      pr,
      v > 0.7 ? 'smile' : v > 0.4 ? 'normal' : 'anger',
      v > 0.7 ? tt('comp.event.29') : v > 0.4 ? tt('comp.event.30') : tt('comp.event.31'),
      v > 0.7 ? tt('comp.event.32') : tt('comp.event.33'),
    );
    return v > 0.7 ? 4 : v > 0.4 ? 1.5 : -1.5;
  };
  // マヌケな場面：カツラが飛ぶ。笑ったら終わり
  E8.wig = async (g: any) => {
    const me = g.people[0],
      pr = RL.pres(g),
      o = RL.on(g)
        .filter((x: any) => x.i && x !== pr)
        .sort((a: any, b: any) => a.t - b.t)[0];
    await intro(tt('comp.event.34'), tt('comp.event.35'), tt('comp.event.36'));
    let G = 0.25,
      A = 1,
      w = 0,
      nx = 1.2;
    const S: any = await play(
      `<div class="wg8"><img src="${U.pic(pr, 'normal')}" alt=""><img class="wg" src="${art('p_wig')}" alt=""></div><img class="mee" src="${U.pic(me, 'normal')}" alt=""><div class="gg8"><span>${tt('comp.event.37')}</span><u></u></div><div class="gg8 a"><span>${tt('comp.event.38')}</span><u></u></div><p class="tx8">${tt('comp.event.39')}</p>`,
      12,
      (S: any, d: any) => {
        nx -= d;
        if (nx <= 0) {
          nx = 1.3 + R() * 1.2;
          G += 0.13 + R() * 0.1;
          w = 1;
          se('flip', 0.7);
          S.e.querySelector('.tx8').textContent = RL.pick([tt('comp.event.40'), tt('comp.event.41'), tt('comp.event.42'), tt('comp.event.43'), tt('comp.event.44')]);
        }
        w = Math.max(0, w - d * 0.9);
        const i = S.e.querySelector('.wg8 .wg');
        i.style.transform = `translate(${Math.sin(S.t * 2.1) * 120 + 80}px,${-40 + Math.cos(S.t * 3.2) * 46}px) rotate(${S.t * 150}deg)`;
        if (S.hold && A > 0) {
          G -= 0.3 * d;
          A -= 0.36 * d;
        } else {
          G += 0.16 * d;
          A += 0.55 * d;
        }
        A = cl(A, 0, 1);
        G = cl(G, 0, 1);
        S.G = G;
        S.A = A;
        const u = S.e.querySelectorAll('.gg8 u');
        u[0].style.width = G * 100 + '%';
        u[1].style.width = A * 100 + '%';
        const im = S.e.querySelector('.mee');
        im.src !== '' && (im.style.transform = G > 0.6 ? `translateX(${Math.sin(S.t * 60) * 4}px)` : '');
        return G >= 1;
      },
      { bg: 'r_meet' },
    );
    const ok = S.G < 1;
    if (ok) {
      se('win');
      if (o) {
        o.t = Math.max(3, o.t - 9);
        await shot(o, 'surprise', tt('comp.event.45'), tt('comp.event.46', { name: o.name }));
      }
    } else {
      se('over');
      await shot(me, 'smile', tt('comp.event.45'), tt('comp.event.47'));
    }
    return ok ? 3 : -5;
  };
  // たくらみ：夜の会議室。見回りの明かりが来たら伏せる
  E8.night = async (g: any) => {
    const me = g.people[0],
      pr = RL.pres(g),
      sn = RL.sen(g),
      al = g.ally && me !== sn,
      tr = g.traitor != null && g.people[g.traitor].role ? g.people[g.traitor] : null,
      C = al
        ? [pr, sn]
        : [
            sn === me ? null : sn,
            tr,
            ...RL.on(g)
              .filter((x: any) => x.i && x !== pr && x !== sn && x !== tr)
              .sort((a: any, b: any) => a.t - b.t),
          ]
            .filter((x: any) => x && x.i)
            .slice(0, 3);
    await intro(tt('comp.event.48'), al ? tt('comp.event.49') : tt('comp.event.50', { length: C.length }), tt('comp.event.51'));
    let pr0 = 0,
      lx = -200,
      dir = 1,
      sp = 250,
      hit = 0,
      safe = 0;
    const S: any = await play(
      `<div class="nt8">${C.map((x: any, i: any) => `<img src="${U.pic(x, 'think')}" style="left:${270 + i * 130}px" alt="">`).join('')}<em></em></div><img class="hd8" src="${U.pic(me, 'normal')}" alt=""><i class="lt8"></i><div class="gg8 n"><span>${tt('comp.event.52')}</span><u></u></div><p class="tx8">${tt('comp.event.53')}</p>`,
      14,
      (S: any, d: any) => {
        lx += dir * sp * d;
        if (lx > 1080) {
          dir = -1;
          sp = 190 + R() * 170;
          lx = 1080 + R() * 260;
        }
        if (lx < -240) {
          dir = 1;
          sp = 190 + R() * 170;
          lx = -240 - R() * 260;
        }
        S.lx = lx;
        S.warn = Math.abs(lx - 120) < 165;
        S.e.querySelector('.lt8').style.left = lx - 130 + 'px';
        S.e.querySelector('.hd8').classList.toggle('dn', !S.hold);
        safe -= d;
        if (S.hold) {
          pr0 += d / 6.2;
          if (Math.abs(lx - 120) < 115 && safe <= 0) {
            hit++;
            safe = 2;
            se('warn');
            S.e.querySelector('.tx8').textContent = tt('comp.event.54');
          } else if (R() < d * 0.7)
            S.e.querySelector('.tx8').textContent = RL.pick(al ? [tt('comp.event.55'), tt('comp.event.56'), tt('comp.event.57')] : [tt('comp.event.58'), tt('comp.event.59'), tt('comp.event.60')]);
        }
        pr0 = cl(pr0, 0, 1);
        S.e.querySelector('.gg8 u').style.width = pr0 * 100 + '%';
        S.p = pr0;
        return hit >= 2 || pr0 >= 1;
      },
      { cls: 'dk8', bg: 'r_meet' },
    );
    if (hit >= 2) {
      se('over');
      await shot(me, 'pale', tt('comp.event.61'), tt('comp.event.62'));
      return -5;
    }
    if (S.p < 1) {
      await shot(me, 'normal', tt('comp.event.63'), tt('comp.event.64'));
      return 0;
    }
    se('jingle');
    if (al) {
      RL.addEv(g, pr.i, 'pact');
      await shot(sn, 'smirk', tt('comp.event.66'), tt('comp.event.67'));
      U.log(tt('comp.event.68'), tt('comp.event.69'));
    } else {
      // 社長がまだ金庫に手を付けていなければ、渡せる紙も無い
      const got = !!pr.got && RL.addEv(g, pr.i, 'steal');
      await shot(C[0], 'smirk', g.W > 50 ? tt('comp.event.71') : tt('comp.event.72'), got ? tt('comp.event.73') : tt('comp.event.74'));
      C.forEach((x: any) => {
        x.rel[0] = Math.min(1, x.rel[0] + 0.08);
      });
      g.W += 5;
      U.log(tt('comp.event.75'), tt('comp.event.76'));
    }
    return 0;
  };
  // 無茶ぶり：皆の前で一発芸。犬がいちばん狙われる
  const GAG = [
    [tt('comp.event.77'), tt('comp.event.78')],
    [tt('comp.event.79'), tt('comp.event.80')],
    [tt('comp.event.81'), tt('comp.event.82')],
    [tt('comp.event.83'), tt('comp.event.84')],
    [tt('comp.event.85'), tt('comp.event.86')],
    [tt('comp.event.87'), tt('comp.event.88')],
    [tt('comp.event.89'), tt('comp.event.90')],
  ];
  E8.gag = async (g: any) => {
    const me = g.people[0],
      pr = RL.pres(g),
      dg = g.dogI != null ? g.people[g.dogI] : null,
      L = RL.on(g).filter((x: any) => x !== pr),
      low = L.slice().sort((a: any, b: any) => a.t - b.t)[0],
      x = dg && dg.role && R() < 0.6 ? dg : R() < 0.5 ? me : low,
      [n, s] = RL.pick(GAG);
    se('warn', 0.6);
    const go = pr.i ? line(pr, 'go', x, n as any) : '';
    speak(pr, go, 'smirk');
    await U.big(
      `<div class="rep"><img src="${U.pic(pr, 'smirk')}" alt=""><div><small>${tt('comp.event.127')}</small>${pr.i ? tt('comp.event.quote', { t: go }) : tt('comp.event.124', { name: nm(x), n })}<small>${x === dg ? tt('comp.event.125') : tt('comp.event.126')}</small></div></div>`,
      4200,
    );
    if (x !== me) {
      await U.say(x, line(x, '9jr'), 'pale');
      const v = await M8.ask(
        tt('comp.event.130', { name: x.name }),
        `<div class="rep"><img src="${U.pic(x, 'sad')}" alt=""><div><p>${tt('comp.event.135')}</p></div></div><div class="ch">${U.btn('l', tt('comp.event.131'), tt('comp.event.132'))}${U.btn('s', tt('comp.event.133'), tt('comp.event.134', { name: x.name }), 1)}</div>`,
      );
      if (v === 'l') {
        x.rel[0] = Math.max(0, x.rel[0] - 0.12);
        se('over', 0.5);
        await U.big(`<div class="gag8"><img src="${U.pic(x, 'pale')}" alt=""></div><small>${n}</small>${s}<small>${tt('comp.event.136', { name: x.name })}</small>`, 3600);
        return 2;
      }
      x.rel[0] = Math.min(1, x.rel[0] + 0.25);
      x.pal = 1;
    }
    let sc = 0,
      k = 0,
      c = 0,
      fl = 0;
    const Z = [0.72, 0.55, 0.8];
    await play(
      `<img class="gg9" src="${U.pic(me, 'normal')}" alt=""><b class="say9"></b><div class="cr8 up9">${L.filter((z: any) => z.i)
        .slice(0, 5)
        .map((z: any) => `<img src="${U.pic(z, 'smile')}" alt="">`)
        .join('')}</div><div class="bar9"><em></em><u></u></div><p class="tx8">${tt('comp.event.137', { n })}</p>`,
      9,
      (S: any, d: any) => {
        const v = (1 - Math.cos(S.t * (2.4 + k * 0.7))) / 2;
        S.e.querySelector('.bar9 u').style.left = v * 100 + '%';
        S.e.querySelector('.bar9 em').style.left = Z[Math.min(2, k)] * 100 - 9 + '%';
        S.go = Math.abs(v - Z[Math.min(2, k)]) < 0.07;
        fl = Math.max(0, fl - d);
        const im = S.e.querySelector('.gg9');
        im.style.transform = fl > 0 ? `rotate(${Math.sin(S.t * 30) * 22}deg) scale(${1 + Math.sin(S.t * 22) * 0.12}, ${1 - Math.sin(S.t * 22) * 0.12})` : `rotate(${Math.sin(S.t * 3) * 2}deg)`;
        if (S.taps > c) {
          c = S.taps;
          const hit = Math.abs(v - Z[Math.min(2, k)]) < 0.11;
          if (hit) sc++;
          fl = 1;
          se(hit ? 'jingle' : 'ng', 0.6);
          S.e.querySelector('.say9').textContent = hit ? s : tt('comp.event.138');
          im.src = U.pic(me, hit ? 'smile' : 'pale');
          k++;
        }
        return k >= 3 && fl <= 0;
      },
      { cls: 'gst8', bg: 'r_party' },
    );
    const tip = ri([2, 6, 11, 18][Math.min(3, sc)] * RL.P.sea[RL.q(g)]);
    g.leak += tip;
    me.gold += tip;
    U.top();
    se(sc > 1 ? 'win' : 'over');
    const gr = pr.i ? line(pr, sc > 1 ? 'gr0' : 'gr1') : '';
    speak(pr, gr, sc > 1 ? 'smile' : 'wary');
    await shot(pr, sc > 1 ? 'smile' : 'wary', gr, tt('comp.event.139', { tip }));
    if (x !== me) await U.say(x, line(x, '9jt'), 'sad');
    U.log(x === me ? tt('comp.event.142', { n }) : tt('comp.event.143', { name: x.name, n }), tt('comp.event.144'));
    return x === me ? [-1, 1, 3, 5][Math.min(3, sc)] : 0;
  };
  // 打ち明け話：手持ちが少なく、仲のいい人が「社長の犬になろうと思う」と言う
  E8.pleaWho = (g: any) => {
    const me = g.people[0];
    return (
      me.role &&
      me.role !== 'pres' &&
      RL.on(g)
        .filter((x: any) => x.i && x.role !== 'pres' && x.i !== g.dogI && !x.told && sinking(g, x, COMP_CONF.fall) && x.rel[0] > 0.44)
        .sort((a: any, b: any) => b.rel[0] - a.rel[0])[0]
    );
  };
  E8.plea = async (g: any, x: any) => {
    const me = g.people[0],
      T = [0, 1, 2, 3, 4].map((i: number) => plain(x.id, `pl${i}`));
    x.told = 1;
    WD.lock = true;
    WD.show = false;
    U.bg('r_meet');
    $('#bg').hidden = false;
    AU.bgm('main', 0.22);
    U.clk(tt('comp.event.200'));
    const rk =
      g.people
        .slice()
        .sort((a: any, b: any) => b.gold - a.gold)
        .indexOf(x) + 1;
    await U.big(`<small>${tt('comp.event.201')}</small>${tt('comp.event.202', { name: x.name })}`, 2600);
    await U.say(x, T[0], 'sad');
    const v = await M8.ask(
      `${tt('comp.event.203', { name: x.name, rk })}<small>${tt('comp.event.204', { gold: x.gold })}</small>`,
      `<div class="rep"><img src="${U.pic(x, 'sad')}" alt=""><div><p>${tt('comp.event.207')}</p></div></div><div class="ch">${U.btn('g', tt('comp.event.205'))}${U.btn('s', tt('comp.event.206'), '', 1)}</div>`,
    );
    if (v === 'g') {
      await U.say(x, T[4], 'smirk');
      x.t = Math.min(97, x.t + 16);
      x.rel[0] = Math.max(0, x.rel[0] - 0.05);
      x.want = 1;
      $('#bg').hidden = true;
      return;
    }
    await U.say(x, T[1], 'pale');
    const A = [15, 30, 50].map((n: any) => ri(n * RL.P.sea[RL.q(g)])).filter((n: any) => n <= me.gold);
    const w = await M8.ask(
      `${tt('comp.event.208')}<small>${tt('comp.event.209')} ` + me.gold + ' G</small>',
      `<div class="rep"><img src="${U.pic(x, 'sad')}" alt=""><div><p>${tt('comp.event.212')}</p></div></div><div class="ch">${U.btn('0', tt('comp.event.210'))}${A.map((n: any, i: any) => U.btn(n, n + ` ${tt('comp.event.211')}`, '', i === 1)).join('')}</div>`,
    );
    if (+w) {
      me.gold -= +w;
      x.gold += +w;
      x.pal = 1;
      x.rel[0] = Math.min(1, x.rel[0] + 0.2 + w / 150);
      se('coin2');
      U.top();
      await U.say(x, T[2], 'smile');
      await U.big(`<small>${tt('comp.event.213', { name: x.name })}</small>${tt('comp.event.214')}<small>${tt('comp.event.215')}</small>`, 3600);
      U.log(tt('comp.event.216', { name: x.name, w }), tt('comp.event.65'));
    } else {
      await U.say(x, T[3], 'sad');
      x.t = Math.min(97, x.t + 16);
      x.want = 1;
      se('shut', 0.5);
      await U.big(`<small>${tt('comp.event.217', { name: x.name })}</small>${tt('comp.event.218')}`, 2600);
    }
    $('#bg').hidden = true;
  };
  // 社長の時：全員が部屋に立ち、1人ずつ話す。言葉と顔が合っていない人がいる
  const TH: any = {
    gag: [tt('comp.event.219'), tt('comp.event.220'), 'smile', 'anger'],
    tug: [tt('comp.event.221'), tt('comp.event.222'), 'surprise', 'wary'],
    floor: [tt('comp.event.223'), tt('comp.event.224'), 'smile', 'anger'],
    song: [tt('comp.event.225'), tt('comp.event.226'), 'smile', 'wary'],
    wig: [tt('comp.event.227'), tt('comp.event.228'), 'normal', 'smirk'],
    night: [tt('comp.event.229'), tt('comp.event.230'), 'normal', 'pale'],
  };
  E8.spot = async (g: any, k: any) => {
    const [a, b, ex, bad] = TH[k],
      me = g.people[0],
      h = WD.hero,
      C = RL.on(g).filter((x: any) => x.i),
      tr = g.traitor != null && g.people[g.traitor].role ? g.people[g.traitor] : null,
      who = tr && R() < 0.8 ? tr : RL.pick(C),
      L = RL.shuf([who, ...RL.shuf(C.filter((x: any) => x !== who)).slice(0, 2)]);
    WD.dyn = FR.lux();
    WD.start('pres', 640, 303);
    h.sit = 1;
    h.dir = 0;
    WD.lock = true;
    U.clk(tt('comp.event.231'));
    C.forEach((x: any, i: any) => {
      const z = FR.ac(x),
        r = i < 4 ? 0 : 1;
      WD.halt(z);
      z.room = 'pres';
      z.x = r ? 460 + (i - 4) * 180 : 400 + i * 160;
      z.y = r ? 540 : 440;
      z.dir = 1;
      z.busy = 1;
      z.bow = k === 'floor' ? 0.7 : 0;
    });
    if (k === 'song') for (let i = 0; i < 9; i++) later(() => AU.tone([262, 330, 311, 392, 370][i % 5] * (0.95 + R() * 0.1), 300, 0.4, 0.1, 'sawtooth'), (i * 500));
    se('warn', 0.5);
    await U.say(null, a);
    await U.say(null, b);
    if (k === 'tug') WD.coins && WD.coins(640, 420, 10);
    for (const x of L) {
      const z = FR.ac(x);
      z.y -= 26;
      await U.say(x, L8(x, 'fl'), x === who ? bad : ex);
      z.y += 26;
    }
    const v = await FX.TK(me, tt('comp.event.232'), 'normal', [...L.map((x: any) => [x.i, tt('comp.event.233', { name: x.name })]), ['n', tt('comp.event.234')]]);
    h.sit = 0;
    h.y = 352;
    WD.A.forEach((z: any) => {
      z.busy = 0;
      z.bow = 0;
    });
    if (v === 'n') return 0;
    const x = g.people[+v];
    if (x === who && x === tr) {
      x.known8 = g.k;
      x.t = Math.max(3, x.t - 8);
      g.W -= 12;
      se('win');
      await U.say(me, tt('comp.event.235', { name: x.name }), 'smirk');
      await U.say(x, line(x, '9gd'), 'pale');
      await U.say(null, tt('comp.event.236', { name: x.name }));
      U.log(tt('comp.event.237', { name: x.name }), tt('comp.event.238'));
    } else if (x === who) {
      se('ok');
      await U.say(x, line(x, '9tired'), 'sad');
      await U.say(null, tt('comp.event.239'));
      x.t = Math.min(97, x.t + 3);
    } else {
      x.t = Math.max(3, x.t - 6);
      g.S -= 3;
      se('ng');
      await U.say(x, line(x, '9wb'), 'sad');
      await U.say(null, tt('comp.event.240', { name: x.name }));
    }
    return 0;
  };
  E8.KEYS = ['tug', 'floor', 'song', 'wig', 'night', 'gag'];
  E8.plan = () => {
    const a = RL.shuf(E8.KEYS.slice()),
      b = RL.shuf(E8.KEYS.slice());
    return [...a, ...b];
  };
  E8.run = async (g: any, k: any) => {
    const me = g.people[0],
      q = RL.type(g);
    if (me.role !== 'pres' && !g.tryE) {
      if (R() < q.gag * 0.6 && g.gagK !== g.k - 1) k = 'gag';
      else if (k === 'gag' && !q.gag) k = 'tug';
      if (k === 'floor' && q.shoe < 0.2) k = 'song';
      if (k === 'gag') g.gagK = g.k;
    }
    WD.lock = true;
    if (me.role === 'pres') {
      AU.bgm('hand', 0.3);
      await E8.spot(g, k);
      U.top();
      return 0;
    }
    WD.show = false;
    U.bg(k === 'song' || k === 'gag' ? 'r_party' : 'r_meet');
    $('#bg').hidden = false;
    AU.bgm(k === 'night' ? 'watch' : 'hand', 0.3);
    U.clk(tt('comp.event.231'));
    const v = await E8[k](g);
    U.top();
    $('#bg').hidden = true;
    return v;
  };
}
