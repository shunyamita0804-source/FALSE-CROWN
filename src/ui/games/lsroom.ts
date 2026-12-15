/**
 * ラスト・サバイバルの小部屋（2026-12-13 本人の決定）：歩いて探す。
 * 12-14 極寒で部屋を 16×10 に広げ、手広く探さないと集めきれない形にした（背景・手前の壁・出口は建物 A）。持ち時間は90秒（本人 12-14）で、全部は回りきれない。
 * - 給水所：奥の壁にタンク3基。基ごとに入っている量と出の速さが違い、空の基もある（どれが多いかは汲むまで分からない）。
 *   タンクを「調べる」と大きい画面。空のペットボトルを蛇口の下に置き、「給水」を押している間だけ水が出る。1本満タンでリュックへ。
 * - 食糧庫：奥の棚3・左の壁のロッカー2・右の壁の棚2・床の木箱2の9か所。「調べる」と大きい画面で、手で物をどけて探し、見つけた物をタップで取る。
 *   物は9か所に薄く散らばり、空の所も多い。取らなかった物・調べ残した所の物は消える。
 * - 備品室：奥の壁に布物の棚・鉄のロッカー・衣装ケースを3組（9か所）。カイロ・上着（薄手／厚手）・毛布・暖房。見つけた上着はその場で「着る」。
 * - どの部屋も1人。「口にする」でその場で飲み食い・カイロを使える（誰にも見られない）。手前の壁の扉の前で下へ歩くと共用部屋へ（「部屋を出る」のボタンはない、12-14 本人）。
 * 部品は建物② B2 の寒い版（食糧庫の棚・ロッカー・木箱、給水タンク ふつう/空）と備品室の家具。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { requestRender } from '../../display/renderGate';
import { t } from '../../i18n/i18n';
import { Input } from '../../input/InputState';
import { bagSum, emptyBag, lsFill, lsValid, LS_CAP, LS_CONF, LS_ITEMS, LS_USE, type Bag, type LsItem, type LsMove, type LsState } from '../../matches/ls';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { placeIn } from '../../world/sim';
import { button, closeLayer, fade, h, openLayer, type Layer } from '../dom';
import { redButton } from '../redbtn';
import { setWorldCanvas } from '../worldcanvas';
import { frontDoor, lsArt, put } from './lsart';
import { bagIcon, hidArt, hidName, itemArtBig, itemIcon, itemName, lsG4, lsShowGain, roomName, useText } from './ls';

export type LsSmallRoom = 'water' | 'food' | 'supply';
export const LS_ROOM_ID: Record<LsSmallRoom, string> = { water: 'ls_water', food: 'ls_food', supply: 'ls_supply' };
const SMALL: LsSmallRoom[] = ['water', 'food', 'supply'];
const W = 16;
const H = 10;
const T = 64;
/** 扉（下の壁の真ん中）。この前で下へ歩くと出る */
const EXIT = { x: 8, y: 8 };
/** 給水所：タンク3基の前（ここで調べる） */
const TAPS = [{ x: 3, y: 3 }, { x: 8, y: 3 }, { x: 13, y: 3 }];
/** 替えのボトル（背景の棚に3本×2段。1回に汲める量は多くて5本） */
const RACK_BOTTLES = 6;
type SpotKind = 'shelf' | 'rack' | 'locker' | 'crate' | 'slocker' | 'cloth' | 'case';
/** 調べる所（x,y は絵の足元のマス、stand は立つ所）。中の大きい画面は ls_cf_bg_<kind> */
interface Spot { x: number; y: number; stand: { x: number; y: number }; kind: SpotKind; /** 床の真ん中の物は反対側からも調べられる（12-15 本人） */ stand2?: { x: number; y: number } }
/** 食糧庫の9か所：奥の棚3（立つ y=3）・左の壁のロッカー2・右の壁の棚2・床の木箱2（12-15 本人：入口から離して2マス奥へ・前からも後ろからも調べる） */
const FOOD_SPOTS: Spot[] = [
  { x: 3, y: 2, stand: { x: 3, y: 3 }, kind: 'shelf' },
  { x: 8, y: 2, stand: { x: 8, y: 3 }, kind: 'shelf' },
  { x: 13, y: 2, stand: { x: 13, y: 3 }, kind: 'shelf' },
  { x: 1, y: 4, stand: { x: 2, y: 4 }, kind: 'locker' },
  { x: 1, y: 6, stand: { x: 2, y: 6 }, kind: 'locker' },
  { x: 14, y: 4, stand: { x: 13, y: 4 }, kind: 'rack' },
  { x: 14, y: 6, stand: { x: 13, y: 6 }, kind: 'rack' },
  { x: 6, y: 4, stand: { x: 6, y: 5 }, stand2: { x: 6, y: 3 }, kind: 'crate' },
  { x: 10, y: 4, stand: { x: 10, y: 5 }, stand2: { x: 10, y: 3 }, kind: 'crate' },
];
/** 備品室の9か所（12-14 本人「棚どうしが近くてどれを調べるか分からない・背景に溶ける」→間隔を空け、食糧庫のように左右と床にも分けた）：
 *  奥の壁に鉄のロッカー3（2マス幅、間に3マス）・左の壁ぎわに布物の棚2・右の壁ぎわに衣装ケース2・床の真ん中の左右に棚とケース1つずつ（下から調べる） */
