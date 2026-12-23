/**
 * クラウン・バンクの会議の画面（ゲームホール）。卓を囲む7人と大画面のチャット、席を立って受付室へ歩く動き。
 * 引きの画（2026-12-23 本人「もう少し引きの絵に」）：卓の全体と7人の座り姿が、切れずに入る大きさにしてある。
 * 席と扉の行き来は、ふつうの速さで見せる（様子を見て疑えるように）。早くするのは、中継しない時の部屋の中だけ。
 */
import { Sound, type SeName } from '../../audio/audio';
import { assetUrl, charFolder } from '../../assets/registry';
import type { CharId } from '../../data/characters';
import type { CbankBackCue, CbankGoCue } from '../../matches/cbank';
import { t } from '../../i18n/i18n';
import { faceUrl, portraitUrl } from '../art';
import { h } from '../dom';
import type { CbkClock } from './cbankscene';

/** 席：0 番が主人公（手前の真ん中・後ろ姿）、左右に3人ずつ。x・y は座り絵の左上、px・py は名札 */
interface Seat { x: number; y: number; w: number; px: number; py: number; r?: boolean }
const SEATS: Seat[] = [
  { x: 382, y: 268, w: 80, px: 506, py: 376 },
  { x: 164, y: 160, w: 70, px: 272, py: 236 }, { x: 112, y: 192, w: 77, px: 246, py: 276 }, { x: 60, y: 232, w: 84, px: 240, py: 320 },
  { x: 610, y: 160, w: 70, px: 572, py: 236, r: true }, { x: 655, y: 192, w: 77, px: 598, py: 276, r: true }, { x: 700, y: 232, w: 84, px: 604, py: 320, r: true },
];
/** 5〜7人の座り方（人数が少ない時は、左右の奥から詰める） */
const PLACE: Record<number, number[]> = { 7: [0, 1, 2, 3, 6, 5, 4], 6: [0, 1, 2, 3, 6, 5], 5: [0, 2, 3, 6, 5] };
const DOOR = { x: 722, y: 172 };
const SPEED = 165;

export interface SeatState { away?: boolean; fell?: boolean; now?: boolean; order?: number; time?: number | null; watched?: boolean }
export type CbkHall = ReturnType<typeof createCbkHall>;

