/**
 * 奈落棟の脱獄（2026-12-21 本人の案と答え。原文はスレッド「奈落棟の排水溝の鍵イベントを作る」）。決まりと計算だけ（画面は app/escape.ts）。
 *
 * 手順（本人の案）：
 *  ① 自分の房（1 番に固定）のふとんを調べる → 針金
 *  ② 針金を持って共同牢の排水溝を調べる → 格子の下の古い鍵をすくう
 *  ③ 古い鍵で看守の詰所の右の扉を開ける → 房 1〜4 の鍵掛けを調べられる
 *     ・本物の鍵を持ち出すと、消灯の点呼で看守に気づかれ、メダルをすべて没収（鍵は戻される）
 *     ・やわらかい石鹸を持っていれば鍵の型を取れる（表と裏で 2 つまで）
 *  ④ シャワー室の個室のやわらかい石鹸 ⑤ 本棚の前の腰かけのろうそく
 *  ⑥⑦ 型を取った石鹸 ⑧ 型の石鹸＋ろうそく＋針金 → 型の番号の自作の鍵（最大 2 本）
 *  ⑨ 夕食の大画面でバターナイフ。1 番の房の奥の壁を削る（1 晩 10 回で「今日はここまで」、2 晩目で開通）。
 *     見張りを 1 人、房の入口に立ててから削る（友好度 0 の人は看守に告げ口する）。
 *     布（ついたて・両端の壁の 3 枚。外した布は戻らない）で隠さないと、翌朝の見回りで穴が見つかり、ふさがれてメダルをすべて没収。
 *  ⑩ 開通の後の消灯：穴 → 建物の隙間（右は行き止まり、左から回り込んで古い配管の縦穴）。縦穴は 1 人では登れない（仲間に肩を借りる）。
 *     仲間は、自作の鍵で就寝後に自分の房と相手の房を開け、「抜け道について話す」で誘う（友好度しだい）。
 *     縦穴の上は生活棟の個室の床下。各個室の下で「メダルを盗む」（その人の持ち分の半分まで、1 晩に合わせて 5 枚まで）。
 *     房へ戻ると相方に分ける（1 枚以上なら文句なし）。翌朝、盗まれた人が気づき、奈落棟の人が疑われ（信用が下がる）、朝の番組が触れる。
 *
 * 12-21 本人確認：見張りは友好度で決める（0 は告げ口、20 未満は断る＝数は仮、20 以上は引き受ける）。削るのは消灯前だけ、穴を抜けるのは消灯後だけ。
 * 仮の決め（12-21 本人 OK）：仲間は友好度 40 以上で乗る／
 * 仲間がいても 1 晩 5 枚は増えない／看守は詰所の前で通路を向いて立つので、背中側の扉には気づかない／消灯後は看守が詰所を離れる／
 * 削るのは消灯前だけ（消灯後は静かで音が響く）／穴は布で隠したまま次の滞在へ持ち越し、奈落棟を離れている晩が続くほど見つかりやすい（1 晩 15%、最大 60%）。
 */
import { heroAlt } from '../npc/heroAlt';
import type { CharId, NpcId } from '../data/characters';
import ESC_LINES from '../data/escape_lines.json';
import { t } from '../i18n/i18n';
import { adjustRel, aliveNpcs, transfer } from '../core/state';
import { addFriend, friendOf } from '../core/friendship';
import type { GameState } from '../core/types';
import type { Rng } from '../core/rng';
import { LIVING_ROOMS, homeOf, ownerOfRoom } from '../world/rooms';
import { CELLS, cellOf } from '../world/cells';
import { claimOnce, giveItem, hasItem } from './hiddenroute';

