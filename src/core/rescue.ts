/**
 * 救いの鍵（v11。2026-12-22 本人の決定で、もらったその日しか使えない形に戻した。11-30 の持ち越しは撤回）。
 * DAY 1〜9 のクラウン・マッチの 1 位に 1 本。使えるのは、その日の結果発表の直後だけ。使わなければその場で失効する。
 * 自分には使えない。譲渡はできない。
 * 使うと、奈落棟へ行く予定の 1 人を生活棟へ移し、代わりに生活棟に残る人のうち順位が一番低い人が奈落棟へ行く。
 * 指名された本人は辞退でき、入れ替えられる側は拒否できない。順位報酬は変わらない。
 * 主人公が逆転の鍵（core/reversal.ts）を使うと決めている時に主人公へ使うと、救いの鍵は消えるだけで入れ替えは起きない。
 * 主人公も NPC も同じ関数で判定する（主人公だけが救われやすい、救われにくい、という分岐は置かない）。
 */
import { addFriend, FRIEND, friendOf } from './friendship';
import { t } from '../i18n/i18n';
import { homeOf } from '../world/rooms';
import { PROFILES, type CharId, type NpcId } from '../data/characters';
import { scheduleFor } from '../data/config';
import { recordBetrayal } from '../npc/negotiation';
import { closeReversal, reversalArmed, type ReversalDay } from './reversal';
import { adjustRel, aliveIds, allied, fact, lifeAllies, log, nameOf, publish, rel, shortName } from './state';
import type { GameState } from './types';

/** 救いの鍵が発行される最後の日、使える最後の日（DAY 10 は生活棟が 1 人、DAY 11 は決勝のため発行も使用もしない） */
export const MEDAL_LAST_DAY = 9;

/** 1 本の鍵。発行された日と持ち主。held のまま日をまたいだ物（持ち越せた頃の古いセーブ）は、もう使えない */
export interface Medal {
  day: number;
  holder: CharId;
  status: 'held' | 'used' | 'expired';
  usedDay?: number;
  target?: CharId;
  swapped?: CharId;
}

/** 1 回の使用 */
export interface RescueUse {
  holder: CharId;
  target: CharId;
  swapped: CharId;
}

/** その日の結果発表の場での、救いの鍵の使用の進み具合（途中で保存して再開しても、二重に使われず、順番も崩れない） */
export interface RescueDay {
  /** 使うかを決める人（その日の 1 位だけ。持ち越せた頃の古いセーブには 2 人以上いることがある） */
  order: CharId[];
  /** 決め終えた人 */
  acted: CharId[];
  /** 使われた順の記録 */
  uses: RescueUse[];
  /** その日に救われた人（後の救いの鍵で奈落棟へ戻されない） */
  saved: CharId[];
  /** 持ち主ごとの、指名したが辞退された人 */
  declined: Partial<Record<CharId, CharId[]>>;
  /** 全員が決め終えた */
  done: boolean;
  /** 主人公の逆転の鍵（使うかを決めた時から） */
  reversal?: ReversalDay;
}

/** 古い記録（DAY ごとに 1 枚、当日限り）。古いセーブの読み込みと掲示板の直しにだけ使う */
export interface RescueState {
  holder: CharId;
  status: 'pending' | 'used' | 'forgone';
  target?: CharId;
  swapped?: CharId;
  declined: CharId[];
}

export interface RescuePromise {
  /** 救いの鍵を持っていたら救うと約束した人 */
  from: CharId;
  to: CharId;
}

export const medalIssued = (day: number) => day >= 1 && day <= MEDAL_LAST_DAY;

