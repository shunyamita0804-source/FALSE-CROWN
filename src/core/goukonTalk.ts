/**
 * 合コンの夜の会話（2026-12-10 本人「お題カードみたいなの引いてお題に答えるか、王様ゲームしようよ」→ 両方）。
 * - お題カード：6 種（通常 3＝過去の恋愛・理想のタイプ・ぶっちゃけ話、ほのめかし 3＝責める派か甘える派か・二人きりの時だけの顔・ドキッとした仕草）から
 *   毎回 3 枚。うち 1 枚は必ずほのめかし。1 枚ごとに NPC 2 人が答え、主人公は 3 択（本音・ごまかす・ひと言ボケ）で答え、誰か 1 人が反応する。
 *   ぶっちゃけ話は名前を出す（言われた人の好意が下がる）。色恋の強い人は、答えながら気になる人を見る（その人の恋人が妬く）。
 *   ほのめかしは「想像はさせるが言わない」まで。直接の性的な表現は入れない（年齢区分）。
 * - 王様ゲーム：3 回。番号くじ → 王様の命令（手をつなぐ・見つめ合う・耳打ちで褒める・いいところを言う・理想に近い人を言う）。
 *   引き受けるかは友好度（主人公との間）か好意（NPC どうし）と性格で決まる。同性でも成り立つ（友情・笑いの反応）。
 *   しない人は絶対にしない：レオンは体の触れる命令を全部断る、既婚（ダニー・マレーネ）は異性と手をつながず握手に替える、
 *   色恋のない人（エミリー・ヘレナ）は異性と断る。2 周目のユリウスは合コンそのものに出ない。
 * 結果は固定しない（日と鍵で決まる乱数・好意・性格）。主人公の補正はない。台詞は data/goukon_talk.json、流れは app/tvshow.ts。
 */
import data from '../data/goukon_talk.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { adjustRel, rel, shortName } from './state';
import { friendOf } from './friendship';
import { partnersOf } from './dating';
import { MARRIED, loverOf } from './lover';
import { romanceOf } from './romance';
import { hashString } from './rng';
import { getLang } from '../i18n/i18n';
import { lineText } from '../i18n/data';
import { honorOf } from '../npc/lineCtx';
import { attitudeOf, addHeat } from './tvshow';
export type { GoukonMoment } from './tvshow';
import type { GameState } from './types';

export type CardId = 'past' | 'ideal' | 'frank' | 'push' | 'secret' | 'gesture';
export type HeroAns = 'honest' | 'dodge' | 'joke';
export type KingCmd = 'hands' | 'stare' | 'whisper' | 'praise' | 'ideal';
export type L2 = [string, string];
type Ans = L2 | { t?: string; tM?: string; tF?: string; e: string; point?: 'target' | 'quiet' | 'smiley'; need?: string };
interface KingLines { acceptOpp?: L2; acceptSame?: L2; refuse: L2; refuseOpp?: L2; swapOpp?: L2; praiseM: L2; praiseF: L2; ideal: L2; idealNone: L2 }
/** honestSame・dodgeSame：答えた主人公が同性の時の言い方（無ければ honest・dodge。2026-12-11 男の主人公にランスがときめく顔で「ずるくない？」） */
interface React { taste: [number, number, number]; honest: L2; dodge: L2; joke: L2; named: L2; honestSame?: L2; dodgeSame?: L2 }
export interface GkData {
  cards: { id: CardId; kind: 'normal' | 'hint'; title: string; q: string }[];
  answers: Record<string, Partial<Record<CardId, Ans | Ans[]>>>;
  hero: Record<CardId, { honest: string; dodge: string; joke: string; pick?: 'all' | 'romance' }>;
  react: Record<string, React>;
  king: Record<string, KingLines>;
  flow: Record<string, unknown> & {
    cmd: Record<KingCmd, string>; cmdShort: Record<KingCmd, string>; heroKinds: Record<HeroAns, string>;
    result: Record<'hands' | 'stare' | 'whisper', Record<string, string>>;
    refuseTease: Record<string, { s: string; t: string; e?: string }>;
    heroPraiseKinds: Record<'warm' | 'safe' | 'tease', string>; heroPraise: Record<'warm' | 'safe' | 'tease', string>;
  };
}
export const GK_DATA = data as unknown as GkData;

