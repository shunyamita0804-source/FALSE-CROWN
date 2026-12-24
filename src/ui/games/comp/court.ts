import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { $, img, FR, FX, LINES, OF, U, WD, line, short } from './ctx';

/** 自由時間：社内を歩き、人と話し、社長室に入ると出来事が起きる。会議室の机で、定例会を始める */
export function initCourt(): void {
  const { se } = U,
    F = FR,
    R = Math.random,
    ri = Math.round,
    H = Math.hypot,
    pick = RL.pick,
    L8 = F.L8,
    L9 = (p: any, k: any, x?: any) => line(p, '9' + k, x),
    nm = (p: any) => (p.i ? p.name : tt('comp.court.1')),
    sea = (g: any) => RL.P.sea[RL.q(g)];
  const wait = (f: any, max = 9) =>
    new Promise((ok: any) => {
      let t = 0;
      U.loop((d: any) => {
        t += d;
        if (f() || t > max) {
          ok();
          return false;
        }
      });
    });

  // ---- 台詞の枠と選択 ----
  const panel = (FX.TK = (p: any, text: any, ex: any, opts: any, foot = '') => {
    const e = $('#cmd');
    e.className = 'tk9';
    e.innerHTML = `<img class="pt" src="${U.pic(p, ex)}" alt=""><div class="bx"><b>${nm(p)}${p.role ? `<small>${short(p)}</small>` : ''}</b><p>${text}</p></div><div class="op9">${opts.map((o: any) => `<button data-v="${o[0]}" ${o[3] ? 'disabled' : ''}>${o[1]}${o[2] ? `<small>${o[2]}</small>` : ''}</button>`).join('')}</div>${foot ? `<i class="ft">${foot}</i>` : ''}`;
    e.hidden = false;
    return U.choose(e).then((v: any) => {
      e.hidden = true;
      return v;
    });
  });

  // ---- 社長へのゴマ：主人公の言葉。人柄で言い回しは変えず、効き目だけが変わる ----
  const SAY: any = {
    look: [tt('comp.court.2'), tt('comp.court.3'), tt('comp.court.4')],
    deed: [tt('comp.court.5'), tt('comp.court.6'), tt('comp.court.7')],
    num: [tt('comp.court.8'), tt('comp.court.9'), tt('comp.court.10')],
    hum: [tt('comp.court.11'), tt('comp.court.12'), tt('comp.court.13')],
    gift: [tt('comp.court.14'), tt('comp.court.15'), tt('comp.court.16')],
    tell: [tt('comp.court.17'), tt('comp.court.18'), tt('comp.court.19')],
    care: [tt('comp.court.20'), tt('comp.court.21'), tt('comp.court.22')],
    ask: [tt('comp.court.23'), tt('comp.court.24'), tt('comp.court.25')],
  };
  const DID: any = {
    look: tt('comp.court.26'),
    deed: tt('comp.court.27'),
    num: tt('comp.court.28'),
    hum: tt('comp.court.29'),
    gift: tt('comp.court.30'),
    tell: tt('comp.court.31'),
    care: tt('comp.court.32'),
    ask: tt('comp.court.33'),
  };
  const MOOD: any = { good: ['smile', tt('comp.court.34')], bad: ['anger', tt('comp.court.35')], sleepy: ['think', tt('comp.court.36')], doubt: ['wary', tt('comp.court.37')] };
  F.MOOD = MOOD;
  // 社長としての答え方
  const ANS: any = {
    thank: [tt('comp.court.38'), tt('comp.court.39')],
    coin: [tt('comp.court.40'), tt('comp.court.41')],
    probe: [tt('comp.court.42'), tt('comp.court.43')],
    shoe: [tt('comp.court.44'), tt('comp.court.45')],
    cold: [tt('comp.court.46'), tt('comp.court.47')],
    promise: [tt('comp.court.48'), tt('comp.court.49')],
    work: [tt('comp.court.50'), tt('comp.court.51')],
    safe: [tt('comp.court.52'), tt('comp.court.53')],
    threat: [tt('comp.court.54'), tt('comp.court.55')],
    believe: [tt('comp.court.56'), tt('comp.court.57')],
    doubt: [tt('comp.court.58'), tt('comp.court.59')],
    scold: [tt('comp.court.60'), tt('comp.court.61')],
    rest: [tt('comp.court.62'), tt('comp.court.63')],
    push: [tt('comp.court.64'), tt('comp.court.65')],
    well: [tt('comp.court.66'), tt('comp.court.67')],
    steal: [tt('comp.court.68'), tt('comp.court.69')],
  };
  const EX: any = { praise: 'smile', pay: 'normal', fear: 'pale', tell: 'smirk', tired: 'sad', idea: 'smile' };

  // ---- 弱みを手に入れる：会話の中だけ ----
  F.evs = () => {
    const g = U.g,
      e = $('#evb'),
      L = g.ev;
    e.hidden = !L.length || !WD.show;
    e.innerHTML = L.map((v: any) => `<span>${U.face(g.people[v.who])}<b>${({ steal: tt('comp.court.70'), pact: tt('comp.court.71'), bribe: tt('comp.court.72') } as any)[v.t]}</b></span>`).join('');
  };
  const got = (F.gotEv = async (who: any, t: any, txt: any) => {
    const g = U.g;
    if (!RL.addEv(g, who, t)) return false;
    se('jingle', 0.6);
    F.evs();
    await U.big(`<div class="wk9"><small>${tt('comp.court.73')}</small><div>${U.face(g.people[who])}<b>${nm(g.people[who])}</b></div><p>${txt}</p></div>`, 3000);
    U.log(txt, tt('comp.court.74'));
    return true;
  });
  const WHY: any = { steal: (x: any) => tt('comp.court.75', { name: x.name }), pact: () => tt('comp.court.76'), bribe: (x: any) => tt('comp.court.77', { name: x.name }) };

  // ---- 仕事と会議の間 ----
  F.run = (g: any) =>
    new Promise((done: any) => {
      const me = g.people[0],
        pr = RL.pres(g),
        sn = RL.sen(g),
        boss = me === pr,
        P0 = F.ac(pr),
        h = WD.hero,
        tr = g.traitor != null ? g.people[g.traitor] : null;
      const S: any = (F.S = { n: 3, fav: 0, got: 0, boss, acts: {}, on: 1 });
      let busy = false;
      RL.on(g).forEach((x: any) => {
        if (x.i) RL.npcTake(g, x);
      });
      if (pr.i) RL.npcScatter(g);
      const stool: any = {
          room: 'pres',
          y: 335,
          f: (cx: any) => {
            const im = img('o_stool');
            if (WD.A.some((a: any) => a.sit) && im.width) cx.drawImage(im, 700, 286, 74, 66);
          },
        },
        lux = () => {
          WD.dyn = F.lux().concat(stool);
        };
      lux();
      WD.A.forEach((a: any) => {
        a.w8 = R() * 3;
        a.busy = 0;
        a.bow = 0;
        a.nap = 0;
        a.sp = a.i ? 218 : WD.HERO;
      });

      // 列：玉座の前に並ぶ
      const { Q, rest } = RL.queue(g, boss ? 3 : 2),
        SK = OF.pick(g, boss),
        LN = Q.map((p: any) => F.ac(p)),
        spot = (i: any) => [640, 396 + i * 74];
      S.line = LN;
      LN.forEach((a: any, i: any) => {
        a.busy = 1;
        WD.halt(a);
        if (WD.room === 'pres')
          WD.go(a, 'pres', ...spot(i)).then(() => {
            a.dir = 1;
          });
        else {
          a.room = 'pres';
          [a.x, a.y] = spot(i);
          a.dir = 1;
        }
      });
      if (!boss) {
        WD.halt(P0);
        P0.room = 'pres';
        P0.x = 640;
        P0.y = 303;
        P0.sit = 1;
        P0.dir = 0;
        if (OF.S[SK].pre) OF.S[SK].pre({ P0 });
      }
      WD.gate = (to: any) => !(to === 'recep');

      // ほかの人は、自分の机か、休憩室か、会議室にいる
      const pos = (r: any) =>
        pick(
          ({
            hub: [
              [330, 400],
              [330, 560],
              [950, 560],
              [640, 270],
              [420, 270],
            ],
            rest: [
              [620, 400],
              [700, 520],
              [560, 480],
              [880, 340],
            ],
          } as any)[r],
        );
      const others = (a: any, dt: any) => {
        a.bow = 0;
        if (a.path) return;
        a.w8 -= dt;
        if (a.w8 > 0) return;
        const d = F.desk(a.p);
        if ((a.p.act === 'work' && R() < 0.6) || (a.p === sn && R() < 0.5)) WD.go(a, ...d);
        else {
          const q = R() < 0.5 ? 'rest' : 'hub',
            [x, y]: any = pos(q);
          WD.go(a, q, x + R() * 60 - 30, y + R() * 30 - 15);
        }
        a.w8 = 6 + R() * 7;
      };

      // ---- 机の封筒・金庫：押している間つかむ。取るほど手が早くなり、離しても止まりにくい ----
      const G = F.grabAt(me),
        cap = RL.honey(g, me) * 1.15,
        base = me.bag;
      let hid: any = null,
        stick = 0,
        gT = 0,
        ct = 0,
        stk = 0;
      const grab = (dt: any) => {
        const v = (RL.honey(g, me) / 2.6) * (1 + me.rot * 1.6) * dt;
        gT += Math.min(v, base + cap - me.bag - gT);
        ct -= dt;
        if (ct <= 0) {
          ct = Math.max(0.05, 0.13 - me.rot * 0.08);
          se('chip', 0.45);
          WD.parts.push({ x: G[1], y: G[2] - 60, vx: (R() - 0.5) * 200, vy: -200 - R() * 120, a: 0.5, c: '#ffd76a', s: 7 });
          S.acts.grab = 1;
        }
        if (gT >= 1) {
          const n = Math.floor(gT);
          gT -= n;
          RL.take(g, me, n);
          S.got += n;
          lux();
        }
        WD.shakeT = Math.max(WD.shakeT, me.rot * 3);
        if (me.rot > 0.3) stick = me.rot * 1.1;
        if (R() < dt * 0.6) {
          const a = WD.A.find((z: any) => z.i && z.room === h.room && H(z.x - h.x, z.y - h.y) < 230 && !(z.sawT > WD.t));
          if (a) {
            a.sawT = WD.t + 6;
            WD.face(a, h);
            WD.bub(a, tt('comp.court.78'), 1.6);
            me.sn = Math.min(3, (me.sn || 0) + 1);
          }
        }
        h.bow = 0.35 + 0.2 * Math.sin(WD.t * 26);
      };

      // ---- 話しかける ----
      const O = () => RL.on(g).filter((z: any) => z !== me);
      // うわさ：本当の時は、弱みになる。仲がいいほど本当の事を話す。嘘の事もある
      const rumour = (x: any, sure?: any) => {
        const q: any = [],
          rich = O().filter((z: any) => z !== x && z.bag > 0 && F.ratio(z) > 0.3);
        if (rich.length) {
          q.push([0, pick(rich), 'steal']);
          if (rich.includes(pr) && x.t < 52) q.push([0, pr, 'steal']);
        }
        if (tr && tr !== x && tr.role && tr.act === 'plot') q.push([1, tr, 'bribe']);
        if (g.ally && x !== pr && x !== sn && !boss) q.push([2, pr, 'pact']);
        if (g.W > 45 && !g.ally && x !== sn && sn) q.push([3, sn, null]);
        const ok = sure || R() < 0.25 + x.rel[0] * 0.75 + x.honest * 0.15;
        let r: any = q.length && ok ? pick(q) : null;
        if (!r) {
          const C = O().filter((z: any) => z !== x && z !== pr);
          return { t: LINES[x.id][`ru${pick([0, 1])}`], w: pick(C.length ? C : O()), ev: null };
        }
        return { t: LINES[x.id][`ru${r[0]}`], w: r[1], ev: r[2] };
      };
      const hold = (a: any) => {
          busy = true;
          WD.lock = true;
          WD.btn(null);
          WD.btn2(null);
          WD.halt(a);
          WD.face(a, h);
          WD.face(h, a);
        },
        free = (a: any) => {
          a.w8 = 2;
          busy = false;
          WD.lock = false;
        };
      const tell = async (x: any, r: any, _w?: any) => {
        const t = r.t.replace('{x}', nm(r.w));
        await U.say(x, t, 'smirk');
        U.log(tt('comp.court.82', { name: x.name, t }), tt('comp.court.83'));
        if (r.ev && !(await got(r.w.i, r.ev, WHY[r.ev](r.w))) && !g.ev.some((e: any) => e.who === r.w.i && e.t === r.ev)) U.toast(tt('comp.court.84'), 2000);
        if (boss && r.ev === 'bribe') r.w.known8 = g.k;
      };
      const talk = async (a: any) => {
        const x = a.p;
        hold(a);
        a.tk = 1;
        S.n--;
        S.acts.tk = 1;
        se('chip', 0.4);
        const rp = RL.repay(g, x);
        if (rp === 'fo') {
          await U.say(x, L9(x, 'fo'), 'normal');
          x.rel[0] = Math.max(0, x.rel[0] - 0.04);
        }
        if (rp === 'th') {
          await U.say(x, L9(x, 'th'), 'smile');
          const r = rumour(x, true);
          if (r.ev) {
            await tell(x, r);
          } else {
            const n = ri(14 * sea(g));
            x.gold = Math.max(0, x.gold - n);
            me.gold += n;
            se('coin2');
            U.top();
            U.toast(tt('comp.court.85', { name: x.name, n }), 2200);
          }
        }
        const nP = g.ev.findIndex((e: any) => e.who === pr.i),
          nX = g.ev.findIndex((e: any) => e.who === x.i),
          c = ri(8 * sea(g)),
          op: any = [];
        if (boss && nX >= 0) op.push(['q', tt('comp.court.86'), tt('comp.court.87')]);
        if (!boss && nP >= 0 && x === sn) op.push(['s', tt('comp.court.88'), tt('comp.court.89')]);
        if (!boss && nP >= 0 && RL.head(x) && !g.turned[x.i]) op.push(['j', tt('comp.court.90'), tt('comp.court.91')]);
        op.push(['c', tt('comp.court.92'), tt('comp.court.95', { v: boss ? tt('comp.court.93') : tt('comp.court.94'), c }), !boss && me.gold < c]);
        op.push(['r', tt('comp.court.96')]);
        op.push(['h', boss ? tt('comp.court.97') : tt('comp.court.98')]);
        if (op.length < 4) op.push(boss ? ['o', tt('comp.court.99')] : ['b', tt('comp.court.100')]);
        const v = await panel(x, L8(x, x.t < 45 && !boss ? 'bh' : 'hi'), 'normal', op.slice(0, 4));
        if (v === 'c') {
          if (boss) {
            RL.scatter(g, c);
            x.t = Math.min(97, x.t + 3);
          } else {
            me.gold -= c;
          }
          x.gold += c;
          RL.kind(g, x, me, c);
          se('coin2');
          U.top();
          await U.say(x, L9(x, 'gs'), 'smile');
          U.log(tt('comp.court.101', { name: x.name, c }), tt('comp.court.102'));
        }
        if (v === 'r') {
          x.rel[0] = Math.min(1, x.rel[0] + 0.02);
          await tell(x, rumour(x));
        }
        if (v === 'h') {
          x.rel[0] = Math.min(1, x.rel[0] + 0.04);
          if (boss) {
            x.t = Math.min(97, x.t + 6);
            g.S = Math.min(97, g.S + 1.5);
            if (x === sn) g.W -= 8;
          }
          await U.say(x, boss ? L8(x, 'fl') : L9(x, 'pr'), 'smile');
          if (x.bag > 0 && R() < 0.22 + (1 - x.read) * 0.35) {
            await U.say(x, L8(x, 'gu'), 'pale');
            await got(x.i, 'steal', tt('comp.court.103', { name: x.name, v: WHY.steal(x) }));
          }
        }
        if (v === 'b') {
          const ok = x.i !== g.dogI && R() < 0.3 + (55 - x.t) / 60 + x.rel[0] * 0.5 - x.rel[pr.i] * 0.3;
          await U.say(x, L9(x, ok ? 'by' : 'bn'), ok ? 'smirk' : 'wary');
          if (ok) {
            x.rel[0] = Math.min(1, x.rel[0] + 0.09);
            if (pr.bag > 0 && R() < 0.3) await got(pr.i, 'steal', WHY.steal(pr));
          } else if (x.sch > 0.4 || x.i === g.dogI) {
            S.fav -= 3;
            S.leak = x;
          }
        }
        if (v === 'o') {
          g.S -= 4;
          x.rel[0] = Math.max(0, x.rel[0] - 0.1);
          g.W += 3;
          const b = x.bag;
          if (b) {
            x.bag = 0;
            g.co.cash += b;
            g.leak = Math.max(0, g.leak);
            U.top();
            await U.say(x, L8(x, 'ac'), 'pale');
            await U.big(`<small>${tt('comp.court.104', { name: x.name })}</small>${tt('comp.court.105', { b })}`, 2400);
          } else await U.say(x, L9(x, 'wb'), 'pale');
        }
        if (v === 'q') {
          await U.say(x, L8(x, 'ac'), 'pale');
          const r = RL.tell(g, nX, me);
          g.W -= 6;
          F.evs();
          U.top();
          await U.big(`<small>${tt('comp.court.108', { name: x.name })}</small>${r.b ? r.b + ` ${tt('comp.court.106')}` : tt('comp.court.107')}`, 2200);
        }
        if (v === 's') {
          const k = RL.toSen(g, nP, me);
          F.evs();
          if (k === 'leak') {
            await U.say(sn, L8(sn, 'sA'), 'smirk');
            await U.big(`<small>${tt('comp.court.109')}</small>${tt('comp.court.110')}<small>${tt('comp.court.111')}</small>`, 3000);
          } else {
            await U.say(sn, L8(sn, k === 'split' ? 'sB' : 'sT'), k === 'split' ? 'anger' : 'smirk');
            await U.big(k === 'split' ? `<small>${tt('comp.court.112')}</small>${tt('comp.court.113')}` : `<small>${tt('comp.court.114')}</small>${tt('comp.court.115')}`, 2600);
          }
          U.log(tt('comp.court.117', { v: k === 'leak' ? tt('comp.court.116') : '' }), tt('comp.court.74'));
        }
        if (v === 'j') {
          const ok = RL.show(g, x, me);
          await U.say(x, L8(x, ok ? 'mT' : 'mN'), ok ? 'smirk' : 'wary');
          U.toast(ok ? tt('comp.court.118', { name: x.name }) : tt('comp.court.119', { name: x.name }), 2400);
          U.log(tt('comp.court.122', { name: x.name, v: ok ? tt('comp.court.120') : tt('comp.court.121') }), tt('comp.court.123'));
        }
        U.top();
        free(a);
      };

      // ---- 列：社員として、社長にゴマをする ----
      const leave = (a: any) => {
        a.busy = 0;
        a.sp = 218;
        WD.go(a, 'hub', 330 + R() * 600, 560);
      };
      const audience = async () => {
        hold(P0);
        WD.aim = null;
        S.acts.q = 1;
        await Promise.race([WD.go(h, 'pres', ...spot(LN.length)), U.sleep(3000)]);
        h.dir = 1;
        U.clk(tt('comp.court.124', { name: pr.name }));
        const M = MOOD[g.mood] || MOOD.good;
        let prev: any = null;
        await U.say(null, M[1]);
        for (let i = 0; i < LN.length; i++) {
          const a = LN[i],
            x = a.p,
            ap = RL.npcAp(g, x),
            w = RL.woo(g, x, ap, prev);
          RL.useAp(x, ap);
          a.bow = 0.8;
          se('chip', 0.4);
          await U.say(null, tt('comp.court.125', { name: x.name, v: DID[ap] }));
          await U.say(pr, L9(pr, w.dup === 1 && w.r < 2 ? 'ag' : ['b', 'm', 'g'][w.r] + (w.r === 1 ? 0 : i % 2)), ['wary', 'normal', 'smile'][w.r]);
          x.t = Math.max(3, Math.min(97, x.t + [-2, 0.5, 2.5][w.r]));
          WD.pop(a.x, a.y - 150, w.r === 2 ? '♥' : w.r ? '……' : '✕', w.r === 2 ? '#ff9ab0' : '#cfd6f3', 42);
          if (w.r === 2) se('ok', 0.5);
          else if (!w.r) se('ng', 0.5);
          prev = ap;
          a.bow = 0;
          leave(a);
          for (let j = i + 1; j < LN.length; j++)
            WD.go(LN[j], 'pres', ...spot(j - i - 1)).then(() => {
              LN[j].dir = 1;
            });
          WD.go(h, 'pres', ...spot(LN.length - i - 1)).then(() => {
            h.dir = 1;
          });
          await U.sleep(450);
        }
        await wait(() => !h.path, 2);
        h.dir = 1;
        h.bow = 0.3;
        const nO = g.ev.findIndex((e: any) => e.who !== pr.i),
          A = RL.woo3(g, me, prev);
        if (nO >= 0 && !A.includes('tell') && R() < 0.75) A[2] = 'tell';
        const tx = nO >= 0 ? g.people[g.ev[nO].who] : pick(RL.on(g).filter((x: any) => x.i && x !== pr)),
          c = RL.giftCost(g);
        const v = await panel(
          pr,
          tt('comp.court.126'),
          M[0],
          A.map((k: any) => [k, pick(SAY[k] as string[]).replace('{x}', tx.name), k === 'gift' ? tt('comp.court.127', { c }) : k === 'tell' && nO >= 0 ? tt('comp.court.128') : '']),
        );
        const w = RL.woo(g, me, v, prev);
        RL.useAp(me, v);
        if (v === 'tell' && nO >= 0) w.r = Math.max(1, w.r);
        if (v === 'gift') {
          me.gold -= c;
          U.top();
        }
        h.bow = 0.8;
        await U.say(pr, L9(pr, w.dup && w.r < 2 ? 'ag' : w.r === 1 ? 'm0' : (w.r ? 'g' : 'b') + (R() < 0.5 ? 0 : 1)), ['wary', 'normal', 'smile'][w.r]);
        S.fav += RL.HF[w.r];
        S.woo = w.r;
        se(['ng', 'tick', 'ok'][w.r], 0.7);
        WD.pop(h.x, h.y - 150, ['✕', '♥', '♥♥'][w.r], w.r ? '#ff9ab0' : '#cfd6f3', 46);
        U.toast([tt('comp.court.129'), tt('comp.court.130'), tt('comp.court.131')][w.r], 1900);
        U.log(tt('comp.court.135', { v: DID[v], v2: [tt('comp.court.132'), tt('comp.court.133'), tt('comp.court.134')][w.r] }), tt('comp.court.136'));
        if (v === 'ask' && w.r === 2) {
          const n = ri(13 * sea(g));
          g.leak += n;
          me.gold += n;
          se('coin2');
          U.top();
          U.toast(tt('comp.court.137', { n }), 2200);
        }
        if (v === 'tell') {
          if (nO >= 0) {
            const e = g.ev[nO],
              r = RL.tell(g, nO, me);
            F.evs();
            se('warn');
            await U.say(tx, L8(tx, 'ac'), 'pale');
            if (e.t === 'bribe') g.W -= 14;
            await U.big(`<small>${tt('comp.court.139')}</small>${tt('comp.court.140', { name: tx.name })}<small>${r.b ? tt('comp.court.138', { b: r.b }) : ''}</small>`, 2600);
            U.log(tt('comp.court.141', { name: tx.name }), tt('comp.court.139'));
            U.top();
          } else {
            if (w.r) tx.t = Math.max(3, tx.t - 6);
            if (R() < 0.4) {
              tx.rel[0] = Math.max(0, tx.rel[0] - 0.15);
              U.toast(tt('comp.court.142', { name: tx.name }), 2200);
            }
          }
        }
        if (w.r === 2 && pr.bag > 0 && R() < 0.25 && !g.ev.some((e: any) => e.who === pr.i)) {
          await U.say(pr, L9(pr, 'sl'), 'smirk');
          await got(pr.i, 'steal', tt('comp.court.143', { v: WHY.steal(pr) }));
        }
        h.bow = 0;
        S.qd = 1;
        await U.sleep(300);
        P0.busy = 0;
        busy = false;
        WD.lock = false;
      };
      // 靴みがき：指でこするほど光る。きれいなほど、お小遣いが増える
      const shine = async () => {
        const v = await F.shoe(pr),
          n = ri((v > 0.9 ? 16 : v > 0.6 ? 10 : 4) * sea(g));
        S.fav += v > 0.9 ? 3 : v > 0.6 ? 1.5 : 0;
        g.leak += n;
        me.gold += n;
        U.top();
        se('coin2');
        await U.big(
          `<div class="rep"><img src="${U.pic(pr, v > 0.6 ? 'smirk' : 'wary')}" alt=""><div>${v > 0.9 ? tt('comp.court.144') : v > 0.6 ? tt('comp.court.145') : tt('comp.court.146')}<small>${tt('comp.court.147', { n })}</small></div></div>`,
          2600,
        );
        U.log(tt('comp.court.148', { n }), tt('comp.court.149'));
      };

      // ---- 列：社長として、1人ずつ話を聞く ----
      const court = async () => {
        busy = true;
        WD.lock = true;
        WD.btn(null);
        WD.btn2(null);
        WD.aim = null;
        S.acts.q = 1;
        await Promise.race([WD.go(h, 'pres', 640, 350), U.sleep(3000)]);
        h.path = null;
        h.x = 640;
        h.y = 303;
        h.sit = 1;
        h.dir = 0;
        U.clk(tt('comp.court.150'));
        const prev: any = [],
          used: any = [];
        for (let i = 0; i < LN.length; i++) {
          const a = LN[i],
            x = a.p;
          await wait(() => !a.path, 3);
          a.dir = 1;
          const t = RL.topic(g, x, used),
            who = pick(RL.on(g).filter((z: any) => z.i && z !== x && z.bag > 0)) || pick(RL.on(g).filter((z: any) => z.i && z !== x));
          used.push(t);
          const A = RL.ans3(t),
            c = ri(8 * sea(g)),
            ln = t === 'praise' ? L8(x, 'fl') : L9(x, t, who);
          if (x.prm != null && t !== 'pay') await U.say(x, tt('comp.court.151'), 'wary');
          se('chip', 0.4);
          a.bow = 0.5;
          const v = await panel(
              x,
              ln,
              EX[t],
              A.map((k: any) => [k, pick(ANS[k]), k === 'coin' ? tt('comp.court.152', { c }) : k === 'steal' ? tt('comp.court.153', { v: ri(12 * sea(g)) }) : '']),
              LN.length - i - 1 ? tt('comp.court.154', { v: LN.length - i - 1 }) : '',
            ),
            r = RL.hear(
              g,
              x,
              v,
              prev,
              LN.slice(i + 1).map((z: any) => z.p),
              t === 'tell' ? who : undefined,
            );
          prev.push(v);
          a.bow = 0;
          // 本心を隠すのがうまい人は、不満でも笑って見せる
          const mask = r.r === 0 && x.sch > 0.55;
          if (r.shoe) {
            a.bow = 0.7;
            for (let k = 0; k < 8; k++) WD.spark(640 + R() * 40 - 20, 336, 1, '#fff6c8');
            se('paper', 0.4);
          }
          await U.say(x, L9(x, r.r || mask ? 'wg' : 'wb'), mask ? 'smirk' : ['wary', 'normal', 'smile'][r.r]);
          if (mask) await U.say(null, tt('comp.court.155', { name: x.name }));
          se(['ng', 'tick', 'ok'][r.r], 0.6);
          WD.pop(a.x, a.y - 150, [tt('comp.court.156'), tt('comp.court.157'), tt('comp.court.158')][r.r], ['#ff8c80', '#e8e8e8', '#9adcff'][r.r], 34);
          U.log(tt('comp.court.162', { name: x.name, v: ANS[v][0], v2: [tt('comp.court.159'), tt('comp.court.160'), tt('comp.court.161')][r.r] }), tt('comp.court.150'));
          U.top();
          if (r.back) await U.big(`<small>${tt('comp.court.163', { name: x.name })}</small>${tt('comp.court.164', { back: r.back })}`, 2400);
          if (r.gain) {
            se('coin2');
            U.toast(tt('comp.court.165', { gain: r.gain }), 2200);
          }
          if (r.env != null) {
            await U.say(g.people[r.env], v === 'coin' ? tt('comp.court.166') : tt('comp.court.167'), 'wary');
            U.toast(tt('comp.court.168'), 1900);
          }
          if (x.i === g.traitor && r.r === 2 && R() < 0.35) U.toast(tt('comp.court.169', { name: x.name }), 2600);
          leave(a);
          for (let j = i + 1; j < LN.length; j++)
            WD.go(LN[j], 'pres', ...spot(j - i - 1)).then(() => {
              LN[j].dir = 1;
            });
          await U.sleep(500);
        }
        if (rest.length) {
          RL.waited(g, rest);
          await U.say(
            null,
            tt('comp.court.171', {
              v: rest
                .slice(0, 2)
                .map((x: any) => x.name)
                .join(tt('comp.court.170')),
            }),
          );
        }
        h.sit = 0;
        h.y = 352;
        S.qd = 1;
        busy = false;
        WD.lock = false;
      };
      // 寝たふり：眠っていると思った人が、本音をこぼす
      const fake = async () => {
        busy = true;
        WD.lock = true;
        WD.btn(null);
        WD.btn2(null);
        S.n--;
        S.nap = 1;
        await Promise.race([WD.go(h, 'pres', 420, 500), U.sleep(2500)]);
        h.nap = 1;
        h.x = 236;
        h.y = 520;
        h.zy = 521;
        const C = WD.A.filter((z: any) => z.i && !z.busy),
          foe = C.filter((z: any) => z.p.i === g.traitor || z.p.rel[0] < 0.4),
          a: any = foe.length && R() < 0.75 ? pick(foe) : pick(C.length ? C : LN);
        a.busy = 1;
        a.sp = 330;
        await U.sleep(500);
        await Promise.race([WD.go(a, 'pres', 480, 470), U.sleep(4200)]);
        WD.face(a, h);
        const x = a.p,
          bad = x.i === g.traitor || x.rel[0] < 0.4;
        await U.say(x, bad ? L8(x, 'bh') : tt('comp.court.172'), bad ? 'smirk' : 'smile');
        if (x.i === g.traitor && R() < 0.6) {
          await got(x.i, 'bribe', WHY.bribe(x));
          x.known8 = g.k;
        }
        h.nap = 0;
        h.zy = 0;
        h.x = 430;
        h.y = 500;
        a.busy = LN.includes(a) ? 1 : 0;
        a.sp = 218;
        busy = false;
        WD.lock = false;
      };

      const ctx: any = {
        S,
        pr,
        P0,
        h,
        ac: F.ac,
        got,
        shine,
        fav: (v: any) => {
          S.fav += v;
        },
      };
      const scene = async () => {
        S.sc = 1;
        busy = true;
        WD.lock = true;
        WD.btn(null);
        WD.btn2(null);
        WD.aim = null;
        WD.held = false;
        if (boss) {
          if (h.y > 470 || h.x > 820 || h.x < 460) await Promise.race([WD.go(h, 'pres', 640, 352), U.sleep(3000)]);
          h.dir = 0;
        } else {
          await Promise.race([WD.go(h, 'pres', 520, 480), U.sleep(3000)]);
          h.dir = 1;
        }
        await OF.S[SK].run(g, ctx);
        U.top();
        F.evs();
        WD.A.forEach((a: any) => {
          a.bow = 0;
          if (a !== P0 && a.i && a.busy && !LN.includes(a)) leave(a);
        });
        LN.forEach((a: any, i: any) => {
          if (!S.qd)
            WD.go(a, 'pres', ...spot(i)).then(() => {
              a.dir = 1;
            });
        });
        busy = false;
        WD.lock = false;
      };
      const near = (r: any, x: any, y: any, d = 86) => h.room === r && H(h.x - x, h.y - y) < d;
      const what = () => {
        if (!S.qd && (boss ? near('pres', 640, 350, 84) || near('pres', 640, 396, 60) : h.room === 'pres' && Math.abs(h.x - 640) < 110 && h.y > 380))
          return { id: 'q', t: boss ? tt('comp.court.173') : tt('comp.court.174'), press: boss ? court : audience };
        if (h.room === 'hub' && Math.abs(h.x - 640) < 235 && Math.abs(h.y - 450) < 118) return { id: 'end', t: tt('comp.court.175'), press: finish };
        if (near(G[0], G[1], G[2]) && me.bag < base + cap - 0.5) return { id: 'grab', t: me.rot > 0.55 ? tt('comp.court.176') : tt('comp.court.177'), hold: grab };
        if (boss && !S.nap && S.n > 0 && near('pres', 420, 480, 84)) return { id: 'nap', t: tt('comp.court.178'), press: fake };
        if (near('hub', 1002, 300, 80)) return { id: 'shop', t: tt('comp.court.179'), press: () => F.shop() };
      };
      const who = () =>
        S.n > 0 &&
        WD.A.filter((a: any) => a.i && a !== P0 && !a.busy && !a.tk && a.room === h.room && H(a.x - h.x, a.y - h.y) < 120).sort(
          (a: any, b: any) => H(a.x - h.x, a.y - h.y) - H(b.x - h.x, b.y - h.y),
        )[0];
      WD.A.forEach((a: any) => {
        a.tk = 0;
      });
      F.evs();
      let cur: any = null;
      if (rest.length === 0 && boss) S.easy = 1;
      WD.over = (cx: any) => {
        if (h.room === G[0] && me.bag < base + cap - 0.5) {
          const y = G[2] - (boss ? 110 : 84) + Math.sin(WD.t * 4) * 5;
          if (boss) WD.txt(tt('comp.court.180'), G[1], y - 34, 22, '#ffe9a8');
          else {
            WD.box(G[1] - 28, y - 17, 56, 34, 4, '#f3e2b4', '#7a4a18', 3);
            cx.beginPath();
            cx.moveTo(G[1] - 28, y - 17);
            cx.lineTo(G[1], y + 3);
            cx.lineTo(G[1] + 28, y - 17);
            cx.stroke();
          }
        }
        if (me.bag > 0 && !WD.lock) WD.txt(tt('comp.court.181', { v: ri(me.bag) }), h.x, h.y + 26, 22, '#ffe27a');
        if (S.n > 0 && !WD.lock)
          WD.A.forEach((a: any) => {
            if (a.i && a !== P0 && !a.busy && !a.tk && a.room === WD.room && !(a.bs > 0)) {
              const y = a.y - 172 + Math.sin(WD.t * 4 + a.p.i) * 4;
              WD.box(a.x - 20, y - 14, 40, 26, 9, '#fffaf0', '#3a2414', 2);
              WD.txt('…', a.x, y - 4, 24, '#3a2414', '', 0);
            }
          });
      };
      WD.tick = (dt: any) => {
        if (!dt) return;
        WD.A.forEach((a: any) => {
          if (a.i && a !== P0 && !a.busy) others(a, dt);
          a.wag = isFinite(a.x) && a.room === 'pres';
        });
        if (busy || WD.lock) {
          WD.btn(null);
          WD.btn2(null);
          return;
        }
        U.clk(tt('comp.court.184', { v: S.n > 0 ? tt('comp.court.182', { n: S.n }) : tt('comp.court.183') }));
        if (!S.sc && h.room === 'pres' && (S.st = (S.st || 0) + dt) > (boss ? 0.8 : 0.25)) return void scene();
        S.sc && (S.qd || !boss) ? F.aim('hub', 640, 560) : F.aim('pres', 640, boss ? 380 : 560);
        h.slow = 1;
        h.bow = 0;
        cur = what() || null;
        F.cur = cur;
        const t = who();
        if (stick > 0 && (!WD.held || hid !== 'grab')) {
          stick -= dt;
          if (cur && cur.id === 'grab') {
            const s0 = stick;
            grab(dt);
            stick = s0;
            if (!stk) {
              stk = 1;
              WD.pop(h.x, h.y - 160, tt('comp.court.185'), '#ff9a7a', 32, 1.5);
            }
          }
        }
        if (!cur && t) cur = F.cur = { id: 'talk', t: tt('comp.court.186'), press: () => talk(t) };
        if (cur) {
          WD.btn(cur.t, () => {
            hid = cur.id;
            if (cur.press) cur.press();
          });
          if (WD.held && cur.hold && hid === cur.id) cur.hold(dt);
        } else WD.btn(null);
        if (!WD.held) hid = null;
        if (t && cur.id !== 'talk')
          WD.btn2(tt('comp.court.186'), () => {
            se('ok', 0.4);
            talk(t);
          });
        else WD.btn2(null);
      };
      WD.lock = false;
      U.clk('');
      const finish = async () => {
        WD.lock = true;
        WD.tick = null;
        WD.held = false;
        WD.btn(null);
        WD.btn2(null);
        WD.gate = WD.over = WD.aim = null;
        WD.A.forEach((a: any) => {
          WD.halt(a);
          a.bow = a.bs = a.sit = a.nap = a.zy = a.busy = 0;
        });
        h.hold = null;
        h.slow = 1;
        h.stun = 0;
        $('#cmd').hidden = true;
        if (S.leak) await U.say(null, tt('comp.court.187', { name: S.leak.name }));
        WD.dyn = [];
        $('#evb').hidden = true;
        S.on = 0;
        se('bell', 0.7);
        const hf = S.fav > 0 ? 10 * (1 - Math.exp(-S.fav / 8)) : Math.max(-9, S.fav);
        done({ hf, S });
      };
      S.finish = finish;
    });
}
