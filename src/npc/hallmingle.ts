/**
 * 競技の休憩の間のゲームホール：NPC がそれぞれの立ち位置（world/hallspots.ts）で過ごし、ときどき歩いて人に話しかける。
 * 脳（npc/brain.ts）が動かさない場面（インサイトの準備・休憩など、競技の部品が NPC を動かす時）に使う。
 *
 * - 同時に話しに行くのは 2 組まで。話しかけるのは主導性の高い人ほど多く、一匹狼はめったに動かない。
 * - チームのある競技では、仲間へ（作戦の話）と別のチームへ（探り）。相手は好き・信頼している人ほど選ばれやすい。
 * - 密約が成立した 2 人（secret）は、言い出した側が相手のそばへ行き、「…」だけ出す。ただの内緒話の「…」も混ぜる（npc/chatter.ts）。
 * - 主人公と話している人・競技の部品が動かしている人（free が false）は、話しかけない・話しかけられない。
 */
import type { CharId, NpcId } from '../data/characters';
import { NPC_BY_ID } from '../data/characters';
import { Rng } from '../core/rng';
import { rel } from '../core/state';
import type { GameState } from '../core/types';
import { goHallSpot, HALL_ROOM, hallKind, hallSpots, type HallSpot } from '../world/hallspots';
import { releaseSeat } from '../world/seats';
import { collisionOf, dirTo, moveActor, occupiedSet, setPathTo } from '../world/sim';
import { chatLines, type ChatMemo, fakeWhisper, newChatMemo, REPLY_AFTER, SAY_MS, sayLines, whisper } from './chatter';

interface Visit { from: NpcId; to: NpcId; kind: 'say' | 'whisper'; stage: 'walk' | 'talk' | 'back'; until: number; since: number }

export interface Mingle {
  /** その NPC を 1 フレーム動かす（立ち位置へ・話しに行く・戻る） */
  step(id: NpcId, dt: number): void;
  /** 話しに行く人を決める（1 フレームに 1 回） */
  tick(dt: number): void;
  /** 密約が成立した 2 人（言い出した側 a が b のそばへ行って「…」） */
  secret(a: NpcId, b: NpcId): void;
  /** 話の途中の人（競技の部品が別の用事を言いつけない方がよい） */
  busy(id: NpcId): boolean;
  /** いまの立ち位置 */
  spotOf(id: NpcId): HallSpot | undefined;
  /** 全部やめる（話の途中の吹き出しは消す） */
  stop(): void;
}

/** 次に誰かが話しに行くまで（simTime のミリ秒） */
const GAP: [number, number] = [3200, 6400];
const MAX_VISITS = 2;
const TALK_MS = SAY_MS + REPLY_AFTER + 400;
/** 歩いても着けない時はあきらめる */
const WALK_MAX = 9000;
/** 密約の「…」を、2 人の手が空くまで待つ長さ */
const SECRET_WAIT = 30_000;

