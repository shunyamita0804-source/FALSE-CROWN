/**
 * クラウン・ゲートの会議：卓に集まった話の並べ方と、相方の考え方（2026-12-23 本人の依頼）。DOM には依存しない。
 *
 * 相方は「実際に卓に出た話」だけから読む：各人が聞いた行き先・受付で聞いた混み具合・公開済みの点数。
 * ほかの人の本当の選択は、ここには渡さない。だから読みは外れることがある。
 * どこまで読むかは、その人の強さ（depthOf）で変わる。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { matchSkill } from '../data/abilities';
import type { CrowdLevel } from '../core/desk';
import type { AiCtx } from './types';
import { capOf, CAPPED, GATES, ptsOf, type CgRow, type Gate, type RoundConf } from './cg';

/** 読みの深さ：deep＝言った門の裏まで考える／mid＝自分が直接聞いた方を信じる／shallow＝食い違いに気づくだけ */
export type Depth = 'deep' | 'mid' | 'shallow';
export function depthOf(id: CharId): Depth {
  const def = NPC_BY_ID[id as NpcId];
  const sk = def ? matchSkill('cg', def.stats) : 0.5;
  return sk >= 0.6 ? 'deep' : sk < 0.4 ? 'shallow' : 'mid';
}
/** 情報なしでも「まあ、なんとかなる」と始める人（賭けたがりで、理屈より勢い） */
export function easygoing(id: CharId): boolean {
  const P = NPC_BY_ID[id as NpcId]?.personality;
  return !!P && P.risk + (100 - P.rational) >= 130;
}

/** 卓に出た話の 1 つ：about が gate へ行く、と teller が src（卓の人）に言った。本人から聞いたなら teller は about と同じ */
export interface Claim { about: CharId; gate: Gate; src: CharId; teller: CharId }
export interface Row {
  x: CharId;
  by: { src: CharId; teller: CharId; gate: Gate }[];
  /** 門が食い違っている */
  conflict: boolean;
  /** 行き先の見立て。食い違っていて、まだ誰も読んでいなければ null */
  guess: Gate | null;
  /** 見立てが、本人の言葉でなく相方の読み */
  read: boolean;
}
export interface Table { rows: Row[]; known: Record<Gate, number>; unknown: number }
export type Levels = Partial<Record<'red' | 'blue', CrowdLevel>>;

/** 卓の話を、ほかの人 1 人ずつに並べる。read は相方の読み（食い違っている人だけに効く） */
export function tableOf(claims: Claim[], others: CharId[], read: Partial<Record<CharId, Gate>> = {}): Table {
  const rows = others.map((x): Row => {
    const by = new Map<string, Row['by'][number]>();
    // 同じ人が同じ人から聞いた話は、最後の物だけ
    for (const c of claims) if (c.about === x) { by.delete(`${c.src}|${c.teller}`); by.set(`${c.src}|${c.teller}`, { src: c.src, teller: c.teller, gate: c.gate }); }
    const list = [...by.values()];
    const gates = new Set(list.map((b) => b.gate));
    const conflict = gates.size > 1;
    const r = conflict ? read[x] : undefined;
    return { x, by: list, conflict, guess: gates.size === 1 ? list[0].gate : r ?? null, read: !!r };
  });
  const known = Object.fromEntries(GATES.map((g) => [g, rows.filter((r) => r.guess === g).length])) as Record<Gate, number>;
  return { rows, known, unknown: rows.filter((r) => !r.guess).length };
}

/** 食い違っている人の本命を読む。why は台詞の選び分け（desk＝受付の混み具合から／guess＝考えから）。読めなければ null */
export function readSplit(row: Row, m: CharId, c: RoundConf, levels?: Levels): { gate: Gate; why: 'desk' | 'guess' } | null {
  const depth = depthOf(m);
  if (!row.conflict || depth === 'shallow') return null;
  const gates = [...new Set(row.by.map((b) => b.gate))];
  const heat: Record<CrowdLevel, number> = { room: 0, tight: 1, over: 2 };
  if (levels) {
    // 混んでいる方の門に、その人も入っていると見る
    const capped = gates.filter((g): g is 'red' | 'blue' => g !== 'white' && levels[g] !== undefined);
    const hot = [...capped].sort((a, b) => heat[levels[b]!] - heat[levels[a]!])[0];
    if (hot && heat[levels[hot]!] > 0 && capped.every((g) => g === hot || heat[levels[g]!] < heat[levels[hot]!])) return { gate: hot, why: 'desk' };
  }
  // 深く読む人：良い門は隠すものなので、点の高い方が本命
  if (depth === 'deep') return { gate: [...gates].sort((a, b) => ptsOf(c, b) - ptsOf(c, a))[0], why: 'guess' };
  // ふつうの人：自分が本人から聞いた方。無ければ、誰かが本人から聞いた方
  const own = row.by.filter((b) => b.src === m && b.teller === row.x).pop() ?? row.by.filter((b) => b.teller === row.x).pop();
  return own ? { gate: own.gate, why: 'guess' } : null;
}