/** 全員の救いの鍵。古いセーブ（当日限りの頃）は、その日の記録から作り直す */
export function medals(state: GameState): Medal[] {
  if (state.medals) return state.medals;
  const list: Medal[] = [];
  const old = [...state.history.map((d) => ({ day: d.day, r: d.rescue })), { day: state.day, r: state.today.rescue }];
  for (const { day, r } of old) {
    if (!r || list.some((m) => m.day === day)) continue;
    if (r.status === 'used') list.push({ day, holder: r.holder, status: 'used', usedDay: day, target: r.target, swapped: r.swapped });
    else list.push({ day, holder: r.holder, status: r.status === 'pending' && day === state.day ? 'held' : 'expired' });
  }
  state.medals = list;
  return list;
}

const usableToday = (state: GameState, m: Medal, id: CharId) => m.holder === id && m.status === 'held' && m.day === state.day;

/** id がいま、使える救いの鍵を持っているか（今日もらった物だけ） */
export const holdsRescue = (state: GameState, id: CharId): boolean => !!state.actors[id]?.alive && medals(state).some((m) => usableToday(state, m, id));

/** 仮配属（クラウン・マッチの順位だけで決まる、救いの鍵使用前の棟分け） */
export function provisional(state: GameState): { living: CharId[]; prison: CharId[]; lowestLiving: CharId | null } {
  const ranking = state.today.mainRanking ?? [];
  const nPrison = scheduleFor(state.day).prison;
  const living = ranking.slice(0, ranking.length - nPrison);
  const prison = ranking.slice(ranking.length - nPrison);
  return { living, prison, lowestLiving: living.length >= 2 ? living[living.length - 1] : null };
}

/** 今日の救いの鍵を 1 位に渡す。順位確定の直後に呼ぶ（二重発行しない）。渡した救いの鍵を返す */
export function issueMedal(state: GameState): Medal | null {
  const ranking = state.today.mainRanking ?? [];
  if (!medalIssued(state.day) || !ranking.length) return null;
  const list = medals(state);
  const have = list.find((m) => m.day === state.day);
  if (have) return have;
  const m: Medal = { day: state.day, holder: ranking[0], status: 'held' };
  list.push(m);
  fact(state, 'medal_issued', [ranking[0]], `${nameOf(state, ranking[0])}が救いの鍵を得た`, {});
  return m;
}

/** 結果発表の場を始める（何度呼んでも同じものを返す） */
export function startRescueDay(state: GameState): RescueDay | null {
  if (state.today.rescueDay) return state.today.rescueDay;
  const ranking = state.today.mainRanking ?? [];
  if (!medalIssued(state.day) || !ranking.length) return null;
  issueMedal(state);
  expireRescue(state, (m) => m.day !== state.day);
  const order = ranking.filter((id) => holdsRescue(state, id));
  const day: RescueDay = { order, acted: [], uses: [], saved: [], declined: {}, done: false };
  state.today.rescueDay = day;
  finishIfDone(state);
  return day;
}

/** 次に決める人（いなければ null） */
export function currentHolder(state: GameState): CharId | null {
  const d = state.today.rescueDay;
  if (!d || d.done) return null;
  return d.order.find((id) => !d.acted.includes(id) && holdsRescue(state, id)) ?? null;
}

function expireRescue(state: GameState, which: (m: Medal) => boolean): void {
  for (const m of medals(state)) if (m.status === 'held' && which(m)) m.status = 'expired';
}

/** 決め終えたら閉じる。使わなかった救いの鍵は、その場で失効する */
function finishIfDone(state: GameState): void {
  const d = state.today.rescueDay;
  if (!d || d.done || currentHolder(state)) return;
  d.done = true;
  expireRescue(state, () => true);
}

const rankIndex = (state: GameState, id: CharId) => {
  const i = (state.today.mainRanking ?? []).indexOf(id);
  return i < 0 ? 999 : i;
};

/** いま使った時に、代わりに奈落棟へ行く人：生活棟に残る人のうち順位が一番低い人（その日に救われた人を除く） */
export function swapVictim(state: GameState): CharId | null {
  const saved = state.today.rescueDay?.saved ?? [];
  const living = aliveIds(state).filter((id) => state.actors[id].house === 'living' && !saved.includes(id));
  if (!living.length) return null;
  return living.sort((a, b) => rankIndex(state, b) - rankIndex(state, a))[0];
}

