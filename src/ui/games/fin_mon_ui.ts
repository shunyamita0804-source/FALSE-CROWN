/** 決勝の競技「モンスターの盤上戦」の画面（docs/fin.md）。盤は奥行きのある 1 枚の絵。駒は布をかぶせて立て、正体が割れたら布が飛ぶ */
import { Sound, type SeName } from '../../audio/audio';
import { t } from '../../i18n/i18n';
import { Rng } from '../../core/rng';
import { MONSTERS, MON_COLS, MON_MOVES, MON_PICK, MON_POWER, MON_ROWS, monClashKey, monHome, monSteps, type Cell, type MonEvent, type MonSeat, type MonSeen, type MonStep, type Monster, type MonView } from '../../matches/fin_mon';
import { monPickAi } from '../../matches/fin_mon_ai';
import { foe, type Side } from '../../matches/fin_util';
import { clear, h } from '../dom';
import { at, boxPoint, btn, burst, flash, homography, img, shake, type Host, type Part, type Seq } from './fin_kit';

export const MON_BG = { src: 'bg_board', x: -28, y: -70, w: 1536 };
const Q = homography([[274, 197], [1209, 197], [1365, 690], [115, 690]]);
const pt = (u: number, v: number) => Q.to(u / MON_COLS, v / MON_ROWS);
/** 駒の足もと（マスの真ん中より少し手前）と、その奥行きでのマスの幅 */
const foot = (x: number, y: number) => { const [a, b] = pt(x + 0.5, y + 0.66), l = pt(x, y + 0.66)[0], r = pt(x + 1, y + 0.66)[0]; return { x: a, y: b, w: r - l }; };
const FRONT_W = foot(0, MON_ROWS - 1).w;
const SKILL: Record<Monster, string> = { dragon: 'sk_chain', wolf: 'sk_atk', golem: 'sk_def', ghost: 'sk_leap', harpy: 'sk_fly', goblin: 'sk_step2', slime: 'sk_lives', witch: 'sk_mirror' };
const NS = 'http://www.w3.org/2000/svg';
const poly = (x: number, y: number, cls: string, pad = 0.05) => {
  const e = document.createElementNS(NS, 'polygon');
  e.setAttribute('points', [[pad, pad], [1 - pad, pad], [1 - pad, 1 - pad], [pad, 1 - pad]].map(([a, b]) => pt(x + a, y + b).map((n) => n.toFixed(1)).join(',')).join(' '));
  e.setAttribute('class', cls);
  return e;
};
const COLOR = ['navy', 'crimson'], RING = ['navy', 'red'];
const mname = (m: Monster) => t(`fin.mon.n.${m}`);