export function createCbkHall(env: { clock: CbkClock; gender: 'm' | 'f'; players: CharId[]; name: (id: CharId) => string }) {
  const { clock, players } = env, { wait } = clock;
  const se = (n: SeName, volume = 1) => Sound.se(n, { volume });
  const url = (p: string) => assetUrl(p) ?? '';
  const seatOf = new Map<CharId, Seat>();
  players.forEach((p, i) => seatOf.set(p, SEATS[(PLACE[players.length] ?? PLACE[7])[i]]));

  const chat = h('div', { class: 'cbk-chat' }), clockEl = h('div', { class: 'cbk-timer' }), nx = h('div', { class: 'cbk-nx' }, '▼'), sideEl = h('div', { class: 'cbk-side' }), big = h('div', { class: 'cbk-big' });
  const screen = h('div', { class: 'cbk-screen' }, chat, nx, h('div', { class: 'cbk-sidebox' }, clockEl, sideEl), big);
  const rdoor = h('img', { class: 'cbk-rdoor', src: url('props/hall/door_reception_closed'), alt: '' }) as HTMLImageElement;
  const seats = new Map<CharId, HTMLElement>(), plates = new Map<CharId, HTMLElement>(), votes = new Map<CharId, HTMLElement>();
  const nodes: HTMLElement[] = [];
  for (const p of players) {
    const s = seatOf.get(p)!, me = p === 'hero', H = s.w * (400 / 264);
    const el = h('div', { class: `cbk-seat${s.r ? ' r' : ''}${me ? ' me' : ''}`, style: `left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${H}px;z-index:${me ? 40 : 10 + Math.round((s.y + H) / 20)}` },
      me ? null : h('img', { class: 'ch', src: url('cbank/ch_l'), alt: '' }), h('img', { class: 'ps', src: url(`cbank/seat/${charFolder(p, env.gender)}`) || url('cbank/seat/hero_m'), alt: '' }), me ? h('img', { class: 'cb', src: url('cbank/ch_b'), alt: '' }) : null);
    const plate = h('div', { class: `cbk-plate${me ? ' me' : ''}`, style: `left:${s.px}px;top:${s.py}px` });
    const v = h('u', { class: 'cbk-vote', style: `left:${s.x + s.w / 2}px;top:${s.y - (me ? 4 : 6)}px` }); v.hidden = true;
    seats.set(p, el); plates.set(p, plate); votes.set(p, v); nodes.push(el, plate, v);
  }
  const pic = h('div'), fx = h('b'), walker = h('div', { class: 'cbk-walker' }, h('span'), pic, fx); walker.hidden = true;
  const el = h('div', { class: 'cbk-hall', style: `background-image:url("${url('cbank/hall')}")` }, rdoor, screen, h('img', { class: 'cbk-table', src: url('cbank/tbl'), alt: '' }), nodes, walker);

  /** 席の札（順番・中にいた秒数）と、空席・落ちた人 */
  function tokens(st: Partial<Record<CharId, SeatState>>): void {
    for (const p of players) {
      const q = st[p] ?? {}, pl = plates.get(p)!;
      seats.get(p)!.classList.toggle('away', !!(q.away || q.fell));
      pl.className = `cbk-plate${p === 'hero' ? ' me' : ''}${q.fell ? ' fell' : ''}${q.now ? ' now' : ''}`;
      pl.replaceChildren(...([q.order && !q.fell ? h('em', null, String(q.order)) : null, h('span', null, env.name(p)), q.fell ? h('i', null, t('cbank.hall.fell')) : q.time ? h('i', { class: q.watched ? 'seen' : '' }, t('cbank.sec', { n: q.time })) : null].filter(Boolean) as HTMLElement[]));
    }
  }
  function showVotes(v: Partial<Record<CharId, boolean>> | null): void {
    for (const [p, e] of votes) { const y = v?.[p]; e.hidden = y === undefined; if (y !== undefined && !e.hidden) { e.textContent = t(y ? 'cbank.vote.yes' : 'cbank.vote.no'); e.className = `cbk-vote${y ? ' y' : ''}`; } }
  }
  /** 大画面のチャットに1つ足す。who が null の時は進行の文 */
  function post(who: CharId | null, text: string, ex = 'normal'): void {
    for (const e of seats.values()) e.classList.remove('talk');
    if (who === null) chat.append(h('div', { class: 'sys' }, text));
    else {
      chat.append(h('div', { class: `msg${who === 'hero' ? ' me' : ''}` }, h('i', null, h('img', { src: who === 'hero' ? faceUrl('hero') : portraitUrl(who, ex), class: who === 'hero' ? 'fc' : '', alt: '' })), h('div', null, h('b', null, env.name(who)), h('p', null, text))));
      const s = seats.get(who); if (s && !s.classList.contains('away')) { void s.offsetWidth; s.classList.add('talk'); }
    }
    while (chat.children.length > 30) chat.firstChild!.remove();
    chat.scrollTop = 1e6;
  }
  function bigText(...c: (HTMLElement | string)[]): void { big.replaceChildren(h('div', null, ...c)); big.hidden = false; }
  const bigOff = () => { big.hidden = true; };

  // ---------- 席を立つ・戻る。小さい絵が、卓の奥を通って受付室の扉へ ----------
  type Dir = 'down' | 'up' | 'left' | 'right';
  const at = { x: 0, y: 0, dir: 'down' as Dir, step: null as number | null, hop: 0 };
  function put(): void {
    const s = 0.36 + Math.max(0, at.y - DOOR.y) / 200 * 0.24, col = { down: 0, up: 1, left: 2, right: 3 }[at.dir], sheet = at.step === null;
    walker.style.transform = `translate(${at.x}px,${at.y}px) scale(${s})`; walker.style.zIndex = String(10 + Math.round(at.y / 20));
    pic.style.top = `${-240 - at.hop}px`; pic.classList.toggle('w', !sheet);
    pic.style.backgroundPosition = `${-(sheet ? col : at.step! % 4) * 192}px ${-(sheet ? 0 : col) * 256}px`;
  }
  let job = 0;
  type P = { x: number; y: number };
  async function go(to: P, speed: number, me: number, face?: Dir): Promise<void> {
    const x0 = at.x, y0 = at.y, dx = to.x - x0, dy = to.y - y0, D = Math.hypot(dx, dy) / speed * 1000;
    if (D < 1) return;
    at.dir = face ?? (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down');
    let st = -1;
    await clock.tween(D, (k) => { if (me !== job) return; at.x = x0 + dx * k; at.y = y0 + dy * k; const n = Math.floor((k * D) / 1000 * (speed / 22)); if (n !== st) { st = n; at.step = n; if (n % 2 === 0) se('step', 0.55); } put(); }, 'lin');
    if (me === job) { at.step = null; put(); }
  }
  function route(p: CharId): P[] {
    const s = seatOf.get(p)!, foot = { x: s.x + s.w / 2, y: s.y + s.w * 1.32 };
    if (p === 'hero') return [{ x: 470, y: 388 }, { x: 812, y: 388 }, { x: 812, y: 214 }, { x: DOOR.x, y: 188 }];
    if (s.r) return [{ x: s.x + s.w + 6, y: foot.y }, { x: Math.min(822, s.x + s.w + 14), y: 206 }, { x: DOOR.x, y: 188 }];
    return [{ x: s.x - 4, y: foot.y }, { x: Math.max(26, s.x - 12), y: 196 }, { x: 250, y: 190 }, { x: DOOR.x, y: 188 }];
  }
  const door = (o: boolean) => { rdoor.src = url(`props/hall/door_reception_${o ? 'open' : 'closed'}`); se(o ? 'doorOpen' : 'doorClose', 0.6); };
  const dress = async (p: CharId) => {
    const f = charFolder(p, env.gender), a = url(`characters/${f}/stand@2x`), b = url(`characters/${f}/walk@2x`);
    pic.style.setProperty('--stand', `url("${a}")`); pic.style.setProperty('--walk', `url("${b}")`);
    await Promise.all([a, b].map((u) => { const i = new Image(); i.src = u; return i.decode().catch(() => undefined); }));
  };
  const effect = (cls: string) => { fx.className = cls; };
  let coming: Promise<void> = Promise.resolve();

  /** 席を立って、扉の中へ入る。cue＝出がけの様子 */
  async function leave(p: CharId, cue?: CbankGoCue | null): Promise<void> {
    await coming;
    const me = ++job, R = route(p); await dress(p); effect('');
    Object.assign(at, R[0], { dir: 'down', step: null, hop: 0 }); put(); walker.hidden = false; seats.get(p)!.classList.add('away'); se('creak', 0.35);
    if (cue === 'hesitate') { await wait(700, false); at.dir = 'up'; put(); await wait(520, false); at.dir = 'down'; put(); await wait(620, false); } else await wait(260, false);
    const sp = cue === 'hurry' ? SPEED * 1.75 : SPEED;
    for (const q of R.slice(1)) { if (me !== job) return; await go(q, sp, me); }
    if (me !== job) return;
    if (cue === 'lookback') { at.dir = 'left'; put(); await wait(520, false); at.dir = 'down'; put(); await wait(820, false); }
    at.dir = 'up'; put(); door(true); await wait(300, false); await go({ x: DOOR.x, y: DOOR.y - 6 }, 70, me);
    if (me === job) { walker.hidden = true; door(false); }
  }
  /** 扉から出て、席に着く。cue＝戻った時の様子 */
  function back(p: CharId, cue?: CbankBackCue | null): Promise<void> {
    coming = (async () => {
      const me = ++job, R = route(p).reverse(); await dress(p); effect(cue === 'sweat' ? 'sweat' : '');
      Object.assign(at, { x: DOOR.x, y: DOOR.y - 6, dir: 'down', step: null, hop: 0 }); put(); door(true); walker.hidden = false; await wait(260, false);
      await go(R[0], 70, me); if (me !== job) return; door(false);
      const sp = cue === 'fast' ? SPEED * 1.6 : SPEED;
      if (cue === 'glad') for (let i = 0; i < 2; i++) await clock.tween(260, (k) => { at.hop = Math.sin(k * Math.PI) * 34; put(); }, 'lin');
      if (cue === 'pocket') { await wait(260, false); effect('pocket'); await wait(900, false); effect(''); }
      for (const [i, q] of R.slice(1).entries()) {
        if (me !== job) return;
        await go(q, sp, me);
        // 目を合わせない：みんなの方を向かず、壁の方へ顔をそらす
        if (cue === 'gaze' && i === 0) { at.dir = 'up'; put(); await wait(950, false); }
        if (cue === 'pocket' && i === 0) { effect('pocket'); await wait(620, false); effect(''); }
      }
      if (me !== job) return;
      walker.hidden = true; effect(''); seats.get(p)!.classList.remove('away'); se('creak', 0.3);
    })();
    return coming;
  }
  function reset(): void { job++; walker.hidden = true; effect(''); rdoor.src = url('props/hall/door_reception_closed'); coming = Promise.resolve(); }
  /** 大画面に寄って、中継の画面へ移る */
  async function zoom(): Promise<void> { el.classList.add('zoom'); se('lsTermBoot', 0.8); await wait(620, false); el.hidden = true; el.classList.remove('zoom'); }

  big.hidden = true; nx.hidden = true; clockEl.hidden = true;
  return { el, tokens, showVotes, post, bigText, bigOff, big, nx, sideEl, clockEl, leave, back, reset, zoom, get coming() { return coming; }, clearChat: () => chat.replaceChildren() };
}
