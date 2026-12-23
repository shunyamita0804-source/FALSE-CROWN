/**
 * 点検の台本から、競技 1 つを決めた人数で始める部品（開発版だけ。dev/auditHooks.ts から使う）。
 * 開発者メニューに入口が無い奈落マッチ（DAY9・10 の 2 人の形など）も、同じ道筋で最後まで通せるようにする。
 * 独立した状態で行い、本編のセーブには触れない。
 */
import { G } from '../app/game';
import { useNewDay1 } from '../core/day1proto';
import { engineOf, newSlot } from '../core/runner';
import { newGame } from '../core/state';
import { DEFAULT_HERO_NAMES, NPC_IDS, type CharId } from '../data/characters';
import { draftOpts } from '../matches/pairdraft';
import { playMatch } from '../ui/matchui';
import { rulesScreen } from '../ui/screens';

/** n 人（主人公を含む）で始める。rules を付けると、説明の画面から。戻り値は順位（同点は同じ組） */
export async function tryMatch(id: string, n: number, opts: { rules?: boolean; day?: number } = {}): Promise<CharId[][]> {
  const eng = engineOf(id);
  if (n < eng.minPlayers || n > eng.maxPlayers) throw new Error(`${id} は ${eng.minPlayers}〜${eng.maxPlayers} 人`);
  const s = useNewDay1(newGame({ gender: 'm', name: DEFAULT_HERO_NAMES.m, difficulty: G.meta.settings.difficulty }));
  if (opts.day) s.day = opts.day;
  G.state = s;
  const alive = NPC_IDS.filter((p) => s.actors[p]?.alive);
  const players: CharId[] = ['hero', ...alive.slice(0, n - 1)];
  const prison = eng.kind === 'prison';
  if (opts.rules) await rulesScreen(id, { prison });
  const slot = newSlot(s, id, players, prison ? 'prison' : 'main', prison ? draftOpts(undefined, players) : undefined);
  await playMatch(slot);
  return eng.ranking(slot.state);
}