/** holder が指名できる相手（いま奈落棟へ行く予定で、本人でなく、今日 holder の指名を辞退していない人） */
export function rescueCandidates(state: GameState, holder: CharId | null = currentHolder(state)): CharId[] {
  const d = state.today.rescueDay;
  if (!d || d.done || !holder || holder !== currentHolder(state) || !swapVictim(state)) return [];
  const declined = d.declined[holder] ?? [];
  return (state.today.mainRanking ?? []).filter((id) => state.actors[id]?.alive && state.actors[id].house === 'prison' && id !== holder && !declined.includes(id));
}

/** 使えない理由。使えるなら null */
export function rescueError(state: GameState, holder: CharId, target: CharId): string | null {
  const d = state.today.rescueDay;
  if (!medalIssued(state.day) || !d) return 'この日は救いの鍵を使えない';
  if (!holdsRescue(state, holder)) return '救いの鍵を持っていない';
  if (d.acted.includes(holder)) return '今日はもう決めた';
  if (currentHolder(state) !== holder) return 'まだ順番ではない';
  if (holder === target) return '自分には使えない';
  if (!state.actors[target]?.alive) return '対象がいない';
  if (!swapVictim(state)) return '入れ替える相手がいない';
  if (!rescueCandidates(state, holder).includes(target)) return '奈落棟へ行く予定の人だけを指名できる';
  return null;
}

const promisesOf = (state: GameState): RescuePromise[] => state.today.rescuePromises ?? [];

export function promised(state: GameState, from: CharId, to: CharId): boolean {
  return promisesOf(state).some((p) => p.from === from && p.to === to);
}

/** 救済の約束を記録する（履行は強制されない） */
export function promiseRescue(state: GameState, from: CharId, to: CharId): void {
  if (from === to || promised(state, from, to)) return;
  state.today.rescuePromises = [...promisesOf(state), { from, to }];
  fact(state, 'rescue_promise', [from, to], `${nameOf(state, from)}が${nameOf(state, to)}に救済を約束`, {});
}

const personality = (id: CharId) => (id === 'hero' ? null : PROFILES[id]?.personality ?? null);

/**
 * 救いの鍵を持つ NPC が主人公を見る時の、友好度の重み（2026-12-24。友好度 70 くらいで同盟の仲間と同じ重さ）。
 * 主人公を救う時も、主人公を身代わりにする時も同じだけ効く。友好度 0 なら何も足さない
 */
const RESCUE_FRIEND = 0.35;

/** holder から見た相手の大切さ */
function bond(state: GameState, holder: CharId, other: CharId): number {
  const r = rel(state, holder, other);
  return r.like * 0.5 + r.trust * 0.25 + r.debt * 0.5 - r.hostility * 0.6 - r.wary * 0.15 + (allied(state, holder, other, ['alliance']) || lifeAllies(state, holder).includes(other) ? 25 : 0)
    + (other === 'hero' && holder !== 'hero' ? friendOf(state, holder) * RESCUE_FRIEND : 0);
}

/** holder が target を救い、swapped を奈落棟へ送ることの望ましさ */
export function rescueScore(state: GameState, holder: CharId, target: CharId, swapped: CharId): number {
  const p = personality(holder);
  const loyalty = p?.loyalty ?? 50;
  const morality = p?.morality ?? 50;
  const ambition = p?.ambition ?? 50;
  const threat = (rel(state, holder, swapped).threat - rel(state, holder, target).threat) * 0.2 * (0.5 + ambition / 100);
  const promise = promised(state, holder, target) ? 15 + loyalty * 0.35 : 0;
  // 関係の薄い相手を突き落とすことへのためらい（道徳心が高いほど大きい）
  const reluctance = 6 + morality * 0.12;
  return bond(state, holder, target) - bond(state, holder, swapped) * 0.8 + threat + promise - reluctance;
}

