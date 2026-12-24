/** 決勝の競技「直感の早解き勝負」の画面（docs/fin.md）。上がレールと王冠、下が問題。先に正解した方へ、鎖が王冠を引く */
import { Sound, type SeName } from '../../audio/audio';
import { t } from '../../i18n/i18n';
import { RUSH_MAX, RUSH_RAIL, RUSH_SEC, type RushMove, type RushView } from '../../matches/fin_rush';
import { GEAR_BOX, gearR, gearSpin, rushSolve, type Blocks, type Gears, type Pt, type Puzzle, type RushAnswer, type Shard, type Stroke } from '../../matches/fin_rush_puzzle';
import { clear, clockPaused, h } from '../dom';
import { art, at, boxPoint, btn, burst, flash, img, pic, setPic, shake, type Host, type Part, type Seq } from './fin_kit';

export const RUSH_BG = { src: 'bg_rail', x: -5, y: -135, w: 1490 };
const RAIL_Y = 150, STEP = 94, crownX = (pos: number) => 740 + pos * STEP;
const NS = 'http://www.w3.org/2000/svg';

/** 1 問ぶんの盤。answer は指で答えた時、show は答え合わせの動き */
interface Board { el: HTMLElement; lock(): void; show(q: Seq, a: RushAnswer | null, ok: boolean): Promise<void> }
type Done = (a: RushAnswer) => void;

const picked: Record<string, HTMLImageElement> = {};
const load = (n: string): Promise<HTMLImageElement> => {
  const i = (picked[n] ??= Object.assign(new Image(), { src: art(n) }));
  return i.complete && i.naturalWidth ? Promise.resolve(i) : new Promise((r) => { i.addEventListener('load', () => r(i), { once: true }); i.addEventListener('error', () => r(i), { once: true }); });
};

// ---- 積み木 ----
const CUBE = ['cube_a', 'cube_b', 'cube_c'];
const boxId = (b: Blocks['box']) => ['333', '433', '443', '444'].indexOf(b.join(''));
function blocksBoard(p: Blocks, done: Done): Board {
  const e = Math.min(64, 372 / ((p.box[0] + p.box[1]) / 2 + p.box[2] + 0.35)), W = 620, H = 392, dpr = 2;
  const cv = h('canvas', { class: 'ru-canvas', width: W * dpr, height: H * dpr, style: at(150, 0, W, H) }) as HTMLCanvasElement, g = cv.getContext('2d')!;
  const cx = W / 2 - ((p.box[0] - p.box[1]) * e * 0.866) / 2, cy = H - 14 - (p.box[0] + p.box[1]) * e * 0.5;
  const c = (x: number, y: number, z: number): [number, number] => [cx + (x - y) * e * 0.866, cy + (x + y + 1) * e * 0.5 - (z + 0.5) * e];
  let imgs: HTMLImageElement[] = [], fb: HTMLImageElement | null = null, ff: HTMLImageElement | null = null;
  /** extra：足した立方体の数（答え合わせで、奥から順に積む） */
  const gaps: [number, number, number][] = [];
  for (let z = 0; z < p.box[2]; z++) for (let x = 0; x < p.box[0]; x++) for (let y = 0; y < p.box[1]; y++) if (z >= p.h[x][y]) gaps.push([x, y, z]);
  const draw = (extra = 0, lift = 0) => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const add = new Set(gaps.slice(0, extra).map((q) => q.join())), last = gaps[extra - 1]?.join();
    const fr = (i: HTMLImageElement | null) => { if (!i?.naturalWidth) return; const k = e / 80, [x, y] = [cx + (p.box[0] - p.box[1]) * e * 0.433, cy + (p.box[0] + p.box[1]) * e * 0.25 - p.box[2] * e * 0.5]; g.drawImage(i, x - (i.naturalWidth * k) / 2, y - (i.naturalHeight * k) / 2, i.naturalWidth * k, i.naturalHeight * k); };
    fr(fb);
    for (let s = 0; s <= p.box[0] + p.box[1] - 2; s++) for (let x = 0; x < p.box[0]; x++) { const y = s - x; if (y < 0 || y >= p.box[1]) continue; for (let z = 0; z < p.box[2]; z++) {
      const key = `${x},${y},${z}`, own = z < p.h[x][y], plus = add.has(key);
      if (!own && !plus) continue;
      const [a, b] = c(x, y, z), d = (256 * e) / 100, i = imgs[(x * 5 + y * 3 + z * 7) % 3];
      if (!i) continue;
      g.save();
      if (plus) { g.globalAlpha = key === last && lift ? 1 - lift : 1; g.filter = 'sepia(1) saturate(2.6) brightness(1.02)'; }
      g.drawImage(i, a - d / 2, b - d / 2 - (key === last ? lift * 60 : 0), d, d);
      g.restore();
    } }
    fr(ff);
  };
  void Promise.all([...CUBE, `box${boxId(p.box)}_back`, `box${boxId(p.box)}_front`].map(load)).then((r) => { imgs = r.slice(0, 3); fb = r[3]; ff = r[4]; draw(); });
  const bs = p.choices.map((n, i) => btn(String(n), () => done(i), { cls: 'ru-num', attr: { 'data-a': String(i) } }));
  const count = h('div', { class: 'ru-count' });
  const el = h('div', { class: 'ru-board blocks' }, cv, h('div', { class: 'ru-nums' }, bs), count);
  return {
    el, lock: () => bs.forEach((b) => { b.disabled = true; }),
    async show(q, a, ok) {
      const ans = rushSolve(p) as number;
      if (typeof a === 'number') bs[a].classList.add(ok ? 'ok' : 'ng');
      await q.wait(250);
      // 足りない分を 1 つずつ積んで数える
      const ms = Math.max(34, Math.min(110, 1300 / gaps.length));
      for (let n = 1; n <= gaps.length; n++) { draw(n); count.textContent = String(n); if (n % 2 || gaps.length < 10) q.se('finDrop2', 0.5); await q.wait(ms); }
      bs[ans].classList.add('ok');
    },
  };
}

