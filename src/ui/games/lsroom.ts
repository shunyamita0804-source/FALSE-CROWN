/**
 * LAST SURVIVOR の小部屋（2026-12-13 本人の決定）：歩いて探す。
 * - 給水所：給水タンクを「調べる」と大きい画面。空の2Lペットボトルを蛇口の下に置き、「給水」を押している間だけ水が出る。
 *   1本満タンでリュックへ。今回の量を汲み終わると蛇口が止まる（止まるまで何本か分からない）。
 * - 食糧庫：棚・ロッカー・段ボールなど6か所。「調べる」と大きい画面で、手で物をどけて探し、見つけた物をタップで取る。
 *   空の所もある。取らなかった物・調べ残した所の物は消える。
 * - 仮眠室：押し入れも同じ大きい画面（たまに毛布＝休養 +10）。布団で「横になる」と休養 +40。
 * - どの部屋も1人。「口にする」でその場で飲み食いできる（誰にも見られない）。扉の前で下へ歩くか「部屋を出る」で卓へ。
 * 絵は段階①の仮（キャンバス）。正式な背景は依頼ZIP「小部屋4つ」。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { requestRender } from '../../display/renderGate';
import { t } from '../../i18n/i18n';
import { Input } from '../../input/InputState';
import { bagSum, emptyBag, lsFill, lsValid, LS_CAP, LS_ITEMS, type Bag, type LsItem, type LsMove, type LsState } from '../../matches/ls';
import conf from '../../data/ls.json';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { placeIn } from '../../world/sim';
import { button, closeLayer, fade, h, openLayer, type Layer } from '../dom';
import { setWorldCanvas } from '../worldcanvas';
import { bagIcon, itemIcon, itemName, roomName } from './ls';

export type LsSmallRoom = 'water' | 'food' | 'rest';
export const LS_ROOM_ID: Record<LsSmallRoom, string> = { water: 'ls_water', food: 'ls_food', rest: 'ls_rest' };
const W = 12;
const H = 8;
const T = 64;
/** 扉（下の壁の真ん中）。この前で下へ歩くと出る */
const EXIT = { x: 6, y: 6 };
/** 給水所：蛇口の前（ここで給水タンクを調べる） */
const TAP = { x: 6, y: 2 };
const RACK_BOTTLES = 10;
/** 食糧庫：調べる所（x,y は絵の場所、stand は立つ所） */
const FOOD_SPOTS: { x: number; y: number; stand: { x: number; y: number }; kind: 'shelf' | 'rack' | 'locker' }[] = [
  { x: 2, y: 1, stand: { x: 2, y: 2 }, kind: 'shelf' },
  { x: 5, y: 1, stand: { x: 5, y: 2 }, kind: 'shelf' },
  { x: 8, y: 1, stand: { x: 8, y: 2 }, kind: 'shelf' },
  { x: 10, y: 1, stand: { x: 10, y: 2 }, kind: 'locker' },
  { x: 0, y: 4, stand: { x: 1, y: 4 }, kind: 'rack' },
  { x: 11, y: 4, stand: { x: 10, y: 4 }, kind: 'rack' },
];
/** 仮眠室：布団と押し入れ */
const FUTON = { x: 5, y: 4 };
const CLOSET = { x: 11, y: 3, stand: { x: 10, y: 3 } };
const FILL_MS = 1500;
const NAP_MS = 1800;

export interface LsRoomHost {
  s: LsState;
  submit: (m: LsMove) => void;
  after: () => void;
  /** 部屋を出た後、共用部屋の扉の前へ戻す */
  backToCommon: (room: LsSmallRoom) => void;
  /** 持ち時間の残り（ミリ秒） */
  left: () => number;
}

interface Inside {
  room: LsSmallRoom;
  /** 蛇口の下にボトルを置いているか・たまり具合（0〜1） */
  holding: boolean;
  fill: number;
  /** 調べている・横になっている途中（s.t のこの時刻まで動けない） */
  until: number;
  doing: null | { kind: 'search' | 'nap'; spot: number };
  eat: Bag;
  layer: Layer;
  el: HTMLElement;
  key: string;
  bar?: HTMLElement;
}

