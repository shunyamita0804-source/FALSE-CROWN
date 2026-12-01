/**
 * 生活パートの第2弾（2026-11-30 本人の案）：困りごとと、NPC どうしの出来事。画面から独立した決まりだけを置く（流れは app/lifeScenes.ts）。
 *
 * - 困りごと：生活棟の自由時間に、1 日 1 人が困っている（場所は個室・リビング・トイレ前・シャワー前など）。
 *   頭の上に「…」が出る。話しかける（個室ならノックする）と、その人の困りごとの場面になり、答えを選んで解決する。
 *   同じ部屋に向いている人（能力が高い人）がいるとヒントをくれ、解決するとその人とも仲が深まる。
 * - NPC どうしの出来事：人が決まっている出来事（pairs）と、遊ぶたびにランダムな 2 人組で起きる型（random）。
 *   ランダムな 2 人組はその大会の間は同じ（どちらかが脱落・監獄棟へ移ると組み直し）。1 日 1 つ、2 人が決まった部屋に集まって話し込む。
 *   主人公が近づくと場面が始まり、口を挟むかを選ぶ。1 つの出来事は同じ 2 人で 1 回。
 * 主人公への補正は無い。どれも任意で、無視しても大会は進む。台詞は data/life_scenes.json。
 */
import data from '../data/life_scenes.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { Rng } from './rng';
import { addRespect } from './friendship';
import { adjustRel } from './state';
import { afterOf, afterPairCandidate } from './aftermath';
import { aliveNpcs } from './state';
import { lifeFriend, lifeOf } from './life';
import type { GameState } from './types';
import { RETIRED_ROOMS } from '../world/maps';

/** 使わなくなった部屋（生活棟ラウンジ・図書室など）は、今の部屋に置き換える（2026-11-30 夜：噂に廃止した部屋の名前が出た） */
const liveRoom = (room: string): string => { let r = room; for (let i = 0; i < 4 && RETIRED_ROOMS[r]; i++) r = RETIRED_ROOMS[r]; return r; };

/** 調整値（仮の値。設計書の 5 章・8 章） */
export const SCENES = {
  /** 困りごと（2026-12-01 から「助け方を選ぶ」形式。正解は無い）：一緒に取り組んだ・人に聞いて解決した時の、本人との友好度 */
  solved: 6,
  asked: 4,
  /** 断った後で気にかけた時 */
  followed: 2,
  /** 相談に乗ってくれた人（本人との友好度と、困っていた人との仲） */
  helper: 3,
  /** 人に聞くのにかかる時間（分） */
  askMin: 10,
  /** 向いている人とみなす能力（1〜10） */
  suitedAbility: 8,
};

type Line = { s: string; t: string; e?: string };
type Ability = 'logic' | 'memory' | 'observation' | 'strategy' | 'negotiation' | 'acting';
export interface Trouble {
  place: string; rumor: string; pre: Line[];
  /** 解決した時の地の文と、本人のお礼 */
  found: Line[]; ok: Line[];
  /** 人に相談した時、相談された人が言う手がかり */
  hint: string; suited: Ability[];
  /** 一緒に取り組む（所要時間 min 分。その間の会話 talk） */
  together: { label: string; min: number; talk: Line[] };
  /** 今は断った時の返事と、後で気にかけた時の一言 */
  decline: Line[]; follow: Line[];
  /** 解決までの間の様子（歩く速さ・低い席に座らない・会話の始めの一言）。新しい絵は使わない */
  condition?: { kind: string; speed: number; noLowSeat?: boolean; line: string };
}
export interface PairOption { label: string; fa?: number; fb?: number; respect?: number; lines: Line[] }
export interface PairScene { id: string; a?: NpcId; b?: NpcId; rooms: string[]; pre: Line[]; q: string; options: PairOption[]; post?: Line[] }
type Voice = Record<'argue' | 'thanks' | 'agree' | 'laugh', string>;

