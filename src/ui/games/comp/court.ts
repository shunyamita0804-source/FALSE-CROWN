import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import * as FACT from './facts';
import { $, img, FR, FX, OF, U, WD, called, depName, line, raw, short } from './ctx';
import { speak } from './voice';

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
  /** hush＝text が台詞ではなく様子の説明の時（声を付けない） */
  const panel = (FX.TK = (p: any, text: any, ex: any, opts: any, foot = '', hush = false) => {
    const e = $('#cmd');
    e.className = 'tk9';
    e.innerHTML = `<img class="pt" src="${U.pic(p, ex)}" alt=""><div class="bx"><b>${nm(p)}${p.role ? `<small>${short(p)}</small>` : ''}</b><p>${text}</p></div><div class="op9">${opts.map((o: any) => `<button data-v="${o[0]}" ${o[3] ? 'disabled' : ''}>${o[1]}${o[2] ? `<small>${o[2]}</small>` : ''}</button>`).join('')}</div>${foot ? `<i class="ft">${foot}</i>` : ''}`;
    e.hidden = false;
    speak(hush ? null : p, U.cut1(text)[0] ?? '', ex);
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
  /** 自分の部署の話。部署を持たない専務は言わない */
  const DEPS = tt('comp.court.9');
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
    e.innerHTML = L.map((v: any) => `<span>${U.face(g.people[v.who])}<b>${({ steal: tt('comp.court.70'), pact: tt('comp.court.71'), bribe: tt('comp.court.72') } as any)[v.t]}<small>${F.use(v.who, 1)}</small></b></span>`).join('');
  };
  /** 弱みの使い道：だれの所へ行けばよいか */
  F.use = (who: number, brief = 0) => {
    const g = U.g,
      me = g.people[0],
      k = me.role === 'pres' ? 'self' : who === RL.pres(g).i ? (me.role === 'sen' ? 'board' : 'down') : 'tell';
    return tt(`comp.use.${k}${brief ? '.s' : ''}`);
  };
  const got = (F.gotEv = async (who: any, t: any, txt: any) => {
    const g = U.g;
    if (!RL.addEv(g, who, t)) return false;
    se('jingle', 0.6);
    F.evs();
    await U.big(`<div class="wk9"><small>${tt('comp.court.73')}</small><div>${U.face(g.people[who])}<b>${nm(g.people[who])}</b></div><p>${txt}</p><p class="us9">${F.use(who)}</p></div>`, 5200);
    U.log(txt, tt('comp.court.74'));
    return true;
  });
  const WHY: any = { steal: (x: any) => tt('comp.court.75', { name: x.name }), pact: () => tt('comp.court.76'), bribe: (x: any) => tt('comp.court.77', { name: x.name }) };

  /** 自由時間に集めた分が、月の信頼に足す量 */
  F.hfOf = (v: number) => (v > 0 ? 10 * (1 - Math.exp(-v / 8)) : Math.max(-9, v));
  // ---- 仕事と会議の間 ----
  F.run = (g: any) =>
    new Promise((done: any) => {
      const me = g.people[0],
        pr = RL.pres(g),
        sn = RL.sen(g),
        boss = me === pr,
        P0 = F.ac(pr),
        h = WD.hero;
      const S: any = (F.S = { n: 3, fav: 0, got: 0, boss, acts: {}, on: 1, t: 0, paid: !RL.dep(me), col: {}, put: me !== sn });
      let busy = false;
      const plan = RL.thieves(g);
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
        /** 列の立つ所：縦に重なって頭しか見えなくならないよう、左右に互い違いに並ぶ */
        spot = (i: any) => [i % 2 ? 704 : 640, 396 + i * 58];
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
        WD.seat(P0);
        if (OF.S[SK].pre) OF.S[SK].pre({ P0 });
        S.zz = P0.nap;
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
        if ((a.p.act === 'work' && R() < 0.6) || (a.p === sn && R() < 0.5)) F.toDesk(a);
        else {
          const q = R() < 0.5 ? 'rest' : 'hub',
            [x, y]: any = pos(q);
          WD.go(a, q, x + R() * 60 - 30, y + R() * 30 - 15);
        }
        a.w8 = 6 + R() * 7;
      };

      // ---- 上納箱：仕事の後に納め、専務が集めて会議室の箱へ入れる。1か月に1回だけ、だれでも盗める ----
      const DEPS3 = RL.DEP,
        own = RL.dep(me),
        // 1か月に取れる上限
        cap = Math.max(1, Math.floor(RL.honey(g, me) * 1.15)),
        /** 箱に触っている所を見た。自分の部署の人の納金は、だまって記録に残す */
        spy = (x: any, d: any) => {
          if (h.room !== F.BX[d][0] || !RL.see(g, me, x, d)) return;
          const v = { d: depName(d), name: x.name };
          U.log(tt(x === sn ? 'comp.seen.sen' : 'comp.seen.log', v), tt('comp.seen.k'));
          if (RL.dep(x) !== d) U.toast(tt('comp.seen.t', { t: tt(x === sn ? 'comp.seen.sen' : 'comp.seen.log', v) }), 2600);
        },
        /** NPC が箱の前へ行って、少しの間さわる */
        touch = async (a: any, d: any, ms: number, f: () => void) => {
          a.busy = 1;
          const [r, x, y] = F.BX[d],
            side = (a.p.i % 2 ? 1 : -1) * 34;
          await Promise.race([WD.go(a, r, x + side, y), U.sleep(9000)]);
          if (!S.on) return;
          a.dir = 1;
          a.bow = 0.32;
          // 納める人も盗む人も、ふたは同じように開く（ふたでは見分けられない）
          WD.lid[r] = (WD.lid[r] ?? 0) + 1;
          for (let i = 0; i < 3 && S.on; i++) {
            if (h.room === r) se('chip', 0.35);
            await U.sleep(ms / 3);
          }
          WD.lid[r]--;
          if (!S.on) return;
          f();
          a.bow = 0;
          a.busy = 0;
          a.w8 = 0.4;
        },
        /** 計画どおりに盗む。先に専務が集めてしまった箱からは盗めない */
        rob0 = (z: any, L?: any[]) => {
          if (z.done) return;
          z.done = 1;
          if (z.d !== 'safe' && S.col[z.d]) return;
          RL.steal(g, z, L);
        },
        inRoom = (r: string, x: any) => WD.A.filter((a: any) => a.i && a.p !== x && a.room === r).map((a: any) => a.p),
        jobs: { t: number; a: any; f: () => void }[] = [];
      WD.A.forEach((a: any) => {
        const d = a.i && RL.dep(a.p);
        if (d && !LN.includes(a)) jobs.push({ t: 0.6 + R() * 5, a, f: () => touch(a, d, 1100, () => spy(a.p, d)) });
      });
      plan.forEach((z: any) => {
        const a = F.ac(z.x);
        // 社長は自分の金庫、専務は集める時に盗む
        if (!a || z.d === 'safe' || z.x === sn) return;
        jobs.push({
          t: 7 + R() * 9,
          a,
          f: () =>
            touch(a, z.d, 2600, () => {
              spy(z.x, z.d);
              rob0(z, inRoom(F.BX[z.d][0], z.x).filter(() => R() < 0.6));
            }),
        });
      });
      const gather = async (a: any) => {
        for (const d of RL.shuf([...DEPS3])) {
          if (!S.on) return;
          const z: any = plan.find((q: any) => q.x === sn && q.d === d);
          await touch(a, d, z ? 2400 : 900, () => {
            if (z) {
              spy(sn, d);
              rob0(z, inRoom(F.BX[d][0], sn).filter(() => R() < 0.6));
            }
            S.col[d] = 1;
          });
        }
        if (S.on) await touch(a, 'hub', 900, () => {});
      };
      const pay = async () => {
        busy = WD.lock = true;
        WD.btn(null);
        h.dir = 1;
        const n = ri((me.e[g.k] ?? 0) * (g.slump ? RL.P.slumpX : 1));
        WD.coins(F.BX[own!][1], F.BX[own!][2] - 40, 8);
        se('coin2');
        U.toast(tt('comp.box.paid', { n, d: depName(own!) }), 2000);
        S.paid = true;
        await U.sleep(500);
        busy = WD.lock = false;
      };
      const rob = async (d: any) => {
        busy = WD.lock = true;
        WD.btn(null);
        WD.btn2(null);
        const r = await F.snatch(d === 'safe', d === 'safe' ? cap : Math.max(1, Math.min(cap, RL.boxOf(g, d))), inRoom(h.room, me).filter((x: any) => d !== 'safe' || x !== pr));
        if (r.n) {
          S.got += RL.take(g, me, r.n, d);
          S.acts.grab = 1;
          U.bag();
          lux();
          if (r.by) {
            RL.see(g, r.by, me, d);
            const a = F.ac(r.by);
            if (a) a.tk = 0;
            S.n = Math.max(1, S.n);
            U.toast(tt('comp.saw.t', { name: r.by.name }), 3600);
          } else U.toast(tt('comp.box.took', { n: r.n }), 2400);
        }
        busy = WD.lock = false;
      };
      const collect = async (d: any) => {
        busy = WD.lock = true;
        WD.btn(null);
        WD.btn2(null);
        h.dir = 1;
        const at = F.BX[d];
        WD.coins(at[1], at[2] - 40, 10);
        se('coin2');
        if (d === 'hub') {
          S.put = true;
          U.toast(tt('comp.box.done'), 2200);
        } else S.col[d] = 1;
        await U.sleep(500);
        busy = WD.lock = false;
      };

      // ---- 話しかける ----
      // うわさ：何を話すかは facts.ts で決める
      const rumour = (x: any, sure = false) => {
        const r = FACT.rumour(g, x, sure);
        return { t: raw(x, r.k), w: r.w as any, ev: r.ev };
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
          a.w8 = 4 + R() * 3; // 話し終えて、すぐには歩き出さない
          busy = false;
          WD.lock = false;
        };
      const tell = async (x: any, r: any, _w?: any) => {
        const t = r.t.replace('{x}', called(x, r.w));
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
          const r = rumour(x, true);
          // 教える話がある時だけ「1つ教えます」と言う。無い時は、お金を渡す時の言葉
          await U.say(x, L9(x, r.ev ? 'th' : 'gv'), 'smile');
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
        const wit = RL.seer(g) === x,
          hc = RL.hushCost(g);
        if (wit) op.push(['z', tt('comp.saw.hush'), tt('comp.court.95', { v: tt('comp.court.94'), c: hc }), me.gold < hc]);
        if (boss && nX >= 0) op.push(['q', tt('comp.court.86'), tt(g.ev[nX].t === 'steal' ? 'comp.court.87' : 'comp.court.plot.s')]);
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
        if (v === 'z') {
          RL.hush(g, x, me);
          se('coin2');
          U.top();
          await U.say(x, L9(x, 'gs'), 'smirk');
          U.toast(tt('comp.saw.ok', { name: x.name }), 2600);
          U.log(tt('comp.saw.log', { name: x.name, n: hc }), tt('comp.court.102'));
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
            S.leak = x;
          }
        }
        if (v === 'o') {
          g.S -= 4;
          x.rel[0] = Math.max(0, x.rel[0] - 0.1);
          g.W += 3;
          const b = RL.drain(g, x);
          if (b) {
            g.co.cash += b;
            U.top();
            await U.say(x, L8(x, 'ac'), 'pale');
            await U.big(`<small>${tt('comp.court.104', { name: x.name })}</small>${tt('comp.court.105', { b })}`, 2400);
          } else await U.say(x, L9(x, 'wb'), 'pale');
        }
        if (v === 'q') {
          const t = g.ev[nX].t;
          await U.say(x, line(x, FACT.caughtKey(t, x.bag)), 'pale');
          RL.tell(g, nX, me);
          const b = t === 'steal' ? RL.drain(g, x) : 0;
          g.co.cash += b;
          if (b) x.caught = 1;
          g.W -= 6;
          F.evs();
          U.top();
          if (t !== 'steal') await U.big(`<small>${tt('comp.court.plot.t', { name: x.name })}</small>${tt('comp.court.plot.r')}`, 2200);
          else await U.big(`<small>${tt('comp.court.108', { name: x.name })}</small>${b ? b + ` ${tt('comp.court.106')}` : tt('comp.court.107')}`, 2200);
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
          await U.say(pr, line(pr, FACT.wooKey(w, i % 2)), ['wary', 'normal', 'smile'][w.r]);
          x.t = Math.max(3, Math.min(97, x.t + [-2, 0.5, 2.5][w.r]));
          WD.pop(a.x, a.y - 150, w.r === 2 ? '♥' : w.r ? '……' : tt('comp.stage.no9'), w.r === 2 ? '#ff9ab0' : '#cfd6f3', 42);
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
          tip = nO < 0 ? RL.tips(g)[0] : undefined,
          A = RL.woo3(g, me, prev);
        if ((nO >= 0 || tip) && !A.includes('tell') && (tip || R() < 0.75)) A[2] = 'tell';
        const tx = nO >= 0 ? g.people[g.ev[nO].who] : tip ? g.people[tip.who] : pick(RL.on(g).filter((x: any) => x.i && x !== pr)),
          c = RL.giftCost(g);
        const v = await panel(
          pr,
          line(pr, '0me'),
          M[0],
          A.map((k: any) => [k, (k === 'tell' && tip ? tt('comp.court.tipsay', { d: depName(tip.d) }) : pick((SAY[k] as string[]).filter((z) => z !== DEPS || !!RL.dep(me)))).replace('{x}', tx.name), k === 'gift' ? tt('comp.court.127', { c }) : k === 'tell' && (nO >= 0 || tip) ? tt(tip ? 'comp.court.tip' : 'comp.court.128') : '']),
        );
        const w = RL.woo(g, me, v, prev);
        RL.useAp(me, v);
        if (v === 'tell' && (nO >= 0 || tip)) w.r = Math.max(1, w.r);
        if (v === 'gift') {
          me.gold -= c;
          U.top();
        }
        h.bow = 0.8;
        await U.say(pr, line(pr, FACT.wooKey(w, R() < 0.5 ? 0 : 1)), ['wary', 'normal', 'smile'][w.r]);
        S.fav += RL.HF[w.r];
        U.trust();
        S.woo = w.r;
        se(['ng', 'tick', 'ok'][w.r], 0.7);
        WD.pop(h.x, h.y - 150, [tt('comp.stage.no9'), '♥', '♥♥'][w.r], w.r ? '#ff9ab0' : '#cfd6f3', 46);
        U.toast([tt('comp.court.129'), tt('comp.court.130'), tt('comp.court.131')][w.r] + (w.dup === 2 && w.r < 2 ? tt('comp.court.stale') : ''), 1900);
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
            const e = g.ev[nO];
            RL.tell(g, nO, me);
            F.evs();
            se('warn');
            // もう列にいない人は、呼ばれて来てから答える
            if (F.ac(tx)?.room !== 'pres') await U.say(null, tt('comp.court.called', { name: tx.name }));
            // お金の話は、社長が覚えていて、次の発表で決まる
            await U.say(tx, line(tx, '9gd'), 'pale');
            if (e.t === 'bribe') g.W -= 14;
            await U.big(`<small>${tt('comp.court.139')}</small>${tt('comp.court.140', { name: tx.name })}<small>${e.t === 'steal' ? tt('comp.court.138') : ''}</small>`, 2600);
            U.log(tt('comp.court.141', { name: tx.name }), tt('comp.court.139'));
            U.top();
          } else if (tip) {
            RL.tip(g, tip);
            U.toast(tt('comp.court.tipok', { name: tx.name }), 2800);
            U.log(tt('comp.court.tiplog', { name: tx.name, d: depName(tip.d) }), tt('comp.court.139'));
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
        await U.sleep(300);
        if (!S.sc) await story();
        S.qd = 1;
        P0.busy = 0;
        busy = false;
        WD.lock = false;
      };
      // 靴みがき：指でこするほど光る。きれいなほど、お小遣いが増える
      const shine = async () => {
        const v = await F.shoe(pr),
          n = ri((v > 0.9 ? 16 : v > 0.6 ? 10 : 4) * sea(g));
        S.fav += v > 0.9 ? 3 : v > 0.6 ? 1.5 : 0;
        U.trust();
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
            who = pick(RL.on(g).filter((z: any) => z.i && z !== x && RL.seenOf(g).some((q) => q.by === x.i && q.who === z.i))) || pick(RL.on(g).filter((z: any) => z.i && z !== x));
          used.push(t);
          const A = RL.ans3(t),
            c = ri(8 * sea(g)),
            ln = t === 'praise' ? L8(x, 'fl') : L9(x, t, who);
          if (x.prm != null && t !== 'pay') await U.say(x, L9(x, 'pm'), 'wary');
          se('chip', 0.4);
          a.bow = 0.5;
          const v = await panel(
              x,
              ln,
              EX[t],
              A.map((k: any) => [k, pick(ANS[k]), k === 'coin' ? tt('comp.court.152', { c }) : k === 'steal' ? tt('comp.court.153', { v: ri(12 * sea(g)) }) : '']),
              tt('comp.court.154', { v: LN.length - i }),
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
            await U.say(g.people[r.env], L9(g.people[r.env], v === 'coin' ? 'nc' : 'nt'), 'wary');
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
        if (!S.sc) await story();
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
        await U.say(x, bad ? L8(x, 'bh') : L9(x, 'zz'), bad ? 'smirk' : 'smile');
        if (x.i === g.traitor && x !== sn && R() < 0.6) {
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
          U.trust();
        },
      };
      /** 毎月1つの社長室の出来事。列で自分の番が来た（社長なら、列を聞き終えた）その続きに起きる。部屋に入っただけでは始まらない */
      const story = async () => {
        S.sc = 1;
        if (OF.S[SK].side) {
          // ほかの人が呼ばれて前へ出る。主人公は横へ下がって見ている
          await Promise.race([WD.go(h, 'pres', 500, 440), U.sleep(2500)]);
          h.dir = 3;
        }
        await OF.S[SK].run(g, ctx);
        U.top();
        F.evs();
        WD.A.forEach((a: any) => {
          a.bow = 0;
          if (a !== P0 && a.i && a.busy && !LN.includes(a)) leave(a);
        });
      };
      /** 社長が寝ている月：声をかけて起こすまで、列は進まない */
      const wake = async () => {
        hold(P0);
        WD.aim = null;
        await story();
        S.zz = 0;
        busy = false;
        WD.lock = false;
      };
      const safe = async () => {
        hold(P0);
        await U.say(null, tt('comp.grab.safe1'));
        busy = false;
        WD.lock = false;
      };
      const near = (r: any, x: any, y: any, d = 86) => h.room === r && H(h.x - x, h.y - y) < d;
      /** いま盗める箱の前か */
      const box = () => (boss ? (near('pres', 1090, 346) ? 'safe' : null) : DEPS3.find((d) => near(...(F.BX[d] as [string, number, number])))) ?? null,
        can = (d: any) => !!d && !S.got && !RL.stole(g, me) && (d === 'safe' || (!S.col[d] && !RL.sealed(g)));
      const what = () => {
        const d = box();
        if (!S.paid) return d === own ? { id: 'pay', t: tt('comp.box.pay'), press: pay } : undefined;
        if (!S.put) {
          if (d && !S.col[d]) return { id: 'col', t: tt('comp.box.col'), press: () => collect(d) };
          if (near(...(F.BX.hub as [string, number, number])) && DEPS3.every((z) => S.col[z])) return { id: 'put', t: tt('comp.box.put'), press: () => collect('hub') };
        }
        if (S.zz && near('pres', 420, 500, 130)) return { id: 'wake', t: tt('comp.court.wake'), press: wake };
        if (!S.qd && !S.zz && (boss ? near('pres', 640, 350, 84) || near('pres', 640, 396, 60) : h.room === 'pres' && Math.abs(h.x - 640) < 110 && h.y > 380))
          return { id: 'q', t: boss ? tt('comp.court.173') : tt('comp.court.174'), press: boss ? court : audience };
        if (h.room === 'hub' && Math.abs(h.x - 640) < 235 && Math.abs(h.y - 450) < 118 && S.put) return { id: 'end', t: tt('comp.court.175'), press: finish };
        if (can(d)) return { id: 'rob', t: tt('comp.court.177'), press: () => rob(d) };
        if (!boss && near('pres', 1090, 346)) return { id: 'safe', t: tt('comp.court.safe'), press: safe };
        if (boss && !S.nap && S.n > 0 && near('pres', 420, 480, 84)) return { id: 'nap', t: tt('comp.court.178'), press: fake };
        if (near('hub', 1002, 300, 80)) return { id: 'shop', t: tt('comp.court.179'), press: () => F.shop() };
      };
      const who = () =>
        S.n > 0 &&
        S.paid &&
        WD.A.filter((a: any) => a.i && a !== P0 && !a.busy && !a.tk && a.room === h.room && H(a.x - h.x, a.y - h.y) < 120).sort(
          (a: any, b: any) => H(a.x - h.x, a.y - h.y) - H(b.x - h.x, b.y - h.y),
        )[0];
      WD.A.forEach((a: any) => {
        a.tk = 0;
      });
      F.evs();
      /** 頭の上の印：今月まだ話せる人。見て分かる事だけを出す（社長には、不満は見せない） */
      const mark = (x: any): string[] =>
        RL.seer(g) === x
          ? [tt('comp.saw.mark'), '#ffe0e0', '#a01020']
          : x.kind && x.kindK < g.k
          ? [tt('comp.mark.th'), '#fff0f3', '#b3204a']
          : RL.shaky(g, x)
            ? [tt('comp.mark.hid'), '#e6f3ff', '#1f4f86']
            : !boss && x.t < 45 && x.sch <= 0.55
              ? [tt('comp.mark.mad'), '#ffe9dc', '#9a3412']
              : [tt('comp.mark.talk'), '#fffaf0', '#3a2414'];
      F.tip = 0;
      let cur: any = null;
      if (rest.length === 0 && boss) S.easy = 1;
      WD.over = (cx: any) => {
        const bx = !boss && DEPS3.find((d) => h.room === d);
        if (bx && S.col[bx]) WD.tag(tt('comp.box.empty'), F.BX[bx][1], F.BX[bx][2] - 136, 18);
        if (S.n > 0 && S.paid && !WD.lock)
          WD.A.forEach((a: any) => {
            if (a.i && a !== P0 && !a.busy && !a.tk && a.room === WD.room && !(a.bs > 0)) {
              const y = a.y - 172 + Math.sin(WD.t * 4 + a.p.i) * 4,
                [t, c, o] = mark(a.p),
                w = t.length * 21 + 20;
              WD.box(a.x - w / 2, y - 18, w, 34, 11, c, o, 3);
              cx.fillStyle = c;
              cx.beginPath();
              cx.moveTo(a.x - 7, y + 14);
              cx.lineTo(a.x + 7, y + 14);
              cx.lineTo(a.x, y + 24);
              cx.fill();
              WD.txt(t, a.x, y, 21, o, '', 0);
            }
          });
      };
      WD.tick = (dt: any) => {
        if (!dt) return;
        WD.A.forEach((a: any) => {
          // 会話や出来事の間は、だれも新しく歩き出さない（話の途中で相手が部屋を出ていくのを防ぐ）
          if (a.i && a !== P0 && !a.busy) {
            if (busy || WD.lock) a.w8 = Math.max(a.w8, 3);
            else others(a, dt);
          }
          a.wag = isFinite(a.x) && a.room === 'pres';
        });
        if (busy || WD.lock) {
          WD.btn(null);
          WD.btn2(null);
          return;
        }
        S.t += dt;
        for (const j of jobs)
          if (S.t >= j.t && !j.a.busy && S.paid) {
            j.t = 1e9;
            j.f();
          }
        // NPC の専務は、自由時間の後のほうに集めて回る
        if (sn?.i && !S.gat && S.paid && (S.t > 24 || S.n < 2) && !F.ac(sn)?.busy) {
          S.gat = 1;
          void gather(F.ac(sn));
        }
        U.clk(!S.paid ? tt('comp.box.clk', { d: depName(own!) }) : !S.put && (S.qd || Object.keys(S.col).length) ? tt('comp.box.clk2', { n: Object.keys(S.col).length }) : S.zz && h.room === 'pres' ? tt('comp.court.zz') : tt('comp.court.184', { v: S.n > 0 ? tt('comp.court.182', { n: S.n }) : tt('comp.court.183') }));
        h.slow = !S.put && Object.keys(S.col).length ? 1.35 : 1; // お金を運ぶ専務は、少し急ぎ足
        h.bow = 0;
        cur = what() || null;
        // 社員の行き先は、列のうしろの床（社長の頭の上は、扉のそばから見えない）
        if (!S.paid) F.aim(...(F.BX[own!] as [string, number, number]), 'o_box', cur?.id === 'pay');
        else if (!S.put && (S.qd || Object.keys(S.col).length)) {
          const L = DEPS3.filter((d) => !S.col[d]).sort((p, z) => WD.hop(h.room, p).length - WD.hop(h.room, z).length);
          F.aim(...(F.BX[L[0] ?? 'hub'] as [string, number, number]), 'o_box', cur?.id === 'col' || cur?.id === 'put');
        } else if (S.qd) F.aim('hub', 640, 560, 'o_mtable', cur?.id === 'end');
        else if (S.zz) F.aim('pres', 420, 500, 'o_kingbed', cur?.id === 'wake');
        else if (boss) F.aim('pres', 640, 380, 'o_throne', cur?.id === 'q');
        else F.aim('pres', 640, 540, undefined, cur?.id === 'q');
        F.cur = cur;
        const t = who();
        if (!cur && t) cur = F.cur = { id: 'talk', t: tt('comp.court.186'), press: () => talk(t) };
        if (cur) WD.btn(cur.t, () => cur.press());
        else F.closed(S.paid ? F.why(S) : t || h.room !== own ? { id: 'pay', t: tt('comp.box.pay'), why: tt('comp.why.pay') } : null);
        const d2 = box();
        if (cur?.id === 'col' && can(d2))
          WD.btn2(tt('comp.court.177'), () => {
            se('ok', 0.4);
            void rob(d2);
          });
        else         if (t && cur.id !== 'talk')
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
        if (S.leak) {
          S.fav -= 3;
          U.trust();
          await U.say(null, tt('comp.court.187', { name: S.leak.name }));
        }
        WD.dyn = [];
        $('#evb').hidden = true;
        S.on = 0;
        // 画面の外で済んだ分
        plan.forEach((z) => rob0(z));
        se('bell', 0.7);
        done({ hf: F.hfOf(S.fav), S });
      };
      S.finish = finish;
    });
}