export function hallMingle(s: GameState, opt: {
  ids: () => NpcId[];
  /** 場面の名前（変わると立ち位置を決め直す） */
  key: () => string;
  teamOf?: (id: CharId) => string | undefined;
  /** まだ 1 問も始まっていないか（前の問題の話をしない） */
  start?: () => boolean;
  speed: (id: NpcId) => number;
  /** 話しかけ・話しかけられてよいか（主人公と話している・競技の用事がある人は false） */
  free: (id: NpcId) => boolean;
  /** もう出た話の覚え（会場が作り直されても続けて使う物を渡す。無ければこの場だけ） */
  memo?: ChatMemo;
}): Mingle {
  const memo = opt.memo ?? newChatMemo();
  let spots = new Map<CharId, HallSpot>();
  let spotKey = '';
  const visits: Visit[] = [];
  const secrets: [NpcId, NpcId, number][] = [];
  let gapLeft = 2500;
  let n = 0;
  const rng = () => Rng.derive(s.seed, `mingle:${s.day}:${spotKey}:${n++}`);
  const refresh = () => {
    const k = opt.key();
    if (k === spotKey && spots.size) return;
    spotKey = k;
    spots = hallSpots(s, opt.ids(), k, { teamOf: opt.teamOf, taken: [s.actors.hero.pos] });
  };
  const visitOf = (id: NpcId) => visits.find((v) => v.from === id || v.to === id);
  const inHall = (id: NpcId) => s.actors[id]?.alive && s.actors[id].pos.room === HALL_ROOM;
  const idle = (id: NpcId) => {
    const a = s.actors[id];
    return inHall(id) && opt.free(id) && !visitOf(id) && !a.step && !a.path.length && !a.route.length && (a.busyUntil ?? 0) <= s.simTime;
  };

  /** 相手のそばの空いたマス（相手の向かい側から） */
  const besideOf = (to: NpcId, from: NpcId): { x: number; y: number } | null => {
    const g = collisionOf(s, HALL_ROOM);
    const occ = occupiedSet(s, HALL_ROOM, from);
    const b = s.actors[to].pos;
    const a = s.actors[from].pos;
    const cands = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]
      .map(([dx, dy]) => ({ x: b.x + dx, y: b.y + dy }))
      .filter((p) => g[p.y]?.[p.x] === false && !occ.has(`${p.x},${p.y}`))
      .sort((p, q) => Math.abs(p.x - a.x) + Math.abs(p.y - a.y) - (Math.abs(q.x - a.x) + Math.abs(q.y - a.y)));
    return cands[0] ?? null;
  };

  const start = (from: NpcId, to: NpcId, kind: 'say' | 'whisper') => {
    const a = s.actors[from];
    const t = besideOf(to, from);
    if (!t) return false;
    if (a.seat) releaseSeat(s, from);
    if (!(a.pos.x === t.x && a.pos.y === t.y) && !setPathTo(s, a, t.x, t.y)) return false;
    visits.push({ from, to, kind, stage: 'walk', until: 0, since: s.simTime });
    return true;
  };

  const pickVisit = () => {
    const ids = opt.ids().filter(idle);
    if (ids.length < 2) return;
    const r = rng();
    // 話しかける人：主導性が高いほど。一匹狼はめったに動かない
    const w = (id: NpcId) => (NPC_BY_ID[id]?.personality.initiative ?? 50) / 50 * (hallKind(id) === 'lone' ? 0.2 : 1);
    const from = weighted(r, ids, w);
    if (!from) return;
    const others = ids.filter((x) => x !== from);
    const mine = opt.teamOf?.(from);
    const same = mine ? others.filter((x) => opt.teamOf?.(x) === mine) : [];
    const pool = same.length && r.chance(0.55) ? same : mine ? others.filter((x) => opt.teamOf?.(x) !== mine) : others;
    const to = weighted(r, pool.length ? pool : others, (x) => {
      const q = rel(s, from, x);
      return Math.max(0.2, (q.like + q.trust) / 100) * (hallKind(x) === 'lone' ? 0.5 : 1);
    });
    if (!to) return;
    start(from, to, fakeWhisper(s, from, r) ? 'whisper' : 'say');
  };

  const face = (v: Visit) => {
    const a = s.actors[v.from];
    const b = s.actors[v.to];
    a.pos.dir = dirTo(a.pos.x, a.pos.y, b.pos.x, b.pos.y);
    if (!b.seat) b.pos.dir = dirTo(b.pos.x, b.pos.y, a.pos.x, a.pos.y);
  };

  const end = (v: Visit) => {
    v.stage = 'back';
    const a = s.actors[v.from];
    a.path = [];
  };

  return {
    tick(dt) {
      refresh();
      // 相手が主人公と話し始めた・競技の用事ができた時は打ち切る
      for (const v of visits) {
        if (v.stage === 'back') continue;
        if (!inHall(v.from) || !inHall(v.to) || !opt.free(v.from) || !opt.free(v.to)) end(v);
      }
      // 密約の 2 人は、どちらかが話の途中・歩いている間は待たせておき、空いたら「…」へ（30 秒待っても空かなければやめる）
      for (let i = 0; i < secrets.length && visits.length < MAX_VISITS + 1;) {
        const [a, b, at] = secrets[i];
        if (idle(a) && idle(b) && start(a, b, 'whisper')) secrets.splice(i, 1);
        else if (s.simTime - at > SECRET_WAIT || !inHall(a) || !inHall(b)) secrets.splice(i, 1);
        else i++;
      }
      gapLeft -= dt;
      if (gapLeft > 0 || visits.filter((v) => v.stage !== 'back').length >= MAX_VISITS) return;
      const r = rng();
      gapLeft = GAP[0] + r.next() * (GAP[1] - GAP[0]);
      pickVisit();
    },
    step(id, dt) {
      refresh();
      const a = s.actors[id];
      if (!a?.alive) return;
      const v = visitOf(id);
      const sp = spots.get(id);
      if (v && v.from === id) {
        if (v.stage === 'walk') {
          if (a.step || a.path.length) {
            moveActor(s, a, dt, opt.speed(id));
            if (s.simTime - v.since > WALK_MAX) end(v);
            return;
          }
          // 着いた：向き合って話す
          v.stage = 'talk';
          v.until = s.simTime + TALK_MS;
          face(v);
          if (v.kind === 'whisper') whisper(s, v.from, v.to, TALK_MS);
          else {
            const r = rng();
            const ms = sayLines(s, v.from, v.to, chatLines(s, v.from, v.to, r, opt.teamOf ? { a: opt.teamOf(v.from), b: opt.teamOf(v.to), start: opt.start?.() } : undefined, memo));
            v.until = Math.max(v.until, s.simTime + ms + 400);
          }
          return;
        }
        if (v.stage === 'talk') {
          face(v);
          if (s.simTime >= v.until) end(v);
          return;
        }
        // 戻る
        if (!sp || goHallSpot(s, a, sp, dt, opt.speed(id))) visits.splice(visits.indexOf(v), 1);
        return;
      }
      if (v && v.to === id && v.stage !== 'back') {
        // 話しかけられている人はその場で待つ
        if (a.step) moveActor(s, a, dt, opt.speed(id));
        return;
      }
      if (sp) goHallSpot(s, a, sp, dt, opt.speed(id));
      else moveActor(s, a, dt, opt.speed(id));
    },
    secret(a, b) { secrets.push([a, b, s.simTime]); },
    busy: (id) => !!visitOf(id),
    spotOf: (id) => { refresh(); return spots.get(id); },
    stop() {
      for (const v of visits) for (const id of [v.from, v.to]) { const x = s.actors[id]; if (x) x.bubble = undefined; }
      visits.length = 0;
      secrets.length = 0;
    },
  };
}

function weighted<T>(r: Rng, xs: T[], w: (x: T) => number): T | undefined {
  const ws = xs.map((x) => Math.max(0, w(x)));
  const sum = ws.reduce((p, q) => p + q, 0);
  if (!sum) return xs[0];
  let k = r.next() * sum;
  for (let i = 0; i < xs.length; i++) { k -= ws[i]; if (k <= 0) return xs[i]; }
  return xs[xs.length - 1];
}