const DATA = data as unknown as { troubles: Partial<Record<NpcId, Trouble>>; pairs: PairScene[]; random: PairScene[]; voice: Partial<Record<NpcId, Voice>>; requests: Partial<Record<NpcId, { ask: string; thanks: string }>>; merge: Partial<Record<NpcId, { merge: string; late: string; visit: string }>> };
/** 監獄棟へ移る人が品を頼む台詞と、届けた時のお礼（core/life.ts makeRequests） */
export const requestLines = (npc: NpcId) => DATA.requests[npc];
export const troubleOf = (npc: NpcId): Trouble | undefined => DATA.troubles[npc];
export const PAIR_SCENES: readonly PairScene[] = DATA.pairs;
export const RANDOM_SCENES: readonly PairScene[] = DATA.random;

/** 生活棟で過ごす時間（朝・試合の後・監獄マッチの間・夜）。消灯後と競技の間は起きない */
const LIFE_PHASES = new Set(['morning', 'house', 'watch', 'night']);

export interface SceneState {
  /** その日の困りごと（部屋は実際の部屋 ID） */
  trouble?: { day: number; npc: NpcId; room: string; done?: boolean; told?: boolean };
  troubleDone: NpcId[];
  /** 主人公が正しく解決した困りごとの人（恩。core/allianceArc.ts） */
  troubleSolved?: NpcId[];
  /** その日に集まって話し込む 2 人 */
  staged?: { day: number; key: string; id: string; a: NpcId; b: NpcId; room: string; done?: boolean; told?: boolean };
  /** 済んだ出来事（`出来事:人:人`） */
  pairsDone: string[];
  /** ランダムな型の 2 人組（型 → 2 人） */
  rnd: Record<string, [NpcId, NpcId]>;
  /** 組み直した回数（同じ 2 人に戻らないように乱数を変える） */
  rndGen: Record<string, number>;
}

export function scenesOf(s: GameState): SceneState {
  const l = lifeOf(s);
  l.scenes ??= { troubleDone: [], pairsDone: [], rnd: {}, rndGen: {} };
  const c = l.scenes;
  c.troubleDone ??= []; c.pairsDone ??= []; c.rnd ??= {}; c.rndGen ??= {};
  return c;
}

/** 生活棟の時間で、主人公も生活棟にいる時だけ */
export function sceneTime(s: GameState): boolean {
  // 初日の朝は開会式と自己紹介があるので、2 日目の朝から
  if (s.phase === 'morning' && s.day < 2) return false;
  return LIFE_PHASES.has(s.phase) && s.actors.hero.house !== 'prison';
}

/** 生活棟で暮らしている、生きている人 */
export function livingNpcs(s: GameState): NpcId[] {
  return aliveNpcs(s).filter((id) => s.actors[id].house !== 'prison');
}

/** 困りごとの部屋。own は、その人の個室（homeOf を渡す） */
export function troubleRoom(t: Trouble, home: string): string {
  return t.place === 'own' ? home : t.place;
}

/** その日の困りごと（まだ決まっていなければ決める。候補がいなければ undefined） */
export function todaysTrouble(s: GameState, homeOf: (npc: NpcId) => string): SceneState['trouble'] {
  const c = scenesOf(s);
  if (c.trouble?.day === s.day) { c.trouble.room = liveRoom(c.trouble.room); return c.trouble; }
  const cand = livingNpcs(s).filter((n) => DATA.troubles[n] && !c.troubleDone.includes(n));
  if (!cand.length) { c.trouble = undefined; return undefined; }
  const rng = Rng.derive(s.seed, `trouble:${s.day}`);
  const npc = rng.pick(cand.sort());
  c.trouble = { day: s.day, npc, room: liveRoom(troubleRoom(DATA.troubles[npc]!, homeOf(npc))) };
  return c.trouble;
}

/** 今まさに困っている人（解決前） */
export function troubledNpc(s: GameState): NpcId | null {
  const t = scenesOf(s).trouble;
  if (!t || t.day !== s.day || t.done || !s.actors[t.npc]?.alive || s.actors[t.npc].house === 'prison') return null;
  return t.npc;
}

