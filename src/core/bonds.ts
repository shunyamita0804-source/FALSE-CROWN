/**
 * 生活中の人間関係の記録（第一フェーズ集中開発指示 2026-11-30 の 10〜13 章。設計は docs/talk_notebook.md）。描画から独立。
 *
 * - 生活中の同盟（LifeAlliance）：複数人。1 人が入れる同盟は 1 つ。加入は本人（誘われた人）の承諾だけで決まる。
 *   競技中の「協力」（state.deals の alliance。期限つき）とは別の記録。同盟は関係の約束で、競技中の行動・依頼の承諾を強制しない。
 * - 計略の依頼（LifeRequest）：同盟の仲間に頼む「口添え・紹介」と「同盟へ勧誘」。承諾 → 実行（その日の夜）→ 成功／不成立の報告。
 *   礼は成功報酬（本人決定 2026-11-30）：成功した時だけ払う。不成立・取りやめ・対象の脱落では払わない。成功の条件と額は頼む前に見せる。
 * - 貸し借りの延滞：期限を過ぎても債務は残る（延滞）。強制の取り立て・即脱落はしない。信用の低下は延滞になった 1 回だけ。
 * - 通知（Notice）：「新しい情報」「○○から報告」「同盟成立」など。押すと中身・情報源・日を確かめられる（ui/notices.ts）。
 *
 * 判断は主人公と NPC で同じ関数（主人公への補正なし）。内部の好意・信頼は画面に数値で出さない。
 * 手帳の表示は主人公が知っていることだけ（他人の同盟は、知るまで描かない）。コマンドの実行可否は実際の最新状態で決める。
 */
import { addFriend, FRIEND, friendWeight, respectWeight, teamAccepts, teamWeight } from './friendship';
import { NPC_BY_ID, twinOf, type CharId, type NpcId } from '../data/characters';
import { perceivedStrength } from '../npc/negotiation';
import { activeDeals, addInfo, adjustRel, aliveIds, learn, log, rel, shortName, transfer, uid } from './state';
import type { Deal, GameState } from './types';
import { clockMinutes } from './clock';
import { ARC, aliveCount, openingBoost, endgameLoosen, endgameWeight, escapeBoost, pairBond, pickDefector } from './allianceArc';
import { t } from '../i18n/i18n';

const names = (s: GameState, ids: CharId[]) => ids.map((m) => shortName(s, m)).join(t('bonds.sep'));

/** 決めていない数値は、ここで変えられるようにしておく（本人の確認前の仮の値） */
export const BONDS = {
  /** 借りられる枚数の上限 */
  loanMax: 3,
  /** 返済期限の選択肢（今日から何日後の消灯まで） */
  loanDueDays: [1, 2] as number[],
  /** 延滞になった時の、貸し手からの信用の低下（1 回だけ） */
  overdueTrust: -12,
  /** 延滞のまま返した時の、信用の戻り（期限内の返済 +10 より小さい） */
  lateRepayTrust: 4,
  /** 計略の依頼の礼（成功報酬。本人決定 2026-11-30）：口添え・紹介 1、勧誘 2。成功した時だけ払う */
  requestPay: { intro: 1, recruit: 2 } as Record<RequestKind, number>,
  /** 成功報酬を払えなかった時の、引き受けた人からの信用の低下（1 回） */
  unpaidTrust: -10,
  /** 引き抜きで上乗せできるメダルの上限（2026-11-30 本人：固い同盟でも大きく払えば崩せる余地を残す） */
  poachMax: 10,
  /** 同盟が続いた日数で固くなる分（1 日あたり、上限）。情の深い人ほど固くなる */
  poachAgePerDay: 0.12,
  poachAgeMax: 0.9,
  /** 引き抜きの基本の重さ（ただで抜ける人を減らす） */
  poachBase: 0.6,
};

// ---------------- 型 ----------------

export interface LifeAlliance {
  id: string;
  members: CharId[];
  /** 結成した日 */
  day: number;
  /** 解散した日（2 人未満になった） */
  endedDay?: number;
  /** 同盟の情報（state.infos の id）。仲間は知っている。ほかの人は噂・目撃で知る */
  infoId: string;
}

