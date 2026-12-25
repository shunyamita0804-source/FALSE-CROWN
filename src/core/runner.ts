/**
 * 競技の実行。プレイヤーの有無に関わらず同じルールエンジンを使う。
 * NPC には engine.view(本人) だけを渡し、全体状態は渡さない。
 */
import { liesCaughtOf } from './talkjudge';
import { honestToHero } from './rival';
import { friendOf, friendReady, isTrueAlly, respectOf, trueAllies } from './friendship';
import { NPC_BY_ID, NEUTRAL_PERSONALITY, twinOf, type CharId, type NpcId } from '../data/characters';
import { CONFIG, type Difficulty } from '../data/config';
import { levelStats } from '../data/difficulty';
import { ABILITY_IMPACT, noiseFactor } from '../data/abilities';
import { MATCHES } from '../matches/registry';
import { TIEBREAK } from '../matches/tiebreak';
import { skill, type AiCtx, type MatchEngine } from '../matches/types';
import { Rng } from './rng';
import { activeDeals, lifeAllies, nameOf, rngOf, transfer } from './state';
import { matchRel } from './wing';
import type { GameState, MatchSlot } from './types';

export function engineOf(id: string): MatchEngine {
  if (id === 'tiebreak') return TIEBREAK;
  const e = MATCHES[id];
  if (!e) throw new Error(`未実装の競技: ${id}`);
  return e;
}

export function buildCtx(state: GameState, id: CharId, matchId: string, rng: Rng): AiCtx {
  const def = NPC_BY_ID[id as NpcId];
  // 主人公の代わりに動かす時は、どの難易度でもふつうの強さ
  const level: Difficulty = id === 'hero' ? 'normal' : state.difficulty;
  const diff = CONFIG.difficulty[level];
  const stats = def ? levelStats(def.stats, matchId, level) : HERO_STANDIN;
  const personality = def?.personality ?? NEUTRAL_PERSONALITY;
  const deals = activeDeals(state, id);
  const partner = (d: { from: CharId; to: CharId }) => (d.from === id ? d.to : d.from);
  return {
    self: id,
    level,
    stats,
    personality,
    rng,
    // 判断のぶれは、その競技で主に効く能力から（戦略だけが全競技に効く隠れた共通能力にしない）
    // 能力が高いほどぶれが小さい（効きの強さは ABILITY_IMPACT。本人の要望 2026-12-01 で強めた）
    noise: diff.noise * noiseFactor(matchId, stats),
    depth: Math.max(0, Math.round(diff.depth + skill(stats.strategy) * ABILITY_IMPACT.depth - 1.5)),
    memoryLoss: diff.memoryLoss * (1.5 - skill(stats.memory)),
    // 参加者ではない相手（仮面のディーラーなど）には、関係の記録が無い
    relation: (o) => (state.actors[id] ? matchRel(state, id, o) : { like: 0, trust: 50, wary: 0, debt: 0, hostility: 0, threat: 0 }),
    // 競技の中の同盟と、生活の中で組んだ同盟（2026-12-24：館で組んだ同盟が競技に効いていなかった。主人公も NPC も同じ）
    allies: [...new Set([...deals.filter((d) => d.kind === 'alliance').map(partner), ...lifeAllies(state, id)])],
    trueAllies: id === 'hero' ? [...trueAllies(state)] : [...(isTrueAlly(state, id) ? ['hero' as CharId] : []), ...(twinOf(id) && isTrueAlly(state, id, twinOf(id)!) ? [twinOf(id)!] : [])],
    honestTo: honestToHero(state, id) ? ['hero'] : [],
    liesCaught: (o) => liesCaughtOf(state, o),
    friendReady: (o) => o === 'hero' && id !== 'hero' && friendReady(state, id),
    respect: (o) => (o === 'hero' && id !== 'hero' ? respectOf(state, id) : 40),
    friendship: (o) => (o === 'hero' ? friendOf(state, id) : id === 'hero' ? friendOf(state, o) : 40),
    nonAggression: deals.filter((d) => d.kind === 'nonaggression').map(partner),
    pledged: deals.filter((d) => d.kind === 'pledge').map(partner),
    myPlans: deals.flatMap((d) => {
      if (d.kind !== 'plan') return [];
      const out: AiCtx['myPlans'] = [];
      const reward = d.payOnSuccess;
      if (d.plan && d.plan.match === matchId && d.performer === id) out.push({ to: partner(d), plan: d.plan, reward });
      if (d.planBack && d.planBack.match === matchId && d.performer !== id) out.push({ to: partner(d), plan: d.planBack, reward: 0 });
      return out;
    }),
    theirPlans: deals.flatMap((d) => {
      if (d.kind !== 'plan') return [];
      const out: AiCtx['theirPlans'] = [];
      if (d.plan && d.plan.match === matchId && d.performer !== id) out.push({ from: partner(d), plan: d.plan });
      if (d.planBack && d.planBack.match === matchId && d.performer === id) out.push({ from: partner(d), plan: d.planBack });
      return out;
    }),
    name: (o) => nameOf(state, o),
    pieces: state.actors[id]?.pieces ?? 0,
    spend: (n, reason) => (state.actors[id] ? transfer(state, id, 'host', n, reason) : false),
  };
}

