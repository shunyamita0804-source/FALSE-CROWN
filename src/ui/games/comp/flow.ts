import { monthWord, t as tt } from '../../../i18n/i18n';
import { COMP_CONF, compMonth, compSeg, compSegOf, type CompRow, type CompState } from '../../../matches/comp';
import * as RL from '../../../matches/comp_rule';
import { $, AU, BO, E8, FR, FX, JOB, M8, TB, U, WD, alive, art, img, depName, line, roleName } from './ctx';

/** 受付で役職（メダルかランダム）→ 代表取締役の紹介 → 12か月（仕事 → 自由時間 → 出来事 → 定例会、四半期は役員会議）→ 決算。場面が終わるたびに、会社の状態を手として出す */
export function initFlow(): void {
  const { se, btn } = U,
    ri = Math.round,
    R = RL.rand,
    F = FR;
  /** もう説明した事 */
  let taught: any = {};
  const nm = (p: any) => (p.i ? p.name : tt('comp.flow.1'));
  F.taught = () => taught;
  U.log = (t: any, k: any) => U.notes.push({ t, k, m: RL.MON[Math.min(11, U.g.k)] });
  const hide = () =>
    ['#cmd', '#dlg', '#cast', '#modal', '#big', '#bg', '#shade', '#job', '#nws', '#pc', '#evb', '#act2'].forEach((s: any) => {
      const e = $(s);
      if (e) e.hidden = true;
    });
  const flip = async (t: any, sub: any, ms = 1900) => {
    se('flip');
    await U.big(`<div class="cal"><i></i><b>${t}</b></div><small>${sub}</small>`, ms);
  };
  /** 月のカレンダーの後に、最終決算まであと何か月かを出す。押さなくても進む */
  const left = async (k: number) => {
    const v = ({ 6: '6', 9: '3', 10: '2', 11: '1' } as Record<number, string>)[k];
    if (!v) return;
    se(k === 11 ? 'warn' : 'sel', 0.6);
    await U.big(
      `<div class="lf9 ${k > 9 ? 'hot' : ''}"><p>${tt('comp.left.t')}</p><b>${tt('comp.left.' + v)}</b><ol>${RL.MON.slice(0, 12).map((m: any, i: number) => `<li class="${i < k ? 'ok' : i === k ? 'nw' : ''}">${m}</li>`).join('')}</ol></div>`,
      1700,
    );
  };
  const world = (r: any, x: any, y: any) => {
    hide();
    WD.clear();
    WD.reset();
    F.cast();
    WD.A.forEach((a: any, i: any) => {
      if (!a.i || !a.p.role) return;
      if (a.p.role === 'pres') return WD.seat(a);
      if (i % 3) return F.toDesk(a, true);
      [a.room, a.x, a.y] = ['hub', 330 + i * 90, i % 2 ? 560 : 400];
      if (!WD.free(a.room, a.x, a.y)) [a.room, a.x, a.y] = ['hub', 330, 560];
    });
    WD.dyn = F.lux();
    WD.start(r, x, y);
  };

  const WHAT: any = {
    pres: tt('comp.flow.16'),
    sen: tt('comp.flow.17'),
    sales_h: tt('comp.flow.18'),
    dev_h: tt('comp.flow.19'),
    pr_h: tt('comp.flow.20'),
    sales: tt('comp.flow.21'),
    dev: tt('comp.flow.22'),
    pr: tt('comp.flow.23'),
  };  async function reception(io: any) {
    hide();
    WD.A = [];
    WD.hero = WD.add({ w: 'hero', sp: WD.HERO, i: 0 });
    WD.clear();
    WD.reset();
    AU.bgm('walk', 0.4);
    const cl = WD.add({ w: 'clerk', room: 'recep', x: 640, y: 262, dir: 0 });
    cl.tmp = 1;
    for (const r of ['hub', 'pres', 'sales', 'dev', 'pr', 'sen', 'rest']) img(`m_${r}`);
    // ほかの7人は、先に来て待っている
    io.view().players.filter((w: any) => w !== 'hero').forEach((w: any, i: any) => {
      const [x, y] = [[250, 330], [340, 420], [240, 510], [400, 540], [930, 330], [1020, 430], [920, 520]][i]!;
      WD.add({ w, i: i + 1, room: 'recep', x, y, dir: x < 640 ? 3 : 2, sp: WD.NPC }).tmp = 1;
    });
    WD.extra.recep = [['o_recep', 640, 352, 330, 60]];
    WD.start('recep', 640, 590);
    const bank = io.view().bank,
      max = Math.min(COMP_CONF.desk.max, bank);
    $('#top').hidden = false;
    $('#rol').textContent = '';
    $('#rnk').hidden = true;
    $('#mon').textContent = tt('comp.flow.24');
    $('#mc').hidden = $('#mg').hidden = $('#blog').hidden = true;
    U.clk(tt('comp.flow.26', { n: bank }));
    await new Promise((ok: any) => {
      // ▼は受付の人の頭の上。頭の上まで見えるよう、見る高さを決めておく
      WD.eye = { x: 640, y: 400 };
      WD.aim = { room: 'recep', x: 640, y: 420, mx: 640, my: 118 };
      WD.lock = false;
      WD.tick = () => {
        const h = WD.hero;
        if ((WD.aim.off = Math.hypot(h.x - 640, h.y - 410) < 100))
          WD.btn(tt('comp.flow.27'), () => {
            WD.lock = true;
            WD.btn(null);
            WD.tick = WD.aim = WD.eye = null;
            ok();
          });
        else WD.btn(null);
      };
    });
    let v: any, n = 0;
    for (;;) {
      v = await M8.ask(
        `${tt('comp.flow.28')}<small>${tt('comp.flow.29', { n: bank })}</small>`,
        `<div class="ro8">${RL.ROLES.map((r) => `<button data-v="${r}" ${max ? '' : 'disabled'}><img src="${emblem(r)}" alt=""><b>${roleName(r)}</b><small>${WHAT[r]}</small></button>`).join('')}</div><div class="ch">${btn('?', tt('comp.flow.30'), tt('comp.flow.31'), 1)}</div>`,
      );
      if (v === '?') break;
      const m = await M8.ask(
        tt('comp.flow.32', { v: roleName(v) }),
        `<p class="nb">${tt('comp.flow.35')}</p><div class="ch">${Array.from({ length: max }, (_, i) => btn(i + 1, i + 1 + tt('comp.flow.33'), tt('comp.flow.34', { i: i + 1 }), i === 0)).join('')}${btn('b', tt('comp.flow.back'))}</div>`,
      );
      if (m === 'b') continue;
      n = +m;
      break;
    }
    io.send({ t: 'role', role: v === '?' ? null : v, bid: v === '?' ? 0 : n });
    $('#mc').hidden = $('#mg').hidden = $('#blog').hidden = false;
    U.g = io.load();
    await drawn(v === '?' ? null : v);
    WD.lock = true;
    se('bell');
    WD.clear();
    $('#top').hidden = true;
  }
  /** くじの結果。自分が望んだ席は1つの画面で、ほかの人の抽選は1枚にまとめて見せる */
  async function drawn(want: any) {
    const g = U.g, P = (who: any) => g.people.find((x: any) => x.who === who), lots = U.io.view().lots;
    const mine = want && lots.find((l: any) => l.role === want);
    if (mine) {
      const v = roleName(want);
      se('vote');
      if (mine.bids.length < 2) await U.big(`<small>${tt('comp.flow.37')}</small>${tt('comp.flow.38', { v })}`, 2200);
      else {
        await U.big(`<div class="lot"><h2>${tt('comp.flow.40', { v })}</h2><div>${mine.bids.map((b: any) => `<figure>${U.face(P(b.who))}<figcaption>${nm(P(b.who))}<small>${tt('comp.flow.39', { k: b.n })}</small></figcaption></figure>`).join('')}</div></div>`, 3000);
        se('jingle');
        const w = P(mine.win);
        await U.big(`<small>${tt('comp.flow.43')}</small>${nm(w)}<small>${w.i ? tt('comp.flow.41') : tt('comp.flow.42', { v })}</small>`, 2800);
      }
    }
    const L = lots.filter((l: any) => l !== mine);
    if (L.length) await U.big(`<div class="lot"><h2>${tt('comp.flow.others')}</h2><div>${L.map((l: any) => `<figure>${U.face(P(l.win))}<figcaption>${nm(P(l.win))}<small>${roleName(l.role)}</small></figcaption></figure>`).join('')}</div></div>`, 3000);
  }
  const emblem = (r: any) => art({ pres: 'e_ceo', sen: 'e_sen', sales_h: 'e_sales', dev_h: 'e_dev', pr_h: 'e_pr', sales: 'e_sales0', dev: 'e_dev0', pr: 'e_pr0' }[r as string]!);
  U.emblem = emblem;
  async function reveal(g: any) {
    const html = `<div class="tms rv8"><h2>${tt('comp.flow.44')}</h2><div>${RL.ROLES.map((r, i) => {
      const p = RL.by(g, r)!;
      return `<figure class="${p.i ? '' : 'me'}" style="animation-delay:${0.2 + i * 0.16}s"><img class="em" src="${emblem(r)}" alt="">${U.face(p)}<figcaption><b>${roleName(r)}</b>${nm(p)}</figcaption></figure>`;
    }).join('')}</div></div>`;
    const p = U.big(html, 6000);
    for (let i = 0; i < 8; i++) {
      se('vote', 0.5);
      await U.sleep(170);
    }
    await p;
  }

  async function work(g: any) {
    const me = g.people[0],
      d = RL.dep(me),
      q = RL.q(g);
    RL.on(g).forEach((x: any) => {
      if (x.i && RL.dep(x)) RL.npcWork(g, x);
    });
    const pr = RL.pres(g);
    if (pr.i) RL.invest(g, RL.npcRet(g, pr));
    const [r, x, y] = F.desk(me);
    AU.bgm('walk', 0.4);
    if (me === pr) {
      const w = BO.world(RL.tier(g)),
        f = RL.fund(g);
      if (f < 6) {
        await F.go(r, x, y, tt('comp.flow.45'), tt('comp.flow.46'), F.deskPic(me));
        se('ng');
        await U.big(`<div class="rep"><img src="${U.pic(me, 'pale')}" alt=""><div>${tt('comp.flow.47')}<small>${tt('comp.flow.48')}</small></div></div>`, 3200);
        RL.invest(g, 0);
        back(r, x, y);
        return;
      }
      BO.memo = [];
      await F.go(r, x, y, tt('comp.flow.49'), tt('comp.flow.46'), F.deskPic(me));
      await BO.news(w, !taught.boss);
      taught.boss = 1;
      const v = await BO.pc(w, f, g.co.cash),
        n = RL.invest(g, v);
      U.log(tt('comp.flow.51', { f, v: n >= 0 ? tt('comp.flow.50') : '', n }), tt('comp.flow.52'));
      back(r, x, y);
    } else if (d) {
      await F.go(r, x, y, tt('comp.flow.53'), tt('comp.flow.54', { d: depName(d) }), F.deskPic(me));
      const a = await JOB.run(d, q, !taught[d] ? 'new' : !taught[d + q]);
      taught[d] = taught[d + q] = 1;
      RL.work(g, me, a);
      U.log(tt('comp.flow.55', { d: depName(d), v: ri(a * 100) }), tt('comp.flow.56'));
      back(r, x, y);
    } else if (RL.due(g)) {
      // 先月のお金が足りない月は、3つの部屋の帳簿を調べる
      if (!taught.led) {
        taught.led = 1;
        await U.modal(`<h2>${tt('comp.led.k')}</h2><div class="how w1"><ol><li>${tt('comp.led.1', { n: RL.lost(g, g.k - 1) })}</li><li>${tt('comp.led.2')}</li><li>${tt('comp.led.3')}</li></ol></div><div class="acts">${btn('ok', tt('comp.flow.78'), '', 1)}</div>`);
      }
      const n = await F.audit(g);
      RL.audited(g, me, n);
      WD.lock = true;
      WD.btn(null);
      await U.big(`<small>${tt('comp.led.k')}</small>${tt('comp.led.end', { n })}`, 2400);
      back(WD.room, WD.hero.x, WD.hero.y);
    } else {
      await F.go(r, x, y, tt('comp.flow.53'), tt('comp.flow.57'), F.deskPic(me));
      // 途中で閉じた仕事があれば、その部署の続きから
      const w = U.io.state().job?.d ?? await M8.ask(
          tt('comp.flow.58'),
          `<p class="nb">${tt('comp.flow.60')}</p><div class="ch">${RL.DEP.map((z) => btn(z, tt('comp.flow.59', { z: depName(z) }), `Lv${g.co.lv[z]}`)).join('')}</div>`,
        ),
        a = await JOB.run(w, q, !taught[w] ? 'new' : !taught[w + q]);
      taught[w] = taught[w + q] = 1;
      RL.help(g, me, w, a);
      U.log(tt('comp.flow.61', { w: depName(w), v: ri(a * 100) }), tt('comp.flow.56'));
      back(r, x, y);
    }
  }
  const back = (r: any, x: any, y: any) => {
    hide();
    WD.show = true;
    WD.start(r, x, y);
    WD.dyn = F.lux();
    AU.bgm('walk', 0.4);
  };
  const HOW: any = {
    pres: [tt('comp.flow.62'), [tt('comp.flow.63'), tt('comp.flow.64'), tt('comp.flow.65'), tt('comp.flow.66')], tt('comp.flow.67')],
    sen: [tt('comp.flow.68'), [tt('comp.flow.69'), tt('comp.flow.70'), tt('comp.flow.71'), tt('comp.flow.72')], tt('comp.flow.73')],
    dep: [tt('comp.flow.74'), [tt('comp.flow.69'), tt('comp.flow.70'), tt('comp.flow.75'), tt('comp.flow.76')], tt('comp.flow.77')],
  };
  const how = async (k: any) => {
    const [t, L, b] = HOW[k];
    await U.modal(
      `<h2>${t}</h2><div class="how"><ol>${L.map((x: any) => `<li>${x}</li>`).join('')}</ol><div class="tipb"><b>${tt('comp.flow.79')}</b>${b}</div></div><p class="how9">${tt('comp.flow.80')}</p><div class="acts">${btn('ok', tt('comp.flow.78'), '', 1)}</div>`,
    );
  };
  async function free(g: any) {
    const me = g.people[0],
      k = RL.dep(me) ? 'dep' : me.role;
    WD.lock = true;
    if (!taught['f' + k]) {
      taught['f' + k] = 1;
      await how(k);
    }
    if (!taught.mk) {
      taught.mk = 1;
      U.toast(tt('comp.mark.how'), 4200);
      F.tip = 4400;
    }
    const r = await F.run(g);
    U.hush();
    if (r.S.got) U.log(tt('comp.flow.82', { v: ri(r.S.got) }), tt('comp.meet.7'));
    return r.hf;
  }
  const expose = async (g: any) => {
    const z = g.people[g.exp8],
      n = RL.drain(g, z);
    g.exp8 = null;
    g.ev = g.ev.filter((e: any) => e.who !== z.i);
    if (!n || !z.role) {
      await U.big(`<small>${tt('comp.flow.97', { name: z.name })}</small>${tt('comp.flow.98')}`, 2400);
      return;
    }
    z.caught = 1;
    const me = g.people[0];
    me.gold += ri(n * 0.7);
    g.co.cash += ri(n * 0.3);
    if (z.role === 'pres') {
      g.S -= 12;
      g.W += 12;
    } else z.t = Math.max(3, z.t - 18);
    se('warn');
    await M8.spill(z, `<small>${tt('comp.stage.exposed')}</small>${tt('comp.flow.99', { name: z.name, n })}`);
    if (z.i) await U.say(z, line(z, '8ac'), 'pale');
    se('win');
    U.from(422, 200);
    U.top();
    await U.big(`<small>${nm(z)}</small>${tt('comp.flow.100', { v: ri(n * 0.7) })}`, 2400, { ic: 'p_env' });
    U.log(tt('comp.flow.101', { name: z.name, v: ri(n * 0.7) }), tt('comp.flow.102'));
  };  // ---- 1か月を、場面ごとに進める ----
  /** 会社の中を歩ける形にする（開き直した時と、紹介や出来事の後） */
  const floor = (g: any) => {
    world('hub', 640, 560);
    AU.bgm('walk', 0.4);
    U.g = g;
  };
  let up = false,
    hf = 0;
  const SEG: Record<string, (g: any, io: any) => Promise<number | void>> = {
    open: async (g, io) => {
      const me = g.people[0],
        m = monthWord(RL.MON[g.k]!);
      hide();
      WD.show = false;
      hf = 0;
      if (!me.role) {
        U.top();
        await flip(tt('comp.flow.105', { v: m }), RL.isQ(g) ? tt('comp.flow.84') : '');
        await left(g.k);
        if (await out(g)) return ffwd(io);
        RL.begin(g);
        g.rv = null;
        return;
      }
      RL.begin(g);
      U.top();
      await flip(tt('comp.flow.105', { v: m }), RL.isQ(g) ? tt('comp.flow.84') : g.k ? '' : tt('comp.flow.85'));
      await left(g.k);
      if (g.carded !== RL.pres(g).i) await FX.CEO(g);
      floor(g);
      if (g.k % 3 === 0) {
        hf += await F.bow(g, !taught.bow);
        taught.bow = 1;
      }
      if (g.rv) {
        await FX.RV(g);
        floor(g);
      }
      up = true;
    },
    work: async (g) => {
      const me = g.people[0];
      if (!me.role) {
        RL.on(g).forEach((x) => {
          if (RL.dep(x)) RL.npcWork(g, x);
        });
        RL.npcSteal(g);
        RL.invest(g, RL.npcRet(g, RL.pres(g)));
        RL.npcScatter(g);
        return;
      }
      WD.A.forEach((a: any) => {
        if (a.i && a.p.role === 'pres') WD.seat(a);
        else if (a.i && a.p.role) F.toDesk(a);
      });
      WD.dyn = F.lux();
      await work(g);
    },
    free: async (g) => {
      if (g.people[0].role) hf += await free(g);
      U.trust();
    },
    event: async (g) => {
      if (!g.people[0].role) return;
      if (g.k % 3 === 0 && g.k) {
        const x = E8.pleaWho(g);
        if (x && R() < 0.6) await E8.plea(g, x);
      }
      if (g.k % 3 === 1) {
        g.evs = g.evs?.length ? g.evs : E8.plan();
        hf += await E8.run(g, g.evs.shift());
        U.trust();
      }
    },
    meet: async (g) => {
      WD.lock = true;
      await M8.month(g, hf);
      hf = 0;
    },
    board: async (g) => {
      if (RL.isQ(g)) await M8.board(g);
      $('#bg').hidden = true;
      if (g.exp8 != null) await expose(g);
      up = false;
    },
  };
  /** クビの後の1か月。早送りを選んだら true */
  async function out(g: any): Promise<boolean> {
    const me = g.people[0];
    U.bg('r_out');
    $('#bg').hidden = false;
    AU.bgm('lose', 0.4);
    const E = g.ev.map((e: any) => g.people[e.who]).filter((x: any) => x.role),
      z = E.find((x: any) => x.bag > 0) || E[0];
    const v = await M8.ask(
      tt('comp.flow.86'),
      `<div class="rep"><img src="${U.pic(me, 'pale')}" alt=""><div><p>${tt('comp.flow.93', { gold: me.gold })}</p><small>${tt('comp.flow.94')}</small></div></div><div class="ch">${btn('b', tt('comp.flow.87'), tt('comp.flow.88'))}${z ? btn('e', tt('comp.flow.89', { name: z.name }), tt('comp.flow.90'), 1) : ''}${btn('f', tt('comp.flow.91'), tt('comp.flow.92'))}</div>`,
    );
    if (v === 'b') {
      g.beg = Math.min(0.5, (g.beg || 0) + 0.14);
      se('shut', 0.5);
      await U.big(`<div class="fire8 rn"><div class="dgz one"><img src="${U.pic(me, 'pale')}" alt=""></div><p><small>${tt('comp.flow.95')}</small>${tt('comp.flow.96')}</p></div>`, 2800);
    }
    if (v === 'e') g.exp8 = z.i;
    return v === 'f';
  }
  /** 早送り：会社の計算（auto）を1か月ずつ進めて、日めくりだけを見せる */
  async function ffwd(io: any): Promise<number> {
    U.bg('r_out');
    $('#bg').hidden = false;
    for (;;) {
      const was = U.g.people.map((p: any) => p.role);
      io.send({ t: 'auto' });
      const g = (U.g = io.load()),
        f = g.people.find((p: any, i: any) => was[i] && !p.role);
      se('flip', 0.6);
      await U.big(
        `<div class="cal"><i></i><b>${tt('comp.flow.105', { v: monthWord(RL.MON[g.k - 1]!) })}</b></div><small>${tt('comp.flow.106', { v: f ? tt('comp.flow.103', { name: nm(f) }) : tt('comp.flow.104'), gold: g.people[0].gold })}</small>`,
        700,
      );
      if (g.people[0].role && g.k < 12) {
        se('win');
        await U.big(`<small>${tt('comp.flow.107')}</small>${tt('comp.flow.108', { role: roleName(g.people[0].role) })}`, 2800);
        return -1;
      }
      if (io.state().phase === 'done') return -1;
    }
  }

  /** 始めから、または開き直した所から、終わりまで */
  U.play = async (io: any) => {
    U.io = io;
    const s0: CompState = io.state();
    if (s0.phase === 'desk') {
      taught = {};
      U.notes = [];
      await reception(io);
      await reveal(U.g);
    } else {
      const ui: any = structuredClone(s0.ui);
      taught = ui.taught ?? {};
      U.notes = ui.notes ?? [];
      hf = ui.hf ?? 0;
      U.g = io.load();
    }
    U.top0();
    while (alive()) {
      const s: CompState = io.state();
      if (s.phase === 'done') break;
      const at = s.at,
        seg = compSegOf(at),
        g = U.g;
      io.send({ t: 'open', at });
      compSeg(io.state(), at);
      // この月に集めた社長の信頼。定例会で計算に入るまでは、ゲージに足して見せる
      U.pend = () => hf + (F.S?.on ? F.hfOf(F.S.fav) : 0);
      if (seg !== 'open') {
        U.top();
        // 開き直した時は、どの場面でも先に会社の中を作る（社長の出来事・社長が降りる場面・退職の場面も、歩く人を使う）
        if (!up && g.people[0].role) floor(g);
        up = true;
      }
      if ((await SEG[seg](g, io)) === -1) continue;
      if (!alive()) return;
      // 外から手が進んでいたら、いまの状態から続ける
      if (io.state().at !== at) {
        U.g = io.load();
        up = false;
        continue;
      }
      const next = at + 1;
      g.k = compMonth(next);
      io.send({ t: 'step', at: next, g: io.pack(g), ui: { taught, notes: U.notes.slice(-60), hf } });
    }
    if (alive()) await result(io.view().rows);
  };

  // ---- 決算 ----
  async function result(rows: CompRow[]) {
    const g = (U.g = U.io.load()),
      P = (who: any) => g.people.find((x: any) => x.who === who),
      p = g.people[0],
      n = rows.length,
      rank = (x: any) => rows.findIndex((r) => r.who === x.who) + 1,
      down = n - COMP_CONF.fall;
    WD.lock = true;
    hide();
    WD.show = false;
    $('#top').hidden = true;
    U.bg('r_rules');
    $('#bg').hidden = false;
    AU.bgm('vote', 0.5);
    await U.big(`<small>${tt('comp.flow.109')}</small>${tt('comp.flow.110')}`, 2400);
    se('coin2');
    await U.big(
      `<small>${tt('comp.flow.113', { v: ri(g.co.cash) })}</small>${tt('comp.flow.114', { length: RL.on(g).length })}<small>${p.role ? tt('comp.flow.111', { bn: p.bn }) : tt('comp.flow.112')}</small>`,
      3600,
    );
    const me = rank(p),
      bad = me > down;
    // 1位から順に、助かった人が決まる。最後の1席は、残った人の間を灯りが迷う
    const L = RL.ROLES.map((r) => rows.find((x) => x.to === r))
      .concat(rows.filter((x) => !(RL.ROLES as readonly unknown[]).includes(x.to)))
      .filter((x, k, a) => x && a.indexOf(x) === k)
      .map((x) => P(x!.who));
    TB.open(L, { bg: 'r_rules' });
    const safe = async (r: CompRow, ms: number) => {
      const x = P(r.who);
      TB.lit(x, x.i ? 'smile' : 'laugh');
      TB.badge(x, [tt('comp.flow.121', { rank: rank(x) }), 'vn']);
      TB.note(x, `<b>${r.gold} G</b>`);
      se(x.i ? 'vote' : 'jingle', 0.7);
      TB.mp(`<p class="say big3">${tt('comp.stage.safe', { rank: rank(x), name: nm(x) })}</p>`);
      await U.sleep(ms);
    };
    TB.wait(tt('comp.stage.rank'));
    await U.sleep(1300);
    for (const r of rows.slice(0, down - 1)) await safe(r, r.who === p.who ? 1900 : 1050);
    const C = rows.slice(down - 1).map((r) => P(r.who)),
      edge = rows[down - 1]!;
    TB.dark(true);
    C.forEach((x: any) => TB.mood(x, 'pale'));
    TB.wait(tt('comp.stage.last', { n: C.length }));
    se('warn', 0.6);
    await U.sleep(1500);
    await TB.roam(C, P(edge.who));
    await U.sleep(400);
    TB.dark(false);
    await safe(edge, 1900);
    for (const r of rows.slice(down)) {
      const x = P(r.who);
      TB.badge(x, [tt('comp.flow.121', { rank: rank(x) }), 'vy']);
      TB.note(x, `<b>${r.gold} G</b>`);
      TB.shake(x);
      se('over', 0.6);
      await TB.cut(x, `<small>${tt('comp.flow.115', { rank: rank(x), gold: r.gold })}</small>${tt('comp.flow.116', { name: nm(x) })}`, 'pale', 1900, 'name');
    }
    TB.close();
    AU.bgm(bad ? 'lose' : 'win', 0.5);
    await U.big(
      `<div class="rep"><img src="${U.pic(p, bad ? 'pale' : me < 3 ? 'laugh' : 'smile')}" alt=""><div><small>${tt('comp.flow.120')}</small><b>${tt('comp.flow.121', { rank: me })}</b><small>${bad ? tt('comp.flow.117') : me === 1 ? tt('comp.flow.118') : tt('comp.flow.119')}</small></div></div>`,
      3800,
    );
    await U.modal(
      `<h2>${tt('comp.flow.124')}</h2><table><tr><th>${tt('comp.flow.125')}</th><th style="text-align:left">${tt('comp.flow.126')}</th><th>${tt('comp.flow.127')}</th><th>${tt('comp.flow.128')}</th><th>${tt('comp.flow.129')}</th><th>${tt('comp.flow.130')}</th><th>${tt('comp.flow.131')}</th></tr>${rows.map((r, i) => `<tr class="${i >= down ? 'out' : ''} ${r.who === p.who ? 'me' : ''}"><td>${i + 1}</td><td>${U.face(P(r.who))}${nm(P(r.who))}</td><td>${roleName(r.from)}</td><td>${roleName(r.to)}</td><td><b>${r.gold}</b></td><td>${r.hid || tt('comp.flow.25')}</td><td>${r.bonus ? tt('comp.flow.50') + r.bonus : tt('comp.flow.25')}</td></tr>`).join('')}</table><div class="acts" style="margin-top:8px">${btn('ok', tt('comp.close'), '', 1)}</div>`,
    );
  }
  U.result = result;
  $('#blog').onclick = () => {
    se('paper');
    const g = U.g,
      r = (g && g.rec) || [];
    U.modal(
      `<button class="x" aria-label="${tt('comp.close')}"></button><h2>${tt('comp.flow.210')}</h2>${r.length ? `<table class="rc"><tr><th>${tt('comp.flow.83')}</th><th>${tt('comp.flow.202')}</th><th>${tt('comp.flow.56')}</th><th>${tt('comp.flow.203')}</th><th>${tt('comp.flow.204')}</th><th>${tt('comp.flow.205')}</th><th>${tt('comp.flow.206')}</th></tr>${r.map((x: any) => `<tr><td>${tt('comp.flow.201', { m: monthWord(x.m) })}</td><td>${roleName(x.me.role)}</td><td>${x.me.a == null ? tt('comp.flow.25') : ri(x.me.a * 100) + '%'}</td><td>${U.dl(x.me.sal)}</td><td>${x.me.com || tt('comp.flow.25')}</td><td><b>${ri(x.cash)}</b></td><td>${x.blame == null ? tt('comp.flow.25') : nm(g.people[x.blame])}</td></tr>`).join('')}</table>` : ''}${
        U.notes.length
          ? `<ul style="margin-top:8px">${U.notes
              .slice()
              .reverse()
              .map((n: any) => `<li><span style="color:var(--gold2)">${tt('comp.flow.207', { m: monthWord(n.m), k: n.k })}</span>${tt('comp.flow.208', { t: n.t })}</li>`)
              .join('')}</ul>`
          : `<p>${tt('comp.flow.209')}</p>`
      }`,
    );
  };
}
