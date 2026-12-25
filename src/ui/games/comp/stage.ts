import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { $, AU, FR, LIVE, M8, TB, U, WD, art, img, later, line, roleName } from './ctx';

/** 年に数回しかない場面を、歩く絵と灯りで見せる：会社を出ていく・社長が代わる・昇進・札を開ける・相手の反応 */
export function initStage(): void {
  const { se } = U,
    nm = (p: any) => (p.i ? p.name : tt('comp.meet.1')),
    ff = $('#ff');

  // ---- 早送り（2回目から）。時計・歩き・台詞の送りが、まとめて速くなる ----
  U.skip = (on: boolean) => {
    LIVE.fast = 1;
    ff.hidden = !on;
    ff.textContent = tt('comp.stage.ff');
    ff.classList.remove('on');
  };
  ff.onclick = (e: any) => {
    e.stopPropagation();
    LIVE.fast = LIVE.fast > 1 ? 1 : 6;
    ff.classList.toggle('on', LIVE.fast > 1);
    se('sel');
  };

  // ---- 灯り：部屋を暗くして、1人だけを照らす ----
  TB.dark = (on: boolean) => {
    $('#cast').classList.toggle('drk', on);
    if (!on) TB.spot(null);
  };
  TB.spot = (p: any) => {
    TB.list().forEach((q: any) => TB.pic(q).classList.toggle('sp9', q === p));
  };
  /** 候補の上を灯りが動き、だんだん遅くなって1人で止まる */
  TB.roam = async (C: any[], c: any) => {
    const n = C.length < 2 ? 1 : 7 + ((RL.rand() * 3) | 0);
    let last: any = null;
    for (let i = 0; i < n; i++) {
      const p = RL.pick(C.filter((x: any) => x !== last && (i < n - 1 || x !== c))) ?? c;
      last = p;
      TB.spot(p);
      se('tick', 0.5);
      await U.sleep(110 + i * i * 7);
    }
    TB.spot(null);
    await U.sleep(520);
    TB.spot(c);
    se('bell', 0.8);
  };

  // ---- 相手の反応：手を選んだ直後に、だれにどう効いたかを顔と短い言葉で見せる ----
  TB.snap = () => {
    const me = U.g.people[0];
    return { t: me.t, L: TB.list().filter((x: any) => x.i).map((x: any) => ({ x, r: x.rel[0], t: x.t })) };
  };
  TB.react = async (s: any) => {
    const g = U.g,
      me = g.people[0],
      pr = RL.pres(g),
      chip = (p: any, h: string, c: string) => {
        const e = document.createElement('span');
        e.className = `rx9 ${c}`;
        e.innerHTML = h;
        TB.pic(p).append(e);
        later(() => e.remove(), 1900);
      };
    let any = 0;
    if (me !== pr && TB.has(pr)) {
      const d = Math.round((me.t - s.t) * 10) / 10;
      if (Math.abs(d) >= 0.5) {
        const n = Math.max(1, Math.round(Math.abs(d)));
        any = 1;
        TB.lit(pr, d > 0 ? 'smile' : 'wary');
        chip(pr, tt(d > 0 ? 'comp.react.tu' : 'comp.react.td', { n }), d > 0 ? 'g9' : 'b9');
        U.trust();
        se(d > 0 ? 'ok' : 'ng', 0.5);
        await U.sleep(620);
      }
    }
    TB.lit(null);
    for (const q of s.L) {
      if (!TB.has(q.x)) continue;
      // 主人公が社長の時は、信用の動きを見せる。平気な顔でたくらむ人の本心は出さない
      const d = me === pr ? (q.x.sch > 0.55 ? Math.abs(q.x.t - q.t) / 60 : (q.x.t - q.t) / 60) : q.x.rel[0] - q.r;
      if (Math.abs(d) < 0.025 || (q.x === pr && any)) continue;
      const k = d >= 0.1 ? 'u2' : d > 0 ? 'u1' : d <= -0.075 ? 'd2' : 'd1';
      TB.mood(q.x, d > 0 ? 'smile' : d <= -0.075 ? 'anger' : 'wary');
      chip(q.x, tt(`comp.react.${k}`), d > 0 ? 'g9' : 'b9');
      se('tick', 0.35);
      await U.sleep(120);
      any = 1;
    }
    if (any) await U.sleep(950);
  };

  // ---- 札を1枚ずつ開ける。決まる1枚の前で、間をためる ----
  /** 開ける順番：決まるのが、できるだけ後になるように並べる。need＝通るのに要る数 */
  const order = (V: Record<number, boolean>, need: number) => {
    const L = Object.keys(V).map(Number),
      no = L.length - need + 1,
      out: number[] = [];
    let y = 0,
      n = 0;
    const left = RL.shuf(L.slice());
    // 自分の札は、もう知っているので最初に開ける
    if (0 in V) {
      out.push(0);
      left.splice(left.indexOf(0), 1);
      V[0] ? y++ : n++;
    }
    while (left.length) {
      const ok = left.find((i) => (V[i] ? y + 1 < need : n + 1 < no)) ?? left[0]!;
      left.splice(left.indexOf(ok), 1);
      out.push(ok);
      V[ok] ? y++ : n++;
    }
    return out;
  };
  /** o：t 見出し・yes/no 札の字・need 通る数・up 賛成の人が立ち上がる・shut 部屋の外にいる（だれの札かは分からない） */
  M8.reveal = async (V: Record<number, boolean>, o: any) => {
    const g = U.g,
      O = order(V, o.need),
      no = O.length - o.need + 1,
      pips = (y: number, n: number) =>
        `<div class="tly9"><b>${o.yes}</b>${Array.from({ length: o.need }, (_, i) => `<i class="${i < y ? 'y' : ''}"></i>`).join('')}<span></span>${Array.from({ length: no }, (_, i) => `<i class="${i < n ? 'n' : ''}"></i>`).join('')}<b>${o.no}</b></div>`,
      back = `<img class="bk9" src="${U.icon('back9')}" alt="">`;
    let y = 0,
      n = 0;
    const e = $('#big');
    if (o.shut) {
      e.style.setProperty('--bn', `url("${art('r_meet')}")`);
      e.innerHTML = `<div class="sh9">${o.who ? `<img class="wh9" src="${U.pic(o.who, 'sad')}" alt="">` : ''}<div><h3>${o.t}</h3><div class="cd9">${O.map(() => `<span>${back}</span>`).join('')}</div>${pips(0, 0)}<p>${tt('comp.stage.door')}</p></div></div>`;
      e.hidden = false;
      await U.sleep(900);
    } else {
      TB.step(tt('comp.meet.11'));
      TB.clear();
      O.forEach((i) => TB.badge(g.people[i], [back, 'cb9']));
      TB.mp(`<p class="say big3">${o.t}</p>${pips(0, 0)}`);
      TB.lit(null);
      await U.sleep(1000);
    }
    for (let k = 0; k < O.length; k++) {
      const i = O[k]!,
        yes = V[i]!,
        p = g.people[i],
        open = y < o.need && n < no,
        last = open && (yes ? y + 1 >= o.need : n + 1 >= no);
      if (!o.shut && open) TB.spot(p);
      if (last) {
        // 決まる1枚
        for (const v of [0.35, 0.5, 0.7]) {
          se('tick', v);
          if (o.up) AU.beat();
          await U.sleep(o.up ? 640 : 430);
        }
        await U.sleep(500);
      } else await U.sleep(open ? 760 : 180);
      yes ? y++ : n++;
      const face = `<b class="${yes ? 'vy' : 'vn'}">${yes ? o.yes : o.no}</b>`;
      if (o.shut) e.querySelectorAll('.cd9 span')[k].innerHTML = face;
      else {
        TB.badge(p, [yes ? o.yes : o.no, yes ? 'vy' : 'vn']);
        if (p.i) TB.mood(p, yes ? 'wary' : 'normal');
        // 信任決議：社長を下ろす側は、立ち上がる
        if (o.up && yes) TB.rise(p, true);
      }
      se(last ? 'win' : 'vote', last ? 0.5 : 0.7);
      (o.shut ? e : $('#mp')).querySelector('.tly9').outerHTML = pips(y, n);
    }
    await U.sleep(700);
    TB.spot(null);
    e.hidden = true;
  };
  /** 決まった事を、顔と帯で言い切る */
  M8.verdict = async (p: any, t: string, ex: string, good: boolean) => {
    se(good ? 'jingle' : 'over', 0.7);
    if (TB.list().length) return TB.cut(p, t, ex, 1700, good ? 'gold' : 'red');
    await U.big(`<div class="rep"><img src="${U.pic(p, ex)}" alt=""><div>${t}</div></div>`, 2200);
  };

  // ---- 荷物を抱えて、歩いて会社を出ていく ----
  const box = (cx: any, x: number, y: number, a: any) => {
    const im = img('p_carton'),
      s = a.dir === 2 ? -20 : a.dir === 3 ? 20 : 0,
      b = a.mv > 0 ? Math.sin(a.dist / 11) * 1.6 : 0;
    if (im.width) cx.drawImage(im, x + s - 31, y - 78 + b - (a.dir === 1 ? 8 : 0), 62, 51);
  };
  const until = (p: Promise<any>, ms: number) => Promise.race([p, U.sleep(ms)]);
  const straight = (a: any, x: number, y: number) =>
    new Promise<any>((ok) => {
      WD.halt(a);
      a.path = [{ x, y }];
      a.ok = ok;
    });
  /** 部屋を整えて、残った人を並べる。a＝主役（カメラが追う） */
  const set = (room: string, a0: any, spot: (o: any, i: number) => void) => {
    TB.close();
    $('#bg').hidden = true;
    $('#cmd').hidden = $('#dlg').hidden = true;
    WD.clear();
    WD.reset();
    FR.cast();
    const h = WD.hero,
      a = a0.i ? (FR.ac(a0) ?? WD.add({ w: a0.who, i: a0.i, p: a0 })) : h;
    WD.lock = true;
    WD.start(room, 640, 420);
    WD.nolab = true;
    h.hide = !h.p.role && h !== a;
    const L = WD.A.filter((o: any) => o !== a && !o.hide);
    L.forEach((o: any, i: number) => {
      WD.halt(o);
      Object.assign(o, { room, sit: 0, dk: null, mv: 0 });
      spot(o, i);
    });
    WD.eye = a;
    return { a, L };
  };
  const clean = () => {
    WD.eye = null;
    WD.nolab = false;
    WD.A.forEach((a: any) => (a.crown = undefined));
    if (WD.hero) WD.hero.hide = false;
    WD.clear();
    WD.show = false;
  };
  M8.walkOut = async (g: any, x: any, b: number) => {
    const pr = RL.pres(g);
    let n = 0;
    const { a, L } = set('recep', x, (o) => {
      if (o.p === pr) return Object.assign(o, { x: 640, y: 262, dir: 0 });
      const i = n++;
      Object.assign(o, { x: i % 2 ? 846 - (i >> 1) * 14 : 434 + (i >> 1) * 14, y: 400 + (i >> 1) * 74, dir: i % 2 ? 2 : 3 });
    });
    WD.extra.recep = [['o_recep', 640, 352, 330, 60]];
    Object.assign(a, { room: 'recep', x: 640, y: 420, dir: 0, sp: 92, sit: 0, nap: 0, hide: false });
    const pre = a.pre,
      deco = a.deco;
    a.pre = (cx: any, px: number, py: number) => a.dir === 1 && box(cx, px, py, a);
    a.deco = (cx: any, px: number, py: number) => a.dir !== 1 && box(cx, px, py, a);
    WD.tick = () => L.forEach((o: any) => o.p !== pr && WD.face(o, a));
    U.clk(tt('comp.stage.bye', { name: nm(x) }));
    AU.bgm('lose', 0.4);
    await U.sleep(900);
    if (x.i) await U.say(x, line(x, '8fi'), 'sad');
    const f = L.filter((o: any) => o.i && o.p !== pr).sort((p: any, q: any) => q.p.rel[x.i] - p.p.rel[x.i])[0];
    if (f && f.p.rel[x.i] > 0.42) await U.say(f.p, line(f.p, '8fw', x), 'sad');
    if (b > 0) {
      // 抱えた箱から、隠していたお金がこぼれる
      se('warn', 0.6);
      for (let i = 0; i < 5; i++) later(() => se('coin', 0.5), i * 130);
      const C = Array.from({ length: 16 }, () => ({ x: 640 + (RL.rand() - 0.5) * 210, y: 440 + RL.rand() * 90, t: -RL.rand() * 0.5 }));
      WD.dyn.push({
        room: 'recep',
        y: 400,
        f: (cx: any) => {
          const im = img('coin');
          if (im.width)
            C.forEach((c) => {
              c.t = Math.min(1, c.t + 0.03);
              if (c.t < 0) return;
              const u = c.t,
                q = 640 + (c.x - 640) * u,
                w = 370 + (c.y - 370) * u - Math.sin(u * Math.PI) * 60;
              cx.drawImage(im, q - 12, w - 12, 24, 24);
            });
        },
      });
      await U.sleep(700);
      await U.say(null, tt('comp.stage.spill', { name: nm(x), b }));
    }
    await until(straight(a, 640, 566), 4000);
    // 扉の前で、1度だけ振り返る
    a.dir = 1;
    a.mv = 0;
    await U.sleep(1000);
    await until(straight(a, 640, 672), 3000);
    se('shut', 0.9);
    a.hide = true;
    await U.sleep(700);
    // 雨の外を、1人で歩く
    WD.cut('out');
    WD.tick = null;
    WD.dyn = [];
    Object.assign(a, { room: 'out', hide: false, x: 1010, y: 604, dir: 2, sp: 74 });
    WD.over = (cx: any) => {
      cx.strokeStyle = '#cfe0ff40';
      cx.lineWidth = 2;
      cx.beginPath();
      for (let i = 0; i < 70; i++) {
        const q = (i * 197.3 + WD.t * 90) % 1400,
          w = (i * 331.7 + WD.t * 1150) % 820;
        cx.moveTo(q, w - 60);
        cx.lineTo(q - 9, w - 20);
      }
      cx.stroke();
    };
    void straight(a, 420, 640);
    await U.sleep(1300);
    await U.say(null, x.i ? tt('comp.stage.gone', { name: x.name }) : tt('comp.stage.goneme'));
    a.pre = pre;
    a.deco = deco;
    clean();
  };

  // ---- 社長が椅子を降りる：冠が落ち、皆が次の社長へ頭を下げる ----
  M8.throne = async (g: any, old: any, talk: any[]) => {
    const np = RL.pres(g);
    let n = 0;
    const { a, L } = set('pres', old, (o) => {
      if (o.p === np) return Object.assign(o, { x: 640, y: 430, dir: 1, crown: 0 });
      const i = n++;
      Object.assign(o, { x: i % 2 ? 768 : 512, y: 396 + (i >> 1) * 74, dir: 1, crown: 0 });
    });
    WD.dyn = FR.lux();
    WD.seat(a);
    a.crown = 1;
    a.sp = 120;
    U.clk(old.i ? tt('comp.stage.fall', { name: old.name }) : tt('comp.stage.fallme'));
    await U.sleep(1200);
    se('over', 0.8);
    WD.jolt(9);
    a.crown = 0;
    // 冠が落ちて、階段の下まで転がる
    let u = 0;
    WD.dyn.push({
      room: 'pres',
      y: 420,
      f: (cx: any) => {
        const im = img('e_ceo');
        if (!im.width) return;
        u = Math.min(1, u + 0.014);
        const x = 640 + u * 110,
          y = 136 + u * 262 - Math.abs(Math.sin(u * Math.PI * 2.5)) * 54 * (1 - u);
        cx.save();
        cx.translate(x, y);
        cx.rotate(u * 7.4);
        cx.drawImage(im, -30, -23, 60, 45);
        cx.restore();
      },
    });
    later(() => se('latch', 0.8), 560);
    await U.sleep(1500);
    for (const x of talk) await U.say(x, line(x, '8fa'), 'smirk');
    WD.tick = () => L.forEach((o: any) => o.p !== np && !o.bow && WD.face(o, a));
    a.sit = 0;
    a.zy = 0;
    Object.assign(a, { x: 640, y: 336 });
    await until(straight(a, 560, 372), 1500);
    await until(straight(a, 420, 600), 3500);
    a.dir = 3;
    const b = L.find((o: any) => o.p === np);
    if (b) {
      WD.eye = b;
      await until(straight(b, 640, 330), 2500);
      WD.seat(b);
      b.crown = 1;
      WD.dyn.pop();
      se('jingle', 0.7);
      WD.spark(640, 170, 26);
      // 全員が、新しい社長へ頭を下げる
      const bow = [...L, a].filter((o: any) => o !== b);
      bow.forEach((o: any) => (o.dir = o.x < 640 ? 3 : 2));
      WD.tick = (dt: number) => bow.forEach((o: any) => (o.bow = Math.min(1, (o.bow || 0) + dt * 2.2)));
      await U.sleep(1700);
      bow.forEach((o: any) => (o.bow = 0));
    }
    clean();
  };

  // ---- 昇進・異動：1人ずつ、部署の印が新しくなる ----
  M8.change = async (_g: any, up: any[]) => {
    const g = U.g,
      L = up.filter((u) => u.from !== u.to),
      at = (r: any) => RL.ROLES.indexOf(r),
      one = async (u: any, ms: number) => {
        const p = g.people[u.i],
          rise = !u.from || at(u.to) < at(u.from);
        se(u.i ? 'vote' : 'jingle', 0.7);
        await U.big(
          `<div class="rep pro9 ${u.i ? '' : 'me'}"><img src="${U.pic(p, rise ? (u.i ? 'smile' : 'laugh') : 'surprise')}" alt=""><div><small>${tt(rise ? 'comp.stage.up' : u.from === 'sen' ? 'comp.stage.down' : 'comp.stage.mv')}</small>${nm(p)}<p>${u.from ? `<img src="${U.emblem(u.from)}" alt=""><i></i>` : ''}<img class="nw" src="${U.emblem(u.to)}" alt=""><b>${roleName(u.to)}</b></p></div></div>`,
          ms,
        );
      };
    // 主人公の昇進は最後に、長く見せる
    for (const u of L.filter((q) => q.i)) await one(u, 1700);
    for (const u of L.filter((q) => !q.i)) await one(u, 4200);
  };
}
