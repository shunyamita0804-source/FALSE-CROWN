/**
 * 生活パートの第3弾（後半。本人の要望 2026-11-30：人数が減った後半も楽しめるように）。画面と流れは app/lifeLate.ts、台詞は data/life_late.json。
 * - 置き土産：脱落した人が、仲のよかった主人公に手紙を残す（友好度 40 以上）。70 以上なら大好きな品も残す。
 *   その人が知っていて主人公が知らない同盟があれば、手紙に書いてある（後半の同盟の読み合いの手がかり）。
 * - 空いた部屋：脱落の翌朝、脱落した人と仲のよかった人が一言つぶやく。
 * - 決勝前夜：最後の 2 人になった夜、相手と話す。握手を求めるか、「明日は手加減しない」と言うか。
 * - 夜の抜け出し：消灯後、廊下の先へこっそり抜け出す。見回りは毎晩 1 か所（日で決まる）。見つかるとピース 1 枚の罰。
 *   ロザリーは演技の稽古として、クロエは心理への興味でついて来る（友好度 40 以上）。
 * 主人公への補正は無い。乱数は日で決まる派生乱数だけ。
 */
import lateJson from '../data/life_late.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { Rng } from './rng';
import { friendOf, addRespect } from './friendship';
import { addInfo, aliveIds, learn, shortName, transfer } from './state';
import { t } from '../i18n/i18n';
import { alliances } from './bonds';
import { learnTaste, lifeFriend, lifeOf, LIFE, personOf, type ItemId } from './life';
import type { GameState } from './types';

export const LATE = {
  /** 置き土産の手紙を残す友好度、品も残す友好度 */
  letterMin: 40,
  letterItem: 70,
  /** 決勝前夜：相手の話が変わる友好度、握手・宣言の分 */
  eveHi: 60,
  eveShake: 4,
  eveRival: 4,
  /** 夜の抜け出し：見つかった時の罰（ピース）、ついて来てくれる友好度、ついて来た人との友好度 */
  sneakFine: 1,
  sneakBuddyMin: 40,
  sneakBuddy: 4,
  /** 空いた部屋のつぶやき：脱落した人への好意がこれ以上の人 */
  missLike: 15,
} as const;

type Pair = { lo: string; hi: string };
interface LatePerson { letter: Pair; miss: string; eve: Pair & { shake: string; rival: string } }
interface SneakBuddy { invite: string; refuse: string; act?: string; safe?: string; end: string }
const DATA = lateJson as unknown as { people: Partial<Record<NpcId, LatePerson>>; sneak: Partial<Record<NpcId, SneakBuddy>> };

export const latePerson = (npc: NpcId): LatePerson | undefined => DATA.people[npc];
export const sneakBuddyLines = (npc: NpcId): SneakBuddy | undefined => DATA.sneak[npc];
/** 夜の抜け出しについて来る候補（ロザリー、クロエ） */
export const SNEAK_BUDDIES = Object.keys(DATA.sneak) as NpcId[];
/** 抜け出す先 */
export const SNEAK_PLACES = ['living', 'study', 'stairs'] as const;
export type SneakPlace = (typeof SNEAK_PLACES)[number];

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
    .filter((x) => x.info && x.info.tags.includes('alliance') && !s.actors.hero.knows[x.id] && x.info.text && !x.info.about.includes('hero') && !x.info.about.includes(npc))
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
    if (id === 'hero') continue;
    const v = s.actors[id].rel[gone]?.like ?? 0;
    if (v >= bestV) { best = id as NpcId; bestV = v; }
  }
  if (!best) return null;
  const p = latePerson(best);
  if (!p) return null;
  s.flags[key] = true;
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

/** その晩、見回りがいる場所（日で決まる） */
export function patrolAt(s: GameState): SneakPlace {
  return Rng.derive(s.seed, `patrol:${s.day}`).pick([...SNEAK_PLACES]);
}

/** ついて来てくれるか（生活棟にいて、友好度 40 以上） */
export function buddyOk(s: GameState, npc: NpcId): boolean {
  const a = s.actors[npc];
  return !!a?.alive && a.house !== 'prison' && friendOf(s, npc) >= LATE.sneakBuddyMin;
}

