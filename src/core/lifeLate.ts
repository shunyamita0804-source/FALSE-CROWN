/**
 * 生活パートの第3弾（後半。本人の要望 2026-11-30：人数が減った後半も楽しめるように）。画面と流れは app/lifeLate.ts、台詞は data/life_late.json。
 * - 置き土産：脱落した人が、仲のよかった主人公に手紙を残す（友好度 40 以上）。70 以上なら大好きな品も残す。
 *   その人が知っていて主人公が知らない同盟があれば、手紙に書いてある（後半の同盟の読み合いの手がかり）。
 * - 空いた部屋：脱落の翌朝、脱落した人と仲のよかった人が一言つぶやく。
 * - 決勝前夜：最後の 2 人になった夜、相手と話す。握手を求めるか、「明日は手加減しない」と言うか。
 * - 夜の抜け出し：消灯後、暗いリビングを歩いて、壁の固定カメラに映らないように行き先へ行く（core/sneak.ts）。
 *   夜に起きている人と会う話は core/nightOut.ts。ここは、ついて来る人と、冷蔵庫の夜食と、見つかった時の罰（メダル 1 枚）。
 * 主人公への補正は無い。乱数は日で決まる派生乱数だけ。
 */
import { noteOutcome } from './afterEvents';
import lateJson from '../data/life_late.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { Rng } from './rng';
import { friendOf, addRespect } from './friendship';
import { addInfo, aliveIds, learn, shortName, transfer } from './state';
import { t } from '../i18n/i18n';
import { lifeFriend, lifeOf, LIFE, personOf, type ItemId } from './life';
import type { GameState } from './types';

export const LATE = {
  /** 置き土産の手紙を残す友好度、品も残す友好度 */
  letterMin: 50,
  letterItem: 80,
  /** 決勝前夜：相手の話が変わる友好度、握手・宣言の分 */
  eveHi: 60,
  eveShake: 4,
  eveRival: 4,
  /** 夜の抜け出し：見つかった時の罰（メダル）、ついて来てくれる友好度、ついて来た人との友好度 */
  sneakFine: 1,
  sneakBuddyMin: 40,
  sneakBuddy: 4,
  /** 向こうから誘いに来る：友好度、その夜に来る確率（2 日目から） */
  callMin: 55,
  callChance: 0.3,
  /** 空いた部屋のつぶやき：脱落した人への好意がこれ以上の人 */
  missLike: 15,
} as const;

type Pair = { lo: string; hi: string };
interface LatePerson { letter: Pair; miss: string; eve: Pair & { shake: string; rival: string } }
/** act：1 回だけカメラを止める。safe：カメラの届く範囲が見える。slow：首振りが遅くなる（どれも、その時の台詞） */
interface SneakBuddy { invite: string; refuse: string; act?: string; safe?: string; slow?: string; end: string; call?: string }
const DATA = lateJson as unknown as { people: Partial<Record<NpcId, LatePerson>>; sneak: Partial<Record<NpcId, SneakBuddy>> };

export const latePerson = (npc: NpcId): LatePerson | undefined => DATA.people[npc];
export const sneakBuddyLines = (npc: NpcId): SneakBuddy | undefined => DATA.sneak[npc];
/** 夜の抜け出しに誘える人（個室で誘う。2026-12-03 本人「個室で誘ってからがスタート」） */
export const SNEAK_BUDDIES = Object.keys(DATA.sneak) as NpcId[];

// ---------------- 置き土産 ----------------

export interface Farewell { npc: NpcId; text: string; item: ItemId | null; allianceInfo: string | null }

