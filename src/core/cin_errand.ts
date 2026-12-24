/**
 * インサイト：受付へヒントを買いに行った仲間が、会議室に戻った時にどうするか（2026-12-10 本人の実機
 * 「メダルでヒント買ってきてもらうように言っても、戻って誰もまだ共有した事ない。戻ってきたら勝手に共有するか、
 * 何も言わない場合は問い詰めるをできるように。嘘ついて誰かと会ってるだけのパターンもある」）。
 *
 * 戻った時の型（ErrandKind）：
 * - share：買ったヒントをそのまま伝える（いちばん多い）
 * - lie：買ったが、違うヒントを伝える（腹黒い・欲の強い人。主人公に嘘をつかない人は主人公の頼みでは選ばない）
 * - quiet：買ったが黙っている（自分が当てる側に回りたい・頼んだ人を信じていない）。問い詰めるとしぶしぶ話すか、はぐらかす
 * - met：買わずに受付で別チームの人と会っていただけ。「買えなかった」と嘘をつく（メダルは使っていない）
 * - nobuy：本当に買えなかった（受付で時間を取られて締切が迫った。メダルは使っていない）
 * - duped：受付で別チームの人に「うちのヒントを教える」と声をかけられ、偽のヒントを本物だと思って伝える（メダルは使っていない）
 *
 * met・nobuy・quiet は「問い詰める」の件（matches/cin.ts の CinSight の errand）になる。met と nobuy は見た目が同じ
 * （どちらも「買えなかった」）で、問い詰めて初めて分かる。決まった乱数で、性格・頼んだ人への信頼・組んでいる相手で決める。
 * 描画から独立（tests/cin_errand.test.ts）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { dealsOf, type CinState, type ErrandKind } from '../matches/cin';
import { honestToHero } from './rival';
import { rel } from './state';
import type { GameState } from './types';

export interface ErrandPick { kind: ErrandKind; with?: CharId }

const hashN = (x: string) => { let k = 2166136261; for (let i = 0; i < x.length; i++) k = Math.imul(k ^ x.charCodeAt(i), 16777619) >>> 0; return k >>> 0; };
const roll01 = (x: string) => (hashN(x) % 10000) / 10000;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** 型ごとの見込み（足して 1 にしない。上から順に引く）。テストと調整用に外へ出す */
export function errandChances(p: { honesty: number; scheming: number; greed: number; morality: number; loyalty: number }, trust: number, hasPartner: boolean, honestToAsker: boolean, late: boolean) {
  // 原則の人（素直さ 9 以上・約束 8 以上）も、分かっていて違う報告はしない（2026-12-23）
  if (honestToAsker || (p.honesty >= 90 && p.loyalty >= 80)) return { nobuy: late ? 0.6 : 0, met: 0, lie: 0, quiet: 0, duped: 0.06 };
  return {
    // 締切に追われて戻った時は、本当に買えていないことが多い
    nobuy: late ? 0.6 : 0.04,
    // 受付で組んでいる別チームの人と会うだけ：腹黒さ・忠誠の低さ・組んでいる相手がいること
    met: hasPartner ? clamp(0.04 + p.scheming / 400 + (50 - p.loyalty) / 300 + (50 - trust) / 400, 0, 0.25) : 0,
    // 違うヒントを伝える：道徳心が低く欲の強い人
    lie: clamp(-0.08 + (50 - p.morality) / 220 + (p.greed - 50) / 300 + p.scheming / 600 + (40 - trust) / 400, 0, 0.2),
    // 黙っている：腹黒さ・素直さの低さ・頼んだ人への不信
    quiet: clamp(p.scheming / 400 + (50 - p.honesty) / 300 + (45 - trust) / 250, 0, 0.22),
    // 偽のヒントをつかまされる：素直な人ほど信じてしまう
    duped: clamp(0.02 + p.honesty / 1000, 0, 0.08),
  };
}

/**
 * 戻った人 who の型。asker は頼んだ人（自分で買いに行った時は null）。late は締切が近い・時間がかかりすぎて戻った時
 */
export function errandOutcome(game: GameState, S: CinState, who: CharId, asker: CharId | null, late: boolean): ErrandPick {
  const ps = NPC_BY_ID[who as NpcId]?.personality;
  if (!ps) return { kind: 'share' };
  const team = S.team[who];
  const mates = S.teams.find((x) => x.id === team)?.members.filter((m) => m !== who) ?? [];
  const base = asker ?? mates.find((m) => m === 'hero') ?? mates[0];
  const trust = base && game.actors[who] ? rel(game, who, base).trust : 50;
  // 組んでいる別チームの人（受付で会う相手）
  const partner = dealsOf(S, who).find((o) => S.team[o] && S.team[o] !== team && (o === 'hero' || game.actors[o]?.alive));
  // 偽のヒントを渡してくる別チームの人：腹黒い人
  const others = S.players.filter((o) => o !== 'hero' && S.team[o] && S.team[o] !== team && game.actors[o]?.alive);
  const sly = others.sort((a, b) => (NPC_BY_ID[b as NpcId]?.personality.scheming ?? 0) - (NPC_BY_ID[a as NpcId]?.personality.scheming ?? 0))[0];
  const c = errandChances(ps, trust, !!partner, asker === 'hero' && honestToHero(game, who), late);
  const seed = `errand|${S.seed}|${S.qi}|${S.stage}|${who}`;
  const r = roll01(seed);
  let acc = 0;
  if (r < (acc += c.nobuy)) return { kind: 'nobuy' };
  if (partner && r < (acc += c.met)) return { kind: 'met', with: partner };
  if (r < (acc += c.lie)) return { kind: 'lie' };
  if (r < (acc += c.quiet)) return { kind: 'quiet' };
  if (sly && r < (acc += c.duped)) return { kind: 'duped', with: sly };
  return { kind: 'share' };
}

/** 部屋を出る用事 */
export type Errand = 'buy' | 'gift' | 'tip' | 'step';
/**
 * 「どこ行くの？」への答え。嘘の時だけの言葉を作らない（決まった言葉で必ず見抜けてしまう）：
 * 隠し事のある人は受付や様子見だと言うこともあり、ただ席を外す人・買いに行く人も、はっきり言わないことがある。
 * salt（お題と段）が同じ間は、同じ人は同じ答えを言う
 */
export function errandKey(who: CharId, kind: Errand, lie: boolean, salt: string): string {
  const h = hashN(`${who}:${salt}:where`);
  const vague = `cin.where.lie.${(h >>> 3) % 3}`;
  if (lie) return [vague, vague, 'cin.where.buy', 'cin.where.step'][h % 4];
  if (kind === 'step') return h % 2 ? vague : 'cin.where.step';
  return kind === 'buy' && h % 4 === 0 ? 'cin.where.lie.2' : `cin.where.${kind}`;
}