export const ESC = {
  /** 1 晩に削れる回数（本人：10 回で「今日はここまで」） */
  digTaps: 10,
  /** 開通までの晩（本人：1 日では掘れず、2 日目に完成） */
  digNights: 2,
  /** 1 晩に盗める合計（本人：5 枚まで） */
  stealCap: 5,
  /** 見張りを頼める友好度（本人：0 だと看守に告げ口、1 以上で協力） */
  lookoutFriend: 1,
  /** 友好度がこれ未満の人は断る（12-21 本人：信用ではなく友好度で。数は仮。主人公との友好度は 15 から始まるので、少し話した相手なら届く） */
  lookoutAccept: 20,
  /** 仮：抜け道の話に乗る友好度 */
  mateFriend: 40,
  /** 仮：奈落棟を離れている晩ごとに、布で隠した穴が見つかる見込み（上限つき） */
  awayRisk: 0.15,
  awayRiskMax: 0.6,
  /** 仮：盗まれた人が、奈落棟の人へ向ける疑い（信用と好感が下がる） */
  suspectTrust: 8,
  suspectLike: 4,
  /** 仮：分け前が 0 枚だった相方の不満 */
  grudgeLike: 12,
  grudgeTrust: 15,
  grudgeFriend: 10,
  /** 型と自作の鍵の上限（本人：表と裏で 2 つ） */
  keyMax: 2,
} as const;

export const ESC_ITEM = {
  wire: 'ESC_WIRE',
  oldKey: 'ESC_OLDKEY',
  soap: 'ESC_SOAP',
  moldSoap: 'ESC_SOAP_MOLD',
  candle: 'ESC_CANDLE',
  knife: 'ESC_KNIFE',
  cloth: 'ESC_CLOTH',
} as const;
export const copyKey = (n: number) => `ESC_COPY_${n}`;
export const realKey = (n: number) => `ESC_REAL_${n}`;
/** 持ち物の一覧に出す順（手帳の「持ち物」） */
export const ESC_ITEM_ORDER = [ESC_ITEM.wire, ESC_ITEM.oldKey, ESC_ITEM.soap, ESC_ITEM.moldSoap, ESC_ITEM.candle, ESC_ITEM.knife, ESC_ITEM.cloth, ...[1, 2, 3, 4].map(copyKey), ...[1, 2, 3, 4].map(realKey)];
/** 持ち物の名前 */
export function escItemName(id: string): string {
  const m = /^ESC_(COPY|REAL)_(\d)$/.exec(id);
  if (m) return t(m[1] === 'COPY' ? 'esc.item.copy' : 'esc.item.real', { n: m[2] });
  return t(`esc.item.${id}`);
}
/** 持ち物の絵（ui/escape/） */
export function escItemArt(id: string): string | null {
  if (id.startsWith('ESC_COPY_')) return 'ui/escape/esc_copykey';
  if (id.startsWith('ESC_REAL_')) return 'ui/escape/esc_realkey';
  const m: Record<string, string> = { ESC_WIRE: 'wire', ESC_OLDKEY: 'oldkey', ESC_SOAP: 'soap', ESC_SOAP_MOLD: 'soap_mold', ESC_CANDLE: 'candle', ESC_KNIFE: 'knife', ESC_CLOTH: 'cloth' };
  return m[id] ? `ui/escape/esc_${m[id]}` : null;
}

/** 抜け出しで通る部屋（world/maps.ts） */
export const ESC_ROOMS = ['esc_gap', 'esc_under'] as const;
export const isEscRoom = (roomId: string) => (ESC_ROOMS as readonly string[]).includes(roomId);

const F = (s: GameState) => s.flags;
const num = (v: unknown) => Number(v ?? 0) || 0;
const items = (s: GameState) => s.actors.hero.items;
export const takeItem = (s: GameState, id: string) => { delete items(s)[id]; };

// ---------------- 房と番号 ----------------

/** 房の番号（1〜4）と、その房の id */
export const cellNo = (cellId: string): number => CELLS.findIndex((c) => c.cell.id === cellId) + 1;
export const cellIdOf = (n: number): string | undefined => CELLS[n - 1]?.cell.id;
/** 主人公がいま自分の房（1 番）を持っているか（奈落棟の晩） */
export function heroInCellOne(s: GameState): boolean {
  if (s.actors.hero.house !== 'prison') return false;
  homeOf(s, 'hero');
  return cellOf(s, 'hero')?.cell.id === CELLS[0]?.cell.id;
}
/** その房に寝ている NPC */
export function cellOccupant(s: GameState, n: number): NpcId | null {
  const c = CELLS[n - 1];
  if (!c) return null;
  for (const id of aliveNpcs(s)) if (s.actors[id].house === 'prison' && (homeOf(s, id), cellOf(s, id))?.cell.id === c.cell.id) return id;
  return null;
}

// ---------------- ① 針金 ② 古い鍵 ④ 石鹸 ⑤ ろうそく ⑨ バターナイフ・布 ----------------

