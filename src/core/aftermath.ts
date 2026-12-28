/**
 * 競技の結果から生まれる生活イベント（2026-12-01 本人の依頼「競技で実際に起きたことが、その後の生活や人間関係につながる」）。
 * 画面から独立した決まりだけを置く（流れは app/aftermath.ts、台詞は data/life_after.json、案内の文は ui.json の after.*）。
 *
 * 仕組み：
 * - 競技の中で実際に起きたこと（約束を守った・破った、救いの鍵で救った・回された、奈落マッチを生き残った）を「出来事」として記録する。
 *   台詞は記録した出来事からしか作らない（起きていない裏切りや協力を台詞で作らない）。
 * - 主人公が当事者の出来事は、その相手と次に話した時に、短いやり取りで一度だけ出る（同じ出来事への反応は 1 回。done に残す）。
 *   強い理由のある人（謝りたい・礼を言いたい・抗議したい）は、自分から近づいてくる（1 日 AUTO.perDay 回まで、間をあける）。
 * - NPC 同士の出来事も同じ決まりで、本人の性格と関係で応じ方を決め、関係に残す（npcResolve）。主人公は居合わせた時だけ見聞きする。
 * - NPC は自分が当事者か、公開の結果（救いの鍵・奈落マッチ・脱落）だけで反応する。
 * 主人公への補正は無い。乱数は日と人で決まる派生乱数だけ（読み込み直しても同じ）。
 */
import { FINAL_DAY } from '../data/config';
import { cinOwnTalk, cinWantsApproach, doneMateRemark } from './cin_social';
import { rippleWantsApproach } from './ripple';
import afterJson from '../data/life_after.json';
import { sleptLiving } from './lastNight';
import { lineText } from '../i18n/data';
import { getLang } from '../i18n/i18n';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { SPEECH_STYLE, YOU } from '../npc/speech';
import { personaOne } from '../npc/persona';
import { CLOCK } from './clock';
import { Rng } from './rng';
import { addFriend, addRespect, FRIEND, friendOf, isTrueAlly } from './friendship';
import { addInfo, adjustRel, aliveIds, aliveNpcs, learn, rel, shortName, transfer, uid } from './state';
import { allianceOf, allianceVerdict, sameAlliance } from './bonds';
import { lifeFriend, lifeOf, tasteOf, type ItemId } from './life';
import { mediatedBreak } from './mediatePact';
import type { Deal, GameState } from './types';

type Line = { s: string; t: string; e?: string };

/** 調整値（仮の値） */
export const AFTER = {
  /** 出来事に反応するのは、その日と翌日まで */
  window: 1,
  /** 一緒に残れた相手のお礼・労いは、その日のうちだけ（夜を越したら出さない） */
  mateWindow: 0,
  /** 自分から近づいてくる回数（1 日）と、次に近づくまでの間（simTime の ms） */
  autoPerDay: 3,
  autoGap: 90_000,
  /** 生き残った人に主人公が声をかける話が出る友好度（同盟の仲間は無条件） */
  survivorMin: 20,
  /** 主人公が戻った時に「よかった」と言う友好度 */
  heroBackMin: 40,
  /** 脱落者を振り返る好意（脱落した人への like） */
  recallLike: 20,
  /** 脱落の翌日、別の場所で過ごす好意 */
  mournLike: 30,
  /** 夜、親しかった人が脱落した夜に「一人でいたい」と断る好意 */
  griefLike: 40,
  /** 同じ品を同じ人に渡した 2 回目・3 回目以降の効き（大好きな品は少し残る） */
  giftRepeat: [1, 0.5, 0] as number[],
  giftRepeatLove: [1, 0.6, 0.3] as number[],
  /** 落ち込んでいる時の差し入れに足す友好度 */
  giftDown: 2,
  /** NPC が主人公の部屋を訪ねるのは、間を 1 晩あける */
  visitGap: 2,
} as const;

// ---------------- 台詞 ----------------

const DATA = afterJson as unknown as {
  lines: Record<string, [string, string, string, string, string]>;
  people: Partial<Record<NpcId, { quote: string; habit: string; frags: string[]; walk: { prison: string; again: string; living: string; stay?: string } }>>;
};
const STYLE_INDEX: Record<string, number> = { casual: 0, polite: 1, stern: 2, lady: 3, elder: 4 };