export type RequestKind = 'intro' | 'recruit';
export type RequestStatus = 'pending' | 'success' | 'failed' | 'cancelled';
export interface LifeRequest {
  id: string;
  /** 頼んだ人 */
  client: CharId;
  /** 引き受けた人（同盟の仲間） */
  agent: CharId;
  kind: RequestKind;
  /** 対象（紹介してもらう相手・勧誘する相手） */
  target: CharId;
  /** 礼（成功報酬の額）。v0.44 までの依頼（successFee が無い）は、引き受けた時に払い済み */
  pay: number;
  /** 成功報酬の依頼か（v0.45.0 から）。無い古い依頼は前払い済みとして扱う */
  successFee?: boolean;
  /** 成功して実際に払った枚数 */
  paid?: number;
  day: number;
  /** この日の夜までに実行する */
  dueDay: number;
  status: RequestStatus;
  /** 結果の短い説明（主人公が知ってよいことだけ） */
  result?: string;
  doneDay?: number;
}

/** seen：自分の目で見かけた、自分に関わらない人の動き（1 日 1 件にまとめる。core/state.ts learn） */
export type NoticeKind = 'info' | 'report' | 'alliance' | 'loan' | 'gift' | 'seen';
export interface Notice {
  id: string;
  kind: NoticeKind;
  day: number;
  /** ゲーム内の時刻（分） */
  at?: number;
  title: string;
  text: string;
  /** 情報源（人の id、'self'、'public'） */
  from?: CharId | 'self' | 'public';
  /** 関係する人（同盟成立の顔の並び） */
  people?: CharId[];
  infoId?: string;
  read: boolean;
  /** 自分のことが書かれた情報 */
  mine?: boolean;
  /** 見かけたことのまとめ（同じ文は回数だけ数える） */
  lines?: { text: string; n: number; at?: number }[];
}

/** 自分に関わるお知らせか（同盟・借り・報告・受け取り、または自分が当事者） */
export const noticeMine = (n: Notice): boolean => n.kind !== 'seen' && (n.kind !== 'info' || !!n.mine);
/** 未読の数に入れるお知らせ（見かけたことのまとめは入れない） */
export const noticeCounts = (n: Notice): boolean => n.kind !== 'seen';

// ---------------- 通知 ----------------

export function notices(s: GameState): Notice[] {
  return (s.notices ??= []);
}

export function notify(s: GameState, n: Omit<Notice, 'id' | 'day' | 'read'> & { day?: number }): Notice {
  const list = notices(s);
  const item: Notice = { id: uid(s, 'ntc'), day: n.day ?? s.day, at: n.at ?? clockMinutes(s), read: false, ...n };
  list.push(item);
  if (list.length > 200) list.splice(0, list.length - 200);
  return item;
}

export const unreadNotices = (s: GameState) => notices(s).filter((n) => !n.read && noticeCounts(n));

// ---------------- 同盟 ----------------

export function alliances(s: GameState): LifeAlliance[] {
  return (s.alliances ??= []);
}

/** その人が今入っている同盟 */
export function allianceOf(s: GameState, id: CharId): LifeAlliance | undefined {
  return alliances(s).find((a) => a.endedDay === undefined && a.members.includes(id));
}

/** 2 人が同じ同盟の仲間か（実際の最新の状態） */
export function sameAlliance(s: GameState, a: CharId, b: CharId): boolean {
  const x = allianceOf(s, a);
  return !!x && x.members.includes(b);
}

export function allyIds(s: GameState, id: CharId): CharId[] {
  return (allianceOf(s, id)?.members ?? []).filter((m) => m !== id);
}

/**
 * 双子だけの組か（最初から真同盟。2026-12-24 本人）。よその同盟に入っているのとは違い、誘えば 2 人そろって加わる。
 */
export const twinPair = (members: CharId[]): boolean => members.length === 2 && twinOf(members[0]) === members[1];
/** よその同盟（双子だけの組は数えない） */
export function otherAlliance(s: GameState, id: CharId): LifeAlliance | undefined {
  const a = allianceOf(s, id);
  return a && !twinPair(a.members) ? a : undefined;
}

export interface AllianceVerdict { accept: boolean; reason: 'ok' | 'trust' | 'busy' | 'already' | 'hostile' }

