/**
 * DAY10 クラウン・フォートの結果を、試合の外の関係へ残す（matches/registry.ts の withSocial から、手を出すたびに呼ばれる）。
 * 第2戦の最後の砦が開いてから 1 回だけ、2 戦の分をまとめて：ばれた嘘（開いた砦の本当の数と違った。言った後に移した分は嘘に数えない）と、
 * 引き受けた頼みごとを守ったか・破ったか。強さは他の競技と同じ MATCH_SOCIAL。
 */
import { fortBouts, type FortState } from '../matches/fort';
import { adjustRel } from './state';
import { MATCH_SOCIAL } from './match_social';
import type { GameState } from './types';

export function applyFortSocial(g: GameState, s: FortState): void {
  const key = `fortSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  // 同じ相手への嘘は、何度ついても 1 回分
  const lied = new Set<string>();
  for (const c of fortBouts(s).flatMap((b) => b.claims)) {
    const k = `${c.to}>${c.by}`;
    if (c.verdict !== 'lie' || lied.has(k) || !g.actors[c.by] || !g.actors[c.to]) continue;
    lied.add(k);
    adjustRel(g, c.to, c.by, MATCH_SOCIAL.caught);
  }
  // 幕間の会議室：聞いた「いちばん多く送る砦」が嘘だった（1人に1回分）・砦をゆずる約束を守った／破った
  for (const a of s.aims ?? []) {
    const k = `${a.from}>${a.to}`;
    if (a.verdict !== 'lie' || lied.has(k) || !g.actors[a.from] || !g.actors[a.to]) continue;
    lied.add(k);
    adjustRel(g, a.from, a.to, MATCH_SOCIAL.caught);
  }
  for (const q of s.vows ?? []) if (q.status !== 'open' && g.actors[q.by] && g.actors[q.to]) adjustRel(g, q.to, q.by, q.status === 'kept' ? MATCH_SOCIAL.kept : MATCH_SOCIAL.broke);
  for (const p of fortBouts(s).flatMap((b) => b.pleas)) {
    if (!g.actors[p.from] || !g.actors[p.to]) continue;
    if (p.status === 'kept') adjustRel(g, p.from, p.to, MATCH_SOCIAL.kept);
    else if (p.status === 'broken') adjustRel(g, p.from, p.to, MATCH_SOCIAL.broke);
  }
}
