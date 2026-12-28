/**
 * 生活パートのイベント（第1弾、2026-11-30 本人の依頼。設計書は Claude Doc「FALSE CROWN 生活パートのイベント設計（案）」）。
 * 画面から独立した決まりだけを置く（画面と流れは app/life.ts）。
 *
 * - 冷蔵庫（リビング）：品は 1 つ 1 メダル（2026-12-06 本人。前は無料で 1 日 2 つ）。並ぶ品は毎朝入れ替わり、NPC も好物を買っていくので早い者勝ち。
 *   取った品は「ここで食べる」か「持っていく」（持てるのは 2 つまで。ケーキと果物はその日のうちに傷む）。
 * - 差し入れ：「話をする」の中で渡す。1 人に 1 日 1 回。好み（大好き・好き・ふつう・苦手）で友好度が変わる。
 *   2026-12-06 本人：友好度が上がるのはメダルで買った品・メダル・救いの鍵・信用度だけ。好みを知るほど、少ないメダルで深まる。
 * - 夜の訪問：消灯後、生活棟の廊下までは出られる。友好度が足りる人の扉をノックすると入れてくれて、夜の話になる。1 晩に 1 人。
 * - トイレ・シャワーのハプニング：異性用に入って、中にその性別の人がいた（後から来た）時。反応は人ごとに違う。
 * - 生活のイベントで動く友好度は、1 人あたり 1 日 LIFE.dailyCap まで（生活だけで 100 に届かせない。競技の約束や同盟が主）。
 * 主人公への補正は無い。条件はすべて関係と性格と好みで決まり、脱落した人のイベントは消えるだけ。
 */
import { noteOutcome } from './afterEvents';
import lifeJson from '../data/life.json';
import { lineText } from '../i18n/data';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { Rng } from './rng';
import { addRespect, addFriend, friendOf } from './friendship';
import { allied, aliveNpcs, transfer } from './state';
import { t } from '../i18n/i18n';
import { clockMinutes, CLOCK } from './clock';
import type { GameState } from './types';
import { aLine, giftContext } from './aftermath';
import { TIER_RATE, insideReply, type ReactTier } from './washReact';

/** 調整値（仮の値。設計書の 8 章） */
export const LIFE = {
  /** 冷蔵庫から 1 日に取れる数（2026-12-06 から 1 品 1 メダルで買う。上限は買い占め防止） */
  fridgePerDay: 4,
  /** 冷蔵庫の品の値段（メダル。2026-12-06 本人「冷蔵庫の物はメダルで買うようにして渡すと友好度上がる」） */
  fridgePrice: 1,
  /** 持ち歩ける数 */
  bagMax: 2,
  /** 冷蔵庫に毎朝並ぶ品の種類 */
  stockKinds: 8,
  /** 差し入れの友好度：大好き・好き・ふつう・苦手（2026-12-06：メダルで買う品になったので 6/3/1 → 8/4/2。2026-12-28 本人：苦手は 0 → −2） */
  gift: { love: 8, like: 4, normal: 2, dislike: -2 },
  /** ワゴンの特別な品（2〜3 メダル）を渡した時（2026-12-06 本人了承の設計案：大好き +12） */
  giftSpecial: { love: 12, like: 6, normal: 3, dislike: -2 },
  /** ワゴン・売店に毎朝並ぶ品の種類（どちらも 1 つずつ。棚は 2 段なので 8 まで） */
  wagonKinds: 6,
  canteenKinds: 6,
  /** 売店で 1 日に買える数（奈落棟の看守の窓口） */
  canteenPerDay: 3,
  /** 夜の話（初めての話）と、2 回目以降の短い夜の話 */
  night: { story: 5, again: 2, fav: 3 },
  /** 夜に入れてくれる友好度（同盟の仲間、その日に大好きな物をもらった、夜更かしの人、情の深い人で下がる） */
  nightMin: 20,
  nightAlly: 10,
  nightFavBonus: 10,
  nightOwlBonus: 10,
  /** 裏の性格（情の深さ − 疑い深さ）で動く幅 */
  nightTrait: 10,
  /** 生活のイベントで 1 人あたり 1 日に動く友好度の上限（上がる方だけ） */
  dailyCap: 20,
  /** シャワーはトイレより重い */
  showerScale: 1.5,
  /** 噂を聞いた同性の参加者の友好度 */
  gossip: -2,
  /** 謝った時に戻る割合 */
  sorryBack: 0.5,
  /** 鉢合わせのその場で「すぐ謝る」を選んだ時の下がり方の倍率、集合の説教で並ばされた人の巻き添え */
  sorryNow: 0.5,
  gatherBlame: -1,
  /** 奈落棟の人への差し入れ（冷蔵庫が無いので効きが大きい） */
  prisonGift: 1.5,
  /** 奈落棟へ移る人が品を頼むのに要る友好度 */
  requestMin: 50,
  /** 頼まれた品を届けた時に足す友好度 */
  requestKept: 4,
} as const;

