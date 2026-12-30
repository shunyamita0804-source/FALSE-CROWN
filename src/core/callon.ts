/**
 * NPC の方から主人公を探して誘いに来る出来事（2026-12-28 本人「こちらから行かなくて向こうから誘ってくるイベントを増やしてほしい」）。
 * ここは決まりだけ（だれが・いつ・何に誘うか、結果の当て方）。歩かせる・聞く・流すのは app/callon.ts、台詞は data/callon.json（元は tools/callon/）。
 *
 * 誘いは 4 種類：
 * - scene：その人だけの短い場面へ誘う（部屋へ連れて行くか、その場で話す）。1 場面は大会で 1 回
 * - meal ：食事の時間に、一緒に食べようと誘う　- game：遊戯室の卓・奈落棟のダイスや腕立てに誘う
 * - fetch：別の部屋で起きている出来事を知らせに来て、そこまで連れて行く
 * うるさくならない決まり：1 度に 1 人、1 人 1 日 1 回、時間帯ごとの上限（CALLON.cap）、続けて来ない間、断っても仲は下がらない。
 */
import DATA from '../data/callon.json';
import { FINAL_DAY } from '../data/config';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { inCubicle, awaitsHero, engaged } from '../world/presence';
import { asleep } from './morning';
import { isWashRoom } from '../world/toilet';
import { homeOf, isPrivateRoom } from '../world/rooms';
import { ROOMS } from '../world/maps';
import { aloneToday, mournOf } from './aftermath';
import { afterDue, noteAfter } from './afterline';
import { sociability } from './approachChat';
import { CLOCK, clockMinutes, lifeSlot } from './clock';
import { dramaOf, stageOf, dramaById } from './drama';
import { addRespect, friendOf } from './friendship';
import { hallWaiting } from './hallwait';
import { lateReserved } from './lateNights';
import { LIFE, itemDef, learnTaste, lifeFriend, lifeOf, lovedItem, type ItemId } from './life';
import { heroWing, scenesOf, wingNpcs } from './lifeScenes';
import { loverCallDue } from './lover';
import { Rng } from './rng';
import { rel } from './state';
import type { GameState } from './types';

export type LineT = [string, string?];
export interface CallOption { label: string; f: number; react: LineT[]; after: LineT; respect?: number; min?: number; item?: ItemId; tip?: boolean }
export interface CallScene {
  id: string; at: string; wing: 'living' | 'prison'; call: LineT; pre: LineT[]; q: string; options: CallOption[];
  time?: 'am' | 'night'; hero?: 'm' | 'f'; minDay?: number; friend?: number;
}
type Common = 'go' | 'no' | 'stood' | 'meal' | 'game' | 'fetch' | 'fetch1' | 'tip';
interface Person { lines: Record<Common, LineT>; scenes: CallScene[] }
export const CALLON_DATA = DATA as unknown as { ui: Record<string, string>; people: Partial<Record<NpcId, Person>> };
export const CALL_UI = CALLON_DATA.ui;
export const callLine = (npc: NpcId, k: Common): LineT => CALLON_DATA.people[npc]!.lines[k];
export const callScene = (npc: NpcId, id: string): CallScene | undefined => CALLON_DATA.people[npc]?.scenes.find((x) => x.id === id);

/** 調整値（仮の決め 2026-12-28）。時間は館の時計の通算（simTime、ミリ秒。1 秒 ≒ ゲーム内 0.46 分） */
export const CALLON = {
  /** 時間帯ごとの上限（朝・午後・夜）。奈落マッチの観戦中は来ない */
  cap: { morning: 2, house: 1, night: 2 } as Record<string, number>,
  /** 自由に動けるようになってから最初の誘いまでと、誘いが済んでから次まで */
  first: [12_000, 32_000], gap: [55_000, 85_000],
  /** 探しに来て、声をかけられないまま諦めるまで・行き先で待つ長さ */
  seek: 80_000, wait: 90_000,
  /** 声をかける距離・場面を始める距離（マス） */
  near: 2, start: 4,
  /** 次に話しかけた時の一言が出るまで（館の時計で約 60 分） */
  after: 130_000,
  /** この残り時間（ミリ秒）より短いと誘わない */
  left: 40_000,
} as const;