/** 1 回だけ拾える物。拾えたら true */
export function pickOnce(s: GameState, key: 'wire' | 'soap' | 'candle' | 'knife'): boolean {
  if (!claimOnce(s, `esc:${key}`)) return false;
  giveItem(s, ESC_ITEM[key]);
  if (key === 'candle') F(s).escCandle = true;
  return true;
}
export const picked = (s: GameState, key: 'wire' | 'soap' | 'candle' | 'knife') => s.claimed.includes(`esc:${key}`);

/**
 * 布を取れる所：会話の一角のついたてと、共同牢の両端の壁（2026-12-24 本人「両端の壁にかかっている布も取れるようにして」）。
 * 旗が立つと、布を外した絵になる（data/prison_table4.json）。持てるのは 1 枚ずつ。
 * 外した布は戻らない：1 つの大会で 3 回まで（12-24 本人「布は戻らないようにしよう。壁２つと立て掛けから１つで3回取れるから問題ない」）
 */
export const CLOTH_FLAG = { screen: 'escCloth', left: 'escClothL', right: 'escClothR' } as const;
export type ClothSpot = keyof typeof CLOTH_FLAG;
export const clothTaken = (s: GameState, at: ClothSpot): boolean => !!F(s)[CLOTH_FLAG[at]];
/** 布を外して持つ。もう外してあるか、布を持っていれば false */
export function takeCloth(s: GameState, at: ClothSpot): boolean {
  if (clothTaken(s, at) || !giveItem(s, ESC_ITEM.cloth)) return false;
  F(s)[CLOTH_FLAG[at]] = true;
  return true;
}

/** 針金で排水溝の古い鍵をすくう */
export function fishKey(s: GameState): boolean {
  if (F(s).drainKeyTaken || !hasItem(s, ESC_ITEM.wire)) return false;
  F(s).drainKeyTaken = true;
  giveItem(s, ESC_ITEM.oldKey);
  return true;
}

/** 古い鍵で詰所の右の扉を開ける（開いたまま） */
export function openGuardDoor(s: GameState): boolean {
  if (F(s).escDoor || !hasItem(s, ESC_ITEM.oldKey)) return false;
  F(s).escDoor = true;
  return true;
}

// ---------------- ③ 鍵掛け ⑥⑦ 型 ⑧ 自作の鍵 ----------------

export const moldsOf = (s: GameState): number[] => String(F(s).escMolds ?? '').split(',').filter(Boolean).map(Number);
/** 石鹸に n 番の鍵の型を取る（表と裏で 2 つまで） */
export function takeMold(s: GameState, n: number): boolean {
  const m = moldsOf(s);
  if (m.includes(n) || m.length >= ESC.keyMax) return false;
  if (!hasItem(s, ESC_ITEM.soap) && !hasItem(s, ESC_ITEM.moldSoap)) return false;
  takeItem(s, ESC_ITEM.soap);
  giveItem(s, ESC_ITEM.moldSoap);
  F(s).escMolds = [...m, n].join(',');
  return true;
}
/** 鍵掛けから本物の鍵を持ち出す・戻す */
export function takeReal(s: GameState, n: number): void { giveItem(s, realKey(n)); }
export function returnReal(s: GameState, n: number): void { takeItem(s, realKey(n)); }
export const realKeysHeld = (s: GameState): number[] => [1, 2, 3, 4].filter((n) => hasItem(s, realKey(n)));

export type CraftLack = 'mold' | 'candle' | 'wire';
/** 自作の鍵に足りない物 */
export function craftLacks(s: GameState): CraftLack[] {
  const out: CraftLack[] = [];
  if (!hasItem(s, ESC_ITEM.moldSoap) || !moldsOf(s).length) out.push('mold');
  if (!hasItem(s, ESC_ITEM.candle)) out.push('candle');
  if (!hasItem(s, ESC_ITEM.wire)) out.push('wire');
  return out;
}
/** 型の石鹸にろうを流し、針金を芯にして、型の番号の鍵を作る（石鹸とろうそくは使い切る）。作れた番号 */
export function craftKeys(s: GameState): number[] {
  if (craftLacks(s).length) return [];
  const made = moldsOf(s).slice(0, ESC.keyMax);
  for (const n of made) giveItem(s, copyKey(n));
  takeItem(s, ESC_ITEM.moldSoap);
  takeItem(s, ESC_ITEM.candle);
  F(s).escMolds = '';
  return made;
}
export const copyKeysHeld = (s: GameState): number[] => [1, 2, 3, 4].filter((n) => hasItem(s, copyKey(n)));

