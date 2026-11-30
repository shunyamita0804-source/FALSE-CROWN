/**
 * 手帳「関係一覧」の中身（表示用の読み取りだけ。状態は一切書き換えない）。
 *
 * 載せるのは、主人公が見聞きして知っていることだけ。
 * - 親密度〈推定〉は、主人公が相手の返事や態度から読み取った好意（npc/social.ts の attitudeStep）。内部の好意・信頼・警戒・恩義・裏切りやすさは使わない。
 * - 協力と約束は、主人公が当事者として成立させた取引（state.deals）と救済の約束だけ。成立した事実であって、相手が守る保証ではない。
 * - 裏で破棄された約束は、主人公がそれを知るまで「破棄」と出さない（一覧を開くだけで新しい情報を得ないように）。
 * - 他の人どうしの関係は、主人公の知っている情報（actors.hero.knows）から、出所（目撃・本人の発言・噂・公表）と確かさを付けて並べる。
 *   内部の同盟や好意から自動で作らない。
 */
import { dataText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { abilityStep, luckStep, SHOWN_ABILITIES } from '../data/abilities';
import { displayName, NPC_BY_ID, NPC_IDS, type CharId, type NpcId } from '../data/characters';
import { attitudeStep } from '../npc/social';
import { friendOf, isTrueAlly } from './friendship';
import { shortName } from './state';
import type { Deal, DealStatus, GameState, Info, Known } from './types';

/** 協力関係として数える取引（その期間、手を組んでいる） */
const COOP_KINDS = new Set<string>(['alliance', 'nonaggression', 'plan']);
/** 生活中の緩い約束「次は協力しよう」（v0.29.0 で追加される取引の種類） */
const PLEDGE = 'pledge';

export type RelSort = 'name' | 'step';
export interface RelFilter {
  coop?: boolean;
  promise?: boolean;
}

export interface PromiseView {
  deal?: Deal;
  /** 一覧に出す短い要約 */
  short: string;
  /** 主人公から見た状態 */
  status: DealStatus;
  /** 誰が何をする約束か（詳細に出す） */
  who: 'hero' | 'them' | 'both';
}

export interface RelationRow {
  id: NpcId;
  name: string;
  kana: string;
  met: boolean;
  alive: boolean;
  outDay?: number;
  house: 'living' | 'prison' | null;
  /** 0 = 未確認、1〜5 = 推定の段階 */
  step: 0 | 1 | 2 | 3 | 4 | 5;
  /** 友好度 0〜100（core/friendship.ts。人物画面に出す数字。真同盟なら 100） */
  friend: number;
  /** 真同盟の相手 */
  trueAlly: boolean;
  /** いま有効な協力（同盟・不可侵・作戦） */
  coop: PromiseView[];
  /** いま有効な約束（協力の約束、返済、成功報酬、救済など） */
  promises: PromiseView[];
}

/** 主人公から見た取引の状態。裏で破られていても、主人公が知らなければ期限まで「有効」に見える */
export function heroStatus(s: GameState, d: Deal): DealStatus {
  if (d.status !== 'broken') return d.status;
  const other = d.from === 'hero' ? d.to : d.from;
  if (heroKnowsBreak(s, other, d.day)) return 'broken';
  return d.untilDay >= s.day && s.actors[other]?.alive ? 'active' : 'expired';
}

/** 主人公が、その人との約束が破られたことを知っているか（自分が破った場合も含む） */
function heroKnowsBreak(s: GameState, other: CharId, sinceDay: number): boolean {
  for (const k of Object.keys(s.actors.hero.knows)) {
    const i = s.infos[k];
    if (!i || i.kind !== 'betrayal' || i.day < sinceDay) continue;
    if (i.about.includes(other) && i.about.includes('hero')) return true;
  }
  return false;
}

function who(actor: CharId | undefined): PromiseView['who'] {
  return actor === 'hero' ? 'hero' : actor ? 'them' : 'both';
}

/** 取引の短い要約（一覧用、20 文字前後） */
export function shortDeal(s: GameState, d: Deal): PromiseView {
  const status = heroStatus(s, d);
  const kind = d.kind as string;
  switch (kind) {
    case 'alliance': return { deal: d, status, who: 'both', short: t('rv.alliance', { day: d.untilDay }) };
    case 'nonaggression': return { deal: d, status, who: 'both', short: t('rv.nap', { day: d.untilDay }) };
    case 'plan': return { deal: d, status, who: who(d.performer ?? d.from), short: t('rv.plan', { label: d.plan?.label ?? '' }) };
    case PLEDGE: return { deal: d, status, who: 'both', short: t('rv.pledge') };
    case 'loan': return { deal: d, status, who: who(d.from), short: t(d.from === 'hero' ? 'rv.loanYou' : 'rv.loanThem', { n: d.payOnSuccess }) };
    case 'info_sell': return { deal: d, status, who: 'both', short: t('rv.infoSell') };
    case 'info_swap': return { deal: d, status, who: 'both', short: t('rv.infoSwap') };
    case 'gift': return { deal: d, status, who: who(d.from), short: t('rv.gift') };
    case 'poach': return { deal: d, status, who: who(d.to), short: t('rv.poach', { name: d.target ? shortName(s, d.target) : '' }) };
    default: return { deal: d, status, who: 'both', short: kind };
  }
}

/** まだ果たされていない義務が残っている約束か（協力の約束・返済・成功報酬） */
function isPromise(d: Deal): boolean {
  const kind = d.kind as string;
  return kind === PLEDGE || kind === 'loan' || (d.payOnSuccess > 0 && !d.paidLater);
}

/** 主人公とその人の取引（新しい順）。主人公が当事者のものだけ */
export function dealsWith(s: GameState, id: CharId): Deal[] {
  return s.deals.filter((d) => (d.from === 'hero' && d.to === id) || (d.to === 'hero' && d.from === id)).slice().reverse();
}

/** 今日の救済の約束（主人公が当事者のもの） */
export function rescueWith(s: GameState, id: CharId): PromiseView[] {
  return (s.today.rescuePromises ?? [])
    .filter((p) => (p.from === 'hero' && p.to === id) || (p.to === 'hero' && p.from === id))
    .map((p) => ({ status: 'active' as DealStatus, who: p.from === 'hero' ? ('hero' as const) : ('them' as const), short: p.from === 'hero' ? t('rv.rescueGive') : t('rv.rescueGet') }));
}

export function relationRows(s: GameState, sort: RelSort = 'name', filter: RelFilter = {}): RelationRow[] {
  const rows = NPC_IDS.map((id): RelationRow => {
    const a = s.actors[id];
    const dn = displayName(id);
    const live = dealsWith(s, id).map((d) => shortDeal(s, d)).filter((v) => v.status === 'active');
    const coop = live.filter((v) => COOP_KINDS.has(v.deal!.kind));
    const promises = [...live.filter((v) => isPromise(v.deal!)), ...rescueWith(s, id)];
    return {
      id,
      name: dn.name,
      kana: dn.kana || dn.name,
      met: !!s.flags[`heroMet_${id}`],
      alive: a.alive,
      outDay: a.alive ? undefined : a.eliminatedDay,
      house: a.alive ? a.house ?? null : null,
      step: attitudeStep(s, id),
      friend: friendOf(s, id),
      trueAlly: isTrueAlly(s, id),
      coop,
      promises,
    };
  }).filter((r) => (!filter.coop || r.coop.length > 0) && (!filter.promise || r.promises.length > 0));
  const byName = (x: RelationRow, y: RelationRow) => x.kana.localeCompare(y.kana, 'ja');
  // 親密度順：推定の高い順。未確認は最後。脱落者は生存者の後ろ
  if (sort === 'step') rows.sort((x, y) => Number(y.alive) - Number(x.alive) || y.friend - x.friend || byName(x, y));
  else rows.sort((x, y) => Number(y.alive) - Number(x.alive) || byName(x, y));
  return rows;
}

// ---------------- 他の人どうしの関係 ----------------

export type OtherSource = 'sight' | 'self' | 'rumor' | 'public';
export interface OtherRelation {
  info: Info;
  pair: [CharId, CharId];
  source: OtherSource;
  /** 噂の時、誰から聞いたか */
  teller?: CharId;
  /** 確かさの目安（出所で決める。真偽そのものではない） */
  sure: 'sure' | 'claimed' | 'unconfirmed';
  day: number;
}

/** 関係の情報として扱わない種類 */
const NOT_RELATION = new Set(['profile', 'result', 'clue']);

/**
 * 主人公が知っている「他の人どうしの関係」。主人公の関わらない 2 人以上についての情報だけ。
 * 出所：自分で見た＝目撃、当事者から聞いた＝本人の発言、他の人から聞いた＝噂、公表された＝公表。
 */
export function otherRelations(s: GameState, focus?: CharId): OtherRelation[] {
  const out: OtherRelation[] = [];
  for (const [k, kn] of Object.entries(s.actors.hero.knows) as [string, Known][]) {
    const info = s.infos[k];
    if (!info || NOT_RELATION.has(info.kind)) continue;
    if (info.about.includes('hero')) continue; // 主人公が当事者の話は「あなたとの関係」の側
    const people = [...new Set(info.about)];
    if (people.length < 2) continue;
    if (focus && !people.includes(focus)) continue;
    const pair: [CharId, CharId] = [people[0], people[1]];
    let source: OtherSource;
    let teller: CharId | undefined;
    if (kn.from === 'self') source = 'sight';
    else if (kn.from === 'public') source = 'public';
    else if (info.about.includes(kn.from)) {
      source = 'self';
      teller = kn.from;
    } else {
      source = 'rumor';
      teller = kn.from;
    }
    const sure = source === 'sight' || source === 'public' ? 'sure' : source === 'self' ? 'claimed' : 'unconfirmed';
    out.push({ info, pair, source, teller, sure, day: kn.day });
  }
  return out.sort((a, b) => b.day - a.day);
}

/** その人の年齢・職業（会ったことがある時だけ） */
export function profileLine(s: GameState, id: NpcId): string | null {
  if (!s.flags[`heroMet_${id}`]) return null;
  const def = NPC_BY_ID[id];
  return t('rv.ageJob', { age: def.age, job: dataText('intro', `job.${def.id}`, def.job) });
}

/** 表示する段階（会っていなければ null）。画面とテストで共用 */
export function abilityRows(s: GameState, id: NpcId): { key: string; step: number }[] | null {
  if (!s.flags[`heroMet_${id}`]) return null;
  const st = NPC_BY_ID[id].stats;
  return SHOWN_ABILITIES.map((k) => ({ key: k, step: k === 'luck' ? luckStep(st[k]) : abilityStep(st[k]) }));
}

// ---------------- 関係図（手帳） ----------------

export interface MapEdge {
  a: CharId;
  b: CharId;
  /** 確かめた同盟（実線）／噂・推測（点線） */
  kind: 'ally' | 'rumor';
  day: number;
  text: string;
}

/**
 * 関係図の線。主人公の知っている情報だけから作る（内部の同盟から直接は作らない）。
 * - 実線：主人公が当事者の同盟、目撃・公表で確かめた同盟。
 * - 点線：伝聞・本人の申告・目撃からの推測（個室への出入りなど）。
 * - 同じ 2 人について、後から「抜けた・解散した」を知っていれば線は消す。古い噂は入手日を残す。
 */
export function mapEdges(s: GameState): MapEdge[] {
  const hero = s.actors.hero;
  const latest = new Map<string, { kn: Known; info: Info }>();
  const key = (a: CharId, b: CharId) => [a, b].sort().join('|');
  const known = (Object.entries(hero.knows) as [string, Known][]).map(([k, kn]) => ({ kn, info: s.infos[k] })).filter((x) => !!x.info).sort((x, y) => x.kn.day - y.kn.day || x.info.day - y.info.day);
  for (const x of known) {
    const i = x.info;
    const relevant = i.tags.includes('alliance') || i.tags.includes('sighting') || (i.kind === 'rumor' && i.about.length >= 2) || (i.kind === 'deal' && i.tags.includes('alliance'));
    if (!relevant) continue;
    if (i.tags.includes('left')) {
      // 抜けた人（about[0]）と、残りの人との線を消す
      const [who, ...rest] = i.about;
      for (const r of rest) latest.delete(key(who, r));
      continue;
    }
    const people = [...new Set(i.about)];
    for (let p = 0; p < people.length; p++) for (let q = p + 1; q < people.length; q++) latest.set(key(people[p], people[q]), x);
  }
  const out: MapEdge[] = [];
  for (const [k, { kn, info }] of latest) {
    const [a, b] = k.split('|') as [CharId, CharId];
    const firsthand = kn.from === 'self' || kn.from === 'public' || info.about.includes('hero');
    const sure = info.tags.includes('alliance') && firsthand && !info.tags.includes('sighting') && kn.conf >= 0.9;
    out.push({ a, b, kind: sure ? 'ally' : 'rumor', day: kn.day, text: info.text });
  }
  return out;
}

// ---------------- 知っている同盟のまとまり（手帳の同盟の図・名札の横の色） ----------------

export interface KnownAlliance {
  /** 色の番号（ALLY_COLORS の添え字）。知った順に振る */
  color: number;
  members: CharId[];
  /** 確かめた同盟（実線の線だけでつながる） */
  sure: boolean;
  /** 主人公の同盟か */
  mine: boolean;
  day: number;
}

/** 同盟の色（図と名札の印でそろえる）。主人公の同盟は金 */
/** 同盟の色。UI 第4便の alliance_dot_1〜6 と同じ色・同じ並び（0 はあなたの同盟の金） */
export const ALLY_COLORS = ['#d8b058', '#48c0b0', '#9880d0', '#e080a8', '#88b860', '#e09850'];

/**
 * 主人公が知っている同盟のまとまり。関係図の線（主人公の知っている情報）だけから作る。
 * 確かめた線でつながった人を 1 つの同盟とし、噂だけの組は sure=false で別に出す。内部の同盟は見ない。
 */
export function knownAlliances(s: GameState): KnownAlliance[] {
  const edges = mapEdges(s).filter((e) => s.actors[e.a] && s.actors[e.b]);
  const groups: { members: Set<CharId>; sure: boolean; day: number }[] = [];
  const build = (sure: boolean) => {
    const parent = new Map<CharId, CharId>();
    const find = (x: CharId): CharId => { while (parent.get(x) !== x) x = parent.get(x)!; return x; };
    const day = new Map<CharId, number>();
    for (const e of edges.filter((x) => (x.kind === 'ally') === sure)) {
      for (const p of [e.a, e.b]) if (!parent.has(p)) parent.set(p, p);
      const ra = find(e.a), rb = find(e.b);
      if (ra !== rb) parent.set(ra, rb);
      const r = find(e.a);
      day.set(r, Math.min(day.get(r) ?? 99, day.get(ra) ?? 99, day.get(rb) ?? 99, e.day));
    }
    const out = new Map<CharId, CharId[]>();
    for (const p of parent.keys()) out.set(find(p), [...(out.get(find(p)) ?? []), p]);
    for (const [r, m] of out) groups.push({ members: new Set(m), sure, day: day.get(r) ?? s.day });
  };
  build(true);
  build(false);
  // 確かめた同盟にいる 2 人の間の噂は、別の組にしない
  const sureOf = (id: CharId) => groups.find((g) => g.sure && g.members.has(id));
  const list = groups.filter((g) => g.sure || ![...g.members].every((m) => sureOf(m) && sureOf(m) === sureOf([...g.members][0])));
  const ordered = list.map((g) => ({ ...g, mine: g.members.has('hero') })).sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.sure) - Number(a.sure) || a.day - b.day || [...a.members].sort().join().localeCompare([...b.members].sort().join()));
  let c = 1;
  return ordered.map((g) => ({ members: [...g.members].sort((a, b) => (a === 'hero' ? -1 : b === 'hero' ? 1 : a.localeCompare(b))), sure: g.sure, mine: g.mine, day: g.day, color: g.mine && g.sure ? 0 : g.sure ? (c++ % (ALLY_COLORS.length - 1)) || ALLY_COLORS.length - 1 : -1 }));
}

/** その人が、主人公の知る確かな同盟にいれば、その色（名札の横の印） */
export function knownAllyColor(s: GameState, id: CharId): string | null {
  const g = knownAlliances(s).find((x) => x.sure && x.members.includes(id));
  return g && g.color >= 0 ? ALLY_COLORS[g.color] : null;
}