/** NPC が救いの鍵を使うなら誰を救うか。使わないなら null。自分が奈落棟へ行く使い方はしない */
export function npcChooseRescue(state: GameState, holder: NpcId): CharId | null {
  const swapped = swapVictim(state);
  if (!swapped || swapped === holder) return null;
  let best: CharId | null = null;
  let bestScore = 10;
  for (const c of rescueCandidates(state, holder)) {
    const sc = rescueScore(state, holder, c, swapped);
    if (sc > bestScore) { best = c; bestScore = sc; }
  }
  return best;
}

/** 指名された NPC が救済を受けるか。強く嫌っている相手からの救済、親しい人を身代わりにする救済は断ることがある */
export function npcAcceptsRescue(state: GameState, target: NpcId, holder: CharId): boolean {
  const swapped = swapVictim(state);
  const r = rel(state, target, holder);
  if (r.hostility >= 65) return false;
  const p = personality(target);
  if (swapped && swapped !== target) {
    const s = rel(state, target, swapped);
    if (s.like >= 55 && (p?.loyalty ?? 50) >= 65 && (p?.morality ?? 50) >= 60) return false;
  }
  return true;
}

/** 指名された人が辞退した */
export function declineRescue(state: GameState, target: CharId, holder: CharId | null = currentHolder(state)): void {
  const d = state.today.rescueDay;
  if (!d || !holder) return;
  const list = (d.declined[holder] ??= []);
  if (list.includes(target)) return;
  list.push(target);
  fact(state, 'rescue_declined', [target, holder], `${nameOf(state, target)}が救済を辞退`, {});
  adjustRel(state, holder, target, { like: -4 });
}

/** 指名された人のうち、holder が辞退された人 */
export const declinedBy = (state: GameState, holder: CharId): CharId[] => state.today.rescueDay?.declined[holder] ?? [];

function settlePromises(state: GameState, holder: CharId, kept: CharId | null): void {
  for (const p of promisesOf(state)) {
    if (p.from !== holder) continue;
    if (p.to === kept) {
      adjustRel(state, p.to, holder, { trust: 12 });
      continue;
    }
    // 約束した相手が、holder の番の時に奈落棟へ行く予定だったのに救わなかった：約束違反
    if (!state.actors[p.to]?.alive || state.actors[p.to].house !== 'prison') continue;
    if (declinedBy(state, holder).includes(p.to)) continue;
    adjustRel(state, p.to, holder, { trust: -25, like: -15, hostility: 15, wary: 15 });
    recordBetrayal(state, holder, p.to, [p.to], t('tr.rescueBroken', { a: shortName(state, holder), b: shortName(state, p.to) }), 1, 'betrayal');
  }
}

/** 主人公が救いの鍵を使った時、代わりに奈落棟へ回される人の、主人公への友好度の変化 */
export const SWAPPED_FRIEND = -10;

/** 逆転の鍵を使うと決めている主人公に、救いの鍵を使った：救いの鍵は消えるだけ。棟も友好度も動かさない（救おうとした約束は守ったことになる） */
function wasteRescue(state: GameState, holder: CharId): void {
  const d = state.today.rescueDay!;
  settlePromises(state, holder, 'hero');
  Object.assign(medals(state).find((m) => usableToday(state, m, holder))!, { status: 'used', usedDay: state.day, target: 'hero' });
  d.acted.push(holder);
  d.reversal!.wastedBy = holder;
  const text = t('tr.rescueWasted', { day: state.day, holder: nameOf(state, holder), target: nameOf(state, 'hero') });
  fact(state, 'rescue_wasted', [holder, 'hero'], text, { holder });
  log(state, text, 'rescue');
  finishIfDone(state);
}

