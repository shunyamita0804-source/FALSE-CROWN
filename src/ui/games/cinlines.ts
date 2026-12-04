/**
 * インサイトの場面の札（人ごとの台詞 src/npc/lineCtx.ts に渡す）。
 *
 * 2026-12-03 本人「お題が進んでも同じ台詞」「NPC ごとの個性がない」。台詞の束（locales/ja/npc_lines.json）を
 * 状況で選び分けるための札をここで作る。札の意味は npc_lines.json の _note。
 *
 * - 何問目（q1・qLast）、段階（s1・s3。チャットの行は、その行が書かれた段階 _st）
 * - 話す人のチームの点差（lead・behind）、前の問題の正誤（afterOk・afterNg）
 * - 話題の人（{name} の人。チャットの提案・報告など）の信用（subjLow・subjHigh）と性別（subjM・subjF）
 * - 主人公への好意（friend・cold）、主人公と約束中（deal）、主人公の性別（heroM・heroF）
 * - 塩は問題の番号（ホールでの会話は、お題が進むと別の台詞になる）。チャットの行は _seed が 1 行ごとの種なので塩は要らない。
 */
import { rel } from '../../core/state';
import type { GameState } from '../../core/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { setLineCtx, type LineCtx } from '../../npc/lineCtx';
import { dealsOf, STAGES, topicCount, type CinState } from '../../matches/cin';

/** 札を作る（描画から独立。tests/cin_lines_ctx.test.ts） */
export function cinLineTags(s: GameState, S: CinState, npc: string, vars: Record<string, string | number>, nameOf: (id: CharId) => string): LineCtx {
  const tags: string[] = [];
  const last = topicCount(S) - 1;
  if (S.qi === 0) tags.push('q1');
  if (S.qi >= last) tags.push('qLast');
  const stage = typeof vars._st === 'number' ? vars._st : S.stage;
  if (stage <= 1) tags.push('s1');
  if (stage >= STAGES) tags.push('s3');
  // 点差（話す人のチームと、ほかのチームの一番）。第 2 問から
  const myTeam = S.teams.find((x) => x.id === S.team[npc]);
  if (myTeam && S.qi > 0) {
    const total = (ms: CharId[]) => ms.reduce((a, m) => a + (S.pts[m] ?? 0), 0);
    const mine = total(myTeam.members);
    const best = Math.max(0, ...S.teams.filter((x) => x !== myTeam).map((x) => total(x.members)));
    if (mine > best + 2) tags.push('lead');
    else if (mine < best - 2) tags.push('behind');
    tags.push((myTeam.gained[S.qi - 1] ?? 0) > 0 ? 'afterOk' : 'afterNg');
  }
  // 話題の人（{name} から引く。主人公は「あなた」）
  const name = vars.name;
  if (typeof name === 'string' && name) {
    const me = t('cin.me');
    const subj = name === me ? 'hero' : S.players.find((p) => nameOf(p) === name);
    if (subj && subj !== npc) {
      const credit = S.credit[subj] ?? 50;
      const trust = rel(s, npc as CharId, subj).trust;
      if (credit <= 40 || trust < 25) tags.push('subjLow');
      else if (credit >= 65) tags.push('subjHigh');
      const g = subj === 'hero' ? s.hero.gender : NPC_BY_ID[subj as NpcId]?.gender;
      if (g) tags.push(g === 'm' ? 'subjM' : 'subjF');
    }
  }
  // 主人公への気持ち
  if (npc !== 'hero' && npc in NPC_BY_ID) {
    const r = rel(s, npc as CharId, 'hero');
    // 好意は -100〜100（はじめ 0）、信頼は 0〜100（はじめ 40）
    if (r.like >= 30 && r.trust >= 50) tags.push('friend');
    else if (r.like <= -20 || r.trust < 25) tags.push('cold');
    if (dealsOf(S, 'hero').includes(npc as CharId)) tags.push('deal');
  }
  tags.push(s.hero.gender === 'm' ? 'heroM' : 'heroF');
  return { tags, salt: vars._seed !== undefined ? '' : `q${S.qi}` };
}

/** インサイトの間、人ごとの台詞に場面の札を渡す。戻り値で外す */
export function useCinLines(s: GameState, st: () => CinState, nameOf: (id: CharId) => string): () => void {
  setLineCtx((npc, vars) => cinLineTags(s, st(), npc, vars, nameOf));
  return () => setLineCtx(null);
}