/**
 * to が from の同盟の誘いを受けるか。性格・信頼・好意・相手の強さの印象・味方の少なさで決める（乱数なし、主人公の補正なし）。
 * 誘われた人がすでに別の同盟にいる時は断る（理由は「今は決められない」としか言わない。ほかの同盟を漏らさない）。
 */
export function allianceVerdict(s: GameState, from: CharId, to: CharId, boost = 0): AllianceVerdict {
  if (!s.actors[from]?.alive || !s.actors[to]?.alive || from === to) return { accept: false, reason: 'busy' };
  if (sameAlliance(s, from, to)) return { accept: false, reason: 'already' };
  if (to === 'hero') return { accept: false, reason: 'busy' }; // 主人公は画面で自分で決める
  const def = NPC_BY_ID[to as NpcId];
  const r = rel(s, to, from);
  if (r.hostility >= 40 || r.wary >= 70) return { accept: false, reason: 'hostile' };
  if (otherAlliance(s, to)) return { accept: false, reason: 'busy' };
  const per = def.personality;
  const strength = perceivedStrength(s, from);
  const size = allianceOf(s, from)?.members.length ?? 1;
  // 逃げ道（恩・窮地・孤立。core/allianceArc.ts）と、終盤の「勝てるのは一人」の重み（合理的・欲の強い人ほど新しく組まない）
  const escape = escapeBoost(s, to, (id) => !!allianceOf(s, id)) + openingBoost(s, to);
  const late = endgameWeight(s) * ((per.rational + per.greed) / 200);
  // 主人公の誘い：その日に要る尊敬か、その人に要る友好度を超えていれば、基本は受ける（2026-12-06 本人「尊敬度があるとチームを組みやすい」、2026-12-24 本人「友好度があれば可能に」）
  if (from === 'hero' && teamAccepts(s, to, 'ally')) return { accept: true, reason: 'ok' };
  const v = (r.trust - 45) / 18 + (r.like - 25) / 30 - (r.wary - 30) / 40 + (strength - 0.45) * 1.6 + (per.loyalty - 50) / 80 + (per.followership - 50) / 90 - (per.independence - 50) / 70 - (size >= 4 ? 0.6 : 0) + boost + escape - late + (from === 'hero' ? friendWeight(s, to, from) * 0.6 + teamWeight(s, to) * 0.9 : 0);
  if (v >= 0.25) return { accept: true, reason: 'ok' };
  return { accept: false, reason: r.trust < 45 ? 'trust' : 'busy' };
}

/** 同盟を結ぶ（from の同盟に to が入る。from が無所属なら 2 人で作る）。仲間は全員、加入を知る */
export function joinAlliance(s: GameState, from: CharId, to: CharId): LifeAlliance {
  let a = allianceOf(s, from);
  if (!a) {
    const info = addInfo(s, { kind: 'fact', text: '', truth: true, about: [from], source: from, value: 2, tags: ['alliance', 'life'] });
    a = { id: uid(s, 'ally'), members: [from], day: s.day, infoId: info.id };
    alliances(s).push(a);
  }
  if (!a.members.includes(to)) a.members.push(to);
  // 双子は、片方が入ればもう片方も一緒に入る（2 人だけの組は、ここでほどいて 1 つにまとめる）
  for (const m of [from, to]) {
    const tw = twinOf(m);
    if (!tw || !s.actors[tw]?.alive || a.members.includes(tw) || otherAlliance(s, tw)) continue;
    const old = alliances(s).find((x) => x !== a && x.endedDay === undefined && x.members.includes(tw));
    if (old) old.endedDay = s.day;
    a.members.push(tw);
  }
  refreshAllianceInfo(s, a);
  for (const m of a.members) {
    for (const o of a.members) if (m !== o) adjustRel(s, m, o, { trust: 4, like: 3 });
    learn(s, m, a.infoId, 'self', 1);
  }
  // 記録（手帳）に残すのは主人公の同盟だけ（ほかの人どうしの同盟は、見聞きしない限り知らない）
  if (a.members.includes('hero')) log(s, t('bonds.logAlly', { names: names(s, a.members) }), 'deal');
  // 主人公のいる同盟に入った・主人公が入った：仲間との友好度が上がる（同じ同盟の同じ人は 1 回）
  if (a.members.includes('hero')) for (const m of a.members) if (m !== 'hero' && (m === to || twinOf(to) === m || to === 'hero' || from === 'hero')) addFriend(s, 'hero', m, FRIEND.gain.alliance, `ally:${a.id}:${m}`);
  if (a.members.includes('hero')) {
    notify(s, { kind: 'alliance', title: t('ally.formed'), text: t('bonds.allyOf', { names: names(s, a.members) }), people: [...a.members], from: 'self' });
  }
  return a;
}