/** 調整値（仮。遊んだ感じで直す） */
export const GKT = {
  /** 引くカードの数・ほのめかしの最低枚数・1 枚で答える NPC の数 */
  cards: 3,
  hintMin: 1,
  answerers: 2,
  /** 王様ゲームの回数 */
  kingRounds: 3,
  /** ぶっちゃけ話で名前を出された人の、言った人への好意 */
  namedLike: -4,
  namedWary: 4,
  /** 主人公が本音でぶっちゃけた相手 */
  heroNamedLike: -6,
  heroNamedWary: 5,
  /** 気になる人を見た／主人公が仕草を挙げた相手 */
  glanceAt: 0.55,
  glanceLike: 30,
  gestureLike: 4,
  /** 嫉妬（恋人・付き合っている相手が、別の人と） */
  jealousHostility: 4,
  jealousLike: -3,
  /** 王様ゲーム：命令をした 2 人の好意（異性・同性）、断られた側、褒められた側、理想に挙げられた側 */
  kingDoOpp: 4,
  kingDoSame: 2,
  kingRefusedLike: -2,
  praiseLike: 3,
  idealLike: 4,
  /** 引き受ける境目（点数がこれ以上なら引き受ける） */
  doAt: 0,
} as const;

const roll = (s: GameState, key: string): number => (hashString(`${s.seed}:${key}`) % 10_000) / 10_000;
const genderOf = (s: GameState, id: CharId): 'm' | 'f' => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId]?.gender ?? 'm');
const ageOf = (_s: GameState, id: CharId): number => (id === 'hero' ? 24 : NPC_BY_ID[id as NpcId]?.age ?? 30);
const isNpc = (id: CharId): id is NpcId => id !== 'hero';
export const married = (id: CharId): boolean => MARRIED.has(id);

/** 話す人の、相手の呼び方（{b} を埋める。主人公も同じ） */
export function callName(s: GameState, speaker: CharId, target: CharId): string {
  const base = target === 'hero' ? shortName(s, 'hero') : `{short:${target}}`;
  if (getLang() !== 'ja') return base; // 英語に敬称は無い
  const g = genderOf(s, target);
  switch (speaker) {
    // 相手で「ちゃん」「くん」「さん」を使い分ける人の表は npc/lineCtx.ts に 1 つだけ置く
    case 'npc_07_tachibana': case 'npc_17_allen': case 'npc_18_lance': case 'npc_19_celine': case 'npc_20_marlene': case 'npc_26_monica':
    case 'npc_03_kurose': case 'npc_09_asahina': case 'npc_24_watt': return base + honorOf(speaker, target, g)!;
    case 'npc_05_shiraishi': case 'npc_02_kanzaki': case 'npc_02_julius': return base + 'さん';
    // 双子どうしは「お姉様」と呼び捨て、ほかの人には「さん」
    case 'npc_21_noir': return target === 'npc_22_niveal' ? base : base + 'さん';
    case 'npc_22_niveal': return target === 'npc_21_noir' ? 'お姉様' : base + 'さん';
    default: return base;
  }
}
/** 台詞の中の「{b}くん」「{b}ちゃん」「{b}さん」は、呼び方を付けた名前に置き換える（二重にならないように） */
export function fillB(s: GameState, speaker: CharId, text: string, b?: CharId): string {
  if (getLang() !== 'ja') text = lineText(text); // 名前を埋める前の文で訳を引く
  if (!b) return text;
  const nm = callName(s, speaker, b);
  return text.replace(/\{b\}(くん|ちゃん|さん)?/g, nm);
}

// ======================================================================
// お題カード
// ======================================================================

/** 今夜の 3 枚（ほのめかし 1 枚以上。日で決まる） */
export function drawCards(s: GameState): CardId[] {
  const order = [...GK_DATA.cards].sort((a, b) => roll(s, `gkc:${s.day}:${a.id}`) - roll(s, `gkc:${s.day}:${b.id}`));
  const pick = order.slice(0, GKT.cards);
  if (pick.filter((c) => c.kind === 'hint').length < GKT.hintMin) {
    const hint = order.find((c) => c.kind === 'hint')!;
    pick[pick.length - 1] = hint;
  }
  return pick.map((c) => c.id);
}
export const cardOf = (id: CardId) => GK_DATA.cards.find((c) => c.id === id)!;

