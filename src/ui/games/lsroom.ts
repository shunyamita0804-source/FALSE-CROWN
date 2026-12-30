/**
 * ラスト・サバイバルの小部屋（2026-12-13 本人の決定）：歩いて探す。
 * 12-14 極寒で部屋を 16×10 に広げ、手広く探さないと集めきれない形にした（背景・手前の壁・出口は建物 A）。持ち時間は90秒（本人 12-14）で、全部は回りきれない。
 * - 給水所：奥の壁にタンク3基。基ごとに入っている量と出の速さが違い、空の基もある（どれが多いかは汲むまで分からない）。
 *   タンクを「調べる」と大きい画面。空のペットボトルを蛇口の下に置き、「給水」を押している間だけ水が出る。1本満タンでリュックへ。
 * - 食糧庫：奥の棚3・左の壁のロッカー2・右の壁の棚2・床の木箱2の9か所。「調べる」と大きい画面で、手で物をどけて探し、見つけた物をタップで取る。
 *   物は9か所に薄く散らばり、空の所も多い。取らなかった物・調べ残した所の物は消える。
 * - 備品室：奥の壁に布物の棚・鉄のロッカー・衣装ケースを3組（9か所）。カイロ・上着（薄手／厚手）・毛布・暖房。見つけた上着はその場で「着る」。
 * - どの部屋も1人。中では飲み食いできない（12-25 本人）。見つけた物はバッグの空いたマスへ適当に入り、入らない物は足元に残る。
 *   「バッグ」を開いて片づければ入る物が増える。足元の物は、部屋を出ると置いて帰る。手前の壁の扉の前で下へ歩くと共用部屋へ（「部屋を出る」のボタンはない、12-14 本人）。
 * 部品は建物② B2 の寒い版（食糧庫の棚・ロッカー・木箱、給水タンク ふつう/空）と備品室の家具。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { requestRender } from '../../display/renderGate';
import { t } from '../../i18n/i18n';
import { bagSum, emptyBag, lsEvCost, lsFill, lsValid, LS_CARRY, LS_CELLS, LS_CONF, LS_ITEMS, lsSize, lsUsed, type Bag, type LsItem, type LsMove, type LsState, type LsThing } from '../../matches/ls';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { forgetCollision, placeIn } from '../../world/sim';
import { button, closeLayer, fade, h, openLayer, toast, type Layer } from '../dom';
import { redButton } from '../redbtn';
import { setWorldCanvas } from '../worldcanvas';
import { frontDoor, lsArt, lsExitAct, put, type LsFieldAct } from './lsart';
import { bagIcon, hidArt, hidName, itemArtBig, itemIcon, itemName, roomName, thingName } from './ls';
import { lsLayOf } from './lsbag';

export type LsSmallRoom = 'water' | 'food' | 'supply';
export const LS_ROOM_ID: Record<LsSmallRoom, string> = { water: 'ls_water', food: 'ls_food', supply: 'ls_supply' };
const SMALL: LsSmallRoom[] = ['water', 'food', 'supply'];
/** 小部屋は 20×12 マス（12-15 建物 A8「小部屋の3つの形」v1、背景 2560×1536）。上 0〜3 段が奥の壁、4〜10 段が床、11 段が手前の壁 */
const W = 20;
const H = 12;
const T = 64;
/** 奥の壁ぎわの床の線（論理 px。絵の床の上端は 3.9 段くらい） */
const FLOOR_Y = 250;
/** 扉（手前の壁の真ん中）。この前で下へ歩くと出る */
const EXIT = { x: 10, y: 10 };
/** 替えのボトル（背景の棚に3本×2段。1回に汲める量は多くて5本） */
const RACK_BOTTLES = 6;
type SpotKind = 'shelf' | 'rack' | 'locker' | 'crate' | 'slocker' | 'cloth' | 'case';
/**
 * 調べる所（x,y は絵の足元のマス、stand は立つ所）。中の大きい画面は ls_cf_bg_<kind>。
 * px：絵の左端（論理 px。マスに合わない仕切りぎわ・通路の奥）、by：絵の下端（論理 px）
 */
