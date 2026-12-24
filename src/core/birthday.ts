/**
 * サプライズの誕生日会（2026-12-04 本人「採用で」。叩きは共有フォルダ special_events_1203/）。
 * - 大会で 1 回。DAY2〜4 のどこか（決まった日に条件がそろわなければ翌日、DAY5 まで）。
 * - 言い出し役は 1 人に決めない（本人「何人か対応できる形に」）：ORGANIZERS の順で主人公の棟にいる人、
 *   誰もいなければ棟で一番面倒見のいい人（裏の性格の情の深さ）。
 * - 祝われる人は、その日主人公と同じ棟にいる人から選ぶ（言い出し役以外）。主人公の棟に、主人公のほか 3 人以上いる日だけ。
 * - 朝か午後に言い出し役が近づいて持ちかける（会話イベントの 1 日 1 つの枠を使う。core/talkEvents.ts の todaysTalk）。
 *   手伝い方は「料理を集める／こっそり声をかける（最初に誰へ）／顔を出すだけ」。口の軽い人に先に話すと、本人にばれることがある。
 * - 夜（アロー・ナイトと同じ時刻・部屋）に開く。その夜はアロー・ナイトを起こさない。主人公が来なくても会は開かれる。
 * - 残るもの：祝われる人・言い出し役の友好度、来た人からの好意、奈落棟の団結、手帳の記録。競技の勝ち負けには効かない。
 * 台詞は data/birthday.json（声なし）。流れは app/birthday.ts。
 */
import { noteOutcome } from './afterEvents';
import data from '../data/birthday.json';
import { HIDDEN, type CharId, type NpcId } from '../data/characters';
import { SPEECH_STYLE, YOU } from '../npc/speech';
import { addFriend, addRespect } from './friendship';
import { addInfo, adjustRel, learn, shortName, transfer } from './state';
import { heroWing, pairTime, wingNpcs } from './lifeScenes';
import { Rng } from './rng';
import type { GameState } from './types';

export const BIRTHDAY = {
  /** 起きる日の候補（ここから 1 日。だめなら翌日、lastDay まで） */
  days: [2, 3, 4],
  lastDay: 5,
  /** 主人公の棟に、主人公のほか何人いれば起きるか */
  minNpcs: 3,
  /** 祝われる人の友好度：来た／手伝った上乗せ／贈り物の上乗せ */
  friendGuest: 5,
  friendHelped: 4,
  friendPiece: 3,
  /** 言い出し役：手伝った／手伝うと言って来なかった */
  orgHelped: 4,
  orgNoShow: -4,
  /** 手伝った主人公への、来た人からの好意 */
  guestLike: 2,
  /** 奈落棟で開いた時の団結 */
  unity: 5,
  /** ばれる見込み：最初に話した人の「約束」の低さから（1〜10 → 0.45〜0.05）。料理係の時は言い出し役から少しだけ */
  leakFood: 0.08,
};

/** 言い出し役の順（2026-12-04：ダニー → ココ → エミリー → マイク。2026-12-09 マレーネを 2 番目、アレンを最後に足した。外している人は入れない） */
export const ORGANIZERS = ['npc_07_tachibana', 'npc_20_marlene', 'npc_03_kurose', 'npc_09_asahina', 'npc_06_kiryu', 'npc_17_allen'] as NpcId[];

type Lines = { open: string[]; q?: string; start: string; cheer: string; end: string; endGuest: string; cancel: string };
type React = { surprise: string; knew: string; thanks: string };
export const BDAY = data as unknown as {
  organizers: Record<string, Lines>;
  style: Record<string, Lines>;
  choices: { id: Role; label: string }[];
  /** 引き受けた・断った後の言い出し役の一言。人の id か口調の型ごと */
  after: Record<string, Record<Role, string>>;
  inviteQ: string; inviteTold: string; leakHint: string;
  room: Record<'living' | 'prison', string>;
  partyOpen: string[];
  heroQ: string;
  heroChoices: { id: Gift; label: string; cond?: string }[];
  heroLine: Record<Gift, string>;
  react: Record<string, React>;
  reactStyle: Record<string, React>;
};

export type Role = 'food' | 'invite' | 'guest';
export type Gift = 'plain' | 'joke' | 'piece';

export interface Birthday {
  /** 起きる日（予定）。決まった日に起きなければ翌日へずらす */
  day: number;
  wing?: 'living' | 'prison';
  org?: NpcId;
  who?: NpcId;
  /** 主人公の手伝い方（持ちかけられる前は無し） */
  role?: Role;
  /** 最初に声をかけた人 */
  told?: NpcId;
  /** 本人にばれた */
  leaked?: boolean;
  /** 持ちかけた日 */
  asked?: number;
  /** 済んだ：開いた（主人公が来た）／来なかった／取りやめ */
  done?: 'party' | 'missed' | 'cancel';
}

