/**
 * NPC どうしの短い立ち話（2026-12-23 本人「NPC の動きがちょっと少ない。NPC 同士で動いたりがあんまりない」）。
 *
 * - 主人公のいる部屋で、近くにいる 2 人が頭の上の吹き出しで一言ずつ交わす（食卓の隣どうし・ソファの隣どうしも）。
 *   近くに相手がいなければ、手の空いている人が歩いて行って「隣、いい？」から話しかける。
 * - 交渉も情報も動かない、ただの世間話（取引や噂の会話は brain.ts の interact）。1 日 1 回だけ、2 人の好意が少し上がる。
 * - 大きな出来事・会話の間、水回り・個室・受付・ゲームホール、奈落マッチの速報を見ている間は出さない。
 * - 試合の感想・勝った人への一言・速報を見ながらの話など、本当に起きた事の話題は core/matchTalk.ts（2026-12-24 本人）。ふだんの話題より先に出やすい。
 * - 台詞は data/smalltalk.json（人ごと）。台詞の無い人はしない。本編の乱数は使わない（Rng.derive）。
 */
import DATA from '../data/smalltalk.json';
import { fillNames, type CharId, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { CLOCK, clockMinutes } from '../core/clock';
import { lifeOf } from '../core/life';
import { GIFT_MARK } from '../core/npcGift';
import { prisonAhead } from '../core/approachChat';
import { pairImpressions, pairLine, watchPairOpen } from '../core/matchTalk';
import { Rng } from '../core/rng';
import { adjustRel, rel } from '../core/state';
import type { Actor, GameState } from '../core/types';
import { actorsIn, distance } from '../world/sim';
import { engaged, inCubicle } from '../world/presence';
import { HALL_ROOM } from '../world/hallspots';
import { isPrivateRoom } from '../world/rooms';
import { isWashRoom } from '../world/toilet';
import { ROOMS } from '../world/maps';
import { RECEPTION } from '../world/reception';
import { REPLY_AFTER, SAY_MS } from './chatter';

export type SmallTopic = 'seat' | 'rest' | 'meal' | 'night' | 'morning' | 'out' | 'holiday' | 'play' | 'abyss';
export const SMALL_TOPICS: readonly SmallTopic[] = ['seat', 'rest', 'meal', 'night', 'morning', 'out', 'holiday', 'play', 'abyss'];
const LINES = (DATA as unknown as { npcs: Record<string, Record<SmallTopic, [q: string, warm: string, cold: string]>> }).npcs;
const INVITE = (DATA as unknown as { invite: Record<string, string> }).invite;

/** 調整値（実時間ミリ秒・マス。仮の値） */
export const SMALL = {
  /** 部屋の中で、次の立ち話が始まるまでの間 */
  gap: [10_000, 17_000] as const,
  /** この距離までなら、その場で話す */
  near: 3,
  /** 歩いて話しかけに行く相手までの距離 */
  walk: 24,
  /** 主人公からこれより遠い所の話は、画面の外なので始めない（横・縦。844×390 で横 12・縦 5.6 マスまで映る） */
  view: { x: 11, y: 5 },
  /** 映る範囲に話せる 2 人がいない時、同じ部屋の人が 1 人、近くの席や壁際へ移ってくる。同じ人は次までこれだけ空ける */
  driftGap: 75_000,
  /** 移ってくる人は、主人公のすぐ隣には立たない（話しかけに来たように見えない） */
  driftFar: 3,
} as const;

const MEAL_MARK = '🍽';
const PHASES = new Set(['morning', 'house', 'watch', 'night']);

interface SmallMem { day: number; next: number; used: string[]; plate: Record<string, number>; drift?: Record<string, number> }
function memOf(s: GameState): SmallMem {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { small?: SmallMem };
  l.small ??= { day: s.day, next: 0, used: [], plate: {} };
  // 「ここを出たら」「休みの日は」は大会で 1 人 1 回。ほかの話題は日ごと
  if (l.small.day !== s.day) { l.small.day = s.day; l.small.used = l.small.used.filter((k) => k.startsWith('once:')); }
  return l.small;
}

/** その部屋で立ち話を出してよいか */
export function smallRoom(s: GameState, room: string): boolean {
  if (!PHASES.has(s.phase) || (s.phase === 'morning' && s.day < 2)) return false;
  if (s.phase === 'watch' && room === 'dining') return false;
  const def = ROOMS[room];
  return !!def && def.area !== 'secret' && room !== HALL_ROOM && room !== RECEPTION && !isPrivateRoom(room) && !isWashRoom(room);
}

const FREE_NOTES = new Set(['at', 'meal', 'circle']);
/** 話しかけられる人か（用事の途中・ほかの出来事・会話の最中でない） */
function idle(s: GameState, a: Actor): boolean {
  if (a.id === 'hero' || !a.alive || !LINES[a.id] || a.step || a.path.length || a.route.length) return false;
  if (engaged(a.id, s) || inCubicle(s, a.id) || (a.waitUntil ?? 0) > s.simTime) return false;
  if (a.bubble && a.bubble.until > s.simTime && a.bubble.text !== MEAL_MARK) return false;
  const eating = a.bubble?.text === MEAL_MARK;
  if ((a.busyUntil ?? 0) > s.simTime && !eating) return false;
  const g = a.goal;
  return !g || ((g.kind === 'wander' || g.kind === 'idle' || g.kind === 'goto' || g.kind === 'rest') && (!g.note || FREE_NOTES.has(g.note)));
}
const eatingNow = (s: GameState, a: Actor): boolean => a.bubble?.text === MEAL_MARK && a.bubble.until > s.simTime;
/** 歩いて話しかけに行ってよい人（のんびり過ごしている・ぶらついている途中の人。食事中・夜の輪・用事のある人は動かさない） */
function canWalk(s: GameState, a: Actor): boolean {
  if (a.id === 'hero' || !a.alive || !LINES[a.id] || engaged(a.id, s) || inCubicle(s, a.id)) return false;
  if ((a.busyUntil ?? 0) > s.simTime || (a.waitUntil ?? 0) > s.simTime || (a.bubble && a.bubble.until > s.simTime)) return false;
  const g = a.goal;
  return !g || ((g.kind === 'wander' || g.kind === 'explore' || g.kind === 'idle') && (!g.note || g.note === 'at' || g.kind === 'explore'));
}

const sour = (s: GameState, a: CharId, b: CharId): boolean => rel(s, a, b).hostility >= 40 || rel(s, b, a).hostility >= 40;
/** 打ち解けた返事をするか */
export const smallWarm = (s: GameState, b: CharId, a: CharId): boolean => { const r = rel(s, b, a); return r.like + r.trust - r.wary / 2 >= 40; };

/** 話題の印。「ここを出たら」「休みの日は」と、試合の話の聞く側の文は、大会で 1 人 1 回 */
const usedKey = (tp: string, who: CharId): string => `${tp === 'out' || tp === 'holiday' ? 'once:' : ''}${tp}:${who}`;
/** 試合・いまの話題を、ふだんの話題より選ぶ割合（仮の決め） */
const MATCH_FIRST = 0.7;

/** 試合の感想・いま起きている事の話題。聞く人は同じ文を大会で 1 回、答える人は同じ話題に 1 日 1 回 */
export function matchTopics(s: GameState, a: Actor, b: Actor): { key: string; x?: CharId }[] {
  const used = memOf(s).used;
  return pairImpressions(s, a.id, b.id).filter((c) => !used.includes(`once:im:${c.key}:${a.id}`) && !used.includes(`im:${c.key}:${b.id}`));
}

/** いま 2 人が話せる話題（walked＝歩いて来て話しかけた時は、まず「隣、いい？」） */
export function smallTopics(s: GameState, a: Actor, b: Actor, walked = false): SmallTopic[] {
  const used = memOf(s).used;
  const m = clockMinutes(s);
  const fresh = (tp: SmallTopic) => !used.includes(usedKey(tp, b.id));
  if (walked && fresh('seat')) return ['seat'];
  const out: SmallTopic[] = [];
  if (eatingNow(s, b)) out.push('meal');
  else if (s.phase === 'morning' && m < CLOCK.free) out.push('morning');
  else if (m >= CLOCK.nightwear + 30) out.push('night');
  else if (b.house === 'prison' && prisonAhead(s)) out.push('abyss');
  if (a.pos.room === 'game_room' && m < CLOCK.curfew - 60) out.push('play');
  // 疲れの話は、その日の競技が終わってから
  if (s.today.mainRanking?.length) out.push('rest');
  out.push('out', 'holiday');
  return out.filter(fresh);
}

/** 頭の上に出る物のうち、台詞でない印 */
const MARKS = new Set(['…', '！', '🔍', '🤝', GIFT_MARK, MEAL_MARK]);
/** 速報を見ている間のリビングで、いま誰も話していないか。台詞は部屋で一度に 1 組だけ（何人も同時に出ると、誰の台詞か分からない。2026-12-26 本人） */
export const watchQuiet = (s: GameState): boolean => !actorsIn(s, 'dining').some((o) => o.bubble && o.bubble.until > s.simTime && !MARKS.has(o.bubble.text));

/** 2 人の頭の上に一言と返事を出す。話せる話題が無ければ false */
export function smallTalk(s: GameState, a: Actor, b: Actor, walked = false): boolean {
  if (!LINES[a.id] || !LINES[b.id]) return false;
  if (s.phase === 'watch' && s.broadcast && a.pos.room === 'dining' && !watchQuiet(s)) return false;
  const topics = smallTopics(s, a, b, walked);
  // 歩いて来た時の「隣、いい？」の後の話は、次の立ち話で
  const played = topics[0] === 'seat' ? [] : matchTopics(s, a, b);
  if (!topics.length && !played.length) return false;
  const mem = memOf(s);
  const rng = Rng.derive(s.seed, `small:tp:${s.simTime}:${a.id}:${b.id}`);
  const warm = smallWarm(s, b.id, a.id) ? 1 : 2;
  let ask: string, reply: string;
  if (played.length && (!topics.length || rng.chance(MATCH_FIRST))) {
    const c = rng.pick(played);
    mem.used.push(`once:im:${c.key}:${a.id}`, `im:${c.key}:${b.id}`);
    ask = pairLine(s, a.id, c.key, 0, c.x);
    reply = pairLine(s, b.id, c.key, warm, c.x);
  } else {
    const tp = topics.length > 1 ? rng.pick(topics) : topics[0];
    mem.used.push(usedKey(tp, b.id));
    ask = fillNames(lineText(LINES[a.id][tp][0]));
    reply = fillNames(lineText(LINES[b.id][tp][warm]));
  }
  const end = s.simTime + REPLY_AFTER + SAY_MS;
  for (const x of [a, b]) {
    // 食べている印は、話し終えたら戻す
    if (eatingNow(s, x)) mem.plate[x.id] = x.bubble!.until;
    else { x.busyUntil = Math.max(x.busyUntil ?? 0, end); x.path = []; x.route = []; }
  }
  a.bubble = { text: ask, until: s.simTime + REPLY_AFTER };
  b.bubble = { text: reply, from: s.simTime + REPLY_AFTER, until: end };
  face(a, b);
  face(b, a);
  const key = `small_${s.day}_${[a.id, b.id].sort().join('_')}`;
  if (!s.flags[key]) {
    s.flags[key] = true;
    adjustRel(s, a.id, b.id, { like: 1 });
    adjustRel(s, b.id, a.id, { like: 1 });
  }
  return true;
}

/** 速報を並んで見ている隣の人と、一言ずつ（席も向きも変えない）。話したら true */
export function watchTogether(s: GameState, a: Actor): boolean {
  const used = memOf(s).used;
  if (used.includes(`once:im:watch:${a.id}`)) return false;
  const quiet = (x: Actor) => !(x.bubble && x.bubble.until > s.simTime) && !engaged(x.id, s);
  const b = actorsIn(s, a.pos.room).find((x) => x.id !== 'hero' && x.id !== a.id && x.goal?.note === 'watching' && !x.path.length && !x.step && distance(a, x) <= SMALL.near && quiet(x) && !sour(s, a.id, x.id) && !used.includes(`im:watch:${x.id}`) && watchPairOpen(s, a.id, x.id));
  if (!b) return false;
  used.push(`once:im:watch:${a.id}`, `im:watch:${b.id}`);
  a.bubble = { text: pairLine(s, a.id, 'watch', 0), until: s.simTime + REPLY_AFTER };
  b.bubble = { text: pairLine(s, b.id, 'watch', smallWarm(s, b.id, a.id) ? 1 : 2), from: s.simTime + REPLY_AFTER, until: s.simTime + REPLY_AFTER + SAY_MS };
  return true;
}

/** 立っている人は相手の方を向く（座っている人は席の向きのまま） */
function face(a: Actor, b: Actor): void {
  if (a.seat) return;
  const dx = b.pos.x - a.pos.x;
  const dy = b.pos.y - a.pos.y;
  a.pos.dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/** 毎コマ（brain.ts の tickNpcs の終わり） */
export function tickSmalltalk(s: GameState, heroBusy: boolean): void {
  const mem = memOf(s);
  for (const [id, until] of Object.entries(mem.plate)) {
    const a = s.actors[id as CharId];
    if (a?.bubble && a.bubble.until > s.simTime) continue;
    if (a?.alive && until > s.simTime && (a.busyUntil ?? 0) > s.simTime) a.bubble = { text: MEAL_MARK, until };
    delete mem.plate[id];
  }
  if (heroBusy || s.simTime < mem.next) return;
  const hero = s.actors.hero;
  const rng = Rng.derive(s.seed, `small:${s.simTime}`);
  if (!smallRoom(s, hero.pos.room)) { mem.next = s.simTime + 3000; return; }
  mem.next = s.simTime + rng.int(SMALL.gap[0], SMALL.gap[1]);
  const room = actorsIn(s, hero.pos.room);
  const seen = (p: { x: number; y: number }) => Math.abs(p.x - hero.pos.x) <= SMALL.view.x && Math.abs(p.y - hero.pos.y) <= SMALL.view.y;
  const here = room.filter((a) => seen(a.pos) && idle(s, a));
  const near: [Actor, Actor][] = [];
  const far: [Actor, Actor][] = [];
  for (const b of here) for (const a of room) {
    if (a.id === b.id || a.id === 'hero' || sour(s, a.id, b.id)) continue;
    const d = distance(a, b);
    if (d <= SMALL.near && idle(s, a)) { if (smallTopics(s, a, b).length || matchTopics(s, a, b).length) near.push([a, b]); }
    else if (d <= SMALL.walk && canWalk(s, a) && smallTopics(s, a, b, true).length) far.push([a, b]);
  }
  // 近くどうしの話を多めに、ときどき歩いて行く
  const walk = far.length > 0 && (!near.length || rng.chance(0.4));
  if (walk) {
    const [a, b] = rng.pick(far);
    a.goal = { kind: 'talk', target: b.id, note: 'small', until: s.simTime + 20_000 };
    a.path = [];
    a.route = [];
  } else if (near.length) {
    const [a, b] = rng.pick(near);
    smallTalk(s, a, b);
  } else {
    mem.next = s.simTime + 3000; // 話せる 2 人がいない：少し後にまた見る
    drift(s, room, seen, rng);
  }
}

/** 主人公の見える所に人が 2 人いない時、部屋の離れた所にいる人が 1 人、見える所の席や壁際へ移る */
function drift(s: GameState, room: Actor[], seen: (p: { x: number; y: number }) => boolean, rng: Rng): void {
  const hero = s.actors.hero;
  // 見える所へ歩いている途中の人も数える（何人も続けて来ない）
  const coming = room.filter((a) => a.id !== 'hero' && (seen(a.pos) || (a.goal?.kind === 'wander' && a.goal.spot && seen(a.goal.spot)))).length;
  if (coming >= 2) return;
  const mem = memOf(s);
  const last = (mem.drift ??= {});
  const spots = ROOMS[hero.pos.room].spots.filter((p) => seen(p) && Math.abs(p.x - hero.pos.x) + Math.abs(p.y - hero.pos.y) >= SMALL.driftFar && !room.some((a) => a.pos.x === p.x && a.pos.y === p.y));
  const who = room.filter((a) => !seen(a.pos) && canWalk(s, a) && !a.seat && s.simTime >= (last[a.id] ?? 0));
  if (!spots.length || !who.length) return;
  const a = rng.pick(who);
  last[a.id] = s.simTime + SMALL.driftGap;
  a.goal = { kind: 'wander', room: hero.pos.room, spot: rng.pick(spots), until: s.simTime + 20_000 };
  a.path = [];
  a.route = [];
}

/** 個室へ誘う時の言葉（人ごと。無い人は null＝ふつうの知らせの文） */
export const inviteLine = (npc: NpcId): string | null => (INVITE[npc] ? fillNames(INVITE[npc]) : null);