/**
 * 同盟の顔ぶれが変わった時は、新しい情報として出し直す（前の情報は書き換えない）。
 * 前の顔ぶれを知っている人の手帳は、新しい情報を知るまで前のまま（主人公が知らない変化で手帳を書き換えない）。
 */
function refreshAllianceInfo(s: GameState, a: LifeAlliance): void {
  const text = t('bonds.allyInfo', { names: names(s, a.members) });
  const cur = s.infos[a.infoId];
  if (cur && !cur.text) {
    // 作ったばかり（まだ誰も知らない）の情報だけは、その場で文を入れる
    cur.text = text;
    cur.about = [...a.members];
    return;
  }
  if (cur && cur.text === text) return;
  const info = addInfo(s, { kind: 'fact', text, truth: true, about: [...a.members], source: a.members[0], value: 2, tags: ['alliance', 'life'] });
  a.infoId = info.id;
}

/**
 * 同盟から抜ける（自分の意思・脱落）。抜けたことは仲間に伝わる。2 人未満になったら解散。
 * 手帳の同盟の線は、主人公がそれを知った時だけ変わる（新しい事実の情報として渡す）。
 */
export function leaveAlliance(s: GameState, id: CharId, why: 'leave' | 'out'): void {
  const a = allianceOf(s, id);
  if (!a) return;
  a.members = a.members.filter((m) => m !== id);
  const rest = [...a.members];
  if (why === 'leave') for (const m of rest) adjustRel(s, m, id, { trust: -6, like: -3 });
  if (why === 'leave') for (const m of rest) addFriend(s, m, id, FRIEND.gain.leave, `leave:${a.id}:${id}`);
  if (rest.length < 2) a.endedDay = s.day;
  // 抜けた・解散したという新しい事実。仲間は直接知る
  const text = why === 'out'
    ? t('bonds.outElim', { name: shortName(s, id) }) + (rest.length < 2 ? t('bonds.dissolved') : '')
    : t('bonds.outLeft', { name: shortName(s, id) }) + (rest.length < 2 ? t('bonds.dissolved') : '');
  const info = addInfo(s, { kind: 'fact', text, truth: true, about: [id, ...rest], source: id, value: 1, tags: ['alliance', 'life', 'left'] });
  for (const m of [id, ...rest]) if (s.actors[m]?.alive || m === 'hero') learn(s, m, info.id, 'self', 1);
  if (rest.length >= 2) {
    refreshAllianceInfo(s, a);
    for (const m of rest) learn(s, m, a.infoId, 'self', 1);
  }
  if (rest.includes('hero') || id === 'hero') notify(s, { kind: 'alliance', title: rest.length < 2 ? t('bonds.tDissolved') : t('bonds.tChanged'), text, people: [id, ...rest], from: 'self', infoId: info.id });
}

export interface PoachVerdict { accept: boolean; reason: 'ok' | 'never' | 'loyal' | 'hostile' }

/**
 * 主人公が、別の同盟にいる人を自分の側へ引き抜けるか（本人の要望 2026-11-30）。
 * 友好度・尊敬・今の仲間との仲・同盟の長さ・裏の性格・上乗せのメダル（0〜10）で決まる。乱数なし。
 * 0% の人は作らない（本人 2026-11-30「組めない人もいるけど可能性 0% じゃない」）：
 * - 欲の強い人・合理的な人はメダルや主人公の強さで動く。長く続いた同盟ほど固く、10 個積んでやっと、という所まで上がる
 * - 原則の人（素直さ 9 以上かつ約束を守る 8 以上、または仲間を売らない・約束を必ず守る人）にはメダルがほとんど効かない。
 *   代わりの逃げ道は「今の仲間との仲が壊れた時」（仲間に裏切られた・約束を破られた）と「主人公との友好度がとても高い時」
 */
