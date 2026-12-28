/**
 * 終盤（残り4人以下）の生活の決まり（2026-12-24 E6、仮の決めは docs/late_nights.md）。画面には触れない（流れは app/lateNights.ts、台詞は data/late_nights.json）。
 * 棟が分かれると、終盤は主人公の棟に1人しか残らない・誰も残らない時間ができる。多い人数を前提にした出来事はそこでは起きないので、次の場面で埋める。
 * - duel：奈落棟に2人だけの午後。この後どちらか1人が館を出る
 * - table：生活棟に2人だけの夜の食卓
 * - note：奈落棟に1人の夜。夕食の盆の下に、生活棟の人からの紙。返事を書くと、翌日の合流で一言返ってくる
 * - wait：先に決勝を決めた人が、生活棟に1人で待つ午後。番組のスタッフに、誰に上がってきてほしいかを聞かれる
 * - guard・cells・guardNight：奈落棟に1人の朝と夜。看守との短いやり取りと、空いた房（2026-12-28）
 * - rooms：生活棟に1人の夕方。空いた席
 * - 決勝前夜：2人とも生活棟で過ごす（shareFinal）。上がってくる → seats（食卓と、席が空いていった順）→ eve（消灯前の話、app/lifeLate.ts）→ 翌朝の dawn
 * 主人公への補正は無い。動くのは友好度・尊敬・好感だけで、競技の勝ち負けには効かない。
 */
import data from '../data/late_nights.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { FINAL_DAY } from '../data/config';
import { addRespect, friendOf } from './friendship';
import { bigTaken, takeBig } from './nightEvents';
import { lifeFriend } from './life';
import { DEAL_DAYS, duoPraise, finalRival, recallMate, volLines } from './lateVolume';
import { adjustRel, aliveIds, aliveNpcs } from './state';
import { hashString } from './rng';
import type { GameState } from './types';

export const LATE_NIGHTS = {
  /** 決勝に進む2人は、前の夜から同じ棟（生活棟）で過ごす。false にすると、前の形（棟は翌日の集合まで分かれたまま）に戻る */
  shareFinal: true,
  /** この友好度から、親しい人への言い方（決勝前夜の話と同じ） */
  hi: 60,
  friend: 3,
  respect: 3,
  /** 「言わない・黙っている」を選んだ時の、見えない好感 */
  quiet: { like: 3, trust: 3 },
  /** 決勝に上がってきてほしい人として名前を挙げた時の好感（本人が上がってきた時） */
  wish: { like: 4, trust: 2 },
} as const;

type Pair = { lo: string; hi: string };
export type DuelAnswer = 'plain' | 'last' | 'quiet';
export type TableAsk = 'hard' | 'prize' | 'rest';
export type NoteAnswer = 'thanks' | 'fight' | 'none';
export interface LateLines {
  duel: Pair & Record<DuelAnswer, string>;
  table: Pair & Record<TableAsk, string>;
  note: Pair & Record<NoteAnswer, string>;
  arrive: Record<'wish' | 'other' | 'any', string>;
  up: string; night: Pair; dawn: Pair; cam: string;
}
const PEOPLE = (data as unknown as { people: Partial<Record<string, LateLines>> }).people;
/** その人の台詞。書いていない人（外した人など）は undefined で、場面は起きない */
export const lateLines = (npc: NpcId): LateLines | undefined => PEOPLE[npc];
export const lateBand = (s: GameState, npc: NpcId): 'lo' | 'hi' => (friendOf(s, npc) >= LATE_NIGHTS.hi ? 'hi' : 'lo');

