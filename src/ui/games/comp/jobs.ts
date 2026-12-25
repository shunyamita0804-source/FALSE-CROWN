import { t as tt } from '../../../i18n/i18n';
import { compSegOf } from '../../../matches/comp';
import * as RL from '../../../matches/comp_rule';
import { $, art, AU, GN, JOB, U, WD, depName, later, listen, unlisten } from './ctx';

/** 社員のタスク3つの画面。時間の制限はなく、手数の中でどこまで取れるかを考える */
export function initJobs(): void {
  const { se, btn } = U,
    ri = Math.round,
    J = JOB;
  const pan = () => {
    let e = $('#job');
    if (!e) {
      e = document.createElement('div');
      e.id = 'cp_job';
      $('#st').append(e);
    }
    return e;
  };
  J.info = {
    sales: [tt('comp.jobs.1'), tt('comp.jobs.2'), [tt('comp.jobs.3'), tt('comp.jobs.4'), tt('comp.jobs.5')], tt('comp.jobs.6')],
    dev: [tt('comp.jobs.7'), tt('comp.jobs.8'), [tt('comp.jobs.9'), tt('comp.jobs.10'), tt('comp.jobs.11')], tt('comp.jobs.12')],
    pr: [tt('comp.jobs.13'), tt('comp.jobs.14'), [tt('comp.jobs.15'), tt('comp.jobs.16'), tt('comp.jobs.17')], tt('comp.jobs.18')],
  };
  J.more = {
    sales: ['', tt('comp.jobs.19'), tt('comp.jobs.20'), tt('comp.jobs.21')],
    dev: ['', tt('comp.jobs.22'), tt('comp.jobs.23'), tt('comp.jobs.24')],
    pr: ['', tt('comp.jobs.25'), tt('comp.jobs.26'), tt('comp.jobs.27')],
  };
  J.key = { sales: 'sales', dev: 'dev', pr: 'pr' };
  J.mult = 1;
  J.L = 0;
  const side = (role: any, _lv: any, max: any, unit: any) =>
    `<div class="jsd"><h3>${tt('comp.jobs.28', { role: depName(role) })}<small style="color:#fff;margin-left:6px">Lv${J.L + 1}</small>${tt('comp.jobs.29', { v: J.info[role][0] })}</h3><div class="jst"><small>${tt('comp.jobs.30')}</small><b id="cp_jn">${max}</b><small>${unit}</small></div><div class="jrate"><i id="cp_jb"></i>${J.vow ? `<u class="vl9" style="left:${J.vow.n}%"></u>` : ''}<span id="cp_jr">0%</span></div>${J.vow ? `<p class="vt9">${tt('comp.vow.job', { n: J.vow.n })}</p>` : ''}<p id="cp_je">${tt('comp.jobs.31')}</p><div id="cp_jt"></div>`;
  const rate = (got: any, all: any, q: any) => {
    const a = got / all;
    $('#jr').textContent = tt('comp.jobs.32', { v: ri(a * 100) });
    $('#jb').style.width = a * 100 + '%';
    $('#jb').parentNode.classList.toggle('vk9', !!J.vow && ri(a * 100) >= J.vow.n);
    $('#je').innerHTML = `${tt('comp.jobs.33')} <b>${ri(a * RL.P.base * RL.P.sea[q] * J.mult)}</b> G`;
  };
  const once = (role: any) => `<p class="once9">${tt(`comp.jobs.once.${role}`)}</p>`;
  const bump = () => {
    const e = $('#je');
    e.classList.remove('up');
    void e.offsetWidth;
    e.classList.add('up');
  };
  const pop = (x: any, y: any, t: any, c = '') => {
    const e = document.createElement('div');
    e.className = 'jpop ' + c;
    e.textContent = t;
    e.style.left = x + 'px';
    e.style.top = y + 'px';
    pan().append(e);
    later(() => e.remove(), 1100);
  };
  const tw = (ms: any, f: any) =>
    new Promise((r: any) => {
      let t = 0;
      const T = ms / 1000;
      U.loop((d: any) => {
        t += d;
        f(Math.min(1, t / T));
        if (t >= T) {
          r();
          return false;
        }
      });
    });
  J.how = async (role: any, lv: any) => {
    if (lv < 0) {
      await J.how(role, 0);
      lv = -lv;
    }
    const i = J.info[role];
    if (lv)
      return U.modal(
        `<h2>${tt('comp.jobs.35', { role: depName(role), v: i[0] })}</h2><p style="font-size:18px;line-height:1.7;margin:14px 0 18px">${J.more[role][lv]}</p><div class="acts">${btn('ok', tt('comp.jobs.34'), '', 1)}</div>`,
      );
    return U.modal(
      `<h2>${tt('comp.jobs.35', { role: depName(role), v: i[0] })}</h2><p style="font-size:17px;margin-bottom:10px">${i[1]}</p><div class="how"><ol>${i[2].map((x: any) => `<li>${x}</li>`).join('')}</ol><div class="tipb"><b>${tt('comp.jobs.36')}</b>${tt('comp.jobs.37')}<b style="margin-top:8px">${tt('comp.jobs.38')}</b>${i[3]}</div></div><div class="acts" style="margin-top:12px">${btn('ok', tt('comp.jobs.34'), '', 1)}</div>`,
    );
  };

  // ===== 営業 =====
  const CX = (x: any) => 38 + x * 58,
    CY = (y: any) => 57 + y * 62,
    xy = (p: any) => [CX(p % 10), CY((p / 10) | 0)];
  // l＝済んだ手（開き直した時の続き）、keep＝1手ごとに控える。どの仕事も、決めた手は戻せない
  J.sales = (m: any, lv: any, q: any, l: any, keep: any) =>
    new Promise((ok: any) => {
      const S = GN.sales,
        e = pan();
      let s = l.reduce((x: any, [i]: any) => S.step(m, x, i) ?? x, S.s0(m)),
        sel: any = null,
        busy = false;
      const pic = (n: string, x: number, y: number, w: number, h: number, o = '') => `<image href="${art(n)}" x="${x}" y="${y}" width="${w}" height="${h}" ${o}/>`;
      let sv = `<svg viewBox="0 0 600 350" width="600" height="350"><rect width="600" height="350" rx="10" fill="#cfd8c4"/>`;
      for (let y = -1; y < 5; y++)
        for (let x = -1; x < 10; x++) {
          const X = CX(x) + 9,
            Y = CY(y) + 9;
          sv += `<rect x="${X}" y="${Y}" width="40" height="44" rx="6" fill="#dfe3cd"/>${pic(['t_home', 't_bldg', 't_home', 't_park', 't_bldg'][(x * 7 + y * 13 + 40) % 5], X, Y + 4, 40, 36, 'opacity=".62"')}`;
        }
      if (m.river != null)
        sv += `<rect x="${CX(m.river) + 20}" y="0" width="19" height="350" fill="#6fb0d6"/><path d="M${CX(m.river) + 25} 0v350M${CX(m.river) + 33} 0v350" stroke="#a9d6ec" stroke-width="2" stroke-dasharray="14 12"/>`;
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < 10; x++)
          for (const [a, b] of [
            [1, 0],
            [0, 1],
          ]) {
            const X = x + a,
              Y = y + b;
            if (X > 9 || Y > 4) continue;
            const k = m.key(y * 10 + x, Y * 10 + X);
            if (m.cut.has(k)) continue;
            const hl = m.hill.has(k);
            sv += `<path d="M${CX(x)} ${CY(y)}L${CX(X)} ${CY(Y)}" stroke="${hl ? '#a8713f' : '#8a8f98'}" stroke-width="13" stroke-linecap="round"/>${hl ? `<text x="${(CX(x) + CX(X)) / 2}" y="${CY(y) - 9}" class="hl">${tt('comp.jobs.39')}</text>` : ''}`;
          }
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < 10; x++)
          for (const [a, b] of [
            [1, 0],
            [0, 1],
          ]) {
            const X = x + a,
              Y = y + b;
            if (X > 9 || Y > 4 || m.cut.has(m.key(y * 10 + x, Y * 10 + X))) continue;
            sv += `<path d="M${CX(x)} ${CY(y)}L${CX(X)} ${CY(Y)}" stroke="#fff" stroke-width="1.6" stroke-dasharray="6 7" opacity=".8"/>`;
          }
      const [hx, hy] = xy(S.HQ);
      sv += `<path id="cp_jp" fill="none" stroke="#ff5a4c" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/><g id="cp_hq" data-h="-1">${pic('t_hq', hx - 31, hy - 48, 62, 58)}<text x="${hx}" y="${hy + 20}" class="hq">${tt('comp.jobs.40')}</text></g>`;
      m.shops.forEach((h: any, i: any) => {
        const [x, y] = xy(h.p);
        sv += `<g class="sh${h.rush ? ' ru' : ''}" data-h="${i}"><circle cx="${x}" cy="${y - 9}" r="29" class="rg"/>${pic(h.pay > 49 ? 't_big' : `t_shop${(i % 3) + 1}`, x - 26, y - 36, 52, 48)}<rect x="${x - 24}" y="${y + 8}" width="48" height="18" rx="9" class="pl8"/><text x="${x}" y="${y + 22}" class="py">${h.pay}</text>${Array.from({ length: h.want }, (_: any, k: any) => pic('t_box', x + 15, y - 6 - k * 13, 15, 14)).join('')}${h.rush ? `<g><rect x="${x - 27}" y="${y - 48}" width="54" height="17" rx="8" fill="#c22234" stroke="#fff" stroke-width="1.4"/><text x="${x}" y="${y - 35}" class="rt">${tt('comp.jobs.41', { rush: h.rush })}</text></g>` : ''}</g>`;
      });
      sv += `<g id="cp_tr" transform="translate(${hx} ${hy})"><g class="tk">${pic('t_carl', -20, -19, 40, 30)}</g></g></svg>`;
      e.className = 'sales';
      e.innerHTML = `<div class="jbd">${sv}</div>${side('sales', lv, m.steps, tt('comp.jobs.42'))}<div class="load" id="cp_jl"></div>${once('sales')}<button class="c g fin8" data-f="1">${tt('comp.jobs.45')}</button></div>`;
      e.hidden = false;
      const tr = e.querySelector('#cp_tr'),
        jp = e.querySelector('#cp_jp'),
        /** 車の向き：0 左・1 右・2 手前・3 奥 */
        put = (x: any, y: any, f = 1) => {
          tr.setAttribute('transform', `translate(${x} ${y})`);
          tr.firstElementChild.setAttribute('transform', f === 1 ? 'scale(-1 1)' : '');
          tr.querySelector('image').setAttribute('href', art(f < 2 ? 't_carl' : f === 2 ? 't_carf' : 't_carb'));
        };
      const line = (i: any) => {
        const P = [s.p, ...S.path(m, s.p, i < 0 ? S.HQ : m.shops[i].p)].map(xy);
        return P;
      };
      const draw = () => {
        $('#jn').textContent = m.steps - s.used;
        rate(s.got, m.all, q);
        $('#jl').innerHTML = `<small>${tt('comp.jobs.46')}</small>${Array.from({ length: m.load }, (_: any, i: any) => `<i class="${i < s.load ? 'on' : ''}"></i>`).join('')}`;
        m.shops.forEach((_h: any, i: any) => {
          const g = e.querySelector(`[data-h="${i}"]`),
            dn = (s.done >> i) & 1,
            q2 = S.step(m, s, i);
          g.classList.toggle('dn', !!dn);
          g.classList.toggle('no', !dn && !q2);
          g.classList.toggle('sel', sel === i);
        });
        if (!busy) {
          jp.setAttribute(
            'd',
            sel == null
              ? ''
              : 'M' +
                  line(sel)
                    .map((p: any) => p.join(' '))
                    .join('L'),
          );
          const [x, y] = xy(s.p);
          put(x, y);
        }
        const t = $('#jt');
        if (sel != null) {
          const h = m.shops[sel],
            d = m.D[s.p].d[sel < 0 ? S.HQ : h.p],
            r = S.step(m, s, sel);
          t.innerHTML = `<p>${sel < 0 ? tt('comp.jobs.47', { load: m.load }) : `${tt('comp.jobs.48', { want: h.want })} <b>${h.pay}</b> ${tt('comp.jobs.49')}`}</p><p>${tt('comp.jobs.55')} <b>${d}</b> ${tt('comp.jobs.56', { v: r ? '' : `${tt('comp.jobs.53')}<em>${d > m.steps - s.used ? tt('comp.jobs.50') : sel >= 0 && s.load < h.want ? tt('comp.jobs.51') : tt('comp.jobs.52')}</em>` })}</p>${r ? `<button class="c g" data-g="1">${tt('comp.jobs.54')}</button>` : ''}`;
        } else t.innerHTML = `<p>${tt('comp.jobs.57')}<br>${tt('comp.jobs.58')}</p>`;
      };
      const go = async (i: any) => {
        const r = S.step(m, s, i);
        if (!r) {
          se('ng');
          return;
        }
        busy = true;
        const P = line(i);
        keep([i]);
        let n = 0;
        for (let k = 1; k < P.length; k++) {
          const a = P[k - 1],
            b = P[k];
          if (k % 2) se('step' + (n++ % 4), 0.3);
          await tw(105, (u: any) => put(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, b[0] < a[0] ? 0 : b[0] > a[0] ? 1 : b[1] > a[1] ? 2 : 3));
        }
        const g = r.got - s.got;
        s = r;
        busy = false;
        sel = null;
        const [x, y] = P.at(-1)!;
        if (i < 0) {
          se('latch');
          pop(x - 20, y - 30, tt('comp.jobs.59'), 'w');
        } else {
          se('coin2');
          WD.chime(Math.min(8, s.seq.length));
          pop(x - 18, y - 34, '+' + g);
          bump();
        }
        draw();
      };
      draw();
      e.onclick = async (v: any) => {
        if (busy) return;
        const b = v.target.closest('[data-h],[data-g],[data-f]');
        if (!b) return;
        const d = b.dataset;
        if (d.h != null) {
          const i = +d.h;
          if (i >= 0 && (s.done >> i) & 1) return;
          if (sel === i) return go(i);
          if (i < 0 && s.p === S.HQ) return;
          sel = i;
          se('tick', 0.6);
          draw();
        } else if (d.g) go(sel);
        else if (d.f) {
          e.onclick = null;
          ok(s.got / m.all);
        }
      };
      J.bot = {
        m,
        get s() {
          return s;
        },
        get busy() {
          return busy;
        },
        go,
      };
    });

  // ===== 開発 =====
  let CS = 47;
  const BX = 18,
    BY = 16,
    /** 組にする石（丸・三角・四角） */
    CORE = ['', 'o', 't', 's'].map((k) => (k ? `<img src="${art(`b_core_${k}`)}" alt="">` : ''));
  J.dev = (m: any, lv: any, q: any, l: any, keep: any) =>
    new Promise((ok: any) => {
      const W = m.W,
        D = GN.dev,
        e = pan(),
        n = m.parts.length;
      CS = Math.floor(329 / W);
      let pos = m.parts.map(() => null),
        rot = m.parts.map(() => 0);
      l.forEach(([i, r, x, y]: any) => {
        pos[i] = { r, x, y };
        rot[i] = r;
      });
      let
        dr: any = null,
        sc: any = { s: 0, pr: new Set(), hot: new Set() };
      e.className = 'dev';
      e.innerHTML = `<div class="jbd"><div class="brd" style="--hole:url(${art('b_hole')});--lid:url(${art('b_lid')});--cs:${CS}px;left:${BX}px;top:${BY}px;width:${CS * W}px;height:${CS * 5}px">${Array.from({ length: W * 5 }, (_: any, i: any) => `<i class="${m.bad.has(i) ? 'bad8' : ''}" style="left:${(i % W) * CS}px;top:${((i / W) | 0) * CS}px"></i>`).join('')}<div class="gh"></div></div><p class="tray">${tt('comp.jobs.62')}</p>${m.parts.map((p: any, i: any) => `<div class="pt${p.hot ? ' hot' : ''}" data-p="${i}" style="--cs:${CS}px;--im:url(${art(`b_${i % 8}`)})"></div>`).join('')}</div>${side('dev', lv, n, tt('comp.jobs.61'))}${once('dev')}<button class="c g fin8" data-f="1">${tt('comp.jobs.64')}</button></div>`;
      e.hidden = false;
      // 部品箱：基板の右と下に、半分の大きさで並べる
      const slot = (() => {
          const L: any = [];
          for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) L.push([BX + 329 + 24 + x * 116, 24 + y * 82]);
          for (let x = 0; x < 4; x++) L.push([BX - 4 + x * 88, BY + 253]);
          for (let x = 0; x < 6; x++) L.push([BX + 338 + x * 40, 6 + 334]);
          return L;
        })(),
        el = (i: any) => e.querySelector(`[data-p="${i}"]`);
      const shape = (i: any) => {
        const p = m.parts[i],
          c = D.cells(p, rot[i], 0, 0),
          w = Math.max(...c.map((z: any) => z[0])) + 1,
          h = Math.max(...c.map((z: any) => z[1])) + 1,
          x = el(i);
        x.style.width = w * CS + 'px';
        x.style.height = h * CS + 'px';
        const mid = c.slice().sort((a: any, b: any) => Math.hypot(a[0] - (w - 1) / 2, a[1] - (h - 1) / 2) - Math.hypot(b[0] - (w - 1) / 2, b[1] - (h - 1) / 2));
        x.innerHTML =
          c.map(([a, b]: any) => `<i style="left:${a * CS}px;top:${b * CS}px"></i>`).join('') +
          `<b style="left:${mid[0][0] * CS}px;top:${mid[0][1] * CS}px">${p.v}</b>` +
          (p.s && mid[1] ? `<u style="left:${mid[1][0] * CS}px;top:${mid[1][1] * CS}px">${CORE[p.s]}</u>` : '');
        return [w, h];
      };
      const place = (i: any) => {
        const x = el(i),
          [w, h] = [parseInt(x.style.width) / CS, parseInt(x.style.height) / CS];
        if (pos[i]) {
          x.style.transform = `translate(${BX + pos[i].x * CS}px,${BY + pos[i].y * CS}px)`;
          x.classList.add('in');
        } else {
          const k = Math.min(0.62, (i < 8 ? 106 : 80) / (w * CS), 72 / (h * CS)),
            [a, b] = slot[i];
          x.style.transform = `translate(${a}px,${b}px) scale(${k})`;
          x.classList.remove('in');
        }
      };
      const grid = (but: any) => {
        const g = new Int8Array(W * 5).fill(-1);
        m.parts.forEach(
          (p: any, i: any) =>
            i !== but &&
            pos[i] &&
            D.cells(p, pos[i].r, pos[i].x, pos[i].y).forEach(([x, y]: any) => {
              g[y * W + x] = i;
            }),
        );
        return g;
      };
      const draw = (snd?: any) => {
        const o = sc;
        sc = D.score(m, pos);
        m.parts.forEach((p: any, i: any) => {
          el(i).classList.toggle('pair', !!(p.s && sc.pr.has(p.s)));
          el(i).classList.toggle('bad8', sc.hot.has(i));
        });
        $('#jn').textContent = pos.filter((x: any) => !x).length;
        rate(sc.s, m.all, q);
        if (snd) {
          if (sc.pr.size > o.pr.size) {
            se('ok');
            WD.chime(6);
            pop(180, 110, tt('comp.jobs.65', { pair: m.pair }));
          }
          if (sc.hot.size > o.hot.size) {
            se('ng');
            pop(180, 110, tt('comp.jobs.66'), 'r');
          }
          if (sc.s > o.s) bump();
        }
        $('#jt').innerHTML =
          `<p>${tt('comp.jobs.69', { v: [1, 2, 3].map((k: any) => `<span class="co8${sc.pr.has(k) ? ' on' : ''}">${CORE[k]}</span>`).join(' '), pair: m.pair })}</p>${lv >= 2 ? `<p><span style="color:#ff8a5c">${tt('comp.jobs.67')}</span>${tt('comp.jobs.68')}</p>` : ''}`;
      };
      m.parts.forEach((_p: any, i: any) => {
        shape(i);
        place(i);
      });
      draw();
      const gh = e.querySelector('.gh'),
        at = (px: any, py: any) => {
          const i = dr.i,
            r = rot[i],
            x = ri((px - dr.ox - BX) / CS),
            y = ri((py - dr.oy - BY) / CS);
          return D.fit(m, grid(i), m.parts[i], r, x, y) ? { r, x, y } : null;
        };
      const loc = (v: any) => {
          const p = U.pt(v);
          return [p.x - 6, p.y - 38];
        };
      e.onpointerdown = (v: any) => {
        const b = v.target.closest('[data-p]');
        // 置いた部品は、もう動かせない。2本目の指も受けない
        if (!b || dr || pos[+b.dataset.p]) return;
        const [px, py] = loc(v);
        dr = { i: +b.dataset.p, sx: px, sy: py, mv: false, ox: parseInt(b.style.width) / 2, oy: parseInt(b.style.height) / 2 + 22, id: v.pointerId };
      };
      const mv = (v: any) => {
        if (!dr || v.pointerId !== dr.id) return;
        const [px, py] = loc(v);
        if (!dr.mv && Math.hypot(px - dr.sx, py - dr.sy) < 7) return;
        const x = el(dr.i);
        if (!dr.mv) {
          dr.mv = true;
          x.classList.add('dg');
          se('tick', 0.5);
        }
        x.style.transform = `translate(${px - dr.ox}px,${py - dr.oy}px)`;
        const t = at(px, py),
          z = t && D.score(m, pos.map((p: any, i: any) => (i === dr.i ? t : p)));
        // 置けない所では、部品を薄くする（離すと部品箱へ戻る）
        x.classList.toggle('no9', !t);
        // 離す前に、相性が付く所は金、熱い物どうしになる所は赤い影で知らせる
        gh.className = `gh${z && z.hot.size > sc.hot.size ? ' h9' : z && z.pr.size > sc.pr.size ? ' p9' : ''}`;
        gh.innerHTML = t
          ? D.cells(m.parts[dr.i], t.r, t.x, t.y)
              .map(([a, b]: any) => `<i style="left:${a * CS}px;top:${b * CS}px"></i>`)
              .join('')
          : '';
      };
      const up = (v: any) => {
        if (!dr || v.pointerId !== dr.id) return;
        const { i, mv: moved } = dr,
          x = el(i),
          [px, py] = loc(v);
        gh.innerHTML = '';
        x.classList.remove('dg', 'no9');
        if (moved) {
          // 指が外れた（電話・通知など）時は、置かずに部品箱へ戻す
          const t = v.type === 'pointercancel' ? null : at(px, py);
          pos[i] = t;
          if (t) {
            se('latch', 0.8);
            x.classList.add('set9');
            keep([i, t.r, t.x, t.y]);
          } else se('flip', 0.4);
        } else if (v.type !== 'pointercancel') {
          rot[i] = (rot[i] + 1) % 4;
          shape(i);
          se('click', 0.7);
        }
        dr = null;
        place(i);
        draw(1);
      };
      listen('pointermove', mv);
      listen('pointerup', up);
      listen('pointercancel', up);
      e.onclick = (v: any) => {
        if (dr || !v.target.closest('[data-f]')) return;
        e.onclick = e.onpointerdown = null;
        unlisten('pointermove', mv);
        unlisten('pointerup', up);
        unlisten('pointercancel', up);
        ok(sc.s / m.all);
      };
      J.bot = {
        m,
        set: (P: any) => {
          pos = P;
          rot = P.map((p: any, i: any) => (p ? p.r : rot[i]));
          m.parts.forEach((_p: any, i: any) => {
            shape(i);
            place(i);
          });
          draw(1);
        },
      };
    });

  // ===== 広報 =====
  J.pr = (m: any, lv: any, q: any, l: any, keep: any) =>
    new Promise((ok: any) => {
      const C = GN.pr,
        e = pan(),
        on = new Set();
      l.forEach(([i]: any) => C.spread(m, on, i));
      let sel: any = null,
        left = m.k - l.length,
        busy = false;
      const rad = (p: any) => (p.star ? 23 : 15 + p.v * 1.1);
      let sv = `<svg viewBox="8 0 640 373" width="600" height="350"><defs><radialGradient id="cp_pg"><stop offset="0" stop-color="#2b3b6e"/><stop offset="1" stop-color="#121a3a"/></radialGradient><clipPath id="cp_cl"><circle r="20"/></clipPath></defs><rect x="8" width="640" height="373" rx="10" fill="url(#cp_pg)"/><g transform="translate(0 32)">${m.E.map(([a, b]: any) => `<path class="ln" data-a="${a}" data-b="${b}" d="M${m.P[a].x} ${m.P[a].y}L${m.P[b].x} ${m.P[b].y}"/>`).join('')}`;
      m.P.forEach((p: any, i: any) => {
        const r = rad(p);
        sv += `<g class="nd${p.star ? ' str8' : ''}" data-n="${i}" transform="translate(${p.x} ${p.y})"><circle r="30" fill="#0000"/><circle class="bg" r="${r + 3}"/><g transform="scale(${r / 20})" clip-path="url(#cp_cl)"><image href="${art(`f_${i % 12}`)}" x="-24" y="-20" width="48" height="48"/></g><g class="nn">${Array.from({ length: p.need }, (_: any, k: any) => `<circle cx="${(k - (p.need - 1) / 2) * 10}" cy="${r + 9}" r="4"/>`).join('')}</g><text y="${-r - 6}" class="fv">${p.star ? tt('comp.jobs.70') : ''}${p.v}</text></g>`;
      });
      sv += '</g></svg>';
      e.className = 'pr2';
      e.innerHTML = `<div class="jbd">${sv}</div>${side('pr', lv, m.k, tt('comp.jobs.71'))}<div class="load" style="font-size:12.5px;color:var(--dim);display:block">${tt('comp.jobs.72')}<br>${tt('comp.jobs.73')}</div>${once('pr')}<button class="c g fin8" data-f="1">${tt(left ? 'comp.jobs.74' : 'comp.jobs.88')}</button></div>`;
      e.hidden = false;
      const nd = (i: any) => e.querySelector(`[data-n="${i}"]`),
        draw = () => {
          $('#jn').textContent = left;
          rate(C.val(m, on), m.all, q);
          m.P.forEach((p: any, i: any) => {
            const g = nd(i),
              h = p.n.filter((j: any) => on.has(j)).length;
            g.classList.toggle('on', on.has(i));
            g.classList.toggle('sel', sel === i);
            g.querySelectorAll('.nn circle').forEach((c: any, k: any) => c.classList.toggle('f', k < h));
          });
          e.querySelectorAll('.ln').forEach((l: any) => {
            const a = +l.dataset.a,
              b = +l.dataset.b;
            l.classList.toggle('hi', sel === a || sel === b);
            l.classList.toggle('on', on.has(a) && on.has(b));
          });
          const t = $('#jt');
          if (sel != null) {
            const p = m.P[sel],
              h = p.n.filter((j: any) => on.has(j)).length;
            t.innerHTML = on.has(sel)
              ? `<p>${tt('comp.jobs.75')}</p>`
              : `<p>${tt('comp.jobs.81')} <b>${p.v}</b> ${tt('comp.jobs.82')}<br>${p.star ? tt('comp.jobs.76') : `${tt('comp.jobs.78')} <b>${p.need}</b> ${tt('comp.jobs.79', { v: h ? tt('comp.jobs.77', { h }) : '' })}`}</p>${!p.star && left ? `<button class="c g" data-g="1">${tt('comp.jobs.80')}</button>` : ''}`;
          } else t.innerHTML = left ? `<p>${tt('comp.jobs.85', { v: on.size ? tt('comp.jobs.83') : tt('comp.jobs.84') })}</p>` : `<p>${tt('comp.jobs.86')}</p>`;
        };
      const go = async (i: any) => {
        if (busy || on.has(i) || m.P[i].star || !left) {
          se('ng');
          return;
        }
        busy = true;
        keep([i]);
        left--;
        sel = null;
        const W = C.spread(m, on, i);
        on.forEach((x: any) => W.flat().includes(x) && on.delete(x));
        se('jingle', 0.4);
        let k = 0,
          sum = 0;
        for (const w of W) {
          for (const j of w) {
            on.add(j);
            sum += m.P[j].v;
            const p = m.P[j];
            nd(j).classList.add('hit');
            pop((p.x - 14) * 0.94, (p.y + 12) * 0.94, '+' + p.v, 's');
          }
          draw();
          WD.chime(Math.min(8, k + 1), 0.3);
          se('chip', 0.5);
          bump();
          k++;
          await U.sleep(480);
        }
        pop(240, 130, tt('comp.jobs.87', { length: W.flat().length }), 'b');
        se(W.length > 2 ? 'win' : 'ok', 0.6);
        await U.sleep(500);
        busy = false;
        draw();
        if (!left) e.querySelector('.fin8').textContent = tt('comp.jobs.88');
      };
      draw();
      e.onclick = (v: any) => {
        const b = v.target.closest('[data-n],[data-g],[data-f]');
        if (!b || busy) return;
        if (b.dataset.n) {
          sel = +b.dataset.n;
          se('tick', 0.5);
          draw();
        } else if (b.dataset.g) go(sel);
        else {
          e.onclick = null;
          ok(C.val(m, on) / m.all);
        }
      };
      J.bot = {
        m,
        go,
        get busy() {
          return busy;
        },
      };
    });

  // 1か月分の仕事。戻り値は達成率（0〜1）
  J.run = async (role: any, q: any, teach: any, _teachOnly: any) => {
    const k = J.key[role];
    WD.show = false;
    $('#act').hidden = true;
    AU.bgm('work', 0.42);
    U.clk(tt('comp.jobs.89'));
    const e = pan();
    e.className = 'wait';
    e.innerHTML = `<p>${tt('comp.jobs.90')}</p>`;
    e.hidden = false;
    await new Promise((r: any) => later(r, 40));
    const p0 = U.g.people[0],
      c0 = U.g.co;
    J.L = c0.lv[role] - 1;
    J.mult = RL.jobM(U.g, p0, role);
    J.vow = p0.vow && p0.vow.k === U.g.k - 1 && !p0.vow.b && !p0.vow.s ? p0.vow : null;
    const T = RL.tools(p0),
      hd = false;
    // 途中で閉じた仕事は、同じ盤の続きから。終えた後なら、その達成率のまま
    const io = U.io,
      at = io.state().at,
      jb: any = io.state().job ? structuredClone(io.state().job) : { d: role, l: [] },
      old = !!jb.m,
      send = () => compSegOf(io.state().at) === 'work' && io.send({ t: 'job', at, job: jb });
    let m = old ? GN.unpack(k, jb.m) : GN.get(k, q, J.L, T);
    // 約束の数字に、どうやっても届かない問題は出さない
    for (let i = 0; !old && i < 5 && J.vow && m.top * 100 < J.vow.n + 4; i++) {
      const z = GN.get(k, q, J.L, T);
      if (z.top > m.top) m = z;
    }
    if (hd) GN.hard(k, m);
    J.m = m;
    if (!old) {
      jb.m = GN.pack(m);
      send();
    }
    U.clk(tt('comp.jobs.93', { v: hd ? tt('comp.jobs.91') : '', v2: tt(`comp.ab.${role}`), v3: p0.ab[role] > 7 ? '◎' : p0.ab[role] > 5 ? '○' : '△', v4: T.length ? `${tt('comp.jobs.92')} ` + T.length : '' }));
    const p = jb.a ?? J[k](m, q, q, jb.l, (x: any) => {
      jb.l.push(x);
      send();
    });
    if (teach && jb.a == null) await J.how(role, teach === 'new' ? -q : q);
    const a = await p;
    if (jb.a == null) {
      jb.a = a;
      send();
    }
    J.bot = null;
    e.hidden = true;
    WD.show = false;
    const n = ri(a * RL.P.base * RL.P.sea[q] * J.mult),
      g = a > 0.74 ? 2 : a < 0.5 ? 0 : 1;
    se(g === 2 ? 'win' : g ? 'coin2' : 'over');
    if (!g) AU.tone(300, 90, 0.7, 0.2, 'sawtooth');
    const hp = U.g.people[0];
    await U.big(
      `<div class="rep"><img src="${U.pic(hp, g === 2 ? 'smirk' : g ? 'smile' : 'pale')}" alt=""><div><small>${tt('comp.jobs.99')}</small>${tt('comp.jobs.100')} <b>${ri(a * 100)}%</b><small>${tt('comp.jobs.101', { v: g === 2 ? tt('comp.jobs.94') : g ? tt('comp.jobs.95') : tt('comp.jobs.96'), n, v2: a < m.top - 0.004 ? tt('comp.jobs.97', { v: ri(m.top * 100) }) : tt('comp.jobs.98') })}</small>${J.vow ? `<small class="${ri(a * 100) >= J.vow.n ? 'vy9' : 'vn9'}">${tt(ri(a * 100) >= J.vow.n ? 'comp.vow.jok' : 'comp.vow.jng', { n: J.vow.n })}</small>` : ''}</div></div>`,
      3600,
    );
    WD.show = true;
    return a;
  };
}
