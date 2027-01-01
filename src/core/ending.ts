/**
 * 結末の種類と相方の決め方（2026-12-23。台本は 12-22 本人 OK、台詞は data/ending_hero.json・data/ending_mates.json、画面は ui/ending.ts）。
 *
 * - 種類は 5 つ：ハッピー／ハッピー＋相方／ビター（相方が優勝・2 人とも負け）／バッド。前の「孤独な王」「信頼の証」は「ハッピー」に含める。
 * - 相方：恋人か真同盟の人のうち、友好度に「100 を超えて深まった分」を足した値が一番高い 1 人（12-18 本人）。脱落した人も数える。
 *   同じ値なら恋人、次に先に結んだ人。表の付き合いだけの人は数えない。
 * - 主人公が途中で脱落した時は、残りの日を裏で軽く進めて優勝者を決める（playOut）。能力とメダルと運だけで決め、相方でも有利にしない。
 *   一度決めたら s.flags.endWinner に残す（開き直しても変わらない）。
 */
import { FINAL_DAY, scheduleFor } from '../data/config';
import { matchSkill } from '../data/abilities';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import heroJson from '../data/ending_hero.json';
import matesJson from '../data/ending_mates.json';
import { bondDepth } from './friendship';
import { heroJob, heroJobDef } from './heroJob';
import { mainOf, prisonOf } from './lineup';
import { hasPromise, heroLovers } from './lover';
import { Rng } from './rng';
import { aliveNpcs } from './state';
import type { GameState } from './types';

/** s：話し手（mate は相方、notice は入金の知らせ）、f：主人公が女性の時の文、if：出す条件、ph：スマホの吹き出し、fx：演出 */
export interface EndLine { s?: string; t?: string; f?: string; e?: string; if?: string; ph?: 1; fx?: 'dim' | 'news' | 'home' | 'unmask' | 'silence' | 'dark' }
/** bg：一枚絵がまだ無い人（2 周目の 4 人）の、相方の場面の背景。立ち絵を出す */
export interface EndScene { title: string; cg?: string; bg?: string; nopay?: boolean; lines: EndLine[] }
export interface MateScenes { msg: string; happy: EndScene; won: EndScene; lost: EndScene }
export interface JobScenes { feat: string; award: EndLine; win: HeroScene; mate: HeroScene; lost: HeroScene }
/** cg：上寄せの一枚絵（立ち絵を出さない）、bg：背景（{g} は性別。立ち絵を出す） */
export interface HeroScene { cg?: string; bg?: string; lines: EndLine[] }
export type MateKind = 'lover' | 'ally';
export const END_HERO = heroJson as unknown as { base: Record<'award' | 'leave' | 'car' | 'news' | 'buzz' | 'buzz2', HeroScene> & { titles: { happy: string; bad: string } }; jobs: Record<string, JobScenes> };
export const END_MATES = (matesJson as unknown as { mates: Partial<Record<NpcId, Partial<Record<MateKind, MateScenes>>>> }).mates;

/** 結末の id（見た結末の記録・実績に使う。E_WIN・E_BAD は前からの id をそのまま使う） */
export const ENDING_IDS = { happy: 'E_WIN', happyMate: 'E_WIN_MATE', mateWon: 'E_MATE_WON', bothLost: 'E_BITTER', bad: 'E_BAD' } as const;
export type EndingKind = keyof typeof ENDING_IDS;
/** 前の版の優勝の結末（保存に残っている物。新しい結末として見せる） */
const OLD_WINS = ['E_LONE', 'E_BOND'];
/** 優勝の夜の先の結末（core/trueEnding.ts） */
export const TRUE_IDS = ['E_TRUE', 'E_ANOTHER'];
const WINS: readonly string[] = [ENDING_IDS.happy, ENDING_IDS.happyMate, ...OLD_WINS, ...TRUE_IDS];
/** この id は新しい結末の画面で見せるか（裏ルートの結末は前の画面のまま） */
export const isStoryEnding = (id: string): boolean => WINS.includes(id) || (Object.values(ENDING_IDS) as string[]).includes(id);

export interface EndingPlan {
  id: string;
  kind: EndingKind;
  winner: CharId;
  mate: { npc: NpcId; as: MateKind } | null;
  /** 相方が真同盟の人の時の、ほかにいる恋人（主人公の未来の最後に一通だけ届く） */
  lover: NpcId | null;
}

/** 裏で進める時の運の幅（能力の差は最大 1） */
const LUCK = 1.1;

/** 主人公が脱落した後の大会を、最後まで裏で進めて優勝者を返す。画面の競技は呼ばない（主人公のいない競技は組めず、待ち時間も長いため） */
export function playOut(s: GameState): CharId {
  const rng = Rng.derive(s.seed, `playOut:${s.actors.hero.eliminatedDay ?? s.day}`);
  let left: NpcId[] = aliveNpcs(s);
  const order = (ids: NpcId[], match: string) => ids
    .map((id) => ({ id, v: matchSkill(match, NPC_BY_ID[id].stats) + Math.min(10, s.actors[id].pieces) * 0.02 + rng.next() * LUCK }))
    .sort((a, b) => b.v - a.v).map((x) => x.id);
  for (let day = s.day + 1; day < FINAL_DAY && left.length > 2; day++) {
    const main = order(left, mainOf(s, day));
    const prison = main.slice(-Math.max(2, scheduleFor(day).prison));
    const out = order(prison, prisonOf(s, day) ?? '').pop()!;
    left = left.filter((x) => x !== out);
  }
  return order(left, mainOf(s, FINAL_DAY))[0] ?? 'hero';
}

