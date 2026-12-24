/**
 * 2 人で個室へ行くのを見た人の、頭の上の一言（2026-12-05 本人「連れ込みを見ていた人の頭の上に『〇〇と〇〇か』、
 * 何度も誘っていると『仲いいな』『好きなのか？』のような一言。主人公も言われる対象に」）。
 * - 同じ組（順は問わない）を見た回数を大会を通して数え、1 回目・2 回目・3 回目からで言うことが変わる
 * - 言うのは見ていた NPC のうち 1 人（主人公は言わない）。同じ組には 1 分に 1 度まで
 * - 台詞は data/pair_remarks.json（人ごとの by。無い人だけ口調の 3 通り）。相手の名前には、その人の呼び方を付ける
 */
import DATA from '../data/pair_remarks.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { shortName } from '../core/state';
import type { Rng } from '../core/rng';
import type { GameState } from '../core/types';
import { callS } from './lineCtx';
/** 吹き出しを出しておく長さ（npc/chatter.ts の SAY_MS と同じ） */
const SAY_MS = 3400;

type Tier = { '1': string[]; '2': string[]; mix: string[]; same: string[] };
const D = DATA as unknown as Record<'rough' | 'calm' | 'soft', Tier> & { by: Record<string, Tier | undefined> };

const ROUGH = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen']);
const CALM = new Set(['npc_02_kanzaki', 'npc_04_mido', 'npc_12_kuze', 'npc_02_julius', 'npc_21_noir', 'npc_23_sebastian']);

export function registerOf(id: CharId): 'rough' | 'calm' | 'soft' {
  if (ROUGH.has(id)) return 'rough';
  if (CALM.has(id)) return 'calm';
  return NPC_BY_ID[id as NpcId]?.gender === 'm' ? 'calm' : 'soft';
}

const genderOf = (s: GameState, id: CharId): 'm' | 'f' => (id === 'hero' ? (s.hero?.gender === 'f' ? 'f' : 'm') : NPC_BY_ID[id as NpcId]?.gender ?? 'm');

/** この組を何回見たか（見た人は問わず、大会を通して） */
export const pairSeen = (s: GameState, a: CharId, b: CharId): number => Number(s.flags[`pairSeen:${[a, b].sort().join('+')}`] ?? 0);

/** 一言の文（テスト用にも出す） */
export function pairRemark(s: GameState, speaker: CharId, host: CharId, guest: CharId, n: number, rng: Rng): string {
  const tier = D.by[speaker] ?? D[registerOf(speaker)];
  const pool = n <= 1 ? tier['1'] : n === 2 ? tier['2'] : genderOf(s, host) !== genderOf(s, guest) ? tier.mix : tier.same;
  return rng.pick(pool).replace('{a}', callS(speaker, shortName(s, host))).replace('{b}', callS(speaker, shortName(s, guest)));
}

/**
 * 見ていた人のうち 1 人に一言を言わせる。witnesses に NPC がいなければ数えるだけ。
 * 言った人の id を返す（いなければ null）
 */
export function remarkPair(s: GameState, host: CharId, guest: CharId, witnesses: CharId[], rng: Rng): CharId | null {
  const pk = [host, guest].sort().join('+');
  const gate = `pairSeenAt:${pk}`;
  if (s.simTime - Number(s.flags[gate] ?? -1e9) < 60_000) return null;
  s.flags[gate] = s.simTime;
  const n = pairSeen(s, host, guest) + 1;
  s.flags[`pairSeen:${pk}`] = n;
  const npcs = witnesses.filter((w) => w !== 'hero' && w !== host && w !== guest && s.actors[w]?.alive && !s.actors[w].bubble);
  if (!npcs.length) return null;
  const who = rng.pick(npcs);
  s.actors[who].bubble = { text: pairRemark(s, who, host, guest, n, rng), from: s.simTime + 600, until: s.simTime + 600 + SAY_MS };
  return who;
}
