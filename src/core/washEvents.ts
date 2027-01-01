/**
 * シャワー・トイレの小さな出来事（2026-12-05 本人「全て採用、もっと入れて。男も女も。日別で横展開」）。
 * 同性どうし・男女に関係ない物と、異性の 2 つ（湯上がりの鉢合わせ・トイレの鍵が壊れて出られない。2026-12-05 本人が要点に OK）。
 * 異性用の部屋へ入ってしまった時の鉢合わせは、前からある core/life.ts の mishap。
 * - シャワー：順番待ち（譲ると相手の小さな習慣が聞ける）・ぬるいお湯・朝の鏡の取り合い・最後のタオル・忘れ物
 * - トイレ：壊れた個室を直す・紙がない・洗面台の立ち話・試合前の行列
 * 起きるのはシャワーとトイレでそれぞれ 1 日 1 つまで。同じ出来事は続けない（まだ見ていない物から）。
 * 段：DAY1 は全員まだ他人行儀（first）、DAY2 からは友好度で cool・mid・close（仲良し段）。行は人ごと → 話し方の順。
 * 台詞は data/wash_events.json（声なし）、流れは app/washEvents.ts。
 */
import { noteWashOutcome } from './afterEvents';
import { heroLovers, loverEventDue } from './lover';
import data from '../data/wash_events.json';
import type { CharId, NpcId } from '../data/characters';
import { SPEECH_STYLE, YOU } from '../npc/speech';
import { addFriend, addRespect, distTier, friendOf, isClose } from './friendship';
import { addInfo, adjustRel, learn, shortName } from './state';
import { wingNpcs } from './lifeScenes';
import { CLOCK, clockMinutes } from './clock';
import { Rng } from './rng';
import type { GameState } from './types';
import { genderOf } from '../world/access';
import { cubicleOf, toiletRoomFor } from '../world/toilet';
import { engaged, inCubicle, summonable } from '../world/presence';
import { HIDDEN } from '../data/characters';

export type WashKind = 'shower' | 'toilet';
export type WashId = 'sh_queue' | 'sh_lukewarm' | 'sh_mirror' | 'sh_towel' | 'sh_forgot' | 'wc_broken' | 'wc_paper' | 'wc_sink' | 'wc_line' | 'x_bump' | 'x_stuck' | 'lv_shower' | 'lv_toilet';
export type Tier = 'first' | 'cool' | 'mid' | 'close';

type ByStyle = Record<string, string>;
type ByTier = Partial<Record<Tier | 'warm', ByStyle>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const WASH = data as unknown as Record<WashId, any> & { note: string };

/** 出来事が起きる前室（男女の内部にいる時も、その前室の出来事として扱う） */
export const WASH_ROOMS: Record<string, WashKind> = {
  shower_vestibule: 'shower', shower_male: 'shower', shower_female: 'shower',
  prison_shower: 'shower', prison_shower_male: 'shower', prison_shower_female: 'shower',
  toilet_vestibule: 'toilet', toilet_male: 'toilet', toilet_female: 'toilet',
  prison_toilet: 'toilet', prison_toilet_male: 'toilet', prison_toilet_female: 'toilet',
};
const GROUP: Record<string, string[]> = {
  shower_vestibule: ['shower_vestibule', 'shower_male', 'shower_female'],
  prison_shower: ['prison_shower', 'prison_shower_male', 'prison_shower_female'],
  toilet_vestibule: ['toilet_vestibule', 'toilet_male', 'toilet_female'],
  prison_toilet: ['prison_toilet', 'prison_toilet_male', 'prison_toilet_female'],
};
/** その部屋の前室 */
export const vestibuleOf = (room: string): string => Object.keys(GROUP).find((v) => GROUP[v].includes(room)) ?? room;

const v = (id: CharId, k: string): number => ((HIDDEN[id] ?? {}) as Record<string, number>)[k] ?? 5;
const styleOf = (id: CharId): string => SPEECH_STYLE[id] ?? 'casual';

/**
 * 色恋の度合い（2026-12-02 本人：エミリー＝なし、ヘレナ＝男嫌いでなし、クロエ＝人として興味、ココ＝少し、ロザリー＝一番強め）。
 * 0〜3
 */