/**
 * 消灯の点呼：本物の鍵を持ち出していれば、看守に気づかれてメダルをすべて没収（鍵は戻される）。没収した枚数（気づかれなければ null）
 */
export function rollCall(s: GameState): { lost: number; keys: number[] } | null {
  const keys = realKeysHeld(s);
  if (!keys.length) return null;
  for (const n of keys) returnReal(s, n);
  return { lost: confiscate(s, 'esc_rollcall'), keys };
}

/** 主人公のメダルをすべて没収 */
export function confiscate(s: GameState, reason: string): number {
  const n = s.actors.hero.pieces;
  if (n > 0) transfer(s, 'hero', 'host', n, reason);
  return n;
}

// ---------------- ⑨ 壁を削る ----------------

/** 穴の段階：0 まだ、1 半分（1 晩削った）、2 開通 */
export const holeStage = (s: GameState): number => num(F(s).escHole);
export const holeCovered = (s: GameState) => !!F(s).escHoleCovered;
export const digToday = (s: GameState): number => (num(F(s).escDigDay) === s.day ? num(F(s).escDigN) : 0);

export type DigBlock = 'notMine' | 'curfew' | 'knife' | 'open' | 'tomorrow' | 'lookout' | null;
/** いま削れるか（できない理由） */
export function digBlock(s: GameState): DigBlock {
  if (!heroInCellOne(s)) return 'notMine';
  if (holeStage(s) >= ESC.digNights) return 'open';
  if (s.phase === 'curfew') return 'curfew';
  if (!hasItem(s, ESC_ITEM.knife)) return 'knife';
  // 同じ晩に 2 段目まで進めない（本人：1 日では掘れない）
  if (digToday(s) >= ESC.digTaps || (num(F(s).escDigDone) === s.day)) return 'tomorrow';
  if (!lookoutOf(s)) return 'lookout';
  return null;
}

/** 1 回削る。今日の回数と、区切り（10 回）・開通 */
export function digOnce(s: GameState): { n: number; session: boolean; opened: boolean } {
  if (num(F(s).escDigDay) !== s.day) { F(s).escDigDay = s.day; F(s).escDigN = 0; }
  const n = num(F(s).escDigN) + 1;
  F(s).escDigN = n;
  if (n < ESC.digTaps) return { n, session: false, opened: false };
  F(s).escDigDone = s.day;
  const stage = holeStage(s) + 1;
  F(s).escHole = stage;
  F(s).escAway = 0;
  return { n, session: true, opened: stage >= ESC.digNights };
}

/** 布で穴を隠す（布は壁に掛けたまま） */
export function hangCloth(s: GameState): boolean {
  if (!hasItem(s, ESC_ITEM.cloth) || (holeStage(s) === 0 && digToday(s) === 0)) return false;
  takeItem(s, ESC_ITEM.cloth);
  F(s).escHoleCovered = true;
  return true;
}

/** 穴が見つかってふさがれる（削った分は無くなり、布とバターナイフも取り上げられる） */
export function sealHole(s: GameState): void {
  F(s).escHole = 0;
  F(s).escHoleCovered = false;
  F(s).escDigN = 0;
  delete F(s).escDigDone;
  takeItem(s, ESC_ITEM.knife);
  takeItem(s, ESC_ITEM.cloth);
}

// ---------------- 見張り ----------------

export type LookoutVerdict = 'accept' | 'refuse' | 'tattle';
/** 見張りを頼まれた人の返事（本人：友好度 0 は告げ口、1 以上は協力。信用の低い人は断る＝仮） */
export function lookoutVerdict(s: GameState, npc: NpcId): LookoutVerdict {
  if (friendOf(s, npc) < ESC.lookoutFriend) return 'tattle';
  if (friendOf(s, npc) < ESC.lookoutAccept) return 'refuse';
  return 'accept';
}
/** 見張りを頼める人：今夜、奈落棟にいて、共同牢にいる人 */
export function lookoutCandidates(s: GameState): NpcId[] {
  return aliveNpcs(s).filter((id) => s.actors[id].house === 'prison' && s.actors[id].pos.room === 'prison_cells');
}
export function setLookout(s: GameState, npc: NpcId | null): void {
  if (npc) F(s).escLookout = `${s.day}:${npc}`;
  else delete F(s).escLookout;
}
export function lookoutOf(s: GameState): NpcId | null {
  const v = String(F(s).escLookout ?? '');
  const [d, id] = v.split(':');
  if (Number(d) !== s.day || !id) return null;
  const a = s.actors[id as NpcId];
  return a?.alive && a.house === 'prison' && a.pos.room === 'prison_cells' ? (id as NpcId) : null;
}
/** 見張りが立つ所（1 番の房の格子の前） */
export const LOOKOUT_SPOT = { x: 10, y: 9 } as const;