/** プレイヤーの代わりに CPU が動かすとき（自動対戦、開発用の検証）の能力値。NPC 11 人の平均に合わせる（旧値は全て 6 で、平均より低く、自動対戦では主人公だけ早く脱落していた） */
/** 自動進行で主人公を動かす時の能力（通常の NPC の平均：5 能力の合計 35、運 5） */
export const HERO_STANDIN = { logic: 7, strategy: 7, memory: 7, negotiation: 7, acting: 6, observation: 7, luck: 5 };

/** 手番待ちの NPC 全員に手を出させる。プレイヤーの手番は触らない。戻り値は進行があったか */
export function stepNpcs(state: GameState, slot: MatchSlot, opts: { includeHero?: boolean; holdNegotiation?: boolean } = {}): boolean {
  const engine = engineOf(slot.id);
  let progressed = false;
  for (let guard = 0; guard < 2000; guard++) {
    if (engine.done(slot.state)) break;
    const pend = engine.pending(slot.state).filter((p) => (opts.includeHero || p !== 'hero') && !engine.held?.(slot.state, p));
    if (!pend.length) break;
    if (opts.holdNegotiation && engine.stage(slot.state).negotiation) break;
    moveOne(state, slot, engine, pend[0]);
    progressed = true;
  }
  return progressed;
}

/** 1 人に 1 手だけ出させる（stepNpcs と同じ手順。中継のために 1 手ずつ進める時にも使う） */
function moveOne(state: GameState, slot: MatchSlot, engine: MatchEngine, p: CharId): void {
  const rng = rngOf(state);
  const ctx = buildCtx(state, p, slot.id, rng);
  if (slot.id === 'tiebreak') (ctx as AiCtx & { _tb?: unknown })._tb = slot.state;
  let move = engine.ai(engine.view(slot.state, p), ctx);
  if (!engine.validate(slot.state, p, move)) move = engine.defaultMove(slot.state, p);
  engine.submit(slot.state, p, move);
  engine.settle?.(state, slot.state);
}

/**
 * CPU だけで最後まで進め、1 手ごとに onMove を呼ぶ（runToEnd と同じ順で同じ手を出すので、結果は runToEnd と変わらない）。
 * 生活棟のモニターの速報（core/broadcast.ts）が、公開されている途中経過を記録するのに使う。
 */
export function runToEndWatched(state: GameState, slot: MatchSlot, onMove: () => void): void {
  const engine = engineOf(slot.id);
  for (let guard = 0; guard < 200000 && !engine.done(slot.state); guard++) {
    const pend = engine.pending(slot.state);
    if (!pend.length) break;
    moveOne(state, slot, engine, pend[0]);
    onMove();
  }
  if (!engine.done(slot.state)) throw new Error(`${slot.id}: 終局しませんでした`);
}

