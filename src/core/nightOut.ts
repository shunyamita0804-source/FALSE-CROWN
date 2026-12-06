/**
 * 夜に館内を歩いて回る（夜の抜け出しの作り直し。本人の依頼 2026-12-03「対応する人とか友好度で変わるもの、イベントのそれぞれのゴール」）。
 *
 * - 消灯後、生活棟の廊下からリビングへ出る。リビングは見回りロボットが回る（core/sneak.ts）。リビングの下の 3 部屋（談話室・遊戯室・玄関ホール）には
 *   ロボットは入らない。部屋の中は安全で、行き帰りにリビングを横切るところが勝負。
 * - その夜に起きている人を、日で決まる乱数で決める（nightPlan）。毎晩 2 か所に明かりがつき、その人に会うのがその夜のゴール。
 *   冷蔵庫（夜食）は毎晩ある小さなゴールで、先客がいる夜もある。書斎は、同盟を組んでいる 2 人が話している夜だけ、入口で聞き取るのがゴール。
 * - 会えるのは生活棟にいる人だけ（棟は完全に分かれている。2026-12-01 本人の決定）。誘って一緒に来た人は、その夜は部屋にいない。
 * - 友好度で 3 段に変わる（nightTier）：40 未満は追い返される、40〜69 は少し話せて好物か夜食、70 以上は打ち明け話で翌日使える話
 *   （その人が入っている同盟か、その人がいちばん警戒している相手）。異性の時だけ、ロザリーとココは hi の最後に色っぽい一言（romance）。
 * - 書斎の密談：2 人のどちらかと友好度 70 以上なら、聞き終えた後に出てきて確かな形で教えてくれる（spy）。入口でなく中へ入ると、2 人は話をやめる。
 * 主人公への補正は無い。誰が起きているかは日で決まる派生乱数だけ。台詞は data/night_out.json、画面と流れは app/lifeLate.ts。
 */
import nightJson from '../data/night_out.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { Rng } from './rng';
import { friendOf, FRIEND } from './friendship';
import { addInfo, learn, shortName, markTell } from './state';
import { t } from '../i18n/i18n';
import { alliances, allianceOf } from './bonds';
import { learnTaste, lifeFriend, lifeOf, LIFE, personOf, type ItemId } from './life';
import type { GameState } from './types';
import type { Dir } from './types';

export const NIGHT = {
  /** 明かりのつく部屋の数（書斎の密談も 1 つと数える） */
  lit: 2,
  /** 冷蔵庫に先客がいる確率 */
  fridgeChance: 0.4,
  /** 友好度の段（20・50。距離感の段 FRIEND.tier と同じ境目、2026-12-06） */
  mid: FRIEND.tier.known,
  hi: FRIEND.tier.open,
  /** 会って話した時の友好度（lo・mid・hi）。夜に 2 人で話す出来事として数える（1 晩 1 人 1 回） */
  gain: [1, 3, 4] as const,
  /** 密談を聞かれた相手が出てきて話してくれた時の友好度 */
  spyGain: 2,
  /** 書斎の入口で立ち止まって聞き取るのにかかる時間（ミリ秒） */
  listenMs: 2500,
  /** 聞き取った同盟の確かさ（入口で聞いただけ）、本人から聞いた確かさ */
  listenConf: 0.7,
  trustConf: 0.9,
  /** 夜型の人（data/life.json の night.owl）が起きている重み */
  owl: 2,
} as const;

/** 明かりのつく部屋（リビングの下の開口部の先。ロボットは入らない） */
export const NIGHT_ROOMS = ['talk_room', 'game_room', 'entrance_side'] as const;
export type NightRoom = (typeof NIGHT_ROOMS)[number];
/** その夜のゴールの場所。fridge と study はリビングの中（ロボットのいる所） */
export type NightPlace = 'fridge' | 'study' | NightRoom;

type L = [string, string];
interface NightPerson { place: 'fridge' | NightRoom; lo: L[]; mid: L[]; hi: L[]; romance?: L; spy: L; toll?: boolean }
const DATA = nightJson as unknown as { people: Partial<Record<NpcId, NightPerson>> };