/** 行き先の場所：部屋と、相手が立つマス */
export const SPOTS: Record<string, { room: string; x: number; y: number }> = {
  'dining.tray': { room: 'dining', x: 14, y: 7 }, 'dining.table': { room: 'dining', x: 18, y: 9 }, 'dining.fridge': { room: 'dining', x: 27, y: 8 },
  'dining.screen': { room: 'dining', x: 38, y: 8 }, 'dining.sofa': { room: 'dining', x: 36, y: 10 },
  'study.shelf': { room: 'study', x: 15, y: 5 }, 'study.desk': { room: 'study', x: 11, y: 8 },
  'talk.sofa': { room: 'talk_room', x: 10, y: 7 }, 'talk.plant': { room: 'talk_room', x: 4, y: 5 },
  'game.table': { room: 'game_room', x: 17, y: 11 }, 'game.shelf': { room: 'game_room', x: 19, y: 7 },
  'entrance.flower': { room: 'entrance_side', x: 23, y: 10 }, 'entrance.door': { room: 'entrance_side', x: 8, y: 9 },
  'hall.center': { room: 'living_hallway', x: 16, y: 7 },
  'cells.wall': { room: 'prison_cells', x: 3, y: 10 }, 'cells.bench': { room: 'prison_cells', x: 35, y: 14 }, 'cells.wash': { room: 'prison_cells', x: 27, y: 15 },
  'cells.guard': { room: 'prison_cells', x: 32, y: 11 }, 'cells.drain': { room: 'prison_cells', x: 5, y: 11 }, 'cells.mat': { room: 'prison_cells', x: 4, y: 14 },
  'cells.table': { room: 'prison_cells', x: 16, y: 15 }, 'cells.lamp': { room: 'prison_cells', x: 25, y: 11 }, 'cells.cellfront': { room: 'prison_cells', x: 21, y: 11 },
  'cells.dice': { room: 'prison_cells', x: 20, y: 14 },
};

export type CallKind = 'scene' | 'meal' | 'game' | 'fetch';
export interface CallNow {
  kind: CallKind; npc: NpcId;
  /** scene は場面の id、game は遊びの id、fetch は出来事の印 */
  id: string;
  /** seek＝探しに来る途中、lead＝行き先へ歩いている・着いて待っている */
  phase: 'seek' | 'lead';
  room: string; x?: number; y?: number;
  until: number; day: number; dayPhase: string;
  /** fetch：話し込んでいる人たち */
  who?: NpcId[];
}
interface AfterWait { npc: NpcId; day: number; at: number; wing: string; line: LineT }
export interface CallState {
  day: number; phase: string; n: number; next: number;
  /** 済んだ場面（`人:場面`） */
  used: string[];
  /** 最後に誘いに来た日 */
  last: Partial<Record<NpcId, number>>;
  /** 誘った回数（乱数の種） */
  count: number;
  /** その日に済んだ誘いの種類（食事・遊び・知らせは続けて来ない） */
  kinds: string[];
  cur?: CallNow;
  after: AfterWait[];
}

export function callOf(s: GameState): CallState {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { callon?: CallState };
  const c = (l.callon ??= { day: 0, phase: '', n: 0, next: 0, used: [], last: {}, count: 0, kinds: [], after: [] });
  if (c.day !== s.day || c.phase !== s.phase) {
    if (c.day !== s.day) c.kinds = [];
    c.day = s.day; c.phase = s.phase; c.n = 0; c.cur = undefined;
    c.next = s.simTime + span(s, c, CALLON.first);
  }
  return c;
}
const rngAt = (s: GameState, c: CallState, k: string): Rng => Rng.derive(s.seed, `callon:${s.day}:${s.phase}:${c.count}:${k}`);
const span = (s: GameState, c: CallState, [a, b]: readonly [number, number] | readonly number[]): number => a + rngAt(s, c, 'gap').next() * (b - a);

/** 今、主人公を誘いに来てよい時間・場所か */
export function callTime(s: GameState): boolean {
  if (!(s.phase in CALLON.cap) || (s.phase === 'morning' && s.day < 2) || s.day >= FINAL_DAY || hallWaiting(s)) return false;
  const m = clockMinutes(s);
  // 朝の番組が済んで、朝食の頃から。夜は脱落の発表の後、消灯の 40 分前まで
  if (s.phase === 'morning' && m < CLOCK.show + 15) return false;
  if (m >= CLOCK.curfew - 40 || s.phaseLeft < CALLON.left || lateReserved(s, m)) return false;
  const room = s.actors.hero.pos.room;
  if (ROOMS[room]?.area !== (heroWing(s) === 'prison' ? 'prison' : 'living') || isWashRoom(room) || /_vestibule$/.test(room) || room === 'reception') return false;
  return !isPrivateRoom(room) || room === homeOf(s, 'hero');
}