/** 救いの鍵を使う。棟を入れ替え、出来事と関係の変化を記録する。入れ替えられた人を返す（逆転の鍵とぶつかって消えた時は null） */
export function applyRescue(state: GameState, holder: CharId, target: CharId): CharId | null {
  startRescueDay(state);
  const err = rescueError(state, holder, target);
  if (err) throw new Error(`救いの鍵：${err}`);
  if (target === 'hero' && reversalArmed(state)) { wasteRescue(state, holder); return null; }
  const d = state.today.rescueDay!;
  const swapped = swapVictim(state)!;
  const medal = medals(state).find((m) => usableToday(state, m, holder))!;
  // 約束の判定は入れ替え前の配属で行う（救った相手以外で、奈落棟へ行く予定だった約束の相手を裏切ったか）
  settlePromises(state, holder, target);
  state.actors[target].house = 'living';
  state.actors[swapped].house = 'prison';
  // 個室も入れ替える（先に救われた人が奈落棟の部屋を空ける）
  homeOf(state, target);
  homeOf(state, swapped);
  medal.status = 'used';
  medal.usedDay = state.day;
  medal.target = target;
  medal.swapped = swapped;
  d.uses.push({ holder, target, swapped });
  d.saved.push(target);
  d.acted.push(holder);
  adjustRel(state, target, holder, { debt: 35, like: 20, trust: 15 });
  addFriend(state, target, holder, FRIEND.gain.rescue, `rescue:${state.day}:${holder}`);
  // 主人公が使った時、代わりに奈落棟へ回される人は主人公への友好度が下がる（結果の画面で増減を見せる。2026-11-30）
  if (holder === 'hero' && swapped !== 'hero') addFriend(state, swapped, holder, SWAPPED_FRIEND, `rescueSwapped:${state.day}`);
  if (swapped !== holder) {
    adjustRel(state, holder, target, { like: 6 });
    adjustRel(state, swapped, holder, { hostility: 30, like: -25, wary: 20, trust: -15 });
    adjustRel(state, swapped, target, { like: -8, wary: 6 });
  } else adjustRel(state, target, holder, { like: 15, trust: 10 });
  for (const id of aliveIds(state)) {
    if (id === holder || id === target || id === swapped) continue;
    // 見ていた人は、2 人が組んでいると受け取る
    adjustRel(state, id, holder, { wary: 5 });
    adjustRel(state, id, target, { wary: 3 });
  }
  const text = t('tr.rescueUsed', { day: state.day, holder: nameOf(state, holder), target: nameOf(state, target), swapped: nameOf(state, swapped) });
  fact(state, 'rescue', [holder, target, swapped], text, { holder, target, swapped });
  publish(state, { kind: 'result', text, truth: true, about: [holder, target, swapped], value: 0, tags: ['result', 'rescue'] });
  // 掲示板の「奈落棟：」の一覧も入れ替え後の名前にする（結末画面と掲示板が救済前の名前のままにならないように）
  for (const b of state.board) if (b.day === state.day) b.text = swapPrisonName(b.text, nameOf(state, target), nameOf(state, swapped));
  state.board.push({ day: state.day, text });
  log(state, text, 'rescue');
  finishIfDone(state);
  return swapped;
}

/** 使わない（救いの鍵はその場で失効する） */
export function forgoRescue(state: GameState, holder: CharId): void {
  const d = startRescueDay(state);
  if (!d || d.done || d.acted.includes(holder) || !d.order.includes(holder)) return;
  d.acted.push(holder);
  fact(state, 'rescue_forgone', [holder], `${nameOf(state, holder)}は救いの鍵を使わなかった`, {});
  settlePromises(state, holder, null);
  finishIfDone(state);
}