const SUPPLY_SPOTS: Spot[] = [
  { x: 2, y: 2, stand: { x: 2, y: 3 }, kind: 'slocker' },
  { x: 7, y: 2, stand: { x: 7, y: 3 }, kind: 'slocker' },
  { x: 12, y: 2, stand: { x: 12, y: 3 }, kind: 'slocker' },
  { x: 1, y: 4, stand: { x: 2, y: 4 }, kind: 'cloth' },
  { x: 1, y: 6, stand: { x: 2, y: 6 }, kind: 'cloth' },
  { x: 14, y: 4, stand: { x: 13, y: 4 }, kind: 'case' },
  { x: 14, y: 6, stand: { x: 13, y: 6 }, kind: 'case' },
  { x: 5, y: 6, stand: { x: 5, y: 7 }, stand2: { x: 5, y: 5 }, kind: 'cloth' },
  { x: 10, y: 6, stand: { x: 10, y: 7 }, stand2: { x: 10, y: 5 }, kind: 'case' },
];
const spotsOf = (room: LsSmallRoom) => (room === 'supply' ? SUPPLY_SPOTS : FOOD_SPOTS);
/** 床・壁ぎわの物のマスは歩けない */
const BLOCK: Record<LsSmallRoom, [number, number, number, number][]> = {
  water: [],
  food: [[1, 4, 1, 4], [1, 6, 1, 6], [14, 4, 14, 4], [14, 6, 14, 6], [6, 4, 6, 4], [10, 4, 10, 4]],
  supply: [[1, 4, 1, 4], [1, 6, 1, 6], [14, 4, 14, 4], [14, 6, 14, 6], [5, 6, 5, 6], [10, 6, 10, 6]],
};
const FILL_MS = 1500;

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
  eat: Bag;
  layer: Layer;
  el: HTMLElement;
  key: string;
}