interface Spot { x: number; y: number; stand: { x: number; y: number }; kind: SpotKind; /** 床の真ん中の物は反対側からも調べられる（12-15 本人） */ stand2?: { x: number; y: number }; px?: number; by?: number }
/** 部屋の形（12-15 本人「部屋の形を毎回変える・奥に細い通路、その先の棚は物資が入りやすい」）。A＝左に通路・B＝右・C＝真ん中 */
type Layout = 'a' | 'b' | 'c';
const LAYOUTS: Layout[] = ['a', 'b', 'c'];
interface Shape {
  /** 歩ける所（床と通路の奥）・ふさぐ所（仕切り）。[x1, y1, x2, y2] */
  walk: [number, number, number, number][];
  divider: [number, number, number, number][];
  /** 給水所のタンク3基の前（ここで調べる）と替えのボトルの棚の左端（論理 px） */
  taps: { x: number; y: number }[];
  rackX: number;
  /** 食糧庫・備品室の9か所。最後の1か所が通路の奥（当たりの棚。エンジンの「奥の棚」＝最後の spot） */
  food: Spot[];
  supply: Spot[];
}
const sp = (x: number, y: number, sx: number, sy: number, kind: SpotKind, more: Partial<Spot> = {}): Spot => ({ x, y, stand: { x: sx, y: sy }, kind, ...more });
/** 通路の奥の棚の下端（通路の床は 3.2 段くらいから） */
const DEEP_BY = 210;
/**
 * 仕切りは絵を測った位置（A：2.0〜2.75 列、B：16.6〜17.3 列、C：8.4〜9.0・11.0〜11.6 列。2〜8 段）。
 * B の仕切りぎわの物は仕切りの手前（左端 998 px）に寄せる。通路の奥の物は通路の真ん中に
 */
const SHAPES: Record<Layout, Shape> = {
  a: {
    walk: [[1, 4, 18, 10], [1, 3, 1, 3]],
    divider: [[2, 4, 2, 8]],
    taps: [{ x: 6, y: 4 }, { x: 11, y: 4 }, { x: 16, y: 4 }],
    rackX: 501,
    food: [sp(5, 3, 5, 4, 'shelf'), sp(10, 3, 10, 4, 'shelf'), sp(15, 3, 15, 4, 'shelf'), sp(3, 5, 4, 5, 'locker'), sp(3, 7, 4, 7, 'locker'), sp(18, 5, 17, 5, 'rack'), sp(18, 7, 17, 7, 'rack'), sp(10, 7, 10, 8, 'crate', { stand2: { x: 10, y: 6 } }), sp(1, 2, 1, 4, 'rack', { px: 42, by: DEEP_BY })],
    supply: [sp(4, 3, 4, 4, 'slocker'), sp(9, 3, 9, 4, 'slocker'), sp(14, 3, 14, 4, 'slocker'), sp(3, 5, 4, 5, 'cloth'), sp(3, 7, 4, 7, 'cloth'), sp(18, 5, 17, 5, 'case'), sp(18, 7, 17, 7, 'case'), sp(10, 7, 10, 8, 'case', { stand2: { x: 10, y: 6 } }), sp(1, 2, 1, 4, 'cloth', { px: 42, by: DEEP_BY })],
  },
  b: {
    walk: [[1, 4, 18, 10], [18, 3, 18, 3]],
    divider: [[17, 4, 17, 8]],
    taps: [{ x: 3, y: 4 }, { x: 8, y: 4 }, { x: 13, y: 4 }],
    rackX: 309,
    food: [sp(4, 3, 4, 4, 'shelf'), sp(9, 3, 9, 4, 'shelf'), sp(14, 3, 14, 4, 'shelf'), sp(1, 5, 2, 5, 'locker'), sp(1, 7, 2, 7, 'locker'), sp(16, 5, 15, 5, 'rack', { px: 998 }), sp(16, 7, 15, 7, 'rack', { px: 998 }), sp(9, 7, 9, 8, 'crate', { stand2: { x: 9, y: 6 } }), sp(18, 2, 18, 4, 'rack', { px: 1149, by: DEEP_BY })],
    supply: [sp(3, 3, 3, 4, 'slocker'), sp(8, 3, 8, 4, 'slocker'), sp(13, 3, 13, 4, 'slocker'), sp(1, 5, 2, 5, 'cloth'), sp(1, 7, 2, 7, 'cloth'), sp(16, 5, 15, 5, 'case', { px: 998 }), sp(16, 7, 15, 7, 'case', { px: 998 }), sp(9, 7, 9, 8, 'case', { stand2: { x: 9, y: 6 } }), sp(18, 2, 18, 4, 'cloth', { px: 1149, by: DEEP_BY })],
  },
  c: {
    walk: [[1, 4, 18, 10], [9, 3, 10, 3]],
    divider: [[8, 4, 8, 8], [11, 4, 11, 8]],
    taps: [{ x: 3, y: 4 }, { x: 14, y: 4 }, { x: 17, y: 4 }],
    rackX: 341,
    food: [sp(3, 3, 3, 4, 'shelf'), sp(6, 3, 6, 4, 'shelf'), sp(15, 3, 15, 4, 'shelf'), sp(1, 5, 2, 5, 'locker'), sp(1, 7, 2, 7, 'locker'), sp(18, 5, 17, 5, 'rack'), sp(18, 7, 17, 7, 'rack'), sp(14, 7, 14, 8, 'crate', { stand2: { x: 14, y: 6 } }), sp(9, 2, 9, 4, 'rack', { px: 608, by: 202, stand2: { x: 10, y: 4 } })],
    supply: [sp(2, 3, 2, 4, 'slocker'), sp(5, 3, 5, 4, 'slocker'), sp(14, 3, 14, 4, 'slocker'), sp(1, 5, 2, 5, 'cloth'), sp(1, 7, 2, 7, 'cloth'), sp(18, 5, 17, 5, 'case'), sp(18, 7, 17, 7, 'case'), sp(15, 7, 15, 8, 'case', { stand2: { x: 15, y: 6 } }), sp(9, 2, 9, 4, 'cloth', { px: 608, by: 202, stand2: { x: 10, y: 4 } })],
  },
};
/** 歩けないマス：仕切り・床と壁ぎわの物（奥の壁の物と通路の奥の物は、もともと歩けない段） */
const blockOf = (shape: Shape, room: LsSmallRoom): [number, number, number, number][] => [
  ...shape.divider,
  ...(room === 'water' ? [] : shape[room].filter((q) => q.y >= 4).map((q): [number, number, number, number] => [q.x, q.y, q.x, q.y])),
];
const FILL_MS = 1500;