/** ほかの出来事で部屋に留められている・これから出る人 */
function stagedNpcs(s: GameState): NpcId[] {
  const c = scenesOf(s), d = dramaOf(s), out: NpcId[] = [];
  if (c.staged?.day === s.day && !c.staged.done) out.push(...(c.staged.members ?? [c.staged.a, c.staged.b]));
  if (c.trouble?.day === s.day && !c.trouble.done) out.push(c.trouble.npc);
  for (const st of [d.today, d.extra]) if (st?.day === s.day && !st.done) out.push(...(Object.values(st.vars) as NpcId[]));
  if (d.visit) out.push(d.visit.npc);
  return out;
}
const BUSY = new Set(['circle', 'meal', 'watch', 'watching', 'bed', 'bath', 'toilet', 'shower', 'reception', 'visit', 'chat', 'host:hero', 'loverCall']);

/** この人が今、誘いに来られるか */
export function canCall(s: GameState, npc: NpcId): boolean {
  const a = s.actors[npc];
  if (!a?.alive || !CALLON_DATA.people[npc] || a.house !== s.actors.hero.house) return false;
  if (callOf(s).last[npc] === s.day || aloneToday(s) === npc || mournOf(s)?.npc === npc || Number(s.flags[`distance:${npc}`] ?? -9) >= s.day) return false;
  if (asleep(s, npc) || inCubicle(s, npc) || isWashRoom(a.pos.room) || engaged(npc, s) || awaitsHero(a) || a.goal?.target === 'hero' || (a.goal?.note && BUSY.has(a.goal.note))) return false;
  const r = rel(s, npc, 'hero');
  if (r.hostility >= 45 || r.wary >= 65) return false;
  return !stagedNpcs(s).includes(npc) && loverCallDue(s, clockMinutes(s)) !== npc;
}

/** 別の部屋で主人公を待っている出来事（知らせに来る先）。もう一度知らせない */
export function fetchable(s: GameState): { key: string; who: NpcId[]; room: string } | null {
  const c = scenesOf(s), d = dramaOf(s), used = callOf(s).used, here = s.actors.hero.pos.room;
  const list: { key: string; who: NpcId[]; room: string }[] = [];
  if (c.staged?.day === s.day && !c.staged.done) list.push({ key: `pair:${s.day}:${c.staged.id}`, who: c.staged.members ?? [c.staged.a, c.staged.b], room: c.staged.room });
  for (const st of [d.extra, d.today]) {
    const sc = st && dramaById(st.id);
    if (st?.day === s.day && !st.done && sc && sc.kind !== 'visit') list.push({ key: `drama:${s.day}:${st.id}`, who: stageOf(sc, st.vars), room: st.room });
  }
  if (c.trouble?.day === s.day && !c.trouble.done) list.push({ key: `trouble:${s.day}`, who: [c.trouble.npc], room: c.trouble.room });
  // 相手が本当にその部屋にいる時だけ（「書斎で話し込んでいる」と連れて行って、だれもいない事にしない）。個室の中の事は知りようがない
  return list.find((x) => x.room !== here && !isPrivateRoom(x.room) && ROOMS[x.room]?.area === (heroWing(s) === 'prison' ? 'prison' : 'living')
    && !used.includes(`fetch:${x.key}`) && x.who.length > 0 && x.who.length <= 3 && x.who.every((n) => s.actors[n]?.alive && s.actors[n].pos.room === x.room)) ?? null;
}
/** 知らせに来た人が主人公を連れて行く間、その部屋の出来事を待たせる（core/sceneHold.ts の mayHold に渡す） */
export const callFetching = (s: GameState, room: string): boolean => { const c = callOf(s).cur; return c?.kind === 'fetch' && c.room === room; };

