/**
 * 会話の札の「効き目」を測る実験の道具（クラウン・ゲート）。tests/talk_effect.test.ts で使う。
 *
 * 同じ種で「札を使った回」と「使わなかった回」を比べる。札を使う人は主人公（性格は中立、能力は代役）で、
 * 相手の NPC は本番と同じ判断（CG.ai）で答える。主人公の席も、札のほかは NPC と同じ判断で動かす。
 */
import { Rng } from '../src/core/rng';
import { buildCtx, newSlot } from '../src/core/runner';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { CG, type CgMove, type CgState, type Gate } from '../src/matches/cg';
import type { GameState } from '../src/core/types';
import { freshState } from './helpers';

export const NPCS = ALL_IDS.filter((x) => x !== 'hero') as CharId[];

export interface GateLab {
  state: GameState;
  s: CgState;
  /** その場で出して、相手にすぐ答えさせる（出せない札は false） */
  say: (from: CharId, m: Record<string, unknown>) => boolean;
  /** p の今の本心の門（乱れなし） */
  intent: (p: CharId) => Gate;
}

/**
 * 1 局を最後まで回す。round のラウンドの相談が始まった時（誰も方針を出す前）に hook を 1 回呼ぶ。
 * hook の中で出した話は、相手がその場で答える。
 */
export function playGate(seed: number, round: number, hook?: (lab: GateLab) => void, opts?: { forcePick?: (s: CgState) => Partial<Record<CharId, Gate>> }): CgState {
  const state = freshState(seed);
  const slot = newSlot(state, 'cg', ALL_IDS, 'free', { priority: [...ALL_IDS] });
  const s = slot.state as CgState;
  let done = false;
  let n = 0;
  const ctxOf = (p: CharId, tag: string) => buildCtx(state, p, 'cg', Rng.from(`${seed}:${tag}`));
  const answer = (p: CharId) => {
    for (let k = 0; k < 20; k++) {
      const v = CG.view(s, p);
      if (!v.inbox.length) return;
      let mv = CG.ai(v, ctxOf(p, `in:${n++}`)) as CgMove;
      if (!CG.validate(s, p, mv)) mv = CG.defaultMove(s, p) as CgMove;
      CG.submit(s, p, mv);
    }
  };
  const lab: GateLab = {
    state, s,
    say(from, m) {
      const mv = { t: 'offer', ...m } as unknown as CgMove;
      if (!CG.validate(s, from, mv)) return false;
      CG.submit(s, from, mv);
      const o = s.offers[s.offers.length - 1];
      for (const q of o.to) answer(q);
      // 乗った人が出した話（誘導に乗って勧めに行く、など）にも答えさせる
      for (const p of s.players) answer(p);
      return true;
    },
    intent: (p) => (CG.intent ? (CG.intent(CG.view(s, p), ctxOf(p, 'intent'))!.code as Gate) : 'white'),
  };
  for (let guard = 0; guard < 20000 && !CG.done(s); guard++) {
    if (!done && s.phase === 'talk' && s.round === round) { done = true; hook?.(lab); }
    const p = CG.pending(s)[0];
    if (!p) break;
    let mv = CG.ai(CG.view(s, p), ctxOf(p, `${guard}`)) as CgMove;
    if (!CG.validate(s, p, mv)) mv = CG.defaultMove(s, p) as CgMove;
    const force = opts?.forcePick?.(s)?.[p];
    if (force && s.round === round && (mv.t === 'final' || mv.t === 'plan')) mv = { ...mv, gate: force } as CgMove;
    CG.submit(s, p, mv);
  }
  return s;
}

export const pickOf = (s: CgState, round: number, p: CharId): Gate => s.history[round].picks[p];
export const gainOf = (s: CgState, round: number, p: CharId): number => s.history[round].gain[p];
/** 種から決まる NPC（実験の相手を、顔ぶれに偏らせない） */
export const npcAt = (seed: number, k: number): CharId => NPCS[(seed * 7 + k * 3) % NPCS.length];