/** 小部屋の大画面の絵（public/assets/ui/ls/、依頼ZIP「LAST SURVIVOR 小部屋の大画面」v1） */
const ART = (name: string) => `${import.meta.env.BASE_URL}assets/ui/ls/${name}.webp`;
const art = (name: string, cls?: string) => h('img', { class: cls, src: ART(name), alt: '' });
/** 替えのボトルの位置（論理 px、背景の2段の棚板に合わせる） */
const SPARE_AT: [number, number][] = [[730, 12], [830, 12], [930, 12], [730, 152], [830, 152], [930, 152]];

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
  for (const room of SMALL) {
    const id = LS_ROOM_ID[room];
    const block = BLOCK[room];
    ROOMS[id] = {
      id, name: roomName(room), floor: '1F', area: 'ground', theme: 'arena', w: W, h: H, belowHud: true,
      image: 'ui/cc/prototype', ghost: true, walk: [[1, 3, W - 2, H - 2]], block, doors: [], props: [], inspects: [], ambient: 1, spots: [{ x: EXIT.x, y: EXIT.y }],
    } as unknown as (typeof ROOMS)[string];
    setWorldCanvas(`ls-${room}`, {
      room: id,
      rect: { x: 0, y: 0, w: W * T, h: H * T },
      base: { w: W * T, h: H * T },
      depth: 0.1,
      get: () => ({ key: drawKey(room), draw: (c, w, hh) => draw(c, w, hh, room) }),
    });
  }

  /** 出口のそば（扉が開く） */
  const nearExit = () => { const a = game.actors.hero?.pos; return !!inside && !!a && a.y >= EXIT.y - 1.2 && Math.abs(a.x - EXIT.x) <= 1.6; };
  function drawKey(room: LsSmallRoom): string {
    const r = hero().inRoom;
    if (!inside || inside.room !== room || !r) return `${room}:off`;
    return `${room}:${nearExit() ? 1 : 0}:${hero().got.water}:${inside.holding ? 1 : 0}:${r.dry ? 1 : 0}:${(r.tdry ?? []).map((x) => (x ? 1 : 0)).join('')}:${r.spots.map((x) => (x.done ? 1 : 0)).join('')}:${(r.lit ?? []).map((x) => (x ? 1 : 0)).join('')}`;
  }

  // ---- 部屋の絵（依頼ZIP「小部屋3つの中」v1、public/assets/ui/ls/field/<room>/） ----
  function draw(c: CanvasRenderingContext2D, w: number, hh: number, room: LsSmallRoom) {
    const r = hero().inRoom;
    if (!put(c, lsArt(room, 'bg_cold'), 0, 0, w, hh)) {
      c.fillStyle = '#2b333b';
      c.fillRect(0, 0, w, hh);
    }
    if (room === 'water') drawWater(c, r?.tdry ?? (r?.dry ? [true, true, true] : []));
    else drawSpots(c, room, r?.spots ?? [], r?.lit);
    // 手前の壁と出口
    put(c, lsArt(room, 'front_cold'), 0, hh - T, w, T);
    frontDoor(c, EXIT.x * T + 32, hh - T, hh, nearExit() ? 1 : 0, t('ls.room.toCommon'));
  }
  /** 替えの空きボトルの置き場（左の2基の間の壁の棚） */
  const RACK_AT: [number, number][] = [[302, 140], [334, 140], [366, 140], [302, 164], [334, 164], [366, 164]];
  function drawWater(c: CanvasRenderingContext2D, tdry: boolean[]) {
    put(c, lsArt('water', 'bottle_rack'), 280, 132, 150, 54);
    const left = Math.max(0, RACK_BOTTLES - hero().got.water - (inside?.holding ? 1 : 0));
    const bottle = lsArt('water', 'rack_bottle');
    for (let i = 0; i < Math.min(left, RACK_AT.length); i++) put(c, bottle, RACK_AT[i][0], RACK_AT[i][1], 16, 22);
    TAPS.forEach((q, k) => {
      // 段階③：漏れているタンク（床に水たまり、全員に同じ絵）
      const leaking = hero().inRoom?.leak === k && !tdry[k];
      put(c, lsArt('water', tdry[k] ? 'tank_dry' : leaking ? 'tank_leak' : 'tank_normal'), q.x * T + 32 - 80, 3 * T - 136, 160, 136);
      if (leaking) tag(c, t('ls.rm.tagLeak'), q.x * T + 32, 3 * T + 8);
      if (tdry[k]) tag(c, t('ls.rm.tagDry'), q.x * T + 32, 3 * T + 8);
    });
  }
  /** 調べる所の絵（足元のマス x,y に下をそろえる） */
  function drawSpots(c: CanvasRenderingContext2D, room: LsSmallRoom, spots: { done: boolean }[], lit?: boolean[]) {
    // 奥の物から描く（左右の壁・床の物は下の段ほど手前）
    const list = spotsOf(room).map((sp, i) => ({ sp, i })).sort((a, b) => a.sp.y - b.sp.y);
    for (const { sp, i } of list) {
      const done = spots[i]?.done ?? false;
      const bottom = (sp.y + 1) * T;
      const cx = sp.x * T + 32;
      shadow(c, sp, bottom, cx);
      switch (sp.kind) {
        case 'shelf': put(c, lsArt('food', done ? 'shelf_done' : 'shelf_full'), cx - 64, bottom - 120 - 4, 128, 120); break;
        case 'locker': put(c, lsArt('food', done ? 'locker_open' : 'locker_closed'), sp.x * T, bottom - 120, 64, 120); break;
        case 'rack': put(c, lsArt('food', done ? 'rack_done' : 'rack_full'), sp.x * T, bottom - 176, 64, 176, true); break;
        case 'crate': put(c, lsArt('food', done ? 'crate_done' : 'crate_full'), cx - 48, bottom - 80, 96, 80); break;
        case 'slocker': put(c, lsArt('supply', done ? 'slocker_open' : 'slocker_closed'), sp.x * T, bottom - 176 - 4, 128, 176); break;
        case 'cloth': put(c, lsArt('supply', done ? 'cloth_done' : 'cloth_full'), sp.x * T, bottom - 128 - 4, 64, 128); break;
        case 'case': put(c, lsArt('supply', done ? 'case_open' : 'case_closed'), sp.x * T, bottom - 112 - 4, 64, 112); break;
      }
      if (done) tag(c, t('ls.rm.tagDone'), sp.kind === 'slocker' ? sp.x * T + 64 : cx, sp.y <= 2 ? bottom - 14 : bottom + 6);
      // 懐中電灯で照らした：物の入っている所に、黄色い光の輪と札（中身と数は出ない。2026-12-15）
      else if (lit?.[i]) {
        const lx = sp.kind === 'slocker' ? sp.x * T + 64 : cx, ly = bottom - 60;
        c.save();
        const g = c.createRadialGradient(lx, ly, 6, lx, ly, 86);
        g.addColorStop(0, 'rgba(255,226,140,0.55)');
        g.addColorStop(1, 'rgba(255,226,140,0)');
        c.fillStyle = g;
        c.fillRect(lx - 90, ly - 90, 180, 180);
        c.restore();
        tag(c, t('ls.rm.tagLit'), lx, sp.y <= 2 ? bottom - 14 : bottom + 6);
      }
    }
  }
  /** 物の足元の影（床に落ちる影と奥の壁への影）で背景から浮かせる */
  function shadow(c: CanvasRenderingContext2D, sp: Spot, bottom: number, cx: number) {
    const wide = sp.kind === 'slocker' || sp.kind === 'shelf';
    const w = wide ? 132 : sp.kind === 'crate' ? 100 : 70;
    const x = sp.kind === 'slocker' ? sp.x * T + 64 : cx;
    c.save();
    // 奥の壁の影（四角）はやめた：切り抜き忘れの黒い四角に見える（12-15 本人）。床の影だけ
    const g = c.createRadialGradient(x + 6, bottom - 4, 4, x + 6, bottom - 4, w * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(x + 6, bottom - 4, w * 0.62, 16, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  /** 小さな札（調べた・止まった） */
  function tag(c: CanvasRenderingContext2D, text: string, x: number, y: number) {
    c.font = '14px sans-serif';
    const tw = c.measureText(text).width + 14;
    c.fillStyle = 'rgba(10,14,18,0.78)';
    c.fillRect(x - tw / 2, y - 11, tw, 22);
    c.fillStyle = '#e6ecf0';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, x, y);
    c.textBaseline = 'alphabetic';
  }

  // ---- 入る・出る ----
  async function enter(room: LsSmallRoom) {
    await fade(true, 260);
    // 暗転の間に競技が終わった（部屋の形が消えた）時は入らない
    if (!ROOMS[LS_ROOM_ID[room]]) { await fade(false, 200); return; }
    placeIn(game, 'hero', LS_ROOM_ID[room], { x: EXIT.x, y: EXIT.y });
    game.actors.hero.pos.dir = 'up';
    const el = h('div', { class: 'ls-rhud ls-rhud-room' });
    const layer = openLayer(el, { name: 'lsRoomHud', modal: false, pausesClock: false });
    inside = { room, holding: false, fill: 0, eat: emptyBag(), layer, el, key: '' };
    setFieldRules({ room: LS_ROOM_ID[room], canStep: () => !!inside && !close && !leaving, visible: () => true });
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
    const before = lsG4(hero().g);
    host.submit(lsValid(s, 'hero', m) ? m : { t: 'leave', eat: emptyBag() });
    // 12-15 本人：部屋の中で口にした分のゲージの上がり方を大画面で（共用部屋に戻ってから）
    if (bagSum(eat) > 0) { const after = lsG4(hero().g); window.setTimeout(() => void lsShowGain(t('ls.gain.room'), [{ id: 'hero', before, after }]), 700); }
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
    if (!p.inRoom || p.out || s.phase !== 'rooms') { void leave(); return; }
    // 持ち時間切れ：取った物だけ持って出る
    if (host.left() <= 0) { void leave(); return; }
    close?.tick();
    // 扉の前で下へ歩くと出る
    const a = game.actors.hero.pos;
    const down = Input.isDown('down') || (Input.stickVector()?.y ?? 0) > 0.3;
    if (down && !close && a.y >= EXIT.y && Math.abs(a.x - EXIT.x) <= 0.6 && !game.actors.hero.step) { void leave(); return; }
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
      ...LS_ITEMS.filter((it) => p.got[it] > 0).map((it) => h('span', { class: 'ls-rhud-got' }, itemIcon(it, p.got[it]))));
  };

  /** 給水タンク：下に空ボトルを置き、赤い丸ボタンを押している間だけ水が出る。満タンでリュックへ（絵は依頼ZIP v1、配置は preview_layout.json） */
  function waterView(tk = 0) {
    if (!inside || close) return;
    const ins = inside;
    // 古いセーブ（タンク1基）は tank のまま
    const r0 = hero().inRoom;
    const multi = !!r0?.tanks;
    const tankDry = () => { const r = hero().inRoom; return !r || r.dry || (multi && !!r.tdry?.[tk]); };
    const tankLeft = () => { const r = hero().inRoom; return !r ? 0 : multi ? (r.tanks?.[tk] ?? 0) : r.tank; };
    const fillMs = FILL_MS * (multi ? (r0?.flow?.[tk] ?? 1) : 1);
    const fillMove = (): LsMove => (multi ? { t: 'fill', tank: tk } : { t: 'fill' });
    const panel = h('div', { class: 'ls-close water' });
    const el = h('div', { class: 'ls-overlay' }, panel);
    let filling = false;
    let last = performance.now();
    let timer: number | undefined;
    let frame = 0;
    let frameAt = 0;
    let pour = 0;
    const layer = openLayer(el, { name: 'lsClose', pausesClock: false, onCancel: () => finish() });
    const head = h('div', { class: 'ls-close-head' });
    const faucet = h('div', { class: 'ls-cw-faucet' }, art('ls_faucet_closed', 'closed'), art('ls_faucet_open', 'open'));
    const stream = art('ls_water_stream_1', 'ls-cw-stream');
    const sputter = art('ls_water_sputter_1', 'ls-cw-sputter');
    // 段階③：漏れているタンクは蛇口の根元から水が漏れる（ls_cw_leak は大画面と同じ大きさの重ね絵）
    const leak = art('ls_cw_leak', 'ls-cw-leak');
    const leaking = () => { const r = hero().inRoom; return !!r && r.leak === tk && !r.leaked && !tankDry(); };
    const splash = art('ls_water_splash_1', 'ls-cw-splash');
    const water = art('ls_pet_water', 'water');
    const bottle = h('div', { class: 'ls-cw-bottle' }, art('ls_pet_back'), water, art('ls_pet_front'), art('ls_pet_cap', 'cap'));
    const empty = h('span', { class: 'ls-cw-empty' }, t('ls.rm.slot'));
    const spares = h('div', { class: 'ls-cw-spares' });
    const msg = h('div', { class: 'ls-close-msg' });
    const bag = h('div', { class: 'ls-cw-bagline' });
    const red = redButton(t('ls.rm.fillShort'), { icon: 'water', cls: 'ls-cw-red' });
    const stage = h('div', { class: 'ls-cw-stage', style: `background-image:url(${ART('ls_cw_bg')})` }, leak, faucet, empty, bottle, stream, sputter, splash, spares, red.el);
    // 水は ls_pet_water だけを下から切る（224×392 の画素で上端 27・下端 377）
    const setLevel = (f: number) => {
      const top = 377 - 350 * Math.max(0, Math.min(1, f));
      water.style.clipPath = `inset(${((top / 392) * 100).toFixed(2)}% 0 ${(((392 - 377) / 392) * 100).toFixed(2)}% 0)`;
    };
    const rackLeft = () => Math.max(0, RACK_BOTTLES - hero().got.water - (ins.holding ? 1 : 0));
    const headRow = () => head.replaceChildren(h('b', null, multi ? t('ls.rm.tankN', { n: tk + 1 }) : t('ls.rm.tank')), timeTag(), button('×', () => finish(), { small: true, kind: 'ghost', cls: 'ls-x' }));
    const render = () => {
      const r = hero().inRoom;
      headRow();
      faucet.classList.toggle('open', filling);
      stream.classList.toggle('on', filling);
      splash.classList.toggle('on', filling);
      bottle.classList.toggle('on', ins.holding);
      bottle.classList.toggle('full', ins.holding && ins.fill >= 1);
      empty.classList.toggle('on', !ins.holding);
      setLevel(ins.fill);
      const n = rackLeft();
      spares.replaceChildren(...SPARE_AT.slice(0, n).map(([x, y]) => {
        const b = h('button', { class: 'ls-cw-spare', type: 'button', disabled: ins.holding, style: `left:${x}px;top:${y}px` }, art('ls_pet_spare'));
        b.addEventListener('click', () => { if (!ins.holding) { ins.holding = true; ins.fill = 0; Sound.se('lsBottle'); render(); } });
        return b;
      }));
      leak.classList.toggle('on', leaking());
      msg.textContent = tankDry() ? t(r?.dry ? 'ls.rm.dry' : 'ls.rm.dryOne') : leaking() ? t('ls.rm.leaking') : r?.leak === tk && r.leaked ? t('ls.rm.leaked') : '';  // 手順の説明は出さない（12-14 本人の試遊）
      red.setDisabled(!ins.holding || tankDry());
      red.setOn(filling);
      bag.replaceChildren(bagLine());
    };
    const frames = (now: number) => {
      if (now - frameAt < 70) return;
      frameAt = now;
      frame = (frame + 1) % 3;
      stream.src = ART(`ls_water_stream_${frame + 1}`);
      splash.src = ART(`ls_water_splash_${(frame % 2) + 1}`);
    };
    const start = () => {
      const r = hero().inRoom;
      if (!r || !ins.holding || filling) return;
      // 蛇口が止まっているか（ひねった時に分かる）：ゴボッと途切れて止まる
      if (tankLeft() <= 0) {
        if (!tankDry()) { host.submit(fillMove()); host.after(); }
        faucet.classList.add('open');
        sputter.classList.add('on');
        sputter.src = ART('ls_water_sputter_1');
        window.setTimeout(() => { sputter.src = ART('ls_water_sputter_2'); }, 100);
        window.setTimeout(() => { sputter.classList.remove('on'); faucet.classList.remove('open'); }, 400);
        Sound.se('lsSputter');
        render();
        return;
      }
      Sound.se('lsFaucet');
      filling = true;
      last = performance.now();
      timer = window.setInterval(step, 35);
      // 注ぐ音（ボトル1本の間、1.4 秒ごとに重ねる）
      Sound.se('lsFill', { volume: 0.8 });
      pour = window.setInterval(() => filling && Sound.se('lsFill', { volume: 0.8 }), 1400);
      render();
    };
    const stop = () => {
      if (!filling && timer === undefined) return;
      filling = false;
      window.clearInterval(pour);
      if (timer !== undefined) { window.clearInterval(timer); timer = undefined; }
      render();
    };
    const step = () => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (!filling) return;
      frames(now);
      ins.fill = Math.min(1, ins.fill + dt / fillMs);
      setLevel(ins.fill);
      if (ins.fill < 1) return;
      const p = hero();
      const before = p.got.water;
      host.submit(fillMove());
      host.after();
      stop();
      if (p.got.water > before) {
        Sound.se('lsCap');
        // キャップを閉めてから 0.12 秒待ち、リュックへ
        bottle.classList.add('full');
        window.setTimeout(() => bottle.classList.add('go'), 120);
        window.setTimeout(() => { bottle.classList.remove('go'); ins.holding = false; ins.fill = 0; render(); }, 380);
      }
      requestRender();
    };
    red.el.addEventListener('pointerdown', (e) => { e.preventDefault(); start(); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) red.el.addEventListener(ev, stop);
    panel.append(head, stage, h('div', { class: 'ls-close-foot' }, bag, msg));
    // 漏れの滴る音（大画面を開いている間）
    const drip = window.setInterval(() => { if (leaking()) Sound.se('lsLeak', { volume: 0.7 }); }, 3200);
    if (leaking()) Sound.se('lsLeak', { volume: 0.7 });
    function finish() {
      stop();
      window.clearInterval(drip);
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
    slocker: ['sweater', 'hanger', 'boots', 'helmet', 'bag'],
    cloth: ['sheet', 'cloth', 'sweater', 'pillow', 'box'],
    case: ['sweater', 'sheet', 'hanger', 'cloth', 'paper'],
    crate: ['paper', 'box', 'can', 'cushion', 'bag'],
  };
  /** がらくたの位置（論理 px の左端。上の段 3 つ・下の段 2 つ）と棚板の上面（背景 1136×400 の座標） */
  const CLUTTER_X = [115, 483, 851, 299, 667];
  const JUNK = { w: 170, h: 104 };
  /** 棚板の上面（上の段・下の段）。極寒の 3 種は絵の棚板・底に合わせた */
  const SHELF_Y: Record<string, [number, number]> = { closet: [184, 374], slocker: [206, 366], cloth: [100, 342], case: [250, 345], crate: [190, 335] };
  const shelfY = (kind: string, i: number) => (SHELF_Y[kind] ?? [160, 374])[i < 3 ? 0 : 1];
  /** 見つけた物の絵（乾パン2種・調理する物3種は場所ごとに決まる） */
  const unitArt = (u: LsItem, seed: number) =>
    u === 'bread' ? ART(['ls_item_bread_can', 'ls_item_bread_bag'][seed % 2]) : u === 'cook' ? ART(['ls_item_cook_meat', 'ls_item_cook_fish', 'ls_item_cook_egg'][seed % 3]) : itemArtBig(u);
  function spotView(spot: number) {
    if (!inside || close) return;
    const ins = inside;
    const r = hero().inRoom;
    const sp = r?.spots[spot];
    if (!r || !sp || sp.done) return;
    const kind = spotsOf(ins.room)[spot].kind;
    // 中身を物の下に隠す（並びは場所ごとに決まる）
    const units: LsItem[] = [];
    for (const it of LS_ITEMS) for (let k = 0; k < sp.bag[it]; k++) units.push(it);
    const junk = CLUTTER[kind];
    const under: { u: LsItem; a: string }[][] = junk.map(() => []);
    let x = (s.stage * 131 + spot * 17 + ins.room.length * 7) >>> 0;
    for (const u of units) { x = (x * 1103515245 + 12345) >>> 0; under[(x >>> 8) % junk.length].push({ u, a: unitArt(u, x >>> 16) }); }
    // 隠しアイテム（12-15）：奥の物の下に1つ。どけて見つけ、タップでポケットへ（見逃すと取れない）
    const hidAt = sp.hid ? ((x >>> 4) % junk.length) : -1;
    let hidTaken = false;
    const moved = junk.map(() => false);
    const taken: Bag = emptyBag();
    let busy = false;
    // 停電で懐中電灯が無いと、棚の中が暗く、どけるのに時間がかかる（12-15 本人：真っ暗にはしない）
    const darkNow = !!s.teams.find((g) => g.ids.includes('hero'))?.dark && !((s.p.hero.light ?? 0) > 0);
    const slow = darkNow ? ((LS_CONF.provisional as { alarm?: { darkSearch?: number } }).alarm?.darkSearch ?? 1.6) : 1;
    const panel = h('div', { class: `ls-close spot ${kind}${darkNow ? ' dark' : ''}` });
    const el = h('div', { class: 'ls-overlay' }, panel);
    const layer = openLayer(el, { name: 'lsClose', pausesClock: false, onCancel: () => finish() });
    Sound.se(kind === 'locker' || kind === 'slocker' ? 'lsLocker' : kind === 'crate' ? 'lsCrate' : kind === 'case' ? 'lsCase' : 'lsRustle');
    const hand = h('div', { class: 'ls-cf-hand' }, art('ls_hand_open', 'open'), art('ls_hand_grab', 'grab'));
    const field = h('div', { class: 'ls-cf-stage', style: `background-image:url(${ART(`ls_cf_bg_${kind}`)})` });
    const head = h('div', { class: 'ls-close-head' });
    const msg = h('div', { class: 'ls-close-msg' });
    const foot = h('div', { class: 'ls-close-foot' });
    const title = t(`ls.rm.spot.${kind}`);
    const box = (i: number) => `left:${CLUTTER_X[i]}px;top:${shelfY(kind, i) - JUNK.h + 2}px`;
    const headRow = () => head.replaceChildren(h('b', null, title), timeTag(), button(t('ls.rm.done'), () => finish(), { small: true, kind: 'primary' }));
    const render = () => {
      headRow();
      field.replaceChildren(...junk.map((c, i) => {
        if (!moved[i]) {
          const b = h('button', { class: 'ls-cf-junk', type: 'button', style: box(i), 'aria-label': t(`ls.rm.junk.${c}`) }, art(`ls_junk_${c}`));
          b.addEventListener('click', () => dig(i));
          return b;
        }
        const left = under[i];
        const hidHere = i === hidAt && !hidTaken && sp.hid;
        if (!left.length && !hidHere) return h('div', { class: 'ls-cf-none', style: box(i) }, art('ls_cf_nothing'), h('small', null, t('ls.rm.nothing')));
        const hb = hidHere ? h('button', { class: 'ls-cf-item ls-cf-hid', type: 'button' }, h('img', { src: hidArt(sp.hid!), alt: '' }), h('small', null, hidName(sp.hid!))) : null;
        hb?.addEventListener('click', () => pickHid());
        return h('div', { class: `ls-cf-found n${Math.min(3, left.length + (hb ? 1 : 0))}`, style: box(i) }, ...left.map((o, k) => {
          const b = h('button', { class: `ls-cf-item ${o.u}`, type: 'button' }, h('img', { src: o.a, alt: '' }), h('small', null, itemName(o.u)));
          b.addEventListener('click', () => pick(i, k));
          return b;
        }), hb);
      }), hand);
      const found = LS_ITEMS.filter((it) => taken[it] > 0).map((it) => `${itemName(it)}${taken[it]}`);
      msg.textContent = found.length ? t('ls.rm.took', { items: found.join('・') }) : '';  // 手順の説明は出さない（12-14 本人の試遊）
      foot.replaceChildren(bagLine());
    };
    // 手：がらくたの下の真ん中へ動き、つかんで横へどかす
    const dig = (i: number) => {
      if (busy || moved[i]) return;
      busy = true;
      hand.style.left = `${CLUTTER_X[i] + JUNK.w / 2 - 48}px`;
      hand.style.top = `${shelfY(kind, i) - 70}px`;
      Sound.se(kind === 'locker' || kind === 'slocker' || kind === 'crate' ? 'lsMetal' : 'lsRustle');
      const target = field.children[i] as HTMLElement | undefined;
      window.setTimeout(() => {
        hand.classList.add('grab');
        target?.classList.add('away');
      }, 300 * slow);
      window.setTimeout(() => {
        hand.classList.remove('grab');
        hand.style.left = '';
        hand.style.top = '';
        moved[i] = true;
        busy = false;
        if (under[i].length) Sound.se('select');
        render();
      }, 680 * slow);
    };
    const pickHid = () => {
      if (hidTaken || !sp.hid) return;
      hidTaken = true;
      Sound.se('deskEffect');
      say(t('ls.rm.hidFound', { item: hidName(sp.hid) }));
      render();
    };
    const pick = (i: number, k: number) => {
      const o = under[i][k];
      if (!o) return;
      under[i].splice(k, 1);
      taken[o.u]++;
      Sound.se('lsTake');
      render();
    };
    panel.append(head, field, msg, foot);
    function finish() {
      closeLayer(layer);
      close = null;
      if (lsValid(s, 'hero', { t: 'search', spot, take: taken })) {
        host.submit({ t: 'search', spot, take: { ...taken }, hid: hidTaken });
        host.after();
      }
      const got = LS_ITEMS.filter((it) => taken[it] > 0).map((it) => `${itemName(it)}+${taken[it]}`);
      // 原案500（食糧庫・備品室で見つけた時のつぶやき）：目立つ物か、何もなかった・満杯の時だけ。見つけた数は先に出す
      const p = s.p.hero;
      const top = (['spoiled', 'heater', 'can', 'cook', 'blanket', 'coat2', 'coat1', 'kairo'] as LsItem[]).find((it) => taken[it] > 0);
      const mono = !got.length ? `ls.mono.found.none.${spot % 3}` : bagSum(p.bag) + bagSum(p.hand) >= LS_CAP ? 'ls.mono.found.full' : top ? `ls.mono.found.${top}` : '';
      say(got.length ? got.join(' ') : t(mono));
      if (got.length && mono) window.setTimeout(() => say(t(mono), 1800), 1500);
      paint(true);
      requestRender();
    }
    let lastSec = -1;
    close = { finish, tick: () => { const sec = Math.ceil(host.left() / 1000); if (sec !== lastSec) { lastSec = sec; headRow(); } } };
    render();
    if (darkNow) say(t('ls.rm.dark'));
  }

  /** 立つ所が隣までの中で一番近い物（隣り合う立つ所があるので、真上に立っている物を優先） */
  function nearest(list: { q: { x: number; y: number }; ok: boolean }[]): number {
    const a = game.actors.hero.pos;
    let best = -1;
    let bd = 99;
    list.forEach((o, i) => {
      if (!o.ok || !near(o.q)) return;
      const d = Math.abs(a.x - o.q.x) + Math.abs(a.y - o.q.y);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  /** 今できる「調べる」：一番近い物 */
  function searchable(): { label: string; run: () => void } | null {
    if (!inside) return null;
    const r = hero().inRoom;
    if (!r) return null;
    if (inside.room === 'water') {
      const k = nearest(TAPS.map((q, i) => ({ q, ok: !(r.tdry?.[i]) || !r.tanks })));
      if (k >= 0) return { label: t('ls.rm.search'), run: () => waterView(k) };
    }
    if (inside.room === 'food' || inside.room === 'supply') {
      const sps = spotsOf(inside.room);
      const list = sps.flatMap((sp, k) => [sp.stand, ...(sp.stand2 ? [sp.stand2] : [])].map((q) => ({ q, k, ok: !!r.spots[k] && !r.spots[k].done })));
      const j = nearest(list);
      const i = j >= 0 ? list[j].k : -1;
      if (i >= 0) return { label: t('ls.rm.search'), run: () => spotView(i) };
    }
    return null;
  }
  /** 右下の丸い行動ボタンに出す行動（調べる） */
  function fieldAct(): { act: string; prompt: string; run: () => void } | null {
    if (!inside || !hero().inRoom) return null;
    const sr = searchable();
    if (sr) return { act: sr.label, prompt: t(inside.room === 'water' ? 'ls.rm.promptTank' : 'ls.rm.promptShelf'), run: sr.run };
    return null;
  }
  function paint(force = false) {
    if (!inside) return;
    const p = hero();
    const r = p.inRoom;
    if (!r) return;
    const sr = searchable();
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const key = `${sr ? 1 : 0}:${inside.holding}:${r.dry}:${bagSum(p.bag)}:${bagSum(p.hand)}:${p.bag.coat1}${p.bag.coat2}${p.wear ?? 0}:${JSON.stringify(inside.eat)}:${sec}:${r.spots.map((x) => (x.done ? 1 : 0)).join('')}:${p.hid?.goggles ?? '-'}:${r.lit ? 1 : 0}`;
    if (!force && key === inside.key) return;
    inside.key = key;
    const eatTxt = bagSum(inside.eat) > 0 ? useText(inside.eat, 'plan') : '';
    // 12-14 本人の試遊：手順の説明と残り秒（上の帯にある）は出さない。必要な数（リュックの量・見つけた物・食べる予定）だけ
    const info = h('div', { class: 'ls-rhud-info ls-rhud-min' },
      h('div', { class: 'ls-rhud-bag' }, bagIcon('hero', lsFill(p.bag), p.hand), h('span', null, `${bagSum(p.bag)}/${LS_CAP}`),
        ...LS_ITEMS.filter((it) => p.got[it] > 0).map((it) => h('span', { class: 'ls-rhud-got' }, itemIcon(it, p.got[it])))),
      eatTxt ? h('div', { class: 'ls-rhud-eat' }, t('ls.rm.eatPlan', { items: eatTxt })) : null);
    const acts = h('div', { class: 'ls-rhud-acts' });
    // 「調べる」は右下の丸い行動ボタン（fieldAct。2026-12-14 本人）。ここは口にする・着る・出るだけ
    if (LS_USE.some((it) => p.bag[it] + p.hand[it] > 0)) acts.append(button(t('ls.rm.eat'), () => void eatPanel()));
    // 探知ゴーグル（受付でメダル 2 枚。12-15 本人）：物の入っている所が光る（部屋に入るたびに 1 回）
    if (inside.room !== 'water' && (p.hid?.goggles ?? 0) > 0 && !r.lit) {
      const m: LsMove = { t: 'light' };
      if (lsValid(s, 'hero', m)) acts.append(button(t('ls.rm.light'), () => { if (lsValid(s, 'hero', m)) { host.submit(m); host.after(); Sound.se('deskEffect'); say(t('ls.rm.lit', { n: (hero().inRoom?.lit ?? []).filter(Boolean).length })); paint(true); } }, { kind: 'primary' }));
    }
    // 見つけた上着はその場で着られる（着ているのは戻れば全員に見える）
    for (const coat of ['coat2', 'coat1'] as const) {
      if (p.bag[coat] > 0 && (p.wear ?? 0) < (coat === 'coat2' ? 2 : 1)) acts.append(button(t('ls.rm.wear', { item: itemName(coat) }), () => { const m: LsMove = { t: 'wear', coat }; if (lsValid(s, 'hero', m)) { host.submit(m); host.after(); Sound.se('lsCoat'); say(t('ls.rm.worn', { item: itemName(coat) })); paint(true); } }));
    }
    // 「部屋を出る」のボタンは置かない（12-14 本人：出入りは扉を歩いて。手前の壁の扉で下へ）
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
        // 食料は「口にする」、備品（カイロ）は「使う」で分ける（12-14 本人）
        const row = (it: LsItem) => {
          const max = p.bag[it] + p.hand[it];
          return h('div', { class: 'ls-decl' }, itemIcon(it), h('span', null, itemName(it)),
            button('－', () => { if (eat[it] > 0) { eat[it]--; render(); } }, { small: true, disabled: eat[it] <= 0, cls: 'ls-step-btn minus' }),
            h('b', null, String(eat[it])),
            button('＋', () => { if (eat[it] < max) { eat[it]++; render(); } }, { small: true, disabled: eat[it] >= max, cls: 'ls-step-btn plus' }));
        };
        const has = (it: LsItem) => p.bag[it] + p.hand[it] > 0;
        const food = LS_USE.filter((it) => it !== 'kairo' && has(it));
        const sup = LS_USE.filter((it) => it === 'kairo' && has(it));
        const parts: HTMLElement[] = [h('h2', null, t('ls.rm.eat')), h('div', { class: 'ls-note' }, t('ls.room.eatNote'))];
        if (food.length) parts.push(h('div', { class: 'ls-row' }, h('b', { class: 'ls-row-head' }, t('ls.rm.eatFood')), ...food.map(row)));
        if (sup.length) parts.push(h('div', { class: 'ls-row' }, h('b', { class: 'ls-row-head' }, t('ls.rm.eatSup')), ...sup.map(row)));
        panel.replaceChildren(...parts,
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
    for (const room of SMALL) {
      setWorldCanvas(`ls-${room}`, null);
      delete ROOMS[LS_ROOM_ID[room]];
    }
  }
  /** 開発版の自動確認用：調べる所の前まで飛んで、大きい画面を開く */
  function devAct(_kind: 'open', spot = 0) {
    if (!inside) return;
    const a = game.actors.hero;
    const at = (q: { x: number; y: number }) => { a.pos.x = q.x; a.pos.y = q.y; a.path = []; a.step = undefined; };
    if (inside.room === 'water') { const k = Math.min(spot, TAPS.length - 1); at(TAPS[k]); waterView(k); }
    else { at(spotsOf(inside.room)[spot].stand); spotView(spot); }
    paint(true);
  }
  return { enter, leave, move, resume, dispose, devAct, fieldAct, active: () => !!inside, room: () => inside?.room ?? null };
}