export const nightPerson = (npc: NpcId): NightPerson | undefined => DATA.people[npc];
/** その場所で会える人（data/night_out.json の place） */
export const nightCast = (place: 'fridge' | NightRoom): NpcId[] => (Object.keys(DATA.people) as NpcId[]).filter((n) => DATA.people[n]!.place === place);

/** 人の置き場所。席に座らせる部屋は席の id（表の順に空いている席）、立たせる所はマスと向き */
export const NIGHT_SPOT: Record<'fridge' | NightRoom | 'study', { seats?: string[]; tile?: { x: number; y: number }; dir?: Dir }> = {
  // 冷蔵庫の右端の前（冷蔵庫の扉の前のマス 26〜27 は、主人公が夜食を取る所として空けておく）
  fridge: { tile: { x: 28, y: 6 }, dir: 'up' },
  talk_room: { seats: ['talk_L1', 'talk_R2', 'talk_L2', 'talk_R1'] },
  game_room: { seats: ['GL1', 'GR1', 'GL2', 'GR2'] },
  // 正面玄関の表示板（左のくぼみ）の前に立って、見上げている
  entrance_side: { tile: { x: 3, y: 8 }, dir: 'up' },
  study: { seats: ['reading_1', 'reading_2'] },
};

export interface NightPlan {
  /** 明かりのついた部屋と、そこにいる人 */
  rooms: Partial<Record<NightRoom, NpcId>>;
  /** 冷蔵庫の先客 */
  fridge?: NpcId;
  /** 書斎で話している同盟の 2 人（主人公が知らない同盟だけ） */
  study?: { pair: [NpcId, NpcId]; infoId: string };
  /** 会って話した人（1 晩 1 人 1 回） */
  met: NpcId[];
  /** 書斎の入口で聞き取った時間（ミリ秒） */
  listen: number;
}

/** 生活棟で夜を過ごしている人（生きていて、監獄棟でない） */
const awake = (s: GameState, n: NpcId): boolean => !!s.actors[n]?.alive && s.actors[n].house !== 'prison';
const owl = (n: NpcId): boolean => !!(personOf(n) as { night?: { owl?: boolean } } | undefined)?.night?.owl;

/** 書斎で話していそうな同盟（2 人とも生活棟にいて、主人公が入っていなくて、主人公がまだ知らない） */
function studyPair(s: GameState, skip: Set<NpcId>): NightPlan['study'] {
  for (const a of alliances(s)) {
    if (a.endedDay !== undefined || !a.infoId || a.members.includes('hero') || s.actors.hero.knows[a.infoId]) continue;
    const ms = a.members.filter((m): m is NpcId => m !== 'hero' && awake(s, m as NpcId) && !skip.has(m as NpcId));
    if (ms.length >= 2) return { pair: [ms[0], ms[1]], infoId: a.infoId };
  }
  return undefined;
}

/**
 * その夜に起きている人と場所を決める（抜け出しを始めた時に 1 回。一緒に来た人は入れない）。
 * 明かりは NIGHT.lit か所（候補が足りなければ少なく）。誰が起きているかは日で決まる。
 */
export function nightPlan(s: GameState, buddy: NpcId | null): NightPlan {
  const rng = Rng.derive(s.seed, `nightPlan:${s.day}`);
  const used = new Set<NpcId>(buddy ? [buddy] : []);
  const plan: NightPlan = { rooms: {}, met: [], listen: 0 };
  const free = (place: 'fridge' | NightRoom) => nightCast(place).filter((n) => awake(s, n) && !used.has(n));
  const study = studyPair(s, used);
  const places: (NightRoom | 'study')[] = [...NIGHT_ROOMS.filter((r) => free(r).length), ...(study ? ['study' as const] : [])];
  rng.shuffle(places);
  for (const p of places.slice(0, NIGHT.lit)) {
    if (p === 'study') { plan.study = study; study!.pair.forEach((n) => used.add(n)); continue; }
    const who = free(p).filter((n) => !used.has(n));
    if (!who.length) continue;
    const n = rng.weighted(who, (x) => (owl(x) ? NIGHT.owl : 1));
    plan.rooms[p] = n;
    used.add(n);
  }
  if (rng.chance(NIGHT.fridgeChance)) {
    const who = free('fridge');
    if (who.length) plan.fridge = rng.weighted(who, (x) => (owl(x) ? NIGHT.owl : 1));
  }
  return plan;
}

