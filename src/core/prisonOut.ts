/**
 * 奈落マッチの敗退者をめぐる、発表の当夜の出来事（2026-12-05 本人「奈落マッチの結果が出たら、奈落ではもちろん、
 * 生活棟でも敗退者についてイベント起こそう。友好度も関係するイベントも」。案 1〜6 を本人が了承）。
 * 既にある物（置き土産の手紙・翌朝の空いた部屋・翌日の食事の空席・翌日の一人で過ごす人）とは別に、当夜だけに置く。1 人 1 回。
 *
 * 生活棟（主人公が出ていない日）
 *  1. 最終結果（18:50）の瞬間：見ていた人の一言（最下位の人を推していた・仲が良かった・嫌っていた）
 *  2. 主人公が応援していた人が負けた：それを知っている人のうち一番仲の良い人が声をかけてくる（友好度で中身が変わる）
 *  3. 落ち込む人：敗退者と仲の良かった人が、頭の上に「…」。話しかけると慰める／そっとしておく
 *  4. 思い出話：敗退者を好きだった人が 2 人以上いる晩、食卓で短い思い出話（主人公も仲が良ければ話を振られる）
 * 奈落棟（主人公が出た日）
 *  5. 敗退者のすぐ上で助かった人の安堵と後ろめたさ（組んでいたなら、その話）
 *  6. 主人公が敗退者のすぐ上だった時、同じ牢の人の反応（仲が良いと「よかった」、悪いと「次はお前だな」）
 * 結果を決め打ちしない：誰が出るかは実際の順位・関係の値から決まる。主人公への補正は無い。値は仮（docs/cheer.md）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { addFriend, addRespect, friendOf } from './friendship';
import { noteAloneNight } from './aftermath';
import { sameAlliance } from './bonds';
import { heroCheer, npcFavorite, seenCheers, dislikes } from './cheer';
import { adjustRel, aliveNpcs, allied, rel } from './state';
import type { GameState } from './types';

export const OUT = {
  /** 3. 落ち込む人：敗退者への好意 */
  mournLike: 40,
  /** 3. 「慰める」が届く友好度（これより下だと「放っておいて」） */
  comfortMin: 30,
  /** 4. 思い出話：敗退者への好意がこれ以上の人が 2 人以上 */
  memoryLike: 25,
  /** 4. 主人公が話を振られる、敗退者との友好度 */
  memoryHero: 40,
  /** 2. 声のかけ方の段（友好度） */
  consoleHi: 60,
  consoleMid: 30,
  /** 6. 同じ牢の人の反応（友好度） */
  savedMin: 50,
  /** 5. 「ほんの少しの差だった」と言える点の差（1位の点の何割までか） */
  closeRate: 0.2,
  nextMax: 25,
} as const;

/** その日の奈落マッチで敗退した人（救いの鍵で救われた日は無し） */
export function outToday(s: GameState): CharId | null {
  const a = Object.values(s.actors).find((x) => !x.alive && x.id !== 'hero' && x.eliminatedDay === s.day);
  return a ? (a.id as CharId) : null;
}

const livingNpcs = (s: GameState): NpcId[] => aliveNpcs(s).filter((id) => s.actors[id].house !== 'prison');
const prisonNpcs = (s: GameState): NpcId[] => aliveNpcs(s).filter((id) => s.actors[id].house === 'prison');

// ---------------- 1. 最終結果の瞬間 ----------------

export type LastKind = 'favLast' | 'sadLast' | 'reliefLast';
/** 最下位が出た瞬間の、見ていた人の一言の種類（言わない人は null） */
export function lastReaction(s: GameState, npc: CharId, last: CharId): LastKind | null {
  if (npc === last) return null;
  if (npcFavorite(s, npc) === last) return 'favLast';
  if (rel(s, npc, last).like >= OUT.mournLike) return 'sadLast';
  if (dislikes(s, npc, last)) return 'reliefLast';
  return null;
}

// ---------------- 2. 応援していた人が負けた ----------------

/** 主人公の応援を知っている人（見た・話した） */
export function knowsHeroCheer(s: GameState, npc: CharId, p: CharId): boolean {
  return seenCheers(s, npc).includes(p) || s.flags[`cheerKnow:${s.day}:${npc}`] === p;
}

export type ConsoleBand = 'Hi' | 'Mid' | 'Lo';
/** 主人公が応援していた人が敗退した夜、声をかけてくる人（知っている人のうち一番仲の良い人） */
export function consoler(s: GameState, out: CharId): { npc: NpcId; band: ConsoleBand } | null {
  if (heroCheer(s) !== out || s.actors.hero.house === 'prison') return null;
  const cands = livingNpcs(s).filter((id) => knowsHeroCheer(s, id, out)).sort((a, b) => friendOf(s, b) - friendOf(s, a));
  const npc = cands[0];
  if (!npc) return null;
  const f = friendOf(s, npc);
  return { npc, band: f >= OUT.consoleHi ? 'Hi' : f >= OUT.consoleMid ? 'Mid' : 'Lo' };
}

