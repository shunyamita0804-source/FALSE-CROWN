/**
 * 個室で 2 人で話す時の「話題」（2026-12-23 本人。見本 https://claude.ai/artifact/8zH39JvWjzemjcmgXEWADG）。
 *
 * - 見たこと・噂・約束・持ち物・人から聞いた話が「話題」になり、その相手に合う物だけが並ぶ。1 つの話題に出し方が 1〜2 通り。
 * - 目撃した 2 人（個室へ入った・何か約束していた）は 1 つの出来事にまとめる（SeenEvent）。中身は本当にあった事（truthOf。記録から読む）。
 * - 当事者に聞くと、友好度・性格・その日の話しやすさで、正直に話す（T）・はぐらかす（D）・別の話でごまかす（L）・無かったことにする（N）に分かれる。
 *   素直さ 8 以上の人は嘘をつかない（はぐらかす）。
 * - もう片方にも聞けて、2 人の話は手帳に並ぶ。食い違えば、少なくとも 1 人は嘘。先に「見られていた」と伝わった 2 人は口裏を合わせることがある。
 * - 分かる量は見え方で変える：声に出した約束＝中身まで、内緒話＝「何か約束していた」だけ、個室＝入った所だけ。
 * 画面と台詞は ui/pairTopics.ts、言い回しは locales/ja/pair_lines.json（人ごと）。調整値は TOPIC（仮の値）。
 */