/** 起きている人の全員（置く・戻す・動かさないため） */
export function nightPeople(plan: NightPlan | undefined): NpcId[] {
  if (!plan) return [];
  return [...Object.values(plan.rooms), ...(plan.fridge ? [plan.fridge] : []), ...(plan.study?.pair ?? [])] as NpcId[];
}

/** その人がいる場所 */
export function placeOf(plan: NightPlan | undefined, npc: NpcId): NightPlace | null {
  if (!plan) return null;
  for (const r of NIGHT_ROOMS) if (plan.rooms[r] === npc) return r;
  if (plan.fridge === npc) return 'fridge';
  if (plan.study?.pair.includes(npc)) return 'study';
  return null;
}

/** 友好度の段（0：40 未満、1：40〜69、2：70 以上） */
export const nightTier = (s: GameState, npc: NpcId): 0 | 1 | 2 => {
  const f = friendOf(s, npc);
  return f >= NIGHT.hi ? 2 : f >= NIGHT.mid ? 1 : 0;
};

/** 打ち明け話の中身：その人が入っている、主人公の知らない同盟か、いちばん警戒している相手 */
export type NightGift =
  | { kind: 'ally'; info: string }
  | { kind: 'wary'; other: NpcId; info: string }
  | { kind: 'taste'; item: ItemId }
  | { kind: 'item'; item: ItemId }
  | { kind: 'full' }
  | { kind: 'toll'; item: ItemId | null }
  | { kind: 'none' };

export interface NightMeet { npc: NpcId; tier: 0 | 1 | 2; lines: L[]; gift: NightGift; moved: number }

const SNACKS: ItemId[] = ['chocolate', 'pudding', 'chips', 'coffee', 'dorayaki'];

/** その人がいちばん警戒している、生きている相手（主人公のほか。警戒・敵意が高く、信頼が低い人） */
function waryOf(s: GameState, npc: NpcId): NpcId | null {
  const rel = s.actors[npc].rel;
  let best: NpcId | null = null, bv = -Infinity;
  for (const [id, a] of Object.entries(s.actors)) {
    if (id === 'hero' || id === npc || !a.alive) continue;
    const r = rel[id as CharId];
    if (!r) continue;
    const v = r.wary + r.hostility - r.trust * 0.5 + r.threat * 0.3 - r.like * 0.2;
    if (v > bv) { bv = v; best = id as NpcId; }
  }
  return best;
}

/** 70 以上の打ち明け話で教えてくれること */
function confide(s: GameState, npc: NpcId): NightGift {
  // 自分の入っている同盟（主人公が入っていなくて、まだ知らない）を打ち明ける
  const a = allianceOf(s, npc);
  if (a?.infoId && !a.members.includes('hero') && !s.actors.hero.knows[a.infoId]) {
    learn(s, 'hero', a.infoId, npc, NIGHT.trustConf);
    markTell(s, npc, 'hero', a.infoId, { secret: true });
    return { kind: 'ally', info: s.infos[a.infoId]?.text ?? '' };
  }
  const other = waryOf(s, npc);
  if (other) {
    const key = `nightWary:${npc}:${other}`;
    const id = typeof s.flags[key] === 'string' ? (s.flags[key] as string) : null;
    const info = id && s.infos[id] ? s.infos[id] : addInfo(s, { kind: 'rumor', text: t('night.waryInfo', { day: s.day, name: shortName(s, npc), other: shortName(s, other) }), truth: true, about: [npc, other], source: npc, value: 1, tags: ['wary', 'night'] });
    s.flags[key] = info.id;
    learn(s, 'hero', info.id, npc, NIGHT.trustConf);
    markTell(s, npc, 'hero', info.id, { secret: true });
    return { kind: 'wary', other, info: info.text };
  }
  return mild(s, npc, 'talk_room');
}