/** 仮の絵（SVG）：壁付けの蛇口（クロムのハンドルに青い印）と 1L のペットボトル。正式な絵は依頼ZIP */
const FAUCET_SVG = `<svg viewBox="0 0 320 220" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="lsChrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f7f9"/><stop offset="0.35" stop-color="#b9c2c9"/><stop offset="0.55" stop-color="#eef2f4"/><stop offset="1" stop-color="#7d878f"/></linearGradient>
<linearGradient id="lsChromeV" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a949b"/><stop offset="0.4" stop-color="#f2f5f7"/><stop offset="0.7" stop-color="#bcc5cb"/><stop offset="1" stop-color="#6f7980"/></linearGradient></defs>
<rect x="0" y="40" width="34" height="110" rx="6" fill="#d9d4c8"/><ellipse cx="38" cy="95" rx="14" ry="34" fill="url(#lsChromeV)"/>
<rect x="46" y="78" width="120" height="34" rx="14" fill="url(#lsChrome)"/>
<rect x="120" y="44" width="40" height="44" rx="8" fill="url(#lsChromeV)"/>
<g class="ls-faucet-handle"><path d="M88 30 Q140 18 192 30 L188 44 Q140 36 92 44 Z" fill="url(#lsChrome)"/><rect x="132" y="24" width="16" height="24" rx="4" fill="url(#lsChromeV)"/><ellipse cx="140" cy="24" rx="9" ry="5" fill="#2f8fd8"/></g>
<path d="M160 82 Q238 80 242 140 L242 186 L222 186 L222 142 Q220 104 160 108 Z" fill="url(#lsChromeV)"/>
<rect x="218" y="184" width="28" height="12" rx="4" fill="#9aa3aa"/></svg>`;
const PET = { bodyTop: 74, bodyBottom: 262 };
function bottleSvg(kind: 'main' | 'spare'): string {
  const id = `lsPet${kind}${Math.floor(Math.random() * 1e6)}`;
  const ticks = kind === 'main' ? [0.25, 0.5, 0.75].map((f) => { const y = PET.bodyTop + (PET.bodyBottom - PET.bodyTop) * (1 - f); return `<line x1="104" x2="118" y1="${y}" y2="${y}" stroke="#ffffff" stroke-opacity="0.75" stroke-width="2"/><text x="122" y="${y + 5}" font-size="14" fill="#e8f3fb">${f === 0.5 ? '0.5L' : f === 0.25 ? '0.25' : '0.75'}</text>`; }).join('') : '';
  return `<svg viewBox="0 0 ${kind === 'main' ? 160 : 120} 280" xmlns="http://www.w3.org/2000/svg">
<defs><clipPath id="${id}"><path d="M44 10 h32 v18 q0 10 10 22 q26 22 26 52 v150 q0 20 -20 20 h-64 q-20 0 -20 -20 v-150 q0 -30 26 -52 q10 -12 10 -22 z"/></clipPath>
<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity="0.18"/><stop offset="0.25" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="0.45" stop-color="#ffffff" stop-opacity="0.12"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.3"/></linearGradient></defs>
<g clip-path="url(#${id})"><rect x="0" y="0" width="120" height="280" fill="#cfe3ef" fill-opacity="0.12"/>
<rect class="ls-pet-water" x="0" y="${PET.bodyBottom}" width="120" height="0" fill="#7cc4f2" fill-opacity="0.85"/>
<rect x="0" y="0" width="120" height="280" fill="url(#${id}g)"/>
<g stroke="#ffffff" stroke-opacity="0.35" stroke-width="2" fill="none"><path d="M16 120 h88"/><path d="M16 150 h88"/><path d="M16 200 h88"/><path d="M16 230 h88"/></g></g>
<path d="M44 10 h32 v18 q0 10 10 22 q26 22 26 52 v150 q0 20 -20 20 h-64 q-20 0 -20 -20 v-150 q0 -30 26 -52 q10 -12 10 -22 z" fill="none" stroke="#e8f3fb" stroke-opacity="0.85" stroke-width="3"/>
<rect x="40" y="0" width="40" height="16" rx="4" fill="#2f6fb0"/>${ticks}</svg>`;
}