// ---- 一筆 ----
function strokeBoard(p: Stroke, done: Done, host: Host): Board {
  const S = p.w === 5 ? 98 : p.h === 3 ? 122 : 98, W = p.w * S, ox = (1080 - W) / 2, oy = (392 - p.h * S) / 2;
  const mid = (c: number): Pt => [ox + (c % p.w) * S + S / 2, oy + Math.floor(c / p.w) * S + S / 2];
  const tiles = new Map<number, HTMLElement>();
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ru-trace'); svg.setAttribute('viewBox', '0 0 1080 392');
  const under = document.createElementNS(NS, 'polyline'), line = document.createElementNS(NS, 'polyline');
  under.setAttribute('class', 'under'); svg.append(under, line);
  const el = h('div', { class: 'ru-board stroke' });
  for (let c = 0; c < p.w * p.h; c++) {
    const on = p.on.includes(c), [x, y] = mid(c), e = h('div', { class: `ru-tile${on ? '' : ' none'}`, style: at(x - S / 2 + 2, y - S / 2 + 2, S - 4, S - 4), 'data-c': String(c) }, img(on ? (c === p.start ? 'tile_start' : 'tile_off') : 'tile_none'), on ? img('tile_on', 'lit') : null);
    tiles.set(c, e); el.append(e);
  }
  const head = h('div', { class: 'ru-head' }), left = h('div', { class: 'ru-count small' });
  el.append(svg, head, left);
  let path = [p.start], held = false, locked = false;
  const next = (a: number, b: number) => (Math.abs(a - b) === p.w || (Math.abs(a - b) === 1 && Math.floor(a / p.w) === Math.floor(b / p.w)));
  const paint = (pp = path) => {
    const s = pp.map((c) => mid(c).join(',')).join(' ');
    line.setAttribute('points', s); under.setAttribute('points', s);
    tiles.forEach((e, c) => e.classList.toggle('on', pp.includes(c)));
    const [x, y] = mid(pp[pp.length - 1]); head.style.left = `${x}px`; head.style.top = `${y}px`;
    left.textContent = t('fin.rush.rest', { n: p.on.length - pp.length });
  };
  const step = (c: number) => {
    if (locked || !p.on.includes(c)) return;
    const i = path.indexOf(c), last = path[path.length - 1];
    if (i >= 0) { if (i === path.length - 1) return; path = path.slice(0, i + 1); Sound.se('tick'); paint(); return; }
    if (!next(last, c)) return;
    path.push(c); Sound.se('latch', { volume: 0.7 }); paint();
    if (path.length === p.on.length) done([...path]);
  };
  const cell = (e: PointerEvent): number | null => {
    const [bx, by] = boxPoint(host.box, e), x = bx - 200 - ox, y = by - 306 - oy, i = Math.floor(x / S), j = Math.floor(y / S);
    return i >= 0 && j >= 0 && i < p.w && j < p.h ? j * p.w + i : null;
  };
  el.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('button')) return; held = true; el.setPointerCapture(e.pointerId); const c = cell(e); if (c !== null) step(c); });
  el.addEventListener('pointermove', (e) => {
    if (!held) return;
    // 速くなぞってもマスを飛ばさないように、間も拾う
    const c = cell(e); if (c === null) return;
    const last = path[path.length - 1], [lx, ly] = [last % p.w, Math.floor(last / p.w)], [cx, cy] = [c % p.w, Math.floor(c / p.w)];
    if (cx === lx || cy === ly) { const dx = Math.sign(cx - lx), dy = Math.sign(cy - ly); if (path.includes(c)) step(c); else for (let x = lx + dx, y = ly + dy, n = 0; n < 5 && (x !== cx + dx || y !== cy + dy); x += dx, y += dy, n++) step(y * p.w + x); }
  });
  const up = () => { held = false; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  const re = btn(t('fin.rush.again'), () => { if (locked) return; path = [p.start]; Sound.se('cardSlide'); paint(); }, { kind: 'navy', cls: 'ru-again' });
  el.append(re);
  paint();
  return {
    el, lock: () => { locked = true; re.disabled = true; },
    async show(q, a, ok) {
      const ans = (ok && Array.isArray(a) ? a : rushSolve(p)) as number[];
      if (ok && Array.isArray(a) && path.length === a.length) { el.classList.add('full'); await q.wait(600); return; }
      path = [p.start]; paint();
      const ms = Math.min(90, 1300 / ans.length);
      for (let i = 1; i <= ans.length; i++) { paint(ans.slice(0, i)); if (i % 2) q.se('latch', 0.5); await q.wait(ms); }
      el.classList.add('full');
      await q.wait(250);
    },
  };
}

