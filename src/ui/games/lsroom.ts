/**
 * LAST SURVIVOR の小部屋（2026-12-13 本人の決定）：歩いて探す。
 * - 給水所：並んだ空の2Lペットボトルを「調べる」で1本手に取り、蛇口の前で「給水」を押している間だけ水がたまる。
 *   1本満タンでリュックへ。今回の量を汲み終わると蛇口が止まる（止まるまで何本か分からない）。
 * - 食糧庫：棚・ロッカー・段ボールなど6か所を「調べる」。中身は散らばっていて、空の所もある。調べ残した物は消える。
 * - 仮眠室：押し入れを「調べる」と、たまに毛布（休養 +10）。布団で「横になる」と休養 +40。
 * - どの部屋も1人。「口にする」でその場で飲み食いできる（誰にも見られない）。扉の前で下へ歩くか「部屋を出る」で卓へ。
 * 絵は段階①の仮（キャンバス）。正式な背景は依頼ZIP「小部屋4つ」。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { requestRender } from '../../display/renderGate';
import { t } from '../../i18n/i18n';
import { Input } from '../../input/InputState';
import { bagSum, emptyBag, lsFill, lsValid, LS_CAP, type Bag, type LsMove, type LsState } from '../../matches/ls';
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
/** 給水所：ボトルの棚と蛇口の前 */
const RACK = { x: 2, y: 2 };
const TAP = { x: 6, y: 2 };
const RACK_BOTTLES = 10;
/** 食糧庫：調べる所（x,y は絵の場所、stand は立つ所） */
const FOOD_SPOTS: { x: number; y: number; stand: { x: number; y: number }; kind: 'shelf' | 'locker' | 'cardboard' | 'crate' | 'sack' }[] = [
  { x: 2, y: 1, stand: { x: 2, y: 2 }, kind: 'shelf' },
  { x: 5, y: 1, stand: { x: 5, y: 2 }, kind: 'shelf' },
  { x: 9, y: 1, stand: { x: 9, y: 2 }, kind: 'locker' },
  { x: 0, y: 4, stand: { x: 1, y: 4 }, kind: 'cardboard' },
  { x: 11, y: 4, stand: { x: 10, y: 4 }, kind: 'crate' },
  { x: 0, y: 6, stand: { x: 1, y: 6 }, kind: 'sack' },
];
/** 仮眠室：布団と押し入れ */
const FUTON = { x: 5, y: 4 };
const CLOSET = { x: 11, y: 3, stand: { x: 10, y: 3 } };
const FILL_MS = 1500;
const SEARCH_MS = 1500;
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
  holding: boolean;
  fill: number;
  filling: boolean;
  /** 調べている・横になっている途中（s.t のこの時刻まで動けない） */
  until: number;
  doing: null | { kind: 'search' | 'nap'; spot: number };
  eat: Bag;
  layer: Layer;
  el: HTMLElement;
  key: string;
  bar?: HTMLElement;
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
      } else if (sp.kind === 'cardboard' || sp.kind === 'crate') {
        c.fillStyle = sp.kind === 'crate' ? '#6b4f2f' : '#a07a48';
        c.fillRect(x + 6, y + 10, T - 12, T - 18);
        c.fillStyle = 'rgba(0,0,0,0.25)';
        if (done) c.fillRect(x + 6, y + 6, T - 12, 10);
        else c.fillRect(x + 6, y + T / 2, T - 12, 3);
      } else {
        c.fillStyle = '#8a7a5a';
        c.beginPath(); c.ellipse(x + T / 2, y + T / 2 + 6, 24, done ? 12 : 22, 0, 0, Math.PI * 2); c.fill();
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
    inside = { room, holding: false, fill: 0, filling: false, until: 0, doing: null, eat: emptyBag(), layer, el, key: '' };
    setFieldRules({ room: LS_ROOM_ID[room], canStep: () => !!inside && !inside.doing && !inside.filling && !leaving, visible: () => true });
    paint(true);
    requestRender();
    await fade(false, 220);
  }
  async function leave() {
    if (!inside || leaving) return;
    leaving = true;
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
  function move(dt: number) {
    if (!inside || leaving) return;
    const p = hero();
    const r = p.inRoom;
    if (!r || p.out || s.phase !== 'rooms') { void leave(); return; }
    // 持ち時間切れ：取った物だけ持って出る
    if (host.left() <= 0) { void leave(); return; }
    if (inside.doing && s.t >= inside.until) {
      const d = inside.doing;
      inside.doing = null;
      if (d.kind === 'search') {
        const before = { ...p.got };
        host.submit({ t: 'search', spot: d.spot });
        const found = (['water', 'bread', 'cook'] as const).filter((it) => p.got[it] > before[it]).map((it) => `${itemName(it)}+${p.got[it] - before[it]}`);
        if (r.spots[d.spot]?.blanket) { say('毛布があった'); Sound.se('confirm'); }
        else if (found.length) { say(found.join(' ')); Sound.se('confirm'); }
        else { say('……空だ'); Sound.se('select'); }
      } else {
        host.submit({ t: 'nap' });
        say(`休養 +${conf.approved.value.rest + (r.blanket ? conf.provisional.blanket : 0)}`);
        Sound.se('confirm');
      }
      host.after();
      requestRender();
    }
    if (inside.filling) {
      if (!inside.holding || !near(TAP)) inside.filling = false;
      else {
        inside.fill = Math.min(1, inside.fill + dt / FILL_MS);
        if (inside.fill >= 1) {
          const before = p.got.water;
          host.submit({ t: 'fill' });
          host.after();
          if (p.got.water > before) {
            inside.holding = false;
            inside.fill = 0;
            inside.filling = false;
            say(bagSum(p.bag) >= LS_CAP && p.hand.water ? '水+1（リュックがいっぱい。手に持つ）' : '水+1');
            Sound.se('confirm');
          }
          requestRender();
        }
      }
    }
    // 扉の前で下へ歩くと出る
    const a = game.actors.hero.pos;
    const down = Input.isDown('down') || (Input.stickVector()?.y ?? 0) > 0.3;
    if (down && !inside.doing && a.y >= EXIT.y && Math.abs(a.x - EXIT.x) <= 0.6 && !game.actors.hero.step) { void leave(); return; }
    paint();
  }

  // ---- 部屋の中の操作（左上に様子、右に縦のボタン） ----
  function startFill() {
    if (!inside || inside.doing) return;
    const r = hero().inRoom;
    if (!r || !inside.holding || !near(TAP)) return;
    // 蛇口が止まっているか（押した時に分かる）
    if (r.tank <= 0 && !r.dry) {
      host.submit({ t: 'fill' });
      host.after();
      say('ゴボッ……水が止まった', 2000);
      Sound.se('error');
      paint(true);
      return;
    }
    if (r.dry) { say('もう出ない'); return; }
    inside.filling = true;
    say('ジャー……', 900);
  }
  function stopFill() {
    if (inside) inside.filling = false;
  }
  function searchAt(spot: number) {
    if (!inside || inside.doing) return;
    inside.doing = { kind: 'search', spot };
    inside.until = s.t + SEARCH_MS;
    say('ガサガサ……', SEARCH_MS);
    Sound.se('select');
  }
  function pickBottle() {
    if (!inside || inside.holding) return;
    inside.holding = true;
    inside.fill = 0;
    say('空のボトルを持った');
    Sound.se('select');
    requestRender();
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
    if (inside.room === 'water' && !inside.holding && near(RACK)) return { label: t('ls.rm.search'), run: pickBottle };
    if (inside.room === 'food') {
      const i = FOOD_SPOTS.findIndex((sp, k) => !r.spots[k]?.done && near(sp.stand));
      if (i >= 0) return { label: t('ls.rm.search'), run: () => searchAt(i) };
    }
    if (inside.room === 'rest' && r.spots[0] && !r.spots[0].done && near(CLOSET.stand)) return { label: t('ls.rm.search'), run: () => searchAt(0) };
    return null;
  }
  function paint(force = false) {
    if (!inside) return;
    const p = hero();
    const r = p.inRoom;
    if (!r) return;
    const sr = searchable();
    const canFill = inside.room === 'water' && inside.holding && near(TAP);
    const canNap = inside.room === 'rest' && !r.napped && Math.abs(game.actors.hero.pos.x - FUTON.x) <= 2 && Math.abs(game.actors.hero.pos.y - FUTON.y) <= 1;
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const key = `${sr ? 1 : 0}${canFill ? 1 : 0}${canNap ? 1 : 0}:${inside.holding}:${!!inside.doing}:${r.dry}:${bagSum(p.bag)}:${bagSum(p.hand)}:${JSON.stringify(inside.eat)}:${sec}:${r.napped}`;
    if (inside.bar) inside.bar.style.width = `${Math.round((inside.doing ? 1 - Math.max(0, inside.until - s.t) / (inside.doing.kind === 'nap' ? NAP_MS : SEARCH_MS) : inside.fill) * 100)}%`;
    if (!force && key === inside.key) return;
    inside.key = key;
    const room = inside.room;
    const status = inside.doing
      ? (inside.doing.kind === 'nap' ? t('ls.rm.napping') : t('ls.rm.searching'))
      : room === 'water'
        ? (r.dry ? t('ls.rm.dry') : inside.holding ? t('ls.rm.holding') : t('ls.rm.pick'))
        : room === 'food'
          ? t('ls.rm.foodHint', { n: r.spots.filter((x) => !x.done).length })
          : r.napped ? t('ls.rm.napped') : t('ls.rm.restHint');
    const showBar = inside.doing || (room === 'water' && inside.holding);
    const bar = h('i', { class: 'ls-rhud-fill' });
    inside.bar = showBar ? bar : undefined;
    const eatTxt = (['water', 'bread'] as const).filter((it) => inside!.eat[it] > 0).map((it) => `${itemName(it)}${inside!.eat[it]}`).join('・');
    const info = h('div', { class: 'ls-rhud-info' },
      h('div', { class: 'ls-rhud-head' }, h('b', null, roomName(room)), h('span', { class: `ls-rhud-time${sec <= 10 ? ' low' : ''}` }, t('ls.rm.left', { n: sec }))),
      h('div', { class: 'ls-rhud-status' }, status),
      showBar ? h('div', { class: 'ls-rhud-bar' }, bar) : null,
      h('div', { class: 'ls-rhud-bag' }, bagIcon('hero', lsFill(p.bag), p.hand), h('span', null, `${t('ls.bag')} ${bagSum(p.bag)}/${LS_CAP}`),
        ...(['water', 'bread', 'cook'] as const).filter((it) => p.got[it] > 0).map((it) => h('span', { class: 'ls-rhud-got' }, itemIcon(it, p.got[it])))),
      eatTxt ? h('div', { class: 'ls-rhud-eat' }, t('ls.rm.eatPlan', { items: eatTxt })) : null);
    const acts = h('div', { class: 'ls-rhud-acts' });
    if (sr) acts.append(button(sr.label, () => sr.run(), { kind: 'primary', disabled: !!inside.doing }));
    if (room === 'water') {
      const fillBtn = h('button', { class: `btn btn-primary ls-rhud-hold${canFill ? '' : ' off'}`, type: 'button', disabled: !canFill || r.dry }, h('span', null, t('ls.rm.fill')));
      fillBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); startFill(); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) fillBtn.addEventListener(ev, stopFill);
      acts.append(fillBtn);
    }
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
    if (inside) closeLayer(inside.layer);
    inside = null;
    for (const room of ['water', 'food', 'rest'] as const) {
      setWorldCanvas(`ls-${room}`, null);
      delete ROOMS[LS_ROOM_ID[room]];
    }
  }
  /** 開発版の自動確認用：調べる・給水を、近くまで歩かずに行う */
  function devAct(kind: 'pick' | 'fill' | 'search' | 'nap', spot = 0) {
    if (!inside) return;
    const a = game.actors.hero;
    const at = (q: { x: number; y: number }) => { a.pos.x = q.x; a.pos.y = q.y; a.path = []; a.step = undefined; };
    if (kind === 'pick') { at(RACK); pickBottle(); }
    else if (kind === 'fill') { at(TAP); startFill(); }
    else if (kind === 'search') { at(inside.room === 'rest' ? CLOSET.stand : FOOD_SPOTS[spot].stand); searchAt(spot); }
    else { at({ x: FUTON.x, y: FUTON.y + 1 }); nap(); }
    paint(true);
  }
  return { enter, leave, move, resume, dispose, devAct, stopFill, active: () => !!inside, room: () => inside?.room ?? null };
}