/** 食事に誘える時間か（今回の食事をまだとっていない） */
function mealOpen(s: GameState): boolean {
  const m = clockMinutes(s), slot = lifeSlot(m);
  return (slot === 'breakfast' || slot === 'dinner') && !s.flags[`meal:${s.day}:${m < 15 * 60 ? 'am' : 'pm'}`] && !s.flags[`ate:${s.day}:${slot}:hero`];
}
const LIVING_GAMES = ['s01', 's02', 's03', 's04', 's05'], PRISON_GAMES = ['s07', 's08'];

const timeFits = (s: GameState, t?: string): boolean => {
  const m = clockMinutes(s);
  return !t || (t === 'am' ? s.phase === 'morning' : s.phase === 'night' && m >= CLOCK.bath);
};
/** その人が今出せる場面（個室の中の主人公には、連れ出す場面だけ） */
export function openScenes(s: GameState, npc: NpcId): CallScene[] {
  const used = callOf(s).used, wing = heroWing(s), inside = isPrivateRoom(s.actors.hero.pos.room);
  return (CALLON_DATA.people[npc]?.scenes ?? []).filter((x) => x.wing === wing && !used.includes(`${npc}:${x.id}`) && timeFits(s, x.time)
    && s.day >= (x.minDay ?? 1) && (!x.friend || friendOf(s, npc) >= x.friend) && (!x.hero || s.hero?.gender === x.hero) && !(inside && x.at === 'here'));
}

/** 次の誘いを決める（まだ来ない・来られる人がいない時は null）。決めたら cur に入れる */
export function planCall(s: GameState): CallNow | null {
  const c = callOf(s);
  if (c.cur || s.simTime < c.next || c.n >= (CALLON.cap[s.phase] ?? 0) || !callTime(s)) return null;
  const pool = wingNpcs(s).filter((n) => canCall(s, n));
  if (!pool.length) return null;
  const rng = rngAt(s, c, 'who');
  // 仲の良い人・人なつこい人ほど来やすいが、だれでも来る（最近来た人は後回し）
  const weight = (n: NpcId): number => (0.5 + sociability(n) + Math.max(0, friendOf(s, n)) / 60) * (s.day - (c.last[n] ?? -9) <= 1 ? 0.35 : 1);
  const pick = (ids: NpcId[]): NpcId => {
    let r = rng.next() * ids.reduce((a, n) => a + weight(n), 0);
    for (const n of ids) { r -= weight(n); if (r <= 0) return n; }
    return ids[ids.length - 1];
  };
  const base = { phase: 'seek' as const, until: s.simTime + CALLON.seek, day: s.day, dayPhase: s.phase };
  const spotOf = (at: string) => (at === 'here' ? { room: 'here' } : SPOTS[at]);
  const prison = heroWing(s) === 'prison';
  const f = c.kinds.includes(`fetch:${s.phase}`) ? null : fetchable(s);
  if (f && rng.chance(0.5)) {
    const ids = pool.filter((n) => !f.who.includes(n));
    if (ids.length) return start(c, { ...base, kind: 'fetch', npc: pick(ids), id: f.key, room: f.room, who: f.who });
  }
  if (mealOpen(s) && !c.kinds.includes(`meal:${s.phase}`) && rng.chance(0.5)) return start(c, { ...base, kind: 'meal', npc: pick(pool), id: 'meal', ...SPOTS[prison ? 'cells.table' : 'dining.table'] });
  if (!c.kinds.includes('game') && s.phaseLeft > 60_000 && rng.chance(0.22)) {
    const ids = (prison ? PRISON_GAMES : LIVING_GAMES).filter((g) => !s.flags[`sub:${g}:${s.day}`]);
    if (ids.length) {
      const id = ids[Math.floor(rng.next() * ids.length)];
      return start(c, { ...base, kind: 'game', npc: pick(pool), id, ...SPOTS[prison ? (id === 's08' ? 'cells.mat' : 'cells.dice') : 'game.table'] });
    }
  }
  // 話し込みや揉め事が待っている部屋へは連れて行かない（着いた途端に、そちらが始まってしまう）。奈落棟は同じ広い部屋なので見ない
  const d = dramaOf(s), st = scenesOf(s).staged;
  const taken = prison ? [] : [st?.day === s.day && !st.done ? st.room : '', ...[d.today, d.extra].map((x) => (x?.day === s.day && !x.done ? x.room : ''))];
  const fits = (n: NpcId) => openScenes(s, n).filter((x) => x.at === 'here' || !taken.includes(SPOTS[x.at].room));
  const ids = pool.filter((n) => fits(n).length);
  if (!ids.length) return null;
  const npc = pick(ids), list = fits(npc), sc = list[Math.floor(rng.next() * list.length)];
  return start(c, { ...base, kind: 'scene', npc, id: sc.id, ...spotOf(sc.at) });
}
function start(c: CallState, cur: CallNow): CallNow { c.cur = cur; c.count++; return cur; }