export type LateKind = 'duel' | 'table' | 'note' | 'wait' | 'seats' | 'eve' | 'dawn' | 'guard' | 'cells' | 'guardNight' | 'rooms' | 'deal' | 'recall' | 'duo' | 'praise' | 'reunion';
/** 場面の時刻の窓（分）と場所。窓の始まりは「時間を進める」もここで止まる */
export const LATE_WINDOW: Record<LateKind, { phase: GameState['phase']; from: number; to: number; room: string }> = {
  duel: { phase: 'house', from: 15 * 60 + 30, to: 17 * 60, room: 'prison_cells' },
  wait: { phase: 'house', from: 15 * 60 + 30, to: 17 * 60, room: 'dining' },
  table: { phase: 'night', from: 19 * 60 + 35, to: 20 * 60 + 45, room: 'dining' },
  note: { phase: 'night', from: 19 * 60 + 45, to: 22 * 60, room: 'prison_cells' },
  seats: { phase: 'night', from: 19 * 60 + 35, to: 21 * 60, room: 'dining' },
  eve: { phase: 'night', from: 22 * 60 + 45, to: 24 * 60, room: 'dining' },
  dawn: { phase: 'morning', from: 9 * 60 + 15, to: 11 * 60 + 45, room: 'dining' },
  // 2026-12-28 終盤を濃くする場面（core/lateVolume.ts、docs/late_volume.md）
  deal: { phase: 'night', from: 20 * 60 + 40, to: 22 * 60 + 40, room: 'prison_cells' },
  recall: { phase: 'night', from: 21 * 60 + 15, to: 23 * 60, room: 'dining' },
  duo: { phase: 'night', from: 21 * 60 + 15, to: 23 * 60, room: 'dining' },
  praise: { phase: 'morning', from: 8 * 60, to: 11 * 60 + 30, room: 'dining' },
  reunion: { phase: 'morning', from: 10 * 60, to: 11 * 60 + 50, room: 'dining' },
  // 1人で残った時間の場面。1つの場面の後、次まで1時間以上あける
  guard: { phase: 'morning', from: 8 * 60 + 40, to: 9 * 60 + 40, room: 'prison_cells' },
  cells: { phase: 'morning', from: 9 * 60 + 50, to: 10 * 60 + 50, room: 'prison_cells' },
  guardNight: { phase: 'night', from: 22 * 60 + 15, to: 23 * 60 + 15, room: 'prison_cells' },
  rooms: { phase: 'house', from: 17 * 60, to: 17 * 60 + 45, room: 'dining' },
};
const ORDER: LateKind[] = ['duel', 'wait', 'table', 'note', 'deal', 'recall', 'duo', 'seats', 'eve', 'praise', 'dawn', 'reunion', 'guard', 'cells', 'guardNight', 'rooms'];
/** 「時間を進める」を止めない場面（その場で過ごしている時だけ起きる。相手がいないので、飛ばしても失う物は無い） */
const PASSING: ReadonlySet<LateKind> = new Set(['cells', 'guardNight', 'rooms']);
export interface LatePlan { kind: LateKind; npc: NpcId | null; room: string; key: string }

const doneKey = (kind: LateKind, day: number) => `late:${kind}:${day}`;
export const lateDone = (s: GameState, kind: LateKind): void => { s.flags[doneKey(kind, s.day)] = true; };

/** 主人公と同じ棟にいる、生きている人 */
export function wingMates(s: GameState): NpcId[] {
  const prison = s.actors.hero.house === 'prison';
  return aliveNpcs(s).filter((id) => (s.actors[id].house === 'prison') === prison);
}