/** 同じ部屋にいて、困りごとに向いている人（ヒントをくれる） */
export function troubleHelpers(s: GameState, npc: NpcId, room: string): NpcId[] {
  const t = DATA.troubles[npc];
  if (!t) return [];
  return aliveNpcs(s).filter((n) => n !== npc && s.actors[n].pos.room === room
    && t.suited.some((k) => (NPC_BY_ID[n]?.stats?.[k] ?? 0) >= SCENES.suitedAbility));
}

/**
 * 困りごとの結末：どう関わったかを記録し、友好度を動かす（2026-12-01 本人の依頼：助けたかどうかだけでなく、どう関わったか）。
 * - together：一緒に取り組んだ（時間を使う。呼ぶ側が時計を進める）
 * - asked：見かけた人に聞いた（その人と困っていた人の間にも接点ができる）
 * - declined：今は断った（減点しない。後で気にかけられる）
 * 呼ぶ側の helpers は、同じ部屋でヒントをくれた人、または相談した相手
 */
export function solveTrouble(s: GameState, npc: NpcId, how: 'together' | 'asked' | 'declined', helpers: NpcId[]): number {
  const c = scenesOf(s);
  if (c.trouble?.npc === npc) c.trouble.done = true;
  if (!c.troubleDone.includes(npc)) c.troubleDone.push(npc);
  const A = afterOf(s);
  (A.trouble ??= {})[npc] = { day: s.day, how, helper: helpers[0] };
  if (how === 'declined') return 0;
  if (!(c.troubleSolved ??= []).includes(npc)) c.troubleSolved.push(npc);
  let moved = lifeFriend(s, npc, how === 'together' ? SCENES.solved : SCENES.asked, `trouble:${npc}`);
  for (const h of helpers) {
    moved += lifeFriend(s, h, SCENES.helper, `troubleHelp:${npc}:${h}`);
    // 相談された人と困っていた人の間に、接点ができる
    if (how === 'asked') { adjustRel(s, npc, h, { like: 4, trust: 2 }); adjustRel(s, h, npc, { like: 3 }); }
  }
  return moved;
}

/** 断った困りごとを、後で気にかけられるか（断った日と翌日。1 回だけ） */
export function followable(s: GameState, npc: NpcId): boolean {
  const t = afterOf(s).trouble?.[npc];
  return !!t && t.how === 'declined' && s.day - t.day <= 1 && !!DATA.troubles[npc];
}

/** 後で気にかけた：減点の埋め合わせではなく、気にかけたこと自体が少し伝わる */
export function followTrouble(s: GameState, npc: NpcId): number {
  const A = afterOf(s);
  const t = A.trouble?.[npc];
  if (!t) return 0;
  t.how = 'followed';
  if (!(scenesOf(s).troubleSolved ??= []).includes(npc)) scenesOf(s).troubleSolved!.push(npc);
  return lifeFriend(s, npc, SCENES.followed, `troubleFollow:${npc}`);
}

/** 相談できる「見かけた人」：生活棟にいて起きている人（困っている本人以外）。向いている人を先に */
export function askCandidates(s: GameState, npc: NpcId): NpcId[] {
  const t = DATA.troubles[npc];
  if (!t) return [];
  const score = (n: NpcId) => Math.max(...t.suited.map((k) => NPC_BY_ID[n]?.stats?.[k] ?? 0));
  return livingNpcs(s).filter((n) => n !== npc).sort((a, b) => score(b) - score(a) || a.localeCompare(b));
}

