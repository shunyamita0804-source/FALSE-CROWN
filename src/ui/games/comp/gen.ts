import { GN } from './ctx';

/** 社員のタスク3つの問題を作り、自動で解いて「全部は取れない・難しさがそろう」物だけを出す（画面なしで動く） */
export function initGen(): void {
  const R = Math.random,
    ri = Math.round,
    int = (a: any, b: any) => a + ((R() * (b - a + 1)) | 0),
    shuf = (a: any) => {
      for (let i = a.length - 1; i > 0; i--) {
        const j = (R() * (i + 1)) | 0;
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
  // ===== 営業「得意先回り」：10×5 の交差点。道の数え方が手数、トラックに積める箱は8つ =====
  const S: any = (GN.sales = { W: 10, H: 5, HQ: 24, LOAD: 8 }),
    id = (x: any, y: any) => y * S.W + x;
  S.dist = (m: any) => {
    const n = S.W * S.H,
      D: any = [];
    for (let s = 0; s < n; s++) {
      const d = new Array(n).fill(99),
        pr = new Array(n).fill(-1),
        q = new Set([s]);
      d[s] = 0;
      while (q.size) {
        let u = -1;
        for (const v of q) if (u < 0 || d[v] < d[u]) u = v;
        q.delete(u);
        for (const [v, w] of m.adj[u])
          if (d[u] + w < d[v]) {
            d[v] = d[u] + w;
            pr[v] = u;
            q.add(v);
          }
      }
      D.push({ d, pr });
    }
    return D;
  };
  S.path = (m: any, a: any, b: any) => {
    const o: any = [];
    for (let u = b; u !== a && u >= 0; u = m.D[a].pr[u]) o.push(u);
    return o.reverse();
  };
  const key = (a: any, b: any) => Math.min(a, b) + '_' + Math.max(a, b);
  /** 坂と川から、道のつながりと、どこからどこまで何歩かを作る */
  S.road = (m: any) => {
    m.key = key;
    m.adj = Array.from({ length: S.W * S.H }, () => []);
    for (let y = 0; y < S.H; y++)
      for (let x = 0; x < S.W; x++)
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
        ]) {
          const X = x + dx,
            Y = y + dy;
          if (X >= S.W || Y >= S.H) continue;
          const a = id(x, y),
            b = id(X, Y),
            k = key(a, b);
          if (m.cut.has(k)) continue;
          const w = m.hill.has(k) ? 2 : 1;
          m.adj[a].push([b, w]);
          m.adj[b].push([a, w]);
        }
    m.D = S.dist(m);
  };
  S.make = (lv: any, L = 0) => {
    const m: any = { lv, load: S.LOAD, steps: (GN.ST || [35, 38, 38, 45])[lv] + [0, 2, 5, 8][L], shops: [], hill: new Set(), cut: new Set() },
      n = S.W * S.H;
    if (lv >= 2)
      for (let i = 0; i < 7; i++) {
        const x = int(0, S.W - 2),
          y = int(0, S.H - 1);
        m.hill.add(key(id(x, y), id(x + 1, y)));
      } // 坂は2歩ぶん
    if (lv === 3) {
      const c = int(0, 1) ? 2 : 6,
        b = shuf([0, 1, 2, 3, 4]).slice(0, 2);
      m.river = c;
      for (let y = 0; y < 5; y++) if (!b.includes(y)) m.cut.add(key(id(c, y), id(c + 1, y)));
    }
    S.road(m);
    const at = shuf([...Array(n).keys()].filter((i: any) => i !== S.HQ && m.D[S.HQ].d[i] > 1)),
      use: any = [];
    for (const p of at) {
      if (use.length === (GN.SN || 12) + L) break;
      if (use.filter((q: any) => Math.abs((q % 10) - (p % 10)) + Math.abs(((q / 10) | 0) - ((p / 10) | 0)) < 2).length === 0) use.push(p);
    }
    use.forEach((p: any, _i: any) => {
      const want = int(1, 4),
        far = m.D[S.HQ].d[p];
      m.shops.push({ p, want, pay: ri((want * 9 + far * 2.2 + int(-4, 8)) / 5) * 5 + 5, rush: 0 });
    });
    if (lv === 1 || lv === 3)
      shuf(m.shops.filter((s: any) => m.D[S.HQ].d[s.p] >= 3))
        .slice(0, 3)
        .forEach((s: any) => {
          s.rush = 12;
          s.pay = ri((s.pay * 1.5) / 5) * 5;
        });
    m.all = m.shops.reduce((a: any, s: any) => a + s.pay, 0);
    return m;
  };
  // 1手：店 i へ行く（-1＝本社で積み直し）
  S.step = (m: any, s: any, i: any) => {
    const to = i < 0 ? S.HQ : m.shops[i].p,
      d = m.D[s.p].d[to],
      u = s.used + d;
    if (u > m.steps) return null;
    if (i < 0) return { p: to, used: u, load: m.load, got: s.got, done: s.done, seq: s.seq.concat(i) };
    const h = m.shops[i];
    if ((s.done >> i) & 1 || s.load < h.want || (h.rush && u > h.rush)) return null;
    return { p: to, used: u, load: s.load - h.want, got: s.got + h.pay, done: s.done | (1 << i), seq: s.seq.concat(i) };
  };
  S.s0 = (m: any) => ({ p: S.HQ, used: 0, load: m.load, got: 0, done: 0, seq: [] });
  S.best = (m: any, W = 160) => {
    let B = [S.s0(m)],
      top = B[0];
    for (let t = 0; t < 18 && B.length; t++) {
      const N = new Map();
      for (const s of B)
        for (let i = -1; i < m.shops.length; i++) {
          if (i < 0 && (s.p === S.HQ || s.load > m.load - 3)) continue;
          const q = S.step(m, s, i);
          if (!q) continue;
          if (q.got > top.got) top = q;
          const k = q.p + '|' + q.done + '|' + q.load,
            o = N.get(k);
          if (!o || o.used > q.used) N.set(k, q);
        }
      B = [...N.values()].sort((a: any, b: any) => b.got / m.all - (b.used / m.steps) * 0.75 - (a.got / m.all - (a.used / m.steps) * 0.75)).slice(0, W);
    }
    return top;
  };
  // ふつうの人：いま一番わりの良い店へ行く。n は目のにぶさ
  S.easy = (m: any, n: any) => {
    let s = S.s0(m);
    for (;;) {
      const o = m.shops
        .map((h: any, i: any) => ({ q: S.step(m, s, i), h, i }))
        .filter((x: any) => x.q)
        .map((x: any) => ({ q: x.q, v: (x.h.pay / (x.q.used - s.used + 1)) * (1 + (R() - 0.5) * n) }));
      if (s.load < 3 && s.p !== S.HQ) {
        const q = S.step(m, s, -1);
        if (q) {
          s = q;
          continue;
        }
      }
      if (!o.length) {
        const q = s.load < m.load && s.p !== S.HQ && S.step(m, s, -1);
        if (q) {
          s = q;
          continue;
        }
        return s;
      }
      s = o.sort((a: any, b: any) => b.v - a.v)[0].q;
    }
  };

  // ===== 開発「試作品づくり」：基板に部品を詰める。同じ印どうしが隣り合うと上乗せ =====
  const D: any = (GN.dev = { W: 7, H: 5 }),
    SH = ['11,1', '11,11', '111', '111,1', '111,001', '111,01', '011,11', '11,01,01', '111,11', '111,101', '1111', '1,111,1', '1111,1'].map((s: any) => {
      const c: any = [];
      s.split(',').forEach((r: any, y: any) => [...r].forEach((v: any, x: any) => v === '1' && c.push([x, y])));
      return c;
    });
  D.rot = (c: any) => {
    const r = c.map(([x, y]: any) => [-y, x]),
      mx = Math.min(...r.map((p: any) => p[0])),
      my = Math.min(...r.map((p: any) => p[1]));
    return r.map(([x, y]: any) => [x - mx, y - my]);
  };
  D.make = (lv: any, L = 0) => {
    D.W = 7 + Math.min(2, L);
    const m: any = { lv, W: D.W, bad: new Set(), parts: [], pair: L > 2 ? 20 : 14 },
      nb = [2, 5, 5, 7][lv];
    while (m.bad.size < nb) m.bad.add(int(0, D.W * 5 - 1));
    const room = D.W * 5 - nb;
    let a = 0;
    const Q = shuf(SH.slice()).concat(shuf(SH.slice()), shuf(SH.slice()));
    while (a < room * (GN.DR || 1.2)) {
      const c = Q.pop(),
        n = c.length;
      if (a + n > room * ((GN.DR || 1.2) + 0.13)) continue;
      a += n;
      m.parts.push({ c, n, v: ri((n * 4.4 + int(-4, 6)) / 2) * 2, s: 0, hot: 0 });
    }
    const o = shuf(m.parts.slice());
    for (let i = 0; i < 3; i++) {
      o[i * 2].s = o[i * 2 + 1].s = i + 1;
    }
    if (lv >= 2)
      o.slice(-3).forEach((p: any) => {
        p.hot = 1;
        p.v += 6;
      });
    m.all = m.parts.reduce((s: any, p: any) => s + p.v, 0) + 3 * m.pair;
    return m;
  };
  D.cells = (p: any, r: any, x: any, y: any) => {
    let c = p.c;
    for (let i = 0; i < r; i++) c = D.rot(c);
    return c.map(([a, b]: any) => [a + x, b + y]);
  };
  // pos[i]＝{r,x,y} か null。hot どうしが隣り合うと、2つとも半分の点になる
  D.score = (m: any, pos: any) => {
    const g = new Int8Array(D.W * 5).fill(-1);
    m.parts.forEach(
      (p: any, i: any) =>
        pos[i] &&
        D.cells(p, pos[i].r, pos[i].x, pos[i].y).forEach(([x, y]: any) => {
          g[y * D.W + x] = i;
        }),
    );
    const near = new Set<string>();
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < D.W; x++) {
        const a = g[y * D.W + x];
        if (a < 0) continue;
        for (const b of [x < D.W - 1 ? g[y * D.W + x + 1] : -1, y < 4 ? g[y * D.W + x + D.W] : -1]) if (b >= 0 && b !== a) near.add(Math.min(a, b) + '_' + Math.max(a, b));
      }
    let s = 0;
    const hot = new Set(),
      pr = new Set();
    for (const k of near) {
      const [a, b] = k.split('_').map(Number),
        p = m.parts[a],
        q = m.parts[b];
      if (p.s && p.s === q.s) pr.add(p.s);
      if (p.hot && q.hot) {
        hot.add(a);
        hot.add(b);
      }
    }
    m.parts.forEach((p: any, i: any) => {
      if (pos[i]) s += hot.has(i) ? p.v / 2 : p.v;
    });
    return { s: s + pr.size * m.pair, pr, hot, near };
  };
  D.fit = (m: any, g: any, p: any, r: any, x: any, y: any) => D.cells(p, r, x, y).every(([a, b]: any) => a >= 0 && b >= 0 && a < D.W && b < 5 && !m.bad.has(b * D.W + a) && g[b * D.W + a] < 0);
  const fill = (m: any, ord: any, tight: any) => {
    const g = new Int8Array(D.W * 5).fill(-1),
      pos = m.parts.map(() => null);
    for (const i of ord) {
      const p = m.parts[i];
      let bs = -1,
        bp: any = null;
      for (let r = 0; r < 4; r++)
        for (let y = 0; y < 5; y++)
          for (let x = 0; x < D.W; x++) {
            if (!D.fit(m, g, p, r, x, y)) continue;
            let t = 0;
            if (tight)
              for (const [a, b] of D.cells(p, r, x, y))
                for (const [dx, dy] of [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                ]) {
                  const X = a + dx,
                    Y = b + dy;
                  if (X < 0 || Y < 0 || X > D.W - 1 || Y > 4 || m.bad.has(Y * D.W + X)) t += 1;
                  else if (g[Y * D.W + X] >= 0) {
                    t += 1;
                    const q = m.parts[g[Y * D.W + X]];
                    if (p.s && q.s === p.s) t += 4;
                    if (p.hot && q.hot) t -= 5;
                  }
                }
            t += R() * (tight ? 0.9 : 9);
            if (t > bs) {
              bs = t;
              bp = { r, x, y };
            }
          }
      if (bp) {
        pos[i] = bp;
        D.cells(p, bp.r, bp.x, bp.y).forEach(([a, b]: any) => {
          g[b * D.W + a] = i;
        });
      }
    }
    return pos;
  };
  D.best = (m: any, N = 130) => {
    let bs = -1,
      bp: any,
      bo: any;
    const n = m.parts.length;
    for (let t = 0; t < N; t++) {
      let o: any;
      if (t < 60 || !bo) o = shuf([...Array(n).keys()]);
      else {
        o = bo.slice();
        const i = int(0, n - 1),
          j = int(0, n - 1);
        o.splice(j, 0, ...o.splice(i, 1));
      }
      const p = fill(m, o, 1),
        s = D.score(m, p).s;
      if (s >= bs) {
        bs = s;
        bp = p;
        bo = o;
      }
    }
    return { got: bs, pos: bp };
  };
  D.easy = (m: any, k: any) => {
    let b = 0;
    for (let t = 0; t < k; t++) {
      const o = m.parts
        .map((p: any, i: any) => [i, (p.v / p.n) * (1 + (R() - 0.5) * 0.9)])
        .sort((a: any, c: any) => c[1] - a[1])
        .map((x: any) => x[0]);
      b = Math.max(b, D.score(m, fill(m, o, R() < 0.75)).s);
    }
    return { got: b };
  };

  // ===== 広報「口コミ」：人のつながり。必要な人数の隣から聞くと信じて、次の人へ広がる =====
  const C: any = (GN.pr = { FAR: 3 });
  // tl＝持っている道具の数。道具を持つほど、疑い深い人が増える（道具を2つ持つと、だれに話しても全員に広がっていたため）
  C.make = (lv: any, L = 0, tl = 0) => {
    const m: any = { lv, k: (GN.PK || [3, 4, 4, 4])[lv] + (L > 1 ? 1 : 0), P: [], E: [] },
      N = [20, 22, 23, 25][lv] + L * 2;
    let t = 0;
    while (m.P.length < N && t++ < 4000) {
      const x = 40 + R() * 560,
        y = 30 + R() * 230;
      if (lv === 3 && x > 290 && x < 350) continue;
      if (m.P.every((p: any) => Math.hypot(p.x - x, (p.y - y) * 1.15) > 58)) m.P.push({ x: ri(x), y: ri(y), n: [] });
    }
    const link = (a: any, b: any) => {
        if (a !== b && !m.P[a].n.includes(b)) {
          m.P[a].n.push(b);
          m.P[b].n.push(a);
          m.E.push([a, b]);
        }
      },
      ds = (a: any, b: any) => Math.hypot(m.P[a].x - m.P[b].x, m.P[a].y - m.P[b].y);
    const all: any = [];
    for (let a = 0; a < m.P.length; a++) for (let b = a + 1; b < m.P.length; b++) all.push([a, b, ds(a, b)]);
    all.sort((p: any, q: any) => p[2] - q[2]);
    const X = (p: any, q: any, r: any, s: any) => {
      const c = (a: any, b: any, d: any) => (m.P[b].x - m.P[a].x) * (m.P[d].y - m.P[a].y) - (m.P[b].y - m.P[a].y) * (m.P[d].x - m.P[a].x);
      return c(p, q, r) * c(p, q, s) < 0 && c(r, s, p) * c(r, s, q) < 0;
    };
    for (const [a, b, d] of all) {
      if (d > 150 || m.P[a].n.length > 4 || m.P[b].n.length > 4) continue;
      if (lv === 3 && m.P[a].x < 320 !== m.P[b].x < 320 && d > 118) continue;
      if (m.E.some(([c, e]: any) => ![a, b].includes(c) && ![a, b].includes(e) && X(a, b, c, e))) continue;
      if (R() < (GN.PL || 0.55)) link(a, b);
    }
    m.P.forEach((p: any, i: any) => {
      if (!p.n.length) {
        const q = all.find((z: any) => z[0] === i || z[1] === i);
        link(q[0], q[1]);
      }
    });
    m.P.forEach((p: any) => {
      const g = p.n.length,
        r = R();
      const t = (GN.PN || [
        [0.22, 0.85],
        [0.2, 0.7],
        [0.2, 0.7],
        [0.2, 0.66],
      ])[lv];
      p.need = Math.min(g, r < t[0] - tl * 0.05 ? 1 : r < t[1] - tl * (L > 1 ? 0.2 : 0.14) ? 2 : 3);
      p.v = [1, 1, 2, 2, 3, 4][int(0, 5)] + (p.need > 1 ? 1 : 0);
    });
    if (lv >= 2)
      shuf([...m.P])
        .filter((p: any) => p.n.length > 1)
        .slice(0, 3)
        .forEach((p: any) => {
          p.star = 1;
          p.v = 7;
          p.need = Math.max(2, p.need);
        });
    m.all = m.P.reduce((s: any, p: any) => s + p.v, 0);
    return m;
  };
  // on に種 s を足して広げる。広がった順の波を返す
  C.spread = (m: any, on: any, s: any) => {
    const W = [[s]];
    on.add(s);
    for (;;) {
      const w: any = [];
      m.P.forEach((p: any, i: any) => {
        if (!on.has(i) && p.n.filter((j: any) => on.has(j)).length >= p.need) w.push(i);
      });
      if (!w.length || W.length > C.FAR) return W;
      w.forEach((i: any) => on.add(i));
      W.push(w);
    }
  };
  C.val = (m: any, on: any) => {
    let s = 0;
    on.forEach((i: any) => {
      s += m.P[i].v;
    });
    return s;
  };
  C.run = (m: any, L: any) => {
    const on = new Set();
    L.forEach((i: any) => on.has(i) || C.spread(m, on, i));
    return C.val(m, on);
  };
  C.best = (m: any) => {
    const ok = m.P.map((_: any, i: any) => i).filter((i: any) => !m.P[i].star);
    let bs = 0,
      bl: any;
    for (let t = 0; t < 26; t++) {
      let L = shuf(ok.slice()).slice(0, m.k),
        s = C.run(m, L),
        up = 1;
      while (up) {
        up = 0;
        for (let a = 0; a < m.k; a++)
          for (const i of ok) {
            if (L.includes(i)) continue;
            for (const pre of [0, 1]) {
              const Q = L.slice();
              if (pre) {
                Q.splice(a, 1);
                Q.push(i);
              } else Q[a] = i;
              const v = C.run(m, Q);
              if (v > s) {
                s = v;
                L = Q;
                up = 1;
              }
            }
          }
      }
      if (s > bs) {
        bs = s;
        bl = L;
      }
    }
    return { got: bs, L: bl };
  };
  C.easy = (m: any, n: any) => {
    const on = new Set();
    for (let t = 0; t < m.k; t++) {
      let b = -1,
        bi = -1;
      m.P.forEach((p: any, i: any) => {
        if (on.has(i) || p.star) return;
        const v = (p.v + p.n.filter((j: any) => !on.has(j)).reduce((s: any, j: any) => s + m.P[j].v / m.P[j].need, 0)) * (1 + (R() - 0.5) * n);
        if (v > b) {
          b = v;
          bi = i;
        }
      });
      if (bi < 0) break;
      C.spread(m, on, bi);
    }
    return { got: C.val(m, on) };
  };

  const EZ: any = { sales: (m: any) => S.easy(m, 0.8).got, dev: (m: any) => D.easy(m, 1).got, pr: (m: any) => C.easy(m, 0.8).got };
  // 店で買った道具。問題を作った後に効かせるので、道具の分だけ達成率が上がる
  GN.tool = (m: any, T: any) => {
    if (T.includes('shoes')) m.steps += 4;
    if (T.includes('cart')) m.load += 2;
    if (T.includes('lens')) m.pair += 8;
    if (T.includes('box'))
      for (const c of [
        [
          [0, 0],
          [1, 0],
        ],
        [[0, 0]],
        [[0, 0]],
      ])
        m.parts.push({ c, n: c.length, v: c.length * 6, s: 0, hot: 0, tiny: 1 });
    if (T.includes('mega')) m.k += 1;
    if (T.includes('list'))
      shuf(m.P.filter((p: any) => p.need > 1))
        .slice(0, 2)
        .forEach((p: any) => {
          p.need--;
        });
    return m;
  };
  // 難しい月：同じ問題のまま、できる事だけが減る
  GN.hard = (k: any, m: any) => {
    m.hardM = 1;
    if (k === 'sales') m.steps -= [10, 10, 11, 12][m.lv];
    if (k === 'dev') {
      const L = shuf([...Array(D.W * 5).keys()].filter((i: any) => !m.bad.has(i))).slice(0, 6);
      L.forEach((i: any) => m.bad.add(i));
    }
    if (k === 'pr') {
      m.k -= 1;
      shuf(m.P.filter((p: any) => p.need < p.n.length && !p.star))
        .slice(0, 1)
        .forEach((p: any) => {
          p.need++;
        });
    }
    m.sol = GN[k].best(m);
    m.top = m.sol.got / m.all;
    return m;
  };
  // 盤の控え：保存できる形（Set や、作り直せる物を除く）と、元の形
  GN.pack = (m: any) => {
    const { key: _k, adj: _a, D: _d, ...r } = m;
    for (const n of ['hill', 'cut', 'bad']) if (r[n]) r[n] = [...r[n]];
    return structuredClone(r);
  };
  GN.unpack = (k: any, o: any) => {
    const m = structuredClone(o);
    for (const n of ['hill', 'cut', 'bad']) if (m[n]) m[n] = new Set(m[n]);
    if (k === 'sales') S.road(m);
    if (k === 'dev') D.W = m.W;
    return m;
  };
  // 道具なしなら、一番うまい手で 80〜94%、ふつうの手（1回きり）で 56〜70% になる問題だけを使う（開発は少し低い）。
  // 道具 1 つごとに幅を上げる。道具が2つあっても、一番うまい手で 96% まで＝何をしても 100% にはならない
  GN.get = (k: any, lv: any, L = 0, T: any = [], ms = 900) => {
    const n = T.length,
      [a, b, c, d1] = k === 'dev' ? [0.5, 0.64, 0.74, 0.88] : [0.56, 0.7, 0.8, 0.94],
      [lo, hi, t0lo, t0hi] = [a + n * 0.05, b + n * 0.06, c + n * 0.04, Math.min(0.96, d1 + n * 0.04)];
    const t0 = performance.now();
    let bst: any,
      bd = 9;
    for (let t = 0; t < 900; t++) {
      const m = GN.tool(GN[k].make(lv, L, n), T);
      let e = 0;
      for (let i = 0; i < 5; i++) e += EZ[k](m) / m.all / 5;
      if (e < lo || e > hi) {
        if (bst || performance.now() - t0 < ms * 2) continue;
      }
      m.easy = e;
      m.sol = GN[k].best(m);
      m.top = m.sol.got / m.all;
      m.tries = t + 1;
      const d = Math.max(0, t0lo - m.top, m.top - t0hi);
      if (d < bd) {
        bd = d;
        bst = m;
      }
      if (!d || (bst && performance.now() - t0 > ms)) break;
    }
    // 時間内に幅に入らなかった時も、上限を超えた盤は少しだけ厳しくしてから出す
    for (let i = 0; i < 12 && k !== 'dev' && bst.top > t0hi; i++) {
      if (k === 'sales') bst.steps--;
      else {
        const p = shuf(bst.P.filter((x: any) => x.need < x.n.length))[0];
        if (!p) break;
        p.need++;
      }
      bst.sol = GN[k].best(bst);
      bst.top = bst.sol.got / bst.all;
    }
    // 開発は盤を削れないので、満点の目安（% の分母）の側を上げて、上限に収める（遅い端末では、1つ目の盤しか試せない事がある）
    if (k === 'dev' && bst.top > t0hi) {
      const old = bst.all;
      bst.all = Math.ceil(bst.sol.got / t0hi);
      bst.top = bst.sol.got / bst.all;
      bst.easy *= old / bst.all;
    }
    return bst;
  };
}
