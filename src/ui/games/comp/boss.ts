import { lineText } from '../../../i18n/data';
import { getLang, monthWord, t as tt } from '../../../i18n/i18n';
import NEWS from '../../../locales/ja/comp_news_lines.json';
import { COMP_CONF } from '../../../matches/comp';
import * as RL from '../../../matches/comp_rule';
import { $, AU, BO, U, WD, art, later, listen, unlisten } from './ctx';

/** 社長の仕事：新聞を読んで、文を指でなぞってメモ（5個まで）→ 反対側の PC で、6分野に入れる額を決める → 30日が動く */
export function initBoss(): void {
  const { se, btn } = U,
    ri = Math.round;
  Object.assign(BO, { memo: [] });
  const COL = ['#e8a33d', '#5fb36a', '#5b9be0', '#d86aa0', '#9a7be6', '#3fb8b0'];
  /** 業種の絵（comp/i_<会社の段階>_<順番>）。まだ無い業種は字だけ */
  const ic = (w: any, i: number) => {
    const u = art(`i_${w.tier}_${i}`);
    return u ? `;--ic:url('${u}')` : '';
  };
  // 新聞の記事（分野ごとに、上がる・下がる・うわさ）
  const { n: N, when: T, talk: TALK } = NEWS as any;
  BO.SEC = NEWS.sec;
  // 英語は、文と文の間に空きを入れる
  const gap = getLang() === 'ja' ? '' : ' ';
  const used: any = {};
  BO.world = (tier: any) => {
    const S = BO.SEC[tier],
      { k, st, d, pk: peak, en } = RL.market(tier),
      pk = (_id: any, L: any) => {
        const o = L.filter((a: any) => !used[a[0]]),
          a: any = RL.pick(o.length ? o : L);
        used[a[0]] = 1;
        return a;
      };
    const A = S.map((s: any, i: any) => {
      const a: any = pk(s, k[i] > 0 ? N[s].u : k[i] < 0 ? N[s].d : N[s].x),
        t = lineText(RL.pick(T[st[i] / 10]) as string);
      return {
        s: i, // 分野（office.ts の新聞の出来事が、この番号で記事を探す）
        h: lineText(a[0]),
        b: [
          lineText(a[1]) + gap,
          lineText(a[2]).replace('{t}', t) +
            (peak[i]
              ? gap +
                RL.pick([tt('comp.boss.363'), tt('comp.boss.364'), tt('comp.boss.365')]).replace(
                  '{u}',
                  en[i] < 13 ? tt('comp.boss.366') : en[i] < 18 ? tt('comp.boss.367') : en[i] < 23 ? tt('comp.boss.368') : tt('comp.boss.369'),
                )
              : ''),
        ],
      };
    });
    for (let i = 0; i < 2; i++) {
      const a: any = pk('talk', TALK);
      A.push({ h: lineText(a[0]), b: [lineText(a[1]) + gap, lineText(a[2])] });
    }
    return { S: S.map((x: string) => lineText(x)), k, st, d, tier, peak, en, A: RL.shuf(A) };
  };
  const pan = (id: any) => {
    let e = $('#' + id);
    if (!e) {
      e = document.createElement('div');
      e.id = 'cp_' + id;
      $('#st').append(e);
    }
    e.hidden = false;
    return e;
  };
  // メモ：h＝記事の見出し（自動で付く）、t＝なぞった文、s＝自分で貼った分野（null＝まだ）
  const memo = (m: any, i: any, S: any, at = 'data-m') =>
    `<button class="memo${m.s == null ? '' : ' tg2'}" ${at}="${i}" ${m.s == null ? '' : `style="--c:${COL[m.s]}"`}><b>${S && m.s != null ? `<u>${gap ? S[m.s] : [...S[m.s]].map((c: string) => `<i>${c}</i>`).join('')}</u>` : ''}${m.h}</b><span>${m.t}</span></button>`;
  const memos = (del: any, t: any, extra = '', S?: any) =>
    `<div class="sid"><h3>${t}</h3>${Array.from({ length: 5 }, (_: any, i: any) => (BO.memo[i] ? memo(BO.memo[i], i, S, del ? 'data-del' : 'data-mm') : `<div class="memo e">${del ? tt('comp.boss.370', { v: i + 1 }) : ''}</div>`)).join('')}${extra}</div>`;
  /** メモ1つの文字数。手がかりの文（記事の2文目・いつまでの文）は、どれも1つに収まる（tests/comp.test.ts）。記事の全文は収まらない */
  const CUT = COMP_CONF.memo * (gap ? 3 : 1);
  /** メモは、どれも全文を見せる。5枚が枠に入るまで字を小さくする */
  const fit = (e: any) => {
    const s = e && (e.classList.contains('sid') ? e : e.querySelector('.sid'));
    if (!s) return;
    for (let f = 12.5; f >= 9.5; f -= 0.5) {
      s.style.setProperty('--mf', `${f}px`);
      const q = s.lastElementChild,
        end = q ? q.offsetTop + q.offsetHeight : 0;
      if (end <= s.clientHeight - (s.classList.contains('run') ? 9 : 6)) break;
    }
  };
  // なぞった所を、「、」「。」の区切りまで広げる（文の途中で切れたメモを作らない）
  const snap = (s: any, a: any, b: any) => {
    const e = (c: any) => tt('comp.boss.371').includes(c);
    while (a > 0 && !e(s[a - 1])) a--;
    while (b < s.length - 1 && !e(s[b])) b++;
    while (a < b && s[a] === ' ') a++;
    return [a, b];
  };

  // ===== 新聞 =====
  BO.news = (w: any, first: any) =>
    new Promise((done: any) => {
      const e = pan('nws');
      let pg = 0,
        s: any = null;
      AU.bgm('main', 0.3);
      $('#act').hidden = true;
      WD.show = false;
      const draw = () => {
        const L = w.A.slice(pg * 4, pg * 4 + 4),
          ch = (t: any, o: any) => [...t].map((c: any, i: any) => `<s data-c="${o + i}">${c}</s>`).join('');
        e.innerHTML = `<div class="ppr"><h1>${tt('comp.boss.376')}<small>${tt('comp.boss.377', { v: monthWord(RL.MON[U.g.k]!), v2: pg + 1 })}</small></h1>${L.map((a: any, i: any) => `<div class="art" data-a="${i}" style="left:${i % 2 ? 320 : 16}px;top:${i < 2 ? 38 : 194}px"><h4>${a.h}</h4><p>${ch(a.b[0], 0)}${ch(a.b[1], a.b[0].length)}</p></div>`).join('')}</div>${memos(1, tt('comp.boss.372'), `<div class="two2"><button class="c" data-pg="1">${pg ? tt('comp.boss.373') : tt('comp.boss.374')}</button><button class="c g" data-ok="1">${tt('comp.boss.375')}</button></div>`)}`;
        fit(e);
      };
      draw();
      const tele = () => {
        if (w.tv || !RL.has(U.g.people[0], 'tv') || BO.memo.length > 4) return;
        w.tv = 1;
        const i = RL.pick([0, 1, 2, 3, 4, 5].filter((x: any) => w.k[x])),
          t = tt('comp.boss.380', { v: w.S[i], v2: w.k[i] > 0 ? tt('comp.boss.378') : tt('comp.boss.379') });
        se('bell');
        U.modal(
          `<div class="tv"><small>${tt('comp.boss.382')}</small><b>${t}</b><p>${tt('comp.boss.383')}</p></div><div class="acts" style="margin-top:12px">${btn('ok', tt('comp.boss.381'), '', 1)}</div>`,
        ).then(() => {
          BO.memo.push({ h: tt('comp.boss.384'), t, s: i });
          se('paper');
          draw();
        });
      };
      if (first)
        U.modal(
          `<h2>${tt('comp.boss.386')}</h2><p style="font-size:17px;margin-bottom:10px">${tt('comp.boss.387')}</p><div class="how"><ol><li>${tt('comp.boss.388')}<b>${tt('comp.boss.389')}</b>${tt('comp.boss.390', { n: CUT })}</li><li>${tt('comp.boss.391')}<b>${tt('comp.boss.392')}</b>${tt('comp.boss.393')}<b>${tt('comp.boss.394')}</b>${tt('comp.boss.395')}</li><li>${tt('comp.boss.396')}<b>${tt('comp.boss.397')}</b>${tt('comp.boss.398')}<b>${tt('comp.boss.399')}</b>${tt('comp.boss.400')}</li></ol><div class="tipb"><b>${tt('comp.boss.401')}</b>${tt('comp.boss.402')}<b style="margin-top:6px">${tt('comp.boss.403')}</b>${tt('comp.boss.404')}</div></div><div class="acts" style="margin-top:12px">${btn('ok', tt('comp.boss.385'), '', 1)}</div>`,
        ).then(tele);
      else tele();
      const at = (v: any) => {
        const x = document.elementFromPoint(v.clientX, v.clientY),
          c = x && x.closest('s[data-c]');
        if (!c) return null;
        return { a: c.closest('.art') as HTMLElement, i: +(c as HTMLElement).dataset.c! };
      };
      /** メモになる文字数（終わりの「、」は落ちる） */
      const size = (T0: any, a: number, b: number) => b - a + 1 - (T0[b] === '、' ? 1 : 0);
      const mark = () => {
        e.querySelectorAll('s.m').forEach((x: any) => x.classList.remove('m', 'mx'));
        const t3 = e.querySelector('.sid h3');
        t3.className = '';
        t3.textContent = tt('comp.boss.372');
        if (!s) return;
        const T0 = [...s.a.querySelector('p').textContent],
          [a, b] = snap(T0, Math.min(s.i, s.j), Math.max(s.i, s.j)),
          n = CUT - size(T0, a, b),
          back = s.j < s.i;
        // 長すぎる分は赤くする（なぞり始めた側から数える）
        s.a.querySelectorAll('s').forEach((x: any, i: any) => {
          if (i < a || i > b) return;
          x.classList.add('m');
          if (n < 0 && (back ? i < a - n : i > b + n)) x.classList.add('mx');
        });
        t3.className = n < 0 ? 'ov' : 'cn';
        t3.textContent = n < 0 ? tt('comp.memo.over', { n: -n }) : tt('comp.memo.left', { n });
      };
      e.onpointerdown = (v: any) => {
        const p = at(v);
        if (p) {
          s = { a: p.a, i: p.i, j: p.i, id: v.pointerId };
          se('pen', 0.3);
          mark();
        }
      };
      const mv = (v: any) => {
          if (!s || v.pointerId !== s.id) return;
          const p = at(v);
          if (p && p.a === s.a && p.i !== s.j) {
            s.j = p.i;
            mark();
          }
        },
        up = (v: any) => {
          if (!s || v.pointerId !== s.id) return;
          const T0 = [...s.a.querySelector('p').textContent],
            [a, b] = snap(T0, Math.min(s.i, s.j), Math.max(s.i, s.j)),
            t = T0.slice(a, b + 1)
              .join('')
              .replace(/、$/, '')
              .trim(),
            h = s.a.querySelector('h4').textContent,
            few = Math.abs(s.i - s.j) < 2;
          s = null;
          if (!few && size(T0, a, b) > CUT) {
            se('ng');
            U.toast(tt('comp.memo.cut', { n: CUT }), 2200);
            mark();
            return;
          }
          if (few || BO.memo.some((m: any) => m.t === t && m.h === h)) {
            mark();
            return;
          }
          if (BO.memo.length > 4) {
            se('ng');
            e.querySelector('.sid').classList.add('sh');
            U.toast(tt('comp.boss.405'));
            later(() => {
              const q = e.querySelector('.sid');
              q && q.classList.remove('sh');
              mark();
            }, 450);
            return;
          }
          BO.memo.push({ h, t, s: null });
          se('paper');
          WD.chime(BO.memo.length);
          draw();
        };
      listen('pointermove', mv);
      listen('pointerup', up);
      listen('pointercancel', up);
      e.onclick = (v: any) => {
        const b = v.target.closest('[data-del],[data-pg],[data-ok]');
        if (!b) return;
        const d = b.dataset;
        if (d.del) {
          BO.memo.splice(+d.del, 1);
          se('flip', 0.6);
          draw();
        } else if (d.pg) {
          pg = 1 - pg;
          se('flip');
          draw();
        } else {
          se('paper');
          unlisten('pointermove', mv);
          unlisten('pointerup', up);
          unlisten('pointercancel', up);
          e.onclick = e.onpointerdown = null;
          e.hidden = true;
          WD.show = true;
          done();
        }
      };
    });

  // ===== PC の投資：額を決める =====
  /** 主人公が社長として約束した、今月の利益 */
  const vowOf = () => {
    const p = U.g.people[0];
    return p.vow && p.vow.b && p.vow.k === U.g.k - 1 && p.role === 'pres' ? (p.vow as RL.CompVow) : null;
  };
  BO.pc = async (w: any, F: any, cash: any = F) => {
    const v = await put(w, F);
    return run(w, F, cash, v);
  };
  const put = (w: any, F: any) =>
    new Promise((done: any) => {
      const e = pan('pc'),
        v = w.S.map(() => 0),
        one = RL.one(F);
      let pm: any = null,
        sel = 0,
        h = 0,
        t = 0,
        acc = 0;
      AU.bgm('inv', 0.38);
      $('#act').hidden = true;
      WD.show = false;
      const left = () => F - v.reduce((a: any, b: any) => a + b, 0);
      e.className = 'put';
      e.innerHTML = `<div class="pbar"><small>${tt('comp.boss.406')}</small><b>${F}</b><small>${tt('comp.boss.407')}</small><b id="cp_pl"></b><i><u></u></i><small id="cp_ph"></small>${vowOf() ? `<small class="vt9">${tt('comp.vow.inv', { n: vowOf()!.n, g: Math.ceil((F * vowOf()!.n) / 100) })}</small>` : ''}</div><div class="pcs">${w.S.map((s: any, i: any) => `<button data-s="${i}" style="--c:${COL[i]}${ic(w, i)}"><span>${s}</span><b></b><i></i><em></em></button>`).join('')}</div><div class="stp"><div class="sn"><small>${tt('comp.boss.408', { one })}</small><span id="cp_ps"></span></div><button data-h="-1">${tt('comp.boss.409')}</button><b id="cp_pv"></b><button data-h="1">▲</button><div class="sq"><button class="c" data-q="all">${tt('comp.boss.410')}</button><button class="c" data-q="zero">${tt('comp.boss.411')}</button></div></div><div id="cp_pms"></div>`;
      const side = () => {
        $('#pms').innerHTML = memos(0, pm == null ? tt('comp.boss.412') : tt('comp.boss.413'), `<button class="c g" data-ok="1">${tt('comp.boss.414')}</button>`, w.S);
        fit($('#pms'));
        if (pm != null) $('#pms').querySelector(`[data-mm="${pm}"]`).classList.add('on');
        e.classList.toggle('tagm', pm != null);
        $('#ph').textContent = pm == null ? '' : tt('comp.boss.415');
        e.querySelectorAll('.pcs em').forEach((x: any, i: any) => {
          const n = BO.memo.filter((m: any) => m.s === i).length;
          x.innerHTML = '<s></s>'.repeat(n);
        });
      };
      const draw = () => {
        $('#pl').textContent = left();
        e.querySelector('.pbar u').style.width = (left() / F) * 100 + '%';
        e.querySelectorAll('.pcs button').forEach((b: any, i: any) => {
          b.classList.toggle('on', i === sel);
          b.classList.toggle('z', !v[i]);
          b.children[1].textContent = v[i];
          b.children[2].style.width = (v[i] / one) * 100 + '%';
        });
        $('#ps').textContent = w.S[sel];
        $('#ps').style.color = COL[sel];
        $('#pv').textContent = v[sel];
      };
      const add = (n: any) => {
        const o = v[sel];
        v[sel] = Math.max(0, Math.min(one, v[sel] + left(), v[sel] + n));
        if (v[sel] !== o) {
          AU.tone(300 + (v[sel] / F) * 600, 310 + (v[sel] / F) * 600, 0.05, 0.1, 'triangle');
          draw();
        } else if (n) h = 0;
      };
      e.onpointerdown = (x: any) => {
        const b = x.target.closest('[data-h]');
        if (b) {
          x.preventDefault();
          h = +b.dataset.h;
          t = acc = 0;
          if (h > 0 && (!left() || v[sel] >= one)) {
            se('ng');
            U.toast(left() ? tt('comp.boss.416', { one }) : tt('comp.boss.417'), 1200);
          }
          add(h);
        }
      };
      e.oncontextmenu = (x: any) => x.preventDefault();
      const off = () => {
        h = 0;
      };
      listen('pointerup', off);
      listen('pointercancel', off);
      let dead = 0;
      U.loop((d: any) => {
        if (dead) return false;
        if (!h) return;
        t += d;
        if (t < 0.3) return;
        acc += (d * Math.min(70, 8 + (t - 0.3) * 34) * one) / 45;
        const n = acc | 0;
        if (n) {
          acc -= n;
          add(h * n);
        }
      });
      e.onclick = async (x: any) => {
        const b = x.target.closest('button');
        if (!b) return;
        const d = b.dataset;
        if (d.mm) {
          const m = BO.memo[+d.mm];
          if (pm === +d.mm) {
            m.s = null;
            pm = null;
          } else pm = +d.mm;
          se('flip', 0.6);
          side();
        } else if (d.s) {
          sel = +d.s;
          if (pm != null) {
            BO.memo[pm].s = sel;
            pm = null;
            se('paper');
            WD.chime(3);
            side();
          } else se('sel');
          draw();
        } else if (d.q) {
          se('latch', 0.7);
          v[sel] = d.q === 'all' ? Math.min(one, v[sel] + left()) : 0;
          draw();
        } else if (d.ok) {
          if (left() === F) {
            const q = await U.modal2(tt('comp.boss.418'), tt('comp.boss.419'), tt('comp.boss.420'));
            if (!q) return;
          }
          dead = 1;
          unlisten('pointerup', off);
          unlisten('pointercancel', off);
          e.onclick = e.onpointerdown = null;
          se('vote');
          done(v);
        }
      };
      side();
      draw();
      BO.bot = {
        put: (a: any) => {
          a.forEach((x: any, i: any) => {
            v[i] = Math.min(one, x);
          });
          draw();
        },
        w,
        F,
      };
    });
  // ===== 30日を動かす：6つのチャートと、会社の資産 =====
  const run = (w: any, F: any, cash: any, amt: any) =>
    new Promise((done: any) => {
      const e = pan('pc'),
        SPD = 0.55,
        now = amt.slice(),
        out = w.S.map(() => -1),
        H = w.S.map(() => [1]),
        fx = w.S.map(() => null);
      /* fx＝確定した日と、その時の値 */ let day = 0,
        end = 0,
        go = 0;
      const run1 = amt.slice(); // 確定した後も、そのまま持っていた時の値動き
      const used = amt.reduce((a: any, b: any) => a + b, 0),
        lv = w.S.map(() => 1),
        dep = w.S.map(() => 0);
      let free = F - used;
      const need = (i: any, m: any) => Math.max(1, Math.ceil(now[i] * (m - 1) - dep[i]));
      e.className = 'run';
      $('#mc').querySelector('b').textContent = cash;
      e.innerHTML = `<div class="rtop"><small>${tt('comp.boss.426')}</small><b id="cp_ra">${cash}</b><span id="cp_rd"></span><div class="rday"><i></i><span>${tt('comp.boss.427')}</span><span>${tt('comp.boss.428')}</span><span>${tt('comp.boss.429')}</span></div><small id="cp_rp"></small></div><div class="rgs">${w.S.map((s: any, i: any) => `<div class="rg${amt[i] ? '' : ' no'}" data-s="${i}" style="--c:${COL[i]}${ic(w, i)}"><canvas width="406" height="284"></canvas><h4>${s}<small>${amt[i] ? `${tt('comp.boss.421')} ` + amt[i] : tt('comp.boss.422')}</small></h4><b></b>${amt[i] ? `<div class="lv"><button data-m="2">${tt('comp.boss.423')}<small></small></button><button data-m="3">${tt('comp.boss.424')}<small></small></button><button data-m="0">${tt('comp.boss.399')}</button></div>` : ''}</div>`).join('')}</div><div class="sid run">${BO.memo.map((m: any, i: any) => memo(m, i, w.S)).join('') || `<p>${tt('comp.boss.425')}</p>`}</div>`;
      fit(e);
      const G = [...e.querySelectorAll('.rg')],
        cx = G.map((g: any) => g.querySelector('canvas').getContext('2d')),
        idx = w.S.map(() => 1);
      const draw = () => {
        let sum = 0;
        w.S.forEach((_: any, i: any) => {
          const c = cx[i],
            h = H[i],
            L = h.concat(!amt[i] ? idx[i] : run1[i] / amt[i]),
            a = Math.min(0.7, ...L),
            b = Math.max(1.3, ...L),
            X = (d: any) => 8 + (d / 30) * 390,
            B0 = amt[i] && out[i] < 0 && !end ? 178 : 262,
            Y = (q: any) => B0 - ((q - a) / (b - a)) * (B0 - 66);
          c.clearRect(0, 0, 406, 284);
          c.strokeStyle = '#ffffff30';
          c.lineWidth = 2;
          c.setLineDash([7, 7]);
          c.beginPath();
          c.moveTo(0, Y(1));
          c.lineTo(406, Y(1));
          c.stroke();
          c.setLineDash([]);
          const P = L.map((q: any, k: any) => [X(k < h.length ? k : day), Y(q)]),
            up = (fx[i] ? fx[i][1] : L.at(-1)) >= 1;
          c.beginPath();
          P.forEach((p: any, k: any) => (k ? c.lineTo(...p) : c.moveTo(...p)));
          c.strokeStyle = amt[i] ? (up ? '#5fb4ff' : '#ff6f7d') : '#68739a';
          c.lineWidth = amt[i] ? 6 : 4;
          c.lineJoin = c.lineCap = 'round';
          c.stroke();
          if (fx[i]) {
            const X0 = X(fx[i][0]),
              Y0 = Y(fx[i][1]),
              P2 = P.filter((p: any) => p[0] >= X0 - 0.1);
            c.beginPath();
            c.moveTo(X0, Y0);
            P2.forEach((p: any) => c.lineTo(...p));
            c.strokeStyle = '#0a1230';
            c.lineWidth = 9;
            c.stroke();
            c.strokeStyle = '#7f8ab8';
            c.lineWidth = 4;
            c.setLineDash([9, 7]);
            c.stroke();
            c.setLineDash([]);
            c.strokeStyle = '#ffe27a';
            c.lineWidth = 3;
            c.beginPath();
            c.moveTo(X0, 60);
            c.lineTo(X0, 262);
            c.stroke();
            c.fillStyle = '#ffe27a';
            c.beginPath();
            c.arc(X0, Y0, 10, 0, 7);
            c.fill();
          }
          if (amt[i] && !fx[i]) {
            c.lineTo(P.at(-1)[0], Y(1));
            c.lineTo(P[0][0], Y(1));
            c.fillStyle = up ? '#5fb4ff30' : '#ff6f7d30';
            c.fill();
          }
          const z = P.at(-1);
          c.fillStyle = '#fff';
          c.beginPath();
          c.arc(z[0], z[1], amt[i] ? 8 : 5, 0, 7);
          c.fill();
          const d = ri(now[i] - amt[i]),
            q = G[i].querySelector('b');
          if (amt[i]) {
            q.textContent = d > 0 ? tt('comp.boss.430') + d : d < 0 ? '−' + -d : '±0';
            q.className = d > 0 ? 'up' : d < 0 ? 'dn2' : '';
          } else q.textContent = '';
          sum += now[i] - amt[i];
        });
        const n = ri(sum);
        $('#ra').textContent = cash + n;
        $('#mc b').textContent = cash + n;
        $('#rd').innerHTML = U.dl(n, '');
        e.querySelector('.rday i').style.width = (day / 30) * 100 + '%';
        $('#rp').innerHTML = `${tt('comp.boss.431')} <b>${free}</b>`;
        w.S.forEach((_: any, i: any) => {
          if (!amt[i] || out[i] >= 0) return;
          const B = G[i].querySelectorAll('.lv button');
          [2, 3].forEach((m: any, k: any) => {
            const q = need(i, m),
              on = lv[i] >= m;
            B[k].disabled = !on && q > free;
            B[k].classList.toggle('on', lv[i] === m);
            B[k].style.display = lv[i] === 3 && m === 2 ? 'none' : '';
            B[k].lastChild.textContent = on ? '' : tt('comp.boss.432', { q });
          });
          const p = now[i] >= amt[i];
          B[2].textContent = p ? tt('comp.boss.399') : tt('comp.boss.433');
          B[2].classList.toggle('pf8', now[i] > amt[i] * 1.04);
        });
        return n;
      };
      const close = (i: any, t: any) => {
        out[i] = day;
        fx[i] = [day, now[i] / amt[i]];
        run1[i] = now[i];
        free += dep[i];
        dep[i] = 0;
        G[i].classList.add('out');
        G[i].querySelector('.lv').innerHTML = `<em>${t}</em>`;
      };
      const take = (i: any) => {
        if (!go || end || out[i] >= 0 || !amt[i]) return;
        const p = now[i] >= amt[i];
        se(p ? 'coin2' : 'latch');
        close(i, `${p ? tt('comp.boss.434') : tt('comp.boss.435')}${Math.abs(ri(now[i] - amt[i]))}`);
        draw();
      };
      const lever = (i: any, m: any) => {
        if (!go || end || out[i] >= 0 || !amt[i] || lv[i] >= m) return;
        const q = need(i, m);
        if (q > free) {
          se('ng');
          return;
        }
        free -= q;
        dep[i] += q;
        lv[i] = m;
        se('warn', 0.7);
        WD.chime(m * 2);
        G[i].classList.remove('hit');
        void G[i].offsetWidth;
        G[i].classList.add('hit', 'x' + m);
        G[i].querySelector('h4').insertAdjacentHTML('afterbegin', '');
        G[i].dataset.x = m + tt('comp.boss.436');
        draw();
      };
      e.onpointerdown = (x: any) => {
        const q = x.target.closest('.lv button');
        if (!q) return;
        const i = +q.closest('.rg').dataset.s;
        if (+q.dataset.m) lever(i, +q.dataset.m);
        else take(i);
      };
      draw();
      AU.bgm('inv', 0.5);
      se('bell', 0.7);
      BO.bot = {
        take,
        lever,
        w,
        get free() {
          return free;
        },
        get day() {
          return day;
        },
      };
      U.sleep(900).then(() => {
        go = 1;
      });
      U.loop((dt: any) => {
        if (end) return false;
        if (!go || U.paused) return;
        let u = dt / SPD;
        while (u > 0 && day < 30) {
          const k = Math.floor(day + 1e-6),
            s = Math.min(u, k + 1 - day);
          w.S.forEach((_: any, i: any) => {
            idx[i] *= Math.pow(1 + w.d[i][k] / 100, s);
            run1[i] *= Math.pow(Math.max(0.2, 1 + (w.d[i][k] * lv[i]) / 100), s);
            if (out[i] >= 0) return;
            now[i] *= Math.pow(Math.max(0.2, 1 + (w.d[i][k] * lv[i]) / 100), s);
          });
          day += s;
          u -= s;
          w.S.forEach((_: any, i: any) => {
            if (amt[i] && out[i] < 0 && now[i] < amt[i] * 0.08) {
              now[i] = 0;
              se('over', 0.6);
              close(i, tt('comp.boss.437'));
            }
          });
          if (day >= k + 1 - 1e-6) {
            day = k + 1;
            w.S.forEach((_: any, i: any) => H[i].push(amt[i] ? run1[i] / amt[i] : idx[i]));
            let up = 0;
            w.S.forEach((_: any, i: any) => {
              if (out[i] < 0) up += now[i] * lv[i] * w.d[i][k];
              if (out[i] < 0 && amt[i] && Math.abs(w.d[i][k] * lv[i]) > 6.5) {
                const g = G[i];
                g.classList.remove('hit', 'bad');
                void g.offsetWidth;
                g.classList.add(w.d[i][k] > 0 ? 'hit' : 'bad');
              }
            });
            if (used) AU.tone(up > 0 ? 560 : 230, up > 0 ? 700 : 190, 0.08, 0.12, 'triangle');
            if (day === 10 || day === 20) se('tick');
          }
        }
        const n = draw();
        if (day >= 30) {
          end = 1;
          e.onpointerdown = null;
          fin(n);
          return false;
        }
      });
      async function fin(n: any) {
        const r = n / F,
          g = r > 0.2 ? 2 : r < -0.08 ? 0 : 1,
          p = U.g.people[0];
        await U.sleep(900);
        se(g === 2 ? 'win' : g ? 'coin2' : 'over');
        if (!g) AU.tone(300, 90, 0.7, 0.2, 'sawtooth');
        const row = w.S.map(
          (s: any, i: any) =>
            `<span style="white-space:nowrap"><span style="color:${COL[i]}">${s}</span>${w.k[i] > 0 ? `<i class="up">${tt('comp.boss.439')}</i><small>${[tt('comp.boss.427'), tt('comp.boss.428'), tt('comp.boss.429')][w.st[i] / 10]}${w.peak[i] ? tt('comp.boss.438', { v: w.en[i] }) : ''}</small>` : w.k[i] < 0 ? `<i class="dn2">${tt('comp.boss.409')}</i><small>${[tt('comp.boss.427'), tt('comp.boss.428'), tt('comp.boss.429')][w.st[i] / 10]}</small>` : `<small>${tt('comp.boss.440')}</small>`}</span>`,
        ).join(`${tt('comp.boss.441')} `);
        await U.big(
          `<div class="rep"><img src="${U.pic(p, g === 2 ? 'smirk' : g ? 'normal' : 'pale')}" alt=""><div><small>${tt('comp.boss.426')}</small>${cash} → <b>${cash + n}</b> ${U.dl(n)}<small>${!used ? tt('comp.boss.442') : g === 2 ? tt('comp.boss.443') : g ? (n > 0 ? tt('comp.boss.444') : tt('comp.boss.445')) : tt('comp.boss.446')}</small><p class="ans">${tt('comp.boss.447')}<br>${row}</p></div></div>`,
          7000,
        );
        e.hidden = true;
        WD.show = true;
        done(r);
      }
    });
}