export function poachVerdict(s: GameState, npc: CharId, pay: number): PoachVerdict {
  const def = NPC_BY_ID[npc as NpcId];
  const cur = allianceOf(s, npc);
  if (!def || !cur || cur.members.includes('hero')) return { accept: false, reason: 'loyal' };
  const r = rel(s, npc, 'hero');
  if (r.hostility >= 40 || r.wary >= 70) return { accept: false, reason: 'hostile' };
  // 双子の相方は一緒に移るので、引き止める仲間には数えない
  const mates = cur.members.filter((m) => m !== npc && twinOf(npc) !== m);
  const bond = mates.reduce((sum, m) => { const x = rel(s, npc, m); return sum + (x.trust + x.like - x.wary) / 100; }, 0) / Math.max(1, mates.length);
  const per = def.personality;
  const pct = (x: number) => x / 100;
  const principled = (per.honesty >= 90 && per.loyalty >= 80) || !!def.rules.keepsContracts || !!def.rules.refuseBetrayFriends;
  const greed = (per.greed - 50) / 100 + (def.rules.profitFirst ? 0.4 : 0);
  // 同盟が続いた日数で固くなる（情の深い人ほど）
  // 終盤は「勝てるのは一人」で、どんな同盟もゆるむ（10 メダルでの挽回が現実的になる。core/allianceArc.ts）
  const loosen = endgameLoosen(s);
  const age = Math.min(BONDS.poachAgeMax, Math.max(0, s.day - cur.day) * BONDS.poachAgePerDay) * (0.5 + pct(per.warmth)) * loosen;
  const escape = escapeBoost(s, npc, (id) => !!allianceOf(s, id));
  // メダルの効きは、終盤ほど大きい（「勝てるのは一人」なので、手持ちを増やす意味が重くなる）
  const perPiece = (principled ? 0.04 : 0.12 + Math.max(0, greed) * 0.35 + pct(per.rational) * 0.08) * (1 + endgameWeight(s));
  const v = friendWeight(s, npc, 'hero') * (0.5 + pct(per.warmth) * 0.8) + respectWeight(s, npc) * (0.3 + pct(per.pride) * 0.4)
    + (perceivedStrength(s, 'hero') - 0.45) * (0.6 + pct(per.rational) * 1.2)
    - bond * (0.5 + pct(per.warmth) * 0.8) * loosen - age - (per.loyalty - 50) / 45 - (per.morality - 50) / 120 + (per.independence - 50) / 120
    + pay * perPiece + escape - BONDS.poachBase - (principled ? 0.6 : 0);
  if (v >= 0) return { accept: true, reason: 'ok' };
  return { accept: false, reason: principled ? 'never' : 'loyal' };
}

/** 引き抜きが決まった：今の同盟を抜けて、主人公の同盟に入る。元の仲間は主人公を少し警戒する */
export function poachToHero(s: GameState, npc: CharId, pay: number): LifeAlliance {
  const old = allianceOf(s, npc);
  const tw = twinOf(npc);
  const mates = (old?.members ?? []).filter((m) => m !== npc && m !== tw);
  if (pay > 0) transfer(s, 'hero', npc, pay, '引き抜きの礼');
  leaveAlliance(s, npc, 'leave');
  if (tw && old?.members.includes(tw) && old.endedDay === undefined) leaveAlliance(s, tw, 'leave');
  for (const m of mates) adjustRel(s, m, 'hero', { trust: -5, wary: 6 });
  return joinAlliance(s, 'hero', npc);
}

/**
 * NPC 同士の同盟（1 日 1 回、夜に）。信頼・好意の高い組から、主導性のある人が誘い、相手の判断で決まる。
 * 主人公は誘う側にも誘われる側にもならない（主人公への誘いは会話で行う）。
 */