/** 答えられる人（その人の答えがある NPC） */
const hasAns = (id: CharId, card: CardId): boolean => isNpc(id) && !!GK_DATA.answers[id]?.[card];

/** 1 枚で答える NPC（まだ答えていない人を先に。セリーヌとランス、ほのめかしは色恋の強い人が少し前に出る） */
export function answerers(s: GameState, seats: CharId[], card: CardId, used: Partial<Record<CharId, number>>): NpcId[] {
  const hint = cardOf(card).kind === 'hint';
  const w = (id: NpcId) => (used[id] ?? 0) * 10 - (id === 'npc_19_celine' || id === 'npc_18_lance' ? 0.6 : 0) - (hint ? romanceOf(id) * 0.5 : 0) - roll(s, `gka:${s.day}:${card}:${id}`);
  const out = seats.filter((x): x is NpcId => hasAns(x, card)).sort((a, b) => w(a) - w(b)).slice(0, GKT.answerers);
  for (const id of out) used[id] = (used[id] ?? 0) + 1;
  return out;
}

export interface NpcAnswer { by: NpcId; text: string; expr: string; target?: CharId; point?: 'target' | 'quiet' | 'smiley' }

/** その人の、いちばん信用していない相手（席にいる人から。主人公も入る） */
function leastTrusted(s: GameState, by: CharId, seats: CharId[]): CharId | undefined {
  const others = seats.filter((x) => x !== by);
  const v = (x: CharId) => { const r = rel(s, by, x); return r.like + r.trust * 0.3 - r.wary * 0.5 - r.hostility * 0.5 + roll(s, `gkl:${s.day}:${by}:${x}`) * 6; };
  return others.sort((a, b) => v(a) - v(b))[0];
}

/** NPC の答え（ぶっちゃけ話は名前を出す相手も決める） */
export function npcAnswer(s: GameState, seats: CharId[], card: CardId, by: NpcId): NpcAnswer {
  const raw = GK_DATA.answers[by]?.[card];
  const list = (Array.isArray(raw) && typeof raw[0] !== 'string' ? raw : [raw]) as Ans[];
  // 条件つきの答え（need の人が席にいる時だけ）を先に
  const a = list.find((x) => !Array.isArray(x) && x && x.need && seats.includes(x.need as CharId)) ?? list.find((x) => Array.isArray(x) || !x?.need) ?? list[0];
  if (Array.isArray(a)) return { by, text: a[0], expr: a[1] };
  let target: CharId | undefined;
  if (a.need) target = a.need as CharId;
  else if (a.point === 'target') target = leastTrusted(s, by, seats);
  else if (a.point === 'quiet' || a.point === 'smiley') {
    const want = a.point === 'quiet' ? ['cold', 'nervous'] : ['enjoy', 'fan'];
    const c = seats.filter((x) => x !== by && want.includes(attitudeOf(x)));
    target = (c.length ? c : seats.filter((x) => x !== by)).sort((x, y) => roll(s, `gkq:${s.day}:${by}:${x}`) - roll(s, `gkq:${s.day}:${by}:${y}`))[0];
  }
  const g = target ? genderOf(s, target) : 'm';
  const text = (g === 'f' ? a.tF : a.tM) ?? a.t ?? a.tM ?? a.tF ?? '';
  return { by, text: fillB(s, by, text, target), expr: a.e, target, point: a.point ?? (a.need ? 'target' : undefined) };
}

/** 名前を出された（ぶっちゃけ話）。言われた人の、言った人への好意が下がる */
export function applyNamed(s: GameState, by: CharId, target: CharId): void {
  if (target === by) return;
  if (by === 'hero') adjustRel(s, target, 'hero', { like: GKT.heroNamedLike, wary: GKT.heroNamedWary });
  else adjustRel(s, target, by, { like: GKT.namedLike, wary: GKT.namedWary });
  addHeat(s, target, 0.5);
}

