/**
 * クラウン・テリトリーの「会場の時間」（ui/hall.ts の競技ごとの部品）。各ラウンドの相談は、ホールを歩いて話す。
 *
 * - ホールに卓が置かれ（data/match_furniture.json、建物② cm_table_v1）、天板の上に今の盤が見える（worldcanvas の setWorldCanvas。机と同じ奥行きで描く）。
 *   卓かスクリーンを調べると、盤と棚の画面が開く。
 * - 会話の札（全競技共通の 4 見出し）：
 *   聞く＝どの駒を取る？／伝える＝私は［n］番を取る／頼む・組む＝会議室で作戦を立てよう・この番号で組もう・2 人で［誰］の場所をふさごう／
 *   約束＝作戦の一覧。
 * - 会議室の作戦ボード：卓の盤を見ながら、各人の番号・置く場所・石の場所を決めて、全員が「乗る」と言えば成立。
 * - 承諾しても行動は強制しない。NPC は受けた時に守るかを決める（本心は画面に出さない）。
 * - ほかの卓の人とも話せる（聞く・伝える）。作戦とふさぐ相談は同じ卓の人とだけ。
 */
import { tn } from '../../npc/speech';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { buildCtx, stepNpcs } from '../../core/runner';
import { rel, rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { boardFor, swapEarned, swapKept, canOffer, cellsAt, CT, ctForecast, ctIdea, CT_NUMS, CT_ROUNDS, ctShaveNeed, CT_SHAVE_COST, freeCells, occOf, orientsOf, planVerdict, stockOf, type CtArea, type CtMove, type CtOffer, type CtReq, type CtState, type CtTerm, type CtView, type PlanVerdict } from '../../matches/ct';
import { consultScore, roomById, STRATEGY_ROOMS, type StrategyRoom } from '../../core/strategy';
import { say } from '../../npc/lines';
import { ROOMS } from '../../world/maps';
import { distToMeeting, isMeetingRoom, MEETING_CAPACITY, MEETING_MAPS, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { collisionOf, dirTo, enterDoor, moveActor, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { nearestFree } from '../../world/path';
import { face } from '../art';
import { alertDialog, autoFit, button, choose, clear, closeLayer, closeX, h, openLayer, toast, type Layer } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { composeCard } from '../talkcard';
import { setScreenProvider } from '../worldscreen';
import { setWorldCanvas } from '../worldcanvas';
import { boardEl, drawBoard, numBadge, pieceEl } from '../ctboard';
import { atFor, colorIn, tableName } from './ct';
import { isTrueAlly } from '../../core/friendship';
import { ctLine } from './ctlines';
import { openCtMeeting } from './ctmeet';
import { RECEPTION, recState, reserveQueue } from '../../world/reception';
import { deskBlock, deskPay, npcWantsDesk } from '../../core/desk';

/** 卓（data/match_furniture.json の ct_table_a・ct_table_b）の天板のくぼみ（ワールド座標）。納品の光の範囲から少し内側 */
export const CT_TABLES = [
  { id: 'ct_table_a', depth: 841, top: { x: 973, y: 590, w: 345, h: 196 }, ring: { x: [14, 21], y: [9, 13] } },
  { id: 'ct_table_b', depth: 731, top: { x: 328, y: 480, w: 345, h: 196 }, ring: { x: [4, 11], y: [7, 11] } },
];

/** NPC の台詞（共通の一言。v2 の場面は人ごとの台詞 ctLine を使う） */
const line = (key: string, vars: Record<string, string | number> = {}) => t(`ct.line.${key}`, vars);
/** NPC どうしで組んだ 2 人が会議室で話す長さ（ミリ秒） */
const NPC_MEET_MS = 22_000;

/** 卓の上の盤（会場で見る用。小さく、点線の予定は出さない） */
function tableBoard(slot: MatchSlot, ti: number): HTMLElement {
  const s = slot.state as CtState;
  const v = CT.view(s, 'spectator') as CtView;
  const tb = v.tables[ti];
  return h('div', { class: 'ct-onTable' }, boardEl({ board: v.board, placed: tb.placed, colorOf: colorIn(tb), cell: 40 }));
}

export function ctHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as CtState;
  const view = (p: CharId = 'hero') => CT.view(st(), p) as CtView;
  const round = st().round;
  /** v2：この会場の時間が取る前（0）か取った後（1）か。v2 でなければ null */
  const step = st().v2 ? st().talkStep ?? 0 : null;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const live = () => st().phase === 'talk' && st().round === round && (step === null || (st().talkStep ?? 0) === step);
  const partner = (): NpcId | null => (view().partner as NpcId | null) ?? null;
  const myTable = st().seat.hero ?? 0;
  const sameTable = (x: CharId) => st().seat[x] === myTable;
  let came = 0;
  const offersNow = () => st().offers.filter((o) => o.round === round);
  const toHero = (npc: CharId) => offersNow().filter((o) => o.from === npc && o.to.includes('hero') && !o.delivered);
  const toNpc = (npc: CharId) => offersNow().filter((o) => o.from === npc && !o.to.includes('hero') && !o.delivered);
  const dirty = new Set<NpcId>();
  let room: { id: string; members: NpcId[] } | null = null;
  let redo = 0;
  const hashOf = (id: string) => { let x = round + 23; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const goals = new Map<NpcId, { x: number; y: number }>();
  const nm = (id: CharId) => (id === 'hero' ? t('ct.me') : shortName(s, id));
  const total = () => CT.stage(st()).time ?? 60_000;
  const areaName = (a: CtArea) => t(`ct2.area.${a}`);
  /** その人の台詞（v2 は人ごと。話の番号で候補を回す） */
  const say2 = (npc: CharId, key: string, vars: Record<string, string | number> = {}) => ctLine(npc, key, vars, round + hashOf(npc));

  // 卓を調べられるようにし、天板に盤を出す（競技の間だけ）
  s.flags.ctLive = true;
  if (st().tables.length > 1) s.flags.ctLiveB = true;
  st().tables.forEach((_, i) => {
    const T = CT_TABLES[i];
    if (!T) return;
    // 天板の絵として描く（机と同じ奥行き。手前に立つ人が盤に隠れない）
    setWorldCanvas(T.id, { room: 'main_arena', rect: T.top, base: { w: 360, h: 270 }, depth: T.depth, get: () => {
      if (!s.flags.ctLive || st().phase === 'done') return null;
      const tb = st().tables[i];
      if (!tb) return null;
      return { key: `ct:${st().round}:${st().stage}:${i}:${tb.placed.length}`, draw: (g, w, hh) => drawBoard(g, w, hh, { board: boardFor(st()), placed: tb.placed, colorOf: colorIn(tb) }) };
    } });
  });
  setScreenProvider('main_arena', () => (G.hall?.slot === slot ? { key: `ct:${st().round}:${st().stage}`, build: () => h('div', { class: 'ct-screen' }, h('b', null, t('ct.screenTitle', { n: st().round + 1, max: CT_ROUNDS })), h('div', { class: 'ct-screen-boards' }, st().tables.map((_, i) => h('div', null, h('small', null, tableName(i)), tableBoard(slot, i))))) } : null));
  // 会議室の壁のスクリーン（v2。2026-12-15 本人「会議室のフルスクリーンに今回の盤」）：今回の盤を大きく。取った後は、置く順と取った駒も
  if (step !== null) for (const letter of Object.keys(MEETING_MAPS)) {
    setScreenProvider(MEETING_MAPS[letter], () => {
      if (G.hall?.slot !== slot || st().round !== round) return null;
      const tb = st().tables[myTable];
      const v = view();
      // 壁のスクリーンは横に長く低い（約 4.6：1）。盤を左、順番の札を右に 2 列で並べ、箱に収まるよう縮める
      return { key: `ctm:${st().round}:${st().stage}:${Object.keys(tb.picks).length}`, build: () => {
        const after = tb.placeOrder.length > 0;
        const list = after ? tb.placeOrder : tb.order;
        const content = h('div', { class: 'ct-meet-wall' },
          boardEl({ board: v.board, placed: tb.placed, colorOf: colorIn(tb), cell: 40 }),
          h('div', { class: 'ct-meet-side' },
            h('b', null, t('ct.roundN', { n: st().round + 1, max: CT_ROUNDS })),
            h('small', null, t(after ? 'ct.placeOrder' : 'ct.pickOrder')),
            h('div', { class: 'ct-meet-order' }, list.map((id, i) => h('div', { class: 'ct-meet-chip' }, h('span', null, String(i + 1)), h('span', { class: `ct-dot c-${colorIn(tb)(id)}` }), h('span', { class: 'nm' }, nm(id)), after ? numBadge(tb.picks[id], 'sm') : null)))));
        const box = h('div', { class: 'ct-screen ct-meetscreen' }, content);
        autoFit(box, content);
        return box;
      } };
    });
  }

  const npcMove = (p: NpcId, mv: CtMove) => {
    if (!live() || !CT.validate(st(), p, mv)) return false;
    CT.submit(st(), p, mv);
    CT.settle?.(s, st());
    return true;
  };
  const think = (p: NpcId): CtMove => CT.ai(view(p), buildCtx(s, p, 'ct', rngOf(s)));
  const settle = () => { stepNpcs(s, slot); };
  const reconsider = (p: NpcId) => {
    const mv = think(p);
    if (mv.t === 'final' || mv.t === 'plan') npcMove(p, { t: 'intend', num: mv.num });
  };
  const deliver = (o: CtOffer) => {
    if (!npcMove(o.from as NpcId, { t: 'deliver', offer: o.id })) return;
    settle();
    dirty.add(o.from as NpcId);
    for (const x of o.to) if (x !== 'hero') dirty.add(x as NpcId);
  };

  /** NPC が NPC に「組もう」と言いに行くまでの間（相談の時間の 2〜3 割。人ごとに少しずらす） */
  const teamWait = (id: NpcId) => total() * (0.18 + (hashOf(id) % 9) * 0.015);
  const releaseDone = () => {
    if (!ui.release || !live()) return;
    const el = ui.elapsed();
    const wait = new Set(CT.waiting?.(st()) ?? []);
    const k = Math.max(1, total() / 60_000);
    for (const id of npcs) {
      if (!wait.has(id) || (s.actors[id].busyUntil ?? 0) > s.simTime) continue;
      const min = (12_000 + (hashOf(id) % 13) * 1000) * k;
      if (el < min) continue;
      if (el < min + 12_000 * k && (toNpc(id).length || toHero(id).length)) continue;
      if (room?.members.includes(id)) continue;
      const mv = think(id);
      if (mv.t === 'final') npcMove(id, mv);
      else ui.release(id);
      dirty.delete(id);
      if (!live()) return;
    }
  };

  /** 自分の卓のまわりの立ち位置（人ごとに決まった所） */
  const ringSpot = (id: NpcId) => {
    const T = CT_TABLES[st().seat[id] ?? 0] ?? CT_TABLES[0];
    const xs = T.ring.x;
    const spots: { x: number; y: number }[] = [];
    for (let x = xs[0]; x <= xs[1]; x++) { spots.push({ x, y: T.ring.y[1] }); }
    for (let x = xs[0] + 1; x < xs[1]; x++) spots.push({ x, y: T.ring.y[0] });
    return spots[hashOf(id) % spots.length];
  };

  /** NPC どうしの会議（v2：組んだ 2 人が空いている会議室へ行き、しばらく話して戻る。ゲートと同じ） */
  const npcMeets = new Map<string, { members: NpcId[]; until: number }>();
  const meetsDone = new Set<number>();
  const busyRooms = () => new Set<string>([...npcMeets.keys(), ...(room ? [room.id] : [])]);
  const leftMs = () => Math.max(0, total() - ui.elapsed());
  /** 受付へ「1 マス削る」を買いに行く NPC（v2・取った後の相談。読み合わせで自分の駒が入りにくい人。何を買ったかは周りに見えない） */
  const shaveTrips = new Set<NpcId>();
  const shaveDecided = new Set<NpcId>();
  const considerShave = (id: NpcId) => {
    if (step !== 1 || shaveDecided.has(id) || ui.elapsed() < total() * (0.2 + (hashOf(id) % 7) * 0.03)) return;
    shaveDecided.add(id);
    const need = ctShaveNeed(view(id));
    if (need < 0.1 || !npcWantsDesk(s, id, CT_SHAVE_COST, need)) return;
    const a = s.actors[id];
    if (leftMs() < 40_000 || a.pos.room !== 'main_arena' || typeof reserveQueue(s, id) !== 'number') return;
    a.goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: s.simTime + total() };
    if (!setRouteTo(s, a, RECEPTION)) { a.goal = undefined; recState(s).queue = recState(s).queue.map((x) => (x === id ? null : x)); return; }
    shaveTrips.add(id);
  };
  const move = (dt: number) => {
    if (!live()) return;
    const hero = s.actors.hero.pos;
    releaseDone();
    for (const [rid, x] of [...npcMeets]) if (x.until <= s.simTime) npcMeets.delete(rid);
    if (step !== null) for (const o of offersNow()) {
      if (o.kind !== 'team' || meetsDone.has(o.id) || o.to.includes('hero') || o.from === 'hero' || o.replies[o.to[0]] === 'pending') continue;
      meetsDone.add(o.id);
      if (o.replies[o.to[0]] !== 'yes' || leftMs() < 35_000) continue;
      const mem = [o.from, o.to[0]] as NpcId[];
      if (mem.some((m) => s.actors[m].pos.room !== 'main_arena')) continue;
      const busy = busyRooms();
      const free = STRATEGY_ROOMS.find((r) => !busy.has(r.id));
      if (free) npcMeets.set(free.id, { members: mem, until: s.simTime + NPC_MEET_MS });
    }
    redo -= dt;
    if (redo <= 0 && dirty.size) { redo = 800; for (const id of [...dirty]) { dirty.delete(id); reconsider(id); } }
    for (const id of npcs) {
      const a = s.actors[id];
      // 受付への行き帰り（受付室の中は world/reception.ts の tickReception が歩かせる）
      const note = a.goal?.note;
      if (shaveTrips.has(id) || note === 'reception' || note === 'reception_done') {
        if (shaveTrips.has(id) && (recState(s).leaving[id] !== undefined || note === 'reception_done')) {
          shaveTrips.delete(id);
          delete s.flags[`rcp:${s.day}:${id}`];
          if (view(id).canShave && deskPay(s, id, CT_SHAVE_COST, 'ct:shave')) npcMove(id, { t: 'shave' });
        }
        if (note === 'reception_done' && a.pos.room === 'main_arena' && !a.step && !a.path.length && !a.route.length) { a.goal = undefined; continue; }
        if (a.pos.room !== RECEPTION || note === 'reception_done') moveActor(s, a, dt, speedOf(id));
        continue;
      }
      if (room?.members.includes(id)) { if ((a.busyUntil ?? 0) <= s.simTime) walkToMeeting(s, a, room.id, dt); continue; }
      const nmt = [...npcMeets.entries()].find(([, x]) => x.members.includes(id));
      if (nmt) { walkToMeeting(s, a, nmt[0], dt); continue; }
      considerShave(id);
      if (isMeetingRoom(a.pos.room)) { walkOutOfMeeting(s, a, dt); continue; }
      if (a.pos.room !== 'main_arena') continue;
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      let goal: { x: number; y: number } | null = null;
      let faceTo: { x: number; y: number } | null = null;
      if (toHero(id).length && came < MAX_APPROACH && s.actors.hero.pos.room === 'main_arena') {
        faceTo = hero;
        const d = Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y);
        if (d <= 2) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y); } moveActor(s, a, dt, speedOf(id)); continue; }
        goal = { x: hero.x + (a.pos.x <= hero.x ? -1 : 1), y: hero.y };
      } else {
        // NPC どうしの「組もう」は少し様子を見てから（始まってすぐ NPC どうしで組み終わり、主人公が組む相手を探す間が無かった。2026-12-15 通し点検）
        const o = toNpc(id).find((x) => s.actors[x.to[0]]?.pos.room === 'main_arena' && (x.kind !== 'team' || ui.elapsed() >= teamWait(id)));
        if (o) {
          const b = s.actors[o.to[0]].pos;
          goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
          faceTo = b;
          if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
            deliver(o);
            a.busyUntil = s.simTime + 2500;
            for (const x of o.to) if (x !== 'hero') s.actors[x].busyUntil = Math.max(s.actors[x].busyUntil ?? 0, s.simTime + 2500);
            a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
            continue;
          }
        } else {
          // 用が無い人は、自分の卓のまわりで盤を見る
          goal = ringSpot(id);
          const T = CT_TABLES[st().seat[id] ?? 0] ?? CT_TABLES[0];
          faceTo = { x: Math.round((T.ring.x[0] + T.ring.x[1]) / 2), y: Math.round((T.ring.y[0] + T.ring.y[1]) / 2) };
        }
      }
      if (goal) {
        const prev = goals.get(id);
        const at = a.pos.x === goal.x && a.pos.y === goal.y;
        if (!at && !a.step && (!a.path.length || !prev || Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) > 1)) {
          if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
        }
        if (at && !a.step && faceTo) a.pos.dir = dirTo(a.pos.x, a.pos.y, faceTo.x, faceTo.y);
      }
      moveActor(s, a, dt, speedOf(id));
    }
  };

  const approach = (exclude: NpcId[] = []): NpcId | null => {
    if (!live() || came >= MAX_APPROACH) return null;
    for (const id of npcs) if (!exclude.includes(id) && toHero(id).length && (s.actors[id].busyUntil ?? 0) <= s.simTime && nearHero(id, 2)) { came++; return id; }
    return null;
  };

  const submit = (m: CtMove) => ui.submit(m);
  const offerFrom = (before: number) => st().offers[before];

  // ---- 会議室 ----
  const roomFor = (npc: NpcId): StrategyRoom | null => {
    if (room) return room.members.length >= Math.min(3, MEETING_CAPACITY - 1) ? null : roomById(room.id) ?? null;
    const d = (id: CharId, r: StrategyRoom) => distToMeeting(s, id, r.id);
    return [...STRATEGY_ROOMS].sort((a, b) => d('hero', a) + d(npc, a) - d('hero', b) - d(npc, b))[0] ?? null;
  };
  const inviteToRoom = (npc: NpcId): StrategyRoom | 'full' | 'no' => {
    const r = roomFor(npc);
    if (!r) return 'full';
    const rl = rel(s, npc, 'hero');
    if (rl.hostility >= 40 || rl.wary >= 65 || consultScore(s, slot, npc, 'hero') + rngOf(s).gauss(0, 4) < -2) return 'no';
    room ??= { id: r.id, members: [] };
    room.members.push(npc);
    return r;
  };
  const callable = () => npcs.filter((x) => !room?.members.includes(x) && sameTable(x) && s.actors[x].pos.room === 'main_arena');
  let menuClose: (() => void) | null = null;
  let reopen: (() => void) | null = null;
  const exitRoom = () => {
    const hero = s.actors.hero;
    const door = ROOMS[hero.pos.room]?.doors.find((d) => d.to === 'main_arena');
    if (!door) return;
    Sound.se('doorOpen');
    enterDoor(s, hero, door);
    reopen = null;
    room = null;
  };
  /** 会議室の中で、入口から 2 マス奥へ（入口に立ったまま少し動くと外へ出てしまうため。インサイトと同じ） */
  const stepInside = () => {
    const hero = s.actors.hero;
    const rm = ROOMS[hero.pos.room];
    if (!rm || !isMeetingRoom(rm.id) || hero.seat) return;
    const d = rm.doors.find((x) => x.tiles.some((tl) => Math.abs(tl.x - hero.pos.x) + Math.abs(tl.y - hero.pos.y) <= 1));
    if (!d) return;
    const dx = d.dir === 'left' ? 2 : d.dir === 'right' ? -2 : 0;
    const dy = d.dir === 'down' ? -2 : d.dir === 'up' ? 2 : 0;
    const to = nearestFree(collisionOf(s, rm.id), { x: hero.pos.x + dx, y: hero.pos.y + dy });
    if (to.x !== hero.pos.x || to.y !== hero.pos.y) setPathTo(s, hero, to.x, to.y);
  };
  const seated = () => !!s.actors.hero.seat && s.actors.hero.seat.room === s.actors.hero.pos.room;
  /** 会議を開く（v2）：組んだ相手と、空いている会議室へ（相手も歩いて来る）。2026-12-15 本人「組む相手を 1 人選んで会議室へ」 */
  const meetNow = async () => {
    const pt = partner();
    if (!live() || !pt) return;
    if (!room) {
      const busy = busyRooms();
      const d = (id: CharId, r: StrategyRoom) => distToMeeting(s, id, r.id);
      const r = STRATEGY_ROOMS.filter((x) => !busy.has(x.id)).sort((a, b) => d('hero', a) + d(pt, a) - d('hero', b) - d(pt, b))[0];
      if (!r) { Sound.se('error'); toast(t('ct2.roomsFull'), 'bad', 3600); return; }
      room = { id: r.id, members: [] };
    }
    if (!room.members.includes(pt)) room.members.push(pt);
    const r = roomById(room.id)!;
    toast(t('ct2.meetGo', { name: shortName(s, pt), room: r.name, where: t(`strat.where.${r.id}`) }), 'info', 5200);
  };
  /** このラウンド・この相談で、会議室の作戦ボードを開いたか（「会議へ」の呼びかけを消す） */
  const boarded = new Set<string>();
  const openRoom = async (roomId: string) => {
    const r = roomById(roomId);
    if (!r) return;
    if (step !== null) {
      const busy = npcMeets.get(roomId);
      if (busy && room?.id !== roomId) { toast(t('ct2.roomBusy', { names: busy.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }), 'info', 3600); stepInside(); return; }
      const pt = partner();
      if (!pt) { toast(t('ct2.roomNoTeam'), 'info', 3600); stepInside(); return; }
      if (!room || room.id !== roomId) room = { id: roomId, members: [pt] };
      if (!room.members.includes(pt)) room.members.push(pt);
      // 部屋に入るだけでは開かない。席に座ると、卓に今回の盤が大きく出る（2026-12-15 本人「会議室の卓に座ると今回のマップが大きく出る」）
      if (!seated()) { stepInside(); toast(t('ct2.sitHint'), 'info', 3000); return; }
    } else if (!room || room.id !== roomId) { toast(t('ct.roomEmpty', { room: r?.name ?? '' }), 'info', 3600); return; }
    const arrived = () => (room?.members ?? []).filter((m) => s.actors[m].pos.room === MEETING_MAPS[roomId]);
    const coming = () => (room?.members ?? []).filter((m) => s.actors[m].pos.room !== MEETING_MAPS[roomId]);
    reopen = () => { if (!menuClose && s.actors.hero.pos.room === MEETING_MAPS[roomId]) void openRoom(roomId); };
    if (step !== null) {
      // v2：組んだ 2 人の会議の画面（相方が議題を順に出す。ui/games/ctmeet.ts）
      boarded.add(`${round}:${step}`);
      const pt = partner()!;
      const res = await openCtMeeting({
        game: s, st, view, partner: pt, step, round, roomName: r.name, live,
        arrived: () => s.actors[pt]?.pos.room === MEETING_MAPS[roomId],
        nm, say: say2, submit, npcMove, heroMove: (mv) => { if (!live() || !CT.validate(st(), 'hero', mv)) return false; CT.submit(st(), 'hero', mv); return true; }, touched: (p) => dirty.add(p), onOpen: (c) => { menuClose = c; },
      });
      menuClose = null;
      if (res === 'done') toast(t('ct.board.sayDone'), 'good', 2600);
      return;
    }
    const res = await planBoard(step !== null ? [partner()!] : arrived(), { name: r.name, arrived, coming, leave: exitRoom, onOpen: (c) => { menuClose = c; } });
    menuClose = null;
    if (res === 'done') toast(t('ct.board.sayDone'), 'good', 2600); else if (res === 'fail') toast(t('ct.board.sayFail'), 'info', 2600);
  };

  /**
   * 作戦ボード：卓の盤を大きく出し、各人の番号・置く場所・石の場所を決める。全員が「乗る」と言えば成立（3 巡まで）。
   * 会議室ではボードに盤を出して場所まで決める。ホールで近くの人と話す時は番号だけ（board 無し）。
   */
  const BOARD_ROUNDS = 3;
  const planBoard = (first: NpcId[], inRoom?: { name: string; arrived: () => NpcId[]; coming: () => NpcId[]; leave: () => void; onOpen: (close: () => void) => void }): Promise<'done' | 'fail' | 'cancel'> => new Promise((resolve) => {
    let layer: Layer;
    let members: CharId[] = ['hero', ...first.filter(sameTable)];
    const terms: Record<string, CtTerm> = {};
    let verdicts: Record<string, PlanVerdict> | null = null;
    let tries = 0;
    let phase: 'edit' | 'asked' | 'done' | 'fail' = 'edit';
    let sel: CharId = 'hero';
    let mode: 'piece' | 'stone' = 'piece';
    let rot = 0;
    let callMsg = '';
    let closed = false;
    let iv: ReturnType<typeof setInterval> | undefined;
    const v0 = view();
    const tb = v0.tables[myTable];
    const col = colorIn(tb);
    const body = h('div', { class: 'ct-planboard' });
    // 下の操作（部屋を出る・この作戦でいい？）は、盤の上に浮かせずパネルのいちばん下に固定する（2026-12-15 本人の実機：真ん中に出て邪魔）
    const foot = h('div', { class: 'row ct-pb-foot', style: 'gap:8px;flex-wrap:wrap;justify-content:center' });
    // v2（2026-12-15 本人）：組んだ 2 人の会議。取った後は番号が決まっていて、ほかの人の駒を仮置きして「誰がどう置きそうか」を試せる
    const v2 = step !== null;
    const after = step === 1;
    let swap = false;
    /** ほかの人の仮置き（シミュレーション。約束ではなく、相手にも送らない） */
    const sims: Record<string, CtTerm> = {};
    const others = after ? tb.placeOrder.filter((x) => !members.includes(x)) : [];
    if (v2) {
      for (const m of members) {
        if (after) terms[m] = { num: tb.picks[m] };
        if (m === 'hero') continue;
        // 組んだ相手は、自分の案を先に出す（取る前は取りたい番号、取った後は置きたい場所と石）
        const idea = ctIdea(view(m as NpcId), buildCtx(s, m, 'ct', rngOf(s)));
        if (after || stockOf(tb)[idea.num] > 0) terms[m] = idea;
      }
      if (after) for (const x of others) sims[x] = { num: tb.picks[x] };
    }
    const close = (r: 'done' | 'fail' | 'cancel') => { if (closed) return; closed = true; if (iv) clearInterval(iv); closeLayer(layer); if (inRoom) G.heroBusy = false; resolve(r); };
    const ask = () => {
      if (!live()) { close('cancel'); return; }
      tries++;
      verdicts = {};
      for (const m of members) if (m !== 'hero') verdicts[m] = planVerdict(view(m as NpcId), buildCtx(s, m, 'ct', rngOf(s)), 'hero', terms, swapOk() && swap);
      const all = members.filter((m) => m !== 'hero');
      if (all.every((m) => verdicts![m].verdict === 'yes')) {
        phase = 'done';
        const req: CtReq = { kind: 'propose', to: all, terms: structuredClone(terms), board: !!inRoom, ...(swapOk() && swap ? { swap: true } : {}) };
        if (canOffer(st(), 'hero', req)) { submit({ t: 'offer', ...req }); for (const x of all) dirty.add(x as NpcId); }
      } else phase = tries >= BOARD_ROUNDS ? 'fail' : 'asked';
      Sound.se(phase === 'done' ? 'confirm' : 'chip');
      draw();
    };
    /** 交代の約束を付けられるか（取る前・最後のラウンドでない・番号が違う 2 人） */
    const swapOk = () => v2 && !after && round < CT_ROUNDS - 1 && members.length === 2 && !!terms[members[0]] && !!terms[members[1]] && terms[members[0]].num !== terms[members[1]].num;
    const occAll = () => {
      const o = occOf(tb);
      for (const [m, tm] of [...Object.entries(terms), ...Object.entries(sims)]) { if (m === sel) continue; if (tm.at) for (const c of cellsAt(v0.board, tm.num, tm.at) ?? []) o.add(c); if (tm.stone !== undefined) o.add(tm.stone); }
      return o;
    };
    /** 予想：まだ決めていない人を、置く順に、隙間を作らない場所へ置いてみる */
    const forecast = () => {
      const fixed: Record<string, CtTerm['at']> = {};
      for (const [m, tm] of [...Object.entries(terms), ...Object.entries(sims)]) if (tm.at) fixed[m] = tm.at;
      const stones = Object.values(terms).flatMap((tm) => (tm.stone !== undefined ? [tm.stone] : []));
      const res = ctForecast(v0.board, tb, fixed, stones);
      for (const x of others) {
        if (sims[x].at) continue;
        const cells = res[x];
        if (!cells) continue;
        // 覆うマスから置き方を戻す（向きを試して同じマスになるもの）
        for (const o of orientsOf(tb.picks[x])) {
          const minx = Math.min(...cells.map((c) => c % v0.board.w)), miny = Math.min(...cells.map((c) => Math.floor(c / v0.board.w)));
          const ox = Math.min(...o.cells.map((c) => c[0])), oy = Math.min(...o.cells.map((c) => c[1]));
          const at = { rot: o.rot, x: minx - ox, y: miny - oy };
          const cs = cellsAt(v0.board, tb.picks[x], at);
          if (cs && cs.length === cells.length && cs.every((c) => cells.includes(c))) { sims[x].at = at; break; }
        }
      }
      Sound.se('chip');
      draw();
    };
    const onCell = (i: number) => {
      if (phase === 'done' || phase === 'fail') return;
      if (sims[sel]) {
        // 仮置き：ほかの人の駒を試しに置く（石は無し）
        const sm = sims[sel];
        const at = atFor(v0, sm.num, i, rot, occAll());
        if (at && cellsAt(v0.board, sm.num, at, occAll())) { sm.at = at; rot = at.rot; Sound.se('chip'); draw(); } else Sound.se('error');
        return;
      }
      const tm = terms[sel];
      if (!tm) { toast(t('ct.board.numFirst'), 'info', 2200); return; }
      if (mode === 'stone') { tm.stone = tm.stone === i ? undefined : i; if (tm.stone === undefined) delete tm.stone; }
      else {
        const at = atFor(v0, tm.num, i, rot, occAll());
        if (at && cellsAt(v0.board, tm.num, at, occAll())) { tm.at = at; rot = at.rot; } else { Sound.se('error'); return; }
      }
      verdicts = null; phase = 'edit';
      Sound.se('chip');
      draw();
    };
    // 返事は話す人の口調で（2026-12-04 本人：ゲートの卓でココが「いいだろう」と言っていた件と同じ）
    const lineOf = (m: CharId, x: PlanVerdict): string => {
      const say = (key: string, vars?: Record<string, string | number>) => (m === 'hero' ? t(key, vars) : tn(key, m, vars));
      if (v2 && m !== 'hero' && (x.verdict === 'yes' || x.reason === 'loss' || x.reason === 'distrust')) return say2(m, x.verdict === 'yes' ? 'plan_yes' : x.reason === 'loss' ? 'plan_no' : 'team_distrust');
      return x.verdict === 'yes' ? say('ct.board.v.yes') : x.verdict === 'alt' ? say('ct.board.v.alt', { n: x.alt ?? 0 }) : say(`ct.board.v.no.${x.reason ?? 'loss'}`);
    };
    const draw = () => {
      clear(body);
      const locked = phase === 'done' || phase === 'fail';
      const stock = stockOf(tb);
      const used = (n: number, except: CharId) => Object.entries(terms).filter(([m, tm]) => m !== except && tm.num === n).length;
      // 組んだ相手の最初の一言（相手の案。取る前は番号、取った後は置きたい場所）
      const mate = v2 ? members.find((m) => m !== 'hero') : undefined;
      if (mate && terms[mate] && phase === 'edit' && !verdicts) body.append(h('div', { class: 'ct-pb-idea' }, face(mate), h('span', null, say2(mate, after ? 'idea1' : 'idea0', { n: terms[mate].num }))));
      body.append(h('div', { class: 'dim small' }, phase === 'done' ? t('ct.board.done') : phase === 'fail' ? t('ct.board.fail') : `${t(inRoom ? 'ct.board.note' : 'ct.board.noteHall')}　${t('ct.board.round', { n: Math.min(BOARD_ROUNDS, tries + (phase === 'edit' ? 1 : 0)), max: BOARD_ROUNDS })}`));
      const rows = h('div', { class: `ct-pb-rows${after ? ' after' : ''}` }, members.map((m) => {
        const x = verdicts?.[m];
        const tm = terms[m];
        return h('div', { class: `ct-pb-row${sel === m ? ' sel' : ''}${x ? ` v-${x.verdict}` : ''}`, onclick: () => { sel = m; draw(); } },
          h('div', { class: 'cg-edit-row' }, face(m), h('span', { class: `ct-dot c-${col(m)}` }), h('b', { class: 'nm' }, nm(m)),
            after ? (tm ? numBadge(tm.num, 'sm') : null) : h('span', { class: 'ct-pb-nums' }, CT_NUMS.map((n) => button(String(n), () => { if (locked) return; if (tm?.num === n) return; terms[m] = { num: n }; sel = m; verdicts = null; phase = 'edit'; Sound.se('chip'); draw(); }, { small: true, cls: `ct-nbtn${tm?.num === n ? ' on' : ''}`, disabled: locked || (tm?.num !== n && used(n, m) >= stock[n]) }))),
            inRoom && tm ? h('small', { class: 'dim' }, `${tm.at ? t('ct.board.hasAt') : t('ct.board.noAt')}${tm.stone !== undefined ? t('ct.board.hasStone') : ''}`) : null,
            m !== 'hero' && members.length > 2 && !locked ? button(t('ct.board.drop'), () => { members = members.filter((y) => y !== m); delete terms[m]; verdicts = null; phase = 'edit'; if (sel === m) sel = 'hero'; draw(); }, { small: true, kind: 'ghost' }) : null),
          x ? h('div', { class: 'cgb-say' }, h('span', { class: `cgb-tag v-${x.verdict}` }, t(`ct.board.tag.${x.verdict}`)), h('span', { class: 'cgb-line' }, lineOf(m, x)),
            x.verdict === 'alt' && x.alt !== undefined && phase === 'asked' ? button(t('ct.board.adopt', { n: x.alt }), () => { terms[m] = { ...terms[m], num: x.alt! }; delete terms[m].at; ask(); }, { small: true, kind: 'primary' }) : null) : null);
      }));
      // 交代の約束（v2・取る前）：大きい番号の人が、次のラウンドは小さい番号を取る
      if (swapOk() && !locked) {
        const [a, b] = members;
        const debtor = terms[a].num > terms[b].num ? a : b;
        rows.append(h('label', { class: `ct-pb-swap${swap ? ' on' : ''}` }, h('input', { type: 'checkbox', checked: swap, onchange: (e: Event) => { swap = (e.target as HTMLInputElement).checked; verdicts = null; phase = 'edit'; Sound.se('chip'); draw(); } }),
          h('span', null, t('ct2.swapLabel', { name: nm(debtor) }))));
      } else if (swapOk() && swap) rows.append(h('div', { class: 'ct-pb-swap on small' }, t('ct2.swapOn')));
      // 取った後（v2）：ほかの人の駒を仮置きして、誰がどこに置きそうかを試す
      if (after && others.length) {
        rows.append(h('div', { class: 'ct-pb-sims' },
          h('div', { class: 'row', style: 'gap:6px;align-items:center;justify-content:space-between' }, h('small', { class: 'gold' }, t('ct2.simTitle')), button(t('ct2.forecast'), forecast, { small: true })),
          // 1 人 1 枚の小さな札（置く順・顔・番号）。押すとその人の駒を盤に仮置きできる。置いた札は色の枠、もう一度押して「外す」
          h('div', { class: 'ct-pb-simgrid' }, others.map((x) => h('div', { class: `ct-pb-sim${sel === x ? ' sel' : ''}${sims[x].at ? ' set' : ''}`, title: nm(x), onclick: () => { Sound.se('select'); if (sel === x && sims[x].at) { delete sims[x].at; draw(); return; } sel = x; rot = orientsOf(tb.picks[x])[0].rot; draw(); } },
            h('span', { class: 'ct-pb-ord' }, String(tb.placeOrder.indexOf(x) + 1)), face(x), h('span', { class: `ct-dot c-${col(x)}` }), numBadge(tb.picks[x], 'sm'),
            h('small', { class: 'nm' }, sel === x && sims[x].at ? t('ct2.simClear') : nm(x)))))));
      }
      let boardBox: HTMLElement | null = null;
      if (inRoom) {
        const plans = [...Object.entries(terms).map(([m, tm]) => ({ cells: tm.at ? cellsAt(v0.board, tm.num, tm.at) ?? [] : [], ...(tm.stone !== undefined ? { stone: tm.stone } : {}), color: col(m as CharId), who: m as CharId, num: tm.num })),
          ...Object.entries(sims).map(([m, tm]) => ({ cells: tm.at ? cellsAt(v0.board, tm.num, tm.at) ?? [] : [], color: col(m as CharId), who: m as CharId, num: tm.num, sim: true }))];
        const tm = terms[sel] ?? sims[sel];
        boardBox = h('div', { class: 'ct-pb-board' },
          boardEl({ board: v0.board, placed: tb.placed, colorOf: col, plans, onCell: locked ? undefined : onCell, cell: 32 }),
          h('div', { class: 'row', style: 'gap:6px;justify-content:center;align-items:center' },
            h('small', { class: 'gold' }, t('ct.board.editing', { name: nm(sel) })),
            tm ? numBadge(tm.num, 'sm') : null,
            tm ? pieceEl(tm.num, orientsOf(tm.num).find((o) => o.rot === rot)?.cells ?? orientsOf(tm.num)[0].cells, 10, col(sel)) : null),
          h('div', { class: 'row', style: 'gap:6px;justify-content:center' },
            button(t('ct.modePiece'), () => { mode = 'piece'; draw(); }, { small: true, cls: mode === 'piece' ? 'on' : '', disabled: locked }),
            button(t('ct.modeStone'), () => { mode = 'stone'; draw(); }, { small: true, cls: mode === 'stone' ? 'on' : '', disabled: locked || !!sims[sel] }),
            button(t('ct.rotate'), () => { if (!tm) return; const os = orientsOf(tm.num); rot = os[(os.findIndex((o) => o.rot === rot) + 1) % os.length].rot; draw(); }, { small: true, disabled: locked || !tm })));
        // 使い方は左の列（人の行の下）へ。右の列を低くして、下のボタンまで 1 画面に収める
        rows.append(h('div', { class: 'dim small ct-pb-how' }, t('ct.board.howTo', { free: freeCells(v0.board, occOf(tb)).length })));
      }
      const addable = (inRoom ? inRoom.arrived() : npcs.filter((x) => sameTable(x) && nearHero(x, 4))).filter((x) => !members.includes(x));
      const coming = inRoom?.coming() ?? [];
      const ready = members.length >= 2 && members.every((m) => terms[m]);
      const canCall = !v2 && !!inRoom && !locked && !verdicts && (room?.members.length ?? 0) < Math.min(3, MEETING_CAPACITY - 1) && callable().length > 0;
      const extra: HTMLElement[] = [];
      if (coming.length) extra.push(h('div', { class: 'strat-coming dim small' }, t('strat.coming', { names: coming.map((x) => shortName(s, x)).join(t('eng.listSep')) })));
      if (inRoom && members.length < 2) extra.push(h('div', { class: 'dim small' }, t('strat.roomWait')));
      if (callMsg) extra.push(h('div', { class: 'gold small' }, callMsg));
      body.append(h('div', { class: 'ct-pb' }, rows, boardBox), ...extra);
      clear(foot);
      foot.append(...[
          canCall ? button(t('strat.cmdCall'), async () => {
            const who = await choose<NpcId | null>(t('strat.callTitle'), t('ct.callText'), [...callable().map((x) => ({ label: nm(x), value: x as NpcId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
            if (!who || closed || !live()) return;
            const r = inviteToRoom(who);
            callMsg = r === 'full' ? t('strat.full') : r === 'no' ? t('strat.callNo', { name: shortName(s, who) }) : t('strat.callYes', { name: shortName(s, who) });
            Sound.se(r === 'full' || r === 'no' ? 'chip' : 'confirm');
            draw();
          }, { small: true }) : null,
          !v2 && !locked && addable.length && members.length < 4 ? button(t('ct.addPerson'), async () => {
            const who = await choose<CharId | null>(t('ct.addPerson'), t('ct.addNote'), [...addable.map((x) => ({ label: nm(x), value: x as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
            if (who) { members.push(who); verdicts = null; phase = 'edit'; draw(); }
          }, { small: true }) : null,
          inRoom ? button(t('strat.leaveRoom'), () => { close(phase === 'done' ? 'done' : phase === 'fail' ? 'fail' : 'cancel'); inRoom.leave(); }, { kind: 'ghost' }) : null,
          !locked ? button(t('ct.board.ask'), ask, { kind: 'primary', disabled: !ready || phase === 'asked' }) : null].filter((x): x is HTMLButtonElement => !!x));
    };
    draw();
    const onCancel = () => close(phase === 'done' ? 'done' : phase === 'fail' ? 'fail' : 'cancel');
    layer = openLayer(h('div', { class: 'overlay' }, h('div', { class: 'panel dialog ct-pb-panel has-x' }, closeX(inRoom ? t('strat.closeMenu') : t('common.cancel'), () => onCancel(), 'panel-x'), h('div', { class: 'panel-title' }, inRoom ? `${inRoom.name}　${t('ct.board.title')}` : t('ct.board.titleHall')), body, foot)), { pausesClock: false, name: inRoom ? 'hallRoom' : 'choose', onCancel });
    if (inRoom) {
      G.heroBusy = true;
      inRoom.onOpen(onCancel);
      let key = '';
      iv = setInterval(() => {
        if (closed) return;
        if (!live()) { onCancel(); return; }
        const k = `${inRoom.arrived().join(',')}|${inRoom.coming().join(',')}`;
        if (k === key) return;
        key = k;
        if (!v2 && phase === 'edit' && !verdicts) for (const x of inRoom.arrived()) if (!members.includes(x) && members.length < 4 && sameTable(x)) members.push(x);
        if (phase === 'edit') draw();
      }, 700);
    }
  });

  /** NPC から届いた話に答える */
  const answerOffers = async (npc: NpcId, api: HallTalkApi) => {
    for (const o of toHero(npc)) deliver(o);
    for (const o of view().inbox.filter((x) => x.from === npc)) {
      if (!live()) return;
      if (o.kind === 'team') {
        api.say(say2(npc, 'team_q'));
        const taken = !!partner();
        const ok = taken ? false : await choose(t('ct2.teamIn', { name: shortName(s, npc) }), t('ct2.teamInNote'), [{ label: t('ct2.teamOk'), value: true, kind: 'primary' }, { label: t('ct.decline'), value: false }], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ok });
        dirty.add(npc);
        if (ok && view().partner === npc) { Sound.se('confirm'); toast(t('ct2.teamToast', { name: shortName(s, npc) }), 'good', 3600); api.say(say2(npc, 'deal_ok')); }
        else api.say(say2(npc, 'heard'));
        continue;
      }
      if (o.kind === 'ask' && step === 1) {
        api.say(say2(npc, 'ask_q_area'));
        const sworn = isTrueAlly(s, npc);
        const ans = await choose<CtArea | 'secret' | null>(t('ct2.askAreaIn', { name: shortName(s, npc) }), sworn ? `${t('ct.askInNote')}\n${t('ta.noLie')}` : t('ct.askInNote'), [
          ...(['nw', 'ne', 'c', 'sw', 'se'] as CtArea[]).map((a) => ({ label: t('ct2.sayArea', { area: areaName(a) }), value: a as CtArea | 'secret' | null })),
          { label: t('ct.sayUndecided'), value: null },
          { label: t('ct.saySecret'), value: 'secret' },
        ], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        const myNum = view().tables[myTable].picks.hero ?? 0;
        submit({ t: 'reply', offer: o.id, yes: ans !== 'secret', answer: ans === 'secret' ? 'secret' : ans === null ? null : { num: myNum, area: ans } });
        dirty.add(npc);
        api.say(say2(npc, 'heard'));
        continue;
      }
      if (o.kind === 'ask') {
        api.say(step !== null ? say2(npc, 'ask_q') : line('ask_q'));
        const sworn = isTrueAlly(s, npc);
        const mine = view().intent;
        const stock = stockOf(view().tables[myTable]);
        const ans = await choose<number | 'secret' | null>(t('ct.askIn', { name: shortName(s, npc) }), sworn ? `${t('ct.askInNote')}\n${t('ta.noLie')}` : t('ct.askInNote'), [
          ...CT_NUMS.filter((n) => stock[n] > 0).map((n) => ({ label: t('ct.sayNum', { n }), value: n as number | 'secret' | null, kind: n === mine ? ('primary' as const) : undefined, disabled: sworn && mine !== null && n !== mine })),
          { label: t('ct.sayUndecided'), value: null, disabled: sworn && mine !== null },
          { label: t('ct.saySecret'), value: 'secret' },
        ], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ans !== 'secret', answer: ans === 'secret' ? 'secret' : ans === null ? null : { num: ans } });
        dirty.add(npc);
        api.say(line('heard'));
      } else if (o.kind === 'tell') {
        api.say(line('tell_self', { n: o.num! }));
        submit({ t: 'reply', offer: o.id, yes: true });
      } else if (o.kind === 'block') {
        api.say(line('block_q', { name: shortName(s, o.about!) }));
        const ok = await choose(t('ct.blockIn', { name: shortName(s, npc) }), t('ct.blockText', { x: shortName(s, o.about!) }), [{ label: t('ct.blockOk'), value: true, kind: 'primary' }, { label: t('ct.decline'), value: false }], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ok });
        dirty.add(npc);
        api.say(line(ok ? 'deal_ok' : 'heard'));
      } else {
        const a = o.terms![npc]?.num ?? 0;
        const b = o.terms!.hero?.num ?? 0;
        api.say(step !== null ? say2(npc, o.swap ? 'plan_q_swap' : 'plan_q', { a, b }) : line('plan_q'));
        const fig = h('div', { class: 'cg-propose-fig' }, Object.entries(o.terms!).map(([m, tm]) => h('div', { class: 'cg-term' }, face(m), h('span', { class: 'nm' }, nm(m as CharId)), h('span', { class: 'cg-arrow' }, '→'), numBadge(tm.num, 'sm'), tm.at ? h('small', { class: 'dim' }, t('ct.board.hasAt')) : null)));
        const swapNote = o.swap ? h('div', { class: 'gold small' }, t('ct2.swapIn', { name: shortName(s, npc) })) : null;
        const ok = await choose(t('ct.planIn', { name: shortName(s, npc) }), h('div', null, fig, swapNote, h('div', { class: 'dim small' }, t('ct.planFree'))), [{ label: t('ct.planOk'), value: true, kind: 'primary' }, { label: t('ct.decline'), value: false }], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ok });
        dirty.add(npc);
        api.say(line(ok ? 'deal_ok' : 'heard'));
      }
    }
  };

  const sendCard = (npc: NpcId, api: HallTalkApi, req: CtReq): CtOffer | null => {
    if (!live() || !canOffer(st(), 'hero', req)) { api.say(line('again')); return null; }
    const before = st().offers.length;
    submit({ t: 'offer', ...req } as CtMove);
    const o0 = offerFrom(before);
    const o = o0 && st().offers.find((x) => x.id === o0.id);
    if (!o) return null;
    dirty.add(npc);
    Sound.se(o.replies[npc] === 'yes' ? 'confirm' : 'chip');
    return o;
  };

  const answerLine = (o: CtOffer) => {
    const a = o.answer;
    const who = o.to[0];
    if (step !== null) {
      if (a === 'secret') return say2(who, 'ask_secret');
      if (!a) return say2(who, 'ask_vague');
      return a.area && (o.step ?? 0) === 1 ? say2(who, 'ask_say_area', { area: areaName(a.area) }) : say2(who, 'ask_say', { n: a.num });
    }
    if (a === 'secret') return line('ask_secret');
    if (!a) return line('ask_vague');
    return line('ask_say', { n: a.num });
  };

  /** 組むのを断られた相手（このラウンド。同じ相手に何度も頼まない） */
  const refused = new Set<NpcId>();
  /**
   * v2 の会話（2026-12-15 本人）：聞く（取る前は番号、取った後は置く場所）・伝える（取る前だけ）・組む（1 人だけ。組まなくてもよい）・ふさぐ相談・情報。
   * 作戦（番号・場所・石・交代の約束）は、組んだ相手と会議室の卓で決める
   */
  const talk2 = (npc: NpcId): HallCommand[] => {
    const out: HallCommand[] = [];
    if (toHero(npc).length || view().inbox.some((o) => o.from === npc)) out.push({ label: t('ct.cmdAnswer'), icon: 'contract', run: (api) => answerOffers(npc, api) });
    out.push({
      head: 'ask', label: t(step === 1 ? 'ct2.card.askArea' : 'ct.card.ask'), hint: t(step === 1 ? 'ct2.hint.askArea' : 'ct.hint.ask'), icon: 'cmd_gate_ask',
      run: (api) => {
        const prev = offersNow().find((o) => o.from === 'hero' && o.kind === 'ask' && o.to[0] === npc && (o.step ?? 0) === step);
        if (prev) { api.say(`${say2(npc, 'again')}\n${answerLine(prev)}`); return; }
        const o = sendCard(npc, api, { kind: 'ask', to: npc });
        if (o) api.say(answerLine(o));
      },
    });
    if (step === 0) out.push({
      head: 'tell', label: t('ct.card.tell'), hint: t('ct.hint.tell'),
      run: async (api) => {
        const mine = view().intent;
        const stock = stockOf(view().tables[myTable]);
        const r = await composeCard<string>({ title: t('ct.card.tell'), where: CT_NUMS.filter((n) => stock[n] > 0).map((n) => ({ value: String(n), label: t('ct.numLabel', { n }) })), whereLabel: t('ct.whichNum'), name: nm, send: t('tc.sendTell'), init: { where: mine !== null ? String(mine) : undefined },
          sentence: (_w, n) => t('ct.s.tell', { n: n ?? t('ct.someNum') }),
          note: (_w, n) => (!n ? null : mine === null ? t('ct.truthNone') : Number(n) === mine ? t('tc.truthTrue') : t('ct.truthLie', { n: mine })) });
        if (!r?.where || !live()) return;
        const o = sendCard(npc, api, { kind: 'tell', to: npc, num: Number(r.where) });
        if (o) api.say(say2(npc, o.replies[npc] === 'yes' ? 'tell_ok' : 'tell_doubt', { n: r.where }));
      },
    });
    const pt = partner();
    if (pt === npc) {
      out.push({ head: 'deal', label: t('ct2.cmdMeet'), hint: t('ct2.hint.meet'), icon: 'contract', disabled: !live(), run: () => { void meetNow(); } });
    } else if (step === 0 && !pt) {
      const theirs = st().teams?.[round]?.[npc];
      out.push({
        head: 'deal', label: t('ct2.cmdTeam'), icon: 'cmd_gate_coop', disabled: !live() || !!pt || refused.has(npc),
        hint: pt ? t('ct2.teamHave', { name: shortName(s, pt) }) : refused.has(npc) ? t('ct2.teamRefused', { name: shortName(s, npc) }) : t('ct2.hint.team'),
        run: (api) => {
          if (!live() || partner()) return;
          if (theirs) { refused.add(npc); api.say(say2(npc, 'team_taken')); return; }
          const o = sendCard(npc, api, { kind: 'team', to: npc });
          if (!o) return;
          const x = st().offers.find((y) => y.id === o.id)!;
          if (x.replies[npc] === 'yes') {
            api.say(say2(npc, 'team_yes'));
            toast(t('ct2.teamToast', { name: shortName(s, npc) }), 'good', 3600);
          } else {
            refused.add(npc);
            api.say(say2(npc, x.tone[npc] ?? 'team_no'));
          }
        },
      });
    }
    // 「ふさごう」「約束」の札は v2 では出さない（2026-12-15 本人「組んでないのに塞ごうとかできていいの？」→ ふさぐ話は組んだ相手との会議の中だけ。
    // 約束・聞いた話は帯の「情報・約束」で見る）。札は 聞く・伝える・組む（会議）の 3 つまで
    return out;
  };

  const talk = (npc: NpcId): HallCommand[] => {
    if (step !== null) return talk2(npc);
    const out: HallCommand[] = [];
    const same = sameTable(npc);
    if (toHero(npc).length || view().inbox.some((o) => o.from === npc)) out.push({ label: t('ct.cmdAnswer'), icon: 'contract', run: (api) => answerOffers(npc, api) });
    out.push({
      head: 'ask', label: t('ct.card.ask'), hint: t('ct.hint.ask'), icon: 'cmd_gate_ask',
      run: (api) => {
        const prev = offersNow().find((o) => o.from === 'hero' && o.kind === 'ask' && o.to[0] === npc);
        if (prev) { api.say(`${line('again')}\n${answerLine(prev)}`); return; }
        const o = sendCard(npc, api, { kind: 'ask', to: npc });
        if (o) api.say(answerLine(o));
      },
    });
    out.push({
      head: 'tell', label: t('ct.card.tell'), hint: t('ct.hint.tell'),
      run: async (api) => {
        const mine = view().intent;
        const stock = stockOf(view().tables[myTable]);
        const r = await composeCard<string>({ title: t('ct.card.tell'), where: CT_NUMS.filter((n) => stock[n] > 0).map((n) => ({ value: String(n), label: t('ct.numLabel', { n }) })), whereLabel: t('ct.whichNum'), name: nm, send: t('tc.sendTell'), init: { where: mine !== null ? String(mine) : undefined },
          sentence: (_w, n) => t('ct.s.tell', { n: n ?? t('ct.someNum') }),
          note: (_w, n) => (!n ? null : mine === null ? t('ct.truthNone') : Number(n) === mine ? t('tc.truthTrue') : t('ct.truthLie', { n: mine })) });
        if (!r?.where || !live()) return;
        const o = sendCard(npc, api, { kind: 'tell', to: npc, num: Number(r.where) });
        if (o) api.say(line(o.replies[npc] === 'yes' ? 'tell_ok' : 'tell_doubt', { n: r.where }));
      },
    });
    out.push({
      head: 'deal', label: t('ct.card.room'), hint: same ? t('ct.hint.room') : t('ct.otherTable'), icon: 'contract', disabled: !same || !live() || !!room?.members.includes(npc),
      run: (api) => {
        const r = inviteToRoom(npc);
        if (r === 'full') { api.say(t('strat.full')); return; }
        if (r === 'no') { api.say(say(s, npc, 'consult_no')); return; }
        api.say(`${say(s, npc, 'consult_yes')}\n${t('strat.walkThere', { room: r.name, where: t(`strat.where.${r.id}`) })}`);
      },
    });
    out.push({
      head: 'deal', label: t('ct.card.propose'), hint: same ? t('ct.hint.propose') : t('ct.otherTable'), icon: 'cmd_gate_coop', disabled: !same || !live(),
      run: async (api) => {
        const res = await planBoard([npc]);
        if (res === 'done') api.say(line('deal_ok'));
        else if (res === 'fail') api.say(line('plan_no'));
      },
    });
    const others = st().players.filter((x) => x !== 'hero' && x !== npc && sameTable(x));
    out.push({
      head: 'deal', label: t('ct.card.block'), hint: same ? t('ct.hint.block') : t('ct.otherTable'), disabled: !same || !others.length,
      run: async (api) => {
        const r = await composeCard<string>({ title: t('ct.card.block'), who: others, name: nm, send: t('tc.sendDeal'),
          sentence: (w) => t('ct.s.block', { name: w ? nm(w) : t('tc.someone') }), note: (w) => (w ? t('ct.blockNote', { name: nm(w) }) : null) });
        if (!r?.who || !live()) return;
        const o = sendCard(npc, api, { kind: 'block', to: npc, about: r.who });
        if (o) api.say(line(o.replies[npc] === 'yes' ? 'deal_ok' : 'block_no'));
      },
    });
    out.push({ head: 'promise', label: t('ct.card.info'), icon: 'cmd_promise_check', run: () => openInfo() });
    return out;
  };

  /** 作戦・聞いた話の一覧（このラウンド） */
  /** 交代の約束の一行（誰が・いつ・守ったか） */
  const swapText = (x: { round: number; debtor: CharId; creditor: CharId }) => {
    if (!swapEarned(st(), { ...x, offer: 0 }) && x.round < round) return `${t('ct2.info.swap', { n: x.round + 2, debtor: nm(x.debtor), creditor: nm(x.creditor) })}${t('ct2.info.void')}`;
    const kept = swapKept(st(), { ...x, offer: 0 });
    const base = t('ct2.info.swap', { n: x.round + 2, debtor: nm(x.debtor), creditor: nm(x.creditor) });
    return kept === null ? base : `${base}${kept ? t('ct2.info.kept') : t('ct2.info.broke')}`;
  };
  /** 今のラウンドに関わる交代の約束（前のラウンドで結んだ物） */
  const dueSwap = () => view().swaps.find((x) => x.round === round - 1 && (x.debtor === 'hero' || x.creditor === 'hero') && swapEarned(st(), x));
  const openInfo = async () => {
    const v = view();
    const deals = v.deals.filter((d) => d.round === round);
    const heard = v.heard.filter((x) => x.round === round);
    const body = h('div', { class: 'col', style: 'gap:6px' },
      h('b', { class: 'gold' }, t('ct.info.deals')),
      deals.length ? deals.map((d) => h('div', { class: 'entry small' }, d.kind === 'block' ? t('ct.info.block', { names: d.members.map(nm).join(t('eng.listSep')), x: nm(d.about!) }) : Object.entries(d.terms ?? {}).map(([m, tm]) => `${nm(m as CharId)} ${tm.num}${t('ct.ban')}${tm.at ? t('ct.board.hasAt') : ''}${tm.stone !== undefined ? t('ct.board.hasStone') : ''}`).join(' ／ '))) : h('div', { class: 'dim small' }, t('ct.info.none')),
      h('b', { class: 'gold' }, t('ct.info.heard')),
      heard.length ? heard.map((x) => h('div', { class: 'entry small' }, x.area ? t('ct2.info.saidArea', { name: nm(x.from), area: areaName(x.area) }) : typeof x.num === 'number' ? t('ct.info.said', { name: nm(x.from), n: x.num }) : x.num === 'secret' ? t('ct.info.secret', { name: nm(x.from) }) : t('ct.info.vague', { name: nm(x.from) }))) : h('div', { class: 'dim small' }, t('ct.info.none')),
      ...(step !== null ? [
        h('b', { class: 'gold' }, t('ct2.info.team')),
        h('div', { class: 'entry small' }, v.partner ? t('ct2.info.partner', { name: nm(v.partner) }) : t('ct2.info.solo')),
        h('b', { class: 'gold' }, t('ct2.info.swaps')),
        v.swaps.length ? v.swaps.map((x) => h('div', { class: 'entry small' }, swapText(x))) : h('div', { class: 'dim small' }, t('ct.info.none')),
      ] : []),
      h('div', { class: 'dim small' }, t('ct.info.caveat')));
    await alertDialog(t('ct.card.info'), body, t('common.close'), true);
  };

  return {
    title: () => {
      const r = view().rows.find((x) => x.id === 'hero');
      const head = step === null ? `${t('ct.roundN', { n: round + 1, max: CT_ROUNDS })}　${tableName(myTable)}` : `${t('ct.roundN', { n: round + 1, max: CT_ROUNDS })}　${t(step ? 'ct2.step1' : 'ct2.step0')}`;
      return `${head}${r ? `　${t('ct.myTotal', { n: r.total, rank: r.rank, all: view().rows.length })}` : ''}`;
    },
    timeText: (left) => { const sec = Math.max(0, Math.ceil(left / 1000)); return t(step === 1 ? 'ct2.untilPlace' : step === 0 ? 'ct2.untilPick' : 'cg.untilStart', { m: Math.floor(sec / 60), s: String(sec % 60).padStart(2, '0') }); },
    screenLabel: t('ct.screenBtn'),
    // いま何をすればよいか（v2）：組む → 会議 → 卓に座る。取った後で組んでいなければ、盤を見て読む
    urge: (left) => {
      if (step === null || !live()) return null;
      const pt = partner();
      const here = s.actors.hero.pos.room;
      if (pt && isMeetingRoom(here) && !seated()) return t('ct2.urgeSit');
      if (pt && !isMeetingRoom(here) && !boarded.has(`${round}:${step}`) && left > 15_000) return t('ct2.urgeMeet', { name: shortName(s, pt) });
      if (!pt && step === 0 && left > 20_000) return t('ct2.urgeTeam');
      if (!pt && step === 1 && left > 20_000) return t('ct2.urgeRead');
      return null;
    },
    pick: () => {
      if (step === 1) { const n = view().tables[myTable].picks.hero; return { label: t('ct2.myPiece', { n: n ?? '-' }), cls: 'g-white' }; }
      const n = view().intent; return { label: t('ct.intentChip', { n: n ?? t('ct.none') }), cls: n ? 'g-white' : 'none' };
    },
    // 会議を開く（v2）：組んだ相手がいる時だけ、右端の札（2026-12-15 本人「組んだら会議室へ」）
    extras: step === null ? undefined : [{ label: t('ct2.meetBtn'), icon: 'contract', cls: 'ct-meet-btn', show: () => live() && !!partner() && !isMeetingRoom(s.actors.hero.pos.room), run: meetNow }],
    get tableAct() { return step === null ? undefined : { act: t('ct2.tableAct'), prompt: t('ct2.tablePrompt') }; },
    greet: (npc) => {
      if (step === null) return null;
      const due = dueSwap();
      if (due && step === 0 && (due.debtor === npc || due.creditor === npc)) return { text: say2(npc, due.debtor === npc ? 'swap_keep' : 'swap_remind') };
      return { text: say2(npc, step ? 'greet1' : 'greet0') };
    },
    quietStart: 15_000,
    quietGap: 12_000,
    readyText: t('ct.readyText'),
    notes: (queued = []) => {
      const v = view();
      const lines: string[] = step === 1 ? [t('ct2.notePlaceOrder', { list: v.tables[myTable].placeOrder.map((x, i) => `${i + 1}.${nm(x)}(${v.tables[myTable].picks[x]})`).join(' ') })] : [t('ct.noteOrder', { list: v.tables[myTable].order.map((x, i) => `${i + 1}.${nm(x)}`).join(' ') })];
      if (step !== null) {
        const due = dueSwap();
        if (due) lines.push(due.debtor === 'hero' ? t('ct2.noteOwe', { name: nm(due.creditor) }) : t('ct2.noteOwed', { name: nm(due.debtor) }));
        const pt = v.partner;
        lines.push(pt ? t('ct2.notePartner', { name: nm(pt) }) : t('ct2.noteSolo'));
      }
      if (came < MAX_APPROACH) for (const id of npcs) if (toHero(id).length && !queued.includes(id)) lines.push(t('cg.coming', { name: shortName(s, id) }));
      const d = v.deals.filter((x) => x.round === round);
      if (d.length) lines.push(t('ct.noteDeals', { n: d.length }));
      if (room) lines.push(t('cg.noteRoom', { room: roomById(room.id)?.name ?? '', names: room.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }));
      return lines.slice(0, 3);
    },
    move,
    approach,
    room: openRoom,
    canEnterRoom: () => true,
    leaveRoom: () => { menuClose?.(); reopen = null; room = null; },
    dispose: () => { if (step !== null) for (const letter of Object.keys(MEETING_MAPS)) setScreenProvider(MEETING_MAPS[letter], null); },
    reopenRoom: () => reopen?.(),
    wants: (npc) => live() && (toHero(npc).length > 0 || view().inbox.some((o) => o.from === npc)),
    // 管理人の窓口（取った後の相談の間だけ）：「1 マス削る」メダル 2 枚（2026-12-15 本人の決定。docs/medals.md）
    desk: step !== 1 ? undefined : {
      items: () => {
        const v = view();
        const n = v.tables[myTable].picks.hero;
        const block = deskBlock(s, 'hero', CT_SHAVE_COST);
        const bought = st().shaved?.hero !== undefined;
        return [{ id: 'ctShave', label: t('ct2m.shaveItem'), detail: t('ct2m.shaveDetail'), cost: CT_SHAVE_COST,
          disabled: !live() ? t('desk.cg.closed') : bought ? t(v.shave ? 'ct2m.shaveHave' : 'ct2m.shaveUsed') : n !== undefined && !v.canShave ? t('ct2m.shaveSmall') : block === 'short' ? t('desk.short', { n: s.actors.hero.pieces }) : undefined }];
      },
      buy: (id) => {
        if (id !== 'ctShave' || !live() || !view().canShave || !deskPay(s, 'hero', CT_SHAVE_COST, 'ct:shave')) return null;
        submit({ t: 'shave' });
        return h('div', { class: 'col', style: 'gap:6px' }, h('b', null, t('ct2m.shaveGot')), h('div', { class: 'dim small' }, t('ct2m.shaveHow')));
      },
    },
    info: openInfo,
    talk,
    opening: (npc, api) => answerOffers(npc, api),
    ready: () => submit({ t: 'ready' }),
    isReady: () => !!st().ready.hero,
    unready: () => submit({ t: 'unready' }),
    waitingFor: () => st().players.filter((p) => p !== 'hero' && !st().ready[p]).length,
  };
}

const MAX_APPROACH = 3;