/** その場面が、今日の今の顔ぶれで起きるか（時刻は見ない）。相手のいる場面は、その人の台詞がある時だけ */
export function latePlan(s: GameState, kind: LateKind): LatePlan | null {
  if (!s.actors.hero.alive || s.phase !== LATE_WINDOW[kind].phase || s.flags[doneKey(kind, s.day)]) return null;
  const prison = s.actors.hero.house === 'prison';
  const mates = wingMates(s);
  const eve = s.day === FINAL_DAY - 1;
  const one = mates.length === 1 && lateLines(mates[0]) ? mates[0] : null;
  const plan = (npc: NpcId | null): LatePlan => ({ kind, npc, room: LATE_WINDOW[kind].room, key: doneKey(kind, s.day) });
  switch (kind) {
    case 'duel': return prison && one ? plan(one) : null;
    case 'wait': return !prison && !mates.length && eve && aliveNpcs(s).length === 2 ? plan(null) : null;
    case 'table': return !prison && one && !eve ? plan(one) : null;
    case 'note': { const from = prison && !mates.length ? noteSender(s) : null; return from ? plan(from) : null; }
    case 'seats': return !prison && one && eve ? plan(one) : null;
    // 消灯前の話は、上がってきた夜だけ（台詞は life_late.json。相手の決まりは core/lifeLate.ts の eveRival）
    case 'eve': return !prison && mates.length === 1 && eve && !s.flags[`eve:${s.day}`] ? plan(mates[0]) : null;
    case 'dawn': return !prison && one && s.day === FINAL_DAY ? plan(one) : null;
    case 'deal': return prison && one && volLines(one) && !s.flags.deal && s.day >= DEAL_DAYS.from && s.day <= DEAL_DAYS.to && !bigTaken(s, 'deal') ? plan(one) : null;
    case 'recall': { const m = !prison && s.day === FINAL_DAY - 3 && !bigTaken(s, 'recall') ? recallMate(s, mates) : null; return m ? plan(m) : null; }
    case 'duo': return !prison && one && volLines(one) && s.day === FINAL_DAY - 2 && !bigTaken(s, 'duo') ? plan(one) : null;
    case 'praise': { const d = !prison ? duoPraise(s) : null; return d && mates.includes(d.npc) ? plan(d.npc) : null; }
    case 'reunion': return !prison && s.day === FINAL_DAY && !s.flags.reunion && finalRival(s) ? plan(finalRival(s)) : null;
    case 'guard': return prison && !mates.length && s.day >= ALONE_DAY ? plan(null) : null;
    case 'cells': return prison && !mates.length && s.day >= ALONE_DAY && traceList(s, 'cell').length ? plan(null) : null;
    case 'guardNight': return prison && !mates.length && s.day >= ALONE_DAY - 1 ? plan(null) : null;
    case 'rooms': return !prison && !mates.length && eve && traceList(s, 'seat').length ? plan(null) : null;
  }
}

/** 夜の始め：今夜の顔ぶれで起きる大きな場面の枠を、先に取っておく（確率で起きる出来事に先を越されて、大会に1度の場面が消えないように） */
export function reserveLate(s: GameState): void {
  const kind = (['deal', 'recall', 'duo'] as const).find((k) => latePlan(s, k));
  if (kind) takeBig(s, kind);
}

/** いまの時刻に始まる場面 */
export function lateDue(s: GameState, minutes: number): LatePlan | null {
  for (const kind of ORDER) {
    const w = LATE_WINDOW[kind];
    if (minutes < w.from || minutes >= w.to) continue;
    const p = latePlan(s, kind);
    if (p) return p;
  }
  return null;
}

/** 残った相手との場面がもうすぐ始まる（か、まだ済んでいない）時間：相手をほかの出来事で別の部屋に待たせない（app/drama.ts） */
export function lateReserved(s: GameState, minutes: number): boolean {
  return ORDER.some((kind) => minutes >= LATE_WINDOW[kind].from - 20 && minutes < LATE_WINDOW[kind].to && kind !== 'note' && !!latePlan(s, kind)?.npc);
}

/** 「時間を進める」を止める時刻（この先の場面の始まり。1つの場面で止まるのは1回だけ）。無ければ null */
export function lateHold(s: GameState, minutes: number): { kind: LateKind; at: number } | null {
  for (const kind of ORDER) {
    const w = LATE_WINDOW[kind];
    if (PASSING.has(kind) || minutes >= w.to || s.flags[`late:held:${kind}:${s.day}`] || !latePlan(s, kind)) continue;
    return { kind, at: Math.max(minutes, w.from) };
  }
  return null;
}
export const lateHeld = (s: GameState, kind: LateKind): void => { s.flags[`late:held:${kind}:${s.day}`] = true; };