export const ROMANCE: Record<string, number> = {
  npc_11_kisaragi: 3, npc_03_kurose: 2, npc_05_shiraishi: 1, npc_09_asahina: 0, npc_15_helena: 0,
  // 追加の 5 人（2026-12-09 本人案：ランス3・セリーヌ3・ユリア2・アレン1・マレーネ0）
  npc_18_lance: 3, npc_19_celine: 3, npc_16_yulia: 2, npc_17_allen: 1, npc_20_marlene: 0,
  // 男性は 2026-12-05 本人の決定：一番強いのがリチャード、次がダニー。フェリックス・マイク・ヴィクターが中くらい、レオンとアルバートはなし。
  // 2026-12-16 本人「マイクをもう少し女に行くように」でマイクを 1→2（arrow_night.json の romance も 0.5→0.7）
  // 2026-12-17 本人：ワット・レックス・モニカは 3 人とも 3。ワット＝女性に行くがモテない（品よく慌てる形）、
  // レックス＝強引に迫る、モニカ＝自分から男に行く。ランスはふつうにモテて二股・三股
  npc_24_watt: 3, npc_25_rex: 3, npc_26_monica: 3,
  // 2 周目の 4 人は恋人にならない（2026-12-23 仮の決め）
  npc_21_noir: 0, npc_22_niveal: 0, npc_02_julius: 0, npc_23_sebastian: 0,
  npc_04_mido: 3, npc_07_tachibana: 2, npc_10_kujo: 1, npc_06_kiryu: 2, npc_08_dojima: 1, npc_02_kanzaki: 0, npc_12_kuze: 0,
};
/** 男性に壁を作る人（主人公が男性の時、ほめ言葉が逆効果） */
const WALL_TO_MEN = new Set(['npc_15_helena']);
/** 異性の出来事で、その人と何回目か */
export const xCount = (s: GameState, id: WashId, n: NpcId): number => Number(s.flags[`${id}:${n}`] ?? 0);

/** 鍵が壊れて出られない時、中に入るのを許すか（友好度が高い・色恋がある・2 回目で気心が知れている。ヘレナは男性を入れない） */
export function stuckLetsIn(s: GameState, n: NpcId): boolean {
  if (!WASH.x_stuck.people[n]?.ok) return false;
  const f = friendOf(s, n);
  return f >= 40 || ((ROMANCE[n] ?? 0) >= 2 && f >= 25) || (n === 'npc_09_asahina' && f >= 25) || (xCount(s, 'x_stuck', n) >= 1 && f >= 30);
}
/** 出られない人と同じ性別で、呼びに行ける人 */
export function stuckHelper(s: GameState, n: NpcId): NpcId | undefined {
  return wingNpcs(s).filter((x) => x !== n && genderOf(s, x) === genderOf(s, n)).sort()[0];
}

/** 距離感の段（2026-12-06）：他人（20 未満）は DAY1 が first・それ以降は cool、顔見知り（20〜）は mid、打ち解けた段（50〜）から close */
export function tierOf(s: GameState, id: NpcId): Tier {
  const d = distTier(s, id);
  if (d === 0) return s.day <= 1 ? 'first' : 'cool';
  return d === 1 ? 'mid' : 'close';
}
/** 段の行（first・cool・mid・close が無ければ warm＝mid/close、cool＝first/cool の順に探す） */
export function tierLine(s: GameState, m: ByTier, id: NpcId): string {
  const t = tierOf(s, id);
  const order: (Tier | 'warm')[] = t === 'close' ? ['close', 'warm', 'mid'] : t === 'mid' ? ['mid', 'warm', 'close'] : t === 'first' ? ['first', 'cool'] : ['cool', 'first'];
  for (const k of order) {
    const by = m[k];
    if (!by) continue;
    const line = by[id] ?? by[styleOf(id)] ?? by.casual;
    if (line) return line;
  }
  return '';
}
export function fillWash(s: GameState, text: string, p: { a?: CharId; b?: CharId; item?: string }, speaker?: CharId): string {
  return text
    .replace(/\{a\}/g, p.a ? shortName(s, p.a) : '')
    .replace(/\{b\}/g, p.b ? shortName(s, p.b) : '')
    .replace(/\{item\}/g, p.item ?? '')
    .replace(/\{you\}/g, (speaker && YOU[speaker]) ?? '{player}');
}

export interface WashPlan { id: WashId; kind: WashKind; room: string; a?: NpcId; b?: NpcId }

const doneKey = (s: GameState, k: WashKind) => `wash:${k}:${s.day}`;
export const washDone = (s: GameState, k: WashKind): boolean => !!s.flags[doneKey(s, k)];
const seenCount = (s: GameState, id: WashId): number => Number(s.flags[`washSeen:${id}`] ?? 0);