export function npcAllianceTick(s: GameState): void {
  const key = `npcAlly:${s.day}`;
  if (s.flags[key]) return;
  s.flags[key] = true;
  // 終盤：「勝てるのは一人」で、合理的な人・欲の強い人が同盟を抜けることがある（1 晩に 1 人まで。core/allianceArc.ts）
  const live = alliances(s).filter((a) => a.endedDay === undefined);
  const defector = pickDefector(s, live);
  if (defector) {
    const mates = allyIds(s, defector);
    leaveAlliance(s, defector, 'leave');
    if (mates.includes('hero')) notify(s, { kind: 'alliance', title: t('arc.defectTitle'), text: t('arc.defectText', { name: shortName(s, defector), line: t(`arc.defect.${defector}`) }), people: [defector], from: defector });
  }
  // NPC どうしの同盟：関係・性格の相性・日数・窮地で決まる（pairBond）。誘うのは主導性のある人か、窮地の人
  const ids = aliveIds(s).filter((x) => x !== 'hero');
  const cands: { a: CharId; b: CharId; v: number }[] = [];
  for (const a of ids) {
    const per = NPC_BY_ID[a as NpcId].personality;
    if (per.initiative < 40 && per.dominance < 50 && per.followership < 60) continue;
    for (const b of ids) {
      if (a === b || sameAlliance(s, a, b) || allianceOf(s, b)) continue;
      const mine = allianceOf(s, a);
      if (mine && (mine.members.length >= 4 || mine.members.includes('hero'))) continue;
      // 加入：今の仲間全員との結びつきの平均で見る
      const group = mine ? mine.members : [a];
      const v = group.reduce((sum, m) => sum + pairBond(s, m, b), 0) / group.length;
      if (v >= ARC.npcThreshold) cands.push({ a, b, v });
    }
  }
  cands.sort((x, y) => y.v - x.v || (x.a + x.b).localeCompare(y.a + y.b));
  let made = 0;
  for (const c of cands) {
    if (made >= ARC.npcPerNight) break;
    if (sameAlliance(s, c.a, c.b) || allianceOf(s, c.b) || c.b === defector) continue;
    const mine = allianceOf(s, c.a);
    if (mine && mine.members.length >= 4) continue;
    joinAlliance(s, c.a, c.b);
    made++;
  }
  void aliveCount;
}

// ---------------- 計略の依頼 ----------------

export function requests(s: GameState): LifeRequest[] {
  return (s.requests ??= []);
}

/** 依頼の成功報酬（決まった額。相手や関係では変えない） */
export function requestPrice(_s: GameState, _agent: CharId, _client: CharId, kind: RequestKind): number {
  return BONDS.requestPay[kind];
}

export interface RequestVerdict { accept: boolean; reason: 'ok' | 'trust' | 'busy' | 'target' }

/**
 * 依頼を引き受けるか。同盟の仲間でも断ることがある（主人公にも NPC にも同じ判断）。
 * 断る理由は、引き受ける人の気持ちの範囲だけ（「その人とは話しにくい」など）。主人公の知らない同盟や秘密は理由に出さない。
 */
export function requestVerdict(s: GameState, client: CharId, agent: CharId, kind: RequestKind, target: CharId): RequestVerdict {
  if (!sameAlliance(s, client, agent)) return { accept: false, reason: 'trust' };
  if (!s.actors[target]?.alive || target === agent || target === client) return { accept: false, reason: 'target' };
  if (requests(s).some((q) => q.status === 'pending' && q.agent === agent)) return { accept: false, reason: 'busy' };
  const per = NPC_BY_ID[agent as NpcId].personality;
  const rc = rel(s, agent, client);
  const rt = rel(s, agent, target);
  if (rt.hostility >= 40 || rt.wary >= 70) return { accept: false, reason: 'target' };
  const v = (rc.trust - 40) / 20 + (rc.like - 20) / 40 + (per.loyalty - 50) / 60 + (per.initiative - 50) / 100 - (kind === 'recruit' ? 0.3 : 0);
  return v >= 0.2 ? { accept: true, reason: 'ok' } : { accept: false, reason: 'trust' };
}

/** 依頼を成立させる。礼は成功報酬なので、ここではメダルを動かさない */
export function makeRequest(s: GameState, client: CharId, agent: CharId, kind: RequestKind, target: CharId, pay: number): LifeRequest | null {
  const q: LifeRequest = { id: uid(s, 'req'), client, agent, kind, target, pay, successFee: true, day: s.day, dueDay: s.day, status: 'pending' };
  requests(s).push(q);
  adjustRel(s, agent, client, { trust: 2 });
  if (client === 'hero') log(s, t('bonds.logReq', { agent: shortName(s, agent), target: shortName(s, target), what: t(`bonds.kind.${kind}`) }), 'deal');
  return q;
}