export type ItemId = 'beer' | 'wine' | 'whisky' | 'snacks' | 'cake' | 'pudding' | 'chocolate' | 'chips' | 'dorayaki' | 'fruit' | 'coffee' | 'energy'
  // ワゴン（生活棟のリビング、2〜3 メダルの特別な品。2026-12-06）
  | 'rose' | 'vintage_wine' | 'perfume' | 'jar_pudding' | 'candle' | 'herb_tea' | 'gold_coin' | 'chess' | 'game_console' | 'choco_box' | 'coffee_mill' | 'vintage_whisky' | 'postcards' | 'fountain_pen'
  // 奈落棟の売店（看守の窓口、1〜2 メダル。2026-12-06）
  | 'soup' | 'sugar' | 'real_coffee' | 'orange' | 'ration_choco' | 'soap' | 'blanket' | 'letters' | 'worn_cards';
/** 品を買う所：冷蔵庫の品は shop が無い */
export type ShopKind = 'wagon' | 'canteen';
export type Taste = 'love' | 'like' | 'normal' | 'dislike';
type Line = { s: string; t: string; e?: string };
interface ItemDef { id: ItemId; name: string; alcohol?: boolean; perish?: boolean; shop?: ShopKind; price?: number; special?: boolean }
/** door：pre のうち、扉の前で交わす行の数（部屋へ入る前。初めての訪問の「扉が開いて…」「入って」まで） */
interface NightStory { id: string; min: number; door?: number; pre: Line[]; q: string; options: { label: string; friend?: number; respect?: number; lines: Line[]; /** 選んだ日を s.flags に残す（2026-12-17） */ flag?: string }[]; post: Line[]; romance?: Line[] }
interface Person {
  love: ItemId[]; like: ItemId[]; dislike: ItemId[];
  gift: Record<Taste, [string, string]>;
  hint: string;
  night: { owl?: boolean; early?: boolean; refuse: [string, string]; again: [string, string]; fav: [string, string]; stories: NightStory[] };
}
export type MishapScene = 't1' | 't2' | 's1' | 's2';
export type MishapPick = 'sorry' | 'excuse' | 'joke';
export type GatherKind = 'A' | 'B' | 'C';
interface Mishap {
  /** 場面ごと（トイレ・シャワー × 1 回目・2 回目から）：最初の反応 r と、「言い訳する」への返事 x */
  scenes: Record<MishapScene, { r: Line[]; x: Line }>;
  /** その場で「すぐ謝る」「軽口を言う」への返事（1 回目・2 回目から） */
  now: { sorry: [Line, Line]; joke: [Line, Line] };
  friend: number; respect: number;
  /** 軽口を言った時の下がり方の倍率（0 は下がらない） */
  joke: number;
  gossip?: boolean;
  /** その後に、同じ棟の異性を集めて叱る（場面ごとの説教の種類） */
  gather?: Partial<Record<MishapScene, GatherKind>>;
  sorry: [string, string];
}