/** 脱落した人の置き土産（主人公との友好度 40 以上の時だけ）。品を袋に入れ、知っていた同盟を主人公に伝える */
export function leaveFarewell(s: GameState, out: CharId): Farewell | null {
  if (out === 'hero' || !s.actors.hero.alive) return null;
  const npc = out as NpcId;
  const p = latePerson(npc);
  const f = friendOf(s, npc);
  if (!p || f < LATE.letterMin) return null;
  const l = lifeOf(s);
  const key = `farewell:${npc}`;
  if (s.flags[key]) return null;
  s.flags[key] = true;
  const hi = f >= LATE.letterItem;
  // 大好きな品（持てる数に空きがあれば）
  let item: ItemId | null = null;
  const love = personOf(npc)?.love[0];
  if (hi && love && l.bag.length < LIFE.bagMax) {
    l.bag.push({ id: love, day: s.day });
    item = love;
  }
  // その人が脱落の時点で知っていて、主人公がまだ知らない同盟（2026-12-01 本人の依頼：本人が知っていた内容だけ。
  // 書いた日と本人の確かさを添え、今も続いているかは分からない書き方にする。今の同盟を確実に暴く情報にしない）
  let allianceInfo: string | null = null;
  const known = Object.entries(s.actors[npc].knows)
    .map(([id, k]) => ({ id, k, info: s.infos[id] }))
    .filter((x) => x.info && x.info.tags.includes('alliance') && !s.actors.hero.knows[x.id] && x.info.text && !x.info.about.includes('hero') && !x.info.about.includes(npc)
      // もう館にいない人どうしの同盟は書かない（決勝前夜の手紙に、先に脱落した2人の同盟が書いてあった。12-25 通し）
      && x.info.about.every((id) => s.actors[id]?.alive))
    .sort((a, b) => b.k.day - a.k.day)[0];
  if (known) {
    const sure = known.k.conf >= 0.8 && known.k.from === 'self';
    // 手紙の写し（書いた時点・本人の確かさつき）を手帳の情報に残す。主人公の確かさは、手紙の確かさより低い
    const letter = addInfo(s, { kind: 'rumor', text: t(sure ? 'late.letterAllySure' : 'late.letterAllyGuess', { day: s.day, name: shortName(s, npc), info: known.info.text }), truth: known.info.truth, about: known.info.about, source: npc, value: 1, tags: ['alliance', 'letter'] });
    learn(s, 'hero', letter.id, npc, Math.min(0.6, known.k.conf * 0.7));
    allianceInfo = letter.text;
  }
  return { npc, text: hi ? p.letter.hi : p.letter.lo, item, allianceInfo };
}

// ---------------- 空いた部屋 ----------------

/** 脱落の翌朝につぶやく人（脱落した人への好意がいちばん高い、生きている NPC）。いなければ null */
export function missOf(s: GameState): { who: NpcId; gone: NpcId; text: string } | null {
  const gone = Object.values(s.actors).find((a) => !a.alive && a.eliminatedDay === s.day - 1)?.id as NpcId | undefined;
  if (!gone || gone === ('hero' as never)) return null;
  const key = `miss:${s.day}`;
  if (s.flags[key]) return null;
  let best: NpcId | null = null;
  let bestV: number = LATE.missLike;
  for (const id of aliveIds(s)) {
    // 同じ棟の人だけ（違う棟の人のつぶやきは、主人公には聞こえない。2026-12-18）
    if (id === 'hero' || s.actors[id].house !== s.actors.hero.house) continue;
    // この一言は1人1つなので、大会を通して1回まで（リチャードが2日続けて「席が一つ空くと、場の値段が変わる」。12-25 通し）
    if (s.flags[`missBy:${id}`]) continue;
    const v = s.actors[id].rel[gone]?.like ?? 0;
    if (v >= bestV) { best = id as NpcId; bestV = v; }
  }
  if (!best) return null;
  const p = latePerson(best);
  if (!p) return null;
  // 主人公と2人だけの朝に「みんな」とは言わない（12-25 通し）
  if (/みんな/.test(p.miss) && aliveIds(s).length <= 2) return null;
  // 奈落棟の寝台の前で「お部屋、もう電気がつかない」「食卓のお皿」とは言わない（12-25 通し）
  if (/部屋|食卓/.test(p.miss) && s.actors.hero.house === 'prison') return null;
  s.flags[key] = true;
  s.flags[`missBy:${best}`] = true;
  return { who: best, gone, text: p.miss };
}

// ---------------- 決勝前夜 ----------------