/** 誘える候補（生活棟に残っている人だけ） */
export const sneakCandidates = (s: GameState): NpcId[] => SNEAK_BUDDIES.filter((n) => s.actors[n]?.alive && s.actors[n].house !== 'prison');

/** クロエが教えてくれる「見回りが来ない場所」（見回りの場所以外の 1 つ。日で決まる） */
export function safePlace(s: GameState): SneakPlace {
  const p = patrolAt(s);
  return Rng.derive(s.seed, `safe:${s.day}`).pick(SNEAK_PLACES.filter((x) => x !== p));
}

export interface SneakResult {
  caught: boolean;
  /** 見つかったが、ロザリーの演技で見逃してもらった */
  saved: boolean;
  fine: number;
  /** 見つけた物：夜食の品、知った同盟、知った好物（人と品） */
  item?: ItemId;
  allianceInfo?: string;
  taste?: { npc: NpcId; item: ItemId };
}

/** 抜け出した結果（1 晩に 1 回。抜け出した晩は夜の訪問もできない） */
export function sneakOut(s: GameState, place: SneakPlace, buddy: NpcId | null): SneakResult {
  const l = lifeOf(s);
  l.nightDay = s.day;
  s.flags[`sneak:${s.day}`] = true;
  if (buddy) lifeFriend(s, buddy, LATE.sneakBuddy, `sneak:${s.day}:${buddy}`);
  if (patrolAt(s) === place) {
    // 見回りを言いくるめられる人（台詞 act がある人：ロザリーの演技、マルタの交渉、ノーラの取材）。前はロザリーだけで、2 人の台詞が出なかった
    const saved = !!buddy && !!DATA.sneak[buddy]?.act;
    const fine = saved ? 0 : Math.min(LATE.sneakFine, s.actors.hero.pieces);
    if (fine) transfer(s, 'hero', 'host', fine, '消灯後の外出');
    return { caught: true, saved, fine };
  }
  const rng = Rng.derive(s.seed, `sneakFind:${s.day}:${place}`);
  if (place === 'living') {
    // 冷蔵庫の夜食（1 日の数には数えない。持てる数に空きがあれば）
    const pick = rng.pick(['chocolate', 'pudding', 'chips', 'coffee', 'dorayaki'] as ItemId[]);
    if (l.bag.length < LIFE.bagMax) { l.bag.push({ id: pick, day: s.day }); return { caught: false, saved: false, fine: 0, item: pick }; }
    return { caught: false, saved: false, fine: 0 };
  }
  if (place === 'study') {
    // 書斎の暗がりで、話し声を聞く：主人公がまだ知らない同盟
    const a = alliances(s).find((x) => x.endedDay === undefined && x.infoId && !x.members.includes('hero') && !s.actors.hero.knows[x.infoId] && x.members.every((m) => s.actors[m]?.alive));
    if (a?.infoId) { learn(s, 'hero', a.infoId, a.members[0], 0.7); return { caught: false, saved: false, fine: 0, allianceInfo: s.infos[a.infoId]?.text }; }
    return { caught: false, saved: false, fine: 0 };
  }
  // 階段の下：誰かのひとりごとで、好物を知る（まだ知らない人の大好きな品）
  const who = aliveIds(s).filter((x): x is NpcId => x !== 'hero' && !!personOf(x as NpcId)?.love[0] && l.known[x as NpcId]?.[personOf(x as NpcId)!.love[0]] !== 'love');
  if (who.length) {
    const npc = rng.pick(who);
    const item = personOf(npc)!.love[0];
    learnTaste(s, npc, item, 'love');
    return { caught: false, saved: false, fine: 0, taste: { npc, item } };
  }
  return { caught: false, saved: false, fine: 0 };
}

/** その晩、抜け出せるか（生活棟の個室で寝起きしていて、まだ夜の訪問も抜け出しもしていない。2 日目から） */
export function sneakAllowed(s: GameState): boolean {
  return s.phase === 'curfew' && s.day >= 2 && lifeOf(s).nightDay !== s.day && !s.flags[`sneak:${s.day}`];
}

export const npcGender = (id: CharId) => NPC_BY_ID[id as NpcId]?.gender;