export function lsRooms(host: LsRoomHost) {
  const s = host.s;
  const game = G.state!;
  let inside: Inside | null = null;
  let leaving = false;
  const hero = () => s.p.hero;
  const near = (p: { x: number; y: number }) => {
    const a = game.actors.hero.pos;
    return Math.abs(a.x - p.x) + Math.abs(a.y - p.y) <= 1;
  };
  const say = (text: string, ms = 1400) => { game.actors.hero.bubble = { text, until: game.simTime + ms }; requestRender(); };

  // ---- 部屋の形（競技の間だけ足す） ----
  for (const room of ['water', 'food', 'rest'] as const) {
    const id = LS_ROOM_ID[room];
    const block: [number, number, number, number][] = room === 'rest' ? [[FUTON.x - 1, FUTON.y, FUTON.x + 1, FUTON.y]] : [];
    ROOMS[id] = {
      id, name: roomName(room), floor: '1F', area: 'ground', theme: 'arena', w: W, h: H, belowHud: true,
      image: 'ui/cc/prototype', ghost: true, walk: [[1, 2, W - 2, H - 2]], block, doors: [], props: [], inspects: [], ambient: 1, spots: [{ x: EXIT.x, y: EXIT.y }],
    } as unknown as (typeof ROOMS)[string];
    setWorldCanvas(`ls-${room}`, {
      room: id,
      rect: { x: 0, y: 0, w: W * T, h: H * T },
      base: { w: W * T, h: H * T },
      depth: 0.1,
      get: () => ({ key: drawKey(room), draw: (c, w, hh) => draw(c, w, hh, room) }),
    });
  }

  function drawKey(room: LsSmallRoom): string {
    const r = hero().inRoom;
    if (!inside || inside.room !== room || !r) return `${room}:off`;
    return `${room}:${hero().got.water}:${inside.holding ? 1 : 0}:${r.dry ? 1 : 0}:${r.spots.map((x) => (x.done ? 1 : 0)).join('')}:${r.napped ? 1 : 0}`;
  }

  // ---- 仮の絵（朽ちた内装。ホラーにはしない） ----
  function draw(c: CanvasRenderingContext2D, w: number, hh: number, room: LsSmallRoom) {
    const r = hero().inRoom;
    c.fillStyle = '#1a2026';
    c.fillRect(0, 0, w, hh);
    const floor = c.createLinearGradient(0, 2 * T, 0, hh);
    floor.addColorStop(0, room === 'rest' ? '#3a3a42' : '#3e454b');
    floor.addColorStop(1, '#262c31');
    c.fillStyle = floor;
    c.fillRect(T, 2 * T - 6, w - 2 * T, hh - 3 * T + 6);
    c.strokeStyle = 'rgba(0,0,0,0.22)';
    c.lineWidth = 2;
    for (let y = 2 * T; y < hh - T; y += T) { c.beginPath(); c.moveTo(T, y); c.lineTo(w - T, y); c.stroke(); }
    for (let x = T; x <= w - T; x += T) { c.beginPath(); c.moveTo(x, 2 * T); c.lineTo(x, hh - T); c.stroke(); }
    // 上の壁・左右の壁・下の壁と扉
    c.fillStyle = '#2b333b';
    c.fillRect(0, 0, w, 2 * T - 6);
    c.fillRect(0, 0, T, hh);
    c.fillRect(w - T, 0, T, hh);
    c.fillRect(0, hh - T, w, T);
    c.fillStyle = '#4b555e';
    c.fillRect(T, 2 * T - 10, w - 2 * T, 6);
    c.fillStyle = '#59636b';
    c.fillRect(EXIT.x * T - 6, hh - T, T + 12, T);
    c.fillStyle = '#20262c';
    c.fillRect(EXIT.x * T + 4, hh - T + 6, T - 8, T - 6);
    c.fillStyle = 'rgba(90,70,50,0.16)';
    c.beginPath(); c.ellipse(3 * T, 5 * T, 70, 22, 0.2, 0, Math.PI * 2); c.fill();
    c.font = 'bold 20px sans-serif';
    c.textAlign = 'center';
    c.fillStyle = '#d8d2c2';
    c.fillText(roomName(room), w / 2, hh - T + 40);
    if (room === 'water') drawWater(c, r?.dry ?? false);
    else if (room === 'food') drawFood(c, r?.spots ?? []);
    else drawRest(c, r?.spots[0]?.done ?? false, r?.napped ?? false);
  }
  function drawWater(c: CanvasRenderingContext2D, dry: boolean) {
    // タンクと蛇口
    c.fillStyle = '#6f7d88';
    c.fillRect(5 * T - 8, 12, 2 * T + 16, 2 * T - 30);
    c.fillStyle = '#8b98a3';
    c.fillRect(5 * T, 20, 2 * T, 14);
    c.fillStyle = '#4c5963';
    c.fillRect(5 * T + 10, 50, 2 * T - 20, 50);
    c.fillStyle = '#b08a55';
    c.fillRect(TAP.x * T + 26, 2 * T - 26, 14, 22);
    if (!dry) { c.fillStyle = 'rgba(120,180,230,0.7)'; c.fillRect(TAP.x * T + 31, 2 * T - 4, 4, 10); }
    c.fillStyle = '#ffe2a8';
    c.font = '15px sans-serif';
    c.fillText(dry ? '止まった' : '給水タンク', TAP.x * T + 32, 40);
    // 空のペットボトルの棚
    const left = Math.max(0, RACK_BOTTLES - hero().got.water - (inside?.holding ? 1 : 0));
    c.fillStyle = '#4a3a2a';
    c.fillRect(T + 6, 2 * T - 54, 3 * T - 12, 46);
    for (let i = 0; i < RACK_BOTTLES; i++) {
      if (i >= left) continue;
      const x = T + 16 + (i % 5) * 34;
      const y = 2 * T - 52 + Math.floor(i / 5) * 22;
      c.fillStyle = 'rgba(210,230,245,0.85)';
      c.fillRect(x, y, 18, 20);
      c.fillStyle = '#3d7fc0';
      c.fillRect(x + 5, y - 4, 8, 5);
    }
  }
  function drawFood(c: CanvasRenderingContext2D, spots: { done: boolean }[]) {
    for (const [i, sp] of FOOD_SPOTS.entries()) {
      const done = spots[i]?.done ?? false;
      const x = sp.x * T;
      const y = sp.y * T;
      if (sp.kind === 'shelf') {
        c.fillStyle = '#5a4630';
        c.fillRect(x - T / 2 + 4, y - T + 10, 2 * T - 8, 2 * T - 26);
        c.fillStyle = '#3a2c1c';
        for (let k = 0; k < 3; k++) c.fillRect(x - T / 2 + 10, y - T + 18 + k * 30, 2 * T - 20, 4);
        if (!done) { c.fillStyle = '#a58a5a'; c.fillRect(x - 10, y - 20, 34, 20); c.fillRect(x + 30, y - 50, 26, 18); }
      } else if (sp.kind === 'locker') {
        c.fillStyle = '#5b6a74';
        c.fillRect(x + 4, y - T + 6, T - 8, 2 * T - 20);
        c.fillStyle = done ? '#20262b' : '#46535c';
        c.fillRect(x + 10, y - T + 14, T - 20, 2 * T - 36);
      } else {
        // 横の壁の縦長の棚
        c.fillStyle = '#5a4630';
        c.fillRect(x + 8, y - T + 6, T - 16, 2 * T + 40);
        c.fillStyle = '#3a2c1c';
        for (let k = 0; k < 4; k++) c.fillRect(x + 12, y - T + 30 + k * 34, T - 24, 4);
        if (!done) { c.fillStyle = '#a58a5a'; c.fillRect(x + 16, y - T + 12, 26, 16); c.fillRect(x + 18, y + 14, 24, 18); }
      }
      if (done) {
        c.fillStyle = 'rgba(10,14,18,0.8)';
        c.fillRect(x + 8, y + (sp.y === 1 ? -6 : 26), 48, 20);
        c.fillStyle = '#cfd6dc';
        c.font = '14px sans-serif';
        c.fillText('調べた', x + 32, y + (sp.y === 1 ? 9 : 41));
      }
    }
  }
  function drawRest(c: CanvasRenderingContext2D, closetDone: boolean, napped: boolean) {
    // ボロボロの敷布団
    c.fillStyle = '#8b8f9a';
    c.fillRect((FUTON.x - 1) * T + 6, FUTON.y * T + 6, 3 * T - 12, T - 12);
    c.fillStyle = '#6b6f7a';
    c.fillRect((FUTON.x - 1) * T + 10, FUTON.y * T + 10, 40, T - 20);
    if (napped) { c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect((FUTON.x - 1) * T + 6, FUTON.y * T + 6, 3 * T - 12, T - 12); }
    // 押し入れ
    c.fillStyle = '#6b5a44';
    c.fillRect(CLOSET.x * T, (CLOSET.y - 1) * T + 8, T, 2 * T + 40);
    c.fillStyle = closetDone ? '#2a2218' : '#8a7458';
    c.fillRect(CLOSET.x * T + 6, (CLOSET.y - 1) * T + 16, T - 12, 2 * T + 24);
  }

  // ---- 入る・出る ----
  async function enter(room: LsSmallRoom) {
    await fade(true, 260);
    placeIn(game, 'hero', LS_ROOM_ID[room], { x: EXIT.x, y: EXIT.y });
    game.actors.hero.pos.dir = 'up';
    const el = h('div', { class: 'ls-rhud' });
    const layer = openLayer(el, { name: 'lsRoomHud', modal: false, pausesClock: false });
    inside = { room, holding: false, fill: 0, until: 0, doing: null, eat: emptyBag(), layer, el, key: '' };
    setFieldRules({ room: LS_ROOM_ID[room], canStep: () => !!inside && !inside.doing && !close && !leaving, visible: () => true });
    paint(true);
    requestRender();
    await fade(false, 220);
  }
  async function leave() {
    if (!inside || leaving) return;
    leaving = true;
    // 大きい画面を開いたまま時間切れ：そこまでに取った物は持って出る
    if (close) close.finish();
    const room = inside.room;
    const eat = { ...inside.eat };
    const m: LsMove = { t: 'leave', eat };
    host.submit(lsValid(s, 'hero', m) ? m : { t: 'leave', eat: emptyBag() });
    host.after();
    Sound.se('latch');
    closeLayer(inside.layer);
    inside = null;
    await fade(true, 220);
    host.backToCommon(room);
    leaving = false;
    await fade(false, 220);
  }

  // ---- 毎フレーム ----
  function move(_dt: number) {
    if (!inside || leaving) return;
    const p = hero();
    const r = p.inRoom;
    if (!r || p.out || s.phase !== 'rooms') { void leave(); return; }
    // 持ち時間切れ：取った物だけ持って出る
    if (host.left() <= 0) { void leave(); return; }
    if (inside.doing && s.t >= inside.until) {
      inside.doing = null;
      host.submit({ t: 'nap' });
      host.after();
      say(`休養 +${conf.approved.value.rest + (r.blanket ? conf.provisional.blanket : 0)}`);
      Sound.se('confirm');
      requestRender();
    }
    close?.tick();
    // 扉の前で下へ歩くと出る
    const a = game.actors.hero.pos;
    const down = Input.isDown('down') || (Input.stickVector()?.y ?? 0) > 0.3;
    if (down && !close && !inside.doing && a.y >= EXIT.y && Math.abs(a.x - EXIT.x) <= 0.6 && !game.actors.hero.step) { void leave(); return; }
    paint();
  }

  // ---- 大きい画面（給水タンク・棚や箱の中） ----
  /** 今開いている大きい画面。finish で閉じる（取った物を確定） */
  let close: { finish: () => void; tick: () => void } | null = null;
  const timeTag = () => {
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    return h('span', { class: `ls-rhud-time${sec <= 10 ? ' low' : ''}` }, t('ls.rm.left', { n: sec }));
  };
  const bagLine = () => {
    const p = hero();
    return h('div', { class: 'ls-close-bag' }, bagIcon('hero', lsFill(p.bag), p.hand), h('span', null, `${t('ls.bag')} ${bagSum(p.bag)}/${LS_CAP}`),
      ...(['water', 'bread', 'cook'] as const).filter((it) => p.got[it] > 0).map((it) => h('span', { class: 'ls-rhud-got' }, itemIcon(it, p.got[it]))));
  };

  /** 給水タンク：下に空ボトルを置き、「給水」を押している間だけ水が出る。満タンでリュックへ */
  function waterView() {
    if (!inside || close) return;
    const ins = inside;
    const panel = h('div', { class: 'ls-close water' });
    const el = h('div', { class: 'ls-overlay' }, panel);
    let filling = false;
    let last = performance.now();
    let timer: number | undefined;
    const layer = openLayer(el, { name: 'lsClose', pausesClock: false, onCancel: () => finish() });
    const head = h('div', { class: 'ls-close-head' });
    const faucet = h('div', { class: 'ls-cw-faucet' });
    faucet.innerHTML = FAUCET_SVG;
    const stream = h('i', { class: 'ls-cw-stream' });
    const slot = h('div', { class: 'ls-cw-slot' });
    const spares = h('div', { class: 'ls-cw-spares' });
    const msg = h('div', { class: 'ls-close-msg' });
    const bag = h('div', { class: 'ls-cw-bagline' });
    const red = h('button', { class: 'ls-redbtn', type: 'button' }, h('i', { class: 'ls-redbtn-ic' }), h('b', null, t('ls.rm.fillShort')));
    const stage = h('div', { class: 'ls-cw-stage' },
      h('div', { class: 'ls-cw-left' }, faucet, stream, slot),
      h('div', { class: 'ls-cw-right' }, h('small', null, t('ls.rm.rack')), spares, red));
    // 蛇口の下のボトル（SVG。水の高さだけ書き換える）
    const bottle = h('div', { class: 'ls-cw-bottle' });
    bottle.innerHTML = bottleSvg('main');
    const water = () => bottle.querySelector('.ls-pet-water') as SVGRectElement | null;
    const setLevel = (f: number) => {
      const w = water();
      if (!w) return;
      const top = PET.bodyTop + (PET.bodyBottom - PET.bodyTop) * (1 - f);
      w.setAttribute('y', String(top));
      w.setAttribute('height', String(Math.max(0, PET.bodyBottom - top)));
    };
    const rackLeft = () => Math.max(0, RACK_BOTTLES - hero().got.water - (ins.holding ? 1 : 0));
    const headRow = () => head.replaceChildren(h('b', null, t('ls.rm.tank')), timeTag(), button('×', () => finish(), { small: true, kind: 'ghost', cls: 'ls-x' }));
    const render = () => {
      const r = hero().inRoom;
      headRow();
      faucet.classList.toggle('open', filling);
      stream.classList.toggle('on', filling);
      slot.replaceChildren(ins.holding ? bottle : h('span', { class: 'ls-cw-empty' }, t('ls.rm.slot')));
      setLevel(ins.fill);
      spares.replaceChildren(...Array.from({ length: rackLeft() }, () => {
        const b = h('button', { class: 'ls-cw-spare', type: 'button', disabled: ins.holding });
        b.innerHTML = bottleSvg('spare');
        b.addEventListener('click', () => { if (!ins.holding) { ins.holding = true; ins.fill = 0; Sound.se('select'); render(); } });
        return b;
      }));
      msg.textContent = r?.dry ? t('ls.rm.dry') : ins.holding ? t('ls.rm.holding') : t('ls.rm.pick');
      (red as HTMLButtonElement).disabled = !ins.holding || !!r?.dry;
      red.classList.toggle('on', filling);
      bag.replaceChildren(bagLine());
    };
    const start = () => {
      const r = hero().inRoom;
      if (!r || !ins.holding || filling) return;
      // 蛇口が止まっているか（ひねった時に分かる）
      if (r.tank <= 0) {
        if (!r.dry) { host.submit({ t: 'fill' }); host.after(); }
        faucet.classList.add('open');
        stream.classList.add('sputter');
        window.setTimeout(() => { stream.classList.remove('sputter'); faucet.classList.remove('open'); }, 900);
        Sound.se('error');
        render();
        return;
      }
      filling = true;
      last = performance.now();
      timer = window.setInterval(step, 50);
      render();
    };
    const stop = () => {
      if (!filling && timer === undefined) return;
      filling = false;
      if (timer !== undefined) { window.clearInterval(timer); timer = undefined; }
      render();
    };
    const step = () => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (!filling) return;
      ins.fill = Math.min(1, ins.fill + dt / FILL_MS);
      setLevel(ins.fill);
      if (ins.fill < 1) return;
      const p = hero();
      const before = p.got.water;
      host.submit({ t: 'fill' });
      host.after();
      stop();
      if (p.got.water > before) {
        Sound.se('confirm');
        bottle.classList.add('go');
        window.setTimeout(() => { bottle.classList.remove('go'); ins.holding = false; ins.fill = 0; render(); }, 420);
      }
      requestRender();
    };
    red.addEventListener('pointerdown', (e) => { e.preventDefault(); start(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) red.addEventListener(ev, stop);
    panel.append(head, stage, h('div', { class: 'ls-close-foot' }, bag, msg));
    function finish() {
      stop();
      closeLayer(layer);
      close = null;
      paint(true);
      requestRender();
    }
    let lastSec = -1;
    close = { finish, tick: () => { const sec = Math.ceil(host.left() / 1000); if (sec !== lastSec) { lastSec = sec; headRow(); } } };
    render();
  }

  /** 棚・箱・押し入れの中：手で物をどけて探し、見つけた物をタップで取る */
  /** どける物（場所ごとに違う） */
  const CLUTTER: Record<string, string[]> = {
    shelf: ['can', 'paper', 'box', 'bag', 'cloth'],
    rack: ['box', 'can', 'cushion', 'paper', 'bag'],
    locker: ['cloth', 'helmet', 'toolbox', 'boots', 'bag'],
    closet: ['futon', 'pillow', 'box', 'cloth', 'paper'],
  };
  const CLUTTER_POS = [[8, 7], [40, 7], [72, 7], [22, 53], [56, 53]];
  function spotView(spot: number) {
    if (!inside || close) return;
    const ins = inside;
    const r = hero().inRoom;
    const sp = r?.spots[spot];
    if (!r || !sp || sp.done) return;
    const kind = ins.room === 'rest' ? 'closet' : FOOD_SPOTS[spot].kind;
    // 中身を物の下に隠す（並びは場所ごとに決まる）
    const units: (LsItem | 'blanket')[] = [];
    for (const it of LS_ITEMS) for (let k = 0; k < sp.bag[it]; k++) units.push(it);
    if (sp.blanket) units.push('blanket');
    const junk = CLUTTER[kind];
    const under: (LsItem | 'blanket')[][] = junk.map(() => []);
    let x = (s.stage * 131 + spot * 17 + ins.room.length * 7) >>> 0;
    for (const u of units) { x = (x * 1103515245 + 12345) >>> 0; under[(x >>> 8) % junk.length].push(u); }
    const moved = junk.map(() => false);
    const taken: Bag = emptyBag();
    let blanket = false;
    let busy = false;
    const panel = h('div', { class: `ls-close spot ${kind}` });
    const el = h('div', { class: 'ls-overlay' }, panel);
    const layer = openLayer(el, { name: 'lsClose', pausesClock: false, onCancel: () => finish() });
    const hand = h('div', { class: 'ls-cf-hand' }, '✋');
    const field = h('div', { class: `ls-cf-stage ${kind}` });
    const head = h('div', { class: 'ls-close-head' });
    const msg = h('div', { class: 'ls-close-msg' });
    const foot = h('div', { class: 'ls-close-foot' });
    const title = t(`ls.rm.spot.${kind}`);
    const headRow = () => head.replaceChildren(h('b', null, title), timeTag(), button(t('ls.rm.done'), () => finish(), { small: true, kind: 'primary' }));
    const render = () => {
      headRow();
      field.replaceChildren(...junk.map((c, i) => {
        const [lx, ly] = CLUTTER_POS[i];
        const pos = `left:${lx}%;top:${ly}%`;
        if (!moved[i]) {
          const b = h('button', { class: `ls-cf-junk ${c}`, type: 'button', style: pos }, h('small', null, t(`ls.rm.junk.${c}`)));
          b.addEventListener('click', () => dig(i));
          return b;
        }
        const left = under[i];
        if (!left.length) return h('div', { class: 'ls-cf-none', style: pos }, t('ls.rm.nothing'));
        return h('div', { class: 'ls-cf-found', style: pos }, ...left.map((u, k) => {
          const b = h('button', { class: `ls-cf-item ${u}`, type: 'button' }, u === 'blanket' ? h('i', { class: 'ls-ic-blanket' }) : itemIcon(u), h('small', null, u === 'blanket' ? t('ls.rm.blanket') : itemName(u)));
          b.addEventListener('click', () => pick(i, k));
          return b;
        }));
      }), hand);
      const found = (['water', 'bread', 'cook'] as const).filter((it) => taken[it] > 0).map((it) => `${itemName(it)}${taken[it]}`);
      if (blanket) found.push(t('ls.rm.blanket'));
      msg.textContent = found.length ? t('ls.rm.took', { items: found.join('・') }) : t('ls.rm.digHint');
      foot.replaceChildren(bagLine());
    };
    const dig = (i: number) => {
      if (busy || moved[i]) return;
      busy = true;
      const [lx, ly] = CLUTTER_POS[i];
      hand.style.left = `${lx + 4}%`;
      hand.style.top = `${ly + 4}%`;
      hand.classList.add('grab');
      Sound.se('select');
      window.setTimeout(() => {
        hand.classList.remove('grab');
        moved[i] = true;
        busy = false;
        if (under[i].length) Sound.se('confirm');
        render();
      }, 650);
    };
    const pick = (i: number, k: number) => {
      const u = under[i][k];
      if (!u) return;
      under[i].splice(k, 1);
      if (u === 'blanket') blanket = true;
      else taken[u]++;
      Sound.se('confirm');
      render();
    };
    panel.append(head, field, msg, foot);
    function finish() {
      closeLayer(layer);
      close = null;
      if (lsValid(s, 'hero', { t: 'search', spot, take: taken, blanket })) {
        host.submit({ t: 'search', spot, take: { ...taken }, blanket });
        host.after();
      }
      const got = (['water', 'bread', 'cook'] as const).filter((it) => taken[it] > 0).map((it) => `${itemName(it)}+${taken[it]}`);
      if (blanket) got.push(t('ls.rm.blanket'));
      say(got.length ? got.join(' ') : '……何もなかった');
      paint(true);
      requestRender();
    }
    let lastSec = -1;
    close = { finish, tick: () => { const sec = Math.ceil(host.left() / 1000); if (sec !== lastSec) { lastSec = sec; headRow(); } } };
    render();
  }

  function nap() {
    if (!inside || inside.doing) return;
    inside.doing = { kind: 'nap', spot: -1 };
    inside.until = s.t + NAP_MS;
    say('横になった……', NAP_MS);
  }
  /** 今できる「調べる」：一番近い物 */
  function searchable(): { label: string; run: () => void } | null {
    if (!inside) return null;
    const r = hero().inRoom;
    if (!r) return null;
    if (inside.room === 'water' && near(TAP)) return { label: t('ls.rm.search'), run: waterView };
    if (inside.room === 'food') {
      const i = FOOD_SPOTS.findIndex((sp, k) => !r.spots[k]?.done && near(sp.stand));
      if (i >= 0) return { label: t('ls.rm.search'), run: () => spotView(i) };
    }
    if (inside.room === 'rest' && r.spots[0] && !r.spots[0].done && near(CLOSET.stand)) return { label: t('ls.rm.search'), run: () => spotView(0) };
    return null;
  }
  function paint(force = false) {
    if (!inside) return;
    const p = hero();
    const r = p.inRoom;
    if (!r) return;
    const sr = searchable();
    const canNap = inside.room === 'rest' && !r.napped && Math.abs(game.actors.hero.pos.x - FUTON.x) <= 2 && Math.abs(game.actors.hero.pos.y - FUTON.y) <= 1;
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const key = `${sr ? 1 : 0}${canNap ? 1 : 0}:${inside.holding}:${!!inside.doing}:${r.dry}:${bagSum(p.bag)}:${bagSum(p.hand)}:${JSON.stringify(inside.eat)}:${sec}:${r.napped}:${r.spots.map((x) => (x.done ? 1 : 0)).join('')}`;
    if (inside.bar) inside.bar.style.width = `${Math.round((inside.doing ? 1 - Math.max(0, inside.until - s.t) / NAP_MS : 0) * 100)}%`;
    if (!force && key === inside.key) return;
    inside.key = key;
    const room = inside.room;
    const status = inside.doing
      ? t('ls.rm.napping')
      : room === 'water'
        ? (r.dry ? t('ls.rm.dry') : t('ls.rm.waterHint'))
        : room === 'food'
          ? t('ls.rm.foodHint', { n: r.spots.filter((x) => !x.done).length })
          : r.napped ? t('ls.rm.napped') : t('ls.rm.restHint');
    const bar = h('i', { class: 'ls-rhud-fill' });
    inside.bar = inside.doing ? bar : undefined;
    const eatTxt = (['water', 'bread'] as const).filter((it) => inside!.eat[it] > 0).map((it) => `${itemName(it)}${inside!.eat[it]}`).join('・');
    const info = h('div', { class: 'ls-rhud-info' },
      h('div', { class: 'ls-rhud-head' }, h('b', null, roomName(room)), h('span', { class: `ls-rhud-time${sec <= 10 ? ' low' : ''}` }, t('ls.rm.left', { n: sec }))),
      h('div', { class: 'ls-rhud-status' }, status),
      inside.doing ? h('div', { class: 'ls-rhud-bar' }, bar) : null,
      h('div', { class: 'ls-rhud-bag' }, bagIcon('hero', lsFill(p.bag), p.hand), h('span', null, `${t('ls.bag')} ${bagSum(p.bag)}/${LS_CAP}`),
        ...(['water', 'bread', 'cook'] as const).filter((it) => p.got[it] > 0).map((it) => h('span', { class: 'ls-rhud-got' }, itemIcon(it, p.got[it])))),
      eatTxt ? h('div', { class: 'ls-rhud-eat' }, t('ls.rm.eatPlan', { items: eatTxt })) : null);
    const acts = h('div', { class: 'ls-rhud-acts' });
    if (sr) acts.append(button(sr.label, () => sr.run(), { kind: 'primary', disabled: !!inside.doing }));
    if (canNap) acts.append(button(t('ls.rm.nap'), nap, { kind: 'primary', disabled: !!inside.doing }));
    if (p.bag.water + p.bag.bread + p.hand.water + p.hand.bread > 0) acts.append(button(t('ls.rm.eat'), () => void eatPanel(), { disabled: !!inside.doing }));
    acts.append(button(t('ls.room.leave'), () => void leave(), { disabled: !!inside.doing }));
    inside.el.replaceChildren(info, acts);
  }
  /** その場で口にする数（出る時にまとめて。小部屋の中は誰にも見えない） */
  function eatPanel(): Promise<void> {
    return new Promise((res) => {
      if (!inside) { res(); return; }
      const p = hero();
      const eat = { ...inside.eat };
      const panel = h('div', { class: 'ls-room' });
      const el = h('div', { class: 'ls-overlay' }, panel);
      const layer = openLayer(el, { name: 'lsEat', pausesClock: false, onCancel: () => { closeLayer(layer); res(); } });
      const render = () => {
        const rows = (['water', 'bread'] as const).filter((it) => p.bag[it] + p.hand[it] > 0).map((it) => {
          const max = p.bag[it] + p.hand[it];
          return h('div', { class: 'ls-decl' }, itemIcon(it), h('span', null, itemName(it)),
            button('－', () => { if (eat[it] > 0) { eat[it]--; render(); } }, { small: true, disabled: eat[it] <= 0, cls: 'ls-step-btn' }),
            h('b', null, String(eat[it])),
            button('＋', () => { if (eat[it] < max) { eat[it]++; render(); } }, { small: true, disabled: eat[it] >= max, cls: 'ls-step-btn' }));
        });
        panel.replaceChildren(h('h2', null, t('ls.rm.eat')), h('div', { class: 'ls-note' }, t('ls.room.eatNote')), h('div', { class: 'ls-row' }, ...rows),
          h('div', { class: 'ls-row' }, button(t('ls.rm.eatOk'), () => { if (inside) inside.eat = { ...eat }; closeLayer(layer); paint(true); res(); }, { kind: 'primary' })));
      };
      render();
    });
  }

  /** 保存から再開した時：部屋の中にいたら、そのまま中から */
  function resume(): boolean {
    const p = hero();
    const room = p.room as LsSmallRoom;
    if (s.phase !== 'rooms' || !p.alive || p.out || !p.inRoom || !(room in LS_ROOM_ID)) return false;
    void enter(room);
    return true;
  }
  function dispose() {
    if (close) close.finish();
    if (inside) closeLayer(inside.layer);
    inside = null;
    for (const room of ['water', 'food', 'rest'] as const) {
      setWorldCanvas(`ls-${room}`, null);
      delete ROOMS[LS_ROOM_ID[room]];
    }
  }
  /** 開発版の自動確認用：調べる所の前まで飛んで、大きい画面を開く・横になる */
  function devAct(kind: 'open' | 'nap', spot = 0) {
    if (!inside) return;
    const a = game.actors.hero;
    const at = (q: { x: number; y: number }) => { a.pos.x = q.x; a.pos.y = q.y; a.path = []; a.step = undefined; };
    if (kind === 'open') {
      if (inside.room === 'water') { at(TAP); waterView(); }
      else if (inside.room === 'rest') { at(CLOSET.stand); spotView(0); }
      else { at(FOOD_SPOTS[spot].stand); spotView(spot); }
    } else { at({ x: FUTON.x, y: FUTON.y + 1 }); nap(); }
    paint(true);
  }
  return { enter, leave, move, resume, dispose, devAct, active: () => !!inside, room: () => inside?.room ?? null };
}
