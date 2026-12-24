/**
 * 朝の番組の視聴者の声（2026-12-10 本人「視聴者の一言がばーって流れてて、何個かもう少し長い文章を抜粋して紹介するとかも見たい。いまはかなり抽象的なので具体的に」）。
 * - 流れるコメント（flowFor）：その名場面のコメント（tvshow.json の comments）＋具体的な一言（tv_viewers.json の flow）＋番組全体の一言を混ぜる。
 * - 抜粋して読むお便り（lettersFor）：前日の実際の出来事から話題を選ぶ。①いちばん目立った名場面 ②関係（仲の良い二人・ぎくしゃくした二人・主人公に気のある人）
 *   ③別の名場面か主人公の話。視聴者の型（ファン・辛口・考察勢・ネタ勢）は、同じ朝に重ならないように回す。
 * - 選び方は種と日から決まる（同じ朝に開き直しても同じ）。主人公補正なし：お便りは主人公を持ち上げるとは限らない（辛口・ネタも同じ割合）。
 */
import data from '../data/tv_viewers.json';
import { hlTexts, palFrame, type Highlight, type HighlightKind, type TvLine } from './tvshow';
import { aliveIds, rel } from './state';
import { hashString } from './rng';
import type { CharId } from '../data/characters';
import type { GameState } from './types';

export type ViewerType = 'fan' | 'anti' | 'theory' | 'neta';
const TYPES: readonly ViewerType[] = ['fan', 'anti', 'theory', 'neta'];
type Letters = Record<ViewerType, string[]>;
interface ViewersData {
  tags: Record<ViewerType, string>;
  pens: Record<ViewerType, string[]>;
  flow: Record<string, string[]>;
  letters: Record<string, Letters>;
  react: Record<ViewerType, TvLine[]>;
  corner: { intro: TvLine[]; read: string; outro: TvLine[]; back: TvLine[] };
  cm: { title: string; next: string };
}
export const VIEWERS = data as unknown as ViewersData;

const h = (s: GameState, k: string): number => hashString(`${s.seed}:${s.day}:${k}`);
const pick = <T,>(s: GameState, arr: readonly T[], k: string): T => arr[h(s, k) % arr.length];

/** 名場面の種類 → お便りの話題 */
const LETTER_TOPIC: Partial<Record<HighlightKind, string>> = {
  confTrust: 'confTrust', confWary: 'confWary', confLove: 'confLove', confLoveRival: 'confLoveRival', confRival: 'confRival',
  confStrong: 'confWin', confHumble: 'confWin', confSilent: 'confWin',
  npcConfTrust: 'npcConfTrust', npcConfWary: 'npcConfWary', npcConfLove: 'npcConfLove', confSkip: 'confSkip', confMiss: 'confMiss', confDay: 'confDay', confEve: 'confEve', npcConfFinal: 'confEve',
  goukon: 'goukon', goukonHands: 'goukon', goukonNone: 'goukonNone', dating: 'dating', elim: 'elim',
  mainTop: 'mainTop', mainFlop: 'mainFlop', prisonTop: 'prisonTop', betray: 'betray',
  camCaught: 'cam', camCaughtDuo: 'cam', camShadow: 'cam', camVisit: 'camVisit', camVisitNpc: 'camVisit', camNightNpc: 'camVisit',
};
/** お便りに選ぶ名場面の順（話題になりやすい順） */
const LETTER_ORDER: readonly HighlightKind[] = ['confEve', 'npcConfFinal', 'betray', 'confLoveRival', 'confLove', 'npcConfLove', 'goukon', 'goukonHands', 'confWary', 'mainTop', 'mainFlop', 'elim', 'dating', 'camCaughtDuo', 'camCaught',
  'confTrust', 'confRival', 'confMiss', 'confDay', 'prisonTop', 'camNightNpc', 'camVisit', 'camVisitNpc', 'npcConfWary', 'npcConfTrust', 'confSkip', 'goukonNone', 'camShadow', 'confStrong', 'confHumble', 'confSilent'];

/** 流れるコメント（文は差し込む前の形。{a}{b}{hero}{game} は呼び出し側で埋める）。12〜16 件（skipHead の時は少なめ） */
export function flowFor(s: GameState, hl: Highlight | null, extra: string[] = [], skipHead = false): string[] {
  // 館のカメラの映像は、comments を出演者の頭の上の吹き出しに出すので、流す方には入れない（同じ文が 2 か所に出ないように）
  // 同性の二人など、色恋の目で見ない映像は「付き合ってる？」の類を流さない（pal の方。12-11 本人）
  const pal = !!hl && palFrame(s, hl);
  const own = hl ? [...(skipHead ? [] : hlTexts(s, hl).comments), ...((pal && VIEWERS.flow[`${hl.kind}Pal`]) || VIEWERS.flow[hl.kind] || [])] : [];
  const any = [...VIEWERS.flow.any].sort((x, y) => (h(s, `fa:${x}`) % 97) - (h(s, `fa:${y}`) % 97)).slice(0, hl ? 5 : 9);
  const all = [...new Set([...own, ...extra, ...any])];
  // 名場面の物を先に多めに、番組全体の物を間に混ぜる
  return all.map((t, i) => ({ t, k: (i < own.length + extra.length ? i * 1.6 : i * 2.2) + (h(s, `fo:${t}`) % 5) })).sort((x, y) => x.k - y.k).map((x) => x.t);
}