/** 決勝前夜の相手（最後の 2 人の、主人公でない方）。決勝の前の夜で、主人公が残っている時だけ */
export function eveRival(s: GameState, finalDay: number): NpcId | null {
  if (s.day !== finalDay - 1 || !s.actors.hero.alive) return null;
  const rest = aliveIds(s).filter((x) => x !== 'hero');
  if (rest.length !== 1 || s.flags[`eve:${s.day}`]) return null;
  return rest[0] as NpcId;
}

/** 決勝前夜の話の結果（握手 → 友好度、宣言 → 尊敬） */
export function finishEve(s: GameState, npc: NpcId, pick: 'shake' | 'rival'): void {
  s.flags[`eve:${s.day}`] = true;
  if (pick === 'shake') lifeFriend(s, npc, LATE.eveShake, `eve:${npc}`);
  else addRespect(s, npc, LATE.eveRival, `eve:${npc}`);
}

// ---------------- 夜の抜け出し ----------------

/** ついて来てくれるか（生活棟にいて、友好度 40 以上） */
export function buddyOk(s: GameState, npc: NpcId): boolean {
  const a = s.actors[npc];
  return !!a?.alive && a.house !== 'prison' && friendOf(s, npc) >= LATE.sneakBuddyMin;
}

/** 誘える候補（生活棟に残っている人だけ） */
export const sneakCandidates = (s: GameState): NpcId[] => SNEAK_BUDDIES.filter((n) => s.actors[n]?.alive && s.actors[n].house !== 'prison');

/** 見つかった時の罰（メダル。持っている分まで） */
export function sneakFine(s: GameState): number {
  const fine = Math.min(LATE.sneakFine, s.actors.hero.pieces);
  if (fine) transfer(s, 'hero', 'host', fine, '消灯後の外出');
  return fine;
}

/** 一緒に来た人との友好度（1 晩に 1 回） */
export function sneakWith(s: GameState, buddy: NpcId): void {
  noteOutcome(s, buddy, 'sneak', 'sneak');
  lifeFriend(s, buddy, LATE.sneakBuddy, `sneak:${s.day}:${buddy}`);
}

/** 冷蔵庫の夜食（1 日の数には数えない。持てる数に空きがあれば。core/sneak.ts が冷蔵庫に着いた時に呼ぶ） */
export function fridgeSnack(s: GameState): ItemId | null {
  const l = lifeOf(s);
  const pick = Rng.derive(s.seed, `sneakFind:${s.day}:living`).pick(['chocolate', 'pudding', 'chips', 'coffee', 'dorayaki'] as ItemId[]);
  if (l.bag.length >= LIFE.bagMax) return null;
  l.bag.push({ id: pick, day: s.day });
  return pick;
}

/**
 * その夜、向こうから主人公の個室へ抜け出しに誘いに来る人（いたずら好きな人だけ。call の台詞がある人）。
 * 2 日目から、生活棟の個室で寝起きしている時、日で決まる確率で 1 人。友好度 LATE.callMin 以上。来なければ null
 */
export function sneakCaller(s: GameState): NpcId | null {
  if (!sneakAllowed(s) || s.flags[`sneakCall:${s.day}`]) return null;
  const rng = Rng.derive(s.seed, `sneakCall:${s.day}`);
  if (!rng.chance(LATE.callChance)) return null;
  const who = SNEAK_BUDDIES.filter((n) => DATA.sneak[n]?.call && s.actors[n]?.alive && s.actors[n].house !== 'prison' && friendOf(s, n) >= LATE.callMin);
  return who.length ? rng.pick(who) : null;
}

/** その晩、抜け出せるか（生活棟の個室で寝起きしていて、まだ夜の訪問も抜け出しもしていない。2 日目から） */
export function sneakAllowed(s: GameState): boolean {
  return s.phase === 'curfew' && s.day >= 2 && lifeOf(s).nightDay !== s.day && !s.flags[`sneak:${s.day}`] && s.sneak?.day !== s.day;
}

export const npcGender = (id: CharId) => NPC_BY_ID[id as NpcId]?.gender;