// ---- かけら ----
function shardBoard(p: Shard, done: Done): Board {
  const S = 384, X = 60, Y = 4, dpr = 2, k = S;
  const cv = h('canvas', { class: 'ru-canvas', width: S * dpr, height: S * dpr, style: at(X, Y, S, S) }) as HTMLCanvasElement;
  const poly = (g: CanvasRenderingContext2D, q: Pt[]) => { g.beginPath(); q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const base = (im: HTMLImageElement) => {
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, S, S); g.drawImage(im, 0, 0, S, S);
    const q = p.hole.map(([x, y]): Pt => [x * k, y * k]);
    g.save(); poly(g, q); g.fillStyle = '#07080d'; g.fill(); g.clip();
    // くぼみ：上と左のふちに影
    g.lineWidth = 16; g.strokeStyle = 'rgba(0,0,0,.85)'; g.shadowColor = '#000'; g.shadowBlur = 12; g.shadowOffsetX = 5; g.shadowOffsetY = 7; poly(g, q); g.stroke(); g.restore();
    poly(g, q); g.lineWidth = 3; g.strokeStyle = '#f0c56a'; g.stroke();
  };
  const cells: HTMLElement[] = [], arts: HTMLCanvasElement[] = [], cen: Pt[] = [];
  p.pieces.forEach((pc, i) => {
    const mx = pc.poly.reduce((s, a) => s + a[0], 0) / pc.poly.length, my = pc.poly.reduce((s, a) => s + a[1], 0) / pc.poly.length;
    const c = h('canvas', { width: 230 * dpr, height: 230 * dpr }) as HTMLCanvasElement;
    c.style.transform = `translate(-50%,-50%) rotate(${pc.rot}deg)`;
    arts.push(c); cen.push([mx, my]);
    cells.push(h('button', { type: 'button', class: 'ru-shard', 'data-a': String(i), style: at(520 + (i % 2) * 250, 2 + (i >> 1) * 198, 236, 190), onclick: () => done(i) }, c));
  });
  void load(`crest_${p.crest}`).then((im) => {
    base(im);
    p.pieces.forEach((pc, i) => {
      const g = arts[i].getContext('2d')!, [mx, my] = cen[i], q = pc.poly.map(([x, y]): Pt => [115 + (x - mx) * k, 115 + (y - my) * k]);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const area = (dx: number, dy: number) => q.map(([x, y]): Pt => [x + dx, y + dy]);
      // 厚み
      for (let d = 7; d > 0; d--) { poly(g, area(0, d)); g.fillStyle = d > 5 ? '#3a2408' : '#8a5f1c'; g.fill(); }
      g.save(); poly(g, q); g.clip();
      // 欠けた所の絵を当てる（裏返しの物は、絵も裏返す）
      const hx = p.hole.reduce((s, a) => s + a[0], 0) / p.hole.length, hy = p.hole.reduce((s, a) => s + a[1], 0) / p.hole.length;
      if (pc.flip) { g.translate(115, 0); g.scale(-1, 1); g.translate(-115, 0); }
      g.drawImage(im, 115 - (pc.flip ? hx : mx) * k, 115 - hy * k, S, S);
      g.restore();
      poly(g, q); g.lineWidth = 3; g.strokeStyle = '#ffe2a0'; g.stroke();
    });
  });
  const el = h('div', { class: 'ru-board shard' }, h('div', { class: 'ru-frame', style: at(X - 10, Y - 6, S + 20, S + 12) }), cv, ...cells);
  return {
    el, lock: () => cells.forEach((c) => { (c as HTMLButtonElement).disabled = true; }),
    async show(q, a, ok) {
      const ans = rushSolve(p) as number, i = ok ? ans : typeof a === 'number' ? a : ans;
      const fly = async (n: number) => {
        const c = arts[n], cell = cells[n], [mx, my] = p.hole.reduce((s, v) => [s[0] + v[0] / p.hole.length, s[1] + v[1] / p.hole.length], [0, 0]);
        cell.style.zIndex = '5'; cell.classList.add('go');
        const dx = X + mx * k - (cell.offsetLeft + 118), dy = Y + my * k - (cell.offsetTop + 95), rot = p.pieces[n].rot;
        await q.play(c, [{ transform: `translate(-50%,-50%) translate(0px,0px) rotate(${rot}deg) scale(1.15)` }, { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) rotate(${rot > 180 ? 360 : 0}deg) scale(1)` }], { duration: 620, easing: 'cubic-bezier(.5,0,.3,1)' });
      };
      await fly(i);
      if (i !== ans) { q.se('error'); shake(q, el, 5, 260); cells[i].classList.add('ng'); await q.wait(400); arts[i].style.opacity = '0.25'; await fly(ans); }
      q.se('finBolt');
      cells[ans].classList.add('fit');
      await q.wait(350);
    },
  };
}

// ---- 歯車 ----
function gearBoard(p: Gears, done: Done): Board {
  // 数が少ない問題は、盤いっぱいまで大きくする
  const pad = 20, x0 = Math.min(...p.gears.map((g) => g.x - gearR(g.n))) - pad, x1 = Math.max(...p.gears.map((g) => g.x + gearR(g.n))) + pad, y0 = Math.min(...p.gears.map((g) => g.y - gearR(g.n))) - pad, y1 = Math.max(...p.gears.map((g) => g.y + gearR(g.n))) + pad;
  const K = Math.min(1080 / (x1 - x0), 396 / (y1 - y0), 1.3), W = GEAR_BOX.w * K, H = GEAR_BOX.h * K, el = h('div', { class: 'ru-board gear' }), wrap = h('div', { class: 'ru-gears', style: at(540 - ((x0 + x1) / 2) * K, 196 - ((y0 + y1) / 2) * K, W, H) });
  el.append(wrap);
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${GEAR_BOX.w} ${GEAR_BOX.h}`); svg.setAttribute('class', 'ru-belts');
  wrap.append(svg);
  for (const l of p.links) if (l.k === 'belt') {
    // 同じ向きに回る平行なベルト：2 つの歯車の外側を結ぶ 2 本の線
    const a = p.gears[l.a], b = p.gears[l.b], ra = gearR(a.n) * 0.62, rb = gearR(b.n) * 0.62, d = Math.hypot(b.x - a.x, b.y - a.y), th = Math.atan2(b.y - a.y, b.x - a.x), off = Math.acos((ra - rb) / d);
    const path = document.createElementNS(NS, 'path'), P = (o: { x: number; y: number }, r: number, g: number) => `${(o.x + Math.cos(g) * r).toFixed(1)} ${(o.y + Math.sin(g) * r).toFixed(1)}`;
    path.setAttribute('d', `M ${P(a, ra, th + off)} L ${P(b, rb, th + off)} A ${rb} ${rb} 0 ${off < Math.PI / 2 ? 0 : 1} 0 ${P(b, rb, th - off)} L ${P(a, ra, th - off)} A ${ra} ${ra} 0 ${off < Math.PI / 2 ? 1 : 0} 0 ${P(a, ra, th + off)} Z`);
    const under = path.cloneNode() as SVGPathElement; under.setAttribute('class', 'under');
    svg.append(under, path);
  }
  // 噛み合う所で歯が重ならないように、歯の位相を木の順に合わせる
  const phase = p.gears.map(() => 0);
  for (const l of p.links) {
    const a = p.gears[l.a], b = p.gears[l.b], th = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    if (l.k === 'mesh') phase[l.b] = th + 180 - ((phase[l.a] - th) * -a.n + 180) / b.n;
  }
  const G = p.gears.map((g) => { const e = img(`gear${g.n}`, 'ru-gear', `left:${g.x * K}px;top:${g.y * K}px`); return e as HTMLImageElement; });
  G.forEach((e, i) => { e.style.transform = `translate(-50%,-50%) rotate(${phase[i]}deg)`; e.onload = () => { e.style.width = `${(e.naturalWidth / 2) * K}px`; }; if (e.complete && e.naturalWidth) e.style.width = `${(e.naturalWidth / 2) * K}px`; });
  wrap.append(...G);
  const c = p.gears[0], crown = img('crown', 'ru-gcrown', `left:${c.x * K}px;top:${c.y * K}px`);
  const arrow = h('div', { class: 'ru-garrow', style: `left:${c.x * K}px;top:${c.y * K}px` });
  arrow.innerHTML = '<svg viewBox="-70 -70 140 140"><path d="M -50 -20 A 54 54 0 0 1 46 -28"/><path class="tip" d="M 58 -8 L 26 -30 L 60 -44 Z"/></svg>';
  wrap.append(arrow, crown);
  const hs = p.handles.map((hi, i) => {
    const g = p.gears[hi], b = h('button', { type: 'button', class: 'ru-handle', 'data-a': String(i), style: `left:${g.x * K}px;top:${g.y * K}px;--g:${Math.max(118, gearR(g.n) * 2 * K)}px`, onclick: () => done(i) }, img('crank', 'ru-crank'), h('b', null, 'ABCD'[i]));
    wrap.append(b);
    return b as HTMLButtonElement;
  });
  return {
    el, lock: () => hs.forEach((b) => { b.disabled = true; }),
    async show(q, a, ok) {
      const ans = rushSolve(p) as number, turn = async (n: number, ms: number) => {
        const sp = gearSpin(p, p.handles[n]); q.se('finGear');
        const deg = 170;
        await Promise.all([...G.map((e, i) => (sp[i] ? q.play(e, [{ transform: `translate(-50%,-50%) rotate(${phase[i]}deg)` }, { transform: `translate(-50%,-50%) rotate(${phase[i] + (sp[i] * deg * 12) / p.gears[i].n}deg)` }], { duration: ms, easing: 'ease-in-out' }) : null)),
          q.play(hs[n].querySelector('.ru-crank')!, [{ transform: 'translate(-50%,-22%) rotate(0deg)' }, { transform: `translate(-50%,-22%) rotate(${deg}deg)` }], { duration: ms, easing: 'ease-in-out' }),
          q.play(crown, [{ transform: 'translate(-50%,-50%)' }, { transform: `translate(-50%,-50%) translateY(${sp[0] > 0 ? -110 : 90}px)${sp[0] > 0 ? ' scale(1.12)' : ' rotate(24deg)'}`, ...(sp[0] > 0 ? {} : { opacity: 0.35 }) }], { duration: ms, easing: 'ease-in-out' })]);
      };
      const n = typeof a === 'number' ? a : ans;
      hs[n].classList.add(ok || a === null ? 'ok' : 'ng');
      await turn(n, 1150);
      if (n !== ans) { q.se('error'); await q.wait(250); crown.style.opacity = '1'; hs[ans].classList.add('ok'); G.forEach((e, i) => { e.style.transform = `translate(-50%,-50%) rotate(${phase[i]}deg)`; }); await turn(ans, 800); }
      await q.wait(150);
    },
  };
}
const boardOf = (p: Puzzle, done: Done, host: Host): Board => (p.kind === 'blocks' ? blocksBoard(p, done) : p.kind === 'stroke' ? strokeBoard(p, done, host) : p.kind === 'shard' ? shardBoard(p, done) : gearBoard(p, done));

export function rushPart(host: Host): Part<RushView> {
  const se = (n: SeName, volume = 1) => Sound.se(n, { volume });
  const cart = img('cart', 'ru-cart'), chL = h('i', { class: 'ru-chain', style: `background-image:url("${art('chain')}")` }), chR = h('i', { class: 'ru-chain', style: `background-image:url("${art('chain')}")` });
  const ticks = Array.from({ length: RUSH_RAIL * 2 + 1 }, (_, i) => h('i', { class: `ru-tick${i === 0 ? ' l' : i === RUSH_RAIL * 2 ? ' r' : i === RUSH_RAIL ? ' c' : ''}`, style: `left:${crownX(i - RUSH_RAIL)}px` }));
  const rail = h('div', { class: 'ru-rail' }, ...ticks, chL, chR, cart), spot = h('div', { class: 'ru-spot' });
  const ask = h('div', { class: 'ru-ask' }), field = h('div', { class: 'ru-field' }), foeBox = h('div', { class: 'ru-foe' }), over = h('div', { class: 'ru-over' });
  const npc = pic(host.who(1), 'normal', 'ru-npc'), foeState = h('div', { class: 'ru-mood' }), ring = h('i', { class: 'ru-ring' });
  foeBox.append(ring, npc, foeState);
  const el = h('div', { class: 'fn-part ru' }, spot, rail, ask, field, foeBox, over);
  let v!: RushView, seen = '', board: Board | null = null, plan: RushMove | null = null, ms = 0, last = 0, cue = 0, sent = false;

  function place(pos: number): void {
    const x = crownX(pos);
    cart.style.left = `${x}px`;
    chL.style.cssText += `;left:236px;width:${Math.max(0, x - 62 - 236)}px`; chR.style.cssText += `;left:${x + 62}px;width:${Math.max(0, 1244 - x - 62)}px`;
    el.classList.toggle('danger', pos >= RUSH_RAIL - 1); el.classList.toggle('chance', pos <= 1 - RUSH_RAIL);
    spot.style.setProperty('--x', `${x}px`);
  }
  function answer(a: RushAnswer): void {
    if (v.phase !== 'solve' || sent) return;
    sent = true;
    board?.lock();
    host.ui.submit({ t: 'ans', a, ms: Math.round(ms) } satisfies RushMove);
  }
  /** 直前の問題で「間違えた」「もらった」の一言を出した（読み終える前に、次の一言で消さない） */
  let slip = false;
  async function readyGo(q: Seq): Promise<void> {
    clear(field); clear(over); clear(ask);
    foeState.textContent = ''; ring.style.setProperty('--p', '0'); foeBox.className = 'ru-foe'; setPic(npc, host.who(1), 'normal');
    place(v.pos);
    const k = v.puzzle.kind, near = Math.abs(v.pos) === RUSH_RAIL - 1;
    const card = h('div', { class: 'ru-kind' }, h('small', null, t('fin.rush.no', { n: v.q, max: RUSH_MAX })), img(`rush_${k}`), h('b', null, t(`fin.rush.k.${k}`)), h('p', null, t(`fin.rush.q.${k}`)));
    over.append(card);
    q.se('cardSlide');
    await q.play(card, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.7)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], 260);
    if (near) { const w = h('div', { class: `ru-near ${v.pos > 0 ? 'r' : 'l'}` }, t(v.pos > 0 ? 'fin.rush.nearFoe' : 'fin.rush.nearMe', { name: host.name(1) })); over.append(w); q.se('fhxRoll'); void q.play(w, [{ opacity: 0, transform: 'translateX(-50%) scale(1.5)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], 300); if (!slip) host.say(1, v.pos > 0 ? 'rush.near' : 'rush.behind'); }
    await q.wait(v.q === 1 ? 1700 : near ? 1500 : 950);
    q.se('finGo');
    await q.play(card, [{ opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1.5)' }], 200);
    clear(over);
    await host.ready();
    if (!q.dead) host.next();
  }
  function start(): void {
    clear(field); clear(over); clear(ask);
    const k = v.puzzle.kind;
    sent = false; ms = 0; last = performance.now(); cue = 0;
    board = boardOf(v.puzzle, answer, host);
    ask.append(img(`rush_${k}`), h('span', null, t(`fin.rush.q.${k}`)));
    field.append(board.el);
    board.el.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
    place(v.pos);
    el.classList.remove('told');
    // NPC の答えと時間は、問題が出た時に一度だけ決める
    plan = host.think(1) as RushMove;
    foeState.textContent = t('fin.rush.thinking'); setPic(npc, host.who(1), 'think');
  }
  async function result(q: Seq): Promise<void> {
    slip = false;
    const r = v.last!, before = r.to === null ? v.pos : v.pos - (r.to ? 1 : -1);
    if (!board) { board = boardOf(v.puzzle, () => {}, host); clear(field); field.append(board.el); }
    board.lock();
    el.classList.add('told'); foeState.textContent = ''; foeBox.classList.remove('soon');
    place(before);
    clear(over); clear(ask);
    const who = r.who;
    if (who === null) {
      q.se('fhxSame');
      over.append(h('div', { class: 'ru-call' }, t('fin.rush.timeUp')));
      await q.wait(700); clear(over);
      await board.show(q, null, true);
    } else {
      // 先に答えた人 → 答え合わせ → 正解・不正解
      const mine = host.who(who) === 'hero', call = h('div', { class: `ru-call ${who ? 'r' : 'l'}` }, h('b', null, t(mine ? 'fin.rush.meFirst' : 'fin.rush.foeFirst', { name: host.name(1) })), h('small', null, t('fin.rush.sec', { n: (r.ms / 1000).toFixed(1) })));
      over.append(call); q.se(mine ? 'finBuzz' : 'finBuzz2'); flash(q, el, who ? 'rgba(200,40,60,.55)' : 'rgba(60,100,220,.55)', 380, 0.8);
      foeBox.classList.toggle('hit', !mine); if (!mine) { setPic(npc, host.who(1), 'resolve'); foeState.textContent = t('fin.rush.answered'); }
      await q.play(call, [{ opacity: 0, transform: 'translateX(-50%) scale(1.5)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], 220);
      await q.wait(480);
      await board.show(q, r.a, r.ok);
      call.classList.add(r.ok ? 'ok' : 'ng');
      call.querySelector('b')!.textContent = t(r.ok ? 'fin.rush.right' : 'fin.rush.wrong');
      call.querySelector('small')!.textContent = host.name(who);
      q.se(r.ok ? (mine ? 'fhxWin' : 'fhxLose') : 'error');
      await q.play(call, [{ transform: 'translateX(-50%) scale(1.35)' }, { transform: 'translateX(-50%) scale(1)' }], 240);
      setPic(npc, host.who(1), who === 1 ? (r.ok ? 'smile' : 'sad') : r.ok ? 'surprise' : 'smirk');
      slip = !r.ok;
      if (!r.ok) host.say(1, who === 1 ? 'rush.miss' : 'rush.gift');
      await q.wait(300);
    }
    if (r.to !== null) {
      // 鎖が巻かれて、王冠が 1 目盛り動く
      const end = Math.abs(v.pos) === RUSH_RAIL, a = crownX(before), b = crownX(v.pos);
      q.se('finChain'); el.classList.add(r.to ? 'pullR' : 'pullL');
      const dur = end ? 1500 : 620, t0 = performance.now();
      await new Promise<void>((done) => {
        const f = () => {
          const k = q.fast ? 1 : Math.min(1, (performance.now() - t0) / dur), z = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
          place((a + (b - a) * z - 740) / STEP);
          cart.style.setProperty('--j', k < 1 ? `${Math.sin(k * 40) * 2}px` : '0px');
          if (k < 1 && !q.dead) requestAnimationFrame(f); else done();
        };
        f();
      });
      place(v.pos); q.se('finDrop2'); el.classList.remove('pullL', 'pullR');
      burst(q, el, b, RAIL_Y - 6, { n: 10, r: 80, size: 6, ms: 420, gravity: 30 });
      if (end) {
        clear(over);
        q.se('finCrown'); flash(q, host.box, '#ffd36a', 800, 0.95); shake(q, host.root, 13, 560); burst(q, el, b, RAIL_Y - 60, { n: 36, r: 420, ms: 1300, size: 12 });
        const w = h('div', { class: `ru-end ${v.pos > 0 ? 'r' : 'l'}` }, t(host.who(v.pos < 0 ? 0 : 1) === 'hero' ? 'fin.rush.endMe' : 'fin.rush.endFoe', { name: host.name(1) }));
        over.append(w);
        await q.play(w, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(2)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], 380);
        // 間違いで王冠が着いた時は、速さの話をしない（直前の「間違えた」「もらった」の一言で終える）
        if (r.ok) await host.tell(q, 1, v.pos < 0 ? 'rush.lost' : 'rush.won'); else await q.wait(2400);
      } else await q.wait(420);
    } else await q.wait(500);
    if (v.q >= RUSH_MAX && Math.abs(v.pos) < RUSH_RAIL) {
      clear(over);
      const w = h('div', { class: 'ru-end' }, v.pos === 0 ? t('fin.rush.more') : t(host.who(v.pos < 0 ? 0 : 1) === 'hero' ? 'fin.rush.farMe' : 'fin.rush.farFoe', { name: host.name(1), n: RUSH_MAX }));
      over.append(w); q.se('gong');
      await q.play(w, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(2)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], 380);
      await q.wait(2000);
    }
    await host.ready();
    if (!q.dead) host.next();
  }
  const timer = setInterval(() => {
    if (!v || v.phase !== 'solve' || sent) return;
    const now = performance.now(), d = now - last; last = now;
    if (clockPaused() || document.hidden || d > 1200) return;
    ms += d;
    if (plan?.t !== 'ans') return;
    // 相手の様子：手が止まる → 首をかしげる → 顔を上げる（あとどれくらいかの手がかり）
    const p = ms / plan.ms;
    ring.style.setProperty('--p', String(Math.min(1, p)));
    const c = p > 0.86 ? 3 : p > 0.55 ? 2 : p > 0.25 ? 1 : 0;
    if (c !== cue) { cue = c; setPic(npc, host.who(1), c === 3 ? 'resolve' : c === 2 ? 'wary' : 'think'); foeState.textContent = t(`fin.rush.cue.${c}`); foeBox.classList.toggle('soon', c === 3); if (c === 3) se('tick'); }
    if (ms >= plan.ms && plan.ms < RUSH_SEC * 1000) { sent = true; board?.lock(); const m = plan; plan = null; host.npc(1, m); }
  }, 50);

  return {
    bg: RUSH_BG, el,
    update(nv) {
      v = nv;
      const key = `${v.phase}:${v.serial}`;
      if (key === seen) return;
      seen = key;
      if (v.phase === 'ready') host.run(readyGo);
      else if (v.phase === 'solve') start();
      else if (v.phase === 'show') host.run(result);
    },
    dispose() { clearInterval(timer); },
  };
}
