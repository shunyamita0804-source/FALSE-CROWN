/**
 * 奈落マッチの組み決め（matches/pairdraft.ts）の後の約束の精算。docs/pair_draft.md。
 * matches/pairdraft.ts から npc/negotiation を読むと、競技の登録（matches/registry.ts）と輪になるので、ここに分けた。
 */
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { adjustRel, nameOf } from '../core/state';
import type { DraftState } from '../matches/pairdraft';
import { PAIR_PLEDGE, recordBetrayal } from './negotiation';

/**
 * 組み決めの後、約束を守ったか破ったかを関係に残す（奈落マッチの後、consumePledges の前に呼ぶ。app/game.ts・core/broadcast.ts）。
 * - 自由時間の「奈落マッチで組もう」の約束（PAIR_PLEDGE）：最初の組み決めで相手を指名しなかった方が裏切り（指名は全員に公開なので 4 人とも知る）。
 *   添えたメダルは戻らない（裏切られたら裏切られただけ。2026-12-11 本人）。守った 2 人は信用が少し上がる。
 * - 組み決めの根回しで「組む」と答えたのに別の人を指名した：嘘として残す（同じ相手への約束破りと重ねない）。
 */
export function settleDraftPromises(state: GameState, slotState: unknown, players: CharId[]): void {
  const d = (slotState as { draft?: DraftState } | null)?.draft;
  const first = d?.past?.[0];
  if (!first) return;
  const broke = new Set<string>();
  for (const deal of state.deals) {
    if (deal.status !== 'active' || deal.kind !== 'pledge' || deal.note !== PAIR_PLEDGE) continue;
    if (!players.includes(deal.from) || !players.includes(deal.to)) continue;
    const pairs: [CharId, CharId][] = [[deal.from, deal.to], [deal.to, deal.from]];
    let kept = true;
    for (const [x, y] of pairs) {
      if (first.picks[x] === y) continue;
      kept = false;
      if (broke.has(`${x}>${y}`)) continue;
      broke.add(`${x}>${y}`);
      recordBetrayal(state, x, y, players, `${nameOf(state, x)}は${nameOf(state, y)}と「奈落マッチで組もう」と約束したのに、組み決めで${nameOf(state, y)}を指名しなかった`);
    }
    if (kept) { adjustRel(state, deal.from, deal.to, { trust: 4, like: 2 }); adjustRel(state, deal.to, deal.from, { trust: 4, like: 2 }); }
  }
  for (const past of d!.past!) {
    for (const a of past.asked ?? []) {
      if (a.ans !== 'yes' || past.picks[a.to] === a.from || broke.has(`${a.to}>${a.from}`)) continue;
      broke.add(`${a.to}>${a.from}`);
      recordBetrayal(state, a.to, a.from, players, `${nameOf(state, a.to)}は組み決めで${nameOf(state, a.from)}に「組む」と答えたのに、別の人を指名した`, 1, 'lie');
    }
  }
}