const styleOf = (id: CharId): string => SPEECH_STYLE[id] ?? 'casual';

export function birthdayOf(s: GameState): Birthday {
  const raw = s.flags.birthday;
  if (typeof raw === 'string') return JSON.parse(raw) as Birthday;
  const rng = Rng.derive(s.seed, 'birthday');
  return { day: rng.pick(BIRTHDAY.days) };
}
export function saveBirthday(s: GameState, b: Birthday): void {
  s.flags.birthday = JSON.stringify(b);
}

/** 言い出し役（順番の人 → いなければ情の深い人） */
export function organizerIn(here: NpcId[]): NpcId | undefined {
  return ORGANIZERS.find((n) => here.includes(n))
    ?? [...here].sort((a, b) => (HIDDEN[b]?.warmth ?? 5) - (HIDDEN[a]?.warmth ?? 5) || a.localeCompare(b))[0];
}

/**
 * 今日、誕生日会を持ちかけるなら、その中身（言い出し役と祝われる人を決めて覚える）。無ければ null。
 * 会話イベントの枠を使うので、todaysTalk から 1 日 1 回だけ呼ばれる
 */
export function birthdayPlanToday(s: GameState): Birthday | null {
  const b = birthdayOf(s);
  if (b.asked || b.done || !pairTime(s)) return null;
  if (s.day < b.day) return null;
  if (s.day > BIRTHDAY.lastDay) return null;
  const here = wingNpcs(s);
  if (here.length < BIRTHDAY.minNpcs) { b.day = s.day + 1; saveBirthday(s, b); return null; }
  const org = organizerIn(here)!;
  const rng = Rng.derive(s.seed, `birthday:${s.day}`);
  const who = rng.pick(here.filter((x) => x !== org).sort());
  const next: Birthday = { ...b, day: s.day, wing: heroWing(s), org, who, asked: s.day };
  saveBirthday(s, next);
  return next;
}

/**
 * 持ちかける前に顔ぶれが変わった（棟分けで言い出し役か祝われる人が別の棟へ）。まだ主人公に話していなければ、
 * 今日の今の顔ぶれで決め直せるように戻す（戻したら true）。話した後なら夜の partyPossible が取りやめにする
 */
export function birthdayReplan(s: GameState): boolean {
  const b = birthdayOf(s);
  if (b.done || b.role || b.asked !== s.day) return false;
  saveBirthday(s, { day: s.day });
  return true;
}

/** 今夜が誕生日会の夜（まだ済んでいない） */
export function partyTonight(s: GameState): Birthday | null {
  const b = birthdayOf(s);
  return b.asked === s.day && !b.done ? b : null;
}

/** 言い出し役の台詞（決まった人の台詞が無ければ話し方の型） */
export const afterLine = (org: NpcId, role: Role): string => (BDAY.after[org] ?? BDAY.after[styleOf(org)] ?? BDAY.after.casual)[role];
export function orgLines(org: NpcId): Lines {
  return BDAY.organizers[org] ?? BDAY.style[styleOf(org)] ?? BDAY.style.casual;
}
export function reactLines(who: NpcId): React {
  return BDAY.react[who] ?? BDAY.reactStyle[styleOf(who)] ?? BDAY.reactStyle.casual;
}

/** 文の差し込み */
export function fillBday(s: GameState, text: string, b: Birthday, extra: { t?: CharId } = {}): string {
  return text
    .replace(/\{b\}/g, b.who ? shortName(s, b.who) : '')
    .replace(/\{o\}/g, b.org ? shortName(s, b.org) : '')
    .replace(/\{t\}/g, extra.t ? shortName(s, extra.t) : '')
    .replace(/\{room\}/g, BDAY.room[b.wing ?? 'living'])
    .replace(/\{you\}/g, b.org ? (YOU[b.org] ?? '{player}') : '{player}');
}

/** 声をかけられる人（祝われる人と言い出し役以外の、同じ棟の人） */
export function inviteTargets(s: GameState, b: Birthday): NpcId[] {
  return wingNpcs(s).filter((x) => x !== b.who && x !== b.org);
}

/** 本人にばれる見込み */
export function leakChance(b: Birthday): number {
  if (b.role === 'invite' && b.told) {
    const promise = HIDDEN[b.told]?.promise ?? 5;
    return Math.max(0.05, Math.min(0.45, 0.05 + (10 - promise) * 0.05));
  }
  return b.role === 'food' ? BIRTHDAY.leakFood : BIRTHDAY.leakFood / 2;
}