export interface LsRoomHost {
  s: LsState;
  submit: (m: LsMove) => void;
  after: () => void;
  /** 部屋を出た後、共用部屋の扉の前へ戻す */
  backToCommon: (room: LsSmallRoom) => void;
  /** 持ち時間の残り（ミリ秒） */
  left: () => number;
  /** バッグの画面（12-25 本人：小部屋でも開ける。時計は止めない） */
  bag: () => void;
  closeBag: () => void;
}

interface Inside {
  room: LsSmallRoom;
  /** 蛇口の下にボトルを置いているか・たまり具合（0〜1） */
  holding: boolean;
  fill: number;
  /** この部屋で、入らない物が出てバッグを開いて見せたか */
  told: boolean;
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
  /** 足元の物（バッグに入らなかった・出した物） */
  const floor = () => hero().inRoom?.floor ?? [];
  const names = (ks: LsThing[]) => [...new Set(ks)].map((k) => { const n = ks.filter((x) => x === k).length; return n > 1 ? `${thingName(k)}${n}` : thingName(k); }).join('・');
  /** このタンクの部屋で汲んだ本数（足元に置いた分も） */
  const drawn = () => hero().got.water + floor().filter((x) => x.k === 'water' && x.n).length;
  /** 入らない物が出た：最初の1回はバッグを開いて、片づけるか選ぶかを見せる */
  function tellFull(before: number): boolean {
    if (floor().length <= before) return false;
    const k = floor()[floor().length - 1].k;
    say(t('ls.gb.noFit', { item: thingName(k) }), 2200);
    if (inside && !inside.told) { inside.told = true; window.setTimeout(() => { if (inside && !close && !leaving && floor().length) host.bag(); }, 500); }
    return true;
  }
  const near = (p: { x: number; y: number }) => {
    const a = game.actors.hero.pos;
    return Math.abs(a.x - p.x) + Math.abs(a.y - p.y) <= 1;
  };
  const say = (text: string, ms = 1400) => { game.actors.hero.bubble = { text, until: game.simTime + ms }; requestRender(); };