// ---------------- ⑩ 消灯後の抜け出し ----------------

/** 消灯後に穴を通れるか（開通していて、自分の房） */
export const holeWayOpen = (s: GameState) => s.phase === 'curfew' && holeStage(s) >= ESC.digNights && heroInCellOne(s);
/** 房の格子を自作の鍵で開けた（その晩だけ。world/cells.ts の gateOpen が見る） */
export const gateKey = (day: number, cellId: string) => `escGate:${day}:${cellId}`;
export function unlockGate(s: GameState, n: number): boolean {
  const id = cellIdOf(n);
  if (!id || !hasItem(s, copyKey(n))) return false;
  F(s)[gateKey(s.day, id)] = true;
  return true;
}
export const gateUnlocked = (s: GameState, cellId: string) => !!F(s)[gateKey(s.day, cellId)];

/** 今夜の相方 */
export function mateOf(s: GameState): NpcId | null {
  const [d, id] = String(F(s).escMate ?? '').split(':');
  return Number(d) === s.day && id && s.actors[id as NpcId]?.alive ? (id as NpcId) : null;
}
/** 抜け道の話に乗るか（仮：友好度 40 以上） */
export const mateAgrees = (s: GameState, npc: NpcId) => friendOf(s, npc) >= ESC.mateFriend;
export function setMate(s: GameState, npc: NpcId): void { F(s).escMate = `${s.day}:${npc}`; }

/** 抜け出しの部屋に入れるか（world/access.ts）：消灯後、穴が開通していて、主人公と今夜の相方だけ */
export function escapeAllowed(s: GameState, who: CharId): boolean {
  if (!holeWayOpen(s)) return false;
  return who === 'hero' || who === mateOf(s);
}

// ---------------- 床下でメダルを盗む ----------------

const stoleKey = (day: number) => `escStole:${day}`;
export function stolenMap(s: GameState, day = s.day): Record<string, number> {
  try { return JSON.parse(String(F(s)[stoleKey(day)] ?? '{}')) as Record<string, number>; } catch { return {}; }
}
export const stolenTotal = (s: GameState, day = s.day) => Object.values(stolenMap(s, day)).reduce((a, b) => a + b, 0);
/** その人からあと何枚盗めるか（持ち分の半分まで、1 晩 5 枚まで） */
export function stealable(s: GameState, npc: NpcId): number {
  const a = s.actors[npc];
  if (!a?.alive) return 0;
  const already = stolenMap(s)[npc] ?? 0;
  const half = Math.floor((a.pieces + already) / 2) - already;
  return Math.max(0, Math.min(half, ESC.stealCap - stolenTotal(s), a.pieces));
}
export function steal(s: GameState, npc: NpcId, n: number): number {
  const k = Math.min(n, stealable(s, npc));
  if (k <= 0) return 0;
  transfer(s, npc, 'hero', k, 'esc_steal');
  const m = stolenMap(s);
  m[npc] = (m[npc] ?? 0) + k;
  F(s)[stoleKey(s.day)] = JSON.stringify(m);
  return k;
}
/** 床下の n 番目の区画の真上の個室と、その持ち主（生活棟で寝ている人だけ） */
export function underOwner(s: GameState, i: number): NpcId | null {
  const r = LIVING_ROOMS[i];
  if (!r) return null;
  const o = ownerOfRoom(s, r.room);
  return o && o !== 'hero' && s.actors[o].house === 'living' ? (o as NpcId) : null;
}