const kindLabel = (k: RequestKind) => t(`bonds.kind.${k}`);
export const requestLabel = kindLabel;

function report(s: GameState, q: LifeRequest): void {
  if (q.client !== 'hero') return;
  notify(s, { kind: 'report', title: t('bonds.reportFrom', { name: shortName(s, q.agent) }), text: t('bonds.reportText', { target: shortName(s, q.target), what: kindLabel(q.kind), result: q.result ?? '' }), from: q.agent, people: [q.agent, q.target] });
}

/** 取りやめ（実行できなくなった）。成功報酬なので礼は払わない */
function cancel(s: GameState, q: LifeRequest, why: string): void {
  q.status = 'cancelled';
  q.doneDay = s.day;
  // 古い（前払いの）依頼は礼を返す
  if (!q.successFee && q.pay > 0 && s.actors[q.agent].alive) transfer(s, q.agent, q.client, Math.min(q.pay, s.actors[q.agent].pieces), t('bonds.whyCancelRefund'));
  q.result = why + (q.pay ? t(q.successFee ? 'bonds.noFee' : 'bonds.refunded', { n: q.pay }) : '');
  report(s, q);
}

/** 成功した依頼の礼を払う。足りなければ払える分だけ払い、引き受けた人の信用が 1 回下がる */
function payFee(s: GameState, q: LifeRequest): string {
  if (!q.pay || !q.successFee) return '';
  const have = s.actors[q.client].pieces;
  const n = Math.min(q.pay, have);
  if (n > 0) transfer(s, q.client, q.agent, n, t('bonds.whyFee'));
  q.paid = n;
  if (n < q.pay) { adjustRel(s, q.agent, q.client, { trust: BONDS.unpaidTrust, wary: 6 }); return t('bonds.feeShort', { n, need: q.pay }); }
  return t('bonds.feePaid', { n });
}

/**
 * その日の夜に、引き受けた依頼を実行する（実行の直前に、実際の最新の状態でもう一度確かめる）。
 * 結果は必ず成功するとは限らない。主人公の知らない理由（相手が裏で別の同盟にいる等）で不成立の時も、ふつうの不成立と同じ文で終える。
 */
export function resolveRequests(s: GameState): void {
  for (const q of requests(s)) {
    if (q.status !== 'pending' || q.dueDay > s.day) continue;
    if (!s.actors[q.agent].alive) { cancel(s, q, t('bonds.cElim', { name: shortName(s, q.agent) })); continue; }
    if (!s.actors[q.target].alive) { cancel(s, q, t('bonds.cElim', { name: shortName(s, q.target) })); continue; }
    if (!s.actors[q.client].alive) { q.status = 'cancelled'; q.doneDay = s.day; continue; }
    if (!sameAlliance(s, q.client, q.agent)) { cancel(s, q, t('bonds.cLeft', { name: shortName(s, q.agent) })); continue; }
    if (q.kind === 'recruit' && sameAlliance(s, q.client, q.target)) { cancel(s, q, t('bonds.cAlready', { name: shortName(s, q.target) })); continue; }
    const ra = rel(s, q.target, q.agent);
    // 口添え・紹介：紹介する人への信頼が厚いほど、相手の印象が動く
    const word = (ra.trust - 35) / 25 + (ra.like - 20) / 40;
    let ok = false;
    if (q.kind === 'intro') {
      ok = word >= 0.2 && rel(s, q.target, q.client).hostility < 40;
      if (ok) adjustRel(s, q.target, q.client, { like: 5, trust: 6, wary: -4 });
    } else {
      const v = allianceVerdict(s, q.client, q.target, Math.max(0, word) * 0.6);
      ok = v.accept;
      if (ok) joinAlliance(s, q.client, q.target);
    }
    q.status = ok ? 'success' : 'failed';
    q.doneDay = s.day;
    q.result = ok
      ? q.kind === 'intro' ? t('bonds.introOk', { name: shortName(s, q.target) }) : t('bonds.recruitOk', { name: shortName(s, q.target) })
      : q.kind === 'intro' ? t('bonds.introNg') : t('bonds.recruitNg', { name: shortName(s, q.target) });
    if (ok) q.result += payFee(s, q);
    if (ok) addFriend(s, q.client, q.agent, FRIEND.gain.request, `req:${q.id}`);
    else if (q.pay && q.successFee) q.result += t('bonds.noFee');
    report(s, q);
  }
}