  // ---- 部屋の形（競技の間だけ足す）。形はステージと部屋ごとに A・B・C から決まる（同じ試合・同じステージなら誰が入っても同じ） ----
  /** 開発版の確認用：形を決め打ちにする */
  const forced: Partial<Record<LsSmallRoom, Layout>> = {};
  const layoutOf = (room: LsSmallRoom): Layout => {
    if (forced[room]) return forced[room]!;
    let x = (s.stage * 2654435761 + SMALL.indexOf(room) * 40503) >>> 0;
    for (const c of s.players.join('|')) x = (Math.imul(x ^ c.charCodeAt(0), 16777619)) >>> 0;
    return LAYOUTS[x % LAYOUTS.length];
  };
  const shapeOf = (room: LsSmallRoom) => SHAPES[layoutOf(room)];
  const spotsOf = (room: LsSmallRoom) => shapeOf(room)[room === 'supply' ? 'supply' : 'food'];
  const tapsOf = () => shapeOf('water').taps;
  /** 部屋の歩ける所を今のステージの形にする（入る前に毎回） */
  function shapeRoom(room: LsSmallRoom) {
    const id = LS_ROOM_ID[room];
    const shape = shapeOf(room);
    ROOMS[id] = {
      id, name: roomName(room), floor: '1F', area: 'ground', theme: 'arena', w: W, h: H, belowHud: true, fillH: true,
      image: 'ui/cc/prototype', ghost: true, walk: shape.walk.map((q) => [...q]), block: blockOf(shape, room), doors: [], props: [], inspects: [], ambient: 1, spots: [{ x: EXIT.x, y: EXIT.y }],
    } as unknown as (typeof ROOMS)[string];
    forgetCollision(id);
  }
  for (const room of SMALL) {
    const id = LS_ROOM_ID[room];
    shapeRoom(room);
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
    return `${room}:${layoutOf(room)}:${nearExit() ? 1 : 0}:${drawn()}:${inside.holding ? 1 : 0}:${r.dry ? 1 : 0}:${(r.tdry ?? []).map((x) => (x ? 1 : 0)).join('')}:${r.spots.map((x) => (x.done ? 1 : 0)).join('')}:${(r.lit ?? []).map((x) => (x ? 1 : 0)).join('')}`;
  }