/** 話し手の口調で台詞を引く（{you} は話し手の呼び方） */
export function aLine(key: string, npc: CharId, vars: Record<string, string | number> = {}): string {
  const row = DATA.lines[key];
  if (!row) return key;
  // その人の行（data/persona/<id>.json の after）が先。無ければ口調の型
  let s = lineText(personaOne(npc, 'after', key) ?? (row[STYLE_INDEX[SPEECH_STYLE[npc] ?? 'casual'] ?? 0] || row[0]));
  const all: Record<string, string | number> = { you: YOU[npc] ?? 'あなた', ...vars };
  for (const [k, v] of Object.entries(all)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
export const hasALine = (key: string): boolean => key in DATA.lines;
/** 5 つの口調の型 [くだけた, です・ます, 硬い, 〜わ, 年長] の並びから、その人の口調の文を選ぶ（文字列ならそのまま） */
export function styledText(row: string | readonly string[], npc: CharId): string {
  if (typeof row === 'string') return row;
  return row[STYLE_INDEX[SPEECH_STYLE[npc] ?? 'casual'] ?? 0] || row[0];
}
export const afterPerson = (npc: NpcId) => DATA.people[npc];

// ---------------- 記録 ----------------

/** 競技の中の協力（約束）の記録。kept：2 人とも守った、broke：breaker が破った */
export interface CoopRec { key: string; day: number; match: string; a: CharId; b: CharId; kind: 'kept' | 'broke'; breaker?: CharId; paid: number }

/**
 * 主人公と NPC が、競技で実際に助け合った・同じ側だった記録（2026-12-24 本人）。
 * - thanks：主人公がその人を助けた（守った・分けた・教えた・約束を守った）
 * - call：主人公の判断（出した答え・持ちかけた作戦・決め手の一手）が 2 人の役に立った
 * - mate：同じ側で最後まで一緒だった、その人が主人公を助けた
 */
export type MateHow = 'thanks' | 'call' | 'mate';
export interface MateRec { day: number; npc: NpcId; how: MateHow; match: string }

export type HapKind = 'mates' | 'broke' | 'coopSplit' | 'rescued' | 'swapped' | 'survived';
/**
 * 出来事。
 * - broke：a が b との約束を破った（paid は b が前払いしたメダル）
 * - coopSplit：a と b が協力の約束を守り合ったのに、a は生活棟、b は奈落棟になった（a が助けられた側）
 * - rescued：a（救いの鍵の持ち主）が b を救った。swapped：a の救いの鍵で b が代わりに奈落棟へ（c が救われた人）
 * - mates：競技で組んだ・助け合った主人公（b）と a が、2 人とも生活棟に残った（how はその中身）
 * - survived：a が奈落マッチを生き残った（b はその日の脱落者）
 */
export interface Hap { id: string; day: number; kind: HapKind; a: CharId; b: CharId; c?: CharId; paid?: number; match?: string; how?: MateHow }

export type TroubleHow = 'together' | 'asked' | 'declined' | 'followed';

export interface AfterState {
  coop: CoopRec[];
  haps: Hap[];
  /** 主人公と助け合った・同じ側だった人（競技ごとの処理が書く） */
  mates?: MateRec[];
  /** 済んだ反応（`出来事:反応した人` など） */
  done: string[];
  /** 出来事への応じ方（主人公の選択、NPC 同士の応じ方） */
  picks: Record<string, string>;
  /** 主人公がゲートで選んだ門の数（練習で相手に見える「癖」は、主人公の実際の選び方から作る） */
  heroGate?: Record<string, number>;
  /** 自分から近づいてきた回数（日ごと）と最後の時刻 */
  auto?: { day: number; n: number; last: number };
  /** NPC が主人公の部屋を訪ねた日 */
  visitDay?: number;
  /** 奈落棟の出来事を済ませた日（ration・practice・pact・bars） */
  prison?: Record<string, number>;
  /** 主人公と食事をした回数（人ごと）と、同じ卓を囲んだ最後の日 */
  mealWith?: Partial<Record<NpcId, { n: number; day: number }>>;
  /** 夜の訪問で明かされた身の上（`人:番号`） */
  frags?: string[];
  /** 差し入れの回数（`人:品` → 回数） */
  giftLog?: Record<string, number>;
  /** 困りごとへの関わり方（人ごと。助けたかどうかだけでなく、どう関わったか） */
  trouble?: Partial<Record<NpcId, { day: number; how: TroubleHow; helper?: NpcId }>>;
}

export function afterOf(s: GameState): AfterState {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { after?: AfterState };
  l.after ??= { coop: [], haps: [], done: [], picks: {} };
  const a = l.after;
  a.coop ??= []; a.haps ??= []; a.done ??= []; a.picks ??= {};
  return a;
}

/** 競技の中の協力の結果を記録する（同じ約束は 1 回だけ） */
export function noteCoop(s: GameState, rec: Omit<CoopRec, 'day'>): void {
  const a = afterOf(s);
  if (a.coop.some((c) => c.key === rec.key)) return;
  a.coop.push({ ...rec, day: s.day });
  if (rec.kind === 'broke' && rec.breaker) mediatedBreak(s, rec.breaker, rec.breaker === rec.a ? rec.b : rec.a);
}

const MATE_WEIGHT: Record<MateHow, number> = { mate: 0, thanks: 1, call: 2 };

/** 主人公と NPC が助け合った・同じ側だった事を記録する（1 人 1 日 1 つ。中身のはっきりした方を残す） */
export function noteMate(s: GameState, npc: CharId, how: MateHow, match = ''): void {
  if (npc === 'hero' || !s.actors[npc]) return;
  const list = (afterOf(s).mates ??= []);
  const cur = list.find((m) => m.day === s.day && m.npc === npc);
  if (!cur) list.push({ day: s.day, npc: npc as NpcId, how, match });
  else if (MATE_WEIGHT[how] > MATE_WEIGHT[cur.how]) { cur.how = how; cur.match = match || cur.match; }
}

/**
 * 組んだ・助け合った相手と主人公が、2 人とも生活棟に残った：帰って最初の一言（role mates）と友好度のもとになる出来事を作る。
 * 競技の中でどちらかが相手との約束を破った組と、今日その人を救いの鍵で救った・救われた組（もっと大きな話がある）は作らない
 */
function pushMates(s: GameState, matchName: string): Hap[] {
  const A = afterOf(s);
  const today = A.haps.filter((h) => h.day === s.day);
  const withHero = (x: { a: CharId; b: CharId }, n: CharId) => (x.a === n && x.b === 'hero') || (x.a === 'hero' && x.b === n);
  if (s.actors.hero?.house !== 'living') return [];
  const out: Hap[] = [];
  for (const n of aliveNpcs(s)) {
    if (s.actors[n].house !== 'living' || today.some((h) => (h.kind === 'broke' || h.kind === 'rescued') && withHero(h, n))) continue;
    const rec = (A.mates ?? []).find((m) => m.day === s.day && m.npc === n);
    const coop = A.coop.find((c) => c.day === s.day && c.kind === 'kept' && withHero(c, n));
    if (!rec && !coop) continue;
    // 競技ごとの記録が無くても、守り合った約束があれば「約束を守ってくれた」お礼
    const h = pushHap(s, { kind: 'mates', a: n, b: 'hero', how: rec?.how ?? 'thanks', match: rec?.match || coop?.match || matchName });
    if (h) out.push(h);
  }
  return out;
}

const mateKey = (h: Hap) => `${h.id}:${h.a}`;
/** まだ話していない「一緒に残れた」出来事（その日のうちだけ） */
const mateHap = (s: GameState, npc: NpcId): Hap | undefined => {
  const A = afterOf(s);
  return A.haps.find((h) => h.kind === 'mates' && h.a === npc && h.day >= s.day - AFTER.mateWindow && !A.done.includes(mateKey(h)));
};

/** 「一緒に残れた」話をした：友好度が少し上がる（1 試合 1 人 1 回）。インサイトの一言（core/cin_social.ts）で話した時もここを通る */
export function payMate(s: GameState, npc: NpcId): void {
  const h = mateHap(s, npc);
  if (!h) return;
  afterOf(s).done.push(mateKey(h));
  addFriend(s, 'hero', npc, FRIEND.gain.mate, `mate:d${h.day}`);
}

/** 主人公が選んだ門を数える（練習の「癖」） */
export function noteHeroGate(s: GameState, gate: string): void {
  const a = afterOf(s);
  (a.heroGate ??= {})[gate] = (a.heroGate[gate] ?? 0) + 1;
}

const hapId = (s: GameState, kind: HapKind, a: CharId, b: CharId) => `${kind}:${s.day}:${a}:${b}`;

function pushHap(s: GameState, h: Omit<Hap, 'id' | 'day'>): Hap | null {
  const a = afterOf(s);
  const id = hapId(s, h.kind, h.a, h.b);
  if (a.haps.some((x) => x.id === id)) return null;
  const full: Hap = { ...h, id, day: s.day };
  a.haps.push(full);
  return full;
}

/**
 * クラウン・マッチの結果発表（救いの鍵の後）に呼ぶ：その日の約束の結果と棟分けから出来事を作り、NPC 同士の出来事に応じる。
 * 何度呼んでも 1 回だけ
 */
export function recordMainAftermath(s: GameState, matchName = ''): Hap[] {
  const key = `afterMain:${s.day}`;
  if (s.flags[key]) return [];
  s.flags[key] = true;
  const a = afterOf(s);
  const out: Hap[] = [];
  const house = (id: CharId) => s.actors[id]?.house;
  for (const c of a.coop.filter((x) => x.day === s.day)) {
    if (!s.actors[c.a]?.alive || !s.actors[c.b]?.alive) continue;
    if (c.kind === 'broke' && c.breaker) {
      const victim = c.breaker === c.a ? c.b : c.a;
      const h = pushHap(s, { kind: 'broke', a: c.breaker, b: victim, paid: c.paid, match: c.match || matchName });
      if (h) out.push(h);
    } else if (c.kind === 'kept' && house(c.a) && house(c.b) && house(c.a) !== house(c.b)) {
      const up = house(c.a) === 'living' ? c.a : c.b;
      const low = up === c.a ? c.b : c.a;
      const h = pushHap(s, { kind: 'coopSplit', a: up, b: low, match: c.match || matchName });
      if (h) out.push(h);
    }
  }
  // 主人公が逆転の鍵で入れ替えた後は、救われた人が奈落棟へ、落とされた主人公が生活棟へ戻っていることがある。その出来事は残さない
  const rev = s.today.rescueDay?.reversal?.swapped;
  for (const u of s.today.rescueDay?.uses ?? []) {
    const h = u.target === rev ? null : pushHap(s, { kind: 'rescued', a: u.holder, b: u.target });
    if (h) out.push(h);
    if (u.swapped === u.holder || (rev && u.swapped === 'hero')) continue;
    const w = pushHap(s, { kind: 'swapped', a: u.holder, b: u.swapped, c: u.target });
    if (w) out.push(w);
  }
  out.push(...pushMates(s, matchName));
  npcResolve(s);
  return out;
}

/** 奈落マッチの後（脱落の発表）：生き残った人を記録する */
export function recordPrisonAftermath(s: GameState, out: CharId): Hap[] {
  const res: Hap[] = [];
  for (const id of s.today.prisonRanking ?? []) {
    if (id === out || !s.actors[id]?.alive) continue;
    const h = pushHap(s, { kind: 'survived', a: id, b: out });
    if (h) res.push(h);
  }
  return res;
}

/** 今日の「おかえり」が済んだ印（もう話した人・この出来事で迎えた人） */
export const backGreeted = (s: GameState, npc: CharId): string => `backGreeted:${s.day}:${npc}`;
/**
 * 昨日の奈落マッチの後、昨夜のうちにもう話したか。決勝前夜は同じ棟で過ごすので、いつも会っている
 * （「おかえり」と迎えて夕食も食べた人が、決勝の朝にもう一度「戻ってきたんだ。よかった」と言った。12-25 通し）
 */
export function metAfterAbyss(s: GameState, npc: CharId): boolean {
  const at = s.flags[`heroTalk:${s.day - 1}:${npc}`];
  return s.day >= FINAL_DAY || (typeof at === 'number' && at >= CLOCK.prison);
}
/**
 * 奈落マッチの後、もう顔を合わせたか。「戻ってこれた」「戻ってきたのか」は、別の棟で待っていた相手との最初の一言だけ
 * （同じ奈落マッチに出ていた 2 人や、朝にさんざん話した後にも出ていた。2026-12-24）
 */
function metSinceMatch(s: GameState, h: Hap, npc: CharId): boolean {
  if (h.day < s.day && metAfterAbyss(s, npc)) return true;
  // 決勝前夜は、奈落棟から上がる場面（app/lateNights.ts）でもう迎えている
  if (h.day === s.day && s.day === FINAL_DAY - 1) return true;
  const rk = h.day === s.day ? s.today.prisonRanking : s.history.find((x) => x.day === h.day)?.prisonRanking;
  if (rk?.includes('hero') && rk.includes(npc)) return true;
  const at = s.flags[`heroTalk:${s.day}:${npc}`];
  return h.day < s.day ? at !== undefined : typeof at === 'number' && at >= CLOCK.prison;
}

// ---------------- 応じ方（性格と関係） ----------------

const per = (id: CharId) => NPC_BY_ID[id as NpcId]?.personality;

/** 約束を破った人の出方：返済の申し出・弁明・開き直り（相手への好意と性格で決まる。真同盟の相手には嘘をつかないので開き直らない） */
export function brokeStyle(s: GameState, breaker: CharId, victim: CharId, paid: number): 'refund' | 'excuse' | 'defiant' {
  const p = per(breaker);
  if (!p) return 'excuse';
  const like = victim === 'hero' ? friendOf(s, breaker) : rel(s, breaker, victim).like;
  const hostile = rel(s, breaker, victim).hostility;
  if (paid > 0 && s.actors[breaker].pieces >= 1 && p.scheming < 70 && (p.morality >= 60 || p.warmth >= 65 || like >= 60)) return 'refund';
  if (!isTrueAlly(s, breaker, victim) && (p.scheming >= 60 || (p.rational >= 70 && p.pride >= 60) || hostile >= 30)) return 'defiant';
  return 'excuse';
}

/** 破られた人の出方（NPC 同士）：許す・補償を求める・距離を置く */
export function victimResponse(s: GameState, victim: CharId, breaker: CharId, style: string): 'forgive' | 'compensate' | 'distance' {
  const p = per(victim);
  if (!p) return 'compensate';
  if (style === 'refund') return 'compensate';
  const like = rel(s, victim, breaker).like;
  if (p.warmth >= 60 && like >= 15 && style !== 'defiant') return 'forgive';
  if (p.suspicion >= 60 || p.pride >= 60 || style === 'defiant') return 'distance';
  return 'compensate';
}

/** 補償を求められた時に払うか */
function paysBack(_s: GameState, breaker: CharId, style: string): boolean {
  const p = per(breaker);
  if (style === 'refund') return true;
  if (style === 'defiant' || !p) return false;
  return p.morality >= 55 || p.warmth >= 60;
}

/** 緩い約束（次は協力しよう）。結果発表の後に結ぶので、使うのは翌日のクラウン・マッチから（その日の奈落マッチでは使い終えない） */
export function makePledge(s: GameState, from: CharId, to: CharId, note: string): Deal {
  const d: Deal = {
    id: uid(s, 'deal'), day: s.day, from, to, kind: 'pledge', payNow: 0, payOnSuccess: 0, untilDay: Math.min(s.day + 2, FINAL_DAY),
    status: 'active', witnesses: [], createdAt: s.simTime, note, startsDay: s.day + 1,
  };
  s.deals.push(d);
  return d;
}

/** NPC 同士の出来事に、当人たちが応じる（関係に残す。主人公は関わらない） */
export function npcResolve(s: GameState): void {
  const A = afterOf(s);
  for (const h of A.haps) {
    if (A.picks[h.id] || h.a === 'hero' || h.b === 'hero' || h.c === 'hero') continue;
    if (!s.actors[h.a]?.alive || !s.actors[h.b]?.alive) continue;
    if (h.kind === 'broke') {
      const style = brokeStyle(s, h.a, h.b, h.paid ?? 0);
      const resp = victimResponse(s, h.b, h.a, style);
      if (resp === 'forgive') { adjustRel(s, h.b, h.a, { hostility: -5, like: 3 }); adjustRel(s, h.a, h.b, { debt: 10, like: 2 }); }
      else if (resp === 'distance') adjustRel(s, h.b, h.a, { wary: 10, trust: -5 });
      else if (paysBack(s, h.a, style) && (h.paid ?? 0) > 0) {
        transfer(s, h.a, h.b, Math.min(h.paid ?? 0, s.actors[h.a].pieces), '約束の補償');
        adjustRel(s, h.b, h.a, { hostility: -4, trust: 3 });
      } else if (paysBack(s, h.a, style)) {
        // メダルの無い約束：次の競技での埋め合わせを約束する
        makePledge(s, h.a, h.b, '埋め合わせ');
        adjustRel(s, h.b, h.a, { hostility: -3, trust: 2 });
      } else adjustRel(s, h.b, h.a, { hostility: 8, like: -4 });
      A.picks[h.id] = `${style}/${resp}`;
    } else if (h.kind === 'coopSplit') {
      adjustRel(s, h.a, h.b, { debt: 15, like: 4 });
      // 助けられた側が次の協力を申し出る。相手が信じるか（信頼）で決まる
      const ok = rel(s, h.b, h.a).trust >= 45;
      if (ok) makePledge(s, h.a, h.b, '');
      A.picks[h.id] = ok ? 'trust' : 'no';
    } else A.picks[h.id] = 'seen';
  }
}

// ---------------- 主人公への反応 ----------------

export type Role =
  | 'theyBroke' | 'heroBroke' | 'helpedBy' | 'helpedHero' | 'savedByHero' | 'swappedByHero' | 'heroSaved' | 'heroSwapped'
  | 'mates' | 'survivor' | 'heroBack' | 'pact' | 'recall' | 'mourn';

export interface Reaction { role: Role; npc: NpcId; key: string; hap?: Hap; gone?: CharId; target?: CharId; deal?: Deal; prio: number }

/** 自分から近づいてでも話したい反応（謝る・礼を言う・抗議する・約束を確かめる） */
const STRONG: Role[] = ['theyBroke', 'heroBroke', 'savedByHero', 'swappedByHero', 'helpedBy', 'heroSaved', 'pact'];

const recent = (s: GameState, h: Hap) => h.day >= s.day - AFTER.window;

/** その人が、いま主人公に向ける反応（まだ済んでいないもののうち、いちばん重いもの） */
export function reactionFor(s: GameState, npc: NpcId): Reaction | null {
  const A = afterOf(s);
  const me = s.actors[npc];
  if (!me?.alive) return null;
  const out: Reaction[] = [];
  const add = (r: Omit<Reaction, 'npc'>) => { if (!A.done.includes(r.key)) out.push({ ...r, npc }); };
  // 競技で組んだ・助け合った人と一緒に残れた。インサイトの出来事に触れる一言が控えている人は、そちらに任せる（同じお礼を二度言わない）
  const mh = cinOwnTalk(s, npc) ? undefined : mateHap(s, npc);
  if (mh) add({ role: 'mates', key: mateKey(mh), hap: mh, prio: 6 });
  for (const h of A.haps) {
    if (!recent(s, h)) continue;
    const k = `${h.id}:${npc}`;
    // 約束を破った：前払いのメダルが無くても起きる（2026-12-01 から競技中の個人間のメダルは無い。ゲート・ハイスト・アウトブレイクの約束）
    if (h.kind === 'broke') {
      if (h.a === npc && h.b === 'hero') add({ role: 'theyBroke', key: k, hap: h, prio: 10 });
      if (h.a === 'hero' && h.b === npc) add({ role: 'heroBroke', key: k, hap: h, prio: 9 });
    }
    if (h.kind === 'coopSplit') {
      if (h.a === npc && h.b === 'hero') add({ role: 'helpedBy', key: k, hap: h, prio: 7 });
      if (h.a === 'hero' && h.b === npc) add({ role: 'helpedHero', key: k, hap: h, prio: 6 });
    }
    if (h.kind === 'rescued') {
      if (h.a === 'hero' && h.b === npc) add({ role: 'savedByHero', key: k, hap: h, prio: 8 });
      if (h.a === npc && h.b === 'hero') add({ role: 'heroSaved', key: k, hap: h, prio: 8 });
    }
    if (h.kind === 'swapped') {
      if (h.a === 'hero' && h.b === npc) add({ role: 'swappedByHero', key: k, hap: h, target: h.c, prio: 9 });
      if (h.a === npc && h.b === 'hero') add({ role: 'heroSwapped', key: k, hap: h, target: h.c, prio: 7 });
    }
    // 「昨夜の奈落マッチを生き残った」は、次の日のクラウン・マッチまで（決勝前夜に前の日の話が出ていた。2026-12-24）
    if (h.kind === 'survived' && !(h.day < s.day && s.today.mainRanking?.length) && !metSinceMatch(s, h, npc)) {
      const close = friendOf(s, npc) >= AFTER.survivorMin || sameAlliance(s, 'hero', npc);
      if (h.a === npc && close) add({ role: 'survivor', key: k, hap: h, gone: h.b, prio: 5 });
      if (h.a === 'hero' && friendOf(s, npc) >= AFTER.heroBackMin) add({ role: 'heroBack', key: k, hap: h, prio: 4 });
    }
  }
  // 奈落棟で交わした「二人とも残ったら明日は組もう」：二人とも残った朝（合流の時間）に確かめる
  for (const d of s.deals) {
    if (d.kind === 'pledge' && d.status === 'active' && d.note === PACT_NOTE && d.startsDay === s.day && (d.from === npc || d.to === npc) && (d.from === 'hero' || d.to === 'hero'))
      add({ role: 'pact', key: `pact:${d.id}:${npc}`, deal: d, prio: 6 });
  }
  // 脱落した翌日、その人と親しかった人は一人で過ごす（話しかけると一言）
  const m = mournOf(s);
  // 一人で過ごすのは夜になるまで。夜に初めて話した時に「今日は一人でいたくて」と言って、すぐ笑って雑談していた（2026-12-25 通し）
  if (m?.npc === npc && s.phase !== 'night') add({ role: 'mourn', key: `mourn:${s.day}:${npc}`, gone: m.gone, prio: 8 });
  // 脱落者を振り返る（1〜3 日後。1 日に 1 回だけ、誰か 1 人）
  // 今日脱落した人が出た夜は、前の日までの人を先に思い出さない（いなくなったばかりの人の話の前に、昨日の人の最初の日の言葉を引いた。12-25 通し）
  const justLeft = s.phase === 'night' && Object.values(s.actors).some((a) => !a.alive && a.eliminatedDay === s.day);
  if (!s.flags[`recall:${s.day}`] && !justLeft) {
    for (const a of Object.values(s.actors)) {
      if (a.alive || a.id === 'hero' || a.eliminatedDay === undefined) continue;
      const ago = s.day - a.eliminatedDay;
      if (ago < 1 || ago > 3 || !afterPerson(a.id as NpcId)) continue;
      if (s.flags[`recalled:${a.id}`]) continue; // 同じ人の同じ言葉は、大会を通して1回（次の日に別の人も同じ言葉を引いた。12-25 通し）
      if (rel(s, npc, a.id).like < AFTER.recallLike) continue;
      add({ role: 'recall', key: `recall:${a.id}:${npc}`, gone: a.id, prio: 2 });
    }
  }
  if (!out.length) return null;
  return out.sort((x, y) => y.prio - x.prio)[0];
}

export const PACT_NOTE = '奈落棟で：二人とも残ったら組む';

/** 自分から近づいてきて話したい反応があるか（1 日の回数と間を守る） */
export function wantsApproach(s: GameState, npc: NpcId): boolean {
  const A = afterOf(s);
  const r = reactionFor(s, npc);
  // インサイトの密約の結果・1 文字のおすそ分けも、自分から話しに来る（core/cin_social.ts）
  // 情報の波紋（責めに来る・言い訳をしに来る。core/ripple.ts）も
  // 一緒に残れたお礼（同じ側だっただけの人は、話しかけた時に言う）は、その日まだ誰も来ていない時に 1 人だけ
  const mate = r?.role === 'mates' && r.hap?.how !== 'mate' && !(A.auto?.day === s.day && A.auto.n > 0);
  if ((!r || !(STRONG.includes(r.role) || mate)) && !cinWantsApproach(s, npc) && !rippleWantsApproach(s, npc)) return false;
  if (distanced(s, npc) || aloneToday(s) === npc) return false;
  const au = A.auto;
  if (au && au.day === s.day && (au.n >= AFTER.autoPerDay || s.simTime - au.last < AFTER.autoGap)) return false;
  return true;
}

export function noteApproach(s: GameState): void {
  const A = afterOf(s);
  if (!A.auto || A.auto.day !== s.day) A.auto = { day: s.day, n: 0, last: 0 };
  A.auto.n += 1;
  A.auto.last = s.simTime;
}

/** 主人公が「距離を置く」を選んだ相手（その日と翌日は、自分から近づいてこない） */
export const distanced = (s: GameState, npc: NpcId): boolean => Number(s.flags[`distance:${npc}`] ?? -9) >= s.day;

export interface Choice { id: string; label: string }

/** 前の日の出来事か（反応は翌日まで残る。その時は「今日」「いま奈落棟にいる」と言わない） */
export const hapBefore = (s: GameState, h?: Hap): boolean => !!h && h.day < s.day;
/** 出来事の競技名。翌日に話す時は「昨日の」を付ける（次の競技の後に、前の日の競技名だけで話して食い違って見えた。2026-12-25） */
const hapMatch = (s: GameState, h?: Hap): string => (h?.match && hapBefore(s, h) && getLang() === 'ja' ? `昨日の${h.match}` : h?.match ?? '');

/** 「いま奈落棟にいる」言い方を、翌日に話す時の言い方（奈落棟だった）へ直す。長い形から順に見る */
const WING_PAST: [string, string][] = [
  // 救いの鍵の話を次の日にする時は「昨日」を付ける（2026-12-25 通し）
  ['……救いの鍵で', '……昨日、救いの鍵で'],
  ['奈落棟なんですけど', '奈落棟だったんですけど'], ['奈落棟なんですよ', '奈落棟だったんですよ'], ['奈落棟なんだけど', '奈落棟だったんだけど'], ['奈落棟なんて', '奈落棟だったなんて'],
  ['奈落棟ってのは', '奈落棟だったってのは'], ['奈落棟とは', '奈落棟だったとは'], ['奈落棟なの', '奈落棟だったの'],
  ['奈落棟ですけど', '奈落棟でしたけど'], ['奈落棟ですが', '奈落棟でしたが'], ['奈落棟です', '奈落棟でした'],
  ['奈落棟だけ', '奈落棟だったけ'], ['奈落棟だが', '奈落棟だったが'], ['奈落棟だよ', '奈落棟だったよ'], ['奈落棟だ。', '奈落棟だった。'], ['奈落棟よ', '奈落棟だったのよ'], ['私は下だが', '私は下だったが'],
];
export function pastWing(text: string): string {
  const hit = WING_PAST.find(([a]) => text.includes(a));
  return hit ? text.replace(hit[0], hit[1]) : text;
}

/** 反応の始めの台詞（相手の一言）。gone・target は名前に置き換える */
export function reactionOpen(s: GameState, r: Reaction): Line[] {
  const n = r.npc;
  const p = per(n);
  const v: Record<string, string | number> = { match: hapMatch(s, r.hap), target: r.target ? shortName(s, r.target) : '', gone: r.gone ? shortName(s, r.gone) : '', n: r.hap?.paid ?? 0 };
  const say = (key: string, e = 'normal'): Line => ({ s: n, t: hapBefore(s, r.hap) ? pastWing(aLine(key, n, v)) : aLine(key, n, v), e });
  switch (r.role) {
    case 'theyBroke': {
      const paid = r.hap!.paid ?? 0;
      const st = brokeStyle(s, n, 'hero', paid);
      // メダルの無い約束（0 で終わる版）は、競技名 {match} で話す
      return [say(`tb.open.${st}${paid > 0 ? '' : '0'}`, st === 'defiant' ? 'smirk' : 'sad')];
    }
    case 'heroBroke': {
      const st = (p?.pride ?? 0) >= 60 || rel(s, n, 'hero').hostility >= 25 ? 'angry' : (p?.warmth ?? 0) >= 60 ? 'hurt' : 'cold';
      return [say(`hb.open.${st}${(r.hap!.paid ?? 0) > 0 ? '' : '0'}`, st === 'angry' ? 'anger' : st === 'hurt' ? 'sad' : 'wary')];
    }
    case 'mates': {
      // 同じ中身が続いた時は、もう 1 つの言い方に替える
      const how = r.hap?.how ?? 'mate';
      const before = afterOf(s).haps.filter((h) => h.kind === 'mates' && h.a === n && h.how === how && h.day < r.hap!.day).length;
      // どちらかが救いの鍵で残った日は、「おかげで二人とも残れた」と言わない方の言い方にする（12-25 通し）
      const saved = afterOf(s).haps.some((h) => h.kind === 'rescued' && h.day === r.hap!.day && (h.b === 'hero' || h.b === n));
      return [say(`mt.${how}.${saved ? 1 : before % 2}`, 'smile')];
    }
    case 'helpedBy': return [say('cs.open', 'smile')];
    case 'helpedHero': return [say('cs2.open', 'normal')];
    case 'savedByHero': return [say((p?.pride ?? 0) >= 65 ? 'rs.open.proud' : 'rs.open.warm', (p?.pride ?? 0) >= 65 ? 'think' : 'smile')];
    case 'swappedByHero': {
      const angry = (p?.pride ?? 0) >= 55 || rel(s, n, 'hero').hostility >= 30;
      return [say(angry ? 'sw.open.angry' : 'sw.open.cold', angry ? 'anger' : 'wary')];
    }
    case 'heroSaved': return [say('hs.open', 'smile')];
    case 'heroSwapped': return [say('hw.open', 'sad')];
    case 'survivor': {
      const complex = !!r.gone && rel(s, n, r.gone).like >= 20;
      return [say(complex ? 'sv.open.complex' : 'sv.open', 'sad')];
    }
    case 'heroBack': return [say('hv.back', 'smile')];
    case 'pact': return [say('pa.kept', 'smile')];
    case 'recall': return [say('rc.line', 'sad')].map((l) => ({ ...l, t: lineText(l.t).replace('{quote}', lineText(afterPerson(r.gone as NpcId)?.quote ?? '')) }));
    case 'mourn': return [say('mourn.line', 'sad')];
  }
}

/** 「みんなに言う」を聞かせる相手：主人公と同じ棟にいる、破った人以外の生き残り */
const EXPOSE_FRIEND = 30;
export function exposeAudience(s: GameState, breaker: NpcId): NpcId[] {
  const prison = s.actors.hero.house === 'prison';
  return aliveNpcs(s).filter((id) => id !== breaker && (s.actors[id].house === 'prison') === prison);
}

/** 主人公の選び方（無ければ一言だけで終わる） */
export function reactionChoices(s: GameState, r: Reaction, tr: (k: string, v?: Record<string, string | number>) => string): Choice[] {
  const c = (id: string, v?: Record<string, string | number>): Choice => ({ id, label: tr(`after.c.${r.role}.${id}`, v) });
  switch (r.role) {
    // メダルの無い約束：補償の代わりに「次の競技で埋め合わせを求める」、返金の代わりに「次は守ると約束する」
    // 4つ目「みんなに言う」（2026-12-04 特殊条件「裏切りの直後」）：同じ棟に聞かせる相手がいる時だけ
    case 'theyBroke': return [
      ...((r.hap!.paid ?? 0) > 0 ? [c('forgive'), c('compensate', { n: r.hap!.paid ?? 0 }), c('distance')] : [c('forgive'), c('makeup'), c('distance')]),
      ...(exposeAudience(s, r.npc).length ? [c('expose')] : []),
    ];
    case 'heroBroke': return (r.hap!.paid ?? 0) > 0
      ? [c('sorry'), ...(s.actors.hero.pieces >= 1 ? [c('refund', { n: Math.min(r.hap!.paid ?? 0, s.actors.hero.pieces) })] : []), c('retort')]
      : [c('sorry'), c('promise'), c('retort')];
    case 'helpedBy': return [c('trust'), c('cond')];
    case 'helpedHero': return [c('thanks'), c('promise')];
    case 'savedByHero': return [c('nomind'), c('next')];
    case 'swappedByHero': return [c('explain'), c('sorry'), c('silent')];
    case 'heroSaved': return [c('thanks'), c('repay')];
    case 'heroSwapped': return [c('blame'), c('accept')];
    case 'survivor': return [c('cheer'), c('listen'), c('quiet')];
    default: return [];
  }
}

/** 選んだ結果を関係に残し、相手の返事を返す。反応は済んだ印をつける（同じ出来事に二度反応しない） */
export function applyReaction(s: GameState, r: Reaction, choice: string | null): { lines: Line[]; note?: { key: string; vars?: Record<string, string | number> } } {
  const A = afterOf(s);
  if (!A.done.includes(r.key)) A.done.push(r.key);
  if (r.role === 'recall') { s.flags[`recall:${s.day}`] = true; s.flags[`recalled:${r.gone}`] = true; }
  const n = r.npc;
  const p = per(n);
  const k = r.key;
  if (r.hap && choice) A.picks[`${r.hap.id}:hero`] = choice;
  const say = (key: string, e = 'normal', v: Record<string, string | number> = {}): Line => ({ s: n, t: aLine(key, n, v), e });
  const paid = r.hap?.paid ?? 0;
  // 競技の後に「今日は、一人でいたい」と言った人は、その夜も一人で過ごす（18:20 に言って、20:12 に取引を持ちかけ、22:08 に遊びの卓へ着いた。12-25 通し）
  if (r.role === 'mourn' && (s.phase === 'house' || s.phase === 'watch')) noteAloneNight(s, n);
  switch (r.role) {
    case 'theyBroke': {
      // ゲートの一言（gate.remark）と重ならないように、済んだ印をつける
      s.flags[`gateRemark:${n}`] = true;
      const st = brokeStyle(s, n, 'hero', paid);
      if (choice === 'forgive') {
        lifeFriend(s, n, 3, `after:${k}`);
        adjustRel(s, n, 'hero', { like: 4, debt: 10, hostility: -4 });
        adjustRel(s, 'hero', n, { trust: 3 });
        return { lines: [say('tb.r.forgive', 'smile')] };
      }
      if (choice === 'makeup') {
        // 次の競技で埋め合わせる（緩い約束として手帳に残る）。応じるかは補償と同じ決まり（性格と出方）
        if (paysBack(s, n, st)) {
          makePledge(s, n, 'hero', '埋め合わせ');
          adjustRel(s, 'hero', n, { trust: 2 });
          return { lines: [say('tb.r.makeupOk', 'normal')], note: { key: 'after.note.pledge', vars: { name: shortName(s, n) } } };
        }
        addFriend(s, 'hero', n, st === 'defiant' ? -4 : -2, `after:${k}`);
        adjustRel(s, n, 'hero', { hostility: st === 'defiant' ? 8 : 4 });
        return { lines: [say('tb.r.makeupNo', st === 'defiant' ? 'smirk' : 'sad')] };
      }
      if (choice === 'compensate') {
        if (paysBack(s, n, st) && paid > 0 && s.actors[n].pieces > 0) {
          const m = Math.min(paid, s.actors[n].pieces);
          transfer(s, n, 'hero', m, '約束の補償');
          adjustRel(s, 'hero', n, { trust: 2 });
          return { lines: [say('tb.r.paid', 'normal', { n: m })], note: { key: 'after.note.paidBack', vars: { name: shortName(s, n), n: m } } };
        }
        addFriend(s, 'hero', n, st === 'defiant' ? -4 : -2, `after:${k}`);
        adjustRel(s, n, 'hero', { hostility: st === 'defiant' ? 8 : 4 });
        return { lines: [say('tb.r.refuse', st === 'defiant' ? 'smirk' : 'sad')] };
      }
      if (choice === 'expose') {
        // みんなに言う：同じ棟の人の、破った人への信用が下がる。破った人と仲の良い人は、言いふらした主人公を少し嫌う。
        // 破った人は主人公を恨む（開き直る人ほど強く）。その日と翌日は近づいてこない
        const heard = exposeAudience(s, n);
        for (const m of heard) {
          adjustRel(s, m, n, { trust: -6, wary: 6 });
          if (rel(s, m, n).like >= EXPOSE_FRIEND) adjustRel(s, m, 'hero', { like: -2 });
          else adjustRel(s, m, 'hero', { trust: 1 });
        }
        adjustRel(s, n, 'hero', { hostility: st === 'defiant' ? 12 : 8, like: -4 });
        addFriend(s, 'hero', n, -3, `after:${k}`);
        s.flags[`distance:${n}`] = s.day + 1;
        const ja = getLang() === 'ja';
        const names = heard.slice(0, 3).map((m) => shortName(s, m)).join(ja ? '・' : ', ') + (heard.length > 3 ? (ja ? 'たち' : ' and others') : '');
        return { lines: [say(st === 'defiant' ? 'tb.r.exposeDefiant' : 'tb.r.expose', st === 'defiant' ? 'smirk' : 'sad')], note: { key: 'after.note.exposed', vars: { name: shortName(s, n), names } } };
      }
      // 距離を置く：その日と翌日は近づいてこない。主人公の側の信用も下がる
      s.flags[`distance:${n}`] = s.day + 1;
      adjustRel(s, 'hero', n, { trust: -10, wary: 10 });
      adjustRel(s, n, 'hero', { wary: 5 });
      return { lines: [say('tb.r.distance', 'sad')] };
    }
    case 'heroBroke': {
      s.flags[`gateRemark:${n}`] = true;
      // 「謝る」の理由（gate）も、この場で済ませる
      if (s.flags[`gatePromise:${n}`] === 'paidBroke' || s.flags[`gatePromise:${n}`] === 'broke') s.flags[`gatePromise:${n}`] = 'settled';
      if (choice === 'sorry') { lifeFriend(s, n, 3, `after:${k}`); adjustRel(s, n, 'hero', { hostility: -5 }); return { lines: [say('hb.r.sorry', 'normal')] }; }
      if (choice === 'promise') {
        // 次は守ると約束する（緩い約束として手帳に残る）
        lifeFriend(s, n, 4, `after:${k}`);
        adjustRel(s, n, 'hero', { hostility: -6, trust: 3 });
        makePledge(s, 'hero', n, '次は守る');
        return { lines: [say('hb.r.promise', 'normal')], note: { key: 'after.note.pledge', vars: { name: shortName(s, n) } } };
      }
      if (choice === 'refund') {
        const m = Math.min(paid, s.actors.hero.pieces);
        if (m > 0) transfer(s, 'hero', n, m, '約束の返金');
        lifeFriend(s, n, 6, `after:${k}`);
        adjustRel(s, n, 'hero', { hostility: -10, trust: 6 });
        return { lines: [say('hb.r.refund', 'think')], note: { key: 'after.note.refunded', vars: { name: shortName(s, n), n: m } } };
      }
      addFriend(s, 'hero', n, -2, `after:${k}`);
      if ((p?.rational ?? 0) >= 60) addRespect(s, n, 2, `after:${k}`);
      adjustRel(s, n, 'hero', { hostility: 4, wary: 6 });
      return { lines: [say('hb.r.retort', 'wary')] };
    }
    case 'helpedBy': {
      // 助けられた側（相手）が、次の協力を申し出た
      if (choice === 'trust') { lifeFriend(s, n, 3, `after:${k}`); makePledge(s, n, 'hero', ''); return { lines: [say('cs.r.trust', 'smile')], note: { key: 'after.note.pledge', vars: { name: shortName(s, n) } } }; }
      const ok = (p?.pride ?? 50) < 65 || friendOf(s, n) >= 50;
      if (ok) { lifeFriend(s, n, 1, `after:${k}`); addRespect(s, n, 3, `after:${k}`); makePledge(s, n, 'hero', '条件つき：先に相手が動く'); return { lines: [say('cs.r.condOk', 'normal')], note: { key: 'after.note.pledge', vars: { name: shortName(s, n) } } }; }
      return { lines: [say('cs.r.condNo', 'wary')] };
    }
    case 'helpedHero': {
      if (choice === 'promise') { lifeFriend(s, n, 2, `after:${k}`); adjustRel(s, n, 'hero', { trust: 4 }); makePledge(s, 'hero', n, ''); return { lines: [say('cs2.r.promise', 'smile')], note: { key: 'after.note.pledge', vars: { name: shortName(s, n) } } }; }
      lifeFriend(s, n, 3, `after:${k}`);
      return { lines: [say('cs2.r.thanks', 'smile')] };
    }
    case 'savedByHero': {
      if (choice === 'next') { lifeFriend(s, n, 1, `after:${k}`); makePledge(s, n, 'hero', ''); return { lines: [say('rs.r.next', 'normal')], note: { key: 'after.note.pledge', vars: { name: shortName(s, n) } } }; }
      lifeFriend(s, n, 2, `after:${k}`);
      return { lines: [say('rs.r.nomind', 'smile')] };
    }
    case 'swappedByHero': {
      if (choice === 'explain') {
        const ok = (p?.rational ?? 0) >= 55 || friendOf(s, n) >= 50;
        if (ok) { addRespect(s, n, 3, `after:${k}`); adjustRel(s, n, 'hero', { hostility: -5 }); return { lines: [say('sw.r.explainOk', 'think')] }; }
        adjustRel(s, n, 'hero', { hostility: 3 });
        return { lines: [say('sw.r.explainNg', 'anger')] };
      }
      if (choice === 'sorry') { lifeFriend(s, n, 2, `after:${k}`); adjustRel(s, n, 'hero', { hostility: -5 }); return { lines: [say('sw.r.sorry', 'sad')] }; }
      adjustRel(s, n, 'hero', { wary: 5 });
      return { lines: [say('sw.r.silent', 'wary')] };
    }
    case 'heroSaved': {
      if (choice === 'repay') { lifeFriend(s, n, 2, `after:${k}`); makePledge(s, 'hero', n, ''); return { lines: [say('hs.r.repay', 'smile')], note: { key: 'after.note.pledge', vars: { name: shortName(s, n) } } }; }
      lifeFriend(s, n, 3, `after:${k}`);
      return { lines: [say('hs.r.thanks', 'smile')] };
    }
    case 'heroSwapped': {
      if (choice === 'blame') { addFriend(s, 'hero', n, -2, `after:${k}`); adjustRel(s, n, 'hero', { wary: 5 }); return { lines: [say('hw.r.blame', 'sad')] }; }
      lifeFriend(s, n, 1, `after:${k}`);
      addRespect(s, n, 2, `after:${k}`);
      return { lines: [say('hw.r.accept', 'normal')] };
    }
    case 'survivor': {
      if (choice === 'cheer') {
        const proud = (p?.pride ?? 0) >= 65;
        lifeFriend(s, n, proud ? 1 : 3, `after:${k}`);
        return { lines: [say(proud ? 'sv.r.cheerProud' : 'sv.r.cheer', 'normal')] };
      }
      if (choice === 'listen') { lifeFriend(s, n, 2, `after:${k}`); adjustRel(s, n, 'hero', { trust: 3 }); return { lines: [say('sv.r.listen', 'normal')] }; }
      // そっとする：独りでいたい人（自立・疑い深い）には一番ありがたい
      const alone = (p?.independence ?? 50) >= 60 || (p?.suspicion ?? 50) >= 60;
      lifeFriend(s, n, alone ? 3 : 1, `after:${k}`);
      return { lines: [say('sv.r.quiet', 'normal')] };
    }
    case 'mates': {
      // done の印は上で付けたので、友好度だけ（payMate と同じ鍵）
      addFriend(s, 'hero', n, FRIEND.gain.mate, `mate:d${r.hap!.day}`);
      // ゲートの「約束どおりにしてくれた」・インサイトの「同じチームだった」を、続けてもう一度言わない
      if (s.flags[`gatePromise:${n}`] === 'kept') s.flags[`gateRemark:${n}`] = true;
      doneMateRemark(s, n);
      return { lines: [] };
    }
    case 'heroBack': s.flags[backGreeted(s, n)] = true; lifeFriend(s, n, 1, `after:${k}`); return { lines: [] };
    default: return { lines: [] };
  }
}

// ---------------- 脱落の後 ----------------

/** 脱落の翌日、脱落した人といちばん親しかった人（生活棟の人）は、いつもと別の場所で過ごす */
export function mournOf(s: GameState): { npc: NpcId; gone: CharId } | null {
  const gone = Object.values(s.actors).find((a) => !a.alive && a.id !== 'hero' && a.eliminatedDay === s.day - 1);
  if (!gone) return null;
  // 決勝の2人だけになったら、一人で過ごす役は置かない（「今日は一人でいたい」と言った直後に、2人の夕食や決勝前夜の話が始まる。12-25 通し）
  if (aliveNpcs(s).length < 2) return null;
  // その日のうちに別の人へ替わらない（競技の後に棟や気持ちが変わると、朝は笑っていた人が 15:00 に「今日は一人でいたい」と言った。12-25 の通し）
  const key = `mournWho:${s.day}`;
  const kept = s.flags[key] as NpcId | '' | undefined;
  if (kept !== undefined) return kept && s.actors[kept].alive && s.actors[kept].house !== 'prison' ? { npc: kept, gone: gone.id } : null;
  let best: NpcId | null = null;
  let v: number = AFTER.mournLike;
  for (const id of aliveNpcs(s)) {
    if (s.actors[id].house === 'prison') continue;
    const like = rel(s, id, gone.id).like;
    if (like >= v) { best = id; v = like; }
  }
  // 決めるのは生活の朝。それより前（脱落した夜など）に聞かれても残さない
  if (s.phase === 'morning') s.flags[key] = best ?? '';
  return best ? { npc: best, gone: gone.id } : null;
}

/** 今、一人で過ごしている人（夜になるまで）。話し込む・はしゃぐ・困りごとの出来事には出さない（12-25 の通し：「今日は一人にして」の直後に、笑って人を誘っていた） */
export const aloneToday = (s: GameState): NpcId | null => (s.phase === 'night' ? aloneNight(s) : s.flags[griefKey(s)] ? null : mournOf(s)?.npc ?? null);
/** 人の少ない終盤に、一人で過ごしていた人がもう主人公に話した印（その日はふだんどおりに戻る。core/lateTalks.ts） */
export const griefKey = (s: GameState): string => `griefTold:${s.day}`;
/** 脱落した夜に、声をかけたら「今は一人にしてくれ」と答えた人。その夜は、すぐ後の話し込む出来事などに出さない（直後に「はっはっは、愉快だ」と笑い合っていた。12-25 通し） */
export const noteAloneNight = (s: GameState, npc: NpcId): void => { s.flags[`aloneNight:${s.day}`] = npc; };
const aloneNight = (s: GameState): NpcId | null => {
  const n = s.flags[`aloneNight:${s.day}`] as NpcId | undefined;
  return n && s.actors[n]?.alive && aliveNpcs(s).length > 1 ? n : null;
};

/** 一人で過ごす場所（いつもの好きな場所でない、静かな部屋） */
export function mournRoom(npc: NpcId): string {
  const fav = NPC_BY_ID[npc]?.favoriteRooms ?? [];
  return ['study', 'talk_room', 'game_room'].find((r) => !fav.includes(r)) ?? 'study';
}

/** 食事の卓で、最近脱落した人の空いた席（主人公とよく食べていた人。脱落の後 2 日まで、1 人 1 回） */
export function emptySeat(s: GameState, at: NpcId[]): { gone: NpcId; who: NpcId | null } | null {
  const A = afterOf(s);
  for (const [id, m] of Object.entries(A.mealWith ?? {}) as [NpcId, { n: number; day: number }][]) {
    const a = s.actors[id];
    if (a.alive || !m || a.eliminatedDay === undefined || s.day - a.eliminatedDay > 2) continue;
    const key = `emptySeat:${id}`;
    if (A.done.includes(key)) continue;
    A.done.push(key);
    const who = [...at].sort((x, y) => rel(s, y, id).like - rel(s, x, id).like)[0] ?? null;
    return { gone: id, who: who && rel(s, who, id).like >= 10 ? who : null };
  }
  return null;
}

export function noteMealWith(s: GameState, ids: NpcId[]): void {
  const A = afterOf(s);
  A.mealWith ??= {};
  for (const id of ids) {
    const m = (A.mealWith[id] ??= { n: 0, day: s.day });
    m.n += 1;
    m.day = s.day;
  }
}

// ---------------- 食事の卓 ----------------

export interface MealTalk { kind: 'broke' | 'survivor' | 'ally'; a: NpcId | 'hero'; b?: NpcId | 'hero'; hap?: Hap; known: boolean; mediator: NpcId | null; style: 'soothe' | 'fact' | 'stir' | null }

/** 仲裁する人の出方（情が深い人はなだめ、合理的な人は事実を言い、腹黒い人はあおる） */
export function mediatorStyle(id: NpcId): 'soothe' | 'fact' | 'stir' | null {
  const p = per(id);
  if (!p) return null;
  if (p.scheming >= 65) return 'stir';
  if (p.warmth >= 60) return 'soothe';
  if (p.rational >= 60) return 'fact';
  return null;
}

/** 卓を囲んだ人（主人公と NPC）の中で、話題になる出来事（約束破り → 生還 → 同盟の順）。無ければ null */
export function mealTopic(s: GameState, at: NpcId[]): MealTalk | null {
  const A = afterOf(s);
  const table: (NpcId | 'hero')[] = ['hero', ...at];
  const third = (x: CharId, y?: CharId) => at.filter((n) => n !== x && n !== y).sort((p, q) => (per(q)?.warmth ?? 0) - (per(p)?.warmth ?? 0))[0] ?? null;
  for (const h of [...A.haps].reverse()) {
    if (!recent(s, h) || h.kind !== 'broke') continue;
    if (!table.includes(h.a as NpcId) || !table.includes(h.b as NpcId)) continue;
    const key = `meal:${h.id}`;
    if (A.done.includes(key)) continue;
    // 主人公が当事者か、主人公が見聞きした出来事（NPC 同士の言い合いを見た）だけ、はっきり分かる
    const known = h.a === 'hero' || h.b === 'hero' || A.done.includes(`saw:${h.id}`);
    const med = third(h.a, h.b);
    return { kind: 'broke', a: h.a as NpcId, b: h.b as NpcId, hap: h, known, mediator: med, style: med ? mediatorStyle(med) : null };
  }
  for (const h of [...A.haps].reverse()) {
    if (h.kind !== 'survived' || h.day < s.day - 1 || !at.includes(h.a as NpcId) || A.done.includes(`meal:${h.id}`)) continue;
    return { kind: 'survivor', a: h.a as NpcId, hap: h, known: true, mediator: null, style: null };
  }
  // 主人公が知っている同盟の 2 人（今日まだ話題にしていない）
  for (const x of at) for (const y of at) {
    if (x >= y || !sameAlliance(s, x, y)) continue;
    const al = allianceOf(s, x);
    if (!al || !s.actors.hero.knows[al.infoId] || A.done.includes(`mealAlly:${s.day}`)) continue;
    return { kind: 'ally', a: x, b: y, known: true, mediator: null, style: null };
  }
  return null;
}

/** 食事の話の結果を関係に残す（約束破りの 2 人は、話題しだいで硬くなったりほどけたりする） */
export function applyMealTopic(s: GameState, m: MealTalk, pick: 'match' | 'change' | 'listen'): void {
  const A = afterOf(s);
  if (m.hap) A.done.push(`meal:${m.hap.id}`);
  if (m.kind === 'ally') A.done.push(`mealAlly:${s.day}`);
  const both = [m.a, m.b].filter((x): x is NpcId => !!x && x !== 'hero');
  if (m.kind === 'broke' && m.b) {
    const a = m.a as CharId, b = m.b as CharId;
    if (pick === 'match') {
      adjustRel(s, b, a, { hostility: 3 });
      if (m.mediator && m.style === 'soothe') { adjustRel(s, b, a, { hostility: -5 }); for (const x of [a, b]) if (x !== 'hero') adjustRel(s, x, m.mediator, { like: 2 }); else lifeFriend(s, m.mediator, 2, `meal:${m.hap!.id}`); }
      if (m.mediator && m.style === 'stir') adjustRel(s, b, a, { hostility: 3 });
    } else if (pick === 'change') {
      adjustRel(s, b, a, { hostility: -1 });
      for (const x of both) lifeFriend(s, x, 1, `meal:${m.hap!.id}`);
    } else {
      adjustRel(s, b, a, { hostility: -2 });
      for (const x of both) lifeFriend(s, x, 2, `meal:${m.hap!.id}`);
      // 二人の話を聞いた：主人公も、何があったかを知る
      if (!m.known) witness(s, m.hap!);
    }
  } else if (m.kind === 'survivor') {
    lifeFriend(s, m.a as NpcId, pick === 'listen' ? 2 : 1, `meal:${m.hap!.id}`);
  }
}

/** 主人公が NPC 同士の出来事を見聞きした（手帳の情報に残す） */
export function witness(s: GameState, h: Hap): void {
  const A = afterOf(s);
  const key = `saw:${h.id}`;
  if (A.done.includes(key)) return;
  A.done.push(key);
  if (h.kind !== 'broke') return;
  const info = addInfo(s, { kind: 'fact', text: `DAY${h.day}：${shortName(s, h.a)}が${shortName(s, h.b)}との約束を破った（${h.match || '競技'}。本人たちの話を聞いた）`, truth: true, about: [h.a, h.b], source: h.b, value: 1, tags: ['after', 'broke'] });
  learn(s, 'hero', info.id, h.b, 0.9);
}

// ---------------- NPC 同士の出来事を、居合わせて見る ----------------

/** その日に生活棟で見られる NPC 同士の出来事（2 人とも生活棟にいて、主人公がまだ見ていないもの） */
export function afterPairCandidate(s: GameState): Hap | null {
  const A = afterOf(s);
  const here = (id: CharId) => s.actors[id]?.alive && s.actors[id].house !== 'prison' && id !== 'hero';
  return [...A.haps].reverse().find((h) => recent(s, h) && (h.kind === 'broke' || h.kind === 'rescued' || h.kind === 'coopSplit') && h.a !== 'hero' && h.b !== 'hero'
    && here(h.a) && here(h.b) && !A.done.includes(`saw:${h.id}`) && !A.done.includes(`staged:${h.id}`)) ?? null;
}

/** 見られる出来事の台詞（台詞は実際の応じ方 picks から作る） */
export function afterPairLines(s: GameState, h: Hap): Line[] {
  const A = afterOf(s);
  const [style, resp] = (A.picks[h.id] ?? 'excuse/compensate').split('/');
  const v = { match: hapMatch(s, h), target: h.c ? shortName(s, h.c) : '', n: h.paid ?? 0 };
  if (h.kind === 'broke') {
    // メダルの無い約束は、競技名で話す版（0）と、補償の代わりに埋め合わせ（makeup）
    const z = (h.paid ?? 0) > 0 ? '' : '0';
    const out: Line[] = [{ s: h.a, t: aLine(`tb.open.${style}${z}`, h.a, v), e: style === 'defiant' ? 'smirk' : 'sad' }];
    out.push({ s: h.b, t: aLine(`npc.v.${resp}${resp === 'compensate' ? z : ''}`, h.b, v), e: resp === 'forgive' ? 'normal' : 'wary' });
    if (resp === 'forgive') out.push({ s: h.a, t: aLine('tb.r.forgive', h.a, v), e: 'smile' });
    else if (resp === 'compensate') out.push({ s: h.a, t: aLine(z ? (paysBack(s, h.a, style) ? 'tb.r.makeupOk' : 'tb.r.makeupNo') : paysBack(s, h.a, style) ? 'tb.r.paid' : 'tb.r.refuse', h.a, { ...v, you: shortName(s, h.b) }), e: 'normal' });
    else out.push({ s: h.a, t: aLine('tb.r.distance', h.a, v), e: 'sad' });
    return out;
  }
  if (h.kind === 'rescued') return [{ s: h.b, t: aLine((per(h.b)?.pride ?? 0) >= 65 ? 'rs.open.proud' : 'rs.open.warm', h.b, v), e: 'smile' }, { s: h.a, t: aLine('hs.r.thanks', h.a, v), e: 'smile' }];
  return [{ s: h.a, t: hapBefore(s, h) ? pastWing(aLine('cs.open', h.a, v)) : aLine('cs.open', h.a, v), e: 'smile' }, { s: h.b, t: aLine(A.picks[h.id] === 'trust' ? 'cs.r.trust' : 'cs.r.condNo', h.b, v), e: 'normal' }];
}

/** 居合わせた主人公の選択：見守る／間に入る（間に入ると、2 人の言い合いが少しほどける） */
export function finishAfterPair(s: GameState, h: Hap, pick: 'watch' | 'step'): void {
  const A = afterOf(s);
  if (!A.done.includes(`staged:${h.id}`)) A.done.push(`staged:${h.id}`);
  witness(s, h);
  if (pick === 'step') {
    if (h.kind === 'broke') adjustRel(s, h.b, h.a, { hostility: -3 });
    lifeFriend(s, h.a as NpcId, 1, `pairStep:${h.id}`);
    lifeFriend(s, h.b as NpcId, 1, `pairStep:${h.id}`);
  }
}

// ---------------- 差し入れ ----------------

/** その人が今日落ち込んでいるか（奈落棟から戻った、約束を破られた、親しい人が脱落した、クラウン・マッチの順位が下の方だった） */
export function feelingDown(s: GameState, npc: NpcId): boolean {
  const A = afterOf(s);
  if (A.haps.some((h) => recent(s, h) && ((h.kind === 'survived' && h.a === npc) || (h.kind === 'broke' && h.b === npc) || (h.kind === 'swapped' && h.b === npc)))) return true;
  if (Object.values(s.actors).some((a) => !a.alive && a.eliminatedDay !== undefined && a.eliminatedDay >= s.day - 1 && rel(s, npc, a.id).like >= AFTER.mournLike)) return true;
  const r = s.today.mainRanking ?? [];
  const i = r.indexOf(npc);
  return i >= 0 && i >= Math.ceil(r.length * 0.7);
}

/** 差し入れの効き：同じ人に同じ品を何度も渡すと効きが落ちる（作業にしない）。落ち込んでいる日は足す。返すのは倍率・足す分・場面 */
export function giftContext(s: GameState, npc: NpcId, item: ItemId): { scale: number; bonus: number; why: 'down' | 'again' | null } {
  const A = afterOf(s);
  const key = `${npc}:${item}`;
  const count = (A.giftLog ??= {})[key] ?? 0;
  A.giftLog[key] = count + 1;
  const table = tasteOf(npc, item) === 'love' ? AFTER.giftRepeatLove : AFTER.giftRepeat;
  const scale = table[Math.min(count, table.length - 1)];
  const down = feelingDown(s, npc);
  return { scale, bonus: down ? AFTER.giftDown : 0, why: down ? 'down' : count >= 1 ? 'again' : null };
}

// ---------------- 夜の訪問（主人公が訪ねる） ----------------

export type NightMood = { kind: 'grief'; gone: CharId } | { kind: 'thanks' | 'askWhy' | 'anxious' } | null;

/** その夜の相手の様子（その日の出来事しだい）。grief は「一人でいたい」と断る */
export function nightMood(s: GameState, npc: NpcId): NightMood {
  const A = afterOf(s);
  const p = per(npc);
  const gone = Object.values(s.actors).find((a) => !a.alive && a.eliminatedDay === s.day && rel(s, npc, a.id).like >= AFTER.griefLike);
  if (gone) {
    const rng = Rng.derive(s.seed, `grief:${s.day}:${npc}`);
    if (rng.chance(0.35 + (p?.independence ?? 50) / 250)) return { kind: 'grief', gone: gone.id };
  }
  const today = (h: Hap) => h.day === s.day;
  const helped = A.haps.some((h) => today(h) && ((h.kind === 'rescued' && h.a === 'hero' && h.b === npc) || (h.kind === 'coopSplit' && h.a === npc && h.b === 'hero')))
    || (A.trouble?.[npc]?.day === s.day && ['together', 'asked', 'followed'].includes(A.trouble[npc]!.how))
    || (!['dislike', undefined].includes(lifeOf(s).gifted[`${s.day}:${npc}`]) && feelingDown(s, npc));
  if (helped) return { kind: 'thanks' };
  if (A.haps.some((h) => recent(s, h) && h.kind === 'broke' && h.a === npc && h.b === 'hero')) return { kind: 'askWhy' };
  const left = aliveIds(s).length;
  const r = s.today.mainRanking ?? [];
  const i = r.indexOf(npc);
  if (left <= 6 || (i >= 0 && i >= Math.floor(r.length / 2))) return { kind: 'anxious' };
  return null;
}

/** 出来事をきっかけに明かす身の上（1 人 2 つまで、順に） */
export function nextFrag(s: GameState, npc: NpcId): string | null {
  const A = afterOf(s);
  const list = afterPerson(npc)?.frags ?? [];
  for (let i = 0; i < list.length; i++) {
    const k = `${npc}:${i}`;
    if ((A.frags ??= []).includes(k)) continue;
    A.frags.push(k);
    return list[i];
  }
  return null;
}

// ---------------- NPC が主人公の部屋を訪ねる ----------------

export type VisitReason = { kind: 'reaction'; r: Reaction } | { kind: 'ally' };

/**
 * 消灯後、主人公の部屋を訪ねてくる人（明確な理由がある時だけ。毎晩ではない）。
 * 生活棟の人だけ（奈落棟の房は鍵がかかる）。理由：謝りたい・礼を言いたい・抗議したい（その日の出来事）、同盟の提案
 */
export function visitCandidate(s: GameState): { npc: NpcId; why: VisitReason } | null {
  const A = afterOf(s);
  if (s.actors.hero.house === 'prison' || lifeOf(s).nightDay === s.day || s.flags[`sneak:${s.day}`]) return null;
  if (A.visitDay !== undefined && s.day - A.visitDay < AFTER.visitGap) return null;
  if (s.flags[`visitTried:${s.day}`]) return null;
  const cands = aliveNpcs(s).filter((n) => s.actors[n].house !== 'prison' && !distanced(s, n));
  let best: { npc: NpcId; why: VisitReason; prio: number } | null = null;
  for (const n of cands) {
    const r = reactionFor(s, n);
    if (r && r.hap?.day === s.day && ['theyBroke', 'heroBroke', 'savedByHero', 'heroSaved'].includes(r.role)) {
      // 抗議に来るのは気位の高い人だけ。謝りに来るのは返す気のある人か、情の深い人
      const p = per(n);
      if (r.role === 'heroBroke' && (p?.pride ?? 0) < 60) continue;
      if (r.role === 'theyBroke' && brokeStyle(s, n, 'hero', r.hap.paid ?? 0) === 'defiant') continue;
      if (!best || r.prio > best.prio) best = { npc: n, why: { kind: 'reaction', r }, prio: r.prio };
    }
  }
  if (best) return { npc: best.npc, why: best.why };
  // 同盟の提案：友好度 40 以上で、まだ組んでいない人。相手が主人公の誘いを受ける気がある時だけ（日と人で決まる見込み）
  for (const n of cands.sort()) {
    if (friendOf(s, n) < 45 || allianceOf(s, n) || sameAlliance(s, 'hero', n)) continue;
    if (!allianceVerdict(s, 'hero', n).accept) continue;
    if (!Rng.derive(s.seed, `visitAlly:${s.day}:${n}`).chance(0.3)) continue;
    return { npc: n, why: { kind: 'ally' } };
  }
  return null;
}

// ---------------- 奈落棟 ----------------

/** 奈落棟の仲間（主人公と同じく奈落棟にいる、生きている人） */
export const prisonMates = (s: GameState): NpcId[] => aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');

export const prisonDone = (s: GameState, what: string): boolean => afterOf(s).prison?.[what] === s.day;
export function markPrison(s: GameState, what: string): void { (afterOf(s).prison ??= {})[what] = s.day; }

/** 配給の席で声をかけた時の返事（好意・敵意・合理性で、打ち解けるか断られるか） */
export function rationReply(s: GameState, npc: NpcId): 'warm' | 'cold' {
  const p = per(npc);
  const r = rel(s, npc, 'hero');
  const v = friendOf(s, npc) / 50 + (p?.warmth ?? 50) / 100 - r.hostility / 40 - ((p?.rational ?? 50) >= 70 ? 0.4 : 0);
  return v >= 0.9 ? 'warm' : 'cold';
}

/** 「二人とも残ったら明日は組もう」を受けるか（今夜は競う相手。敵意が強い人、主人公を脅威と見る人は断る） */
export function pactAccepts(s: GameState, npc: NpcId): boolean {
  const r = rel(s, npc, 'hero');
  if (r.hostility >= 30) return false;
  return friendOf(s, npc) >= 30 || r.trust >= 50 || (per(npc)?.rational ?? 0) >= 60;
}

/** 練習に誘ってくる人（今夜の相手のうち、仲がよく、情が深い人。敵意の強い人は誘わない） */
export function practiceInviter(s: GameState): NpcId | null {
  // 配給の席で「今は話しかけないで」と断った人は、その午後に自分から練習へ誘わない（2026-12-21 DAY6 のワット）
  const cold = s.flags[`rationCold:${s.day}`];
  // もう練習して癖を見せ合った人は、次の日に同じ言葉で誘わない（2026-12-25 通し）
  return prisonMates(s).filter((n) => rel(s, n, 'hero').hostility < 30 && n !== cold && !s.flags[`practiced:${n}`]
    // 話しかけると身構える人（あいさつが「用があるなら、手短に」の人）は、自分から練習に誘わない（2026-12-25 通し）
    && rel(s, n, 'hero').wary <= 60)
    .sort((a, b) => friendOf(s, b) + (per(b)?.warmth ?? 0) / 5 - (friendOf(s, a) + (per(a)?.warmth ?? 0) / 5))[0] ?? null;
}

/** 主人公の癖（実際の選び方から作る本当のこと。データが無ければ控えめな一般論） */
export function heroHabit(s: GameState, tr: (k: string) => string): string {
  const g = afterOf(s).heroGate ?? {};
  const total = Object.values(g).reduce((x, y) => x + y, 0);
  if (total >= 3) {
    const top = Object.entries(g).sort((a, b) => b[1] - a[1])[0][0];
    return tr(top === 'white' || top === 'red' || top === 'blue' ? `after.habit.${top}` : 'after.habit.bold');
  }
  return tr('after.habit.none');
}

/** 練習：お互いの癖を知る（手帳の情報に残す。本番の問題や正解は分からない） */
export function practice(s: GameState, npc: NpcId, heroHabitText: string): { mine: string; theirs: string; /** 前の練習でも同じ癖を見られた */ again: boolean } {
  markPrison(s, 'practice');
  s.flags[`practiced:${npc}`] = true;
  const theirs = afterPerson(npc)?.habit ?? '';
  const i1 = addInfo(s, { kind: 'profile', text: `${shortName(s, npc)}の癖：${theirs}（奈落棟の練習で見た）`, truth: true, about: [npc], source: npc, value: 1, tags: ['habit'] });
  learn(s, 'hero', i1.id, npc, 0.9);
  const i2 = addInfo(s, { kind: 'profile', text: `${shortName(s, 'hero')}の癖：${heroHabitText}（奈落棟の練習で見た）`, truth: true, about: ['hero'], source: 'hero', value: 1, tags: ['habit'] });
  learn(s, npc, i2.id, 'hero', 0.9);
  lifeFriend(s, npc, 2, `practice:${s.day}`);
  addRespect(s, npc, 2, `practice:${s.day}`);
  const again = s.flags.habitShown === heroHabitText;
  s.flags.habitShown = heroHabitText;
  return { mine: heroHabitText, theirs, again };
}

/** 格子越しの夜話の相手（隣の房の人。今夜を生き残って奈落棟にいる人のうち、いちばん仲のいい人） */
export function barsPartner(s: GameState): NpcId | null {
  // 前の夜も同じ人と話したなら、次の夜に同じ話を繰り返さない（2026-12-25 通し）
  return prisonMates(s).filter((n) => s.flags[`barsWith:${s.day - 1}`] !== n).sort((a, b) => friendOf(s, b) - friendOf(s, a))[0] ?? null;
}

/** 格子越しの夜話の結果：敗因を話すと打ち解け、相手は主人公の弱みを知る。伏せると、疑い深い人・合理的な人は一目置く */
export function finishBars(s: GameState, npc: NpcId, pick: 'share' | 'hide'): 'share' | 'hideOk' | 'hideSad' {
  markPrison(s, 'bars');
  s.flags[`barsWith:${s.day}`] = npc;
  if (pick === 'share') {
    lifeFriend(s, npc, 4, `bars:${s.day}`);
    adjustRel(s, npc, 'hero', { trust: 5 });
    const i = addInfo(s, { kind: 'profile', text: `${shortName(s, 'hero')}は、DAY${s.day}の敗因を自分から話した（格子越しの夜話）`, truth: true, about: ['hero'], source: 'hero', value: 1, tags: ['weakness'] });
    learn(s, npc, i.id, 'hero', 1);
    return 'share';
  }
  const p = per(npc);
  if ((p?.suspicion ?? 0) >= 55 || (p?.rational ?? 0) >= 60) { addRespect(s, npc, 2, `bars:${s.day}`); return 'hideOk'; }
  return 'hideSad';
}

/** 脱落者がいる日、未完了の約束の終わり方（手帳に理由を残す） */
export function endReasonFor(s: GameState, out: CharId): string {
  return `${shortName(s, out)}の脱落（DAY${s.day}）で終了`;
}

/** 棟へ歩く時のつぶやき（奈落棟が 2 回目以降なら again） */
export function walkLine(s: GameState, npc: NpcId): string | null {
  const w = afterPerson(npc)?.walk;
  if (!w) return null;
  // 前の夜も上で寝た人は、「今日はちゃんとしたベッドで」「上に戻れました」と言わない（2026-12-25 通し）
  if (s.actors[npc].house !== 'prison') return lineText((s.day < 2 || sleptLiving(s, npc)) && w.stay ? w.stay : w.living);
  const before = s.history.some((d) => d.prisonRanking?.includes(npc));
  return lineText(before ? w.again : w.prison);
}