import { HIDDEN, type CharId, type HiddenKey, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { allianceOf, sameAlliance } from './bonds';
import { friendOf, isTrueAlly } from './friendship';
import { exposedLies } from './lies';
import { npcPartnerOf } from './lover';
import { Rng } from './rng';
import { activeDeals, addInfo, allied, learn, shortName } from './state';
import type { Deal, GameState, Info } from './types';

/** 調整値（仮の値。2026-12-23） */
export const TOPIC = {
  /** 1 人に 1 日に話題を出せる回数（友好度 50 以上は 1 回多い） */
  uses: 3, usesOpen: 4, openAt: 50,
  /** 画面に一度に並べる話題の数（超えた分は「ほかの話題」） */
  show: 5,
  /** 友好度の動き */
  hit: -3, persist: -3, hold: -1,
  /** 見たことは、この日数前まで話題になる */
  keepDays: 1,
  /** 話してもらうのに要る「話しやすさ」。中身の重さで変わる */
  need: { chat: 0.6, info: 1.6, loan: 1.6, pact: 2.2, hero: 3 },
  /** 2 人の間で「見られていた」と伝わる見込み（まっすぐ聞いた時だけ。相手どうしが親しいほど高い） */
  leak: 0.35, leakClose: 0.7,
  /** 仲間の話を教えた時の、その人から当事者への気持ち */
  tellAlly: { trust: -6, wary: 6 },
} as const;

/** T＝本当の話／D＝はぐらかした／L＝別の話でごまかした／N＝無かったことにした */
export type AccountKind = 'T' | 'D' | 'L' | 'N';
export interface Account { st: AccountKind; day: number; /** L の作り話の番号（同じなら口裏が合っている） */ cover?: number }
export type TruthKind = 'pact' | 'info' | 'loan' | 'hero' | 'chat';
export interface Truth { k: TruthKind; deal?: string; kind?: Deal['kind']; info?: string; from?: NpcId; to?: NpcId }

export interface TopicState {
  /** 出来事ごとの 2 人の話 */
  acc: Record<string, Partial<Record<NpcId, Account>>>;
  /** 出来事ごとの、本当にあった事（最初に聞いた時に決めて、後から変わらない） */
  truth: Record<string, Truth>;
  /** 相手ごとの、使い終わった話題 */
  used: Partial<Record<NpcId, string[]>>;
  /** 主人公に見られていたと知っている人 */
  warned: Record<string, NpcId[]>;
  /** その日の話しやすさ・出した回数（鍵は `日:相手`） */
  loose: Record<string, number>;
  spent: Record<string, number>;
}

export const topicsOf = (s: GameState): TopicState => (s.topics ??= { acc: {}, truth: {}, used: {}, warned: {}, loose: {}, spent: {} });

const hv = (id: CharId, k: HiddenKey): number => Number(HIDDEN[id]?.[k] ?? 5);
const dayKey = (s: GameState, npc: NpcId) => `${s.day}:${npc}`;
/** 日付つきの古い記録を捨てる（セーブを太らせない） */
const setDaily = (s: GameState, box: Record<string, number>, npc: NpcId, v: number): void => {
  for (const k of Object.keys(box)) if (!k.startsWith(`${s.day}:`)) delete box[k];
  box[dayKey(s, npc)] = v;
};

// ---------------- 回数と話しやすさ ----------------

export const usesMax = (s: GameState, npc: NpcId): number => (friendOf(s, npc) >= TOPIC.openAt ? TOPIC.usesOpen : TOPIC.uses);
export const usesLeft = (s: GameState, npc: NpcId): number => Math.max(0, usesMax(s, npc) - (topicsOf(s).spent[dayKey(s, npc)] ?? 0));
export function spendUse(s: GameState, npc: NpcId): void {
  const b = topicsOf(s).spent;
  setDaily(s, b, npc, (b[dayKey(s, npc)] ?? 0) + 1);
}
/** 話しやすくなった（差し入れ・噂を教えた など）。1 日の間だけ続く */
export function loosen(s: GameState, npc: NpcId, n = 1): void {
  const b = topicsOf(s).loose;
  setDaily(s, b, npc, Math.min(3, (b[dayKey(s, npc)] ?? 0) + n));
}
/** いまの話しやすさ（およそ 0〜7） */
export function openness(s: GameState, npc: NpcId): number {
  const ally = sameAlliance(s, 'hero', npc) || !!allied(s, 'hero', npc);
  return friendOf(s, npc) / 25 + (topicsOf(s).loose[dayKey(s, npc)] ?? 0) * 0.9 + (ally ? 0.8 : 0) + (isTrueAlly(s, npc) ? 4 : 0)
    + (hv(npc, 'honesty') - 5) * 0.25 - (hv(npc, 'suspicion') - 5) * 0.12;
}

export const isUsed = (s: GameState, npc: NpcId, id: string): boolean => !!topicsOf(s).used[npc]?.includes(id);
export function markUsed(s: GameState, npc: NpcId, id: string): void {
  const u = (topicsOf(s).used[npc] ??= []);
  if (!u.includes(id)) u.push(id);
  if (u.length > 120) u.splice(0, u.length - 120);
}

// ---------------- 見た出来事 ----------------

/** 主人公が見た、ある日のある 2 人（同じ日の同じ 2 人は 1 件にまとめる） */
export interface SeenEvent {
  id: string;
  a: NpcId; b: NpcId;
  day: number;
  infos: Info[];
  /** どこまで分かっているか：aloud＝声に出した約束、whisper＝何か約束していた、room＝個室へ入った、consult＝相談室へ入った */
  how: 'aloud' | 'whisper' | 'room' | 'consult';
}

const HOW_RANK: Record<SeenEvent['how'], number> = { aloud: 3, whisper: 2, room: 1, consult: 0 };
const howOf = (i: Info): SeenEvent['how'] | null =>
  i.kind === 'deal' && i.tags.includes('deal') ? (i.data?.aloud ? 'aloud' : 'whisper')
    : i.tags.includes('consult') ? 'consult'
      : i.tags.includes('sighting') && i.data?.host !== undefined ? 'room' : null;

export const eventId = (day: number, a: CharId, b: CharId): string => `ev:${day}:${[a, b].sort().join(':')}`;

/** その人が知っている、2 人の出来事。self＝自分の目で見た物だけ */
export function seenEvents(s: GameState, who: CharId = 'hero', self = true): SeenEvent[] {
  const box = new Map<string, SeenEvent>();
  for (const [id, k] of Object.entries(s.actors[who]?.knows ?? {})) {
    const i = s.infos[id];
    if (!i || i.about.length !== 2 || i.about.includes('hero') || (self && k.from !== 'self')) continue;
    const how = howOf(i);
    if (!how) continue;
    const key = eventId(i.day, i.about[0], i.about[1]);
    const cur = box.get(key);
    if (!cur) { const [a, b] = [...i.about].sort() as [NpcId, NpcId]; box.set(key, { id: key, a, b, day: i.day, infos: [i], how }); }
    else { cur.infos.push(i); if (HOW_RANK[how] > HOW_RANK[cur.how]) cur.how = how; }
  }
  return [...box.values()].sort((x, y) => y.day - x.day || HOW_RANK[y.how] - HOW_RANK[x.how]);
}
/** 話題にできる新しさか */
const fresh = (s: GameState, e: SeenEvent): boolean => s.day - e.day <= TOPIC.keepDays;
export const otherOf = (e: SeenEvent, npc: CharId): NpcId => (e.a === npc ? e.b : e.a);
export const isParty = (e: SeenEvent, npc: CharId): boolean => e.a === npc || e.b === npc;
/** その人が、この出来事（どれかの目撃）を知っているか。当事者はもちろん知っている */
export const knowsEvent = (s: GameState, npc: NpcId, e: SeenEvent): boolean => isParty(e, npc) || e.infos.some((i) => !!s.actors[npc]?.knows[i.id]);

/** 本当にあった事を、記録（取引・同盟・話の受け渡し）から読む。何も無ければ、ただの世間話 */
export function truthOf(s: GameState, e: SeenEvent): Truth {
  const box = topicsOf(s).truth;
  if (box[e.id]) return box[e.id];
  const pair = (x: CharId, y: CharId) => (x === e.a && y === e.b) || (x === e.b && y === e.a);
  const seenDeal = e.infos.map((i) => i.data?.deal).find((x): x is string => typeof x === 'string');
  const ds = s.deals.filter((d) => pair(d.from, d.to) && d.day === e.day).sort((x, y) => y.createdAt - x.createdAt);
  const d = ds.find((x) => x.id === seenDeal)
    ?? ds.find((x) => ['alliance', 'pledge', 'nonaggression', 'plan', 'poach'].includes(x.kind)) ?? ds[0];
  const from = d?.from as NpcId | undefined, to = d?.to as NpcId | undefined;
  // 主人公の話が 2 人の間で渡っていた
  const tell = (s.ripple?.tells ?? []).filter((x) => x.d === e.day && pair(x.f, x.to));
  const aboutHero = tell.find((x) => s.infos[x.i]?.about.includes('hero') && s.infos[x.i]?.source !== 'public');
  const other = tell.find((x) => { const i = s.infos[x.i]; return !!i && i.about.length > 0 && i.source !== 'public' && !['result', 'profile'].includes(i.kind) && !i.about.includes('hero') && !i.about.some((z) => z === e.a || z === e.b); });
  const al = allianceOf(s, e.a);
  let tr: Truth;
  if (d && ['alliance', 'pledge', 'nonaggression', 'plan', 'poach'].includes(d.kind)) tr = { k: 'pact', deal: d.id, kind: d.kind, from, to };
  else if (al && al.day === e.day && al.members.includes(e.b)) tr = { k: 'pact', kind: 'alliance' };
  else if (aboutHero) tr = { k: 'hero', info: aboutHero.i, from: aboutHero.f as NpcId, to: aboutHero.to as NpcId };
  else if (d && (d.kind === 'loan' || d.kind === 'gift')) tr = { k: 'loan', deal: d.id, kind: d.kind, from, to };
  else if (d?.infoId && s.infos[d.infoId]?.about.length && !s.infos[d.infoId].about.includes('hero')) tr = { k: 'info', info: d.infoId, from, to };
  else if (other) tr = { k: 'info', info: other.i, from: other.f as NpcId, to: other.to as NpcId };
  else tr = { k: 'chat' };
  // 何も起きていない間は決め切らない（部屋に入ったばかりで、これから約束するかもしれない）
  if (tr.k !== 'chat' || s.day > e.day) box[e.id] = tr;
  return tr;
}

export const accountOf = (s: GameState, evId: string, npc: CharId): Account | undefined => topicsOf(s).acc[evId]?.[npc as NpcId];
export const isWarned = (s: GameState, evId: string, npc: NpcId): boolean => !!topicsOf(s).warned[evId]?.includes(npc);

/** 作り話の数（台詞は人ごと。番号は話の種類：0＝競技の話、1＝食事や体調の話、2＝昔の話） */
export const COVERS = 3;

/**
 * 当事者に聞いた時の答え。ask＝見たと言って聞く、probe＝見たことは伏せて「話した？」と聞く。
 * 同じ相手・同じ出来事・同じ話しやすさなら同じ答え（やり直しても変わらない）
 */
export function decideAccount(s: GameState, e: SeenEvent, npc: NpcId, how: 'ask' | 'probe'): Account {
  const tr = truthOf(s, e);
  const open = openness(s, npc);
  // 声に出した約束を見られているなら、隠しても仕方がない
  const need = TOPIC.need[tr.k] - (e.how === 'aloud' && how === 'ask' ? 1.2 : 0);
  if (open >= need) return { st: 'T', day: s.day };
  const honest = hv(npc, 'honesty'), sly = hv(npc, 'scheming');
  // やましい事が無いのに嘘はつかない（面倒がってはぐらかすだけ）
  if (honest >= 8 || tr.k === 'chat') return { st: 'D', day: s.day };
  const r = Rng.derive(s.seed, `topicLie:${e.id}:${npc}`);
  const lie = Math.max(0.15, Math.min(0.9, 0.35 + (sly - honest) * 0.09));
  if (!r.chance(lie)) return { st: 'D', day: s.day };
  if (how === 'probe') return { st: 'N', day: s.day };
  // 「見られていた」と先に聞いていて、もう片方がごまかしていれば、同じ話に合わせる
  const mate = accountOf(s, e.id, otherOf(e, npc));
  const cover = mate?.st === 'L' && mate.cover !== undefined && isWarned(s, e.id, npc) ? mate.cover : r.int(0, COVERS - 1);
  return { st: 'L', day: s.day, cover };
}

export function setAccount(s: GameState, evId: string, npc: NpcId, a: Account): void {
  (topicsOf(s).acc[evId] ??= {})[npc] = a;
}

export type Verdict = 'none' | 'one' | 'match' | 'gap' | 'unknown';
/** 2 人の話を並べた結果。gap＝食い違い（少なくとも 1 人は嘘） */
export function compareAccounts(s: GameState, evId: string): Verdict {
  const xs = Object.values(topicsOf(s).acc[evId] ?? {}) as Account[];
  if (!xs.length) return 'none';
  if (xs.length < 2) return 'one';
  const [x, y] = xs;
  if (x.st === 'D' || y.st === 'D') return 'unknown';
  if (x.st === 'T' && y.st === 'T') return 'match';
  if (x.st === 'L' && y.st === 'L' && x.cover === y.cover) return 'match';
  if (x.st === 'N' && y.st === 'N') return 'match';
  return 'gap';
}

/**
 * 嘘を突きつけた時に、認めるか。腹黒く素直でない人は、しらを切ることがある。
 * 認めたら本当の話（T）に変わる
 */
export function admits(s: GameState, e: SeenEvent, npc: NpcId): boolean {
  const stubborn = hv(npc, 'scheming') >= 7 && hv(npc, 'honesty') <= 5;
  return !stubborn || Rng.derive(s.seed, `topicHit:${e.id}:${npc}`).chance(0.55 + Math.min(0.3, openness(s, npc) * 0.06));
}

/** 「見られていた」と、もう片方に伝わる。伝わったら true（その人の最初の一言は呼び出し側で付ける） */
export function leakSeen(s: GameState, e: SeenEvent, npc: NpcId): boolean {
  const o = otherOf(e, npc);
  const w = (topicsOf(s).warned[e.id] ??= []);
  if (w.includes(o) || !s.actors[o]?.alive || isTrueAlly(s, npc)) return false;
  const close = !!allied(s, npc, o) || sameAlliance(s, npc, o) || (s.actors[npc].rel[o]?.like ?? 0) >= 25 || npcPartnerOf(s, npc) === o;
  if (!Rng.derive(s.seed, `topicLeak:${e.id}:${npc}`).chance(close ? TOPIC.leakClose : TOPIC.leak)) return false;
  w.push(o);
  return true;
}

/** 聞いた話を手帳に 1 件で残す（同じ出来事は同じ欄に足していく）。text は表示の文 */
export function noteAccounts(s: GameState, e: SeenEvent, text: string): Info {
  const id = `acct:${e.id}`;
  const v = compareAccounts(s, e.id);
  const cur = s.infos[id];
  if (cur) { cur.text = text; cur.day = s.day; const k = s.actors.hero.knows[id]; if (k) k.day = s.day; }
  else addInfo(s, { id, kind: 'rumor', text, truth: true, about: [e.a, e.b], source: 'hero', value: 0, tags: ['account'] });
  s.infos[id].data = { ev: e.id, verdict: v };
  // 「新しい情報」の通知は出さない（目の前で聞いた話）
  if (!s.actors.hero.knows[id]) s.actors.hero.knows[id] = { conf: 1, from: 'self', day: s.day };
  return s.infos[id];
}

/** 本当の話を聞けた時に、主人公が知る情報（約束・噂の中身）。無ければ null */
export function learnTruth(s: GameState, e: SeenEvent, npc: NpcId): Info | null {
  const tr = truthOf(s, e);
  if (tr.k === 'info' && tr.info && s.infos[tr.info]) { learn(s, 'hero', tr.info, npc, 0.85); return s.infos[tr.info]; }
  if (tr.k === 'pact') {
    const id = `pactInfo:${e.id}`;
    if (!s.infos[id]) {
      addInfo(s, { id, kind: 'rumor', text: t(tr.kind === 'pledge' ? 'tp.info.pledge' : tr.kind === 'alliance' ? 'tp.info.alliance' : 'tp.info.pact', { a: shortName(s, e.a), b: shortName(s, e.b) }), truth: true, about: [e.a, e.b], source: npc, value: 2, tags: ['pact'] });
    }
    learn(s, 'hero', id, npc, 0.9);
    return s.infos[id];
  }
  return null;
}

// ---------------- 相手に合う話題 ----------------

export type WayId =
  | 'ask' | 'probe' | 'again' | 'hit' | 'cross' // 当事者
  | 'tellAlly' | 'knowAlly' // 当事者の仲間・恋人
  | 'tell' | 'trade' // 噂・情報
  | 'lie' // 後でばれた嘘（core/lies.ts）
  | 'name' | 'hint' // 陰口を本人に伝える（core/gossip.ts）
  | 'arrow' | 'arrowTease' | 'hold' | 'do';
export type TopicKind = 'saw' | 'evade' | 'gap' | 'heard' | 'ally' | 'rumor' | 'lie' | 'gossip' | 'arrow' | 'promise' | 'act';
export interface Topic {
  id: string;
  kind: TopicKind;
  /** 小さい見出し（見たこと・噂・約束…）と、題 */
  tag: string; title: string;
  faces: CharId[];
  /** 食い違い・はぐらかしなど、急いで出したい話題（赤い縁） */
  hot?: boolean;
  ways: WayId[];
  pri: number;
  ev?: SeenEvent;
  info?: string;
  /** 会話の画面の側の用事（謝る・励ます・差し入れなど。ui/talk.ts が実行する） */
  act?: string;
}

/** 当事者と関わりの深い人（同盟・協力の約束・恋人） */
export function tiedTo(s: GameState, npc: NpcId, e: SeenEvent): NpcId | null {
  for (const x of [e.a, e.b]) if (sameAlliance(s, npc, x) || allied(s, npc, x) || npcPartnerOf(s, npc) === x) return x;
  return null;
}

const sellable = (i: Info): boolean => i.source !== 'public' && !['result', 'profile'].includes(i.kind) && i.value >= 1 && !i.about.includes('hero');

/** 主人公が知っていて、その人がまだ知らず、その人自身の事ではない話（新しい順） */
export function rumorsFor(s: GameState, npc: NpcId): Info[] {
  const A = s.actors[npc];
  return Object.entries(s.actors.hero.knows)
    .map(([id, k]) => ({ i: s.infos[id], d: k.day }))
    .filter((x): x is { i: Info; d: number } => !!x.i && sellable(x.i) && !A.knows[x.i.id] && !x.i.about.includes(npc) && x.i.about.length > 0 && x.i.about.every((c) => s.actors[c]?.alive !== false))
    .sort((x, y) => y.d - x.d || y.i.value - x.i.value).map((x) => x.i);
}
/** その人が引き換えに話せる話（主人公がまだ知らない物） */
export function tradeBack(s: GameState, npc: NpcId): Info | null {
  const xs = Object.keys(s.actors[npc].knows).map((k) => s.infos[k])
    .filter((i): i is Info => !!i && sellable(i) && !s.actors.hero.knows[i.id] && !i.about.includes(npc) && !i.tags.includes('life'));
  return xs.sort((x, y) => y.value - x.value || y.day - x.day)[0] ?? null;
}

/** アロー・ナイトの結果（いちばん新しい夜。翌日まで）のうち、その人の分 */
export interface ArrowPick { info: Info; picked: CharId[]; pickedBy: CharId[]; mutual: CharId[] }
export function arrowOf(s: GameState, npc: NpcId): ArrowPick | null {
  const i = Object.keys(s.actors.hero.knows).map((k) => s.infos[k]).filter((x): x is Info => !!x && x.tags.includes('arrow') && s.day - x.day <= 1).sort((x, y) => y.day - x.day)[0];
  const rounds = (i?.data?.rounds ?? []) as { picks: Partial<Record<CharId, CharId | null>> }[];
  if (!i || !rounds.some((r) => npc in r.picks)) return null;
  const picked: CharId[] = [], pickedBy: CharId[] = [], mutual: CharId[] = [];
  for (const r of rounds) {
    const p = r.picks[npc];
    if (p) { picked.push(p); if (r.picks[p] === npc) mutual.push(p); }
    for (const [a, b] of Object.entries(r.picks)) if (b === npc) pickedBy.push(a as CharId);
  }
  return picked.length || pickedBy.length ? { info: i, picked, pickedBy, mutual } : null;
}

/**
 * その相手に出せる話題（急ぐ順）。使い終わった話・相手がもう知っている話は出さない。
 * 会話の画面の側の用事（謝る・差し入れなど）は ui/talk.ts で足す
 */
export function topicsFor(s: GameState, npc: NpcId): Topic[] {
  const out: Topic[] = [];
  const nm = (x: CharId) => shortName(s, x);
  const add = (x: Topic) => { if (x.ways.length && !isUsed(s, npc, x.id)) out.push(x); };
  const told = new Set<string>();
  const settled = new Set<string>();
  for (const e of seenEvents(s)) {
    if (!fresh(s, e)) continue;
    for (const i of e.infos) told.add(i.id);
    if (!isParty(e, npc) && ![e.a, e.b].every((x) => s.actors[x]?.alive)) continue;
    const title = t(`tp.saw.${e.how}`, { a: nm(e.a), b: nm(e.b) });
    if (isParty(e, npc)) {
      const o = otherOf(e, npc);
      const mine = accountOf(s, e.id, npc), his = accountOf(s, e.id, o);
      if (mine) for (const i of e.infos) settled.add(i.id);
      const oTitle = t(`tp.sawWith.${e.how}`, { o: nm(o) });
      if (!mine) {
        add({ id: `saw:${e.id}`, kind: 'saw', tag: t('tp.tag.saw'), title: oTitle, faces: [npc, o], ways: e.how === 'aloud' ? ['ask'] : ['ask', 'probe'], pri: 90, ev: e });
        // もう片方から先に聞いていれば、その話をぶつけて確かめられる
        if (his && his.st !== 'D') add({ id: `heard:${e.id}`, kind: 'heard', tag: t('tp.tag.heard'), title: t('tp.heardFrom', { o: nm(o) }), faces: [o], ways: ['cross'], pri: 92, ev: e });
      } else if (mine.st === 'D') {
        add({ id: `evade:${e.id}`, kind: 'evade', tag: t('tp.tag.evade'), title: t('tp.evadeTitle', { o: nm(o) }), faces: [npc], hot: true, ways: his?.st === 'T' ? ['cross', 'again'] : ['again'], pri: 95, ev: e });
      } else if (mine.st === 'N' || (mine.st === 'L' && his && his.st !== 'D' && compareAccounts(s, e.id) === 'gap')) {
        add({ id: `gap:${e.id}`, kind: 'gap', tag: t('tp.tag.gap'), title: t(mine.st === 'N' ? 'tp.gapSaw' : 'tp.gapTold', { o: nm(o) }), faces: [npc, o], hot: true, ways: ['hit'], pri: 98, ev: e });
      }
      continue;
    }
    if (knowsEvent(s, npc, e)) continue;
    const tie = tiedTo(s, npc, e);
    if (tie) add({ id: `ally:${e.id}`, kind: 'ally', tag: t('tp.tag.ally'), title: t('tp.allyTitle', { a: nm(tie), b: nm(otherOf(e, tie)) }), faces: [tie, otherOf(e, tie)], ways: ['tellAlly', 'knowAlly'], pri: 80, ev: e });
    else add({ id: `rumor:${e.id}`, kind: 'rumor', tag: t('tp.tag.rumor'), title, faces: [e.a, e.b], ways: ['tell', 'trade'], pri: 60, ev: e, info: bestInfo(e).id });
  }
  // ばれた嘘（core/lies.ts）。同じ場面について、上の「見たこと」の話題でもう答えを聞いている分は、そちらの食い違いにまとめる
  for (const i of exposedLies(s, npc)) {
    const of = i.data?.lieOf as string | undefined;
    if (of && settled.has(of)) continue;
    const [a, b] = i.about;
    const title = i.data?.denies ? t('tp.lieDenied', { o: nm(b) }) : b ? t('tp.lieTitle', { a: nm(a), b: nm(b) }) : t('tp.lieTitle1', { a: nm(a) });
    add({ id: `lie:${i.id}`, kind: 'lie', tag: t('tp.tag.lie'), title, faces: i.about.slice(0, 2), hot: true, ways: ['lie'], pri: 97, info: i.id });
  }
  // 陰で悪く言われていたこと（本人にだけ。翌日まで）
  for (const i of Object.keys(s.actors.hero.knows).map((k) => s.infos[k])) {
    if (!i?.tags.includes('gossip') || i.data?.target !== npc || s.day - i.day > TOPIC.keepDays) continue;
    const by = [i.data.a, i.data.b] as NpcId[];
    add({ id: `gossip:${i.id}`, kind: 'gossip', tag: t('tp.tag.gossip'), title: t('tp.gossipTitle'), faces: by, ways: ['name', 'hint'], pri: 88, info: i.id });
  }
  // ほかの噂・情報：新しい物から 3 つまで
  for (const i of rumorsFor(s, npc).filter((x) => !told.has(x.id)).slice(0, 3)) {
    add({ id: `info:${i.id}`, kind: 'rumor', tag: t(i.kind === 'clue' ? 'tp.tag.clue' : i.kind === 'betrayal' ? 'tp.tag.secret' : 'tp.tag.rumor'), title: t('tp.aboutWho', { names: i.about.slice(0, 2).map(nm).join(t('eng.listSep')) }), faces: i.about.slice(0, 2), ways: ['tell', 'trade'], pri: 50 + Math.min(5, i.value), info: i.id });
  }
  const ar = arrowOf(s, npc);
  // 主人公に選ばれただけの人には、冷やかす相手がいない
  if (ar && (ar.picked.length || ar.pickedBy.some((x) => x !== 'hero'))) {
    const w = ar.mutual.find((x) => x !== 'hero') ?? ar.picked.find((x) => x !== 'hero') ?? ar.pickedBy.find((x) => x !== 'hero');
    add({ id: `arrow:${ar.info.id}`, kind: 'arrow', tag: t('tp.tag.arrow'), title: t('tp.arrowTitle'), faces: w ? [npc, w] : [npc], ways: ar.picked.length ? ['arrow', ...(ar.mutual.length ? ['arrowTease' as const] : [])] : ['arrowTease'], pri: 70 });
  }
  // 約束：話を聞き出したい時だけ（隠している話が残っている相手）
  const pend = out.some((x) => x.kind === 'saw' || x.kind === 'evade' || x.kind === 'gap');
  if (pend && activeDeals(s, 'hero', npc).some((d) => ['pledge', 'alliance', 'nonaggression'].includes(d.kind))) {
    add({ id: `hold:${s.day}`, kind: 'promise', tag: t('tp.tag.promise'), title: t('tp.promiseTitle'), faces: ['hero', npc], ways: ['hold'], pri: 65 });
  }
  return out.sort((x, y) => y.pri - x.pri);
}

/** 出来事の情報のうち、いちばん中身のある物（人に教える時に渡す） */
export function bestInfo(e: SeenEvent): Info {
  return [...e.infos].sort((x, y) => HOW_RANK[howOf(y) ?? 'consult'] - HOW_RANK[howOf(x) ?? 'consult'] || y.value - x.value)[0];
}