  // ---- 部屋の絵（依頼ZIP「小部屋3つの中」v1、public/assets/ui/ls/field/<room>/） ----
  function draw(c: CanvasRenderingContext2D, w: number, hh: number, room: LsSmallRoom) {
    const r = hero().inRoom;
    if (!put(c, lsArt(room, `bg_cold_${layoutOf(room)}`), 0, 0, w, hh)) {
      c.fillStyle = '#2b333b';
      c.fillRect(0, 0, w, hh);
    }
    if (room === 'water') drawWater(c, r?.tdry ?? (r?.dry ? [true, true, true] : []));
    else drawSpots(c, room, r?.spots ?? [], r?.lit);
    // 出口（手前の壁は背景の絵にある）
    frontDoor(c, EXIT.x * T + 32, hh - T, hh, nearExit() ? 1 : 0, t('ls.room.toCommon'));
  }
  /** 替えの空きボトルの置き場（左の2基の間の壁の棚） */
  /** 棚の左上からのボトルの位置（3本×2段） */
  const RACK_AT: [number, number][] = [[22, 8], [54, 8], [86, 8], [22, 32], [54, 32], [86, 32]];
  function drawWater(c: CanvasRenderingContext2D, tdry: boolean[]) {
    const rx = shapeOf('water').rackX, ry = FLOOR_Y - 60;
    put(c, lsArt('water', 'bottle_rack'), rx, ry, 150, 54);
    const left = Math.max(0, RACK_BOTTLES - drawn() - (inside?.holding ? 1 : 0));
    const bottle = lsArt('water', 'rack_bottle');
    for (let i = 0; i < Math.min(left, RACK_AT.length); i++) put(c, bottle, rx + RACK_AT[i][0], ry + RACK_AT[i][1], 16, 22);
    tapsOf().forEach((q, k) => {
      // 段階③：漏れているタンク（床に水たまり、全員に同じ絵）
      const leaking = hero().inRoom?.leak === k && !tdry[k];
      put(c, lsArt('water', tdry[k] ? 'tank_dry' : leaking ? 'tank_leak' : 'tank_normal'), q.x * T + 32 - 80, FLOOR_Y - 136, 160, 136);
      if (leaking) tag(c, t('ls.rm.tagLeak'), q.x * T + 32, FLOOR_Y + 8);
      if (tdry[k]) tag(c, t('ls.rm.tagDry'), q.x * T + 32, FLOOR_Y + 8);
    });
  }
  /** 調べる所の絵（足元のマス x,y に下をそろえる） */
  function drawSpots(c: CanvasRenderingContext2D, room: LsSmallRoom, spots: { done: boolean }[], lit?: boolean[]) {
    // 奥の物から描く（左右の壁・床の物は下の段ほど手前）
    const list = spotsOf(room).map((sp, i) => ({ sp, i })).sort((a, b) => a.sp.y - b.sp.y);
    for (const { sp, i } of list) {
      const done = spots[i]?.done ?? false;
      const bottom = sp.by ?? (sp.y + 1) * T;
      const left = sp.px ?? sp.x * T;
      const cx = left + 32;
      // 奥の壁ぎわ・通路の奥の物（床より上の段）は、札を物の下端の上に
      const back = sp.y <= 3;
      shadow(c, sp, bottom, cx);
      switch (sp.kind) {
        case 'shelf': put(c, lsArt('food', done ? 'shelf_done' : 'shelf_full'), cx - 64, bottom - 120 - 4, 128, 120); break;
        case 'locker': put(c, lsArt('food', done ? 'locker_open' : 'locker_closed'), left, bottom - 120, 64, 120); break;
        case 'rack': put(c, lsArt('food', done ? 'rack_done' : 'rack_full'), left, bottom - 176, 64, 176, true); break;
        case 'crate': put(c, lsArt('food', done ? 'crate_done' : 'crate_full'), cx - 48, bottom - 80, 96, 80); break;
        case 'slocker': put(c, lsArt('supply', done ? 'slocker_open' : 'slocker_closed'), left, bottom - 176 - 4, 128, 176); break;
        case 'cloth': put(c, lsArt('supply', done ? 'cloth_done' : 'cloth_full'), left, bottom - 128 - 4, 64, 128); break;
        case 'case': put(c, lsArt('supply', done ? 'case_open' : 'case_closed'), left, bottom - 112 - 4, 64, 112); break;
      }
      if (done) tag(c, t('ls.rm.tagDone'), sp.kind === 'slocker' ? left + 64 : cx, back ? bottom - 14 : bottom + 6);
      // 懐中電灯で照らした：物の入っている所に、黄色い光の輪と札（中身と数は出ない。2026-12-15）
      else if (lit?.[i]) {
        const lx = sp.kind === 'slocker' ? left + 64 : cx, ly = bottom - 60;
        c.save();
        const g = c.createRadialGradient(lx, ly, 6, lx, ly, 86);
        g.addColorStop(0, 'rgba(255,226,140,0.55)');
        g.addColorStop(1, 'rgba(255,226,140,0)');
        c.fillStyle = g;
        c.fillRect(lx - 90, ly - 90, 180, 180);
        c.restore();
        tag(c, t('ls.rm.tagLit'), lx, back ? bottom - 14 : bottom + 6);
      }
    }
  }
  /** 物の足元の影（床に落ちる影と奥の壁への影）で背景から浮かせる */
  function shadow(c: CanvasRenderingContext2D, sp: Spot, bottom: number, cx: number) {
    const wide = sp.kind === 'slocker' || sp.kind === 'shelf';
    const w = wide ? 132 : sp.kind === 'crate' ? 100 : 70;
    const x = sp.kind === 'slocker' ? (sp.px ?? sp.x * T) + 64 : cx;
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
    shapeRoom(room);
    placeIn(game, 'hero', LS_ROOM_ID[room], { x: EXIT.x, y: EXIT.y - 1 });
    game.actors.hero.pos.dir = 'up';
    const el = h('div', { class: 'ls-rhud ls-rhud-room' });
    const layer = openLayer(el, { name: 'lsRoomHud', modal: false, pausesClock: false });
    inside = { room, holding: false, fill: 0, told: false, layer, el, key: '' };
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
    host.closeBag();
    const room = inside.room;
    // 足元の物は置いて帰る
    const left = floor().map((x) => x.k);
    host.submit({ t: 'leave' });
    if (left.length) window.setTimeout(() => toast(t('ls.gb.leftRoom', { items: names(left) })), 700);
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
    paint();
  }