/** いまの時刻・顔ぶれで起こせる出来事（無ければ null）。present＝その前室の一角にいる、主人公と同じ棟の人 */
export function washPlan(s: GameState, room: string, present: NpcId[]): WashPlan | null {
  const kind = WASH_ROOMS[room];
  if (!kind || washDone(s, kind) || !s.actors.hero.alive) return null;
  if (!['morning', 'house', 'watch', 'night'].includes(s.phase)) return null;
  const m = clockMinutes(s);
  const hg = genderOf(s, 'hero');
  const wing = wingNpcs(s);
  // 居場所の整合（2026-12-18 本人「人が個室にいるのにその人のイベントが発生しないか、出ていったのに発生しないか」）：
  // 目の前で話す相手は、その一角にいて個室にこもっていない人（歩きかけの人・ほかの出来事に出ている人は除く）。
  // 来ていない人は、主人公から見えない所の同じ棟の人から呼ぶ（部屋に入った直後に、もう居たことにする）。
  // 個室の中の人・さっきまで主人公が見ていた人・主人公の所へ向かっている人は呼ばない
  const all = present;
  const heroRoom = s.actors.hero.pos.room;
  const free = (n: NpcId) => !inCubicle(s, n) && !engaged(n, s) && !s.actors[n].step && !s.actors[n].goal?.target;
  present = present.filter(free);
  const same = (list: NpcId[]) => list.filter((n) => genderOf(s, n) === hg);
  const callable = (n: NpcId) => free(n) && summonable(s, n, heroRoom, true);
  const pool = (list: NpcId[]) => (list.length ? list : wing.filter(callable));
  const rng = Rng.derive(s.seed, `wash:${kind}:${s.day}`);
  const pick = (list: NpcId[]) => (list.length ? [...list].sort()[rng.int(0, list.length - 1)] : undefined);
  const night = s.phase === 'night';
  // 起きる場所（2026-12-06 本人「ヴィクターの『紙をくれ』は前室で立ったままなのが不自然。ほかも確認して」）：
  // 個室・洗面台・タオル棚は男女の中にしかないので、それを使う出来事（紙がない・壊れた個室・洗面台・行列・順番待ち・最後のタオル）は主人公と同じ性別の中だけ。
  // 文が「前室」の物（ぬるいお湯・鏡・忘れ物）と異性が出てくる物（湯上がり・出られない・恋人）は前室だけ。異性用の中では何も起こさない
  const inVest = room === vestibuleOf(room);
  const inOwn = !inVest && room.endsWith(hg === 'f' ? '_female' : '_male');
  if (!inVest && !inOwn) return null;
  // 主人公が個室を使っている間は始めない（個室の中で隣に人が立つことになる）
  if (cubicleOf(s, 'hero')) return null;
  // 恋人の場面（各 1 パターン。core/lover.ts）：同じ棟にいて、まだ見ていなければ先に起こす
  // 異性なので、男女の内部ではなく前室にいる時だけ
  for (const lv of inVest ? heroLovers(s) : []) {
    if (!wing.includes(lv) || !(present.includes(lv) || callable(lv))) continue;
    if (kind === 'shower' && night && m >= CLOCK.nightwear && m < CLOCK.curfew - 40 && loverEventDue(s, 'shower', lv)) return { id: 'lv_shower', kind, room, a: lv };
    if (kind === 'toilet' && loverEventDue(s, 'toilet', lv)) return { id: 'lv_toilet', kind, room, a: lv };
  }
  const cands: WashPlan[] = [];
  if (kind === 'shower') {
    const bathTime = night && m >= CLOCK.bath && m < CLOCK.bath + 70;
    if (bathTime && inOwn) {
      const a = pick(pool(same(present)).filter((n) => genderOf(s, n) === hg));
      if (a) cands.push({ id: 'sh_queue', kind, room, a }, { id: 'sh_towel', kind, room, a });
    }
    if (night && m >= CLOCK.nightwear && m < CLOCK.curfew - 40 && inVest) {
      // ぬるいお湯は「浴び始めると…出てくると前室で」の話なので、主人公がその夜シャワーを浴びて前室へ出てきた時だけ（2026-12-10 本人「始まりがいきなり」）
      const a = s.flags[`bathed:${s.day}:hero`] ? pick(pool(present)) : undefined;
      if (a) cands.push({ id: 'sh_lukewarm', kind, room, a });
      const owner = pick(wing.filter((n) => s.flags[`bathed:${s.day}:${n}`] && WASH.sh_forgot.items[n]));
      if (owner) cands.push({ id: 'sh_forgot', kind, room, a: owner });
      // 湯上がりの鉢合わせ（異性。もう浴びた人）
      const x = pick(wing.filter((n) => genderOf(s, n) !== hg && s.flags[`bathed:${s.day}:${n}`] && WASH.x_bump.people[n] && (present.includes(n) || callable(n))));
      if (x) cands.push({ id: 'x_bump', kind, room, a: x });
    }
    if (s.phase === 'morning' && m >= CLOCK.wake && m < CLOCK.breakfast + 30 && inVest) {
      for (const [x, y] of WASH.sh_mirror.pairs as [NpcId, NpcId][]) {
        if (wing.includes(x) && wing.includes(y) && [x, y].every((n) => present.includes(n) || callable(n))) { cands.push({ id: 'sh_mirror', kind, room, a: x, b: y }); break; }
      }
    }
  } else if (inOwn) {
    cands.push({ id: 'wc_broken', kind, room, a: pick(same(present)) });
    const a = pick(pool(same(present)).filter((n) => genderOf(s, n) === hg));
    // 紙がない：その人は個室の中から声をかける。この部屋の個室にもうこもっている人がいちばん自然。
    // いなければ起きない（主人公の見ている前で、開いていた個室の扉が急に閉まって人が入っていることになるため。2026-12-18）
    const inHere = same(all).filter((n) => { const c = cubicleOf(s, n); return c?.room === room && (c.use.phase === 'use' || c.use.phase === 'close1') && !engaged(n, s); });
    const paper = pick(inHere);
    if (paper) cands.push({ id: 'wc_paper', kind, room, a: paper });
    // 洗面台は男女の中にある → 同じ性別の人だけ
    const b = pick(pool(same(present)).filter((n) => genderOf(s, n) === hg));
    if (b) cands.push({ id: 'wc_sink', kind, room, a: b });
    if (s.phase === 'morning' && m >= CLOCK.prep + 15 && m < CLOCK.main && a) cands.push({ id: 'wc_line', kind, room, a });
  } else {
    // 鍵が壊れて出られない（異性。主人公が男性なら女性トイレの中から。主人公は前室で声を聞く）
    // 異性用の中の個室にもうこもっている人がいれば、その人。いなければ見えない所の人（2026-12-18）
    const stuckIn = all.filter((n) => genderOf(s, n) !== hg && WASH.x_stuck.people[n] && inCubicle(s, n) && !engaged(n, s));
    // 呼ぶ人は異性用の中へ移すので、主人公の目の前（前室）にいる人は使わない（目の前から消えるため）
    const inside = (n: NpcId) => s.actors[n].pos.room !== heroRoom && free(n) && summonable(s, n, toiletRoomFor(s, n, genderOf(s, n)), true);
    const x = pick(stuckIn.length ? stuckIn : wing.filter((n) => genderOf(s, n) !== hg && WASH.x_stuck.people[n] && inside(n)));
    if (x) cands.push({ id: 'x_stuck', kind, room, a: x });
  }
  if (!cands.length) return null;
  // まだ見ていない物から。見た回数が同じなら、前回と違う物を（種で）
  const last = s.flags[`washLast:${kind}`];
  const min = Math.min(...cands.map((c) => seenCount(s, c.id)));
  const fresh = cands.filter((c) => seenCount(s, c.id) === min && c.id !== last);
  const list = fresh.length ? fresh : cands.filter((c) => seenCount(s, c.id) === min);
  return list[rng.int(0, list.length - 1)];
}