export interface Glance { a: NpcId; b: CharId; jealous?: CharId }
/**
 * 色恋の強い人は、答えながら気になる人を見る（色恋のカード・ほのめかしのカードで）。
 * 見られた人の恋人・付き合っている相手が席にいれば、妬く（見た人への敵意）
 */
export function glanceOf(s: GameState, seats: CharId[], card: CardId, by: NpcId): Glance | null {
  if (card === 'past' || card === 'frank' || married(by) || romanceOf(by) < 0.5) return null;
  if (roll(s, `gkg:${s.day}:${card}:${by}`) > GKT.glanceAt) return null;
  const cands = seats.filter((x) => x !== by && genderOf(s, x) !== genderOf(s, by) && !married(x));
  const v = (x: CharId) => (x === 'hero' ? friendOf(s, by) : 30 + rel(s, by, x).like * 0.5) + roll(s, `gkg2:${s.day}:${by}:${x}`) * 8;
  const b = cands.sort((x, y) => v(y) - v(x))[0];
  if (!b || v(b) < GKT.glanceLike) return null;
  addHeat(s, by, 0.4);
  const jealous = rivalOf(s, seats, b, by);
  if (jealous) adjustRel(s, jealous, by, { hostility: GKT.jealousHostility, like: GKT.jealousLike });
  return { a: by, b, jealous };
}

/** b の恋人・付き合っている相手で、席にいて、who ではない人（妬く人） */
export function rivalOf(s: GameState, seats: CharId[], b: CharId, who: CharId): CharId | undefined {
  const ps: CharId[] = [...partnersOf(s, b)];
  if (b === 'hero') { const l = loverOf(s); if (l) ps.push(l); }
  else if (loverOf(s) === b) ps.push('hero');
  return ps.find((p) => p !== who && seats.includes(p));
}

/** 主人公の答えへの、席の人の好意の動き（人の好み）と、反応する人 */
export function applyHeroAnswer(s: GameState, seats: CharId[], card: CardId, ans: HeroAns): NpcId | undefined {
  const k = ans === 'honest' ? 0 : ans === 'dodge' ? 1 : 2;
  const npcs = seats.filter((x): x is NpcId => isNpc(x) && !!GK_DATA.react[x]);
  for (const id of npcs) {
    const d = GK_DATA.react[id].taste[k];
    if (d) adjustRel(s, id, 'hero', { like: d });
  }
  if (ans !== 'dodge') addHeat(s, 'hero', ans === 'honest' ? 0.4 : 0.3);
  // 反応する人：好みのいちばん強く出る人（同じなら日で決まる）
  return [...npcs].sort((a, b) => Math.abs(GK_DATA.react[b].taste[k]) - Math.abs(GK_DATA.react[a].taste[k]) || roll(s, `gkr:${s.day}:${card}:${a}`) - roll(s, `gkr:${s.day}:${card}:${b}`))[0];
}

/** 本音で「ドキッとした仕草」に挙げられる人（異性・既婚でない・色恋あり） */
export const gestureTargets = (s: GameState, seats: CharId[]): NpcId[] =>
  seats.filter((x): x is NpcId => isNpc(x) && genderOf(s, x) !== s.hero.gender && !married(x) && romanceOf(x) > 0);

/** 主人公が仕草を挙げた。相手の好意が上がり、相手の恋人が席にいれば妬く */
export function applyHeroGesture(s: GameState, seats: CharId[], b: NpcId): CharId | undefined {
  adjustRel(s, b, 'hero', { like: GKT.gestureLike });
  addHeat(s, 'hero', 0.6);
  addHeat(s, b, 0.4);
  const j = rivalOf(s, seats, b, 'hero');
  if (j && j !== 'hero') adjustRel(s, j, 'hero', { hostility: GKT.jealousHostility, like: GKT.jealousLike });
  return j;
}

// ======================================================================
// 王様ゲーム
// ======================================================================

export const KING_CMDS: readonly KingCmd[] = ['hands', 'stare', 'whisper', 'praise', 'ideal'];
const PHYS: Record<KingCmd, number> = { hands: 3, stare: 2, whisper: 2, praise: 0, ideal: 0 };
export const twoPerson = (c: KingCmd): boolean => c !== 'ideal';
export const physical = (c: KingCmd): boolean => PHYS[c] > 0;