/** 困りごとが解決するまでの間の様子（断った・まだ来ていない人。その日の夜まで。解決したら消える） */
export function conditionOf(s: GameState, npc: CharId): Trouble['condition'] | null {
  const t = DATA.troubles[npc as NpcId];
  if (!t?.condition) return null;
  const c = scenesOf(s);
  if (c.trouble?.day !== s.day || c.trouble.npc !== npc) return null;
  if (s.phase === 'night' || s.phase === 'curfew') return null;
  const how = afterOf(s).trouble?.[npc as NpcId];
  if (how && how.day === s.day && (how.how === 'together' || how.how === 'asked')) return null;
  return t.condition;
}

/** 歩く速さの倍率（腰を痛めている人はゆっくり歩く） */
export const conditionSpeed = (s: GameState, npc: CharId): number => conditionOf(s, npc)?.speed ?? 1;

/** 低い席（ソファ・長椅子）に座らない */
export const avoidsLowSeat = (s: GameState, npc: CharId): boolean => !!conditionOf(s, npc)?.noLowSeat;

const pairKey = (id: string, a: NpcId, b: NpcId) => `${id}:${[a, b].sort().join(':')}`;

/** ランダムな型の 2 人組。その大会の間は同じ。どちらかが生活棟にいなくなったら組み直す */
export function randomPairs(s: GameState): Record<string, [NpcId, NpcId]> {
  const c = scenesOf(s);
  const here = new Set(livingNpcs(s));
  const used = new Set<string>();
  for (const sc of DATA.random) {
    const cur = c.rnd[sc.id];
    if (cur && here.has(cur[0]) && here.has(cur[1]) && !used.has(cur.join(':'))) { used.add(cur.join(':')); continue; }
    if (cur) c.rndGen[sc.id] = (c.rndGen[sc.id] ?? 0) + 1;
    const ids = [...here].sort();
    if (ids.length < 2) { delete c.rnd[sc.id]; continue; }
    const rng = Rng.derive(s.seed, `pair:${sc.id}:${c.rndGen[sc.id] ?? 0}`);
    let pick: [NpcId, NpcId] | null = null;
    for (let i = 0; i < 12 && !pick; i++) {
      const [x, y] = rng.shuffle([...ids]).slice(0, 2) as [NpcId, NpcId];
      if (!used.has([x, y].join(':'))) pick = [x, y];
    }
    if (!pick) { delete c.rnd[sc.id]; continue; }
    used.add(pick.join(':'));
    c.rnd[sc.id] = pick;
  }
  return c.rnd;
}

/** まだ起きていない出来事（2 人とも生活棟にいるものだけ） */
export function pendingPairs(s: GameState): { scene: PairScene; a: NpcId; b: NpcId; key: string }[] {
  const c = scenesOf(s);
  const here = new Set(livingNpcs(s));
  const out: { scene: PairScene; a: NpcId; b: NpcId; key: string }[] = [];
  for (const sc of DATA.pairs) {
    if (!here.has(sc.a!) || !here.has(sc.b!)) continue;
    const key = pairKey(sc.id, sc.a!, sc.b!);
    if (!c.pairsDone.includes(key)) out.push({ scene: sc, a: sc.a!, b: sc.b!, key });
  }
  const rnd = randomPairs(s);
  for (const sc of DATA.random) {
    const p = rnd[sc.id];
    if (!p) continue;
    const key = pairKey(sc.id, p[0], p[1]);
    if (!c.pairsDone.includes(key)) out.push({ scene: sc, a: p[0], b: p[1], key });
  }
  return out;
}

/** その日に集まって話し込む 2 人（困っている人は選ばない） */
export function todaysPair(s: GameState): SceneState['staged'] {
  const c = scenesOf(s);
  if (c.staged?.day === s.day) { c.staged.room = liveRoom(c.staged.room); return c.staged; }
  const busy = troubledNpc(s);
  // 競技の出来事（NPC 同士の約束破り・救いのメダル・協力）があれば、その 2 人が話し込む（core/aftermath.ts）。台本は実際の応じ方から作る
  const h = afterPairCandidate(s);
  if (h && h.a !== busy && h.b !== busy) {
    const rng = Rng.derive(s.seed, `stageAfter:${s.day}`);
    c.staged = { day: s.day, key: `after:${h.id}`, id: `after:${h.id}`, a: h.a as NpcId, b: h.b as NpcId, room: rng.pick(['dining', 'talk_room', 'game_room']) };
    return c.staged;
  }
  const list = pendingPairs(s).filter((p) => p.a !== busy && p.b !== busy);
  if (!list.length) { c.staged = undefined; return undefined; }
  const rng = Rng.derive(s.seed, `stage:${s.day}`);
  const p = rng.pick(list);
  c.staged = { day: s.day, key: p.key, id: p.scene.id, a: p.a, b: p.b, room: liveRoom(rng.pick(p.scene.rooms)) };
  return c.staged;
}