/** NPC の番の処理。主人公が指名された場合は askHero で本人の意思を確かめる（逆転の鍵を使うと決めている時は聞かない）。入れ替えたら使用の記録を返す */
export async function resolveNpcRescue(state: GameState, holder: NpcId, askHero: (holder: CharId, swapped: CharId) => Promise<boolean>): Promise<RescueUse | null> {
  if (currentHolder(state) !== holder) return null;
  for (let guard = 0; guard < 6; guard++) {
    const target = npcChooseRescue(state, holder);
    if (!target) break;
    const swapped = swapVictim(state)!;
    const ok = target === 'hero' ? reversalArmed(state) || await askHero(holder, swapped) : npcAcceptsRescue(state, target as NpcId, holder);
    if (ok) return applyRescue(state, holder, target) ? state.today.rescueDay!.uses.at(-1)! : null;
    declineRescue(state, target, holder);
  }
  forgoRescue(state, holder);
  return null;
}

/** 画面なしで進める時の処理（自動進行、検証用）。主人公は使わず、主人公が指名されたら受ける */
export function autoRescue(state: GameState): RescueDay | null {
  const d = startRescueDay(state);
  if (!d) return null;
  for (let guard = 0; guard < 40; guard++) {
    const holder = currentHolder(state);
    if (!holder) break;
    if (holder === 'hero') { forgoRescue(state, 'hero'); continue; }
    let used = false;
    for (let g2 = 0; g2 < 6 && !used; g2++) {
      const target = npcChooseRescue(state, holder as NpcId);
      if (!target) break;
      if (target === 'hero' || npcAcceptsRescue(state, target as NpcId, holder)) { applyRescue(state, holder, target); used = true; }
      else declineRescue(state, target, holder);
    }
    if (!used) forgoRescue(state, holder);
  }
  closeReversal(state);
  return d;
}

/** 競技の前に、親しい NPC 同士が救済を約束し合う（主人公も同じ条件で約束の相手になる） */
export function npcRescuePromises(state: GameState): void {
  if (!medalIssued(state.day)) return;
  for (const a of aliveIds(state)) {
    if (a === 'hero') continue;
    for (const b of aliveIds(state)) {
      if (a === b || promised(state, a, b)) continue;
      const r = rel(state, a, b);
      if ((r.like >= 45 && r.trust >= 50) || allied(state, a, b, ['alliance'])) promiseRescue(state, a, b);
    }
  }
}

/** 掲示板の「奈落棟：A、B」の一覧で、救われた人の名前を代わりに送られた人の名前に置き換える（他の文は変えない） */
export function swapPrisonName(text: string, saved: string, sent: string): string {
  // 書いた時の言語の区切りで探す（日本語と英語のどちらで書かれた掲示でも直せる）
  const fmt = [['奈落棟：', '、'], ['Prison Wing: ', ', '], [t('tr.prisonLabel'), t('tr.listSep')]].find(([m]) => text.includes(m));
  if (!fmt) return text;
  const [mark, sep] = fmt;
  const i = text.indexOf(mark);
  const head = text.slice(0, i + mark.length);
  const names = text.slice(i + mark.length).split(sep);
  if (!names.includes(saved) || names.includes(sent)) return text;
  return head + names.map((n) => (n === saved ? sent : n)).join(sep);
}

/** 掲示板の記録を、救いの鍵の入れ替えを反映して返す（入れ替えを反映する前の古いセーブ用。反映済みなら同じ文） */
export function boardTexts(state: GameState): { day: number; text: string }[] {
  return state.board.map((b) => {
    const rec = b.day === state.day ? state.today : state.history[b.day - 1];
    const legacy = rec?.rescue;
    // 逆転の鍵で入れ替えた日は、掲示の名前がもう直してある（救われた人が、その後また奈落棟へ行くこともある）
    if (rec?.rescueDay?.reversal?.swapped) return b;
    const swaps = rec?.rescueDay?.uses.map((u) => [u.target, u.swapped] as const)
      ?? (legacy?.status === 'used' && legacy.target && legacy.swapped ? [[legacy.target, legacy.swapped] as const] : []);
    let text = b.text;
    for (const [saved, sent] of swaps) text = swapPrisonName(text, nameOf(state, saved), nameOf(state, sent));
    return text === b.text ? b : { day: b.day, text };
  });
}