/** 優勝した人（主人公が負けた時。決まっていなければ、ここで決めて残す） */
export function endWinner(s: GameState): CharId {
  const kept = s.flags.endWinner;
  if (typeof kept === 'string' && s.actors[kept as CharId]) return kept as CharId;
  const top = s.day >= FINAL_DAY ? s.today.mainRanking?.[0] : undefined;
  const w = top && top !== 'hero' ? top : playOut(s);
  s.flags.endWinner = w;
  return w;
}

/** 一緒に結末を迎える人（いなければ null） */
export function endingMate(s: GameState): EndingPlan['mate'] {
  const lovers = heroLovers(s);
  const ids = [...new Set([...lovers, ...(s.trueAllies ?? [])])];
  const since = (id: NpcId) => (lovers.includes(id) ? -1 : Number(s.flags[`trueAllyDay_${id}`] ?? 99));
  const top = ids
    .map((npc) => ({ npc, as: (lovers.includes(npc) ? 'lover' : 'ally') as MateKind }))
    .filter((m) => !!END_MATES[m.npc]?.[m.as])
    .sort((a, b) => bondDepth(s, b.npc) - bondDepth(s, a.npc) || since(a.npc) - since(b.npc))[0];
  return top ?? null;
}

/** 結末を決める。won は主人公が優勝したか */
export function planEnding(s: GameState, won: boolean): EndingPlan {
  const mate = endingMate(s);
  const winner: CharId = won ? 'hero' : endWinner(s);
  const kind: EndingKind = won ? (mate ? 'happyMate' : 'happy') : !mate ? 'bad' : winner === mate.npc ? 'mateWon' : 'bothLost';
  // 相方が真同盟の人の時に、場面の中で連絡をくれる恋人（何人かいれば、いちばん仲の深い人）
  const lv = heroLovers(s).filter((x) => END_MATES[x]?.lover).sort((a, b) => bondDepth(s, b) - bondDepth(s, a))[0];
  return { id: ENDING_IDS[kind], kind, winner, mate, lover: mate?.as === 'ally' && lv ? lv : null };
}

/** 記録した id から、同じ結末を組み直す（開き直した時） */
export const planFromId = (s: GameState, id: string): EndingPlan => planEnding(s, WINS.includes(id));

/** 相方の場面（主人公の未来の後に続く） */
export function mateScene(p: EndingPlan): EndScene | null {
  const m = p.mate && END_MATES[p.mate.npc]?.[p.mate.as];
  if (!m) return null;
  return p.kind === 'happyMate' ? m.happy : p.kind === 'mateWon' ? m.won : p.kind === 'bothLost' ? m.lost : null;
}

/** 図鑑の印（種類×相方。core/records.ts markEnding） */
export const endingMark = (p: EndingPlan): string => (p.mate ? `${p.kind}:${p.mate.npc}:${p.mate.as}` : p.kind);

/** 主人公の職業の場面（今は選べない職業と、職業の無い古い保存は共通の場面） */
export const jobScenes = (s: GameState): JobScenes => END_HERO.jobs[heroJob(s) ?? 'common'] ?? END_HERO.jobs.common;

/** この結末で成り立っている条件（EndLine.if の語） */
export function endingFacts(s: GameState, p: EndingPlan): Set<string> {
  const f = new Set<string>();
  const m = typeof s.flags.heroMotive === 'string' ? s.flags.heroMotive : '';
  const famous = heroJobDef(s)?.tier === 3;
  f.add(['money', 'test', 'fun'].includes(m) ? `${famous ? 'f' : ''}${m}` : 'nomotive');
  f.add(p.mate ? 'mate' : 'nomate');
  if (p.kind === 'bad') f.add('bad');
  if (p.kind === 'mateWon') { f.add('matewon'); f.add(mateScene(p)?.nopay ? 'nopay' : 'paid'); }
  // 決勝まで残って負けた（脱落ではない）
  if (s.actors.hero.alive) f.add('final');
  if (p.mate) {
    const { npc } = p.mate;
    if (hasPromise(s, npc)) f.add('promise');
    const key = npc.replace(/^npc_\d+_/, '');
    for (const n of [1, 2, 3]) if (s.seen.includes(`night_${key}_${n}`)) f.add(`n${n}`);
    if (s.flags.booked_kurose !== undefined) f.add('booked');
  }
  return f;
}

/** その行を出すか（, は「かつ」、! は「でない」） */
export const lineOk = (l: EndLine, facts: ReadonlySet<string>): boolean =>
  !l.if || l.if.split(',').every((c) => (c.startsWith('!') ? !facts.has(c.slice(1)) : facts.has(c)));

/** 主人公が脱落してから決勝までの日数 */
export const daysLeft = (s: GameState): number => Math.max(1, FINAL_DAY - (s.actors.hero.eliminatedDay ?? s.day));