/** 手伝い方を決めた（声をかけた時は最初の人も）。ばれたかどうかもここで決まる（結果は夜まで伏せる） */
export function chooseRole(s: GameState, role: Role, told?: NpcId): Birthday {
  const b = birthdayOf(s);
  b.role = role;
  if (told) b.told = told;
  b.leaked = Rng.derive(s.seed, `birthdayLeak:${s.day}:${told ?? role}`).chance(leakChance(b));
  saveBirthday(s, b);
  return b;
}

/** 会に出る人（祝われる人以外の、その時その棟にいる人） */
export function partyGuests(s: GameState, b: Birthday): NpcId[] {
  return wingNpcs(s).filter((x) => x !== b.who);
}

/** 会を開く前に、祝われる人がまだいるか（脱落・棟の移動で取りやめ） */
export function partyPossible(s: GameState, b: Birthday): boolean {
  return !!b.who && !!s.actors[b.who]?.alive && wingNpcs(s).includes(b.who) && heroWing(s) === b.wing;
}

/** 冗談の効き方（情の深い人・誇りの低い人ほど笑う） */
export function jokeDelta(who: NpcId): number {
  const h = HIDDEN[who];
  const v = ((h?.warmth ?? 5) - (h?.pride ?? 5)) / 2;
  return Math.max(-2, Math.min(3, Math.round(v)));
}

/** 主人公が来て、会を開いた */
export function resolveParty(s: GameState, b: Birthday, gift: Gift): { delta: number } {
  const who = b.who!;
  const org = b.org!;
  const helped = b.role === 'food' || b.role === 'invite';
  let d = BIRTHDAY.friendGuest + (helped ? BIRTHDAY.friendHelped : 0);
  if (gift === 'piece' && transfer(s, 'hero', who, 1, 'birthday')) { d += BIRTHDAY.friendPiece; addRespect(s, who, 2, `birthday:${s.day}`); }
  if (gift === 'joke') d += jokeDelta(who);
  addFriend(s, 'hero', who, d, `birthday:${s.day}:${who}`);
  noteOutcome(s, who, 'bday', 'birthday');
  if (helped) noteOutcome(s, org, 'kind', 'birthday');
  adjustRel(s, who, 'hero', { like: Math.max(1, Math.round(d / 2)), trust: helped ? 2 : 1 });
  if (helped) {
    addFriend(s, 'hero', org, BIRTHDAY.orgHelped, `birthday:${s.day}:${org}`);
    for (const g of partyGuests(s, b)) adjustRel(s, g, 'hero', { like: BIRTHDAY.guestLike });
  }
  // 祝われた人は、来た人みんなに少し好意を持つ（NPC どうしも同じ）
  for (const g of partyGuests(s, b)) adjustRel(s, who, g, { like: 2 });
  // ばらした人：言い出し役が少し気にする
  if (b.leaked && b.told) adjustRel(s, org, b.told, { like: -3 });
  finish(s, b, 'party');
  return { delta: d };
}

/** 主人公が来なかった（会は開かれた）。手伝うと言っていたら言い出し役ががっかりする */
export function resolveMissed(s: GameState, b: Birthday): void {
  if (b.role === 'food' || b.role === 'invite') { addFriend(s, 'hero', b.org!, BIRTHDAY.orgNoShow, `birthday:${s.day}:noshow`); noteOutcome(s, b.org, 'cold', 'birthday'); }
  for (const g of partyGuests(s, b)) adjustRel(s, b.who!, g, { like: 2 });
  finish(s, b, 'missed');
}

/** 取りやめ（祝われる人がいなくなった） */
export function cancelParty(s: GameState, b: Birthday): void {
  b.done = 'cancel';
  saveBirthday(s, b);
}

function finish(s: GameState, b: Birthday, done: 'party' | 'missed'): void {
  b.done = done;
  saveBirthday(s, b);
  if (b.wing === 'prison' && s.wing) s.wing.unity = Math.min(100, s.wing.unity + BIRTHDAY.unity);
  const who = b.who!;
  const guests = partyGuests(s, b);
  const text = `DAY${s.day}：${shortName(s, who)}の誕生日（${shortName(s, b.org!)}が言い出して、${BDAY.room[b.wing ?? 'living']}で祝った${b.leaked ? '。本人は気づいていた' : ''}）`;
  const info = addInfo(s, { kind: 'fact', text, truth: true, about: [who, b.org!], source: 'public', value: 1, tags: ['birthday'] });
  for (const w of [who, ...guests] as CharId[]) learn(s, w, info.id, 'public', 1);
  if (done === 'party') learn(s, 'hero', info.id, 'self', 1);
}

/** 開発者メニュー：今日、持ちかけられるようにする */
export function devBirthdayToday(s: GameState): void {
  saveBirthday(s, { day: s.day });
}