/** 房へ戻って相方に分ける（本人：1 枚以上なら文句を言わない）。0 枚だと不満が残る */
export function shareWithMate(s: GameState, n: number): 'ok' | 'grudge' | null {
  const mate = mateOf(s);
  if (!mate || F(s)[`escShared:${s.day}`]) return null;
  F(s)[`escShared:${s.day}`] = true;
  const k = Math.max(0, Math.min(n, s.actors.hero.pieces));
  if (k > 0) { transfer(s, 'hero', mate, k, 'esc_share'); return 'ok'; }
  adjustRel(s, mate, 'hero', { like: -ESC.grudgeLike, trust: -ESC.grudgeTrust });
  addFriend(s, 'hero', mate, -ESC.grudgeFriend, 'escShare');
  return 'grudge';
}
export const sharedTonight = (s: GameState) => !!F(s)[`escShared:${s.day}`];

// ---------------- 翌朝 ----------------

export interface EscMorning {
  /** 穴が見つかった（ふさがれ、メダルを没収）。away は奈落棟にいなかった晩に見つかった */
  sealed?: { lost: number; away: boolean };
  /** 盗まれたと気づいた人（多く盗まれた順）と枚数 */
  victims: { id: NpcId; n: number }[];
}

/**
 * 朝の見回りと、盗まれた人の気づき（core の startMorning の後。day は新しい日）。
 * prisonLast：昨夜、奈落棟で寝た人（主人公を含む。疑われる側）
 */
export function escapeMorning(s: GameState, rng: Rng, prisonLast: CharId[]): EscMorning {
  const out: EscMorning = { victims: [] };
  const y = s.day - 1;
  const heroAway = !prisonLast.includes('hero');
  // 削った跡：穴が半分以上か、昨夜に削りかけた
  if (holeStage(s) > 0 || (num(F(s).escDigDay) === y && num(F(s).escDigN) > 0)) {
    if (heroAway) {
      F(s).escAway = num(F(s).escAway) + 1;
      if (rng.chance(Math.min(ESC.awayRiskMax, ESC.awayRisk * num(F(s).escAway)))) {
        sealHole(s);
        out.sealed = { lost: confiscate(s, 'esc_sealed'), away: true };
      }
    } else if (!holeCovered(s)) {
      sealHole(s);
      out.sealed = { lost: confiscate(s, 'esc_sealed'), away: false };
    } else F(s).escAway = 0;
  }
  const m = stolenMap(s, y);
  const victims = Object.entries(m).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id: id as NpcId, n }));
  if (victims.length && !F(s)[`escNoticed:${y}`]) {
    F(s)[`escNoticed:${y}`] = true;
    for (const v of victims) {
      if (!s.actors[v.id]?.alive) continue;
      // 床下は奈落棟からしか入れない：昨夜の奈落棟の人みんなが疑われる（主人公だけを名指ししない）
      for (const p of prisonLast) if (p !== v.id && s.actors[p]?.alive) adjustRel(s, v.id, p, { trust: -ESC.suspectTrust, like: -ESC.suspectLike });
    }
    F(s)[`escTheft:${y}`] = victims.map((v) => v.id).join(',');
    out.victims = victims.filter((v) => s.actors[v.id]?.alive);
  }
  return out;
}

/** 朝の番組で流す：前の日に盗まれた人（いちばん多く盗まれた人） */
export function theftVictim(s: GameState, y: number): NpcId | null {
  const v = String(F(s)[`escTheft:${y}`] ?? '').split(',').filter(Boolean)[0];
  return v && s.actors[v as NpcId]?.alive ? (v as NpcId) : null;
}

export { hasItem };

// ---------------- NPC の台詞（data/escape_lines.json、12-21 本人「台詞は各 NPC すべて」） ----------------

export type EscLineKey = 'lookYes' | 'lookNo' | 'lookTattle' | 'lookDone' | 'wake' | 'mateYes' | 'mateNo' | 'lift' | 'shareOk' | 'shareGrudge' | 'victim';
type LineTable = Record<string, Partial<Record<EscLineKey, string[]>>>;
/** その人の台詞（1 つの文字列が 1 つの箱）。表にない人は generic */
export function escLines(npc: string, key: EscLineKey): string[] {
  const L = ESC_LINES as unknown as LineTable;
  return (L[npc]?.[key] ?? L.generic[key] ?? []).map((t) => heroAlt(t));
}
export const escExpr = (key: EscLineKey): string => (ESC_LINES.expr as Record<string, string>)[key] ?? 'normal';