// ---------------- 脱落 ----------------

/** 脱落した人を、同盟・依頼から外す（脱落の処理の後に呼ぶ）。何度呼んでも同じ */
export function onEliminated(s: GameState, id: CharId): void {
  if (allianceOf(s, id)) leaveAlliance(s, id, 'out');
  for (const q of requests(s)) {
    if (q.status !== 'pending') continue;
    if (q.agent === id || q.target === id) cancel(s, q, t('bonds.cElim', { name: shortName(s, id) }));
    // 頼んだ人が脱落した依頼も取りやめ（夜を待たずに片づける）
    else if (q.client === id) { q.status = 'cancelled'; q.doneDay = s.day; }
  }
}

// ---------------- 貸し借り ----------------

/** 期限の表示（「DAY3 の消灯まで」） */
export const dueText = (day: number) => t('pf.dueOpt', { day });

/** 主人公が借りている（返していない）貸し借り */
export function heroLoans(s: GameState, other?: CharId): Deal[] {
  return s.deals.filter((d) => d.kind === 'loan' && d.from === 'hero' && (d.status === 'active' || d.status === 'overdue') && (!other || d.to === other));
}

/**
 * 期限の日の終わりの、主人公の借金の処理：返していなければ延滞にする（債務は残す）。信用の低下は 1 回だけ。
 * NPC 同士の貸し借りは negotiation.ts の expireDeals（返すか・不払いか）。
 */
export function overdueTick(s: GameState): void {
  for (const d of s.deals) {
    if (d.kind !== 'loan' || d.from !== 'hero' || d.status !== 'active') continue;
    if (d.untilDay > s.day) continue;
    if (!s.actors[d.to].alive) { d.status = 'expired'; continue; }
    d.status = 'overdue';
    if (!d.penalized) {
      d.penalized = true;
      adjustRel(s, d.to, 'hero', { trust: BONDS.overdueTrust, like: -3 });
      addFriend(s, 'hero', d.to, FRIEND.gain.overdue, `overdue:${d.id}`);
    }
    notify(s, { kind: 'loan', title: t('bonds.tOverdue'), text: t(d.note === 'cin:pay' ? 'bonds.overdueCin' : 'bonds.overdueText', { name: shortName(s, d.to), n: d.payOnSuccess, due: dueText(d.untilDay) }), from: 'self', people: ['hero', d.to] });
  }
}

/** 主人公が返す（期限内・延滞のどちらでも）。足りなければ false */
export function repayLoan(s: GameState, d: Deal): boolean {
  if (d.status !== 'active' && d.status !== 'overdue') return false;
  if (!transfer(s, 'hero', d.to, d.payOnSuccess, t('bonds.whyRepay'))) return false;
  const late = d.status === 'overdue';
  d.status = 'fulfilled';
  d.note = late ? t('bonds.paidLate') : t('bonds.paidOnTime');
  adjustRel(s, d.to, 'hero', late ? { trust: BONDS.lateRepayTrust, like: 1 } : { trust: 10, like: 3 });
  addFriend(s, 'hero', d.to, late ? FRIEND.gain.repayLate : FRIEND.gain.repay, `repay:${d.id}`);
  return true;
}

/** 延滞がある間、その貸し手は新しく貸さない */
export function hasOverdueWith(s: GameState, borrower: CharId, lender: CharId): boolean {
  return s.deals.some((d) => d.kind === 'loan' && d.from === borrower && d.to === lender && d.status === 'overdue');
}

/** 誰とも結んでいない、または破棄された約束を除いた、主人公の「約束カード」に出す取引 */
export function heroPromiseDeals(s: GameState): Deal[] {
  return s.deals.filter((d) => (d.from === 'hero' || d.to === 'hero') && (d.kind === 'loan' || d.kind === 'pledge') && d.status !== 'expired').slice().reverse();
}

export { activeDeals };