/** 40〜69 で分けてくれる物：冷蔵庫の前なら夜食、ほかの所なら好物（知らなければ） */
function mild(s: GameState, npc: NpcId, place: NightPlace): NightGift {
  const l = lifeOf(s);
  const love = personOf(npc)?.love[0];
  if (place !== 'fridge' && love && l.known[npc]?.[love] !== 'love') { learnTaste(s, npc, love, 'love'); return { kind: 'taste', item: love }; }
  if (l.bag.length >= LIFE.bagMax) return { kind: 'full' };
  const item = Rng.derive(s.seed, `nightShare:${s.day}:${npc}`).pick(SNACKS);
  l.bag.push({ id: item, day: s.day });
  return { kind: 'item', item };
}

/** 口止めに夜食を取る（今夜取った物か、持ち物の最後の 1 つ） */
function toll(s: GameState): NightGift {
  const l = lifeOf(s);
  if (!l.bag.length) return { kind: 'toll', item: null };
  let i = -1;
  for (let k = l.bag.length - 1; k >= 0; k--) if (SNACKS.includes(l.bag[k].id)) { i = k; break; }
  if (i < 0) i = l.bag.length - 1;
  const [got] = l.bag.splice(i, 1);
  return { kind: 'toll', item: got.id };
}

/**
 * その人に会って話す（1 晩 1 人 1 回。2 回目は null）。台詞・もらえる物・友好度を決めて、状態に反映する。
 * romance は hi の最後に、主人公が異性の時だけ足す。
 */
export function meetAtNight(s: GameState, plan: NightPlan, npc: NpcId): NightMeet | null {
  const p = nightPerson(npc);
  const place = placeOf(plan, npc);
  if (!p || !place || place === 'study' || plan.met.includes(npc)) return null;
  plan.met.push(npc);
  const tier = nightTier(s, npc);
  const lines = [...(tier === 2 ? p.hi : tier === 1 ? p.mid : p.lo)];
  let gift: NightGift;
  if (tier === 2) {
    gift = confide(s, npc);
    if (p.romance && s.hero.gender !== NPC_BY_ID[npc]?.gender) lines.push(p.romance);
  } else if (tier === 1) gift = mild(s, npc, place);
  else gift = p.toll ? toll(s) : { kind: 'none' };
  const moved = lifeFriend(s, npc, NIGHT.gain[tier], `nightOut:${s.day}:${npc}`);
  return { npc, tier, lines, gift, moved };
}

export interface StudyOutcome {
  /** 聞き取れた同盟の文（中へ入った時は null） */
  info: string | null;
  /** 出てきて話してくれた人（2 人のどちらかと 70 以上の時） */
  trusted: NpcId | null;
  line: L | null;
}

/**
 * 書斎の密談の結末。heard は入口で聞き取れたか（false は中へ入って、話をやめられた）。
 * 2 人のどちらかと友好度 70 以上なら、その人が確かな形で教えてくれる（入口で聞いても、中へ入っても）。
 */
export function studyOutcome(s: GameState, plan: NightPlan, heard: boolean): StudyOutcome {
  const st = plan.study;
  if (!st) return { info: null, trusted: null, line: null };
  const trusted = [...st.pair].sort((a, b) => friendOf(s, b) - friendOf(s, a)).find((n) => nightTier(s, n) === 2) ?? null;
  let info: string | null = null;
  if (trusted) {
    learn(s, 'hero', st.infoId, trusted, NIGHT.trustConf);
    markTell(s, trusted, 'hero', st.infoId, { secret: true });
    lifeFriend(s, trusted, NIGHT.spyGain, `nightSpy:${s.day}:${trusted}`);
    info = s.infos[st.infoId]?.text ?? null;
  } else if (heard) {
    learn(s, 'hero', st.infoId, st.pair[0], NIGHT.listenConf);
    info = s.infos[st.infoId]?.text ?? null;
  }
  return { info, trusted, line: trusted ? nightPerson(trusted)?.spy ?? null : null };
}