export type Level = 'ok' | 'tight' | 'over';
/** その門の見込み：卓の人（teamIn）と行き先の分かっている人数、分からない人数、受付で聞いた混み具合から */
export function outlook(c: RoundConf, g: Gate, teamIn: number, tbl: Table, levels?: Levels): { level: Level; p: number } {
  const cap = capOf(c, g);
  if (cap === Infinity) return { level: 'ok', p: 1 };
  const slack = cap - tbl.known[g] - teamIn;
  if (slack < 0) return { level: 'over', p: 0 };
  const exp = tbl.unknown * (g === 'red' ? 0.22 : 0.28);
  let p = Math.max(0.08, Math.min(1, (slack + 0.8 - exp) / 1.6));
  const lv = levels?.[g as 'red' | 'blue'];
  if (lv) p = p * 0.25 + { room: 0.95, tight: 0.45, over: 0.08 }[lv] * 0.75;
  return { level: p >= 0.8 ? 'ok' : p >= 0.4 ? 'tight' : 'over', p };
}

export type Terms = Record<string, Gate>;
export function evOfPlan(c: RoundConf, terms: Terms, tbl: Table, levels?: Levels): Record<string, { pts: number; level: Level; ev: number }> {
  return Object.fromEntries(Object.keys(terms).map((m) => {
    const g = terms[m];
    const o = outlook(c, g, Object.values(terms).filter((x) => x === g).length, tbl, levels);
    return [m, { pts: ptsOf(c, g), level: o.level, ev: ptsOf(c, g) * o.p }];
  }));
}

/** 相方の案の理由：need＝自分の方が点が要る／give＝主人公に良い門を回す／crowd＝あふれない分け方／guess＝読みきれないまま出す案 */
export type PlanReason = 'need' | 'give' | 'crowd' | 'guess';
/**
 * 相方の案：その人から見て、自分と主人公（と、もう 1 人の仲間）をどの門に置くのがいいか。
 * 自分の取り分をいちばん重く見るが、主人公との仲と今の点差（主人公が下なら気前よく）で主人公の重みが変わる。
 * agree は、その案に本人が乗れるか（ほかの人との約束など。自分で出した案を自分で断らないように）。
 * 仲間が前の案に乗らなかった後は、全員が乗れるかを渡す。agreed は、agree に合う案が 1 つでもあったか
 */
export function planFor(ctx: AiCtx, m: CharId, team: CharId[], c: RoundConf, tbl: Table, totals: Record<string, number>, levels?: Levels, agree: (t: Terms) => boolean = () => true): { terms: Terms; reason: PlanReason; risky: boolean; agreed: boolean } | null {
  const P = ctx.personality;
  const fr = Math.max(0, ((ctx.friendship?.('hero') ?? 40) - 40) / 60);
  const wHero = 0.45 + fr * 0.5 + (P.warmth - 50) / 200 + (totals[m] < totals.hero ? -0.15 : 0.2);
  const all: { t: Terms; v: number }[] = [];
  const walk = (i: number, cur: Terms) => {
    if (i < team.length) { for (const g of GATES) walk(i + 1, { ...cur, [team[i]]: g }); return; }
    const ev = evOfPlan(c, cur, tbl, levels);
    all.push({ t: cur, v: team.reduce((a, x) => a + ev[x].ev * (x === m ? 1 : x === 'hero' ? wHero : 0.5), 0) });
  };
  walk(0, {});
  all.sort((a, b) => b.v - a.v);
  const fit = all.find((x) => agree(x.t));
  const terms = (fit ?? all[0])?.t;
  if (!terms) return null;
  const pm = ptsOf(c, terms[m]);
  const ph = ptsOf(c, terms.hero);
  const pts = Object.values(totals);
  const short = totals[m] < totals.hero || totals[m] < pts.reduce((a, x) => a + x, 0) / Math.max(1, pts.length);
  const risky = evOfPlan(c, terms, tbl, levels)[m].level !== 'ok';
  // 「点が足りない」は、本当に足りない時だけ言う（第 1 ラウンドは全員 0 点）。「数えたらあふれない」は、材料があって危なくない時だけ
  const reason: PlanReason = pm > ph && short ? 'need' : pm < ph && evOfPlan(c, terms, tbl, levels).hero.level !== 'over' ? 'give' : risky || (!levels && !tbl.rows.some((r) => r.by.length)) ? 'guess' : 'crowd';
  return { terms, reason, risky, agreed: !!fit };
}

