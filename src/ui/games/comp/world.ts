import { t as tt } from '../../../i18n/i18n';
import { gateCanvas } from '../../../display/canvasGate';
import { labelN } from '../../actlabel';
import { setText } from '../../dom';
import { footLanded } from '../../../world/walk';
import { $, AU, FR, U, WD, img, listen } from './ctx';

/** 歩く土台：部屋・人・扉・指の操作・手ごたえ（数字が飛ぶ・画面がゆれる） */
export function initWorld(): void {
  const cv = $('#cv'),
    // 前のコマと同じ絵になる時は描かない（話している間など。display/canvasGate.ts）。人の絵のキャンバスは、出来上がった後は変わらない
    gate = gateCanvas(cv.getContext('2d'), { still: (c: any) => c.complete ?? true }),
    cx = gate.ctx as any,
    R = Math.random;
  // カメラ：部屋（1280×720）を、上の帯の下いっぱいまで広げ、主人公を追う。K＝倍率、OX・OY＝部屋の左上（台紙の単位）。V＝台紙の外の余白まで含めた画面
  const BAR = 36,
    V = { l: 0, t: 0, w: 844, h: 390 };
  let K = 354 / 720,
    OX = 0,
    OY = BAR,
    camY: number | null = null,
    camX = 0;
  Object.assign(WD, { room: 'hub', A: [], under: null, over: null, dyn: [], pops: [], parts: [], shakeT: 0, lock: true, lid: {}, HERO: 256, NPC: 218, img, tick: null });
  // 家具：[絵, 中心x, 足元y, 幅, 当たりの奥行き(0=通れる)]。扉：[x0,y0,x1,y1, 行き先, 出る所x, y]
  const TOP = (to: any, x: any, y: any) => [540, 180, 740, 214, to, x, y],
    RT = (to: any, x: any, y: any) => [1236, 310, 1280, 476, to, x, y],
    LF = (to: any, x: any, y: any) => [0, 310, 44, 476, to, x, y];
  const RM: any = (WD.RM = {
    hub: {
      n: tt('comp.world.1'),
      p: [
        ['o_mtable', 640, 500, 330, 110],
        ['', 1002, 222, 160, 20],
        ['o_box', 806, 294, 92, 40],
      ],
      d: [TOP('pres', 640, 610), RT('sales', 90, 400), LF('dev', 1190, 400), [380, 662, 540, 720, 'pr', 640, 250], [780, 662, 940, 720, 'sen', 640, 250], [580, 662, 740, 720, 'rest', 640, 250]],
      ext: [
        [390, 580, 530, 700],
        [790, 580, 930, 700],
        [590, 580, 730, 700],
        [560, 190, 720, 300],
        [20, 330, 80, 460],
        [1200, 330, 1260, 460],
      ],
      lab: [
        [640, 40, tt('comp.world.2')],
        [1216, 296, tt('comp.world.3')],
        [64, 296, tt('comp.world.4')],
        [460, 634, tt('comp.world.5')],
        [860, 634, tt('comp.world.6')],
        [660, 634, tt('comp.world.7')],
        [1140, 79, tt('comp.world.8')], // 棚の前に立つ人（と王冠）に重ならないよう、横に掛ける
      ],
      shop: [1002, 300],
    },
    pres: {
      t: 250, // 社長室だけ、壁と床の境が低い
      n: tt('comp.world.2'),
      p: [
        ['o_throne', 640, 310, 150, 56],
        ['o_kingbed', 236, 520, 290, 120],
        ['o_safe_open', 1090, 310, 170, 44],
        ['o_pdesk', 1010, 500, 230, 60],
      ],
      d: [[560, 662, 720, 720, 'hub', 640, 250]],
      ext: [[570, 580, 710, 700]],
      lab: [
        [640, 634, tt('comp.world.1')],
        [1090, 126, tt('comp.world.9')],
      ],
    },
    sales: {
      n: tt('comp.world.3'),
      p: [
        ['o_desk', 780, 330, 210, 60],
        ['o_box', 1120, 330, 92, 44],
        ['o_ledger', 200, 306, 70, 24],
        ['o_small', 420, 480, 150, 40],
      ],
      d: [LF('hub', 1190, 400)],
      ext: [[20, 330, 80, 460]],
      lab: [
        [70, 296, tt('comp.world.1')],
        [838, 304, tt('comp.world.10'), 331],
      ],
    },
    dev: {
      n: tt('comp.world.4'),
      p: [
        ['o_desk', 640, 330, 210, 60],
        ['o_box', 160, 330, 92, 44],
        ['o_ledger', 1080, 306, 70, 24],
        ['o_small', 880, 480, 150, 40],
      ],
      d: [RT('hub', 90, 400)],
      ext: [[1200, 330, 1260, 460]],
      lab: [
        [1210, 296, tt('comp.world.1')],
        [698, 304, tt('comp.world.10'), 331],
      ],
    },
    pr: {
      t: 246,
      n: tt('comp.world.5'),
      p: [
        ['o_desk', 980, 350, 210, 60],
        ['o_box', 1080, 524, 92, 44],
        ['o_ledger', 800, 282, 70, 24],
        ['o_small', 420, 500, 150, 40],
      ],
      d: [TOP('hub', 460, 600)],
      ext: [[560, 190, 720, 300]],
      lab: [
        [640, 40, tt('comp.world.1')],
        [1038, 324, tt('comp.world.10'), 351],
      ],
    },
    sen: {
      t: 274,
      n: tt('comp.world.6'),
      p: [
        ['o_sdesk', 640, 460, 280, 60],
        ['o_guest', 1010, 385, 250, 50],
      ],
      d: [TOP('hub', 860, 600)],
      ext: [[560, 190, 720, 300]],
      lab: [[640, 40, tt('comp.world.1')]],
    },
    rest: {
      t: 266,
      n: tt('comp.world.7'),
      p: [
        ['o_oldsofa', 400, 350, 220, 40],
        ['o_ctable', 400, 440, 170, 40],
        ['o_oldsofa', 400, 560, 220, 40],
        ['o_vend', 1110, 320, 110, 40],
        ['o_chair', 860, 460, 64, 26],
        ['o_chair', 960, 460, 64, 26],
      ],
      d: [TOP('hub', 660, 600)],
      ext: [[560, 190, 720, 300]],
      lab: [[640, 40, tt('comp.world.1')]],
    },
    out: { n: '', p: [], d: [], ext: [], lab: [] },
    recep: { n: tt('comp.world.11'), p: [], d: [], ext: [[570, 580, 710, 690]], lab: [] },
  });
  const BND: any = { l: 70, r: 1210, t: 218, b: 596 },
    blk = (r: any) =>
      (WD.bare ? [] : RM[r].p)
        .concat((WD.extra && WD.extra[r]) || [])
        .filter((p: any) => p[4])
        .map((p: any) => [p[1] - p[3] / 2 - 16, p[2] - p[4] - 4, p[1] + p[3] / 2 + 16, p[2] + 12]);
  const IN = (q: any, x: any, y: any) => x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3];
  let cache: any = {};
  WD.reset = () => {
    cache = {};
    WD.extra = {};
  };
  const info = (r: any) => cache[r] || (cache[r] = { b: blk(r) });
  const free = (WD.free = (r: any, x: any, y: any) => {
    if (info(r).b.some((q: any) => IN(q, x, y))) return false;
    if (WD.wall && WD.wall(r, x, y)) return false;
    return (x >= BND.l && x <= BND.r && y >= (RM[r].t ?? BND.t) && y <= BND.b) || RM[r].ext.some((q: any) => IN(q, x, y));
  });
  // 道さがし（40px のマス、8方向）
  const C = 40,
    GW = 32,
    GH = 18,
    grid = (r: any) => {
      const c = info(r);
      if (!c.g) {
        c.g = new Uint8Array(GW * GH);
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) c.g[y * GW + x] = free(r, x * C + 20, y * C + 20) ? 1 : 0;
      }
      return c.g;
    };
  const near = (g: any, x: any, y: any) => {
    let b = -1,
      bd = 1e9;
    for (let i = 0; i < g.length; i++)
      if (g[i]) {
        const d = Math.hypot((i % GW) * C + 20 - x, ((i / GW) | 0) * C + 20 - y);
        if (d < bd) {
          bd = d;
          b = i;
        }
      }
    return b;
  };
  const route = (r: any, x0: any, y0: any, x1: any, y1: any) => {
    const g = grid(r),
      a = near(g, x0, y0),
      b = near(g, x1, y1),
      D = new Float32Array(GW * GH).fill(1e9),
      P = new Int16Array(GW * GH).fill(-1),
      Q = [a];
    D[a] = 0;
    while (Q.length) {
      let k = 0;
      for (let i = 1; i < Q.length; i++) if (D[Q[i]] < D[Q[k]]) k = i;
      const u = Q.splice(k, 1)[0];
      if (u === b) break;
      const ux = u % GW,
        uy = (u / GW) | 0;
      for (let j = -1; j < 2; j++)
        for (let i = -1; i < 2; i++) {
          const x = ux + i,
            y = uy + j,
            v = y * GW + x;
          if ((!i && !j) || x < 0 || y < 0 || x >= GW || y >= GH || !g[v] || (i && j && !(g[uy * GW + x] && g[y * GW + ux]))) continue;
          const d = D[u] + (i && j ? 1.414 : 1);
          if (d < D[v] - 0.001) {
            D[v] = d;
            P[v] = u;
            if (!Q.includes(v)) Q.push(v);
          }
        }
    }
    const o = [[x1, y1]];
    let u = P[b];
    while (u >= 0 && u !== a) {
      o.push([(u % GW) * C + 20, ((u / GW) | 0) * C + 20]);
      u = P[u];
    }
    return o.reverse();
  };
  // 部屋から部屋への順番
  const hop = (a: any, b: any) => {
    const P: any = { [a]: null },
      Q = [a];
    while (Q.length) {
      const u = Q.shift();
      if (u === b) break;
      for (const d of RM[u].d)
        if (!(d[4] in P)) {
          P[d[4]] = [u, d];
          Q.push(d[4]);
        }
    }
    const o: any = [];
    let v = b;
    while (P[v]) {
      o.push(P[v][1]);
      v = P[v][0];
    }
    return o.reverse();
  };
  const plan = (o: any, room: any, x: any, y: any) => {
    let r = o.room,
      px = o.x,
      py = o.y;
    const L: any = [];
    for (const d of hop(r, room)) {
      const dx = (d[0] + d[2]) / 2,
        dy = d[1] < 200 ? 206 : d[1] > 600 ? 660 : (d[1] + d[3]) / 2;
      route(r, px, py, dx, dy).forEach((q: any) => L.push({ x: q[0], y: q[1] }));
      L.push({ door: d });
      r = d[4];
      px = d[5];
      py = d[6];
    }
    route(r, px, py, x, y).forEach((q: any) => L.push({ x: q[0], y: q[1] }));
    return L;
  };

  // ---- 人 ----
  WD.add = (o: any) => {
    const a = Object.assign({ x: 640, y: 400, room: 'hub', dir: 0, dist: 0, mv: 0, sp: WD.NPC, path: null }, o);
    img('w_' + a.w);
    WD.A.push(a);
    return a;
  };
  WD.hop = hop;
  /** 社長の椅子に座る。仕事の間も、話している間も、ここにいる */
  WD.seat = (a: any) => {
    WD.halt(a);
    Object.assign(a, { room: 'pres', x: 640, y: 303, sit: 1, nap: 0, zy: 0, dir: 0, mv: 0 });
  };
  WD.go = (a: any, room: any, x: any, y: any) =>
    new Promise((ok: any) => {
      a.sit = 0;
      // 机の向こうにいる人は、まず机の横から前へ出る
      const k = a.dk && a.room === a.dk.room && Math.abs(a.y - a.dk.back) < 3 ? a.dk : null;
      a.dk = null;
      if (a.ok) {
        const f = a.ok;
        a.ok = null;
        f(false);
      }
      a.path = k ? [{ x: k.side, y: k.back }, { x: k.side, y: k.front }, ...plan({ room: a.room, x: k.side, y: k.front }, room, x, y)] : plan(a, room, x, y);
      a.ok = ok;
    });
  /** 机の向こう側に立って働く。机（[絵, 中心x, 足元y, 幅]）の横を回って入る。now＝もう席にいる形で始める */
  WD.desk = (a: any, room: any, n: number, now = false) => {
    const [, x, y, w] = RM[room].p[n],
      k = { room, side: x + w / 2 + 28, front: y + 14, back: y - (n ? 46 : room === 'sen' ? 84 : 36), x };
    if (a.dk && a.room === room && a.dk.x === x && a.y === a.dk.back && !a.path) return;
    if (now) {
      WD.halt(a);
      Object.assign(a, { room, x, y: k.back, sit: 0, dir: 0, mv: 0, dk: k });
      return;
    }
    void WD.go(a, room, k.side, k.front).then((ok: any) => {
      if (!ok || a.path) return;
      a.path = [{ x: k.side, y: k.back }, { x, y: k.back }];
      a.ok = (v: any) => {
        if (!v) return;
        a.dir = 0;
        a.dk = k;
      };
    });
  };
  WD.halt = (a: any) => {
    a.path = null;
    if (a.ok) {
      const f = a.ok;
      a.ok = null;
      f(false);
    }
  };
  WD.bub = (a: any, t: any, s = 2.4) => {
    a.bt = t;
    a.bs = s;
  };
  WD.face = (a: any, b: any) => {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    a.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 2 : 3) : dy < 0 ? 1 : 0;
  };
  /** 歩く絵 1 コマで進む長さ。歩き出しは足を上げたコマから始め、足が床に着いたコマで主人公の足音を鳴らす（world/walk.ts と同じ） */
  const FRAME = 34;
  const step = (a: any, dx: any, dy: any) => {
    const from = a.mv > 0 ? a.dist : FRAME;
    a.dist = from + Math.hypot(dx, dy);
    if (a === WD.hero && footLanded(from, a.dist, FRAME)) U.se('step', 0.22);
    a.mv = 0.1;
    if (Math.abs(dx) > Math.abs(dy) * 0.9) a.dir = dx < 0 ? 2 : 3;
    else a.dir = dy < 0 ? 1 : 0;
  };
  /** 歩き出したら、座った絵・寝た絵のままにしない（座ったままだと、足が動かず滑って見える） */
  const stand = (a: any) => {
    if (a.sit || a.nap) a.sit = a.nap = a.zy = 0;
  };
  // まっすぐ近づく（付いて歩く人・小銭を拾う人）
  WD.walk = (a: any, x: any, y: any, dt: any, near = 4) => {
    const dx = x - a.x,
      dy = y - a.y,
      d = Math.hypot(dx, dy);
    if (d <= near) return true;
    stand(a);
    const v = Math.min(d, a.sp * dt),
      nx = a.x + (dx / d) * v,
      ny = a.y + (dy / d) * v;
    if (free(a.room, nx, ny)) {
      a.x = nx;
      a.y = ny;
    } else if (free(a.room, nx, a.y)) a.x = nx;
    else if (free(a.room, a.x, ny)) a.y = ny;
    step(a, (dx / d) * v, (dy / d) * v);
    return false;
  };
  const auto = (a: any, dt: any) => {
    let left = a.sp * dt;
    if (a.path[0]) stand(a);
    while (a.path && left > 0) {
      const q = a.path[0];
      if (!q) {
        a.path = null;
        const f = a.ok;
        a.ok = null;
        if (f) f(true);
        return;
      }
      if (q.door) {
        a.path.shift();
        pass(a, q.door);
        continue;
      }
      const dx = q.x - a.x,
        dy = q.y - a.y,
        d = Math.hypot(dx, dy);
      if (d <= left) {
        a.x = q.x;
        a.y = q.y;
        if (d > 0.5) step(a, dx, dy);
        left -= d;
        a.path.shift();
      } else {
        a.x += (dx / d) * left;
        a.y += (dy / d) * left;
        step(a, (dx / d) * left, (dy / d) * left);
        left = 0;
      }
    }
  };
  const pass = (a: any, d: any) => {
    const h = a === WD.hero;
    if (!h && (a.room === WD.room || d[4] === WD.room)) U.se('door', 0.28);
    a.room = d[4];
    a.x = d[5];
    a.y = d[6];
    if (h) {
      WD.room = a.room;
      U.se('door', 0.5);
      fade = 1;
      WD.onRoom && WD.onRoom(a.room);
    }
  };
  let fade = 0;

  // ---- 指とキー ----
  const J: any = { on: null, x: 0, y: 0, dx: 0, dy: 0 },
    KY: any = {};
  const pads = $('#st');
  pads.addEventListener(
    'pointerdown',
    (e: any) => {
      if (e.target !== cv) return;
      const p = U.pt(e);
      if (p.x > 520 || p.y < 40) return;
      J.on = e.pointerId;
      J.x = Math.max(50, Math.min(300, p.x));
      J.y = Math.max(120, Math.min(335, p.y));
      J.dx = J.dy = 0;
    },
    { passive: true },
  );
  listen('pointermove', (e: any) => {
    if (e.pointerId !== J.on) return;
    const p = U.pt(e);
    let dx = p.x - J.x,
      dy = p.y - J.y;
    const d = Math.hypot(dx, dy),
      m = 44;
    if (d > m) {
      const k = (d - m) / d;
      J.x += dx * k;
      J.y += dy * k;
      dx *= m / d;
      dy *= m / d;
    }
    J.dx = dx / m;
    J.dy = dy / m;
  });
  const off = (e: any) => {
    if (e.pointerId === J.on) {
      J.on = null;
      J.dx = J.dy = 0;
    }
  };
  listen('pointerup', off);
  listen('pointercancel', off);
  const KM: any = { ArrowLeft: 'l', a: 'l', ArrowRight: 'r', d: 'r', ArrowUp: 'u', w: 'u', ArrowDown: 'd', s: 'd' };
  listen('keydown', (e: any) => {
    const k = KM[e.key];
    if (k) {
      KY[k] = 1;
      e.preventDefault();
    }
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !btnEl.hidden) {
      e.preventDefault();
      press();
    }
  });
  listen('keyup', (e: any) => {
    const k = KM[e.key];
    if (k) KY[k] = 0;
  });
  // 右下の1つのボタン。いま出来る事だけが出る
  const btnEl = $('#act');
  let fn: any = null;
  WD.held = false;
  let hp: any = null;
  const rel = (e: any) => {
    if (hp == null || e.pointerId === hp) {
      WD.held = false;
      hp = null;
    }
  };
  listen('pointerup', rel);
  listen('pointercancel', rel);
  listen('keyup', (e: any) => {
    if (e.key === ' ' || e.key === 'Enter') WD.held = false;
  });
  const press = () => {
    if (fn && !WD.lock) {
      btnEl.classList.remove('hit');
      void btnEl.offsetWidth;
      btnEl.classList.add('hit');
      WD.held = true;
      fn();
    }
  };
  btnEl.addEventListener('pointerdown', (e: any) => {
    e.preventDefault();
    hp = e.pointerId;
    press();
  });
  const b2 = $('#act2');
  let fn2: any = null;
  WD.press2 = () => {
    if (fn2 && !WD.lock) fn2();
  };
  b2.addEventListener('pointerdown', (e: any) => {
    e.preventDefault();
    WD.press2();
  });
  WD.btn2 = (t: any, f: any) => {
    if (!t) {
      if (!b2.hidden) b2.hidden = true;
      fn2 = null;
      return;
    }
    if (b2.textContent !== t) b2.textContent = t;
    b2.hidden = false;
    fn2 = f;
  };
  WD.btn = (t: any, f: any, dim: any) => {
    if (!t) {
      btnEl.hidden = true;
      fn = null;
      return;
    }
    if (btnEl.textContent !== t) {
      btnEl.textContent = t;
      btnEl.dataset.n = `${labelN(t)}${String(t).includes('\n') ? 'l' : ''}`;
    }
    btnEl.hidden = false;
    btnEl.classList.toggle('dim8', !!dim);
    fn = f;
  };
  WD.press = press;

  // ---- 手ごたえ ----
  WD.pop = (x: any, y: any, t: any, c = '#ffe9a8', s = 34, life = 1.1) => WD.pops.push({ x, y, t, c, s, a: life, L: life });
  WD.spark = (x: any, y: any, n = 14, c = '#ffd76a') => {
    for (let i = 0; i < n; i++) {
      const a = R() * 6.283,
        v = 90 + R() * 230;
      WD.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, a: 0.5 + R() * 0.4, c, s: 4 + R() * 6 });
    }
  };
  WD.coins = (x: any, y: any, n: any) => {
    for (let i = 0; i < n; i++) WD.parts.push({ coin: 1, x, y, sx: x + (R() - 0.5) * 120, sy: y - 40 - R() * 80, t: -i * 0.035, a: 1 });
  };
  WD.jolt = (s = 7) => {
    WD.shakeT = s;
  };
  const NOTE = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568];
  WD.chime = (n: any, g = 0.2) => {
    const f = NOTE[Math.min(n, 8)];
    AU.tone(f, f * 1.002, 0.16, g, 'triangle');
    AU.tone(f * 2, f * 2, 0.1, g * 0.4, 'sine');
  };
  WD.buzz = () => AU.tone(170, 120, 0.22, 0.2, 'square');

  // ---- 描く ----
  /** 札に載せた文字。絵の上へ字だけを置かない。♥ は絵として描く */
  WD.tag = (t: string, x: number, y: number, s = 22, c = '#ffe9a8', z = 1) => {
    const f = (n: number) => `700 ${n}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP",sans-serif`,
      hearts = /^♥+$/.test(t);
    cx.save();
    cx.translate(x, y);
    cx.scale(z, z);
    cx.font = f(s);
    const w = hearts ? t.length * s * 1.12 + 26 : cx.measureText(t).width + s * 1.5,
      h = s * 1.75,
      gd = cx.createLinearGradient(0, -h / 2, 0, h / 2);
    gd.addColorStop(0, '#1a2446');
    gd.addColorStop(1, '#0a1026');
    cx.shadowColor = '#000a';
    cx.shadowBlur = 8;
    WD.box(-w / 2, -h / 2, w, h, 7, gd, '#c69c4c', 2.5);
    cx.shadowBlur = 0;
    WD.box(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 4, null, '#c69c4c66', 1);
    if (hearts)
      for (let i = 0; i < t.length; i++) {
        const q = s * 0.46,
          hx = (i - (t.length - 1) / 2) * s * 1.12,
          rg = cx.createRadialGradient(hx - q * 0.4, -q * 0.5, 1, hx, 0, q * 1.5);
        rg.addColorStop(0, '#ffd0dc');
        rg.addColorStop(0.35, '#ff6f92');
        rg.addColorStop(1, '#a81c44');
        cx.beginPath();
        cx.moveTo(hx, q);
        cx.bezierCurveTo(hx - q * 2.1, -q * 0.3, hx - q * 0.9, -q * 1.6, hx, -q * 0.45);
        cx.bezierCurveTo(hx + q * 0.9, -q * 1.6, hx + q * 2.1, -q * 0.3, hx, q);
        cx.fillStyle = rg;
        cx.fill();
      }
    else {
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.fillStyle = c;
      cx.fillText(t, 0, 1);
    }
    cx.restore();
  };
  const txt = (WD.txt = (t: any, x: any, y: any, s: any, c = '#fff', o = '#1a0d08', w = 5, al = 'center') => {
    cx.font = `700 ${s}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP",sans-serif`;
    cx.textAlign = al;
    cx.textBaseline = 'middle';
    if (w) {
      cx.lineJoin = 'round';
      cx.strokeStyle = o;
      cx.lineWidth = w;
      cx.strokeText(t, x, y);
    }
    cx.fillStyle = c;
    cx.fillText(t, x, y);
  });
  WD.box = (x: any, y: any, w: any, h: any, r: any, f: any, s: any, lw = 3) => {
    cx.beginPath();
    cx.roundRect(x, y, w, h, r);
    if (f) {
      cx.fillStyle = f;
      cx.fill();
    }
    if (s) {
      cx.strokeStyle = s;
      cx.lineWidth = lw;
      cx.stroke();
    }
  };
  const man = (a: any) => {
    const im = img('w_' + a.w);
    if (!im.complete || !im.width) return;
    const m = a.mv > 0,
      fr = m ? Math.floor(a.dist / FRAME) % 4 : a.dir,
      row = m ? a.dir : 4,
      y = a.y + (a.hop || 0);
    if (!a.nap && !a.sit) {
      cx.fillStyle = '#0004';
      cx.beginPath();
      cx.ellipse(a.x, a.y, 26, 9, 0, 0, 7);
      cx.fill();
    }
    cx.globalAlpha = a.al ?? 1;
    a.pre && a.pre(cx, a.x, y);
    const bw = a.bv || 0,
      hat = a.hat && (() => a.hat(cx, a.w, row, fr, a));
    if (a.nap) {
      cx.drawImage(im, 0, 768, 144, 92, a.x - 54, y - 200, 108, 69);
    } else if (a.sit) {
      cx.drawImage(im, 0, 768, 144, 128, a.x - 54, y - 146, 108, 96);
      cx.drawImage(im, 0, 896, 144, 64, a.x - 54, y - 50, 108, 36);
    } else if (bw > 0.01 && a.dir > 1) {
      // 横向き：腰から上を回す
      cx.drawImage(im, fr * 144, row * 192 + 124, 144, 68, a.x - 54, y - 41, 108, 51);
      cx.save();
      cx.translate(a.x, y - 38);
      cx.rotate((a.dir === 2 ? -1 : 1) * bw * 1.35);
      cx.drawImage(im, fr * 144, row * 192, 144, 130, -54, -96, 108, 97.5);
      hat && hat();
      cx.restore();
    } else if (bw > 0.01) {
      // 手前・奥向き：腰から上を、ほぼ形を変えずに沈める（大きく縮めると頭がつぶれ、首で切ると切れ目が見える）
      cx.drawImage(im, fr * 144, row * 192 + 124, 144, 68, a.x - 54, y - 41, 108, 51);
      cx.save();
      cx.translate(a.x, y - 38 + bw * 17);
      cx.scale(1, 1 - bw * 0.1);
      cx.drawImage(im, fr * 144, row * 192, 144, 130, -54, -96, 108, 97.5);
      hat && hat();
      cx.restore();
    } else {
      cx.drawImage(im, fr * 144, row * 192, 144, 192, a.x - 54, y - 134, 108, 144);
      if (hat) {
        cx.save();
        cx.translate(a.x, y - 38);
        hat();
        cx.restore();
      }
    }
    cx.globalAlpha = 1;
    a.deco && a.deco(cx, a.x, y, a);
    if (a.hold) a.hold.forEach((h: any, i: any) => h(a.x + (i - (a.hold.length - 1) / 2) * 50, y - 152));
  };
  let BB: any = [];
  const bubble = (a: any) => {
    if (!(a.bs > 0) || !a.bt) return;
    cx.font = '700 24px "Hiragino Sans","Noto Sans JP","Noto Sans CJK JP",sans-serif';
    const w = cx.measureText(a.bt).width + 34,
      x = Math.max(70, Math.min(1210 - w, a.x - w / 2)),
      y0 = a.y - 196;
    let y = y0;
    for (let n = 0; n < 4 && BB.some((b: any) => x < b[0] + b[2] && b[0] < x + w && Math.abs(b[1] - y) < 50); n++) y -= 52;
    BB.push([x, y, w]);
    WD.box(x, y, w, 44, 14, '#fffaf0', '#3a2414', 3);
    cx.fillStyle = '#fffaf0';
    cx.beginPath();
    cx.moveTo(a.x - 9, y + 42);
    cx.lineTo(a.x + 9, y + 42);
    cx.lineTo(a.x, y0 + 56);
    cx.fill();
    cx.fillStyle = '#2a1a10';
    cx.textAlign = 'center';
    cx.textBaseline = 'middle';
    cx.fillText(a.bt, x + w / 2, y + 23);
  };
  let dpr = 1;
  /** 台紙の大きさが決まるたびに comp.ts の fit から呼ぶ。k＝台紙の倍率、l〜b＝台紙の外の余白（台紙の単位） */
  U.fit = (k: number, l: number, r: number, t: number, b: number) => {
    Object.assign(V, { l: -l, t: -t, w: 844 + l + r, h: 390 + t + b });
    dpr = Math.min(3, (devicePixelRatio || 1) * k);
    cv.width = Math.round(V.w * dpr);
    cv.height = Math.round(V.h * dpr);
    Object.assign(cv.style, { left: `${V.l}px`, top: `${V.t}px`, width: `${V.w}px`, height: `${V.h}px` });
    camY = null;
  };
  /** 台詞の枠が出ている間は、下が隠れる分だけ人を上へ寄せる */
  const cam = (dt: number) => {
    const h = WD.eye ?? WD.hero,
      hh = V.h - BAR;
    K = Math.max(V.w / 1280, hh / 720);
    const talk = !$('#dlg').hidden || ($('#cmd').className === 'tk9' && !$('#cmd').hidden),
      vis = (hh - (talk ? 116 : 0)) / K,
      vw = V.w / K,
      vh = hh / K,
      throne = talk && WD.room === 'pres' && h && Math.abs(h.x - 640) < 230 && h.y < 500 && !h.nap,
      fy = throne ? 346 : (h?.y ?? 400) - 60,
      y = Math.max(0, Math.min(720 - vh + (talk ? 90 : 0), fy - vis / 2)),
      x = Math.max(0, Math.min(1280 - vw, (h?.x ?? 640) - vw / 2));
    const u = camY === null || fade > 0.9 ? 1 : Math.min(1, dt * 5);
    camY = (camY ?? y) + (y - (camY ?? y)) * u;
    camX += (x - camX) * u;
    OX = V.l - camX * K;
    OY = V.t + BAR - camY * K;
  };
  /** 部屋の物の、いちばん上（▼を載せる所）。名前は RM の p の1つ目 */
  WD.topOf = (room: any, id: string): [number, number] => {
    const p = RM[room].p.concat((WD.extra && WD.extra[room]) || []).find((q: any) => q[0] === id),
      i = img(id);
    return [p[1], p[2] - (i.width ? (p[3] * i.height) / i.width : 130) - 8];
  };
  /** 部屋の中の場所を、台紙の座標（844×390）へ直す */
  WD.at = (x: number, y: number) => ({ x: OX + x * K, y: OY + y * K });
  const coin = img('coin');
  let dodge = 0;
  function draw() {
    cx.setTransform(dpr, 0, 0, dpr, -V.l * dpr, -V.t * dpr);
    cx.fillStyle = '#0a0d18';
    cx.fillRect(V.l, V.t, V.w, V.h);
    if (!WD.show) return;
    const s = WD.shakeT > 0.2 ? WD.shakeT : 0;
    cx.save();
    cx.translate(OX + (R() - 0.5) * s, OY + (R() - 0.5) * s);
    cx.scale(K, K);
    cx.beginPath();
    cx.rect(0, 0, 1280, 720);
    cx.clip();
    const r = WD.room,
      rm = RM[r],
      bg = img('m_' + r);
    if (bg.complete && bg.width) {
      // 会社の外（r_out）だけ横長の絵なので、部屋の高さに合わせて右を見せる
      const w = (bg.width / bg.height) * 720;
      if (r === 'out') cx.drawImage(bg, 1280 - w, 0, w, 720);
      else cx.drawImage(bg, 0, 0);
    }
    WD.under && WD.under(cx);
    const top = (V.t + BAR - OY) / K,
      low = (V.t + V.h - OY) / K,
      /** 扉の名札と矢印は、画面の外へ出たら端に寄せる */
      edge = (y: number, a = 30, b = 30) => Math.max(top + a, Math.min(low - b, y));
    // 上の帯の下に「＋11」が出ている間は、右上の名札を下へよける
    dodge += (($('#top').classList.contains('fly8') ? 1 : 0) - dodge) * 0.16;
    const plate = ([x0, y0, t]: any) => {
        const y1 = y0 < 80 || y0 > 600 ? edge(y0) : y0,
          y = dodge > 0.01 && x0 > 850 && y1 > top - 20 ? Math.max(y1, top + 30 + (42 / K) * dodge) : y1;
        cx.font = '700 23px "Hiragino Sans","Noto Sans JP","Noto Sans CJK JP",sans-serif';
        const w = cx.measureText(t).width + 24,
          x = Math.max(w / 2 + 6, Math.min(1274 - w / 2, x0)); // 長い名札（英語）が、部屋の端から出ないように
        WD.box(x - w / 2, y - 17, w, 34, 7, '#170d0ae0', '#d8b25a', 2);
        txt(t, x, y + 1, 23, '#ffe9b8', '', 0);
        // 売店が開くのは自由時間だけ。それ以外は、名札の下に札を下げる
        if (r === 'hub' && t === tt('comp.world.8') && !FR.S?.on) {
          WD.box(x - 46, y + 20, 92, 30, 5, '#6d1420f0', '#d8b25a', 2);
          txt(tt('comp.shop.shut'), x, y + 36, 20, '#ffdcd6', '', 0);
        }
      },
      // 机の前に掛ける札（4つ目に、描く順の y がある物）は、机の後に描く
      labs = WD.nolab ? [] : rm.lab;
    labs.filter((q: any) => !q[3]).forEach(plate);
    const L = (WD.bare ? [] : rm.p).concat((WD.extra && WD.extra[r]) || []).map((p: any) => ({
      y: p[2],
      f: () => {
        const i = p[0] && img(p[0] === 'o_safe_open' && U.g && U.g.co.cash < 150 ? 'o_safe_low' : p[0] === 'o_box' && WD.lid[r] > 0 ? 'o_box_open' : p[0]);
        if (i && i.width) {
          const h = (p[3] * i.height) / i.width;
          cx.drawImage(i, p[1] - p[3] / 2, p[2] - h, p[3], h);
        }
      },
    }));
    labs.forEach((q: any) => q[3] && L.push({ y: q[3], f: () => plate(q) }));
    WD.A.forEach((a: any) => a.room === r && !a.hide && L.push({ y: a.sit ? Math.max(a.y, 311) : a.zy || a.y, f: () => man(a) }));
    WD.dyn.forEach((d: any) => (!d.room || d.room === r) && L.push({ y: d.y, f: () => d.f(cx) }));
    // 物でなく床の1か所へ案内する時は、立つ所を床に描く
    if (WD.aim && WD.aim.room === r && WD.aim.floor && !WD.aim.off && !WD.lock) {
      cx.beginPath();
      cx.ellipse(WD.aim.x, WD.aim.y, 44, 16, 0, 0, 7);
      cx.fillStyle = '#ffe27a3d';
      cx.fill();
      cx.strokeStyle = '#ffe27a';
      cx.lineWidth = 3;
      cx.stroke();
    }
    L.sort((a: any, b: any) => a.y - b.y).forEach((o: any) => o.f());
    WD.over && WD.over(cx);
    BB = [];
    WD.A.forEach((a: any) => a.room === r && bubble(a));
    // 行き先の▼：着いてボタンが出たら消す。人に重なる時は、左右へよける
    const m = WD.aim;
    if (m && m.room === r && !m.off && !WD.lock) {
      const b = Math.abs(Math.sin(performance.now() / 260)) * 9,
        my = edge(m.my, m.door ? 98 : 46, 57), // 扉の▼は、上の端へ寄せた名札の下に
        hit = (dx: number) =>
          WD.A.some((a: any) => a.room === r && !a.hide && Math.abs(a.x - m.mx - dx) < 52 && a.y > my - 40 && a.y - 138 < my);
      const to = [0, 60, -60, 110, -110].find((dx) => !hit(dx)) ?? 0;
      if (m.spot !== `${r}${m.mx}`) Object.assign(m, { spot: `${r}${m.mx}`, dx: to });
      m.dx += (to - m.dx) * 0.35;
      const ax = (WD.mark = { x: m.mx + m.dx, y: my, hit: hit(m.dx) }).x;
      cx.globalAlpha = WD.mark.hit ? 0.2 : 1;
      cx.fillStyle = '#ffe27a';
      cx.strokeStyle = '#4a2a08';
      cx.lineWidth = 4;
      cx.beginPath();
      cx.moveTo(ax - 20, my - 28 - b);
      cx.lineTo(ax + 20, my - 28 - b);
      cx.lineTo(ax, my - b);
      cx.closePath();
      cx.stroke();
      cx.fill();
      cx.globalAlpha = 1;
    }
    // 金貨は、上の帯の「手持ち」へ飛ぶ
    const gx = (700 - OX) / K,
      gy = (V.t + 18 - OY) / K;
    for (const p of WD.parts) {
      if (p.coin) {
        if (p.t < 0) continue;
        const t = p.t,
          u = t < 0.35 ? 0 : Math.min(1, (t - 0.35) / 0.4),
          q = Math.min(1, t / 0.35),
          x = (p.x + (p.sx - p.x) * q) * (1 - u) + gx * u,
          y = (p.y + (p.sy - p.y) * q) * (1 - u) + gy * u;
        if (coin.width) cx.drawImage(coin, x - 17, y - 17, 34, 34);
      } else {
        cx.globalAlpha = Math.min(1, p.a * 2.5);
        cx.fillStyle = p.c;
        cx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
        cx.globalAlpha = 1;
      }
    }
    for (const p of WD.pops) {
      const k = 1 - p.a / p.L,
        z = k < 0.12 ? 0.6 + (k / 0.12) * 0.6 : 1.2 - Math.min(0.2, (k - 0.12) * 1.4);
      cx.globalAlpha = Math.min(1, p.a * 3);
      WD.tag(p.t, p.x, p.y - k * 46, p.s * 0.8, p.c, z);
      cx.globalAlpha = 1;
    }
    if (fade > 0) {
      cx.fillStyle = `rgba(6,8,16,${fade})`;
      cx.fillRect(0, 0, 1280, 720);
    }
    cx.restore();
    if (J.on !== null && !WD.lock) {
      cx.fillStyle = '#ffffff1c';
      cx.strokeStyle = '#ffffff66';
      cx.lineWidth = 2;
      cx.beginPath();
      cx.arc(J.x, J.y, 44, 0, 7);
      cx.fill();
      cx.stroke();
      cx.fillStyle = '#ffffff88';
      cx.beginPath();
      cx.arc(J.x + J.dx * 44, J.y + J.dy * 44, 20, 0, 7);
      cx.fill();
    } else if (!WD.lock) {
      cx.strokeStyle = '#ffffff38';
      cx.lineWidth = 2;
      cx.beginPath();
      cx.arc(56, 320, 38, 0, 7);
      cx.stroke();
      cx.fillStyle = '#ffffff2c';
      cx.beginPath();
      cx.arc(56, 320, 16, 0, 7);
      cx.fill();
    }
  }
  function upd(dt: any) {
    const h = WD.hero;
    WD.t = (WD.t || 0) + dt;
    fade = Math.max(0, fade - dt * 4);
    WD.shakeT *= Math.pow(0.002, dt);
    for (const a of WD.A) {
      a.mv = Math.max(0, a.mv - dt);
      if (a.bs > 0) a.bs -= dt;
      if (a.path) auto(a, dt);
      a.upd && a.upd(dt);
      // 頭は、なめらかに下げて上げる（bv＝いま見えている深さ）
      a.bv = (a.bv || 0) + Math.max(-dt * 7, Math.min(dt * 7, (a.bow || 0) - (a.bv || 0)));
    }
    if (h && !h.path && !WD.lock && !(h.stun > 0)) {
      let dx = J.dx + (KY.r ? 1 : 0) - (KY.l ? 1 : 0),
        dy = J.dy + (KY.d ? 1 : 0) - (KY.u ? 1 : 0),
        d: any;
      if (WD.ai) [dx, dy] = WD.ai(dt) || [0, 0];
      d = Math.hypot(dx, dy);
      if (d > 0.18) {
        const v = (WD.HERO * (h.slow || 1) * dt * (d > 0.55 ? 1 : 0.55)) / d,
          x = h.x + dx * v,
          y = h.y + dy * v,
          x0 = h.x,
          y0 = h.y;
        if (free(h.room, x, y)) {
          h.x = x;
          h.y = y;
        } else if (free(h.room, x, h.y)) h.x = x;
        else if (free(h.room, h.x, y)) h.y = y;
        step(h, dx * v, dy * v);
        if (h.x === x0 && h.y === y0) h.mv = 0;
        const D = !WD.shut && RM[h.room].d.find((q: any) => IN(q, h.x, h.y));
        if (D) {
          if (WD.gate && !WD.gate(D[4])) {
            h.x = x0;
            h.y = y0;
          } else pass(h, D);
        }
      }
    }
    if (h && h.stun > 0) h.stun -= dt;
    WD.pops = WD.pops.filter((p: any) => (p.a -= dt) > 0);
    WD.parts = WD.parts.filter((p: any) => {
      if (p.coin) {
        p.t += dt;
        if (p.t > 0.75) {
          if (!p.d) U.se('coin', 0.22);
          return false;
        }
        return true;
      }
      p.vy += 620 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      return (p.a -= dt) > 0;
    });
    WD.tick && WD.tick(dt);
  }
  U.loop((d: any) => {
    let n = d;
    while (n > 0) {
      const s = Math.min(1 / 40, n);
      upd(s);
      n -= s;
    }
    if (WD.show) cam(d);
    gate.begin();
    draw();
    gate.end();
  });
  WD.start = (room: any, x: any, y: any) => {
    WD.show = true;
    WD.room = room;
    const h = WD.hero;
    h.room = room;
    h.x = x;
    h.y = y;
    h.path = null;
    h.hold = null;
    h.stun = 0;
    fade = 1;
  };
  /** 主人公を動かさずに、見る部屋だけを替える */
  WD.cut = (room: any) => {
    WD.room = room;
    fade = 1;
  };
  WD.clear = () => {
    WD.under = WD.over = WD.tick = WD.wall = WD.aim = null;
    WD.dyn = [];
    WD.pops = [];
    WD.parts = [];
    WD.gate = null;
    WD.btn(null);
    WD.btn2(null);
    WD.A = WD.A.filter((a: any) => !a.tmp);
    if (WD.hero) WD.hero.hold = null;
    cache = {};
  };
  WD.clk = (left: any, all: any, t: any, low = 10) => {
    const c = $('#clk');
    c.firstElementChild.style.width = Math.max(0, left / all) * 100 + '%';
    setText(c.lastElementChild, tt('comp.world.12', { t, v: Math.ceil(left) }));
    c.classList.toggle('low', left < low);
  };
}