/** 声をかけた（断られても 1 回に数える。場面は、断られたらまた別の日に誘える） */
export function noteAsked(s: GameState, cur: CallNow): void {
  const c = callOf(s);
  c.n++;
  c.last[cur.npc] = s.day;
  c.kinds.push(cur.kind === 'game' ? 'game' : `${cur.kind}:${s.phase}`);
  if (cur.kind === 'fetch') c.used.push(`fetch:${cur.id}`);
}
/** 誘いが終わった（済んだ・断った・諦めた） */
export function endCall(s: GameState): void {
  const c = callOf(s);
  c.cur = undefined;
  c.next = s.simTime + span(s, c, CALLON.gap);
}

/** 教わる相手と品：同じ大会に残っていて、まだ好みを知らない人から */
export function tipFor(s: GameState, npc: NpcId): { o: NpcId; item: ItemId } | null {
  const known = lifeOf(s).known;
  const list = (Object.keys(NPC_BY_ID) as NpcId[]).filter((o) => o !== npc && s.actors[o]?.alive && lovedItem(o) && known[o]?.[lovedItem(o)!] === undefined);
  if (!list.length) return null;
  const o = Rng.derive(s.seed, `callTip:${s.day}:${npc}`).pick(list);
  return { o, item: lovedItem(o)! };
}

/** 選んだ結果を当てる。got＝もらえた品（持ち物がいっぱいなら full） */
export function applyCall(s: GameState, npc: NpcId, sc: CallScene, o: CallOption): { got?: ItemId; full?: boolean; tip?: { o: NpcId; item: ItemId } } {
  const c = callOf(s), out: ReturnType<typeof applyCall> = {};
  c.used.push(`${npc}:${sc.id}`);
  if (o.f) lifeFriend(s, npc, o.f, `callon:${sc.id}`);
  if (o.respect) addRespect(s, npc, o.respect, `callon:${sc.id}`);
  if (o.item && itemDef(o.item)) {
    const bag = lifeOf(s).bag;
    if (bag.length >= LIFE.bagMax) out.full = true; else bag.push({ id: o.item, day: s.day });
    out.got = o.item;
  }
  if (o.tip) { const x = tipFor(s, npc); if (x) { learnTaste(s, x.o, x.item); out.tip = x; } }
  if (o.min) s.phaseLeft = Math.max(5000, s.phaseLeft - o.min * 1000);
  c.after = c.after.filter((x) => x.npc !== npc);
  c.after.push({ npc, day: s.day, at: s.simTime, wing: sc.wing, line: o.after });
  return out;
}

/** 前の日の話として言う一言（翌日まで待つ） */
const NEXT_DAY = /昨日|昨夜|今日|今朝|今夜|朝|毎日|一晩|この前|昨/;
/** 場面の後の一言を、言ってよい時になったら渡す（core/afterline.ts）。場面と同じ棟にいる間だけ */
export function syncCallAfter(s: GameState): void {
  const c = callOf(s), wing = heroWing(s);
  c.after = c.after.filter((x) => s.day - x.day <= 1 && s.actors[x.npc]?.alive);
  for (const x of [...c.after]) {
    const ripe = s.day > x.day || (!NEXT_DAY.test(x.line[0]) && s.simTime - x.at >= CALLON.after);
    if (!ripe || wing !== x.wing || s.actors[x.npc].house !== s.actors.hero.house || afterDue(s, x.npc)) continue;
    noteAfter(s, x.npc, { id: `callon:${x.wing}`, tone: 'light', lines: [x.line as [string, string]] });
    c.after = c.after.filter((q) => q !== x);
  }
  // 棟が替わったら、前の棟の話は引っ込める
  for (const [n, x] of Object.entries(s.afterLines ?? {})) {
    if (x?.id.startsWith('callon:') && x.id !== 'callon:stood' && x.id !== `callon:${wing}`) { if (x.under) s.afterLines![n as NpcId] = x.under; else delete s.afterLines![n as NpcId]; }
  }
}