export function markWash(s: GameState, p: WashPlan): void {
  s.flags[doneKey(s, p.kind)] = true;
  s.flags[`washSeen:${p.id}`] = seenCount(s, p.id) + 1;
  s.flags[`washLast:${p.kind}`] = p.id;
}

const key = (s: GameState, p: WashPlan, n: CharId) => `wash:${p.id}:${s.day}:${n}`;
/** 結果（関係の増減。主人公だけの補正はない：相手の性格と段で決まる） */
export function resolveWash(s: GameState, p: WashPlan, pick: string): void {
  markWash(s, p);
  const a = p.a;
  noteWashOutcome(s, a, p.id, pick);
  const warm = a ? tierOf(s, a) === 'mid' || tierOf(s, a) === 'close' : false;
  switch (p.id) {
    case 'sh_queue':
      if (!a) break;
      if (pick === 'yield') {
        addFriend(s, 'hero', a, warm ? 3 : 2, key(s, p, a));
        const habit = WASH.sh_queue.habit[a];
        if (habit && warm) {
          const info = addInfo(s, { kind: 'profile', text: `${shortName(s, a)}：「${habit}」（シャワーの順番待ちで聞いた）`, truth: true, about: [a], source: a, value: 1, tags: ['wash', 'habit'] });
          learn(s, 'hero', info.id, a, 1);
        }
      } else if (!warm) addFriend(s, 'hero', a, -1, key(s, p, a));
      break;
    case 'sh_lukewarm':
      if (!a) break;
      if (pick === 'agree') addFriend(s, 'hero', a, 2, key(s, p, a));
      else if (v(a, 'dominance') >= 6 || v(a, 'rational') >= 7) addRespect(s, a, 1, key(s, p, a));
      break;
    case 'sh_mirror': {
      const b = p.b!;
      if (pick === 'a' || pick === 'b') {
        const win = pick === 'a' ? a! : b;
        const lose = pick === 'a' ? b : a!;
        addFriend(s, 'hero', win, 3, key(s, p, win));
        addFriend(s, 'hero', lose, -2, key(s, p, lose));
      } else {
        for (const n of [a!, b]) { addFriend(s, 'hero', n, 1, key(s, p, n)); if (v(n, 'rational') >= 6) addRespect(s, n, 1, key(s, p, n)); }
      }
      break;
    }
    case 'sh_towel':
      if (!a) break;
      if (pick === 'give') addFriend(s, 'hero', a, warm ? 3 : 2, key(s, p, a));
      else if (pick === 'take') addFriend(s, 'hero', a, warm ? -1 : -2, key(s, p, a));
      else addFriend(s, 'hero', a, 1, key(s, p, a));
      break;
    case 'sh_forgot':
      if (a && pick === 'bring') addFriend(s, 'hero', a, isClose(s, a) ? 3 : 2, key(s, p, a));
      break;
    case 'wc_broken':
      if (a && pick === 'fix') { addFriend(s, 'hero', a, 1, key(s, p, a)); addRespect(s, a, 1, key(s, p, a)); }
      else if (a && pick === 'leave') addFriend(s, 'hero', a, -1, key(s, p, a));
      break;
    case 'wc_paper':
      if (a && pick === 'give') addFriend(s, 'hero', a, 3, key(s, p, a));
      break;
    case 'wc_sink':
      if (a) addFriend(s, 'hero', a, pick === 'light' && styleOf(a) === 'casual' ? 2 : 1, key(s, p, a));
      break;
    case 'wc_line':
      if (a && pick === 'yield') addFriend(s, 'hero', a, 2, key(s, p, a));
      break;
    case 'x_bump': {
      if (!a) break;
      s.flags[`x_bump:${a}`] = xCount(s, 'x_bump', a) + 1;
      const r = ROMANCE[a] ?? 0;
      const wall = WALL_TO_MEN.has(a) && genderOf(s, 'hero') === 'm';
      if (pick === 'praise') {
        if (wall) { addFriend(s, 'hero', a, -2, key(s, p, a)); adjustRel(s, a, 'hero', { wary: 3 }); }
        else addFriend(s, 'hero', a, r >= 2 ? 3 : 1, key(s, p, a));
      } else if (pick === 'away') addFriend(s, 'hero', a, wall || a === 'npc_03_kurose' ? 2 : r >= 3 ? 0 : 1, key(s, p, a));
      else addFriend(s, 'hero', a, a === 'npc_09_asahina' || a === 'npc_05_shiraishi' ? 2 : 1, key(s, p, a));
      break;
    }
    case 'x_stuck': {
      if (!a) break;
      s.flags[`x_stuck:${a}`] = xCount(s, 'x_stuck', a) + 1;
      const r = ROMANCE[a] ?? 0;
      if (pick === 'enter') addFriend(s, 'hero', a, r >= 2 ? 5 : 4, key(s, p, a));
      else if (pick === 'tell') { addFriend(s, 'hero', a, 2, key(s, p, a)); if (v(a, 'rational') >= 7) addRespect(s, a, 1, key(s, p, a)); }
      else addFriend(s, 'hero', a, r === 0 ? 2 : 1, key(s, p, a));
      break;
    }
  }
}
