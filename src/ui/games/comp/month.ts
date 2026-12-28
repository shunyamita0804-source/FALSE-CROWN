import { monthWord, t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import * as FACT from './facts';
import { $, AU, FX, M8, TB, U, WD, art, depName, later, line, plain, raf, rate } from './ctx';
import { speak } from './voice';

/** 毎月の定例会：全員で卓を囲む。大きな数字 → 1人ずつ報告 → 社長の評価（A・B・C）→ 話し合い → 給料 → 社長の犬・部署の予算 */
export function initMonth(): void {
  const { se } = U,
    R = RL.rand,
    ri = Math.round,
    T = TB,
    nm = (p: any) => (p.i ? p.name : tt('comp.month.1')),
    RT = () => rate(),
    act = T.act;
  const ln = (p: any, k: any, x?: any) => line(p, k, x),
    say = (p: any, t: any, ex?: any) => (p && !p.i && !t ? Promise.resolve() : T.say(p, t, ex)),
    cl = RL.cl;
  const SEAT = RL.ROLES,
    seats = (g: any) => SEAT.map((r: any) => RL.by(g, r)).filter(Boolean);
  M8.seats = seats;
  const rel = (x: any, p: any, d: any) => {
      if (x.i && x !== p) x.rel[p.i] = cl((x.rel[p.i] || 0) + d, 0, 1);
    },
    trust = (g: any, x: any, d: any) => {
      if (x !== RL.pres(g)) x.t = cl(x.t + d, 3, 97);
    };
  const roll = (e: any, v: any, ms = 800) => {
    const t0 = performance.now();
    (function f(n: any) {
      const u = Math.min(1, (Math.max(0, n - t0) / ms) * RT());
      e.textContent = ri(v * (1 - Math.pow(1 - u, 3)));
      if (u < 1) raf(f);
    })(t0);
  };
  const STEPS = (g: any) => [tt('comp.month.2'), tt('comp.month.3'), tt('comp.month.4'), tt('comp.month.5'), ...(g.k < 11 ? [tt('comp.vow.step')] : []), ...(dogDay(g) ? [tt('comp.month.6')] : []), ...(RL.isQ(g) ? [tt('comp.month.7')] : [])],
    dogDay = (g: any) => g.k % 3 === 0;

  // ---- 1 大画面の数字 ----
  async function board(g: any, b: any) {
    const miss = RL.gone(g, g.k),
      rest = Math.max(0, b.leak - miss),
      // 部署の稼ぎは、帳簿と同じく端数を切り捨てて出す
      E = b.wr.reduce((s: number, z: any) => s + z.e, 0);
    const h = g.rec.at(-1),
      mx = Math.max(1, ...b.wr.map((z: any) => z.e)),
      last = (d: any) => {
        const q = h && g.led?.find((z: any) => z.d === d);
        return q ? RL.cut(q.sum) : null;
      },
      e = $('#big');
    AU.bgm('watch', 0.4);
    e.innerHTML = `<div class="bd"><h2>${tt('comp.month.12', { m: monthWord(b.m) })}<small>${b.slump ? tt('comp.month.8') : ''}</small></h2><div class="bl"><small>${tt('comp.month.13')}</small><b id="cp_b1">0</b>${U.dl(b.cash - b.from)}<ul><li><span>${tt('comp.month.14')}</span>${U.dl(b.inv)}</li><li><span>${tt('comp.month.15')}</span>${U.dl(-b.fix)}</li>${rest > 8 ? `<li><span>${tt('comp.month.9')}</span>${U.dl(-rest)}</li>` : ''}${miss > 0 ? `<li class="hot"><span>${tt('comp.month.10')}</span>${U.dl(-miss)}</li>` : ''}</ul></div><div class="br"><small>${tt('comp.month.16')}</small><b id="cp_b2">0</b>${h && g.led ? U.dl(E - g.led.reduce((s: number, z: any) => s + RL.cut(z.sum), 0)) : ''}<div class="bars">${b.wr
      .map((z: any) => {
        const o = last(z.d);
        return `<div><span>${tt('comp.month.11', { d: depName(z.d) })}<small class="lvv">Lv${g.co.lv[z.d]}</small></span><i><u style="width:0" data-w="${(z.e / mx) * 100}"></u></i><b>${z.e}</b>${o == null ? '<em></em>' : U.dl(z.e - o)}</div>`;
      })
      .join('')}</div></div><p class="tp">${tt('comp.month.17')}</p></div>`;
    e.hidden = false;
    se('bell', 0.6);
    await U.sleep(300);
    roll($('#b1'), b.cash);
    se('coin2', 0.6);
    await U.sleep(700);
    roll($('#b2'), E);
    e.querySelectorAll('.bars u').forEach((u: any, i: any) =>
      later(
        () => {
          u.style.width = u.dataset.w + '%';
          se('chip', 0.7);
        },
        (i * 240),
      ),
    );
    await new Promise((r: any) => {
      const t = later(f, 14000);
      function f() {
        t();
        e.removeEventListener('click', f);
        r();
      }
      e.addEventListener('click', f);
    });
    e.hidden = true;
  }

  // ---- 2 報告 ----
  const lvl = (a: any) => (a > 0.74 ? 2 : a < 0.5 ? 0 : 1),
    pct = (x: any) => (x.a[U.g.k] == null ? '' : `${ri(x.a[U.g.k] * 100)}%`);
  const heroSays: any = {
    b: {
      t: [tt('comp.month.18'), tt('comp.month.19'), tt('comp.month.20')],
      ex: ['pale', 'smirk', 'smile'],
      d: (x: any, r: any) => (r === 2 ? (x.amb > 0.8 ? -0.03 : 0.07) : r ? 0.01 : x.read > 0.45 ? -0.09 : 0.03),
    },
    h: { t: [tt('comp.month.21'), tt('comp.month.21'), tt('comp.month.22')], ex: ['normal', 'normal', 'smile'], d: (x: any) => 0.02 + x.warm * 0.04 },
    s: { t: [tt('comp.month.23'), tt('comp.month.24'), tt('comp.month.24')], ex: ['pale', 'normal', 'normal'], d: (x: any, r: any) => (r ? 0.02 : 0.03 + x.warm * 0.07) },
    e: { t: [tt('comp.month.25'), tt('comp.month.25'), tt('comp.month.25')], ex: ['surprise', 'surprise', 'surprise'], d: (x: any) => (x.read > 0.55 ? -0.09 : 0.03) },
  };
  async function heroReport(g: any, r: any) {
    const me = g.people[0],
      pr = RL.pres(g),
      v = await T.ask(
        tt('comp.month.29', { v: [tt('comp.month.26'), tt('comp.month.27'), tt('comp.month.28')][r] }),
        act('b', 'final', tt('comp.month.31'), r === 2 ? tt('comp.month.32') : tt('comp.month.33')) +
          act('h', 'balance', tt('comp.month.35'), tt('comp.month.36')) +
          act('s', 'give_up', tt('comp.month.37'), r ? tt('comp.month.38') : tt('comp.month.39')) +
          act('e', 'truth_lie', tt('comp.month.41'), tt('comp.month.42')),
        me,
      ),
      S = heroSays[v] || heroSays.h;
    if (!r) {
      T.shake(me);
      se('over', 0.5);
      await T.cut(me, v === 'b' ? tt('comp.month.43') : tt('comp.month.44'), 'pale', 1200, 'navy');
    } else if (r === 2 && v === 'b') {
      se('jingle', 0.7);
      await T.cut(me, tt('comp.month.45'), 'laugh', 1100, 'gold');
    }
    await say(me, S.t[r], S.ex[r]);
    const s0 = T.snap();
    for (const x of T.list()) {
      if (!x.i) continue;
      const d = S.d(x, r);
      rel(x, me, d);
      T.mood(x, d > 0.04 ? 'smile' : d < 0 ? 'wary' : 'normal');
      if (x === pr) trust(g, me, d * 45);
      else if (me === pr) trust(g, x, d * 30);
    }
    await T.react(s0);
  }
  async function npcReport(p: any, k: any, r: any) {
    if (r === 2) {
      se('jingle', 0.6);
      await say(p, ln(p, k + 'G'), 'smile');
    } else if (r) await say(p, ln(p, k + 'N'), 'normal');
    else {
      se('over', 0.6);
      T.shake(p);
      const bl = plain(p.id, 'bl');
      speak(p, bl, 'pale');
      await T.cut(p, bl, 'pale', 1100, 'navy');
      await say(p, ln(p, k + 'B'), 'pale');
    }
  }
  // ---- 先月の約束を、全員が覚えている ----
  const heat = (x: any) => (x.vr.ok ? x.vr.v : 1 + (x.vr.n - x.vr.a) / 12),
    vmark = (x: any) => (x.vr ? `<i class="vm9 ${x.vr.ok ? 'vy9' : 'vn9'}">${tt('comp.vow.mark', { n: x.vr.n })}</i>` : '');
  async function recall(g: any, x: any) {
    const v = x.vr,
      me = g.people[0],
      pr = RL.pres(g);
    if (!v) return;
    // 先月の会議にいなかった人（呼び戻された人）は、約束を聞いていない
    const ot = T.list().filter((z: any) => z.i && z !== x && z !== pr && (!g.heard9 || g.heard9.includes(z.i))),
      // 外した時に口を出すのは、その人と仲がよくない人から
      jab = ot.sort((p: any, z: any) => (p.rel[x.i] || 0) - p.bold * 0.3 - ((z.rel[x.i] || 0) - z.bold * 0.3))[0],
      by = x !== pr && pr.i ? pr : jab;
    if (x === me || v.v === 2) {
      se(v.ok ? 'win' : 'over', 0.6);
      await T.cut(x, `<small>${tt(v.b ? 'comp.vow.cutb' : 'comp.vow.cut', { n: v.n })}</small>${tt(v.ok ? 'comp.vow.ok' : 'comp.vow.ng')}`, v.ok ? 'smirk' : 'pale', 1300, v.ok ? 'gold' : 'navy');
    } else se(v.ok ? 'ok' : 'ng', 0.6);
    if (x.i) await say(x, line(x, v.ok ? 'vk' : 'vb', null, v.n), v.ok ? 'smile' : 'pale');
    if (by && by.i) await say(by, line(by, v.ok ? 'vP' : by === pr ? 'vM' : 'vj', x, v.n), v.ok ? 'smile' : 'wary');
    if (x !== me) return;
    // 社長だけでなく、同僚も覚えている
    if (!v.ok && by === pr && jab && v.v) await say(jab, line(jab, 'vj', x, v.n), jab.sch > 0.55 ? 'smirk' : 'wary');
    if (me === pr) await say(null, tt(v.ok ? 'comp.vow.up' : 'comp.vow.dn'));
    else await T.react({ t: me.t - v.d, L: [] });
  }

  // ---- 来月の約束：◯%以上 ----
  async function vows(g: any) {
    T.step(tt('comp.vow.step'));
    const me = g.people[0],
      pr = RL.pres(g),
      L = T.list().filter((x: any) => x.i);
    T.list().forEach((x: any) => T.note(x, ''));
    T.wait(tt(g.vowed9 ? 'comp.vow.wait' : 'comp.vow.wait1'));
    if (!g.vowed9) await T.tap(6000);
    g.heard9 = L.map((x: any) => x.i);
    RL.npcVows(g);
    for (const x of L) {
      if (x.role === 'sen') continue;
      se('chip', 0.5);
      T.note(x, x.vow ? `<b>${tt('comp.vow.over', { n: x.vow.n })}</b>` : tt('comp.vow.none'));
      await U.sleep(170);
    }
    const hi = L.filter((x: any) => x.vow).sort((p: any, z: any) => z.vow.v + R() * 0.9 - p.vow.v - R() * 0.9)[0];
    if (hi) await say(hi, line(hi, hi === pr ? 'vI' : 'vw', null, hi.vow.n), 'smirk');
    if (!me.role) return;
    const lv = RL.vowLv(me),
      boss = me === pr,
      W = RL.VOW,
      f = Math.max(1, RL.fund(g)),
      now = boss ? ri((g.inv / f) * 100) : me.a[g.k] == null ? null : ri(me.a[g.k] * 100),
      v = await T.ask(
        `${tt(boss ? 'comp.vow.askb' : 'comp.vow.ask')}<em class="nw9">${now == null ? '' : tt(boss ? 'comp.vow.nowb' : 'comp.vow.now', { n: now })}</em>`,
        lv
          .map((n: number, i: number) => {
            const gd = ri(W.gold[i] * RL.P.sea[Math.min(3, Math.floor((g.k + 1) / 3))]);
            return act(String(i), ['safe', 'balance', 'final'][i], tt('comp.vow.over', { n }), `${tt(boss ? 'comp.vow.gainb' : 'comp.vow.gain', { t: W.up[i] })}${gd ? tt('comp.vow.gold', { n: gd }) : ''}<br>${tt('comp.vow.miss', { t: -W.dn[i] })}`);
          })
          .join('') + act('no', 'hold', tt('comp.vow.no'), tt('comp.vow.no2')),
        me,
      );
    g.vowed9 = 1;
    if (v === 'no' || !lv[+v]) return void (await say(me, tt('comp.vow.sayno'), 'normal'));
    RL.vow(g, me, +v);
    const n = lv[+v];
    se('vote', 0.7);
    T.note(me, `<b>${tt('comp.vow.over', { n })}</b>`);
    await say(me, tt(boss ? 'comp.vow.sayb' : 'comp.vow.say', { n }), +v ? 'resolve' : 'smile');
    U.log(tt(boss ? 'comp.vow.logb' : 'comp.vow.log', { n }), tt('comp.vow.step'));
  }
  async function report(g: any, b: any) {
    T.step(tt('comp.month.2'));
    const me = g.people[0],
      pr = RL.pres(g),
      sn = RL.sen(g),
      // 同僚の約束は、大きく外した人か、高い約束を守った人の1人だけを取り上げる（主人公が社長の時は2人）
      feat = T.list()
        .filter((x: any) => x.i && x !== pr && x.vr && (!x.vr.ok || x.vr.v))
        .sort((p: any, z: any) => heat(z) - heat(p))
        .slice(0, me === pr ? 2 : 1);
    for (const d of RL.DEP) {
      const z = b.rk.find((q: any) => q.d === d);
      if (!z) continue;
      const L = z.L,
        p = L.includes(me) ? me : L.find(RL.head) || L[0],
        a = L.reduce((s: any, x: any) => s + x.a[g.k], 0) / L.length,
        r = lvl(p === me ? me.a[g.k] : a);
      L.forEach((x: any) => T.note(x, pct(x) + vmark(x)));
      T.lit(p, 'normal');
      T.mp(`<p class="say big3">${tt('comp.month.46', { d: depName(d) })}</p>`);
      se('paper');
      await U.sleep(750);
      p === me ? await heroReport(g, r) : await npcReport(p, 'r', r);
      if (L.includes(me)) await recall(g, me);
      const f8 = L.find((x: any) => feat.includes(x));
      if (f8) await recall(g, f8);
      // 部長が、部下の手柄を自分の物にする
      if (p !== me && L[1] && RL.head(p) && p.sch > 0.55 && L[1].a[g.k] - p.a[g.k] > 0.12 && R() < 0.6) {
        await say(null, tt('comp.month.47', { name: nm(p), v: nm(L[1]) }));
        T.mood(L[1], 'wary');
        rel(L[1], p, -0.06);
      }
    }
    const f = Math.max(1, RL.fund(g)),
      q = b.inv / f,
      r = q > 0.2 ? 2 : q < -0.08 ? 0 : 1;
    T.note(pr, `${pr.vr ? '' : `${tt('comp.month.48')} `}${U.dl(b.inv)}${vmark(pr)}`);
    T.lit(pr, 'normal');
    T.mp(`<p class="say big3">${tt('comp.month.49')}</p>`);
    se('paper');
    await U.sleep(750);
    pr === me ? await heroReport(g, r) : await npcReport(pr, 'i', r);
    await recall(g, pr);
    await word(g);
    const miss = RL.gone(g, g.k);
    if (miss > 0) {
      se('warn', 0.6);
      await say(null, tt('comp.month.50', { leak: miss }));
      // 落ち着かない人は、盗んだ人とは限らない
      const O = T.list().filter((p: any) => p.i && p !== pr),
        th = O.filter((p: any) => RL.shaky(g, p)),
        ok = O.filter((p: any) => !RL.shaky(g, p));
      if (ok.length) {
        const x: any = RL.pick(ok);
        await say(x, line(x, '8in'), 'wary');
      }
      if (th.length) {
        const x: any = RL.pick(th);
        await say(x, line(x, '8gu'), 'pale');
      }
      if (me.role && me.bag > 0) await say(me, tt('comp.month.51'), 'pale');
    }
    await safe(g, sn);
  }
  /** 専務の番：会社のお金を、どれだけ守れたか。全員に見えている額だけで決まるので、だれが盗んだかは分からない */
  async function safe(g: any, sn: any) {
    const a = RL.guard(g);
    if (!sn || a == null) return;
    const v = ri(a * 100),
      back = g.rcv || 0,
      help = sn.hd ? sn.e[g.k] || 0 : 0;
    T.note(sn, pct(sn) + vmark(sn));
    T.lit(sn, 'normal');
    if (v > 99) {
      se('jingle', 0.6);
      await T.cut(sn, `<small>${tt('comp.sen.k')}</small>${v}%`, 'smile', 1300, 'gold');
    } else se(v < 50 ? 'ng' : 'ok', 0.6);
    T.mood(sn, v < 50 ? 'pale' : v > 71 ? 'smile' : 'normal');
    await say(null, tt('comp.sen.rate', { v }) + (back ? tt('comp.sen.back', { n: back }) : '') + (help ? tt('comp.sen.help', { n: help }) : ''));
    if (sn !== g.people[0]) return;
    await recall(g, sn);
    U.trust();
  }
  // ---- 先月、足りなかったお金の発表：専務が、部屋と怪しい人を言う（嘘もつける） ----
  /** 文ごとに、箱を分けて言う */
  const wl = async (p: any, k: string, ex: string, x?: any, d?: any) => {
    for (const t of line(p, k, x).replaceAll('{d}', d ? depName(d) : '').split(/(?<=。)/)) await say(p, t, ex);
  };
  async function word(g: any) {
    if (!RL.due(g)) return;
    const me = g.people[0],
      pr = RL.pres(g),
      sn: any = RL.sen(g);
    let w: any = null;
    if (sn) {
      se('paper');
      await say(null, tt('comp.word.open', { n: RL.gone(g, g.k - 1) }));
    }
    if (sn && sn !== me) {
      w = RL.npcWord(g);
      if (!w.d && RL.hinted(g) && g.ally) await say(null, tt('comp.month.52'));
      else {
        const x = w.x == null ? null : g.people[w.x];
        await wl(sn, !w.d ? 'aO' : x ? 'aR' : 'aU', !w.d ? 'think' : x ? 'resolve' : 'wary', x, w.d);
        if (!w.d) {
          if (pr === me) await say(null, tt('comp.word.safeme'));
          else T.list().forEach((p: any) => p.i && p !== pr && T.mood(p, 'wary'));
        }
        if (x) await charge(g, sn, x, false);
      }
    } else if (sn) w = await mine(g);
    const z = RL.speaker(g, w);
    if (z && (w?.x == null || z.x === sn)) await charge(g, z.by, z.x, true);
  }
  /** 主人公の専務の発表 */
  async function mine(g: any) {
    const me = g.people[0],
      m = g.k - 1,
      S = RL.seenOf(g).filter((z: any) => !z.by && z.k === m && z.d !== 'safe'),
      note = S.length ? `<small>${S.map((z: any) => tt('comp.word.saw', { name: nm(g.people[z.who]), d: depName(z.d) })).join('　')}</small>` : `<small>${tt('comp.word.saw0')}</small>`,
      v = await T.ask(
        `${tt('comp.word.q')}${note}`,
        RL.DEP.map((d) => act(d, `<img src="${art(`e_${d}`)}" alt="">`, tt('comp.month.169', { x: depName(d) }), g.look?.[d] == null ? '' : tt(g.look[d] ? 'comp.word.ng' : 'comp.word.ok'))).join('') + act('ok', 'balance', tt('comp.word.all'), tt('comp.word.all2')),
        me,
      ),
      d = v === 'ok' ? null : v,
      C = RL.on(g).filter((x: any) => x !== me && x !== RL.pres(g)),
      x: any = d ? await T.pick(C, `${tt('comp.word.who', { d: depName(d) })}${note}`, tt('comp.word.unk'), (p: any) => tt('comp.word.sure', { name: p.name })) : null;
    for (const t of (!d ? tt('comp.word.sayo') : x ? tt('comp.word.say', { d: depName(d), name: x.name }) : tt('comp.word.sayu', { d: depName(d) })).split(/(?<=。)/)) await say(me, t, x ? 'resolve' : 'normal');
    const s0 = T.snap();
    if (RL.fib(g, me, d)) {
      await say(null, tt(d ? 'comp.word.fib' : 'comp.word.fib0', { d: d ? depName(d) : '' }));
      await T.react(s0);
    } else if (!d && RL.hinted(g)) {
      T.mood(RL.pres(g), 'pale');
      await say(null, tt('comp.word.safe'));
      if (RL.addEv(g, RL.pres(g).i, 'steal')) U.log(tt('comp.word.safe'), tt('comp.court.74'));
    }
    if (x) await charge(g, me, x, false);
    return { d, x: x ? x.i : null };
  }
  /** by が x を名指しする。saw＝見た人が立ち上がった時 */
  async function charge(g: any, by: any, x: any, saw: boolean) {
    const me = g.people[0],
      pr = RL.pres(g);
    if (x === me) return accused(g, by, saw);
    const s0 = T.snap();
    se('warn');
    T.dark(true);
    if (saw) {
      T.spot(by);
      await say(by, line(by, 'xA', x), 'smirk');
    }
    T.spot(x);
    T.shake(x);
    T.mood(x, 'pale');
    await T.cut(x, `<small>${tt('comp.word.cut', { name: nm(by) })}</small>${nm(x)}`, 'pale', 1400, 'name');
    T.dark(false);
    await wl(x, 'aD', 'wary', by);
    let ok: boolean;
    if (pr === me)
      ok = (await T.ask(tt('comp.word.judge', { name: nm(by), name2: nm(x) }), act('y', 'one_letter', tt('comp.word.y'), tt('comp.word.y2', { name: nm(x) })) + act('n', 'hold', tt('comp.word.n'), tt('comp.word.n2', { name: nm(by) })), me)) === 'y';
    else {
      ok = RL.chance(RL.believe(g, by, x));
      await think(pr);
    }
    const r = RL.judge(g, by, x, ok);
    if (ok) {
      await M8.spill(x, tt('comp.word.paid', { name: nm(x), n: r.n }));
      U.top();
      await say(x, line(x, r.own ? '8ac' : '9wb'), 'pale');
      U.log(tt('comp.word.log', { name: nm(x), n: r.n }), tt('comp.meet.7'));
    } else await say(null, tt(pr === me ? 'comp.word.nome' : 'comp.word.no', { name: nm(pr) }));
    await T.react(s0);
  }
  /** 社長が決めるまでの間 */
  async function think(pr: any) {
    T.lit(pr, 'think');
    T.mp(`<p class="say big3">${tt('comp.stage.judge', { name: pr.name })}</p>`);
    for (const k of [0.3, 0.45, 0.6]) {
      se('tick', k);
      AU.beat();
      await U.sleep(520);
    }
  }

  // ---- 3 評価 ----
  const MO: any = { A: 'smile', B: 'normal', C: 'sad' };
  async function grade(g: any) {
    T.step(tt('comp.month.3'));
    const pr = RL.pres(g),
      st = RL.staff(g).sort((a: any, b: any) => T.list().indexOf(a) - T.list().indexOf(b));
    if (pr.i) {
      await say(pr, ln(pr, 'pG'), 'think');
      g.gr = RL.grade(g);
      T.wait(tt('comp.month.53'));
      // 主人公の番は後ろから3番目。まだ札が残っているので、数えても先に分からない
      const L = RL.shuf(st.filter((x: any) => x.i)),
        me = g.people[0];
      if (me.role) L.splice(Math.max(0, L.length - 2), 0, me);
      for (const x of L) {
        if (x === me) {
          T.dark(true);
          T.spot(me);
          for (const v of [0.3, 0.45, 0.6]) {
            se('tick', v);
            await U.sleep(330);
          }
          const w = g.gr[0];
          T.badge(me, w, 1);
          T.mood(me, w === 'C' ? 'surprise' : MO[w]);
          se(w === 'A' ? 'jingle' : w === 'C' ? 'over' : 'ok', 0.6);
          await T.cut(me, `<small>${tt('comp.stage.grade')}</small>${w}`, w === 'A' ? 'laugh' : w === 'C' ? 'pale' : 'normal', 1000, w === 'A' ? 'gold' : w === 'C' ? 'navy' : 'blue');
          T.dark(false);
          continue;
        }
        await U.sleep(360);
        T.badge(x, g.gr[x.i], 1);
        T.mood(x, MO[g.gr[x.i]]);
      }
      await U.sleep(500);
      return;
    }
    g.gr = RL.fair(g);
    const n = RL.gradeN(st.length),
      e = $('#cast');
    st.forEach((x: any) => {
      T.badge(x, g.gr[x.i]);
      if (x.next8) T.pic(x).insertAdjacentHTML('beforeend', `<span class="wt9">${tt('comp.month.54')}</span>`);
    });
    let sel: any = null;
    await new Promise((done: any) => {
      T.mp(`<p class="say q">${tt('comp.month.56', { A: n, C: n })}<small>${tt('comp.month.57')}</small></p><div class="ch">${U.btn('ok', tt('comp.month.55'), '', 1)}</div>`);
      T.lit(null);
      st.forEach((x: any) => {
        T.pic(x).classList.add('pk');
        T.card(x).classList.add('pk');
      });
      const f = (v: any) => {
        const b = v.target.closest('[data-v="ok"],.pk');
        if (!b) return;
        if (b.dataset.v === 'ok') {
          e.removeEventListener('click', f);
          e.querySelectorAll('.pk').forEach((z: any) => z.classList.remove('pk', 'sel'));
          se('vote');
          return done();
        }
        const x = g.people[+b.dataset.i];
        if (!sel) {
          sel = x;
          T.pic(x).classList.add('sel');
          se('sel');
        } else {
          T.pic(sel).classList.remove('sel');
          if (sel !== x) {
            RL.swap(g, sel, x);
            T.badge(x, g.gr[x.i], 1);
            T.badge(sel, g.gr[sel.i]);
          }
          sel = null;
        }
      };
      e.addEventListener('click', f);
    });
    st.forEach((x: any) => T.mood(x, MO[g.gr[x.i]]));
    await U.sleep(400);
  }

  // ---- 4 話し合い ----
  const swap = (g: any, a: any, b: any) => {
    RL.swap(g, a, b);
    T.badge(a, g.gr[a.i], 1);
    T.badge(b, g.gr[b.i]);
    T.shake(a);
  };
  async function reply(g: any, a: any, up: any, n: any, w: any, s0: any = T.snap()) {
    const pr = RL.pres(g);
    // 社長が決めるまでの間
    T.lit(pr, 'think');
    T.mp(`<p class="say big3">${tt('comp.stage.judge', { name: pr.name })}</p>`);
    for (const v of [0.3, 0.45]) {
      se('tick', v);
      await U.sleep(420);
    }
    if (RL.yields(g, n, w, a, up)) {
      await say(pr, ln(pr, 'pV'), pr.warm > 0.5 ? 'sad' : 'wary');
      swap(g, a, up);
      rel(up, a, -0.1);
      T.mood(up, up.i ? 'anger' : 'surprise');
      await T.react(s0);
      await say(null, tt('comp.month.58', { name: nm(a), v: g.gr[a.i], name2: nm(up), v2: g.gr[up.i] }));
      return true;
    }
    await say(pr, ln(pr, 'pK'), 'wary');
    se('ng', 0.6);
    trust(g, a, -2);
    await T.react(s0);
    return false;
  }
  /** 弱みを会議で出す札。持っていない相手の時は薄暗く、押すと理由が出る */
  const weak = (g: any, x: any) => {
    const n = RL.evOf(g, x),
      name = nm(x);
    return n < 0
      ? T.lock('w', 'hint', tt('comp.weak.act'), tt('comp.weak.none'), tt('comp.weak.why', { name }))
      : act('w', 'hint', tt('comp.weak.act'), tt(`comp.weak.${g.ev[n].t}`), 0).replace('class="ac"', 'class="ac rd"');
  };
  /** 会議で x の弱みを出す。win が、x と評価を入れ替わる */
  async function bring(g: any, x: any, win: any, s0: any) {
    const me = g.people[0],
      pr = RL.pres(g);
    await say(me, tt('comp.weak.say', { name: nm(x) }), 'smirk');
    const r = RL.bring(g, x, me);
    se('warn');
    T.dark(true);
    T.spot(x);
    T.shake(x);
    T.mood(x, 'pale');
    await T.cut(x, `<small>${tt('comp.weak.cut', { name: nm(x) })}</small>${tt(`comp.weak.${r.t}`)}`, 'pale', 1500, 'navy');
    if (r.b > 0) {
      await M8.spill(x, tt('comp.weak.bag', { name: nm(x), n: r.b }));
      U.top();
    }
    T.dark(false);
    T.list().forEach((p: any) => p.i && p !== x && T.mood(p, p.sch > 0.6 ? 'smirk' : 'surprise'));
    await say(x, line(x, FACT.caughtKey(r.t, r.b)), 'pale');
    if (pr.i) await say(pr, ln(pr, 'pV'), 'wary');
    if (win !== x && 'ABC'.indexOf(g.gr[win.i]) > 'ABC'.indexOf(g.gr[x.i])) swap(g, win, x);
    await T.react(s0);
    await say(null, tt('comp.weak.end', { name: nm(win), v: g.gr[win.i], name2: nm(x), v2: g.gr[x.i] }));
    U.log(tt('comp.weak.log', { name: nm(x) }), tt('comp.month.4'));
  }
  /** 弱みの撃ち返し：定例会で名指しされた主人公の答え。撃ち返す・しらを切る・（盗んだ時は）認めて返す */
  async function accused(g: any, x: any, saw: boolean) {
    const me = g.people[0],
      pr = RL.pres(g),
      did = RL.guilty(g, me),
      s0 = T.snap();
    se('warn');
    T.dark(true);
    T.spot(x);
    if (saw) await say(x, ln(x, 'xA', me), 'smirk');
    T.spot(me);
    T.shake(me);
    T.mood(me, 'pale');
    await T.cut(x, `<small>${tt('comp.saw.vs', { name: x.name })}</small>${tt('comp.saw.cut')}`, 'smirk', 1700, 'vs', me);
    T.dark(false);
    T.list().forEach((p: any) => p.i && p !== x && T.mood(p, p === pr ? 'wary' : p.sch > 0.6 ? 'smirk' : 'surprise'));
    T.mood(me, 'wary');
    const v = await T.ask(
      tt('comp.saw.q'),
      weak(g, x).replace(tt('comp.weak.act'), tt('comp.saw.hit')) +
        act('n', 'truth_lie', tt(did ? 'comp.saw.deny' : 'comp.saw.not'), tt(FACT.denyKey(RL.denyP(g, x)))) +
        (did ? act('y', 'give_up', tt('comp.saw.own'), tt('comp.saw.own.s', { n: me.bag })) : ''),
      pr,
    );
    await say(me, tt(v === 'w' ? 'comp.saw.hit.say' : v === 'n' ? 'comp.saw.deny.say' : 'comp.saw.own.say', { name: x.name }), v === 'w' ? 'smirk' : v === 'n' ? 'normal' : 'sad');
    if (v === 'n') await think(pr);
    const kind = v === 'w' ? g.ev[RL.evOf(g, x)].t : null,
      r = RL.answer(g, x, v === 'w' ? 'hit' : v === 'n' ? 'deny' : 'own');
    if (r.hit) {
      se('over', 0.7);
      T.shake(x);
      await T.cut(me, `<small>${tt('comp.saw.hit.cut')}</small>${tt(`comp.weak.${kind}`)}`, 'resolve', 1600, 'vs', x);
      if (r.hit.b > 0) await M8.spill(x, tt('comp.weak.bag', { name: x.name, n: r.hit.b }));
      await say(x, line(x, FACT.caughtKey(r.hit.t, r.hit.b)), 'pale');
      await T.react(s0);
      await say(null, tt('comp.saw.hit.end', { name: x.name }));
    } else if (r.ok) {
      se('jingle', 0.6);
      await T.cut(me, `<small>${tt(did ? 'comp.saw.deny' : 'comp.saw.not')}</small>${tt('comp.saw.deny.ok')}`, 'smile', 1300, 'gold');
      if (saw) await say(x, ln(x, 'xL', me), 'wary');
      await T.react(s0);
      await say(null, tt(did ? 'comp.saw.deny.end' : 'comp.saw.not.end'));
    } else {
      if (v === 'n') {
        se('over', 0.7);
        await T.cut(me, `<small>${tt(did ? 'comp.saw.deny' : 'comp.saw.not')}</small>${tt(did ? 'comp.saw.deny.ng' : 'comp.saw.not.ng')}`, 'pale', 1500, 'red');
      }
      await M8.spill(me, tt(did ? 'comp.saw.back' : 'comp.saw.pay', { n: r.b }));
      T.mood(me, 'sad');
      await T.react(s0);
    }
    U.top();
    U.log(tt('comp.saw.log1', { name: x.name }), tt('comp.month.4'));
  }
  async function talk(g: any) {
    T.step(tt('comp.month.4'));
    const me = g.people[0],
      pr = RL.pres(g),
      st = RL.staff(g),
      ot = st.filter((x: any) => x !== me && x.i),
      top = () =>
        ot
          .map((x: any) => RL.gripe(g, x))
          .filter((q: any) => q.up)
          .sort((a: any, b: any) => b.n - a.n);
    if (pr === me) return talkBoss(g, ot, top);
    const q = top()[0];
    if (q && q.n > 0.3) {
      const a = q.x,
        up = q.up;
      await say(a, ln(a, 'gX', up), 'anger');
      let n = 1,
        w = q.d * 1.8;
      if (up === me) {
        const s0 = T.snap();
        const v = await T.ask(
          tt('comp.month.59', { name: a.name, v: g.gr[0] }),
          act('n', 'points_down', tt('comp.month.61'), RL.perf(g, me) >= RL.perf(g, a) ? tt('comp.month.62') : tt('comp.month.63')) +
            act('y', 'one_letter', tt('comp.month.65'), tt('comp.month.66', { name: a.name })) +
            weak(g, a) +
            act('k', 'hold', tt('comp.month.68'), ''),
          a,
        );
        if (v === 'w') {
          await bring(g, a, me, s0);
          n = 0;
        }
        if (v === 'y') {
          swap(g, a, me);
          rel(a, me, 0.22);
          await say(a, line(a, FACT.upKey(g.gr[a.i]), up), 'smile');
          n = 0;
        } else if (v === 'n') {
          await say(me, pct(a) ? tt('comp.month.70', { v: pct(me), name: a.name, v2: pct(a) }) : tt('comp.month.69', { v: pct(me), name: a.name }), 'normal');
          w += RL.perf(g, me) >= RL.perf(g, a) ? -0.6 : 0.25;
          rel(a, me, -0.05);
        }
        await T.react(s0);
      } else {
        const s0 = T.snap();
        // クビになった月は、会議に口を出せない
        const v = !me.role ? 'k' : await T.ask(
          tt('comp.month.71', { name: a.name, name2: nm(up), v: g.gr[up!.i] }),
          act('y', 'teams', tt('comp.month.73', { name: a.name }), tt('comp.month.74', { name: nm(up) })) +
            act('d', 'safe', tt('comp.month.76', { name: nm(up) }), tt('comp.month.77')) +
            (me.role ? weak(g, up) : '') +
            act('k', 'hold', tt('comp.month.78'), ''),
          a,
        );
        if (v === 'w') {
          rel(a, me, 0.2);
          await bring(g, up, a, s0);
          return void (await opinion(g));
        }
        if (v === 'y') {
          n++;
          rel(a, me, 0.12);
          rel(up, me, -0.12);
          await say(me, tt('comp.month.79', { name: a.name }), 'normal');
        } else if (v === 'd') {
          w -= 0.45;
          rel(up, me, 0.12);
          rel(a, me, -0.1);
          trust(g, me, 2);
          await say(me, tt('comp.month.80', { name: nm(up) }), 'normal');
        }
        await T.react(s0);
        await say(up, ln(up, 'df', a), 'anger');
        const y = ot.find((x: any) => x !== a && x !== up && RL.backs(g, x, a, up!));
        if (y) {
          n++;
          await say(y, ln(y, 'bk', a), 'think');
        }
      }
      if (n) await reply(g, a, up, n, w);
    } else await say(null, tt('comp.month.81'));
    await opinion(g);
  }
  // 主人公が、1回だけ意見を言う
  async function opinion(g: any) {
    const me = g.people[0],
      pr = RL.pres(g),
      st = RL.staff(g),
      ot = st.filter((x: any) => x !== me && x.i);
    const up = st.filter((x: any) => g.gr[x.i] < g.gr[0]).sort((a: any, b: any) => RL.perf(g, a) - RL.perf(g, b)),
      lo = ot.filter((x: any) => g.gr[x.i] !== 'A');
    if (!me.role) return;
    const s0 = T.snap();
    const v = await T.ask(
      tt('comp.month.82'),
      act('me', 'final', tt('comp.month.84'), g.gr[0] === 'A' ? tt('comp.month.85') : tt('comp.month.86', { v: nm(up[0]) }), !up.length) +
        act('ot', 'teams', tt('comp.month.88'), tt('comp.month.89'), !lo.length) +
        act('ag', 'crown', tt('comp.month.91'), tt('comp.month.92')) +
        act('no', 'hold', tt('comp.month.78'), ''),
      me,
    );
    if (v === 'ag') {
      trust(g, me, 3.5);
      ot.forEach((x: any) => g.gr[x.i] === 'C' && rel(x, me, -0.04));
      await say(me, tt('comp.month.93'), 'smile');
      await T.react(s0);
      const c = ot.find((x: any) => g.gr[x.i] === 'C');
      if (c) T.mood(c, 'wary');
      await say(pr, line(pr, '9g0'), 'smile');
    }
    if (v === 'me') {
      // 上の人が何人かいる時は、だれと入れ替わるかを選ぶ。弱みを持っている相手には印が付く
      up.forEach((x: any) => RL.evOf(g, x) >= 0 && T.pic(x).insertAdjacentHTML('beforeend', `<span class="wt9 wk8">${tt('comp.weak.tag')}</span>`));
      const t = up.length > 1 ? await T.pick(up, tt('comp.weak.pick')) : up[0];
      document.querySelectorAll('#cp_cast .wk8').forEach((x) => x.remove());
      const pv = me.a[g.k - 1],
        gw = pv == null || me.a[g.k] == null ? null : ri((me.a[g.k] - pv) * 100),
        d = RL.perf(g, me) - RL.perf(g, t),
        h = await T.ask(
          tt('comp.month.94', { name: nm(t) }),
          act('n', 'points_down', tt('comp.month.95'), d >= 0 ? tt('comp.month.96', { v: ri(d * 100) }) : tt('comp.month.97', { v: ri(-d * 100) })) +
            act('g', 'credit', tt('comp.month.99'), gw == null ? tt('comp.month.100') : gw >= 0 ? tt('comp.month.101', { gw }) : tt('comp.month.102', { v: -gw }), gw == null) +
            act('a', 'give_up', tt('comp.month.104'), tt('comp.month.105')) +
            weak(g, t),
          me,
        );
      if (h === 'w') return void (await bring(g, t, me, s0));
      se('warn', 0.5);
      await T.cut(me, tt('comp.month.106', { name: nm(t) }), 'resolve', 1100, 'vs', t);
      await say(me, h === 'n' ? tt('comp.month.107') : h === 'g' ? tt('comp.month.108') : tt('comp.month.109'), h === 'a' ? 'surprise' : 'smirk');
      await say(t, ln(t, 'df', me), 'anger');
      rel(t, me, -0.08);
      let n = 1;
      const y = ot.find((x: any) => x !== t && RL.backs(g, x, me, t));
      if (y) {
        n++;
        await say(y, ln(y, 'bk', me), 'think');
      }
      await reply(g, me, t, n, h === 'n' ? d * 2 * (0.5 + pr.read) : h === 'g' ? gw! / 30 : pr.warm * 0.9 + (me.t - 50) / 80 - 0.35, s0);
    }
    if (v === 'ot') {
      const a = await T.pick(lo, tt('comp.month.110'), tt('comp.month.111'));
      if (a) {
        const t = st.filter((x: any) => g.gr[x.i] < g.gr[a.i] && x !== me).sort((p: any, z: any) => RL.perf(g, p) - RL.perf(g, z))[0] || me;
        await say(me, tt('comp.month.112', { name: a.name }), 'normal');
        rel(a, me, 0.16);
        if (t !== me) {
          rel(t, me, -0.08);
          await say(t, ln(t, 'df', a), 'anger');
        }
        await reply(g, a, t, 2, (RL.perf(g, a) - RL.perf(g, t)) * 1.8, s0);
        await say(a, line(a, FACT.upKey(g.gr[a.i])), 'smile');
      }
    }
  }
  async function talkBoss(g: any, ot: any, top: any) {
    const me = g.people[0],
      done = new Set();
    let any = 0;
    for (let n = 0; n < 2; n++) {
      const q = top().filter((z: any) => !done.has(z.x.i) && z.n > 0.28)[0];
      if (!q) break;
      any = 1;
      const a = q.x,
        up = q.up;
      done.add(a.i);
      await say(a, ln(a, 'gX', up), 'anger');
      const o = ot.find((x: any) => x !== a && x !== up && RL.backs(g, x, a, up!));
      if (o) await say(o, ln(o, 'bk', a), 'think');
      const s0 = T.snap();
      const v = await T.ask(
        tt('comp.month.114', { name: a.name, v: o ? tt('comp.month.113', { name: o.name }) : '' }),
        act('r', 'balance', tt('comp.month.116'), q.d > 0.02 ? tt('comp.month.117', { name: a.name }) : tt('comp.month.118')) +
          act('p', 'lottery', tt('comp.month.120'), tt('comp.month.121')) +
          act('s', 'rotate', tt('comp.month.123'), tt('comp.month.124', { name: up.name })) +
          act('k', 'debate', tt('comp.month.126'), tt('comp.month.127')),
        a,
      );
      if (v === 's') {
        swap(g, a, up);
        a.t = cl(a.t + 5, 3, 97);
        up.t = cl(up.t - 6, 3, 97);
        await say(a, line(a, FACT.upKey(g.gr[a.i])), 'smile');
        await say(up, ln(up, 'df', a), 'anger');
      } else if (v === 'p') {
        a.next8 = 1;
        a.t = cl(a.t + 4 * (1.4 - a.sus), 3, 97);
        await say(me, tt('comp.month.128'), 'normal');
        await say(a, ln(a, 'pr'), 'smile');
        U.log(tt('comp.month.129', { name: a.name }), tt('comp.month.130'));
      } else if (v === 'r') {
        const ok = q.d <= 0.02 || a.t / 100 + a.warm * 0.4 > 0.85;
        await say(me, q.d <= 0.02 ? tt('comp.month.131') : tt('comp.month.132'), 'normal');
        a.t = cl(a.t + (ok ? 0.5 : -5), 3, 97);
        await say(a, line(a, ok ? FACT.agreeKey(g.gr[a.i]) : '9wb'), ok ? 'think' : 'anger');
      } else {
        a.t = cl(a.t - 6, 3, 97);
        if (o) o.t = cl(o.t - 3, 3, 97);
        await say(me, tt('comp.month.133'), 'smirk');
        T.shake(a);
        T.mood(a, 'anger');
        se('ng', 0.6);
      }
      await T.react(s0);
    }
    if (!any) await say(null, tt('comp.month.134'));
  }

  // ---- 5 給料 ----
  async function pay(g: any) {
    T.step(tt('comp.month.5'));
    const me = g.people[0],
      pr = RL.pres(g);
    RL.graded(g);
    const r = RL.pay(g);
    g.last = r;
    M8.sal = r.me.sal;
    const L = T.list();
    if (r.minus) {
      const b = r.blame != null ? g.people[r.blame] : null;
      se('over');
      await say(null, tt('comp.month.135'));
      if (b) {
        await say(null, tt('comp.month.136', { name: nm(b) }));
        T.shake(b);
        L.forEach((x: any) => T.mood(x, x === b ? 'pale' : 'wary'));
        if (b.i) await say(b, line(b, '8bl'), 'anger');
        else {
          WD.jolt(8);
          await say(null, tt('comp.month.137'));
        }
      }
    } else if (g.k < 2) await say(null, tt('comp.month.138'));
    for (const x of L) {
      se('chip', 0.6);
      T.note(x, `${r.minus ? '' : `${tt('comp.month.5')} `}<b>${x.sal < 0 ? tt('comp.month.139') + -x.sal : x.sal}</b>`);
      await U.sleep(200);
    }
    if (!r.minus) {
      $('#cut').innerHTML = `<div class="env" id="cp_env"><span>${tt('comp.month.141', { v: g.gr[0] ? tt('comp.month.140') + g.gr[0] : '' })}</span></div>`;
      T.mp(`<p class="say">${tt('comp.month.142')}</p>`);
      await new Promise((ok: any) => {
        const e = $('#env'),
          f = () => {
            t();
            ok();
          },
          t = later(f, 6000);
        e.onclick = f;
      });
      // 封筒が真ん中で開き、額の紙が出る。押すまで残し、押すとお金が右上の手持ちへ飛ぶ
      const sum = me.sal + (me.com || 0) + (me.vg || 0);
      $('#cut').innerHTML = `<div class="slip9"><small>${me === pr || !g.gr[0] ? '' : tt('comp.month.143', { v: g.gr[0] })}</small><p>${tt('comp.month.5')}<b>${tt('comp.month.pay', { n: sum })}</b></p>${me.com ? `<small>${tt('comp.month.payof', { sal: me.sal, com: me.com })}</small>` : ''}${me.vg ? `<small class="vy9">${tt('comp.vow.pay', { n: me.vg })}</small>` : ''}<i>${tt('comp.month.paytap')}</i></div>`;
      se('flip');
      se('win', 0.5);
      T.mood(me, g.gr[0] === 'A' || me === pr ? 'smirk' : g.gr[0] === 'C' ? 'surprise' : 'smile');
      T.mp('');
      await U.sleep(350);
      await T.tap(60000);
      $('#cut').innerHTML = '';
      U.from(422, 170);
      U.top();
      await U.sleep(1500);
    } else {
      U.top();
      await U.sleep(900);
    }
    // 給料が出た月は、封筒の紙で額を見ているので、くり返さない
    if (r.minus)
      await say(
        null,
        tt('comp.month.147', {
          v: me === pr || !g.gr[0] ? tt('comp.month.1') : tt('comp.month.143', { v: g.gr[0] }),
          v2: r.minus ? tt('comp.month.144', { sal: -me.sal }) : tt('comp.month.145', { sal: me.sal }),
          v3: me.com ? tt('comp.month.146', { com: me.com }) : '',
        }),
      );
    const c = FACT.payGripe(L, g);
    if (c) {
      c.x.broke8 = 0;
      await say(c.x, line(c.x, c.k), 'anger');
    }
    U.log(
      tt('comp.month.150', {
        v: g.gr[0] || tt('comp.month.139'),
        v2: r.minus ? tt('comp.month.148') : tt('comp.month.5'),
        v3: Math.abs(me.sal),
        v4: me.com ? tt('comp.month.149', { com: me.com }) : '',
      }),
      tt('comp.month.151'),
    );
  }

  // ---- 6 社長の犬：希望した人の中から、社長が選ぶ ----
  async function dog(g: any) {
    const me = g.people[0],
      pr = RL.pres(g),
      C = RL.wants(g),
      must = dogDay(g);
    if (!must && (RL.dog(g) || (!C.length && pr === me))) return;
    if (must) T.step(tt('comp.month.6'));
    L0().forEach((x: any) => {
      T.badge(x, '');
    });
    await say(null, pr === me ? tt('comp.month.152') : tt('comp.month.153', { name: pr.name }));
    if (pr !== me && me.role !== 'sen') {
      const v = await T.ask(
        tt('comp.month.154'),
        act('y', 'one_letter', tt('comp.month.156'), RL.dog(g) === me ? tt('comp.month.157') : tt('comp.month.158')) + act('n', 'hold', tt('comp.month.159'), ''),
        me,
      );
      if (v === 'y') C.push(me);
    }
    for (const x of C) {
      se('vote', 0.6);
      T.badge(x, [`<img src="${U.icon('one_letter')}" alt="">`, 'hd9']);
      T.mood(x, x.t < 45 ? 'sad' : 'smile');
      await U.sleep(260);
    }
    // 手を挙げた人のうち1人が、わけを話す
    const why = C.find((x: any) => x.i && line(x, '9dw'));
    if (why) await say(why, line(why, '9dw'), 'resolve');
    let d: any = null;
    if (!C.length) {
      se('ng', 0.5);
      await say(null, tt('comp.month.160'));
    } else if (pr === me) d = await T.pick(C, tt('comp.month.161'), tt('comp.month.162'), (x: any) => tt('comp.sure.dog', { name: x.name }));
    else {
      d = RL.pickDog(g, C);
      if (d && C.length > 1) {
        T.wait(tt('comp.stage.dogpick', { name: pr.name }));
        T.dark(true);
        await T.roam(C, d);
        await U.sleep(700);
        T.dark(false);
      }
    }
    const old = RL.dog(g);
    if (old && old !== d) {
      se('latch');
      await U.big(`<div class="dgr off"><img src="${U.pic(old, old.i ? 'sad' : 'pale')}" alt="">${FX.EARS}</div><small>${nm(old)}</small>${tt('comp.month.163')}`, 2800);
      if (old.i) await say(old, line(old, '8ls'), 'sad');
    }
    RL.setDog(g, d);
    T.ears();
    C.forEach((x: any) => T.badge(x, ''));
    if (d && d !== old) {
      se('jingle');
      await U.big(
        `<div class="dgr"><img src="${U.pic(d, 'smirk')}" alt="">${FX.EARS}</div><small>${tt('comp.month.164')}</small>${tt('comp.month.165', { name: nm(d) })}`,
        3000,
      );
      if (d.i) await say(d, line(d, '8dg'), 'smirk');
      U.log(tt('comp.month.165', { name: nm(d) }), tt('comp.month.6'));
    } else if (d) await say(null, tt('comp.month.166', { name: nm(d) }));
    U.top();
  }
  const L0 = () => T.list();

  // ---- 7 部署の予算 ----
  async function budget(g: any) {
    T.step(tt('comp.month.7'));
    T.clear();
    const me = g.people[0],
      pr = RL.pres(g),
      c = RL.budCost(g),
      lv = g.co.lv;
    if (!RL.canBud(g)) {
      await say(null, tt('comp.month.167', { v: ri(c * 1.6) }));
      return;
    }
    let d: any;
    if (pr === me) {
      const v = await T.ask(
        tt('comp.month.168', { c }),
        RL.DEP.map((x: any) => act(x, `<img src="${art(`e_${x}`)}" alt="">`, tt('comp.month.169', { x: depName(x) }), lv[x] > 4 ? tt('comp.month.170') : `Lv${lv[x]} → Lv${lv[x] + 1}`, lv[x] > 4)).join('') +
          act('no', 'no_flip', tt('comp.month.172'), tt('comp.month.173')),
      );
      if (v === 'no' || !v) {
        await say(me, tt('comp.month.174'), 'normal');
        return;
      }
      d = v;
    } else d = RL.bestDep(g);
    const n = RL.giveBud(g, d),
      h = RL.by(g, RL.headOf(d)) || RL.by(g, d);
    se('win', 0.6);
    await U.big(`<small>${tt('comp.month.176', { c })}</small>${tt('comp.month.177', { d: depName(d), n })}<small>${tt('comp.month.178', { d: depName(d) })}</small>`, 3000);
    U.top();
    if (h && h.i) await say(h, line(h, '9tk'), 'smile');
    U.log(tt('comp.month.179', { d: depName(d), n }), tt('comp.month.7'));
  }

  M8.word = word;
  M8.month = async (g: any, hf: any) => {
    RL.favour(g, hf);
    U.pend = () => 0; // この月に集めた信頼は、いま計算に入った
    RL.vowed(g);
    const b = RL.books(g);
    WD.lock = true;
    WD.btn(null);
    WD.btn2(null);
    U.clk(tt('comp.month.151'));
    T.open(seats(g), { steps: STEPS(g) });
    U.trust();
    await board(g, b);
    U.top();
    await U.sleep(1100);
    AU.bgm('vote', 0.36);
    await report(g, b);
    for (const n of g.note)
      if (n.t === 'expose') {
        const x = g.people[n.x],
          z = g.people[n.z];
        // 密告：立ち上がった人から、名指しされた人へ灯りが移る
        se('warn');
        T.dark(true);
        T.spot(x);
        T.mood(x, 'smirk');
        await say(null, tt('comp.month.180', { name: x.name }));
        T.spot(z);
        T.shake(z);
        T.mood(z, 'pale');
        se('over', 0.6);
        await T.cut(z, `<small>${tt('comp.stage.snitch')}</small>${nm(z)}`, 'pale', 1400, 'name');
        T.dark(false);
        await say(null, tt('comp.month.181', { name: nm(z), n: n.n }));
        if (z.i) await say(z, line(z, '8ac'), 'pale');
        U.log(tt('comp.month.182', { name: x.name, name2: nm(z) }), tt('comp.month.183'));
      }
    T.calm();
    await grade(g);
    await talk(g);
    await pay(g);
    const kept = RL.settle(g);
    if (kept > 0) {
      se('win');
      await U.big(`<small>${tt('comp.meet.74')}</small>${tt('comp.meet.75', { n: kept })}<small>${tt('comp.meet.76')}</small>`, 3200);
      U.log(tt('comp.meet.77', { n: kept }), tt('comp.meet.7'));
      U.top();
    }
    T.calm();
    if (g.k < 11) await vows(g);
    await dog(g);
    if (RL.isQ(g)) await budget(g);
    if (!RL.isQ(g)) T.close();
  };
}