const DATA = lifeJson as unknown as {
  items: ItemDef[]; eatText: Record<ItemId, string>; people: Partial<Record<NpcId, Person>>; mishap: Partial<Record<NpcId, Mishap>> & { note?: string }; mishapGather: Record<GatherKind, Line[]> & { men: Partial<Record<NpcId, Line>> };
  shopLines: Partial<Record<ItemId, Partial<Record<NpcId, [string, string]>>>>; giftAny: Partial<Record<NpcId, Partial<Record<Taste, [string, string]>>>>;
};
export const ITEMS: ItemDef[] = DATA.items;
/** 冷蔵庫に並ぶ品（ワゴン・売店の品を除く） */
export const FRIDGE_ITEMS: ItemDef[] = ITEMS.filter((i) => !i.shop);
/** ワゴン・売店の品 */
export const shopItems = (kind: ShopKind): ItemDef[] => ITEMS.filter((i) => i.shop === kind);
/** ワゴン・売店の品の、その人だけの一言（無ければ undefined） */
export const shopLine = (item: ItemId, npc: NpcId): [string, string] | undefined => DATA.shopLines[item]?.[npc];
const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<ItemId, ItemDef>;
export const itemDef = (id: ItemId): ItemDef => ITEM_BY_ID[id];
export const itemName = (id: ItemId): string => lineText(ITEM_BY_ID[id]?.name ?? id);
/** 台詞の {item} を品の名前にする。英語は文の途中なら小文字で始める */
export const fillItem = (text: string, id: ItemId, spoken = false): string => text.replace('{item}', (_m, at: number) => {
  // spoken＝口に出す言葉。品の名前の後のかっこ書き（小瓶・中身）は言わない
  const name = spoken ? itemName(id).replace(/\s*[（(].*?[）)]/g, '') : itemName(id);
  return at > 0 && !/[.!?"(]\s*$/.test(text.slice(0, at)) && /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
});
export const eatText = (id: ItemId): string => lineText(DATA.eatText[id] ?? '');
export const personOf = (npc: NpcId): Person | undefined => DATA.people[npc];
export const mishapOf = (npc: NpcId): Mishap | undefined => DATA.mishap[npc];

/** NPC が渡すために買って、持っている品（core/npcGift.ts） */
export interface NpcBagItem { id: ItemId; day: number; to: CharId }

export interface LifeState {
  /** 水漏れの夜（core/leakNight.ts） */
  leak?: import('./leakNight').LeakState;
  /** 持っている品（取った日。傷む品はその日のうち） */
  bag: { id: ItemId; day: number }[];
  /** NPC の袋（1 人 LIFE.bagMax まで。主人公と同じ） */
  npcBag?: Partial<Record<NpcId, NpcBagItem[]>>;
  /** 冷蔵庫：その日の在庫と、主人公がその日に取った数 */
  fridge?: { day: number; stock: Partial<Record<ItemId, number>>; taken: number; npcTook: string[] };
  /** ワゴン・売店：その日の在庫と、主人公がその日に買った数 */
  shops?: Partial<Record<ShopKind, { day: number; stock: Partial<Record<ItemId, number>>; taken: number }>>;
  /** 主人公が知った好み（人 → 品 → 好み） */
  known: Partial<Record<NpcId, Partial<Record<ItemId, Taste>>>>;
  /** 差し入れ（`日:人` → 好み） */
  gifted: Record<string, Taste>;
  /** 夜の訪問をした日 */
  nightDay?: number;
  /** その夜に断られた人（同じ夜に 2 度叩かない） */
  nightRefused?: { day: number; ids: NpcId[] };
  /** ハプニングでまだ謝っていない人（人 → 失った友好度） */
  mishaps: Partial<Record<NpcId, { lost: number; day: number; count: number }>>;
  /** ハプニングを起こした回数（謝っても消えない） */
  mishapCount?: Partial<Record<NpcId, number>>;
  /** ハプニングのその場の反応を済ませた（`日:部屋:人`） */
  mishapSeen: string[];
  /** 1 日に生活で上がった友好度（`日:人` → 量） */
  gain: Record<string, number>;
  /** 第2弾：困りごとと NPC どうしの出来事（core/lifeScenes.ts） */
  scenes?: import('./lifeScenes').SceneState;
  /** 奈落棟へ移る人に頼まれた品（人 → 品と頼まれた日）。翌日のクラウン・マッチの集合で届けられる */
  requests?: Partial<Record<NpcId, { item: ItemId; day: number }>>;
  /** 前に見た奈落棟の人（新しく移った人を見分ける） */
  prisonSeen?: NpcId[];
  /** 頼まれた品を届けた相手（恩。core/allianceArc.ts） */
  keptFor?: NpcId[];
}

export function lifeOf(s: GameState): LifeState {
  s.life ??= { bag: [], known: {}, gifted: {}, mishaps: {}, mishapSeen: [], gain: {} };
  const l = s.life;
  l.bag ??= []; l.known ??= {}; l.gifted ??= {}; l.mishaps ??= {}; l.mishapSeen ??= []; l.gain ??= {};
  // 傷む品は、取った日を過ぎたら捨てる
  l.bag = l.bag.filter((b) => !(ITEM_BY_ID[b.id]?.perish && b.day < s.day));
  return l;
}

/** 生活のイベントで友好度を動かす（上がる方は 1 日の上限まで）。実際に動いた量 */
export function lifeFriend(s: GameState, npc: NpcId, delta: number, key?: string): number {
  if (!delta) return 0;
  const l = lifeOf(s);
  const k = `${s.day}:${npc}`;
  let d = delta;
  if (d > 0) d = Math.max(0, Math.min(d, LIFE.dailyCap - (l.gain[k] ?? 0)));
  if (!d) return 0;
  const moved = addFriend(s, 'hero', npc, d, key);
  if (moved > 0) l.gain[k] = (l.gain[k] ?? 0) + moved;
  return moved;
}

/** その人の、その品の好み */
export function tasteOf(npc: NpcId, item: ItemId): Taste {
  const p = DATA.people[npc];
  if (!p) return 'normal';
  if (p.love.includes(item)) return 'love';
  if (p.like.includes(item)) return 'like';
  if (p.dislike.includes(item)) return 'dislike';
  return 'normal';
}

export function learnTaste(s: GameState, npc: NpcId, item: ItemId, taste = tasteOf(npc, item)): void {
  const l = lifeOf(s);
  (l.known[npc] ??= {})[item] = taste;
}

/** 主人公が知っている、その人のその品の好み（まだ渡していない・聞いていない品は undefined） */
export const knownTaste = (s: GameState, npc: NpcId, item: ItemId): Taste | undefined => (lifeOf(s).known[npc]?.[item] ? tasteOf(npc, item) : undefined);

/** 主人公が知っている、その品を大好きな人（冷蔵庫の一覧に出す） */
export function knownLovers(s: GameState, item: ItemId): NpcId[] {
  const l = lifeOf(s);
  return aliveNpcs(s).filter((n) => l.known[n]?.[item] === 'love');
}

// ---------------- 冷蔵庫 ----------------

/** その日の冷蔵庫（毎朝入れ替わる。乱数は大会の種と日付で決まるので、読み込み直しても同じ） */
export function fridgeOf(s: GameState): NonNullable<LifeState['fridge']> {
  const l = lifeOf(s);
  if (!l.fridge || l.fridge.day !== s.day) {
    const rng = Rng.derive(s.seed, `fridge:${s.day}`);
    const ids = rng.shuffle(FRIDGE_ITEMS.map((i) => i.id));
    const stock: Partial<Record<ItemId, number>> = {};
    for (const id of ids.slice(0, LIFE.stockKinds)) stock[id] = rng.chance(0.4) ? 2 : 1;
    l.fridge = { day: s.day, stock, taken: 0, npcTook: [] };
  }
  npcTakes(s, l.fridge);
  return l.fridge;
}

/**
 * NPC も好物を取っていく：その日の好物（大好き→好き）の 1 品を、決まった時刻（人と日で決まる）を過ぎたら 1 つ減らす。
 * 夜更かしの人は夜に取る（ヴィクターの晩酌など）。生活棟にいる人だけ。
 */
function npcTakes(s: GameState, f: NonNullable<LifeState['fridge']>): void {
  const now = clockMinutes(s);
  for (const npc of aliveNpcs(s)) {
    const key = `${npc}`;
    if (f.npcTook.includes(key) || s.actors[npc].house === 'prison') continue;
    const p = DATA.people[npc];
    if (!p) continue;
    const rng = Rng.derive(s.seed, `fridge:${s.day}:${npc}`);
    if (!rng.chance(0.55)) { f.npcTook.push(key); continue; }
    const at = p.night.owl ? CLOCK.dinner + rng.int(0, 90) : CLOCK.breakfast + rng.int(0, 11 * 60);
    if (now < at && s.phase !== 'curfew') continue;
    f.npcTook.push(key);
    const want = [...p.love, ...p.like].find((id) => (f.stock[id] ?? 0) > 0);
    // NPC も 1 メダルで買う（2026-12-06）。手持ちが少なく欲の強い人は我慢する
    const per = NPC_BY_ID[npc]?.personality;
    const pieces = s.actors[npc].pieces;
    if (!want || pieces < LIFE.fridgePrice || (pieces <= 3 && (per?.greed ?? 50) >= 60)) continue;
    if (!transfer(s, npc, 'host', LIFE.fridgePrice, t('life.fridgeBuy', { item: itemName(want) }))) continue;
    f.stock[want] = (f.stock[want] ?? 0) - 1;
  }
}

export type TakeResult = 'ok' | 'empty' | 'limit' | 'full' | 'poor';

/** 冷蔵庫から 1 つ買う（1 メダル。持っていく時は袋に入れる。その場で食べる時は入れない） */
export function takeFromFridge(s: GameState, id: ItemId, keep: boolean): TakeResult {
  const f = fridgeOf(s);
  const l = lifeOf(s);
  if ((f.stock[id] ?? 0) <= 0) return 'empty';
  if (f.taken >= LIFE.fridgePerDay) return 'limit';
  if (keep && l.bag.length >= LIFE.bagMax) return 'full';
  if (s.actors.hero.pieces < LIFE.fridgePrice) return 'poor';
  if (!transfer(s, 'hero', 'host', LIFE.fridgePrice, t('life.fridgeBuy', { item: itemName(id) }))) return 'poor';
  f.stock[id] = (f.stock[id] ?? 0) - 1;
  f.taken += 1;
  if (keep) l.bag.push({ id, day: s.day });
  return 'ok';
}

// ---------------- ワゴン・奈落棟の売店（2026-12-06 本人「メダルで交換できる物を他にも。奈落棟にも奈落らしい物を」） ----------------

/**
 * その日のワゴンの品。まだ並んでいない品、次に長く並んでいない品の順に出す（同じ長さの中は乱数）。
 * 14 品・1 日 6 品なので、続く 3 日のどこを取っても全部の品が 1 度は並ぶ（2026-12-28 本人）。
 * 大会の種と日付だけで決まる（DAY1 から数え直す）ので、ワゴンを見なかった日や途中のセーブがあっても変わらない
 */
export function wagonLineup(seed: GameState['seed'], day: number): ItemId[] {
  const all = shopItems('wagon').map((i) => i.id);
  const last: Partial<Record<ItemId, number>> = {};
  let out: ItemId[] = [];
  for (let d = 1; d <= Math.max(1, day); d++) {
    out = Rng.derive(seed, `wagon:${d}`).shuffle([...all]).sort((a, b) => (last[a] ?? 0) - (last[b] ?? 0)).slice(0, LIFE.wagonKinds);
    for (const id of out) last[id] = d;
  }
  return out;
}

/** その日のワゴン・売店（毎朝入れ替わる。品は 1 つずつ。乱数は大会の種と日付で決まる） */
export function shopOf(s: GameState, kind: ShopKind): NonNullable<NonNullable<LifeState['shops']>[ShopKind]> {
  const l = lifeOf(s);
  l.shops ??= {};
  const cur = l.shops[kind];
  if (cur && cur.day === s.day) return cur;
  const ids = kind === 'wagon' ? wagonLineup(s.seed, s.day) : Rng.derive(s.seed, `${kind}:${s.day}`).shuffle(shopItems(kind).map((i) => i.id)).slice(0, LIFE.canteenKinds);
  const stock: Partial<Record<ItemId, number>> = {};
  for (const id of ids) stock[id] = 1;
  const fresh = { day: s.day, stock, taken: 0 };
  l.shops[kind] = fresh;
  return fresh;
}

/** ワゴン・売店で 1 つ買う（品は袋に入る。食べるのではなく、渡すための品） */
export function buyItem(s: GameState, kind: ShopKind, id: ItemId): TakeResult {
  const sh = shopOf(s, kind);
  const l = lifeOf(s);
  const def = ITEM_BY_ID[id];
  if (!def || def.shop !== kind || (sh.stock[id] ?? 0) <= 0) return 'empty';
  if (kind === 'canteen' && sh.taken >= LIFE.canteenPerDay) return 'limit';
  if (l.bag.length >= LIFE.bagMax) return 'full';
  const price = def.price ?? 1;
  if (s.actors.hero.pieces < price) return 'poor';
  if (!transfer(s, 'hero', 'host', price, t('life.shopBuy', { item: itemName(id) }))) return 'poor';
  sh.stock[id] = (sh.stock[id] ?? 0) - 1;
  sh.taken += 1;
  l.bag.push({ id, day: s.day });
  return 'ok';
}

/** その場で食べた：同じ部屋にいて、その品が大好きな人が 1 人いれば、ひと言で好みが分かる */
export function eatHint(s: GameState, id: ItemId, here: NpcId[]): { npc: NpcId; text: string } | null {
  const l = lifeOf(s);
  const who = here.find((n) => tasteOf(n, id) === 'love' && l.known[n]?.[id] !== 'love');
  if (!who) return null;
  learnTaste(s, who, id, 'love');
  return { npc: who, text: fillItem(lineText(DATA.people[who]!.hint), id) };
}

// ---------------- 差し入れ ----------------

export const giftKey = (s: GameState, npc: NpcId) => `${s.day}:${npc}`;
export const canGift = (s: GameState, npc: NpcId): boolean => lifeOf(s).bag.length > 0 && !lifeOf(s).gifted[giftKey(s, npc)] && !!DATA.people[npc];

/** 差し入れを渡す。品は袋から出る。返すのは好み・台詞・表情・動いた友好度 */
export function giveItem(s: GameState, npc: NpcId, id: ItemId): { taste: Taste; text: string; expr: string; delta: number; kept: boolean } | null {
  const l = lifeOf(s);
  const p = DATA.people[npc];
  const i = l.bag.findIndex((b) => b.id === id);
  if (!p || i < 0 || l.gifted[giftKey(s, npc)]) return null;
  l.bag.splice(i, 1);
  const taste = tasteOf(npc, id);
  l.gifted[giftKey(s, npc)] = taste;
  learnTaste(s, npc, id, taste);
  // 奈落棟の人には冷蔵庫が無いので、差し入れの効きが大きい（本人の案 2026-11-30）
  const prison = s.actors[npc]?.house === 'prison';
  // 同じ品を同じ人に何度も渡すと効きが落ちる（作業にしない）。落ち込んでいる日に届けると少し足す（core/aftermath.ts）
  const ctx = giftContext(s, npc, id);
  const table = ITEM_BY_ID[id]?.special ? LIFE.giftSpecial : LIFE.gift;
  // 苦手な物で下がる分は、奈落棟でも・何度目でも同じ（続けて渡すと損が消える、にはしない）
  const base = taste === 'dislike' ? table.dislike : Math.round(table[taste] * (prison ? LIFE.prisonGift : 1) * ctx.scale);
  let delta = lifeFriend(s, npc, base, `lifeGift:d${s.day}`);
  if (ctx.bonus && taste !== 'dislike') delta += lifeFriend(s, npc, ctx.bonus, `giftDown:d${s.day}`);
  // 頼まれた品を届けた（約束を守った）
  const req = l.requests?.[npc];
  const kept = !!req && req.item === id;
  if (kept) {
    delete l.requests![npc];
    if (!(l.keptFor ??= []).includes(npc)) l.keptFor.push(npc);
    delta += lifeFriend(s, npc, LIFE.requestKept, `lifeRequest:${req!.day}`);
  }
  // その品だけの一言（ワゴン・売店の品と、苦手の理由が品ごとに違う物） → 品を選ばない言い方（giftAny）。冷蔵庫の品の返事は品の名前を言うものがあるので使わない
  let [text, expr] = shopLine(id, npc) ?? (ITEM_BY_ID[id]?.shop ? DATA.giftAny[npc]?.[taste] : undefined) ?? p.gift[taste];
  if (taste !== 'dislike' && ctx.why === 'down') [text, expr] = [aLine('gift.down', npc), 'smile'];
  else if (taste !== 'dislike' && ctx.why === 'again' && ctx.scale < 1) [text, expr] = [aLine('gift.again', npc, { item: itemName(id) }), 'normal'];
  return { taste, text: fillItem(lineText(text), id), expr, delta, kept };
}

// ---------------- 奈落棟の人への頼みごと ----------------

/**
 * 新しく奈落棟へ移った人のうち、主人公と仲のいい人（LIFE.requestMin 以上）が、大好きな物を頼む（本人の案 2026-11-30）。
 * 主人公が生活棟にいる時だけ。翌日のクラウン・マッチの集合（生活棟と奈落棟が合流する所）で渡せる。返すのは頼んだ人と品
 */
export function makeRequests(s: GameState): { npc: NpcId; item: ItemId }[] {
  const l = lifeOf(s);
  const now = aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');
  const fresh = now.filter((n) => !(l.prisonSeen ?? []).includes(n));
  l.prisonSeen = now;
  if (s.actors.hero.house === 'prison') return [];
  const out: { npc: NpcId; item: ItemId }[] = [];
  for (const n of fresh) {
    const p = DATA.people[n];
    if (!p?.love.length || friendOf(s, n) < LIFE.requestMin) continue;
    (l.requests ??= {})[n] = { item: p.love[0], day: s.day };
    out.push({ npc: n, item: p.love[0] });
  }
  return out;
}

/** 頼まれごとの期限：頼まれた翌日のクラウン・マッチの集合が終わったら消す（届けなくても下がりはしない） */
export function expireRequests(s: GameState): void {
  const l = lifeOf(s);
  for (const [n, r] of Object.entries(l.requests ?? {})) if (r && r.day < s.day) delete l.requests![n as NpcId];
}

// ---------------- 夜の訪問 ----------------

/** 夜に入れてくれるのに要る友好度。裏の性格（npc_hidden.json）の情の深さで下がり、疑い深さで上がる（それぞれ最大 ±LIFE.nightTrait） */
export function nightNeed(s: GameState, npc: NpcId): number {
  const p = DATA.people[npc];
  const pe = NPC_BY_ID[npc]?.personality;
  let need: number = allied(s, 'hero', npc) ? LIFE.nightAlly : LIFE.nightMin;
  if (lifeOf(s).gifted[giftKey(s, npc)] === 'love') need -= LIFE.nightFavBonus;
  if (p?.night.owl) need -= LIFE.nightOwlBonus;
  if (pe) need += Math.round(((pe.suspicion ?? 50) - (pe.warmth ?? 50)) / 100 * LIFE.nightTrait);
  return need;
}

export type NightVerdict = { ok: true; story: NightStory | null; fav: boolean } | { ok: false; why: 'friend' | 'done' | 'again' };

/** 消灯後に、その人の扉を叩いた時の判断 */
export function nightVerdict(s: GameState, npc: NpcId, inside?: string): NightVerdict {
  const l = lifeOf(s);
  // もう部屋に入れてもらっている（inside＝扉の前で始まった話の id、無ければ空）：中で少し機嫌を損ねても、同じ話をする
  if (inside !== undefined && DATA.people[npc] && l.nightDay !== s.day) return { ok: true, story: DATA.people[npc]!.night.stories.find((x) => x.id === inside) ?? null, fav: l.gifted[giftKey(s, npc)] === 'love' };
  if (l.nightDay === s.day) return { ok: false, why: 'done' };
  if (l.nightRefused?.day === s.day && l.nightRefused.ids.includes(npc)) return { ok: false, why: 'again' };
  const p = DATA.people[npc];
  if (!p || friendOf(s, npc) < nightNeed(s, npc)) return { ok: false, why: 'friend' };
  const f = friendOf(s, npc);
  // 「昨日、廊下で」「ここに来てから、毎晩」の話は、館で一晩過ごした後（DAY2 から）
  const story = p.night.stories.find((x) => !s.seen.includes(x.id) && f >= x.min && (s.day >= 2 || !/昨日|この前|ここに来てから/.test(x.pre.map((l) => l.t).join('')))) ?? null;
  return { ok: true, story, fav: l.gifted[giftKey(s, npc)] === 'love' };
}

export function refuseNight(s: GameState, npc: NpcId): [string, string] {
  const l = lifeOf(s);
  if (l.nightRefused?.day !== s.day) l.nightRefused = { day: s.day, ids: [] };
  if (!l.nightRefused.ids.includes(npc)) l.nightRefused.ids.push(npc);
  return DATA.people[npc]?.night.refuse ?? ['……。', 'normal'];
}

/**
 * 夜の話の終わりに足す、少し恋愛っぽい一言（本人の案 2026-11-30）。主人公と異性で、相手が独身の時だけ
 * （独身かどうかは data/life.json の romance の有無で表す。既婚の人の話には romance を書かない）。
 * エミリー・ヘレナ（色恋なし）にもある軽い一言は、本人が「これくらいは入れてもいい」と了承（2026-12-04）。
 */
export function nightRomance(s: GameState, npc: NpcId, story: NightStory | null): Line[] {
  if (!story?.romance?.length) return [];
  return s.hero.gender !== NPC_BY_ID[npc]?.gender ? story.romance : [];
}

/** いちばんの好物（夜の訪問の喜ぶ台詞が名前を言う品） */
export const lovedItem = (npc: NpcId): ItemId | undefined => DATA.people[npc]?.love[0];
export const nightLines = (npc: NpcId) => DATA.people[npc]!.night;

/** 夜の話を終えた：友好度と尊敬を動かし、その夜を使い切る */
export function finishNight(s: GameState, npc: NpcId, story: NightStory | null, fav: boolean, pick?: { friend?: number; respect?: number; flag?: string }): number {
  const l = lifeOf(s);
  if (pick?.flag && s.flags[pick.flag] === undefined) s.flags[pick.flag] = s.day;
  l.nightDay = s.day;
  noteOutcome(s, npc, 'night', 'night');
  let moved = 0;
  if (story) {
    if (!s.seen.includes(story.id)) s.seen.push(story.id);
    moved += lifeFriend(s, npc, LIFE.night.story + (pick?.friend ?? 0), `night:${story.id}`);
  } else {
    moved += lifeFriend(s, npc, LIFE.night.again, `nightAgain:d${s.day}`);
  }
  if (fav) moved += lifeFriend(s, npc, LIFE.night.fav, `nightFav:d${s.day}`);
  if (pick?.respect) addRespect(s, npc, pick.respect, `nightR:${story?.id ?? s.day}`);
  return moved;
}

// ---------------- トイレ・シャワーのハプニング ----------------

/** 異性用の部屋に主人公がいて、その性別の人が居合わせた：まだ反応していない人 */
export function mishapTargets(s: GameState, room: string, present: NpcId[]): NpcId[] {
  const l = lifeOf(s);
  return present.filter((n) => DATA.mishap[n] && !l.mishapSeen.includes(`${s.day}:${room}:${n}`));
}

/** 反応する 1 人のほかに、その場で見ていた人も「その日もう見た」にする（入り直した時に、改めて初めての反応をしない。2026-12-23） */
export function mishapWitness(s: GameState, room: string, ids: NpcId[]): void {
  const l = lifeOf(s);
  for (const n of mishapTargets(s, room, ids)) l.mishapSeen.push(`${s.day}:${room}:${n}`);
}

/** その場の 3 択での、下がり方の倍率（すぐ謝ると半分、言い訳はそのまま、軽口は相手しだい） */
const pickRate = (m: Mishap, pick: MishapPick): number => (pick === 'sorry' ? LIFE.sorryNow : pick === 'joke' ? m.joke : 1);

/**
 * 鉢合わせの始まり：回数を数えて、最初の反応を返す（この後、主人公が 3 択を選ぶ → mishapAnswer）。
 * 台詞はトイレとシャワー、1 回目と 2 回目からで違う（本人の依頼 2026-12-02）。
 */
export function mishapOpen(s: GameState, room: string, npc: NpcId, shower: boolean): { scene: MishapScene; lines: Line[] } {
  const l = lifeOf(s);
  const m = DATA.mishap[npc]!;
  l.mishapSeen.push(`${s.day}:${room}:${npc}`);
  l.mishapCount ??= {};
  const count = (l.mishapCount[npc] ?? 0) + 1;
  l.mishapCount[npc] = count;
  const scene = `${shower ? 's' : 't'}${count > 1 ? 2 : 1}` as MishapScene;
  return { scene, lines: m.scenes[scene].r };
}

/**
 * 主人公の答え（すぐ謝る・言い訳する・軽口を言う）で、相手の返事と友好度の動きが決まる。
 * 同じ人に 2 回目からは重くなり、後から謝っても戻らない。その場で謝った時は、後から謝る件は残らない。
 * 仲の良さ（tier。core/washReact.ts の reactTier）で、返事と下がり方が変わる。
 * 話し好き（gossip）の人なら、ほかの同性の参加者にも少し広がる（その場にいなかった人）。
 */
export function mishapAnswer(s: GameState, room: string, npc: NpcId, scene: MishapScene, present: NpcId[], pick: MishapPick, tier: ReactTier = 'mid'): { lines: Line[]; delta: number; gossipTo: NpcId[]; gather?: GatherKind } {
  const l = lifeOf(s);
  const m = DATA.mishap[npc]!;
  const again = scene.endsWith('2');
  // 仲の良さで下がり方が変わる（友好度が低い人ほど重く、高い人は軽い。恋人は言い訳した時だけ少し。core/washReact.ts、2026-12-23 本人）
  const scale = (scene.startsWith('s') ? LIFE.showerScale : 1) * (again ? 1.5 : 1) * pickRate(m, pick) * TIER_RATE[tier];
  const delta = addFriend(s, 'hero', npc, tier === 'lover' ? (pick === 'excuse' ? -1 : 0) : Math.round(m.friend * scale), `mishap:${s.day}:${room}`);
  if (m.respect) addRespect(s, npc, Math.round(m.respect * scale), `mishapR:${s.day}:${room}`);
  noteOutcome(s, npc, pick === 'sorry' ? 'mishapOk' : 'mishap', 'mishap');
  if (pick === 'sorry') delete l.mishaps[npc];
  else l.mishaps[npc] = { lost: again ? 0 : -delta, day: s.day, count: l.mishapCount?.[npc] ?? 1 };
  const gossipTo: NpcId[] = [];
  const soft = tier === 'hi' || tier === 'lover';
  if (m.gossip && !soft) {
    const g = NPC_BY_ID[npc].gender;
    for (const o of aliveNpcs(s)) {
      if (o === npc || present.includes(o) || NPC_BY_ID[o].gender !== g) continue;
      if (addFriend(s, 'hero', o, LIFE.gossip, `mishapG:${s.day}:${npc}`)) gossipTo.push(o);
    }
  }
  const reply = pick === 'excuse' ? m.scenes[scene].x : m.now[pick][again ? 1 : 0];
  const own = insideReply(npc, tier, pick);
  // 仲の良い人は、集合の説教まではしない
  return { lines: [own ? { s: npc, t: own[0], e: own[1] } : reply], delta, gossipTo, gather: soft ? undefined : m.gather?.[scene] };
}

/** 鉢合わせを 1 回ぶん通す（始まり＋答え。確認用と、答えを選ばせない所用） */
export function applyMishap(s: GameState, room: string, npc: NpcId, shower: boolean, present: NpcId[], pick: MishapPick = 'excuse'): { lines: Line[]; delta: number; gossipTo: NpcId[]; gather?: GatherKind } {
  const o = mishapOpen(s, room, npc, shower);
  const r = mishapAnswer(s, room, npc, o.scene, present, pick);
  return { ...r, lines: [...o.lines, ...r.lines] };
}

/**
 * 集合の説教（ヘレナ）：同じ棟にいる、叱る人と違う性別の人が並ばされる。巻き添えで、その人たちの主人公への友好度が少し下がる。
 * 並ばされた人から 2 人が一言。誰もいなければ、主人公ひとりが叱られる。
 */
export function mishapGather(s: GameState, by: NpcId, kind: GatherKind): { lines: Line[]; lined: NpcId[] } {
  const g = NPC_BY_ID[by].gender;
  const house = s.actors.hero.house;
  const lined = aliveNpcs(s).filter((o) => NPC_BY_ID[o].gender !== g && s.actors[o].house === house);
  for (const o of lined) addFriend(s, 'hero', o, LIFE.gatherBlame, `mishapGather:${s.day}:${o}`);
  const said = lined.filter((o) => DATA.mishapGather.men[o]).slice(0, 2).map((o) => DATA.mishapGather.men[o]!);
  return { lines: [...DATA.mishapGather[kind], ...said], lined };
}

/** まだ謝っていないハプニングがあるか（会話の「謝る」に出す） */
export const mishapPending = (s: GameState, npc: CharId): boolean => !!lifeOf(s).mishaps[npc as NpcId];

/** 謝った：1 回目のハプニングなら失った分の半分ほど戻る。2 回目以降は戻らない */
export function sorryMishap(s: GameState, npc: NpcId): { text: string; expr: string; back: number } {
  const l = lifeOf(s);
  const m = DATA.mishap[npc];
  const rec = l.mishaps[npc];
  delete l.mishaps[npc];
  noteOutcome(s, npc, 'mishapOk', 'mishap');
  const back = rec?.lost ? addFriend(s, 'hero', npc, Math.round(rec.lost * LIFE.sorryBack), `mishapSorry:${rec.day}`) : 0;
  const [text, expr] = m?.sorry ?? ['……。', 'normal'];
  return { text, expr, back };
}