export function sceneById(id: string): PairScene | undefined {
  return DATA.pairs.find((x) => x.id === id) ?? DATA.random.find((x) => x.id === id);
}

/** ランダムな型の台詞：@argue などを人ごとの台詞に、話し手 a・b を実際の人に置き換える */
export function castLines(lines: Line[], a: NpcId, b: NpcId): Line[] {
  return lines.map((l) => {
    const who = l.s === 'a' ? a : l.s === 'b' ? b : l.s;
    let t = l.t;
    const m = /^@(argue|thanks|agree|laugh)$/.exec(t);
    if (m) t = DATA.voice[who as NpcId]?.[m[1] as keyof Voice] ?? '……。';
    t = t.replace(/\{short:a\}/g, `{short:${a}}`).replace(/\{short:b\}/g, `{short:${b}}`);
    return { ...l, s: who, t };
  });
}

/** 口を挟んだ結果を残し、その出来事を済ませる */
export function finishPair(s: GameState, staged: NonNullable<SceneState['staged']>, opt: PairOption | null): number {
  const c = scenesOf(s);
  staged.done = true;
  if (!c.pairsDone.includes(staged.key)) c.pairsDone.push(staged.key);
  if (!opt) return 0;
  let moved = 0;
  if (opt.fa) moved += lifeFriend(s, staged.a, opt.fa, `pair:${staged.key}:a`);
  if (opt.fb) moved += lifeFriend(s, staged.b, opt.fb, `pair:${staged.key}:b`);
  if (opt.respect) { addRespect(s, staged.a, opt.respect, `pairR:${staged.key}:a`); addRespect(s, staged.b, opt.respect, `pairR:${staged.key}:b`); }
  return moved;
}

// ---------------- 合流の時間（メインマッチの集合の後） ----------------

/** 人数が減った後半とみなす残り人数（主人公を含む） */
export const MERGE_LATE = 6;

/**
 * 合流の時間があるか：生活棟と監獄棟の両方に人がいる時（決勝の日は除く。呼ぶ側で判断）。
 * 主人公が生活棟なら監獄棟の人、監獄棟なら生活棟の人が、話しかけに来る相手の候補
 */
export function mergeOthers(s: GameState): NpcId[] {
  const heroPrison = s.actors.hero.house === 'prison';
  return aliveNpcs(s).filter((n) => (s.actors[n].house === 'prison') !== heroPrison);
}

/** 合流の時間に話しかけに来る人と、その一言（頼みごとのある人、なければ仲のいい人。友好度 30 未満は来ない） */
export function mergeGreeter(s: GameState, friendOf: (n: NpcId) => number, requested: (n: NpcId) => boolean): { npc: NpcId; text: string } | null {
  const others = mergeOthers(s).filter((n) => DATA.merge[n] && friendOf(n) >= 30);
  if (!others.length) return null;
  const npc = [...others].sort((a, b) => Number(requested(b)) - Number(requested(a)) || friendOf(b) - friendOf(a) || a.localeCompare(b))[0];
  const m = DATA.merge[npc]!;
  const heroPrison = s.actors.hero.house === 'prison';
  const late = aliveNpcs(s).length + 1 <= MERGE_LATE;
  return { npc, text: late ? m.late : heroPrison ? m.visit : m.merge };
}