export interface Letter { topic: string; type: ViewerType; pen: string; tag: string; text: string; a?: CharId; b?: CharId }

/** 話題に人を割り当てたお便り（文は差し込む前の形） */
function letterOf(s: GameState, topic: string, type: ViewerType, a?: CharId, b?: CharId): Letter | null {
  const L = VIEWERS.letters[topic];
  const arr = L?.[type];
  if (!arr?.length) return null;
  return { topic, type, pen: pick(s, VIEWERS.pens[type], `pen:${topic}:${type}`), tag: VIEWERS.tags[type], text: pick(s, arr, `lt:${topic}:${type}`), a, b };
}

/** 関係から話題を選ぶ：主人公に気のある人／仲の良い二人／ぎくしゃくした二人（NPC どうし。生きている人だけ） */
function relationTopic(s: GameState): { topic: string; a: CharId; b?: CharId } | null {
  const npcs = aliveIds(s).filter((id) => id !== 'hero');
  let fond: { id: CharId; v: number } | null = null;
  for (const id of npcs) { const v = rel(s, id, 'hero').like; if (v >= 25 && (!fond || v > fond.v)) fond = { id, v }; }
  let close: { a: CharId; b: CharId; v: number } | null = null;
  let tense: { a: CharId; b: CharId; v: number } | null = null;
  for (let i = 0; i < npcs.length; i++) for (let j = i + 1; j < npcs.length; j++) {
    const x = npcs[i], y = npcs[j];
    // 棟が分かれている二人は、食堂で並ぶ姿が映らない（2026-12-25）
    if ((s.actors[x].house === 'prison') !== (s.actors[y].house === 'prison')) continue;
    const like = (rel(s, x, y).like + rel(s, y, x).like) / 2;
    const bad = (rel(s, x, y).hostility + rel(s, y, x).hostility) / 2 - like / 4;
    if (like >= 20 && (!close || like > close.v)) close = { a: x, b: y, v: like };
    if (bad >= 12 && (!tense || bad > tense.v)) tense = { a: x, b: y, v: bad };
  }
  const opts: { topic: string; a: CharId; b?: CharId }[] = [];
  if (fond) opts.push({ topic: 'heroFond', a: fond.id });
  if (close) opts.push({ topic: 'pairClose', a: close.a, b: close.b });
  if (tense) opts.push({ topic: 'pairTense', a: tense.a, b: tense.b });
  return opts.length ? pick(s, opts, 'rel') : null;
}

/** 朝の番組で読むお便り（2〜3 通）。型は同じ朝に重ならない */
export function lettersFor(s: GameState, hls: Highlight[]): Letter[] {
  const start = h(s, 'types') % TYPES.length;
  const types = TYPES.map((_, i) => TYPES[(start + i) % TYPES.length]);
  const out: Letter[] = [];
  const push = (topic: string, a?: CharId, b?: CharId) => {
    if (out.length >= 3 || out.some((x) => x.topic === topic && x.a === a)) return;
    const l = letterOf(s, topic, types[out.length], a, b);
    if (l) out.push(l);
  };
  const ranked = [...hls].filter((x) => LETTER_TOPIC[x.kind]).sort((x, y) => LETTER_ORDER.indexOf(x.kind) - LETTER_ORDER.indexOf(y.kind));
  const first = ranked[0];
  const ab = (x: Highlight): [CharId | undefined, CharId | undefined] => (x.kind === 'goukon' && x.pairs?.length ? [x.pairs[0][0], x.pairs[0][1]] : [x.a, x.b]);
  if (first) push(LETTER_TOPIC[first.kind]!, ...ab(first));
  const r = relationTopic(s);
  if (r) push(r.topic, r.a, r.b);
  const second = ranked.find((x) => LETTER_TOPIC[x.kind] !== (first && LETTER_TOPIC[first.kind]));
  if (second) push(LETTER_TOPIC[second.kind]!, ...ab(second));
  // 残り 4 人以下の朝は「一人一人と話していた」等が合わないので、終盤の便りにする
  if (out.length < 2) push(aliveIds(s).length <= 4 ? 'heroLate' : 'heroGeneric');
  return out;
}