/** 卓の人が入る門から、外してほしい人（行き先が分かっていて、その門の見込みが危ない時だけ） */
export function targetOf(c: RoundConf, terms: Terms, tbl: Table, free: (x: CharId) => boolean, levels?: Levels): { x: CharId; from: Gate; to: Gate } | null {
  for (const g of CAPPED) {
    const n = Object.values(terms).filter((x) => x === g).length;
    if (!n || outlook(c, g, n, tbl, levels).level === 'ok') continue;
    const row = tbl.rows.find((r) => r.guess === g && free(r.x));
    if (row) return { x: row.x, from: g, to: 'white' };
  }
  return null;
}

/** 相方が読みの段で話すこと（1 つ＝台詞 1 箱）。put は卓の上の動き、lit は光らせる人・門 */
export interface ReadBeat { key: string; vars: Record<string, string | number>; name?: CharId; gate?: Gate; mood: string; lit?: CharId[]; litGate?: Gate; read?: { x: CharId; gate: Gate }; score?: boolean }

/**
 * 卓の話から、相方が何を言うか（多くて 4 箱）：食い違い → 混んでいる・空いている門 → 点数（または分からない人数）。
 * 作り話はしない：食い違いが無ければ言わず、行き先を誰からも聞いていなければ人数も言わない
 */
export function readingOf(m: CharId, c: RoundConf, tbl: Table, standing: { round: number; rounds: number; rows: CgRow[] }, levels?: Levels, done: Set<CharId> = new Set()): ReadBeat[] {
  const out: ReadBeat[] = [];
  const row = tbl.rows.find((r) => r.conflict && !r.read && !done.has(r.x));
  let t = tbl;
  if (row) {
    out.push({ key: 'mt_split', vars: {}, name: row.x, mood: 'surprise', lit: [row.x] });
    const r = readSplit(row, m, c, levels);
    if (r) {
      out.push({ key: r.why === 'desk' ? 'mt_read_desk' : 'mt_read', vars: {}, gate: r.gate, mood: 'think', lit: [row.x], litGate: r.gate, read: { x: row.x, gate: r.gate } });
      t = { ...tbl, known: { ...tbl.known, [r.gate]: tbl.known[r.gate] + 1 }, unknown: tbl.unknown - 1 };
    } else out.push({ key: 'mt_dk', vars: {}, mood: 'sad', lit: [row.x] });
  }
  const told = t.known.red + t.known.blue + t.known.white;
  const full = CAPPED.filter((g) => t.known[g] >= capOf(c, g)).sort((a, b) => ptsOf(c, b) - ptsOf(c, a))[0];
  const open = CAPPED.filter((g) => t.known[g] < capOf(c, g) && levels?.[g as 'red' | 'blue'] !== 'over').sort((a, b) => ptsOf(c, b) - ptsOf(c, a))[0];
  if (told && full) out.push({ key: 'mt_full', vars: { n: t.known[full] }, gate: full, mood: 'wary', litGate: full, lit: t.rows.filter((r) => r.guess === full).map((r) => r.x) });
  else if (told && open) out.push({ key: 'mt_free', vars: { n: capOf(c, open) - t.known[open] }, gate: open, mood: 'normal', litGate: open });
  const me = standing.rows.find((r) => r.id === m);
  const n = standing.rows.length;
  if (standing.round >= 1 && me && me.rank > Math.ceil(n * 0.6)) out.push({ key: 'mt_behind', vars: {}, mood: 'think', score: true });
  else if (standing.round >= 2 && me && me.rank <= 2) out.push({ key: 'mt_lead', vars: {}, mood: 'smile', score: true });
  else if (told && t.unknown >= 3 && depthOf(m) !== 'shallow') out.push({ key: 'mt_unknown', vars: { n: t.unknown }, mood: 'think', lit: t.rows.filter((r) => !r.guess).map((r) => r.x) });
  return out.slice(0, 4);
}

/** 受付の混み具合の言い方：混んでいる門があればそれ、無ければ余裕のある門 */
export function deskLine(levels: Levels): { key: 'mt_crowd' | 'mt_room'; gate: Gate } {
  const hot = CAPPED.find((g) => levels[g as 'red' | 'blue'] === 'over') ?? CAPPED.find((g) => levels[g as 'red' | 'blue'] === 'tight');
  const cool = CAPPED.find((g) => levels[g as 'red' | 'blue'] === 'room');
  if (hot && (levels[hot as 'red' | 'blue'] === 'over' || !cool)) return { key: 'mt_crowd', gate: hot };
  return { key: 'mt_room', gate: cool! };
}

/** 受付へ行ってくれるか（メダル 1 枚は、行った人が自分で払う）。欲の強い人は手元に残したい */
export function willGoDesk(id: CharId, pieces: number, cost: number): boolean {
  const P = NPC_BY_ID[id as NpcId]?.personality;
  const greed = P?.greed ?? 50;
  const keep = greed >= 70 ? 3 : greed >= 45 ? 1 : 0;
  return pieces >= cost + keep;
}