export interface KingRound { n: number; king: CharId; nums: Partial<Record<CharId, number>>; x: CharId; y?: CharId }

/** くじ（王様と番号）と、命令を受ける人（王様は番号を知らない。乱数で 2 つの番号を言う） */
export function kingDraw(s: GameState, seats: CharId[], n: number): KingRound {
  const key = `gkk:${s.day}:${n}`;
  const order = [...seats].sort((a, b) => roll(s, `${key}:${a}`) - roll(s, `${key}:${b}`));
  const king = order[0];
  const nums: Partial<Record<CharId, number>> = {};
  order.slice(1).forEach((id, i) => { nums[id] = i + 1; });
  const rest = order.slice(1).sort((a, b) => roll(s, `${key}:t:${a}`) - roll(s, `${key}:t:${b}`));
  return { n, king, nums, x: rest[0], y: rest[1] };
}

/** NPC の王様の命令（色恋の強い人・盛り上げ役は触れる命令を出しやすい。日で決まる） */
export function npcKingCmd(s: GameState, king: NpcId, n: number): KingCmd {
  const r = romanceOf(king);
  const enjoy = attitudeOf(king) === 'enjoy' ? 1 : 0;
  const w: Record<KingCmd, number> = {
    hands: married(king) ? 0.3 : 0.4 + r * 1.2 + enjoy * 0.5,
    stare: 0.3 + r * 0.8 + enjoy * 0.4,
    whisper: 0.3 + r * 0.9,
    praise: 1.0 + (attitudeOf(king) === 'nervous' ? 0.8 : 0),
    ideal: 0.6 + enjoy * 0.6 + (attitudeOf(king) === 'fan' ? 0.6 : 0),
  };
  if (king === 'npc_02_kanzaki' || king === 'npc_15_helena') { w.hands = 0; w.stare = 0; w.whisper = 0; }
  const sum = KING_CMDS.reduce((a, c) => a + w[c], 0);
  let u = roll(s, `gkcmd:${s.day}:${n}:${king}`) * sum;
  for (const c of KING_CMDS) { u -= w[c]; if (u <= 0) return c; }
  return 'praise';
}

export type KingOutcome = 'do' | 'swap' | 'refuse';
/** 断りの台詞の種類（refuseOpp＝異性だから断る、refuse＝そもそもしない） */
export interface KingAnswer { outcome: KingOutcome; line: L2 }

/**
 * NPC が命令を引き受けるか。しない人は絶対にしない（レオンは触れる命令を全部、既婚の人は異性と手をつながない＝握手に替える、
 * 色恋のない人は異性と）。ほかは主人公なら友好度、NPC どうしなら好意と、色恋・カメラへの態度・乱数で決まる。セリーヌは気分で裏返る
 */
export function kingAnswer(s: GameState, who: NpcId, other: CharId, cmd: KingCmd, n: number): KingAnswer {
  const L = GK_DATA.king[who];
  const opp = genderOf(s, other) !== genderOf(s, who);
  const refuse = (opp ? L.refuseOpp : undefined) ?? L.refuse;
  if (!physical(cmd)) return { outcome: 'do', line: L.acceptSame ?? L.refuse };
  if (who === 'npc_02_kanzaki') return { outcome: 'refuse', line: L.refuse };
  if (opp && married(who)) return cmd === 'hands' && L.swapOpp ? { outcome: 'swap', line: L.swapOpp } : { outcome: 'refuse', line: L.refuse };
  if (opp && romanceOf(who) <= 0) return { outcome: 'refuse', line: refuse };
  const base = other === 'hero' ? friendOf(s, who) : 30 + rel(s, who, other).like * 0.5;
  const att = ({ enjoy: 14, fan: 8, used: 6, fame: 2, nervous: -8, cold: -12 } as const)[attitudeOf(who)];
  const romance = opp ? romanceOf(who) * 22 : 12;
  const score = (base - 30) * 0.8 + att + romance - PHYS[cmd] * (opp ? 7 : 4) - 6 + roll(s, `gkw:${s.day}:${n}:${who}:${other}`) * 22;
  let ok = score >= GKT.doAt;
  if (who === 'npc_19_celine' && roll(s, `gkmood:${s.day}:${n}`) < 0.3) ok = !ok;
  if (!ok) return { outcome: 'refuse', line: refuse };
  const line = (opp ? L.acceptOpp : L.acceptSame) ?? L.acceptSame ?? L.refuse;
  return { outcome: 'do', line };
}