  // ---- 大きい画面（給水タンク・棚や箱の中） ----
  /** 今開いている大きい画面。finish で閉じる（取った物を確定） */
  let close: { finish: () => void; tick: () => void } | null = null;
  const timeTag = () => {
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    return h('span', { class: `ls-rhud-time${sec <= 10 ? ' low' : ''}` }, t('ls.rm.left', { n: sec }));
  };
  /** extra：棚の中で取ったが、まだリュックへ入れていない物（閉じた時に入る）。数に足して見せる（取ったのに 0/6 のままだった。2026-12-21） */
  const bagLine = (extra?: Bag) => {
    const p = hero();
    // 取ったばかりの物は、閉じた時に入る。9マスを超えた分は足元に残る
    const all = lsUsed(lsLayOf(p)) + (extra ? LS_CARRY.reduce((x, it) => x + extra[it] * lsSize(it as LsThing), 0) : 0);
    const n = Math.min(all, LS_CELLS);
    return h('div', { class: `ls-close-bag${all > LS_CELLS ? ' over' : ''}` }, bagIcon('hero', lsFill(p.bag)), h('span', null, `${t('ls.bag')} ${n}/${LS_CELLS}${t('ls.gb.unit')}`),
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
    const rackLeft = () => Math.max(0, RACK_BOTTLES - drawn() - (ins.holding ? 1 : 0));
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
      // 満タンになった1本をリュックへ入れている間（約0.4秒）は出さない（押し直すと、もう1本その場で増えた）
      if (!r || !ins.holding || filling || ins.fill >= 1) return;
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
      const before = drawn();
      const fl = floor().length;
      host.submit(fillMove());
      host.after();
      stop();
      if (drawn() > before) {
        Sound.se('lsCap');
        if (floor().length > fl) toast(t('ls.gb.noFit', { item: thingName('water') }));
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

  /** たまに起きる出来事（12-30 本人。中身は仮の決め）：初めて調べる時に気づく。選ぶまでは、次に調べる時にまた出る */
  function eventView() {
    const e = hero().inRoom?.ev;
    if (!inside || close || !e || e.pick !== undefined) return;
    const E = LS_CONF.provisional.roomEv;
    const item = e.item ? itemName(e.item) : '';
    const vars = { item, t: lsEvCost(e.k), w: E.pipeT, n: e.k === 'shelf' ? E.shelfCook : 1, b: E.shelfBread };
    const go = (n: number) => {
      const before = { t: hero().g.t, got: { ...hero().got }, fl: floor().length };
      const m: LsMove = { t: 'roomEv', pick: n };
      if (!lsValid(s, 'hero', m)) { Sound.se('error'); return; }
      finish();
      host.submit(m);
      host.after();
      Sound.se(e.k === 'ice' && n === 0 ? 'lsMetal' : e.k === 'pipe' ? 'lsFill' : e.k === 'rat' ? 'lsRustle' : 'lsCrate');
      const p = hero();
      const dt = p.g.t - before.t;
      const gain = [...(dt ? [t('ls.rev.warm', { n: `${dt > 0 ? '+' : ''}${dt}` })] : []), ...LS_ITEMS.filter((it) => p.got[it] > before.got[it]).map((it) => `${itemName(it)}+${p.got[it] - before.got[it]}`)];
      const res = n === 1 && (e.k === 'ice' || e.k === 'rat') ? 'no' : e.k === 'rat' && !p.inRoom?.ev?.ok ? 'miss' : n === 0 ? 'a' : 'b';
      toast([t(`ls.rev.${e.k}.${res}`, vars), gain.join('　')].filter((x) => x).join('　'), 'info', 3600);
      tellFull(before.fl);
      paint(true);
      requestRender();
    };
    const opt = (n: number) => {
      const ok = lsValid(s, 'hero', { t: 'roomEv', pick: n });
      return button(h('span', { class: 'ls-choice' }, h('b', null, t(`ls.rev.${e.k}.pick${n}`, vars)), h('small', null, t(ok ? `ls.rev.${e.k}.sub${n}` : 'ls.rev.cold', vars))), () => go(n), { ...(n === 0 ? { kind: 'primary' as const } : {}), disabled: !ok });
    };
    const head = h('div', { class: 'ls-close-head' });
    const headRow = () => head.replaceChildren(h('b', null, t(`ls.rev.${e.k}.title`)), timeTag(), button('×', () => finish(), { small: true, kind: 'ghost', cls: 'ls-x' }));
    const icon = e.item ?? (e.k === 'rat' ? 'bread' : e.k === 'shelf' ? 'cook' : null);
    const el = h('div', { class: 'ls-overlay' }, h('div', { class: 'ls-close ls-rev' }, head,
      h('div', { class: 'ls-rev-body' }, icon ? h('img', { src: icon === 'bread' ? ART('ls_item_bread_bag') : icon === 'cook' ? ART('ls_item_cook_meat') : itemArtBig(icon), alt: '' }) : art('ls_pet_spare'), h('p', null, t(`ls.rev.${e.k}.text`, vars))),
      h('div', { class: 'ls-shown-acts' }, opt(0), opt(1))));
    const layer = openLayer(el, { name: 'lsClose', pausesClock: false, onCancel: () => finish() });
    Sound.se('notice');
    function finish() { closeLayer(layer); close = null; }
    let lastSec = -1;
    close = { finish, tick: () => { const sec = Math.ceil(host.left() / 1000); if (sec !== lastSec) { lastSec = sec; headRow(); } } };
    headRow();
  }
  /** 調べる：まだ選んでいない出来事があれば、先にそれを見せる */
  const orEvent = (run: () => void) => () => { const e = hero().inRoom?.ev; if (e && e.pick === undefined) eventView(); else run(); };

  /** 棚・箱・押し入れの中：手で物をどけて探し、見つけた物をタップで取る */
  /** どける物（場所ごとに違う） */
  const CLUTTER: Record<string, string[]> = {
    shelf: ['can', 'paper', 'box', 'bag', 'cloth'],
    rack: ['box', 'can', 'cushion', 'paper', 'bag'],
    locker: ['cloth', 'helmet', 'toolbox', 'boots', 'bag'],
    closet: ['futon', 'pillow', 'box', 'cloth', 'paper'],
    // 上の3つは洋服掛けの棒に下がる物、下の2つは床に置く物（長靴が棒に下がっていた）
    slocker: ['sweater', 'hanger', 'cloth', 'boots', 'helmet'],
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
    u === 'bread' ? ART('ls_item_bread_bag') : u === 'cook' ? ART(['ls_item_cook_meat', 'ls_item_cook_fish', 'ls_item_cook_egg'][seed % 3]) : itemArtBig(u);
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
      foot.replaceChildren(bagLine(taken));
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
      say(t(sp.hid === 'secret' ? 'ls.rm.secretFound' : sp.hid === 'key' ? 'ls.rm.keyFound' : sp.hid === 'fuel' ? 'ls.rm.fuelFound' : 'ls.rm.hidFound', { item: hidName(sp.hid) }));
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
      const fl = floor().length;
      if (lsValid(s, 'hero', { t: 'search', spot, take: taken })) {
        host.submit({ t: 'search', spot, take: { ...taken }, hid: hidTaken });
        host.after();
      }
      const got = LS_ITEMS.filter((it) => taken[it] > 0).map((it) => `${itemName(it)}+${taken[it]}`);
      // 原案500（食糧庫・備品室で見つけた時のつぶやき）：目立つ物か、何もなかった・満杯の時だけ。見つけた数は先に出す
      const top = (['spoiled', 'heater', 'can', 'mini', 'cook', 'blanket', 'coat2', 'coat1', 'kairo'] as LsItem[]).find((it) => taken[it] > 0);
      const mono = !got.length ? `ls.mono.found.none.${spot % 3}` : top ? `ls.mono.found.${top}` : '';
      const full = tellFull(fl);
      if (!full) say(got.length ? got.join(' ') : t(mono));
      if (!full && got.length && mono) window.setTimeout(() => say(t(mono), 1800), 1500);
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
      const k = nearest(tapsOf().map((q, i) => ({ q, ok: !(r.tdry?.[i]) || !r.tanks })));
      if (k >= 0) return { label: t('ls.rm.search'), run: orEvent(() => waterView(k)) };
    }
    if (inside.room === 'food' || inside.room === 'supply') {
      const sps = spotsOf(inside.room);
      const list = sps.flatMap((sp, k) => [sp.stand, ...(sp.stand2 ? [sp.stand2] : [])].map((q) => ({ q, k, ok: !!r.spots[k] && !r.spots[k].done })));
      const j = nearest(list);
      const i = j >= 0 ? list[j].k : -1;
      if (i >= 0) return { label: t('ls.rm.search'), run: orEvent(() => spotView(i)) };
    }
    return null;
  }
  /** 右下の丸い行動ボタンに出す行動（調べる・外へ出る）。扉の前で下を向いていれば、出る方が先 */
  function fieldAct(): LsFieldAct | null {
    if (!inside || leaving || !hero().inRoom) return null;
    const a = game.actors.hero.pos;
    const out = a.y >= EXIT.y && Math.abs(a.x - EXIT.x) <= 1 ? lsExitAct(() => void leave()) : null;
    if (out && a.dir === 'down') return out;
    const sr = searchable();
    if (sr) return { act: sr.label, prompt: t(inside.room === 'water' ? 'ls.rm.promptTank' : 'ls.rm.promptShelf'), run: sr.run };
    return out;
  }
  function paint(force = false) {
    if (!inside) return;
    const p = hero();
    const r = p.inRoom;
    if (!r) return;
    const sr = searchable();
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const key = `${sr ? 1 : 0}:${inside.holding}:${r.dry}:${lsUsed(lsLayOf(p))}:${floor().length}:${bagSum(p.got)}:${p.bag.coat1}${p.bag.coat2}${p.wear ?? 0}:${sec}:${r.spots.map((x) => (x.done ? 1 : 0)).join('')}:${p.hid?.goggles ?? '-'}:${r.lit ? 1 : 0}`;
    if (!force && key === inside.key) return;
    inside.key = key;
    // 12-14 本人の試遊：手順の説明と残り秒（上の帯にある）は出さない。必要な数（バッグのマス・見つけた物・足元の物）だけ
    const info = h('div', { class: 'ls-rhud-info ls-rhud-min' },
      h('div', { class: 'ls-rhud-bag' }, bagIcon('hero', lsFill(p.bag)), h('span', null, `${lsUsed(lsLayOf(p))}/${LS_CELLS}${t('ls.gb.unit')}`),
        ...LS_ITEMS.filter((it) => p.got[it] > 0).map((it) => h('span', { class: 'ls-rhud-got' }, itemIcon(it, p.got[it])))),
      floor().length ? h('div', { class: 'ls-rhud-eat' }, t('ls.gb.floorHud', { items: names(floor().map((x) => x.k)) })) : null);
    const acts = h('div', { class: 'ls-rhud-acts' });
    acts.append(button(t('ls.cmd.bag'), () => host.bag()));
    // 「調べる」は右下の丸い行動ボタン（fieldAct。2026-12-14 本人）
    // 探知ゴーグル（受付でメダル 2 枚。12-15 本人）：物の入っている所が光る（部屋に入るたびに 1 回）
    if (inside.room !== 'water' && (p.hid?.goggles ?? 0) > 0 && !r.lit) {
      const m: LsMove = { t: 'light' };
      if (lsValid(s, 'hero', m)) acts.append(button(t('ls.rm.light'), () => { if (lsValid(s, 'hero', m)) { host.submit(m); host.after(); Sound.se('deskEffect'); say(t('ls.rm.lit', { n: (hero().inRoom?.lit ?? []).filter(Boolean).length })); paint(true); } }, { kind: 'primary' }));
    }
    // 見つけた上着はその場で着られる（着ているのは戻れば全員に見える）
    for (const coat of ['coat2', 'coat1'] as const) {
      if (p.bag[coat] > 0 && (p.wear ?? 0) < (coat === 'coat2' ? 2 : 1)) acts.append(button(t('ls.rm.wear', { item: itemName(coat) }), () => { const m: LsMove = { t: 'wear', coat }; if (lsValid(s, 'hero', m)) { host.submit(m); host.after(); Sound.se('lsCoat'); say(t('ls.rm.worn', { item: itemName(coat) })); paint(true); } }));
    }
    // 「部屋を出る」のボタンは置かない（12-14 本人）。手前の壁の扉まで歩いて、右下の丸い行動ボタン「外へ出る」（12-24 本人）
    inside.el.replaceChildren(info, acts);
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
  function devAct(kind: string, spot = 0) {
    if (!inside) return;
    // 'food:a' など：見た目の確認だけのため、ほかの部屋の形へ移る（中身は今の部屋のまま）
    const peek = /^(water|food|supply):([abc])$/.exec(kind);
    if (peek) {
      const room = peek[1] as LsSmallRoom;
      forced[room] = peek[2] as Layout;
      shapeRoom(room);
      inside.room = room;
      placeIn(game, 'hero', LS_ROOM_ID[room], { x: EXIT.x, y: EXIT.y });
      requestRender();
      return;
    }
    if (kind === 'auto' || LAYOUTS.includes(kind as Layout)) {
      if (kind === 'auto') delete forced[inside.room]; else forced[inside.room] = kind as Layout;
      shapeRoom(inside.room);
      placeIn(game, 'hero', LS_ROOM_ID[inside.room], { x: EXIT.x, y: EXIT.y });
      requestRender();
      return;
    }
    const a = game.actors.hero;
    const at = (q: { x: number; y: number }) => { a.pos.x = q.x; a.pos.y = q.y; a.path = []; a.step = undefined; };
    // at：前に立つだけ（調べる画面は開かない）
    if (inside.room === 'water') { const taps = tapsOf(); const k = Math.min(spot, taps.length - 1); at(taps[k]); if (kind === 'open') waterView(k); }
    else { at(spotsOf(inside.room)[spot].stand); if (kind === 'open') spotView(spot); }
    paint(true);
  }
  return { enter, leave, move, resume, dispose, devAct, fieldAct, active: () => !!inside, room: () => inside?.room ?? null };
}