/** CPU だけで最後まで進める（プレイヤー不参加の奈落マッチなど） */
export function runToEnd(state: GameState, slot: MatchSlot): void {
  const engine = engineOf(slot.id);
  for (let guard = 0; guard < 100000 && !engine.done(slot.state); guard++) {
    if (!stepNpcs(state, slot, { includeHero: true })) break;
  }
  if (!engine.done(slot.state)) throw new Error(`${slot.id}: 終局しませんでした`);
}

export function newSlot(state: GameState, id: string, players: CharId[], kind: MatchSlot['kind'], opts?: Record<string, unknown>): MatchSlot {
  const engine = engineOf(id);
  const rng = Rng.derive(state.seed, `${id}:${state.day}:${state.counter++}`);
  return { id, day: state.day, kind, players: [...players], state: engine.init(players, rng, opts), stageLeft: 0 };
}

/** 完全同点が 3 セット続いた場合だけに使う、開始時公開のシード付き抽選順位（最後の手段） */
export function lotteryOrder(state: GameState, players: CharId[]): CharId[] {
  const rng = Rng.derive(state.seed, `lottery:${state.day}`);
  const all = rng.shuffle([...Object.keys(state.actors)] as CharId[]);
  return [...players].sort((x, y) => all.indexOf(x) - all.indexOf(y));
}

export const MAX_TIEBREAK_SETS = 3;

/**
 * 同点グループを共通決定戦で解消する。
 * プレイヤーを含むグループは playTiebreak（UI）に委ね、NPC だけのグループは自動で実行する。
 * 再同点は新しい問題で最大 3 セット。それでも完全同点の場合のみ抽選順位を使い、使用を記録する。
 */
export async function resolveTies(
  state: GameState,
  groups: CharId[][],
  playTiebreak: (slot: MatchSlot) => Promise<void>,
  onEvent?: (e: { players: CharId[]; result: CharId[]; lottery: boolean; sets: number }) => void,
): Promise<CharId[]> {
  const out: CharId[] = [];
  delete state.today.broke;
  for (const g of groups) {
    if (g.length === 1) {
      out.push(g[0]);
      continue;
    }
    (state.today.broke ??= []).push([...g]);
    let pending: { grp: CharId[]; sets: number }[] = [{ grp: g, sets: 0 }];
    while (pending.length) {
      const { grp, sets } = pending.shift()!;
      if (grp.length === 1) {
        out.push(grp[0]);
        continue;
      }
      if (sets >= MAX_TIEBREAK_SETS) {
        const order = lotteryOrder(state, grp);
        state.flags.lotteryUsed = Number(state.flags.lotteryUsed ?? 0) + 1;
        onEvent?.({ players: grp, result: order, lottery: true, sets });
        out.push(...order);
        continue;
      }
      // 途中の決定戦もセーブに残す。残していなかった時は、負けそうになったら落として開き直し、新しい問題で何度でもやり直せた（2026-12-24）
      const slot = ((state.today.ties ??= {})[`${state.match?.id ?? ''}:${grp.join()}:${sets}`] ??= newSlot(state, 'tiebreak', grp, 'tiebreak'));
      if (grp.includes('hero')) await playTiebreak(slot);
      else runToEnd(state, slot);
      const sub = TIEBREAK.ranking(slot.state as never);
      state.flags.tiebreaks = Number(state.flags.tiebreaks ?? 0) + 1;
      if (sub.length > 1 || sub[0].length === 1) onEvent?.({ players: grp, result: sub.flat(), lottery: false, sets: sets + 1 });
      pending = [...sub.map((x) => ({ grp: x, sets: sets + 1 })), ...pending];
    }
  }
  delete state.today.ties;
  return out;
}
