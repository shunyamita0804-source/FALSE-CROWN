import { monthWord, t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { $, AU, FX, M8, TB, U, WD, later, line, roleName, short } from './ctx';

/** 毎月の定例会と、四半期の役員会議。1つの画面に、伝える事は1つだけ */
export function initMeet(): void {
  const { se } = U,
    R = RL.rand,
    ri = Math.round,
    L8 = (p: any, k: any, x?: any) => line(p, '8' + k, x);
  const nm = (p: any) => (p.i ? p.name : tt('comp.meet.1'));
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

  /** 隠していたお金が、服からこぼれ落ちる */
  M8.spill = async (x: any, h: string, ms = 3200) => {
    for (let i = 0; i < 5; i++) later(() => se('coin', 0.6), i * 130);
    await U.big(
      `<div class="spill">${Array.from({ length: 26 }, (_: any, i: any) => `<i style="left:${50 + (R() - 0.5) * 60}%;animation-delay:${i * 0.03}s;--x:${(R() - 0.5) * 420}px"></i>`).join('')}<img src="${U.pic(x, 'pale')}" alt=""><p>${h}</p></div>`,
      ms,
    );
  };
  // ---- 役員会議：役員だけが卓を囲む。社員は扉の外 ----
  const T = TB,
    sit = (g: any, more: any = []) => {
      const inn = RL.off(g).includes(g.people[0]),
        L = M8.seats(g).filter((p: any) => (inn && RL.off(g).includes(p)) || more.includes(p));
      T.open(L, { bg: 'r_meet', steps: [tt('comp.meet.8'), tt('comp.meet.9'), tt('comp.meet.10'), tt('comp.meet.11')] });
    };
  /** 指名：候補が暗い部屋に並び、灯りが1人で止まる。pr＝選ぶ社長（主人公が選んだ時は無し） */
  const nominee = async (c: any, pr: any) => {
    const g = U.g,
      C = RL.cands(g);
    T.open(pr ? C : [c], { bg: 'r_meet', steps: [tt('comp.meet.8'), tt('comp.meet.9'), tt('comp.meet.10'), tt('comp.meet.11')] });
    T.step(tt('comp.meet.9'));
    T.dark(true);
    if (pr) {
      T.wait(tt('comp.stage.who', { name: pr.name }));
      await U.sleep(900);
      await T.roam(C, c);
    } else T.spot(c);
    T.shake(c);
    T.mood(c, 'pale');
    await U.sleep(350);
    se('over', 0.6);
    await T.cut(c, `<small>${tt('comp.stage.nom')}</small>${nm(c)}`, 'pale', 1800, 'name');
  };
  /** 1人目が残った後の、代わりの指名 */
  const second = async (g: any, c: any, t: string) => {
    sit(g, [RL.pres(g), c]);
    T.dark(true);
    T.spot(c);
    T.shake(c);
    T.mood(c, 'pale');
    se('warn', 0.6);
    await T.cut(c, `<small>${t}</small>${nm(c)}`, 'pale', 1800, 'name');
    if (c.i) await say(c, 'pl', 'sad');
  };
  // はい・いいえ：卓が開いていれば、卓の上で聞く
  const yn = async (p: any, t: any, n: any, y: any) => {
    const v = await T.ask(t, T.act('n', 'safe', n[0], n[1] || '') + T.act('y', 'vote_box', y[0], y[1] || ''), p);
    return v === 'y';
  };
  /** 社長が、専務を替える（クビの指名の前）。票は要らず、降ろされた人は社員として会社に残る */
  const swapSen = async (g: any) => {
    const me = g.people[0],
      pr = RL.pres(g),
      s: any = RL.sen(g);
    let x: any = null;
    if (pr !== me) x = RL.demoteWant(g);
    else if (RL.canDemote(g)) {
      const a = ri(RL.guarded(g, s) * 100);
      T.clear();
      T.lit(s, 'normal');
      if (!(await yn(s, tt('comp.dem.q', { name: nm(s), a }), [tt('comp.dem.n'), ''], [tt('comp.dem.y'), tt('comp.dem.y2')]))) return;
      const L = RL.heirs(g),
        v = await ask(
          tt('comp.dem.who'),
          `<div class="pk8" style="grid-template-columns:repeat(${Math.max(6, L.length)},1fr)">${L.map((z: any) => `<button data-v="${z.i}">${U.face(z)}<strong>${nm(z)}</strong><small>${short(z)}</small></button>`).join('')}</div><div class="ch">${U.btn('no', tt('comp.dem.back'))}</div>`,
        );
      x = v === 'no' ? null : g.people[+(v as string)];
    }
    if (!x) return;
    sit(g, [pr, s, x]);
    T.dark(true);
    if (pr.i) {
      T.spot(pr);
      await U.say(pr, line(pr, 'dS', x), 'resolve');
    }
    T.spot(s);
    T.shake(s);
    T.mood(s, 'pale');
    se('over', 0.7);
    await T.cut(s, `<small>${tt('comp.dem.cut')}</small>${nm(s)}`, 'pale', 1800, 'navy');
    if (s.i) await U.say(s, line(s, 'dD'), 'pale');
    else await U.say(null, tt('comp.dem.me'));
    T.spot(x);
    se('jingle', 0.6);
    await T.cut(x, `<small>${tt('comp.dem.new')}</small>${nm(x)}`, 'smile', 1600, 'gold');
    T.dark(false);
    const up = RL.demote(g, x);
    U.log(tt('comp.dem.log', { name: nm(s), name2: nm(x) }), roleName('sen'));
    T.close();
    await M8.change(g, up);
    U.top();
    if (RL.off(g).includes(me)) sit(g);
    else room('r_rules');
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
    U.skip(!!g.fired9);
    g.fired9 = 1;
    se('bell');
    if (isOff()) await U.big(`<small>${tt('comp.meet.20', { v: monthWord(RL.MON[g.k]!) })}</small>${tt('comp.meet.19')}<small>${tt('comp.meet.21')}</small>`, 2800);
    else await U.big(`<small>${tt('comp.meet.20', { v: monthWord(RL.MON[g.k]!) })}</small>${tt('comp.meet.19')}<small>${me.role ? tt('comp.meet.22') : tt('comp.meet.23')}</small>`, 3200);
    // 社長を下ろす動き
    const sn = RL.sen(g);
    g.ev.forEach((e: any) => {
      if (e.who === pr.i && me === sn) g.weak = (g.weak || 0) + 1;
    });
    let out: any = null;
    const both = me !== pr && RL.bothWant(g);
    if (both) {
      // 2人とも落とす：部長が全員立ち、社長と専務をまとめて解任する
      const H = RL.on(g).filter((x: any) => RL.head(x) && x.i);
      await M8.coupOpen(g, sn, true);
      for (const x of H) {
        T.spot(x);
        T.rise(x, true);
        se('shut', 0.6);
        await T.say(x, line(x, 'cY'), 'anger');
      }
      T.spot(pr);
      T.shake(pr);
      T.shake(sn);
      T.mood(sn, 'pale');
      se('over', 0.8);
      await T.cut(pr, `<small>${tt('comp.meet.25')}</small>${tt('comp.stage.cok')}`, 'pale', 2400, 'vs', sn);
      T.dark(false);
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
        await M8.coupOpen(g, sn);
        await M8.coupCharge(g, sn);
        let v = true;
        if (isOff() && me !== sn && me !== pr) {
          v = await yn(pr, tt('comp.meet.34', { name: pr.name }), [tt('comp.meet.35'), tt('comp.meet.36')], [tt('comp.meet.8'), tt('comp.meet.37')]);
          await M8.coupSide(g, v);
        }
        const c = RL.coupVotes(g, v);
        await M8.coupVoice(g, c);
        await M8.reveal(c.V, { t: pr.i ? tt('comp.stage.cv', { name: pr.name }) : tt('comp.stage.cvme'), yes: tt('comp.meet.39'), no: tt('comp.meet.40'), need: Math.max(2, Math.ceil(Object.keys(c.V).length * 0.7)), up: 1 });
        await M8.coupEnd(g, sn, c);
        if (c.ok) out = RL.drop(g);
        else {
          RL.coupFail(g);
          if (me === pr) {
            await say(sn, 'pl', 'pale');
            U.toast(tt('comp.meet.43'));
          } else if (pr.i) await U.big(`<div class="rep"><img src="${U.pic(pr, 'smirk')}" alt=""><div>${tt('comp.meet.44')}<small>${tt('comp.meet.45', { name: pr.name })}</small></div></div>`, 3000);
          if (mine && pr.i) {
            me.t = Math.max(3, me.t - 16);
          }
          if (isOff()) sit(g);
          else {
            T.close();
            room('r_rules');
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
    await swapSen(g);
    // 指名 → 弁明 → 多数決
    let c: any,
      boss = me === pr;
    if (isOff()) {
      T.step(tt('comp.meet.9'));
      T.clear();
    }
    if (boss) {
      const L = RL.cands(g);
      // 押した1回で決めず、名指しの前にもう1度聞く。戻れば選び直せる
      for (;;) {
        const v = await ask(
          tt('comp.meet.46'),
          `<div class="pk8" style="grid-template-columns:repeat(${Math.max(6, L.length)},1fr)">${L.map((x: any) => {
            const n = x.a.filter((z: any) => z != null).slice(-3),
              a = n.length ? ri((n.reduce((s: any, z: any) => s + z, 0) / n.length) * 100) : null;
            return `<button data-v="${x.i}">${U.face(x)}<strong>${nm(x)}</strong><small>${short(x)}</small><em>${a == null ? tt('comp.meet.47') : tt('comp.meet.48', { a })}</em>${x.caught ? `<u>${tt('comp.meet.7')}</u>` : ''}${x.known8 != null ? `<u class="v">${tt('comp.meet.49')}</u>` : ''}</button>`;
          }).join('')}</div><p class="nb">${tt('comp.meet.50')}</p>`,
        );
        c = g.people[+(v as string)];
        const y = await ask(
          tt('comp.sure.fire', { name: c.name }),
          `<div class="pk8 one"><div>${U.face(c)}<strong>${nm(c)}</strong><small>${short(c)}</small></div></div><div class="ch">${U.btn('b', tt('comp.sure.no'))}${U.btn('y', tt('comp.sure.go'), '', 1)}</div>`,
        );
        if (y === 'y') break;
      }
    } else c = RL.nominate(g);
    // 主人公が指名された時は、早送りできない（弁明の手を選ぶため）
    if (c === me) U.skip(false);
    await nominee(c, boss ? null : pr);
    sit(g, [pr, c]);
    T.dark(true);
    T.spot(c);
    T.mood(c, 'pale');
    T.step(tt('comp.meet.9'));
    if (!boss) await say(pr, 'nm', 'smirk', c);
    const defend = async (x: any) => {
      if (T.has(x)) T.step(tt('comp.meet.10'));
      if (x !== me) {
        await say(x, 'pl', 'sad');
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
    await M8.reveal(v.V, { t: tt('comp.stage.fv', { name: nm(c) }), yes: tt('comp.meet.60'), no: tt('comp.meet.61'), need: Math.min(3, Math.ceil(Object.keys(v.V).length / 2)), shut: !isOff(), who: c });
    T.dark(false);
    await M8.verdict(c, v.ok ? tt('comp.stage.fired') : tt('comp.stage.saved'), v.ok ? 'pale' : c.i ? 'smile' : 'laugh', !v.ok);
    if (pr.i && isOff() && me !== c && !hv && v.ok) {
      me.t = Math.max(3, me.t - 5);
    }
    if (!v.ok) {
      g.S -= 8;
      T.list().forEach((o: any) => T.mood(o, o === pr ? 'wary' : 'smile'));
      if (me === c) await U.say(null, tt('comp.meet.64'));
      else await say(c, 'sv', 'smile');
      const d = RL.second(g, c);
      if (d) {
        c = d;
        if (boss) {
          await second(g, c, tt('comp.meet.66'));
        } else {
          if (c === me) U.skip(false);
          await second(g, c, tt('comp.meet.67'));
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
    await M8.walkOut(g, c, f.b);
    if (!c.i) g.dogI = g.dogI === 0 ? null : g.dogI;
    if (g.dogI === c.i) g.dogI = null;
    room('r_rules');
    U.log(tt('comp.meet.70', { name: nm(c), was: roleName(was) }), tt('comp.meet.71'));
    await M8.change(g, f.up);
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
    RL.keep(g);
    U.top();
    U.skip(false);
  };
  // 社長が落ちる：全員が手のひらを返す
  async function fall(g: any, o: any) {
    const p = g.people[o.p],
      me = g.people[0],
      np = RL.pres(g);
    AU.bgm('lose', 0.4);
    U.log(tt('comp.meet.78', { name: nm(p), name2: nm(np) }), roleName('pres'));
    await M8.throne(
      g,
      p,
      some(
        RL.on(g).filter((x: any) => x.i && x !== p && x !== np),
        2,
      ),
    );
    if (g.spill) await U.big(`<small>${tt('comp.meet.81', { name: nm(p) })}</small>${tt('comp.meet.79', { spill: g.spill })}`, 3000, { ic: 'p_env', bad: 1 });
    g.dogI = null;
    AU.bgm('win', 0.4);
    await FX.CEO(g);
    if (!np.i) await U.say(null, tt('comp.meet.82'));
    await M8.change(g, o.up);
    if (me !== np && g.thank && me.t > 80) await U.big(`<small>${tt('comp.meet.83')}</small>${tt('comp.meet.84')}<small>${tt('comp.meet.85', { thank: g.thank })}</small>`, 3200);
    g.thank = 0;
    AU.bgm('watch', 0.4);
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
}