/** 2 人が命令をした（手・見つめ合う・耳打ち）。好意が上がり、恋人・付き合っている相手が席にいれば妬く。妬いた人を返す */
export function applyKingDo(s: GameState, seats: CharId[], a: CharId, b: CharId): CharId[] {
  const opp = genderOf(s, a) !== genderOf(s, b);
  const d = opp ? GKT.kingDoOpp : GKT.kingDoSame;
  adjustRel(s, a, b, { like: d });
  adjustRel(s, b, a, { like: d });
  if (!opp) return [];
  addHeat(s, a, 0.6);
  addHeat(s, b, 0.6);
  const out: CharId[] = [];
  for (const [p, q] of [[a, b], [b, a]] as const) {
    const j = rivalOf(s, seats, p, q);
    if (j && !out.includes(j)) {
      out.push(j);
      if (j !== 'hero') adjustRel(s, j, q, { hostility: GKT.jealousHostility, like: GKT.jealousLike });
    }
  }
  return out;
}

/** 命令を断られた側（王様の命令でも、断られると少し傷つく） */
export function applyKingRefused(s: GameState, refuser: CharId, other: CharId): void {
  if (other !== 'hero') adjustRel(s, other, refuser, { like: GKT.kingRefusedLike });
}

/** 褒められた */
export function applyPraise(s: GameState, by: CharId, to: CharId, d: number = GKT.praiseLike): void {
  adjustRel(s, to, by, { like: d });
}

/** NPC が「理想に近い人」に挙げる人（いなければ undefined）。既婚の人は冗談で挙げる（息子・娘にほしい） */
export function npcIdeal(s: GameState, seats: CharId[], who: NpcId): CharId | undefined {
  const others = seats.filter((x) => x !== who);
  if (who === 'npc_15_helena') return others.filter((x) => genderOf(s, x) === 'f').sort((a, b) => rel(s, who, b).like - rel(s, who, a).like)[0];
  if (who === 'npc_02_kanzaki') return others.sort((a, b) => rel(s, who, b).trust - rel(s, who, a).trust)[0];
  if (who === 'npc_09_asahina') return others.sort((a, b) => rel(s, who, b).like - rel(s, who, a).like)[0];
  if (married(who)) return others.filter((x) => ageOf(s, x) < 30).sort((a, b) => rel(s, who, b).like - rel(s, who, a).like)[0];
  const cands = others.filter((x) => genderOf(s, x) !== genderOf(s, who) && !married(x));
  const v = (x: CharId) => (x === 'hero' ? friendOf(s, who) : 30 + rel(s, who, x).like * 0.5) + romanceOf(who) * 10 + roll(s, `gki:${s.day}:${who}:${x}`) * 12;
  const b = cands.sort((x, y) => v(y) - v(x))[0];
  return b && v(b) >= 34 ? b : undefined;
}

/** 理想に近い人に挙げられた。挙げられた人の好意が上がり、挙げた人・挙げられた人の恋人が席にいれば妬く */
export function applyIdeal(s: GameState, seats: CharId[], who: CharId, b: CharId): CharId[] {
  adjustRel(s, b, who, { like: GKT.idealLike });
  addHeat(s, who, 0.5);
  addHeat(s, b, 0.5);
  if (married(who) || genderOf(s, who) === genderOf(s, b)) return [];
  const out: CharId[] = [];
  const j1 = rivalOf(s, seats, who, b);
  if (j1) { out.push(j1); if (j1 !== 'hero') adjustRel(s, j1, b, { hostility: GKT.jealousHostility, like: GKT.jealousLike }); }
  const j2 = rivalOf(s, seats, b, who);
  if (j2 && !out.includes(j2)) { out.push(j2); if (j2 !== 'hero') adjustRel(s, j2, who, { hostility: GKT.jealousHostility, like: GKT.jealousLike }); }
  return out;
}
