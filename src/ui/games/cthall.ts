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
import { boardOf, canOffer, cellsAt, CT, CT_NUMS, CT_ROUNDS, freeCells, occOf, orientsOf, planVerdict, stockOf, type CtMove, type CtOffer, type CtReq, type CtState, type CtTerm, type CtView, type PlanVerdict } from '../../matches/ct';
import { consultScore, roomById, STRATEGY_ROOMS, type StrategyRoom } from '../../core/strategy';
import { say } from '../../npc/lines';
import { ROOMS } from '../../world/maps';
import { distToMeeting, isMeetingRoom, MEETING_CAPACITY, MEETING_MAPS, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { dirTo, enterDoor, moveActor, setPathTo, speedOf } from '../../world/sim';
import { face } from '../art';
import { alertDialog, button, choose, clear, closeLayer, closeX, h, openLayer, toast, type Layer } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { composeCard } from '../talkcard';
import { setScreenProvider } from '../worldscreen';
import { setWorldCanvas } from '../worldcanvas';
import { boardEl, drawBoard, numBadge, pieceEl } from '../ctboard';
import { atFor, colorIn, tableName } from './ct';
import { isTrueAlly } from '../../core/friendship';

/** 卓（data/match_furniture.json の ct_table_a・ct_table_b）の天板のくぼみ（ワールド座標）。納品の光の範囲から少し内側 */
export const CT_TABLES = [
  { id: 'ct_table_a', depth: 841, top: { x: 973, y: 590, w: 345, h: 196 }, ring: { x: [14, 21], y: [9, 13] } },
  { id: 'ct_table_b', depth: 731, top: { x: 328, y: 480, w: 345, h: 196 }, ring: { x: [4, 11], y: [7, 11] } },
];

/** NPC の台詞（共通の一言。人物ごとの台詞は後で） */
const line = (key: string, vars: Record<string, string | number> = {}) => t(`ct.line.${key}`, vars);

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
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const live = () => st().phase === 'talk' && st().round === round;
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
      return { key: `ct:${st().round}:${st().stage}:${i}:${tb.placed.length}`, draw: (g, w, hh) => drawBoard(g, w, hh, { board: boardOf(st().round), placed: tb.placed, colorOf: colorIn(tb) }) };
    } });
  });
  setScreenProvider('main_arena', () => (G.hall?.slot === slot ? { key: `ct:${st().round}:${st().stage}`, build: () => h('div', { class: 'ct-screen' }, h('b', null, t('ct.screenTitle', { n: st().round + 1, max: CT_ROUNDS })), h('div', { class: 'ct-screen-boards' }, st().tables.map((_, i) => h('div', null, h('small', null, tableName(i)), tableBoard(slot, i))))) } : null));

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

  const move = (dt: number) => {
    if (!live()) return;
    const hero = s.actors.hero.pos;
    releaseDone();
    redo -= dt;
    if (redo <= 0 && dirty.size) { redo = 800; for (const id of [...dirty]) { dirty.delete(id); reconsider(id); } }
    for (const id of npcs) {
      const a = s.actors[id];
      if (room?.members.includes(id)) { if ((a.busyUntil ?? 0) <= s.simTime) walkToMeeting(s, a, room.id, dt); continue; }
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
        const o = toNpc(id).find((x) => s.actors[x.to[0]]?.pos.room === 'main_arena');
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
  const openRoom = async (roomId: string) => {
    const r = roomById(roomId);
    if (!r || !room || room.id !== roomId) { toast(t('ct.roomEmpty', { room: r?.name ?? '' }), 'info', 3600); return; }
    const arrived = () => (room?.members ?? []).filter((m) => s.actors[m].pos.room === MEETING_MAPS[roomId]);
    const coming = () => (room?.members ?? []).filter((m) => s.actors[m].pos.room !== MEETING_MAPS[roomId]);
    reopen = () => { if (!menuClose && s.actors.hero.pos.room === MEETING_MAPS[roomId]) void openRoom(roomId); };
    const res = await planBoard(arrived(), { name: r.name, arrived, coming, leave: exitRoom, onOpen: (c) => { menuClose = c; } });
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
    const close = (r: 'done' | 'fail' | 'cancel') => { if (closed) return; closed = true; if (iv) clearInterval(iv); closeLayer(layer); if (inRoom) G.heroBusy = false; resolve(r); };
    const ask = () => {
      if (!live()) { close('cancel'); return; }
      tries++;
      verdicts = {};
      for (const m of members) if (m !== 'hero') verdicts[m] = planVerdict(view(m as NpcId), buildCtx(s, m, 'ct', rngOf(s)), 'hero', terms);
      const all = members.filter((m) => m !== 'hero');
      if (all.every((m) => verdicts![m].verdict === 'yes')) {
        phase = 'done';
        const req: CtReq = { kind: 'propose', to: all, terms: structuredClone(terms), board: !!inRoom };
        if (canOffer(st(), 'hero', req)) { submit({ t: 'offer', ...req }); for (const x of all) dirty.add(x as NpcId); }
      } else phase = tries >= BOARD_ROUNDS ? 'fail' : 'asked';
      Sound.se(phase === 'done' ? 'confirm' : 'chip');
      draw();
    };
    const occAll = () => {
      const o = occOf(tb);
      for (const [m, tm] of Object.entries(terms)) { if (m === sel) continue; if (tm.at) for (const c of cellsAt(v0.board, tm.num, tm.at) ?? []) o.add(c); if (tm.stone !== undefined) o.add(tm.stone); }
      return o;
    };
    const onCell = (i: number) => {
      if (phase === 'done' || phase === 'fail') return;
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
      return x.verdict === 'yes' ? say('ct.board.v.yes') : x.verdict === 'alt' ? say('ct.board.v.alt', { n: x.alt ?? 0 }) : say(`ct.board.v.no.${x.reason ?? 'loss'}`);
    };
    const draw = () => {
      clear(body);
      const locked = phase === 'done' || phase === 'fail';
      const stock = stockOf(tb);
      const used = (n: number, except: CharId) => Object.entries(terms).filter(([m, tm]) => m !== except && tm.num === n).length;
      body.append(h('div', { class: 'dim small' }, phase === 'done' ? t('ct.board.done') : phase === 'fail' ? t('ct.board.fail') : `${t(inRoom ? 'ct.board.note' : 'ct.board.noteHall')}　${t('ct.board.round', { n: Math.min(BOARD_ROUNDS, tries + (phase === 'edit' ? 1 : 0)), max: BOARD_ROUNDS })}`));
      const rows = h('div', { class: 'ct-pb-rows' }, members.map((m) => {
        const x = verdicts?.[m];
        const tm = terms[m];
        return h('div', { class: `ct-pb-row${sel === m ? ' sel' : ''}${x ? ` v-${x.verdict}` : ''}`, onclick: () => { sel = m; draw(); } },
          h('div', { class: 'cg-edit-row' }, face(m), h('span', { class: `ct-dot c-${col(m)}` }), h('b', { class: 'nm' }, nm(m)),
            h('span', { class: 'ct-pb-nums' }, CT_NUMS.map((n) => button(String(n), () => { if (locked) return; if (tm?.num === n) return; terms[m] = { num: n }; sel = m; verdicts = null; phase = 'edit'; Sound.se('chip'); draw(); }, { small: true, cls: `ct-nbtn${tm?.num === n ? ' on' : ''}`, disabled: locked || (tm?.num !== n && used(n, m) >= stock[n]) }))),
            inRoom && tm ? h('small', { class: 'dim' }, `${tm.at ? t('ct.board.hasAt') : t('ct.board.noAt')}${tm.stone !== undefined ? t('ct.board.hasStone') : ''}`) : null,
            m !== 'hero' && members.length > 2 && !locked ? button(t('ct.board.drop'), () => { members = members.filter((y) => y !== m); delete terms[m]; verdicts = null; phase = 'edit'; if (sel === m) sel = 'hero'; draw(); }, { small: true, kind: 'ghost' }) : null),
          x ? h('div', { class: 'cgb-say' }, h('span', { class: `cgb-tag v-${x.verdict}` }, t(`ct.board.tag.${x.verdict}`)), h('span', { class: 'cgb-line' }, lineOf(m, x)),
            x.verdict === 'alt' && x.alt !== undefined && phase === 'asked' ? button(t('ct.board.adopt', { n: x.alt }), () => { terms[m] = { ...terms[m], num: x.alt! }; delete terms[m].at; ask(); }, { small: true, kind: 'primary' }) : null) : null);
      }));
      let boardBox: HTMLElement | null = null;
      if (inRoom) {
        const plans = Object.entries(terms).map(([m, tm]) => ({ cells: tm.at ? cellsAt(v0.board, tm.num, tm.at) ?? [] : [], ...(tm.stone !== undefined ? { stone: tm.stone } : {}), color: col(m as CharId), who: m as CharId, num: tm.num }));
        const tm = terms[sel];
        boardBox = h('div', { class: 'ct-pb-board' },
          boardEl({ board: v0.board, placed: tb.placed, colorOf: col, plans, onCell: locked ? undefined : onCell, cell: 32 }),
          h('div', { class: 'row', style: 'gap:6px;justify-content:center;align-items:center' },
            h('small', { class: 'gold' }, t('ct.board.editing', { name: nm(sel) })),
            tm ? numBadge(tm.num, 'sm') : null,
            tm ? pieceEl(tm.num, orientsOf(tm.num).find((o) => o.rot === rot)?.cells ?? orientsOf(tm.num)[0].cells, 10, col(sel)) : null),
          h('div', { class: 'row', style: 'gap:6px;justify-content:center' },
            button(t('ct.modePiece'), () => { mode = 'piece'; draw(); }, { small: true, cls: mode === 'piece' ? 'on' : '', disabled: locked }),
            button(t('ct.modeStone'), () => { mode = 'stone'; draw(); }, { small: true, cls: mode === 'stone' ? 'on' : '', disabled: locked }),
            button(t('ct.rotate'), () => { if (!tm) return; const os = orientsOf(tm.num); rot = os[(os.findIndex((o) => o.rot === rot) + 1) % os.length].rot; draw(); }, { small: true, disabled: locked || !tm })));
        // 使い方は左の列（人の行の下）へ。右の列を低くして、下のボタンまで 1 画面に収める
        rows.append(h('div', { class: 'dim small ct-pb-how' }, t('ct.board.howTo', { free: freeCells(v0.board, occOf(tb)).length })));
      }
      const addable = (inRoom ? inRoom.arrived() : npcs.filter((x) => sameTable(x) && nearHero(x, 4))).filter((x) => !members.includes(x));
      const coming = inRoom?.coming() ?? [];
      const ready = members.length >= 2 && members.every((m) => terms[m]);
      const canCall = !!inRoom && !locked && !verdicts && (room?.members.length ?? 0) < Math.min(3, MEETING_CAPACITY - 1) && callable().length > 0;
      const extra: HTMLElement[] = [];
      if (coming.length) extra.push(h('div', { class: 'strat-coming dim small' }, t('strat.coming', { names: coming.map((x) => shortName(s, x)).join(t('eng.listSep')) })));
      if (inRoom && members.length < 2) extra.push(h('div', { class: 'dim small' }, t('strat.roomWait')));
      if (callMsg) extra.push(h('div', { class: 'gold small' }, callMsg));
      body.append(h('div', { class: 'ct-pb' }, rows, boardBox), ...extra,
        h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;justify-content:center' },
          canCall ? button(t('strat.cmdCall'), async () => {
            const who = await choose<NpcId | null>(t('strat.callTitle'), t('ct.callText'), [...callable().map((x) => ({ label: nm(x), value: x as NpcId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
            if (!who || closed || !live()) return;
            const r = inviteToRoom(who);
            callMsg = r === 'full' ? t('strat.full') : r === 'no' ? t('strat.callNo', { name: shortName(s, who) }) : t('strat.callYes', { name: shortName(s, who) });
            Sound.se(r === 'full' || r === 'no' ? 'chip' : 'confirm');
            draw();
          }, { small: true }) : null,
          !locked && addable.length && members.length < 4 ? button(t('ct.addPerson'), async () => {
            const who = await choose<CharId | null>(t('ct.addPerson'), t('ct.addNote'), [...addable.map((x) => ({ label: nm(x), value: x as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
            if (who) { members.push(who); verdicts = null; phase = 'edit'; draw(); }
          }, { small: true }) : null,
          inRoom ? button(t('strat.leaveRoom'), () => { close(phase === 'done' ? 'done' : phase === 'fail' ? 'fail' : 'cancel'); inRoom.leave(); }, { kind: 'ghost' }) : null,
          !locked ? button(t('ct.board.ask'), ask, { kind: 'primary', disabled: !ready || phase === 'asked' }) : null));
    };
    draw();
    const onCancel = () => close(phase === 'done' ? 'done' : phase === 'fail' ? 'fail' : 'cancel');
    layer = openLayer(h('div', { class: 'overlay' }, h('div', { class: 'panel dialog ct-pb-panel has-x' }, closeX(inRoom ? t('strat.closeMenu') : t('common.cancel'), () => onCancel(), 'panel-x'), h('div', { class: 'panel-title' }, inRoom ? `${inRoom.name}　${t('ct.board.title')}` : t('ct.board.titleHall')), body)), { pausesClock: false, name: inRoom ? 'hallRoom' : 'choose', onCancel });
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
        if (phase === 'edit' && !verdicts) for (const x of inRoom.arrived()) if (!members.includes(x) && members.length < 4 && sameTable(x)) members.push(x);
        if (phase === 'edit') draw();
      }, 700);
    }
  });

  /** NPC から届いた話に答える */
  const answerOffers = async (npc: NpcId, api: HallTalkApi) => {
    for (const o of toHero(npc)) deliver(o);
    for (const o of view().inbox.filter((x) => x.from === npc)) {
      if (!live()) return;
      if (o.kind === 'ask') {
        api.say(line('ask_q'));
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
        api.say(line('plan_q'));
        const fig = h('div', { class: 'cg-propose-fig' }, Object.entries(o.terms!).map(([m, tm]) => h('div', { class: 'cg-term' }, face(m), h('span', { class: 'nm' }, nm(m as CharId)), h('span', { class: 'cg-arrow' }, '→'), numBadge(tm.num, 'sm'), tm.at ? h('small', { class: 'dim' }, t('ct.board.hasAt')) : null)));
        const ok = await choose(t('ct.planIn', { name: shortName(s, npc) }), h('div', null, fig, h('div', { class: 'dim small' }, t('ct.planFree'))), [{ label: t('ct.planOk'), value: true, kind: 'primary' }, { label: t('ct.decline'), value: false }], { pauses: false, cancel: false });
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
    if (a === 'secret') return line('ask_secret');
    if (!a) return line('ask_vague');
    return line('ask_say', { n: a.num });
  };

  const talk = (npc: NpcId): HallCommand[] => {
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
  const openInfo = async () => {
    const v = view();
    const deals = v.deals.filter((d) => d.round === round);
    const heard = v.heard.filter((x) => x.round === round);
    const body = h('div', { class: 'col', style: 'gap:6px' },
      h('b', { class: 'gold' }, t('ct.info.deals')),
      deals.length ? deals.map((d) => h('div', { class: 'entry small' }, d.kind === 'block' ? t('ct.info.block', { names: d.members.map(nm).join(t('eng.listSep')), x: nm(d.about!) }) : Object.entries(d.terms ?? {}).map(([m, tm]) => `${nm(m as CharId)} ${tm.num}${t('ct.ban')}${tm.at ? t('ct.board.hasAt') : ''}${tm.stone !== undefined ? t('ct.board.hasStone') : ''}`).join(' ／ '))) : h('div', { class: 'dim small' }, t('ct.info.none')),
      h('b', { class: 'gold' }, t('ct.info.heard')),
      heard.length ? heard.map((x) => h('div', { class: 'entry small' }, typeof x.num === 'number' ? t('ct.info.said', { name: nm(x.from), n: x.num }) : x.num === 'secret' ? t('ct.info.secret', { name: nm(x.from) }) : t('ct.info.vague', { name: nm(x.from) }))) : h('div', { class: 'dim small' }, t('ct.info.none')),
      h('div', { class: 'dim small' }, t('ct.info.caveat')));
    await alertDialog(t('ct.card.info'), body, t('common.close'), true);
  };

  return {
    title: () => { const r = view().rows.find((x) => x.id === 'hero'); return `${t('ct.roundN', { n: round + 1, max: CT_ROUNDS })}　${tableName(myTable)}${r ? `　${t('ct.myTotal', { n: r.total, rank: r.rank, all: view().rows.length })}` : ''}`; },
    timeText: (left) => { const sec = Math.max(0, Math.ceil(left / 1000)); return t('cg.untilStart', { m: Math.floor(sec / 60), s: String(sec % 60).padStart(2, '0') }); },
    screenLabel: t('ct.screenBtn'),
    pick: () => { const n = view().intent; return { label: t('ct.intentChip', { n: n ?? t('ct.none') }), cls: n ? 'g-white' : 'none' }; },
    quietStart: 15_000,
    quietGap: 12_000,
    readyText: t('ct.readyText'),
    notes: (queued = []) => {
      const v = view();
      const lines: string[] = [t('ct.noteOrder', { list: v.tables[myTable].order.map((x, i) => `${i + 1}.${nm(x)}`).join(' ') })];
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
    reopenRoom: () => reopen?.(),
    wants: (npc) => live() && (toHero(npc).length > 0 || view().inbox.some((o) => o.from === npc)),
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