export function monPart(host: Host): Part<MonView> {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'mo-cells'); svg.setAttribute('viewBox', '0 0 1480 720');
  const field = h('div', { class: 'mo-field' }), left = h('div', { class: 'mo-left' }), right = h('div', { class: 'mo-right' }), tray = h('div', { class: 'mo-tray' }), turnBar = h('div', { class: 'mo-turn' }), pop = h('div', { class: 'mo-pop' }), show = h('div', { class: 'mo-show' });
  const el = h('div', { class: 'fn-part mo' }, svg, field, turnBar, left, right, tray, pop, show);
  let v!: MonView, seen = '', sel: number | null = null, look: [Side, number] | null = null, npcWait = 0, npcDue = 999, busy = false;
  const nodes = new Map<string, HTMLElement>();
  const se = (n: SeName) => Sound.se(n);

  // ---- 並べる ----
  let seats: MonSeat[] = [], pickSel: Monster | null = null;
  const freeCell = (): Cell | null => { for (const x of [1, 0]) for (const y of [2, 1, 3, 0, 4]) if (!seats.some((q) => q.x === x && q.y === y)) return { x, y }; return null; };
  const canEdit = () => v?.phase === 'pick' && !v.set[0];
  function toggle(m: Monster): void {
    if (!canEdit()) return;
    const i = seats.findIndex((q) => q.t === m);
    if (i >= 0) {
      if (pickSel === m) { seats.splice(i, 1); pickSel = null; se('cardSlide'); } else { pickSel = m; se('select'); }
    } else if (seats.length < MON_PICK) { const c = freeCell()!; seats.push({ t: m, ...c }); pickSel = m; se('finDrop2'); } else { se('error'); return; }
    paint();
  }
  function crownTo(m: Monster): void { seats.forEach((q) => { q.crown = q.t === m; }); se('chip'); paint(); }
  function paintPick(): void {
    clear(tray); clear(left); clear(right);
    const ready = seats.length === MON_PICK && seats.some((q) => q.crown);
    const step = seats.length < MON_PICK ? 1 : !seats.some((q) => q.crown) ? 2 : 3;
    const cur = seats.find((q) => q.t === pickSel);
    tray.append(
      h('div', { class: 'mo-step' }, v.set[0] ? t('fin.mon.waitFoe', { name: host.name(1) }) : t(`fin.mon.step.${step}`, { n: seats.length, max: MON_PICK })),
      h('div', { class: 'mo-cards' }, MONSTERS.map((m) => {
        const on = seats.some((q) => q.t === m), crown = seats.some((q) => q.t === m && q.crown);
        return h('button', { type: 'button', class: `mo-card${on ? ' on' : ''}${pickSel === m ? ' cur' : ''}`, 'data-mon': m, disabled: !canEdit(), onclick: () => toggle(m) },
          h('div', { class: 'mo-art' }, img(`${m}_battle`)), badge(MON_POWER[m]), crown ? img('mon_crown', 'mo-cardcrown') : null, h('b', null, mname(m)), h('p', null, img(SKILL[m]), h('span', null, t(`fin.mon.s.${m}`))));
      })),
      h('div', { class: 'mo-actions' },
        btn(t('fin.mon.auto'), () => { if (!canEdit()) return; seats = monPickAi(0, new Rng({ s: Math.floor(Math.random() * 2 ** 31) }), 0); pickSel = seats.find((q) => q.crown)!.t; se('shuffle'); paint(); }, { kind: 'navy', disabled: !canEdit(), cls: 'mo-auto' }),
        btn([img('mon_crown'), t('fin.mon.crownTo', { name: cur ? mname(cur.t) : '…' })], () => { if (cur) crownTo(cur.t); }, { kind: 'red', disabled: !canEdit() || !cur || !!cur.crown, cls: 'mo-crownbtn' }),
        btn(v.set[0] ? t('fin.mon.setDone') : t('fin.mon.ok'), () => { if (ready && canEdit()) { se('finDrop'); host.ui.submit({ t: 'place', seats: seats.map((q) => ({ ...q, crown: !!q.crown })) }); } }, { disabled: !ready || !canEdit(), cls: 'mo-okbtn' })));
  }
  const badge = (n: number, up = 0) => h('span', { class: `mo-pow${up ? ' up' : ''}` }, img(up ? 'mon_power_up' : 'mon_power'), h('b', null, String(n + up)));

  // ---- 駒 ----
  function node(key: string, p: Side): HTMLElement {
    let e = nodes.get(key);
    if (!e) {
      e = h('div', { class: `mo-piece ${COLOR[p]}`, 'data-piece': key }, h('i', { class: 'mo-shadow' }), h('div', { class: 'mo-body' }), h('div', { class: 'mo-tag' }));
      nodes.set(key, e);
      field.append(e);
    }
    return e;
  }
  function put(e: HTMLElement, x: number, y: number): void {
    const f = foot(x, y), k = f.w / FRONT_W;
    e.style.left = `${f.x}px`; e.style.top = `${f.y}px`; e.style.setProperty('--k', String(k)); e.style.zIndex = String(10 + Math.round(f.y));
  }
  /** 見た目：布のまま・正体・王冠の印 */
  function dress(e: HTMLElement, p: Side, a: { t: Monster | null; rev: boolean; noc: boolean; crown: boolean | null }, own: boolean): void {
    const sig = `${a.t}|${a.rev}|${a.noc}|${a.crown}|${own}`;
    if (e.dataset.sig === sig) return;
    e.dataset.sig = sig;
    const body = e.querySelector('.mo-body')!, tag = e.querySelector('.mo-tag')!;
    clear(body); clear(tag);
    if (a.rev && a.t) body.append(img(`${a.t}_piece`, 'mo-fig')); else body.append(img(`cloth_${COLOR[p]}`, 'mo-cloth'));
    if (a.t) tag.append(a.rev ? badge(MON_POWER[a.t]) : own ? h('span', { class: 'mo-id' }, h('i', { style: `background-image:url("${img(`${a.t}_piece`).getAttribute('src')}")` }), h('b', null, String(MON_POWER[a.t]))) : null as never);
    if (a.crown) tag.append(img('mon_crown', 'mo-crown'));
    else if (a.noc && !own) tag.append(h('span', { class: 'mo-noc' }, img('mon_crown')));
  }
  const cellAt = (x: number, y: number): [Side, number] | null => { for (const p of [0, 1] as Side[]) { const i = v.pieces[p].findIndex((q) => q.alive && q.x === x && q.y === y); if (i >= 0) return [p, i]; } return null; };
  const steps = (): MonStep[] => (v.phase === 'turn' && v.turn === 0 && !busy ? monSteps(v as never, 0) : []);

  function paint(): void {
    while (svg.firstChild) svg.firstChild.remove();
    clear(pop); pop.className = 'mo-pop';
    tray.style.display = v.phase === 'pick' ? '' : 'none';
    left.style.display = right.style.display = v.phase === 'pick' ? 'none' : '';
    const keep = new Set<string>();
    if (v.phase === 'pick') {
      for (let y = 0; y < MON_ROWS; y++) for (let x = 0; x < 2; x++) { const c = poly(x, y, `cell home${seats.some((q) => q.x === x && q.y === y && q.t === pickSel) ? ' cur' : ''}`); svg.append(c); }
      for (const q of seats) { const k = `s${q.t}`; keep.add(k); const e = node(k, 0); put(e, q.x, q.y); dress(e, 0, { t: q.t, rev: true, noc: false, crown: !!q.crown }, true); e.classList.toggle('sel', q.t === pickSel); }
      paintPick();
    } else {
      const all = steps(), movable = new Set(all.map((m) => m.i));
      if (v.ev && v.phase !== 'over') { svg.append(poly(v.ev.from.x, v.ev.from.y, 'cell was')); svg.append(poly(v.ev.x, v.ev.y, 'cell was')); }
      if (sel !== null && all.some((m) => m.i === sel)) {
        const a = v.pieces[0][sel];
        svg.append(poly(a.x, a.y, 'cell from'));
        const cells = new Map<string, MonStep[]>();
        for (const m of all) if (m.i === sel) { const k = `${m.x},${m.y}`; cells.set(k, [...(cells.get(k) ?? []), m]); }
        for (const [, ms] of cells) { const m = ms[0], hit = cellAt(m.x, m.y); svg.append(poly(m.x, m.y, `cell can${hit ? ' hit' : ''}${ms.every((q) => q.k !== 'move') ? ' special' : ''}`)); }
      }
      for (const p of [0, 1] as Side[]) v.pieces[p].forEach((a, i) => {
        const k = `${p}${i}`;
        if (!a.alive) { const e = nodes.get(k); if (e && !busy) { e.remove(); nodes.delete(k); } return; }
        keep.add(k);
        const e = node(k, p);
        if (!busy) { put(e, a.x, a.y); dress(e, p, a, p === 0 && v.me === 0); }
        e.classList.toggle('sel', p === 0 && sel === i);
        e.classList.toggle('can', p === 0 && movable.has(i) && sel === null);
        e.classList.toggle('tired', p === 0 && v.phase === 'turn' && v.turn === 0 && !movable.has(i));
      });
      paintSides();
    }
    if (!busy) for (const [k, e] of nodes) if (!keep.has(k)) { e.remove(); nodes.delete(k); }
    turnBar.className = `mo-turn ${v.phase === 'turn' || v.phase === 'show' ? 'on' : ''} ${v.turn ? 'r' : 'l'}`;
    // 王冠かもしれない相手の駒が、あと 1 歩で端に着く時は、番の札で知らせる（盤に見えている事だけ）
    const near = v.phase === 'turn' && v.turn === 0 && v.pieces[1].some((a) => a.alive && !a.noc && a.x === 1);
    turnBar.classList.toggle('warn', near);
    turnBar.textContent = v.phase === 'turn' ? (v.turn === 0 ? t(near ? 'fin.mon.myTurnWarn' : 'fin.mon.myTurn') : t('fin.mon.foeTurn', { name: host.name(1) })) : '';
  }
  const leftMoves = (p: Side) => MON_MOVES - Math.floor((v.ply + (v.first === p ? 1 : 0)) / 2);
  function card(p: Side, a: MonSeen): HTMLElement {
    const m = a.t;
    return h('div', { class: `mo-info ${RING[p]}` }, img(`mon_card_${RING[p]}`, 'mo-frame'),
      h('div', { class: 'mo-iart' }, m ? img(`${m}_piece`) : img(`cloth_${COLOR[p]}`)), m ? badge(MON_POWER[m]) : null,
      h('b', { class: 'mo-iname' }, m ? mname(m) : t('fin.mon.unknown')),
      h('p', null, m ? t(`fin.mon.s.${m}`) : a.noc ? t('fin.mon.noCrown') : t('fin.mon.maybeCrown')),
      a.crown ? img('mon_crown', 'mo-icrown') : null);
  }
  function paintSides(): void {
    clear(left); clear(right);
    const mine = v.pieces[0], my = sel !== null ? mine[sel] : look?.[0] === 0 ? mine[look[1]] : null, their = look?.[0] === 1 ? v.pieces[1][look[1]] : null;
    left.append(h('div', { class: 'mo-moves' }, t('fin.mon.left', { n: Math.max(0, leftMoves(0)) })), my?.alive ? card(0, my) : h('div', { class: 'mo-help' }, v.phase === 'turn' && v.turn === 0 ? t('fin.mon.help') : ''));
    const known = new Set(v.pieces[1].filter((q) => q.t).map((q) => q.t)), dead = new Set(v.pieces[1].filter((q) => !q.alive && q.t).map((q) => q.t));
    right.append(h('div', { class: 'mo-moves' }, t('fin.mon.left', { n: Math.max(0, leftMoves(1)) })), their?.alive ? card(1, their) : h('div', { class: 'mo-list' }, h('small', null, t('fin.mon.list')), h('div', null, MONSTERS.map((m) => h('span', { class: `${dead.has(m) ? 'dead' : known.has(m) ? 'known' : ''}` }, h('i', { style: `background-image:url("${img(`${m}_piece`).getAttribute('src')}")` }), h('b', null, String(MON_POWER[m])))))));
  }

  // ---- 指の操作 ----
  let drag: { key: string; id: number; x: number; y: number; on: boolean; e: HTMLElement } | null = null;
  /** 指の下に見えている駒（布は上が細いので、形に合わせて読む）。頭の先は、奥のマスを押したい時のために空ける */
  const hitPiece = (e: PointerEvent): string | null => {
    const near = [...nodes].map(([k, n]) => ({ k, z: Number(n.style.zIndex), r: (n.querySelector('.mo-body') as HTMLElement).getBoundingClientRect() })).sort((a, b) => b.z - a.z);
    for (const { k, r } of near) { const v0 = (e.clientY - r.top) / r.height, u = Math.abs((e.clientX - r.left) / r.width - 0.5); if (v0 > 0.12 && v0 < 1.06 && u < 0.2 + 0.32 * v0) return k; }
    return null;
  };
  const cellOf = (e: PointerEvent): Cell | null => { const [x, y] = boxPoint(host.box, e), [u, w] = Q.from(x, y), c = { x: Math.floor(u * MON_COLS), y: Math.floor(w * MON_ROWS) }; return c.x >= 0 && c.y >= 0 && c.x < MON_COLS && c.y < MON_ROWS ? c : null; };
  function choose(c: Cell): boolean {
    if (sel === null) return false;
    const ms = steps().filter((m) => m.i === sel && m.x === c.x && m.y === c.y);
    if (!ms.length) return false;
    const hit = cellAt(c.x, c.y);
    if (ms.length === 1 && ms[0].k === 'move' && !hit) { go(ms[0]); return true; }
    // 攻める手・正体を見せる手は、何が起きるかを書いたボタンで決める
    clear(pop);
    const f = foot(c.x, c.y);
    pop.className = 'mo-pop on';
    pop.style.cssText = at(Math.min(1180, Math.max(300, f.x)) - 190, Math.max(80, f.y > 460 ? f.y - 330 : f.y + 20), 380);
    const a = v.pieces[0][sel];
    // 特技を使うと、王冠持ちかどうかまで相手に見える。王冠持ちの時は、はっきり書く
    const note = (m: MonStep) => { const c = m.k !== 'move' && a.crown ? 'Crown' : ''; return m.k === 'see' ? t(`fin.mon.note.see${c}`) : hit ? t(`fin.mon.note.hit${c}`, { n: MON_POWER[a.t!] + (a.t === 'wolf' ? 1 : 0) }) : t(`fin.mon.note.open${c}`); };
    for (const m of ms) pop.append(btn(h('span', { class: 'mo-act' }, h('b', null, t(`fin.mon.do.${m.k === 'move' ? 'hit' : m.k}`)), h('small', null, note(m))), () => go(m), { kind: m.k === 'see' ? 'navy' : hit ? 'red' : 'gold', cls: 'mo-do', attr: { 'data-k': m.k } }));
    pop.append(btn(t('fin.mon.cancel'), () => { clear(pop); pop.className = 'mo-pop'; }, { kind: 'navy', cls: 'mo-cancel' }));
    se('select');
    return true;
  }
  function go(m: MonStep): void { sel = null; look = null; host.ui.submit({ t: 'move', i: m.i, x: m.x, y: m.y, k: m.k }); }
  el.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button,.mo-tray,.mo-show')) return;
    if (v.phase === 'pick' && canEdit()) {
      const k = hitPiece(e), c = cellOf(e);
      if (k) { const m = k.slice(1) as Monster; if (pickSel !== m) { pickSel = m; se('select'); paint(); } drag = { key: k, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, e: nodes.get(k)! }; el.setPointerCapture(e.pointerId); return; }
      const q = seats.find((s) => s.t === pickSel);
      if (c && q && monHome(0, c.x)) { moveSeat(q, c); }
      return;
    }
    if (busy || v.phase !== 'turn') return;
    const k = hitPiece(e), c = cellOf(e);
    if (sel !== null) {
      const own = k !== null && k[0] === '0', target = k && !own ? v.pieces[1][Number(k.slice(1))] : null;
      if (target && choose({ x: target.x, y: target.y })) return;
      if (c && !own && choose(c)) return;
    }
    clear(pop); pop.className = 'mo-pop';
    if (!k) { sel = null; look = null; paint(); return; }
    const p = Number(k[0]) as Side, i = Number(k.slice(1));
    if (p === 0 && steps().some((m) => m.i === i)) { sel = i; look = null; se('finLift'); drag = { key: k, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, e: nodes.get(k)! }; el.setPointerCapture(e.pointerId); } else { if (p === 0) sel = null; look = [p, i]; se('select'); }
    paint();
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 9) return;
    drag.on = true;
    const [x, y] = boxPoint(host.box, e);
    drag.e.classList.add('drag');
    drag.e.style.left = `${x}px`; drag.e.style.top = `${y + 40}px`;
  });
  const drop = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const g = drag; drag = null;
    g.e.classList.remove('drag');
    if (!g.on) return;
    const [x, y] = boxPoint(host.box, e), [u, w] = Q.from(x, y + 22), c = { x: Math.floor(u * MON_COLS), y: Math.floor(w * MON_ROWS) };
    if (v.phase === 'pick') { const q = seats.find((s) => `s${s.t}` === g.key); if (q && c.y >= 0 && c.y < MON_ROWS && c.x >= 0 && monHome(0, c.x)) moveSeat(q, c); else paint(); return; }
    paint();
    if (v.phase === 'turn') choose(c);
  };
  el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop);
  function moveSeat(q: MonSeat, c: Cell): void {
    const o = seats.find((s) => s !== q && s.x === c.x && s.y === c.y);
    if (o) { o.x = q.x; o.y = q.y; }
    q.x = c.x; q.y = c.y; se('finDrop2'); paint();
  }

  // ---- 手を見せる ----
  async function slide(q: Seq, e: HTMLElement, a: Cell, b: Cell, hop = 46, ms = 380): Promise<void> {
    const f = foot(a.x, a.y), g = foot(b.x, b.y), kf = f.w / FRONT_W, kg = g.w / FRONT_W;
    e.style.zIndex = String(10 + Math.round(Math.max(f.y, g.y)) + 1);
    e.style.setProperty('--k', String(kg));
    e.style.left = `${g.x}px`; e.style.top = `${g.y}px`;
    const s = kf / kg;
    await q.play(e.querySelector('.mo-body')!, [{ transform: `translate(${(f.x - g.x) / kg}px, ${(f.y - g.y) / kg}px) scale(${s})` }, { transform: `translate(${(f.x - g.x) / 2 / kg}px, ${((f.y - g.y) / 2 - hop) / kg}px) scale(${(s + 1) / 2})`, easing: 'cubic-bezier(.6,0,.9,.6)' }, { transform: 'none' }], ms);
    q.se('finDrop2');
    e.style.zIndex = String(10 + Math.round(g.y));
  }
  /** 布が飛んで正体が出る（盤の上） */
  async function unveil(q: Seq, e: HTMLElement, p: Side, a: { t: Monster; noc: boolean; crown: boolean | null }): Promise<void> {
    const cloth = img(`cloth_fly_${COLOR[p]}`, 'mo-fly');
    q.se('finCloth');
    dress(e, p, { ...a, rev: true }, p === 0);
    e.append(cloth);
    await q.play(cloth, [{ transform: 'translate(-50%,-70%) scale(.8)', opacity: 1 }, { transform: `translate(${p ? 60 : -160}%,-190%) scale(1.25) rotate(${p ? 40 : -40}deg)`, opacity: 0 }], 460);
    cloth.remove();
  }
  /** 太写しの一騎打ち。布のままだった駒は、攻めた側から順に正体が割れる */
  async function battle(q: Seq, ev: MonEvent, was: [boolean, boolean]): Promise<void> {
    const b = ev.battle!, L: Side = 0, S = (p: Side) => (ev.side === p ? { m: b.atk, dead: b.dead[0], crown: b.crown[0], hidden: was[0], atk: true } : { m: b.def, dead: b.dead[1], crown: b.crown[1], hidden: was[1], atk: false });
    clear(show); show.className = 'mo-show on';
    const F = ([0, 1] as Side[]).map((p) => {
      const s = S(p), cloth = img(`cloth_${COLOR[p]}`, 'mo-bcloth'), fig = img(`${s.m[0]}_battle`, 'mo-bfig'), pow = badge(s.m[1]), up = s.m[2] ? h('span', { class: 'mo-up' }, img(s.atk ? 'sk_atk' : 'sk_def'), h('b', null, `+${s.m[2]}`)) : null, nm = h('div', { class: 'mo-bname' }, h('b', null, mname(s.m[0])));
      const e = h('div', { class: `mo-fighter ${p ? 'r' : 'l'}` }, h('div', { class: 'mo-bart' }, fig, cloth), nm, h('div', { class: 'mo-bpow' }, pow, up));
      fig.style.opacity = s.hidden ? '0' : '1'; cloth.style.opacity = s.hidden ? '1' : '0'; nm.style.opacity = '0'; pow.style.opacity = '0'; if (up) up.style.opacity = '0';
      return { p, s, e, cloth, fig, pow, up, nm };
    });
    const line = h('div', { class: 'mo-bline' }), stage = h('div', { class: 'mo-bstage' }, F[0].e, F[1].e);
    show.append(h('div', { class: 'mo-bbg' }), stage, line);
    q.se('fhxOpen');
    void q.play(show, [{ opacity: 0 }, { opacity: 1 }], 160);
    await Promise.all(F.map((f) => q.play(f.e, [{ transform: `translateX(${f.p ? 700 : -700}px)` }, { transform: 'none' }], 460)));
    shake(q, stage, 6, 260);
    await q.wait(260);
    for (const p of [ev.side, foe(ev.side)] as Side[]) {
      const f = F[p];
      if (f.s.hidden) {
        q.se('fhxRoll'); await q.play(f.cloth, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-2deg)', offset: 0.35 }, { transform: 'rotate(2.4deg)', offset: 0.7 }, { transform: 'rotate(0deg)' }], 520);
        q.se('finCloth');
        void q.play(f.cloth, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translate(${f.p ? 380 : -380}px,-420px) rotate(${f.p ? 50 : -50}deg)` }], 420);
        await q.play(f.fig, [{ opacity: 0, transform: 'scale(.84)', filter: 'brightness(4)' }, { opacity: 1, transform: 'scale(1)', filter: 'brightness(1)' }], 320);
      }
      q.se('finRoar', f.s.m[1] >= 3 ? 1 : 0.55);
      await q.play(f.nm, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], 200);
      await q.play(f.pow, [{ opacity: 0, transform: 'scale(2)' }, { opacity: 1, transform: 'scale(1)' }], 200);
      if (f.up) { q.se('chip'); await q.play(f.up, [{ opacity: 0, transform: 'scale(1.8)' }, { opacity: 1, transform: 'scale(1)' }], 240); const n = f.pow.querySelector('b')!; n.textContent = String(f.s.m[1] + f.s.m[2]); f.pow.classList.add('up'); await q.wait(200); }
      await q.wait(320);
    }
    const melt = b.atk[0] === 'slime' || b.def[0] === 'slime';
    if (melt) { line.textContent = t('fin.mon.b.melt'); await q.play(line, [{ opacity: 0 }, { opacity: 1 }], 160); await q.wait(500); }
    // ぶつかる
    await Promise.all(F.map((f) => q.play(f.e, [{ transform: 'none' }, { transform: `translateX(${f.p ? 70 : -70}px)`, offset: 0.55 }, { transform: `translateX(${f.p ? -250 : 250}px) scale(1.08)` }], { duration: 480, easing: 'cubic-bezier(.7,0,1,.5)' })));
    q.se('finClash'); flash(q, show, '#ffffff', 360, 1); shake(q, host.root, 16, 460); burst(q, show, 740, 330, { n: 34, r: 460, size: 12, ms: 900 });
    void Promise.all(F.map((f) => q.play(f.e, [{ transform: `translateX(${f.p ? -250 : 250}px) scale(1.08)` }, { transform: 'none' }], 420)));
    await q.wait(240);
    const dead = F.filter((f) => f.s.dead);
    for (const f of dead) { q.se('finFall'); void q.play(f.fig, [{ filter: 'brightness(1) grayscale(0)', transform: 'none', opacity: 1 }, { filter: 'brightness(.35) grayscale(1)', transform: `translateY(90px) rotate(${f.p ? 14 : -14}deg)`, opacity: 0.75 }], 620); }
    line.textContent = dead.length === 2 ? t('fin.mon.b.both') : t(dead[0].p === L ? 'fin.mon.b.lost' : 'fin.mon.b.won', { a: mname(dead[0].s.m[0]) });
    await q.play(line, [{ opacity: 0, transform: 'translateX(-50%) scale(1.4)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], 260);
    await q.wait(850);
    // 倒れた駒が王冠を持っていたか
    for (const f of dead) {
      line.textContent = t(f.p === L ? 'fin.mon.b.askMine' : 'fin.mon.b.ask', { a: mname(f.s.m[0]) });
      q.se('fhxRoll');
      await q.play(f.fig, [{ filter: 'brightness(.35) grayscale(1)' }, { filter: 'brightness(.18) grayscale(1)' }], 700);
      await q.wait(300);
      if (f.s.crown) {
        const c = img('crown_fallen', 'mo-bcrown', `left:${f.p ? 1110 : 370}px`);
        show.append(c);
        await q.play(c, [{ opacity: 0, transform: 'translate(-50%,-420px) rotate(-120deg)' }, { opacity: 1, transform: 'translate(-50%,0) rotate(0deg)' }], { duration: 520, easing: 'cubic-bezier(.6,0,1,.7)' });
        q.se('finCrown'); flash(q, show, '#ffd36a', 700, 0.95); shake(q, host.root, 14, 560); burst(q, show, f.p ? 1110 : 370, 520, { n: 30, r: 380, ms: 1200 });
        line.classList.add('big'); line.textContent = t('fin.mon.b.crown');
        await q.wait(1700);
      } else { q.se('fhxSame'); line.textContent = t('fin.mon.b.none'); await q.wait(900); }
    }
    await q.play(show, [{ opacity: 1 }, { opacity: 0 }], 200);
    clear(show); show.className = 'mo-show';
  }
  async function mirror(q: Seq, ev: MonEvent): Promise<void> {
    const s = ev.see!, p = foe(ev.side);
    clear(show); show.className = 'mo-show on';
    const cloth = img(`cloth_${COLOR[p]}`, 'mo-bcloth'), fig = img(`${s.t}_battle`, 'mo-bfig'), nm = h('div', { class: 'mo-bname' }, h('b', null, mname(s.t))), pw = badge(MON_POWER[s.t]), glass = img('sk_mirror', 'mo-glass'), line = h('div', { class: 'mo-bline' });
    fig.style.opacity = nm.style.opacity = pw.style.opacity = line.style.opacity = '0';
    show.append(h('div', { class: 'mo-bbg' }), h('div', { class: 'mo-fighter mid' }, h('div', { class: 'mo-bart' }, fig, cloth), nm, h('div', { class: 'mo-bpow' }, pw)), glass, line);
    q.se('finMirror');
    void q.play(show, [{ opacity: 0 }, { opacity: 1 }], 160);
    await q.play(glass, [{ transform: 'translate(-50%,-50%) translate(-420px,60px) rotate(-30deg) scale(.7)' }, { transform: 'translate(-50%,-50%) translate(-300px,0) rotate(0deg) scale(1)' }], 520);
    await q.wait(300);
    await Promise.all([q.play(cloth, [{ opacity: 1 }, { opacity: 0.12 }], 600), q.play(fig, [{ opacity: 0, filter: 'brightness(3)' }, { opacity: 1, filter: 'brightness(1)' }], 600)]);
    q.se('fhxFlip'); void q.play(nm, [{ opacity: 0 }, { opacity: 1 }], 200); await q.play(pw, [{ opacity: 0 }, { opacity: 1 }], 200);
    await q.wait(500);
    line.textContent = t('fin.mon.b.askSee');
    await q.play(line, [{ opacity: 0 }, { opacity: 1 }], 160);
    q.se('fhxRoll');
    await q.wait(900);
    line.textContent = t(s.crown ? 'fin.mon.b.has' : 'fin.mon.b.none');
    if (s.crown) { q.se('finCrown'); flash(q, show, '#ffd36a', 600, 0.8); line.classList.add('big'); const c = img('crown', 'mo-seecrown'); show.append(c); await q.play(c, [{ opacity: 0, transform: 'translate(-50%,-60px) scale(1.6)' }, { opacity: 1, transform: 'translate(-50%,0) scale(1)' }], 360); } else q.se('fhxSame');
    await q.wait(1200);
    await q.play(show, [{ opacity: 1 }, { opacity: 0 }], 200);
    clear(show); show.className = 'mo-show';
  }
  /** 最後に、隠れていた布を全部はがす */
  async function openAll(q: Seq): Promise<void> {
    for (const p of [1, 0] as Side[]) for (let i = 0; i < v.pieces[p].length; i++) {
      const a = v.pieces[p][i], e = nodes.get(`${p}${i}`);
      if (!a.alive || !e || a.rev || !a.t) { if (e && a.alive) dress(e, p, { ...a, rev: true }, p === 0); continue; }
      await unveil(q, e, p, { t: a.t, noc: a.noc, crown: a.crown });
    }
  }
  async function play(q: Seq, prev: MonView | undefined): Promise<void> {
    const ev = v.ev;
    if (ev) {
      const p = ev.side, e = nodes.get(`${p}${ev.i}`), a = v.pieces[p][ev.i], old = prev?.pieces[p][ev.i];
      const oldRev = old ? old.rev : a.rev;
      if (e) {
        while (svg.firstChild) svg.firstChild.remove();
        svg.append(poly(ev.from.x, ev.from.y, 'cell was')); svg.append(poly(ev.x, ev.y, `cell was${ev.battle ? ' hit' : ''}`));
        if (ev.k !== 'move' && !oldRev && a.t) {
          await unveil(q, e, p, { t: a.t, noc: a.noc, crown: a.crown });
          caption(p, `${mname(a.t)}：${t(`fin.mon.s.${a.t}`)}`);
          if (p === 1) host.say(1, 'mon.trick');
          await q.wait(700);
        }
        if (ev.see) {
          await mirror(q, ev);
          const o = nodes.get(`${foe(p)}${ev.see.j}`), b = v.pieces[foe(p)][ev.see.j];
          if (o) dress(o, foe(p), b, foe(p) === 0);
          if (ev.see.crown) host.say(1, p === 0 ? 'mon.found' : 'mon.see');
        } else {
          const k = ev.k;
          if (ev.battle) {
            // 攻める駒は、相手の駒の手前まで寄ってから太写しへ
            const dx = Math.sign(ev.x - ev.from.x), dy = Math.sign(ev.y - ev.from.y), near = { x: ev.x - dx * 0.55, y: ev.y - dy * 0.55 };
            q.se('finLift'); await slide(q, e, ev.from, near, k === 'leap' ? 130 : 40, 340);
            const o = foe(p), j = ev.battle.j, d = nodes.get(`${o}${j}`), od = prev?.pieces[o][j];
            await battle(q, ev, [!oldRev && ev.k === 'move', od ? !od.rev : false]);
            const gone = (x: HTMLElement | undefined, side: Side, crown: boolean) => { if (!x) return; const mark = img(crown ? 'crown_fallen' : `mon_down_${RING[side]}`, 'mo-down'), f = { l: x.style.left, t: x.style.top }; mark.style.left = f.l; mark.style.top = f.t; field.append(mark); burst(q, el, parseFloat(f.l), parseFloat(f.t) - 40, { n: 14, r: 110, color: side ? '#d9707a' : '#7f9be0' }); x.remove(); if (crown) return; setTimeout(() => mark.remove(), 2600); };
            if (ev.battle.dead[1]) { gone(d, o, ev.battle.crown[1]); nodes.delete(`${o}${j}`); } else if (d) dress(d, o, v.pieces[o][j], o === 0);
            if (ev.battle.dead[0]) { gone(e, p, ev.battle.crown[0]); nodes.delete(`${p}${ev.i}`); } else { dress(e, p, a, p === 0); await slide(q, e, near, { x: ev.x, y: ev.y }, 20, 240); }
            const mineDead = ev.battle.dead[p === 0 ? 0 : 1], foeDead = ev.battle.dead[p === 0 ? 1 : 0];
            const knew = p === 0 ? !!oldRev : !!od?.rev;
            if (!v.how) host.say(1, `mon.${monClashKey(mineDead, foeDead, knew)}`);
          } else if (k === 'dash') { const mid = { x: (ev.from.x + ev.x) / 2, y: (ev.from.y + ev.y) / 2 }; await slide(q, e, ev.from, mid, 26, 220); await slide(q, e, mid, ev, 26, 220); } else { q.se('finLift', 0.6); await slide(q, e, ev.from, ev, k === 'leap' ? 150 : k === 'fly' ? 90 : 42, k === 'move' ? 380 : 520); }
          if (!v.how && a.alive) dress(e, p, a, p === 0);
        }
        if (ev.goal === 'empty') {
          if (!oldRev || p === 1) caption(p, t('fin.mon.b.goalNone'));
          q.se('fhxSame'); await q.wait(1100);
        }
      }
    }
    if (!v.how) { await q.wait(p1() ? 200 : 80); return end(q); }
    // ---- 決着 ----
    busy = true;
    const banner = async (text: string, sub = '', ms = 1900, key = '') => {
      clear(show); show.className = 'mo-show on slim';
      const b = h('div', { class: 'mo-banner' }, sub ? h('small', null, sub) : null, h('b', null, text));
      show.append(b); show.style.opacity = '1';
      await q.play(b, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(1.8)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], 360);
      if (key) await host.tell(q, 1, key); else await q.wait(ms);
      await q.play(show, [{ opacity: 1 }, { opacity: 0 }], 200);
      clear(show); show.className = 'mo-show';
    };
    if (v.how === 'goal' && ev) {
      const e = nodes.get(`${ev.side}${ev.i}`), a = v.pieces[ev.side][ev.i];
      q.se('fhxRoll');
      if (e) { e.classList.add('gold'); await q.wait(900); if (!prev?.pieces[ev.side][ev.i].rev && a.t) await unveil(q, e, ev.side, { t: a.t, noc: false, crown: true }); }
      const f = foot(ev.x, ev.y);
      q.se('finCrown'); flash(q, host.box, '#ffd36a', 800, 0.95); shake(q, host.root, 12, 520); burst(q, el, f.x, f.y - 80, { n: 34, r: 380, ms: 1300 });
      await banner(t(ev.side === 0 ? 'fin.mon.e.goalMine' : 'fin.mon.e.goalFoe', { name: host.name(1) }));
    } else if (v.how === 'further' || v.how === 'count' || v.how === 'even') {
      paintSides(); // 最後の1手が終わった後の「残り0手」にしてから知らせる
      q.se('gong');
      await banner(t('fin.mon.e.count', { n: MON_MOVES }), '', 1500);
      // 2 人の王冠の位置を並べて見せる
      for (const p of [0, 1] as Side[]) {
        const i = v.pieces[p].findIndex((a) => a.crown), a = v.pieces[p][i], e = nodes.get(`${p}${i}`);
        if (!e || !a.t) continue;
        if (!prev?.pieces[p][i].rev) await unveil(q, e, p, { t: a.t, noc: false, crown: true }); else dress(e, p, { ...a, rev: true }, p === 0);
        e.classList.add('gold'); q.se('chip');
        for (let x = p ? MON_COLS - 1 : 0; p ? x >= a.x : x <= a.x; x += p ? -1 : 1) { svg.append(poly(x, a.y, `cell run ${p ? 'r' : 'l'}`)); q.se('tick'); await q.wait(130); }
        await q.wait(700);
      }
      await banner(t(v.how === 'even' ? 'fin.mon.e.even' : v.how === 'count' ? 'fin.mon.e.byCount' : 'fin.mon.e.further', { name: v.win === null ? '' : host.name(v.win) }), v.how === 'further' ? t('fin.mon.e.furtherNote') : '');
    } else if (v.how === 'both') await banner(t('fin.mon.e.both'));
    await openAll(q);
    await q.wait(700);
    if (v.win !== null) {
      q.se(v.win === 0 ? 'fhxWin' : 'fhxLose');
      await banner(t(host.who(v.win) === 'hero' ? 'fin.mon.e.win' : 'fin.mon.e.lose', { name: host.name(1) }), t(`fin.mon.e.${v.how === 'slain' ? 'slain' : v.how === 'goal' ? 'goal' : v.how}Sub`), 1700, v.win === 0 ? 'mon.lost' : 'mon.won');
    }
    await end(q);
  }
  const p1 = () => v.ev?.side === 1;
  function caption(p: Side, text: string): void {
    const c = h('div', { class: `mo-cap ${p ? 'r' : 'l'}` }, text);
    el.append(c);
    setTimeout(() => c.remove(), 2400);
  }
  async function end(q: Seq): Promise<void> { await host.ready(); busy = false; if (!q.dead) host.next(); }
  async function first(q: Seq): Promise<void> {
    busy = false; seats = [];
    for (const [k, e] of nodes) if (k[0] === 's') { e.remove(); nodes.delete(k); }
    paint();
    const mine = v.pieces[0].map((_, i) => nodes.get(`0${i}`)!), their = v.pieces[1].map((_, i) => nodes.get(`1${i}`)!);
    for (const e of [...mine, ...their]) e.style.opacity = '0';
    for (const e of [...mine, ...their]) { q.se('finDrop2'); await q.play(e, [{ opacity: 0, transform: 'translateY(-240px)' }, { opacity: 1, transform: 'none' }], 170); }
    await q.wait(250);
    const coin = h('div', { class: 'mo-coin' }, h('b', null, t('fin.mon.whoFirst')));
    clear(show); show.className = 'mo-show on slim'; show.style.opacity = '1'; show.append(coin);
    q.se('fhxRoll');
    for (let i = 0; i < 7; i++) { coin.className = `mo-coin ${(i + v.first) % 2 ? 'r' : 'l'}`; await q.wait(110 + i * 28); }
    coin.className = `mo-coin ${v.first ? 'r' : 'l'} on`;
    coin.firstElementChild!.textContent = v.first === 0 ? t('fin.mon.firstMine') : t('fin.mon.firstFoe', { name: host.name(1) });
    q.se('finDrop'); shake(q, el, 6);
    await q.wait(1500);
    clear(show); show.className = 'mo-show';
    await end(q);
  }

  return {
    bg: MON_BG, el,
    update(nv) {
      const prev = v as MonView | undefined;
      v = nv;
      const key = `${v.phase}:${v.serial}`, changed = key !== seen;
      if (changed) {
        seen = key; sel = null; look = null; npcWait = 0;
        npcDue = v.phase === 'pick' ? 8 + Math.random() * 14 : v.phase === 'turn' && v.turn === 1 ? 1 + Math.random() * 1.7 : 999;
        if (v.phase === 'pick') { busy = false; field.querySelectorAll('.mo-down').forEach((e) => e.remove()); if (prev && prev.phase !== 'pick') { seats = []; pickSel = null; host.run(async (q) => { q.se('fhxOpen'); await q.wait(100); }); } }
        if (v.phase === 'first') { paint(); host.run(first); return; }
        if (v.phase === 'show') {
          // 開き直した時は、盤に駒が無いので先に並べる
          if (!nodes.size) { busy = false; paint(); }
          busy = true; turnBar.className = 'mo-turn'; turnBar.textContent = ''; svg.replaceChildren(); host.run((q) => play(q, prev)); return;
        }
        if (v.phase === 'turn' && v.turn === 0) se(v.pieces[1].some((a) => a.alive && !a.noc && a.x === 1) ? 'notice' : 'select');
      } else if (busy) return;
      paint();
      host.ui.timeoutMove = () => (v.phase === 'pick' && seats.length === MON_PICK ? { t: 'place', seats: seats.map((q, i) => ({ ...q, crown: seats.some((s) => s.crown) ? !!q.crown : i === 0 })) } : undefined);
    },
    tick() {
      if (!v || busy) return;
      npcWait += 0.2;
      if (v.phase === 'pick' && !v.set[1]) { if (v.set[0]) npcDue = Math.min(npcDue, npcWait + 1.6); if (npcWait >= npcDue) { npcDue = 999; host.npc(1, host.think(1)); } return; }
      if (v.phase === 'turn' && v.turn === 1 && npcWait >= npcDue) { npcDue = 999; host.npc(1, host.think(1)); }
      if (v.phase === 'turn' && v.turn === 0 && !steps().length) host.ui.submit({ t: 'pass' });
    },
  };
}