// ---------------- 奈落棟に2人 ----------------

export function answerDuel(s: GameState, npc: NpcId, a: DuelAnswer): void {
  if (a === 'plain') addRespect(s, npc, LATE_NIGHTS.respect, `late:duel:${s.day}`);
  else if (a === 'last') lifeFriend(s, npc, LATE_NIGHTS.friend, `late:duel:${npc}`);
  else adjustRel(s, npc, 'hero', LATE_NIGHTS.quiet);
  lateDone(s, 'duel');
}

// ---------------- 2人の食卓 ----------------

const askedKey = (npc: NpcId) => `late:asked:${npc}`;
/** まだ聞いていない話題（前の夜に同じ人と食べていたら、その話は出さない） */
export function tableAsks(s: GameState, npc: NpcId): TableAsk[] {
  const asked = String(s.flags[askedKey(npc)] ?? '').split(',');
  return (['hard', 'prize', 'rest'] as const).filter((x) => !asked.includes(x) && (x !== 'hard' || !!worstGame(s, npc)));
}
/** 同じ人と、前の夜にも2人で食べたか */
export const ateBefore = (s: GameState, npc: NpcId): boolean => !!s.flags[askedKey(npc)];
export function answerTable(s: GameState, npc: NpcId, a: TableAsk, kind: 'table' | 'seats'): void {
  s.flags[askedKey(npc)] = [s.flags[askedKey(npc)], a].filter(Boolean).join(',');
  lifeFriend(s, npc, LATE_NIGHTS.friend, `late:table:${s.day}:${npc}`);
  lateDone(s, kind);
}
/** その人のいちばん順位が悪かったクラウン・マッチの日（下から数えた割合。同じなら新しい日）。競技の id を返す */
export function worstGame(s: GameState, npc: NpcId): string | null {
  let best: { id: string; v: number } | null = null;
  for (const h of s.history) {
    const i = h.mainRanking.indexOf(npc);
    if (!h.main || i < 0 || h.mainRanking.length < 2) continue;
    const v = i / (h.mainRanking.length - 1);
    if (!best || v >= best.v) best = { id: h.main, v };
  }
  return best && best.v >= 0.5 ? best.id : null;
}

// ---------------- 盆の下の紙 ----------------

const senders = (s: GameState): string[] => String(s.flags['late:noteFrom'] ?? '').split(',').filter(Boolean);
/** 紙をくれる人：生活棟にいる人のうち、いちばん親しい人（同じ人からは1回だけ） */
export function noteSender(s: GameState): NpcId | null {
  const sent = senders(s);
  const c = aliveNpcs(s).filter((n) => s.actors[n].house !== 'prison' && lateLines(n) && !sent.includes(n));
  return c.sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b))[0] ?? null;
}
export function answerNote(s: GameState, npc: NpcId, a: NoteAnswer): void {
  if (a === 'thanks') lifeFriend(s, npc, LATE_NIGHTS.friend, `late:note:${npc}`);
  else if (a === 'fight') addRespect(s, npc, LATE_NIGHTS.respect, `late:note:${s.day}`);
  s.flags['late:noteFrom'] = [...senders(s), npc].join(',');
  s.flags['late:noteBack'] = `${s.day + 1}:${npc}:${a}`;
  lateDone(s, 'note');
}
/** 翌日の合流で、紙をくれた人が先に声をかけてくる（1回） */
export function noteGreeter(s: GameState): { npc: NpcId; text: string } | null {
  const [day, id, a] = String(s.flags['late:noteBack'] ?? '').split(':');
  const npc = id as NpcId;
  if (Number(day) !== s.day || !npc) return null;
  delete s.flags['late:noteBack'];
  const l = lateLines(npc);
  return l && s.actors[npc]?.alive ? { npc, text: l.note[a as NoteAnswer] } : null;
}

