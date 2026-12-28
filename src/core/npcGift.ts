/**
 * NPC からの贈り物（2026-12-28 本人「NPC も取って、気になる人とか感謝のお礼であげるように」「NPC は主人公にも渡す」）。
 *
 * - 買い物：気になる人・礼をしたい相手がいる NPC は、冷蔵庫・ワゴン（生活棟）、看守の窓口（奈落棟）まで歩いて行き、
 *   主人公と同じ在庫から、同じ値段で買う。渡すまで持っていられるのは、主人公と同じ LIFE.bagMax まで（本人「平等に2つ」）。
 * - NPC どうし：会った時に渡す。両方の頭の上に同じ印（GIFT_MARK）が出るので、どちらが渡したかは見た目では分からない。
 * - 主人公へ：「ちょっといい？」の話しかけの枠で渡す（来る回数は増えない）。袋には入らず、その場で受け取る。友好度は +1（本人）。
 * - 主人公への補正は無い。主人公も NPC も、関係・協力の記録から同じように相手の候補になる。
 * 台詞は data/npc_gift.json。画面の流れは app/npcGift.ts、歩く・渡すの動きは npc/brain.ts。
 */
import giftJson from '../data/npc_gift.json';
import { NPC_BY_ID, twinOf, type CharId, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { afterOf } from './aftermath';
import { CLOCK, clockMinutes } from './clock';
import { partnersOf } from './dating';
import { addFriend, friendOf, isTrueAlly, respectOf } from './friendship';
import { LIFE, fridgeOf, itemDef, itemName, lifeOf, personOf, shopOf, tasteOf, type ItemId, type NpcBagItem, type Taste } from './life';
import { isLover, npcPartnerOf } from './lover';
import { Rng } from './rng';
import { adjustRel, aliveIds, allied, rel, transfer } from './state';
import type { GameState } from './types';

export type GiftWhy = 'thanks' | 'won' | 'respect' | 'fond';
type LineT = [string, string];
type Feel = 'hand' | 'choco' | 'cold' | 'warm';
type GiftLines = Record<GiftWhy, LineT> & Record<Feel, string>;
const DATA = giftJson as unknown as { people: Partial<Record<NpcId, GiftLines>> };

/** 贈り物を渡した時、両方の頭の上に出る印 */
export const GIFT_MARK = '🎁';

/** 調整値（仮の値） */
export const NPC_GIFT = {
  /** 1 日に買い物を思い立つ回数の上限 */
  errands: 2,
  /** 思い立つ確率：基本・情の深さ・欲の強さ・礼をしたい相手がいる時。2 回目は半分 */
  chance: { base: 0.35, warmth: 0.4, greed: 0.15, owe: 0.25, second: 0.6 },
  /** 買った後に手元へ残すメダル（欲の強い人は 1 枚多く） */
  reserve: 2,
  /** 同じ相手に次に渡すまでの日数 */
  gapDays: 2,
  heroGapDays: 2,
  /** 主人公が 1 日に受け取る数（館全体で。毎日いくつももらうと、うれしさが薄れる） */
  heroPerDay: 1,
  /** 渡せないまま持っている日数。過ぎたら自分で使う */
  keepDays: 2,
  /** 主人公への気持ちの目安 */
  heroFriend: 25,
  heroRespect: 35,
  /** NPC どうしの「気になる」目安（見えない好感） */
  like: 10,
  /** 相手の好みを選べる確率（ふつう・とても近い相手） */
  knows: { any: 0.35, close: 0.75 },
  /** もらった NPC の好感の動き（ワゴンの特別な品は special を足す） */
  rel: { love: 5, like: 3, normal: 2, dislike: -2, special: 2 } as Record<Taste | 'special', number>,
  /** 主人公に渡した人の友好度（2026-12-28 本人「+1 くらい」） */
  heroFriendGain: 1,
} as const;

/** 特に気にしている相手（人柄の決まり。ワットはココ） */
const SWEET_ON: Partial<Record<NpcId, NpcId>> = { npc_24_watt: 'npc_03_kurose' };
/** 酒を買わない・渡されない人（19 歳） */
const MINOR = new Set<CharId>(['npc_09_asahina']);

export const npcBag = (s: GameState, npc: NpcId): NpcBagItem[] => {
  const all = (lifeOf(s).npcBag ??= {});
  return (all[npc] ??= []);
};
const wing = (s: GameState, id: CharId) => (s.actors[id]?.house === 'prison' ? 'prison' : 'living');
const gaveKey = (from: CharId, to: CharId) => `gift:${from}:${to}`;
const recent = (s: GameState, from: CharId, to: CharId) => s.day - Number(s.flags[gaveKey(from, to)] ?? -99) < (to === 'hero' ? NPC_GIFT.heroGapDays : NPC_GIFT.gapDays);

/** 主人公に渡す理由（無ければ null）。組んで残れた・助けられた事が、ふだんの気持ちより先 */
export function heroWhy(s: GameState, npc: NpcId): GiftWhy | null {
  const r = rel(s, npc, 'hero');
  if (r.hostility >= 30 || Number(s.flags[`distance:${npc}`] ?? -9) >= s.day) return null;
  const A = afterOf(s);
  const near = A.haps.filter((h) => h.day >= s.day - 1);
  if (near.some((h) => h.kind === 'broke' && h.a === 'hero' && h.b === npc)) return null;
  if (near.some((h) => h.kind === 'rescued' && h.a === 'hero' && h.b === npc)) return 'thanks';
  const mate = near.find((h) => h.kind === 'mates' && h.a === npc && h.b === 'hero');
  if (mate) return mate.how === 'thanks' ? 'thanks' : 'won';
  if (isLover(s, npc) || isTrueAlly(s, npc)) return 'fond';
  const f = friendOf(s, npc) / NPC_GIFT.heroFriend, p = respectOf(s, npc) / NPC_GIFT.heroRespect;
  if (Math.max(f, p) < 1) return null;
  return f >= p ? 'fond' : 'respect';
}

/** NPC どうしで、渡したい気持ちの強さ（0＝渡さない）。owe＝礼をしたい出来事がある、close＝とても近い相手 */
function npcWish(s: GameState, npc: NpcId, to: NpcId): { w: number; owe: boolean; close: boolean } {
  const r = rel(s, npc, to);
  const no = { w: 0, owe: false, close: false };
  if (r.hostility >= 30) return no;
  const A = afterOf(s);
  const pair = (x: { a: CharId; b: CharId }) => (x.a === npc && x.b === to) || (x.a === to && x.b === npc);
  if (A.haps.some((h) => h.day >= s.day - 1 && h.kind === 'broke' && h.a === to && h.b === npc)) return no;
  const owe = A.coop.some((c) => c.day >= s.day - 1 && c.kind === 'kept' && pair(c)) || A.haps.some((h) => h.day >= s.day - 1 && h.kind === 'rescued' && h.a === to && h.b === npc);
  const close = npcPartnerOf(s, npc) === to || partnersOf(s, npc).includes(to) || SWEET_ON[npc] === to || twinOf(npc) === to;
  let w = (close ? 5 : 0) + (owe ? 4 : 0);
  if (r.like >= NPC_GIFT.like) w += r.like / 15;
  if (w && allied(s, npc, to)) w += 1;
  return { w, owe, close };
}

function wishes(s: GameState, npc: NpcId): { to: CharId; w: number; owe: boolean; close: boolean }[] {
  const out: { to: CharId; w: number; owe: boolean; close: boolean }[] = [];
  const held = npcBag(s, npc).map((b) => b.to);
  for (const o of aliveIds(s)) {
    if (o === npc || wing(s, o) !== wing(s, npc) || held.includes(o) || recent(s, npc, o)) continue;
    if (o === 'hero') {
      const why = DATA.people[npc] ? heroWhy(s, npc) : null;
      if (!why) continue;
      const owe = why === 'thanks' || why === 'won';
      const close = isLover(s, npc) || isTrueAlly(s, npc);
      out.push({ to: o, w: (close ? 5 : 0) + (owe ? 4 : 0) + (why === 'fond' ? friendOf(s, npc) / 15 : why === 'respect' ? respectOf(s, npc) / 20 : 0), owe, close });
      continue;
    }
    const x = npcWish(s, npc, o);
    if (x.w > 0) out.push({ to: o, ...x });
  }
  return out;
}

/** 傷んだ品・渡せないまま日が過ぎた品を片づけ、相手がもういない品は次の相手を待つ */
function tidy(s: GameState, npc: NpcId): NpcBagItem[] {
  const bag = npcBag(s, npc).filter((b) => s.day - b.day < (itemDef(b.id)?.perish ? 1 : NPC_GIFT.keepDays) && s.actors[b.to]?.alive && wing(s, b.to) === wing(s, npc));
  lifeOf(s).npcBag![npc] = bag;
  return bag;
}

const boughtKey = (s: GameState, npc: NpcId) => `giftBuy:${s.day}:${npc}`;

/** いま買い物に行くか。思い立つ時刻と確率は、大会の種・日・人で決まる（読み込み直しても同じ） */
export function wantsErrand(s: GameState, npc: NpcId): boolean {
  if (!['morning', 'house', 'watch', 'night'].includes(s.phase)) return false;
  const k = Number(s.flags[boughtKey(s, npc)] ?? 0);
  if (k >= NPC_GIFT.errands || tidy(s, npc).length >= LIFE.bagMax) return false;
  const rng = Rng.derive(s.seed, `errand:${s.day}:${npc}:${k}`);
  const roll = rng.next();
  const at = rng.int(CLOCK.breakfast, CLOCK.dinner);
  if (clockMinutes(s) < at) return false;
  const list = wishes(s, npc);
  if (!list.length) return false;
  const P = NPC_BY_ID[npc].personality;
  const C = NPC_GIFT.chance;
  const p = (C.base + P.warmth / 100 * C.warmth - P.greed / 100 * C.greed + (list.some((x) => x.owe) ? C.owe : 0)) * (k ? C.second : 1);
  return roll < p;
}

/** 買い物をあきらめる・済ませた（その日の次の買い物へ） */
export const noteErrand = (s: GameState, npc: NpcId): void => { s.flags[boughtKey(s, npc)] = Number(s.flags[boughtKey(s, npc)] ?? 0) + 1; };

const ownTaste = (npc: NpcId, id: ItemId) => { const p = personOf(npc); return p?.love.includes(id) ? 3 : p?.like.includes(id) ? 2 : p?.dislike.includes(id) ? 0.3 : 1; };

/** 店の前で 1 つ買う。主人公と同じ在庫・同じ値段。買えたら持っている品に入る */
export function npcBuy(s: GameState, npc: NpcId): NpcBagItem | null {
  const n = Number(s.flags[boughtKey(s, npc)] ?? 0);
  noteErrand(s, npc);
  if (tidy(s, npc).length >= LIFE.bagMax) return null;
  const list = wishes(s, npc);
  if (!list.length) return null;
  const rng = Rng.derive(s.seed, `giftBuy:${s.day}:${npc}:${n}`);
  const want = rng.weighted(list, (x) => x.w);
  const { to } = want;
  const A = s.actors[npc];
  const spare = A.pieces - NPC_GIFT.reserve - (NPC_BY_ID[npc].personality.greed >= 60 ? 1 : 0);
  const fridge = wing(s, npc) === 'living' ? fridgeOf(s).stock : {};
  const shop = shopOf(s, wing(s, npc) === 'living' ? 'wagon' : 'canteen').stock;
  const price = (id: ItemId) => (itemDef(id).shop ? itemDef(id).price ?? 1 : LIFE.fridgePrice);
  const goods = ([...Object.entries(fridge), ...Object.entries(shop)] as [ItemId, number][]).filter(([id, c]) => c > 0 && price(id) <= spare
    && !(itemDef(id).alcohol && (to === 'hero' || MINOR.has(to) || MINOR.has(npc)))).map(([id]) => id);
  if (!goods.length) return null;
  // 相手の好みを知っていれば好物を選ぶ。知らなければ、自分がいいと思う物（外す事もある）
  const knows = to !== 'hero' && rng.chance(want.close || rel(s, npc, to).like >= 50 ? NPC_GIFT.knows.close : NPC_GIFT.knows.any);
  const fav = knows ? goods.filter((id) => tasteOf(to as NpcId, id) === 'love') : [];
  const ok = knows ? goods.filter((id) => tasteOf(to as NpcId, id) === 'like') : [];
  const pick = fav.length ? rng.pick(fav) : ok.length ? rng.pick(ok) : rng.weighted(goods, (id) => ownTaste(npc, id));
  const sh = !!itemDef(pick).shop;
  if (!transfer(s, npc, 'host', price(pick), t(sh ? 'life.shopBuy' : 'life.fridgeBuy', { item: itemName(pick) }))) return null;
  const stock = sh ? shop : fridge;
  stock[pick] = (stock[pick] ?? 0) - 1;
  const got: NpcBagItem = { id: pick, day: s.day, to };
  npcBag(s, npc).push(got);
  return got;
}

/** その相手に渡す品を持っているか */
export const carrying = (s: GameState, npc: NpcId, to: CharId): NpcBagItem | undefined => (lifeOf(s).npcBag?.[npc]?.length ? tidy(s, npc).find((b) => b.to === to) : undefined);

/** NPC どうしで渡す。渡した品（無ければ null） */
export function npcHandOver(s: GameState, from: NpcId, to: NpcId): NpcBagItem | null {
  const it = carrying(s, from, to);
  if (!it) return null;
  npcBag(s, from).splice(npcBag(s, from).indexOf(it), 1);
  s.flags[gaveKey(from, to)] = s.day;
  const taste = tasteOf(to, it.id);
  const like = NPC_GIFT.rel[taste] + (itemDef(it.id).special && taste !== 'dislike' ? NPC_GIFT.rel.special : 0);
  adjustRel(s, to, from, { like, trust: taste === 'dislike' ? 0 : 1 });
  adjustRel(s, from, to, { like: 1 });
  return it;
}

// ---------------- 主人公へ ----------------

const heroDayKey = (s: GameState) => `heroGift:${s.day}`;

/** いま主人公に渡せる品（1 日の数・理由がまだあるか まで見る） */
export function giftForHero(s: GameState, npc: NpcId): { item: ItemId; why: GiftWhy } | null {
  if (Number(s.flags[heroDayKey(s)] ?? 0) >= NPC_GIFT.heroPerDay) return null;
  const it = carrying(s, npc, 'hero');
  const why = it && DATA.people[npc] ? heroWhy(s, npc) : null;
  return it && why ? { item: it.id, why } : null;
}

/** 受け取る。友好度が動いた量 */
export function takeHeroGift(s: GameState, npc: NpcId): number {
  const it = carrying(s, npc, 'hero');
  if (!it) return 0;
  npcBag(s, npc).splice(npcBag(s, npc).indexOf(it), 1);
  s.flags[gaveKey(npc, 'hero')] = s.day;
  s.flags[heroDayKey(s)] = Number(s.flags[heroDayKey(s)] ?? 0) + 1;
  return addFriend(s, 'hero', npc, NPC_GIFT.heroFriendGain, `npcGift:d${s.day}`);
}

const CHOCO = new Set<ItemId>(['chocolate', 'choco_box', 'ration_choco']);
const COLD = new Set<ItemId>(['cake', 'pudding', 'fruit']);
const WARM = new Set<ItemId>(['soup', 'real_coffee']);
/** 受け取った時の一文の種類。冷たい物に「温かい」、チョコ以外に「溶けていた」と書かない */
export const feelOf = (id: ItemId): Feel => (CHOCO.has(id) ? 'choco' : COLD.has(id) ? 'cold' : WARM.has(id) ? 'warm' : 'hand');
export const heroGiftLines = (npc: NpcId): GiftLines | undefined => DATA.people[npc];