/** 2 の返事：素直に落ち込む（open）か、勝負だからと割り切る（tough） */
export function answerConsole(s: GameState, npc: NpcId, pick: 'open' | 'tough'): void {
  const key = `consoleOut:${s.day}`;
  if (pick === 'open') { addFriend(s, 'hero', npc, 3, `talk:${key}`); adjustRel(s, npc, 'hero', { like: 2 }); return; }
  // 割り切る：損得で考える人には腕の評価が少し上がる。情の深い人には少し寂しい
  const P = NPC_BY_ID[npc]?.personality;
  if ((P?.rational ?? 50) >= 60) addRespect(s, npc, 2, key);
  else if ((P?.warmth ?? 50) >= 65) adjustRel(s, npc, 'hero', { like: -1 });
}

// ---------------- 3. 落ち込む人 ----------------

/** その夜、一人で落ち込んでいる人（敗退者と一番仲の良かった生活棟の人。2 で声をかけてきた人は除く） */
export function mournerTonight(s: GameState, out: CharId, skip: CharId | null): NpcId | null {
  let best: NpcId | null = null;
  let v: number = OUT.mournLike;
  for (const id of livingNpcs(s)) {
    if (id === skip) continue;
    const like = rel(s, id, out).like;
    if (like >= v) { best = id; v = like; }
  }
  return best;
}

/** 3 の返事：慰める（友好度が低いと届かない）か、そっとしておく */
export function answerMourn(s: GameState, npc: NpcId, pick: 'comfort' | 'leave'): 'comforted' | 'leaveMe' | 'alone' {
  // そっとしておく：一人で整理したい人（自立志向が強い）には、それが一番ありがたい
  if (pick === 'leave') {
    noteAloneNight(s, npc);
    if ((NPC_BY_ID[npc]?.personality.independence ?? 50) >= 65) addFriend(s, 'hero', npc, 2, `talk:mournOut${s.day}`);
    return 'alone';
  }
  if (friendOf(s, npc) < OUT.comfortMin) { adjustRel(s, npc, 'hero', { wary: 2 }); noteAloneNight(s, npc); return 'leaveMe'; }
  addFriend(s, 'hero', npc, 4, `talk:mournOut${s.day}`);
  adjustRel(s, npc, 'hero', { like: 3, trust: 1 });
  return 'comforted';
}

// ---------------- 4. 思い出話 ----------------

/** 思い出話をする人（敗退者を好きだった生活棟の人、多くて 3 人）。2 人に満たなければ無し */
export function memoryCircle(s: GameState, out: CharId): NpcId[] {
  if (s.actors.hero.house === 'prison') return [];
  const ids = livingNpcs(s).filter((id) => rel(s, id, out).like >= OUT.memoryLike).sort((a, b) => rel(s, b, out).like - rel(s, a, out).like);
  return ids.length >= 2 ? ids.slice(0, 3) : [];
}
export const heroWasClose = (s: GameState, out: CharId): boolean => out !== 'hero' && friendOf(s, out) >= OUT.memoryHero;

/** 4 の返事：話に加わった（輪の人と少し打ち解ける） */
export function joinMemory(s: GameState, circle: NpcId[]): void {
  for (const id of circle) addFriend(s, 'hero', id, 2, `talk:memoryOut${s.day}`);
}

// ---------------- 5・6. 奈落棟 ----------------

/** 奈落棟の夜：敗退者のすぐ上で助かった人。組んでいたか */
/** 1つ上との点の差が小さかったか（見ていたのは順位だけで、差が開いた夜にも「ほんの少しの差だった」と言えた。12-25 通し）。点の記録が無い古いセーブは、小さかった事にする */
export function closeAbove(s: GameState, out: CharId): boolean {
  const r = s.today.prisonRanking ?? [];
  const sc = s.today.prisonScores ?? {};
  const [up, low, top] = [sc[r[r.indexOf(out) - 1]], sc[out], sc[r[0]]];
  if (up === undefined || low === undefined || top === undefined) return true;
  return up - low <= Math.max(1, Math.abs(top) * OUT.closeRate);
}
export function boobyOf(s: GameState, out: CharId): { npc: CharId; pact: boolean } | null {
  const r = s.today.prisonRanking ?? [];
  if (s.actors.hero.house !== 'prison' || r.length < 2 || r[r.length - 1] !== out) return null;
  const npc = r[r.length - 2];
  return { npc, pact: npc !== 'hero' && (!!allied(s, npc, out, ['alliance', 'nonaggression']) || sameAlliance(s, npc, out)) };
}

/** 6：主人公が敗退者のすぐ上だった時、同じ牢で反応する人（仲が良い人が先。どちらでもなければ無し） */
export function cellReaction(s: GameState): { npc: NpcId; kind: 'saved' | 'next' } | null {
  const ids = prisonNpcs(s);
  const warm = ids.filter((id) => friendOf(s, id) >= OUT.savedMin).sort((a, b) => friendOf(s, b) - friendOf(s, a))[0];
  if (warm) return { npc: warm, kind: 'saved' };
  const cold = ids.filter((id) => friendOf(s, id) < OUT.nextMax).sort((a, b) => friendOf(s, a) - friendOf(s, b))[0];
  return cold ? { npc: cold, kind: 'next' } : null;
}