// ---------------- 1人で残った時間 ----------------

/** 朝の場面はこの日から（奈落マッチを1人で越えた翌朝。夜の見回りは前の日の夜から） */
const ALONE_DAY = 9;
export type GuardAsk = 'gone' | 'up' | 'past' | 'side' | 'quiet';
export type GuardNightAsk = 'sleep' | 'food' | 'up' | 'when' | 'lie';
/** 看守と前にも話したか（言い方と選ぶ文が変わる） */
export const guardMet = (s: GameState, kind: 'guard' | 'guardNight'): boolean => Object.keys(s.flags).some((k) => k.startsWith(`late:${kind}:`) && k !== doneKey(kind, s.day));
export const guardAsks = (s: GameState): GuardAsk[] => (guardMet(s, 'guard') ? ['past', 'side', 'quiet'] : ['gone', 'up', 'quiet']);
export const guardNightAsks = (s: GameState): GuardNightAsk[] => (guardMet(s, 'guardNight') ? ['up', 'when', 'lie'] : ['sleep', 'food', 'lie']);

/** 空いた房・席を見に行ける人（もう見た人は出さない。親しかった順に3人） */
export function traceList(s: GameState, kind: 'cell' | 'seat'): NpcId[] {
  const seen = traceSeen(s, kind);
  const gone = Object.values(s.actors).filter((a) => a.id !== 'hero' && !a.alive && !!lateLines(a.id as NpcId) && !seen.includes(a.id)).map((a) => a.id as NpcId);
  return gone.sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b)).slice(0, 3);
}
const traceSeen = (s: GameState, kind: 'cell' | 'seat'): string[] => String(s.flags[`late:trace:${kind}`] ?? '').split(',').filter(Boolean);
export const noteTrace = (s: GameState, kind: 'cell' | 'seat', npc: NpcId): void => { s.flags[`late:trace:${kind}`] = [...traceSeen(s, kind), npc].join(','); };

// ---------------- 決勝前夜 ----------------

const WISH = 'late:wish';
/** 誰に上がってきてほしいと答えたか（どちらでも＝any） */
export function answerWait(s: GameState, who: NpcId | 'any'): void { s.flags[WISH] = who; lateDone(s, 'wait'); }

/** 決勝の前の夜：奈落棟に残った人を生活棟へ移す。上がってきた人を返す（2人とももう生活棟なら null） */
export function shareFinal(s: GameState): CharId | null {
  if (!LATE_NIGHTS.shareFinal || s.day !== FINAL_DAY - 1 || !s.actors.hero.alive) return null;
  const ids = aliveIds(s);
  if (ids.length !== 2) return null;
  const up = ids.find((id) => s.actors[id].house === 'prison');
  if (!up) return null;
  s.actors[up].house = 'living';
  s.flags['late:up'] = up;
  return up;
}
/** 上がってきた時の一言。待っていた側が言う。名前を聞かれていない時（その場面が起きなかった）は無し */
export function arriveLine(s: GameState, npc: NpcId, up: CharId): string | null {
  const l = lateLines(npc);
  if (!l) return null;
  if (up === 'hero') return l.up;
  const w = s.flags[WISH];
  if (!w) return null;
  if (w === npc) { adjustRel(s, npc, 'hero', LATE_NIGHTS.wish); return l.arrive.wish; }
  return w === 'any' ? l.arrive.any : l.arrive.other;
}

/** 席が空いていった順（脱落した日の順）。残っている人は最後 */
export function seatOrder(s: GameState): { id: CharId; day: number | null }[] {
  const all = Object.values(s.actors).filter((a) => a.id === 'hero' || a.id in NPC_BY_ID);
  return all.map((a) => ({ id: a.id, day: a.alive ? null : a.eliminatedDay ?? 0 }))
    .sort((a, b) => (a.day ?? 99) - (b.day ?? 99) || (hashString(`${s.seed}:${a.id}`) - hashString(`${s.seed}:${b.id}`)));
}
