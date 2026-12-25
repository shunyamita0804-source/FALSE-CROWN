/**
 * クラウン・カンパニー（comp）の会社の決まりと、NPC の考え。画面なしで動く（docs/comp.md）。
 * 数は data/comp.json（すべて仮の決め）。乱数は useRng で渡した系列だけを使う。
 *
 * - 8人で1つの会社。社長・専務・3部署の部長と社員。4月から3月まで12か月、毎月 仕事 → 自由時間 → 定例会。6・9・12・3月は役員会議で1人がクビ。
 * - 会社の状態（CompG）は JSON にできる値だけで持つ。people[i].i は並びの番号、me は画面の主人公。
 */
import DATA from '../data/comp.json';
import type { CharId } from '../data/characters';
import type { Difficulty } from '../data/config';
import { COMP_LEVEL } from '../data/difficulty';

export const P = DATA.money;
export const VOW = DATA.vow;
export const SHOP = DATA.shop as unknown as Partial<Record<CompDep | 'pres' | 'sen', [string, number][]>>;
export type CompDep = 'sales' | 'dev' | 'pr';
export type CompRole = 'pres' | 'sen' | 'sales_h' | 'dev_h' | 'pr_h' | CompDep;
export type CompGrade = 'A' | 'B' | 'C';
export type CompAp = 'look' | 'deed' | 'num' | 'hum' | 'gift' | 'tell' | 'care' | 'ask';
export type CompMood = 'good' | 'bad' | 'sleepy' | 'doubt';
export type CompKey = keyof typeof DATA.who | 'hero';
/** 弱みの種類：着服・裏の約束・買収 */
export type CompEvKind = 'steal' | 'pact' | 'bribe';

export const DEP: CompDep[] = ['sales', 'dev', 'pr'];
export const ROLES: CompRole[] = ['pres', 'sen', 'sales_h', 'dev_h', 'pr_h', 'sales', 'dev', 'pr'];
/** 4月から3月まで */
export const MON = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
export const AP: CompAp[] = ['look', 'deed', 'num', 'hum', 'gift', 'tell', 'care', 'ask'];
export const MOODS: CompMood[] = ['good', 'bad', 'sleepy', 'doubt'];

/** 社長で変わる物。gap 給料の差／take 使いこみ／scat ばらまき／dog 媚びの効き／work 成果の効き／gift 差し入れの効き／shoe 靴みがき／gag 無茶ぶり／ask お願いの通りやすさ／nap 昼寝／W 専務の野心／loose 皆の手の出しやすさ／fire 指名での成果の重さ */
export interface CompType { gap: number; take: number; scat: number; dog: number; work: number; gift: number; shoe: number; gag: number; ask: number; nap: number; W: number; loose: number; fire: number }
interface Who { who: CharId; ab: Record<CompDep, number>; type: Partial<CompType>; taste: number[]; dog?: number }
export const WHO = DATA.who as unknown as Record<string, Who>;
export const KEY_OF = Object.fromEntries(Object.entries(WHO).map(([k, w]) => [w.who, k])) as Partial<Record<CharId, CompKey>>;

export interface CompPerson {
  i: number; id: CompKey; who: CharId; me: boolean;
  /** 裏の性格（0〜1） */
  honest: number; prom: number; sch: number; read: number; amb: number; bold: number; greed: number; sus: number; warm: number;
  /** 仕事の腕 */
  skill: number; ab: Record<CompDep, number>;
  role: CompRole | null; role0: CompRole; was?: CompRole | null;
  gold: number; /** 隠し金（盗んだ次の月の定例会を越えると、自分の物になる） */ bag: number; /** 取るほど手が早くなる */ rot: number; lux: number; got?: number; hidn?: number;
  /** 社長からの信頼（0〜100） */
  t: number; /** ほかの人への好意（0〜1） */ rel: number[];
  /** 月ごとの達成率と稼ぎ */
  a: (number | null)[]; e: (number | null)[];
  items: string[]; hist: number[]; act: 'dog' | 'work' | 'plot' | 'idle' | null; d: number;
  sal: number; com: number; own?: number; bn?: number; rank?: number;
  used?: Partial<Record<CompAp, number>>; prm?: number | null; lin?: number; kind?: number; kindK?: number;
  /** 専務が今月手伝った部署 */ hd?: CompDep | null;
  /** 社長になってからの月数 */ rn?: number;
  back?: number; dem?: number; caught?: number; sn?: number; pal?: number; told?: number; want?: number; fair8?: number; broke8?: number; next8?: number;
  /** 来月の約束：k 言った月、v 段（0〜2）、n 数字（％）、b 社長としての約束（投資の利益） */ vow?: CompVow | null; /** 今月の定例会で確かめた結果 */ vr?: CompVowed | null; /** 約束のごほうび */ vg?: number;
  /** 画面が入れる表示名（計算には使わない） */
  name: string; call?: string;
}
export interface CompVow { k: number; v: number; n: number; b: boolean; /** 専務としての約束 */ s?: boolean }
/** a 実際の数字（％）、d 動いた信頼（社長は社員からの信用） */
export interface CompVowed { v: number; n: number; a: number; ok: boolean; d: number; b: boolean }
export interface CompEv { who: number; t: CompEvKind; k: number }
/** お金のある所：3部署の上納箱と、社長室の金庫 */
export type CompBox = CompDep | 'safe';
/** 盗み1件：だれが・いつ・どこから・いくら。left まだ隠し持っている分、back 会社に戻った */
export interface CompLoot { who: number; k: number; d: CompBox; n: number; left: number; back?: number }
/** 箱に触っている所を見た記録。by 見た人（0 は主人公） */
export interface CompSeen { k: number; d: CompBox; who: number; by: number }
/** 先月の帳簿：部署ごとの、一人ひとりの稼ぎと、箱に残っていた額 */
export interface CompLedger { d: CompDep; L: { i: number; e: number }[]; sum: number }
/** 社長が代わった時・毎月の、社長らしい出来事（画面は comp/reign.ts） */
export interface CompReign { k: string; x?: number; a?: number; o?: number; n?: number; t?: number; m?: number; ok?: boolean; d?: CompDep; e?: CompDep }
export interface CompRec { m: number; rk: { d: CompDep; e: number; who: number[] }[]; E: number; inv: number; fix: number; leak: number; prof: number; net: number; from: number; cash: number; minus: boolean; blame: number | null; line: number[]; slump: boolean; me: { role: CompRole | null; a: number | null; sal: number; com: number; t: number } }
export interface CompG {
  k: number; level: Difficulty; people: CompPerson[]; co: { cash: number; lv: Record<CompDep, number> };
  /** 社員からの信用 */ S: number; /** 専務の、社長を下ろしたい気持ち */ W: number; ally: boolean;
  ev: CompEv[]; turned: Record<number, number>; helped: number; weak: number; rec: CompRec[]; ch: { k: number; a: number; b: number }[]; traitor: number | null;
  leak: number; slump: boolean; inv: number; scat: number; note: { t: 'expose'; x: number; z: number; n: number }[]; lazy: number; mood: CompMood;
  gr: Record<number, CompGrade> | null; dogI: number | null; plead: Partial<Record<CompDep, number>>; tip: number;
  rp: number | null; rv: CompReign | null; spared: number[]; split?: number; thank?: number; spill?: number; sus?: number; myCut?: number; /** 今月の定例会で、専務の発表で会社に戻ったお金 */ rcv?: number; /** いまの専務が席についた月（始まりからの人は −1） */ senK?: number;
  /** 盗みの記録・見た事の記録・先月の帳簿 */ loot?: CompLoot[]; seen?: CompSeen[]; led?: CompLedger[]; /** 主人公の専務が、帳簿を見て「足りない」と思った部屋 */ look?: Partial<Record<CompDep, boolean>>;
  /** 早送りで使う、主人公の代わりの動き方 */ h?: CompAuto;
  /** クビの後、会社の前で頭を下げた分（呼び戻されやすさ） */ beg?: number;
}
/** 自動で進める時の、主人公の代わりの動き方 */
export interface CompAuto { a?: number; f?: number; take?: number; plot?: number; wise?: number; coup?: boolean; inv?: number; scat?: number; hunt?: number; just?: number; speak?: number; /** 専務の時の発表：true 本当の事、hide 自分の盗みは「分からない」、lie いつも人のせい、none 何も言わない */ word?: 'true' | 'hide' | 'lie' | 'none'; dog?: boolean; /** 社長の時、専務の四半期の達成率がこれより低ければ降ろす */ demote?: number; bud?: number; court?: number; quit?: number; /** 毎月の約束の段 */ vow?: number }

// ---------- 乱数と小さな計算 ----------
let rnd: () => number = Math.random;
/** この後の計算で使う乱数の系列を決める */
export function useRng(next: () => number): void { rnd = next; }
export const chance = (p: number) => rnd() < p;
export const rand = () => rnd();
export const cl = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const ri = Math.round;
export const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
export const gs = (m: number, s: number) => m + s * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2832 * rnd());
export function shuf<T>(a: T[]): T[] { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
/** 点の高い順に並べる（点は1回だけ計算する） */
const order = <T>(L: readonly T[], f: (x: T) => number): T[] => L.map((x) => [x, f(x)] as const).sort((a, b) => b[1] - a[1]).map((z) => z[0]);
const trust = (x: CompPerson, d: number) => { x.t = cl(x.t + d, 3, 97); };
const faith = (g: CompG, d: number) => { g.S = cl(g.S + d, 3, 97); };
const like = (a: CompPerson, b: CompPerson, d: number) => { a.rel[b.i] = cl((a.rel[b.i] ?? 0) + d, 0, 1); };

// ---------- 役職と人 ----------
export const headOf = (d: CompDep) => `${d}_h` as CompRole;
export const depOf = (r: CompRole | null): CompDep | null => { const d = r?.split('_')[0] as CompDep; return DEP.includes(d) ? d : null; };
export const dep = (p: CompPerson) => depOf(p.role);
export const head = (p: CompPerson) => !!p.role?.endsWith('_h');
export const isStaff = (p: CompPerson) => DEP.includes(p.role as CompDep);
export const cls = (p: CompPerson): 'pres' | 'sen' | 'head' | 'staff' => (p.role === 'pres' || p.role === 'sen' ? p.role : head(p) ? 'head' : 'staff');
export const q = (g: CompG) => Math.min(3, Math.floor(g.k / 3));
export const isQ = (g: CompG) => g.k % 3 === 2;
export const tier = q;
export const sea = (g: CompG) => P.sea[q(g)];
export const on = (g: CompG) => g.people.filter((p) => p.role);
export const by = (g: CompG, r: CompRole) => g.people.find((p) => p.role === r);
export const pres = (g: CompG) => by(g, 'pres')!;
export const sen = (g: CompG) => by(g, 'sen');
export const off = (g: CompG) => on(g).filter((p) => p.role === 'pres' || p.role === 'sen' || head(p));
export const staff = (g: CompG) => on(g).filter((x) => x.role !== 'pres');
/** 主人公（いなければ undefined） */
export const hero = (g: CompG) => g.people.find((p) => p.me);
/** 社長の犬 */
export const dog = (g: CompG) => { const d = g.dogI == null ? null : g.people[g.dogI]; return d?.role && d.role !== 'pres' ? d : null; };
/** お気に入りの順（社長の犬がいつも1番） */
export const line = (g: CompG) => { const L = staff(g).sort((a, b) => b.t - a.t), d = dog(g); return d ? [d, ...L.filter((x) => x !== d)] : L; };
export const has = (p: CompPerson | undefined, id: string) => !!p && p.items.includes(id);
export const shopOf = (p: CompPerson) => (p.role ? SHOP[dep(p) ?? (p.role as 'pres' | 'sen')] ?? [] : []);
export const tools = (p: CompPerson) => shopOf(p).map((x) => x[0]).filter((id) => p.items.includes(id));
export const buy = (p: CompPerson, it: [string, number]) => { p.gold -= it[1]; p.items.push(it[0]); };

// ---------- 社長の型 ----------
const BASE: CompType = { gap: 1, take: 0, scat: 1, dog: 1, work: 1, gift: 1, shoe: 1, gag: 0.35, ask: 0.35, nap: 0.5, W: 0, loose: 0, fire: 1 };
/** ココは、椅子に変えられていく（0＝断れない、1＝慣れてきた、2＝暴君） */
export const stage = (p: CompPerson) => ((p.rn ?? 0) < 2 ? 0 : p.rn! < 4 ? 1 : 2);
export const type = (g: CompG): CompType => {
  const p = pres(g); if (!p || p.me) return BASE;
  const n = stage(p); return { ...BASE, ...(p.id === 'coco' && n ? DATA.coco[n - 1] : WHO[p.id]?.type) };
};
/** 犬を希望しない人（ユリウスとリチャードは本人の指定、12-24） */
export const noDog = (p: CompPerson) => !p.me && WHO[p.id]?.dog === undefined;

// ---------- 始まり ----------
export function make(who: { who: CharId; traits?: Record<string, number>; ab?: Record<CompDep, number> }[], roles: CompRole[], level: Difficulty = 'normal'): CompG {
  const people = who.map((w, i): CompPerson => {
    const T = w.traits, n = (k: string) => (T ? T[k] / 10 : 0.5), ab = w.ab ?? WHO[KEY_OF[w.who] ?? '']?.ab ?? (() => { const v = shuf([8, 6, 5]); return { sales: v[0], dev: v[1], pr: v[2] }; })();
    return {
      i, id: KEY_OF[w.who] ?? 'hero', who: w.who, name: '', me: w.who === 'hero', honest: n('honesty'), prom: n('promise'), sch: n('scheming'), read: n('rational'), amb: n('ambition'), bold: n('risk'), greed: n('greed'), sus: n('suspicion'), warm: n('warmth'),
      skill: cl(0.25 + n('rational') * 0.3 + gs(0.15, 0.16), 0.1, 0.95), ab: { ...ab }, role: roles[i], role0: roles[i], gold: P.gold, bag: 0, rot: 0, lux: 0, t: 50, rel: [], a: [], e: [], items: [], hist: [], act: null, d: 0, sal: 0, com: 0,
    };
  });
  for (const a of people) a.rel = people.map((b) => (a === b ? 0 : cl(gs(0.42 + a.warm * 0.1, 0.12), 0.08, 0.92)));
  const watt = people.find((x) => x.id === 'watt'), coco = people.find((x) => x.id === 'coco');
  if (watt && coco) watt.rel[coco.i] = 0.92;
  const twins = people.filter((x) => x.id === 'noir' || x.id === 'niveal');
  if (twins.length === 2) { twins[0].rel[twins[1].i] = 0.95; twins[1].rel[twins[0].i] = 0.95; }
  const g: CompG = { k: 0, level, people, co: { cash: P.start, lv: { sales: 1, dev: 1, pr: 1 } }, S: 58, W: 0, ally: false, ev: [], turned: {}, helped: 0, weak: 0, rec: [], ch: [], traitor: null, leak: 0, slump: false, inv: 0, scat: 0, note: [], lazy: 0, mood: 'good', gr: null, dogI: null, plead: {}, tip: 0, rp: null, rv: null, spared: [] };
  crown(g, null); g.senK = -1;
  return g;
}
const newSen = (g: CompG) => { const p = pres(g), s = sen(g); g.senK = g.k; g.W = s ? 12 + s.amb * 22 + (s.me ? 0 : (0.5 - s.rel[p.i]) * 20) : 0; g.ally = !!s && !p.me && !s.me && chance(0.32 * (0.4 + p.rel[s.i] + s.rel[p.i] * 0.6)); };
/** 社長が決まった：信頼は、その社長の目で付け直し */
export function crown(g: CompG, old: CompPerson | null): void {
  const p = pres(g); g.S = 60; g.turned = {}; if (old) g.ev = g.ev.filter((e) => e.who !== p.i);
  for (const x of g.people) if (x !== p) x.t = cl(50 + (p.rel[x.i] - 0.45) * 60 - (old ? (x.t - 50) * 0.35 : 0) + gs(0, 5), 8, 92);
  if (old) { old.t = Math.min(old.t, 34); g.dogI = null; for (const x of g.people) { x.prm = null; x.used = {}; } }
  newSen(g); g.traitor = null;
}

// ---------- 月の始まり ----------
export function begin(g: CompG): void {
  g.seen = seenOf(g).filter((z) => z.k >= g.k - 1);
  const p = pres(g), s = sen(g); g.leak = 0; g.slump = chance(P.slump); g.inv = 0; g.scat = 0; g.note = []; g.lazy = 0; g.gr = null; g.rcv = 0; reign(g);
  if (g.k % 3 === 0 || (g.traitor != null && !g.people[g.traitor].role)) { const L = order(on(g).filter((x) => !x.me && x !== p && x !== s), (x) => x.sch * 0.4 - x.rel[p.i] - rnd() * 0.3); g.traitor = L[0]?.i ?? null; }
  for (const x of g.people) {
    x.hd = null; if (!x.role) continue; x.act = null; x.d = 0; if (x.me || x === p) continue;
    const w = { dog: 0.55 + x.amb * 0.5 + x.warm * 0.2 - x.honest * 0.15, work: 0.45 + x.read * 0.5 + x.honest * 0.3, plot: x.i === g.traitor ? 0.9 : 0.04, idle: 0.15 };
    let z = rnd() * (w.dog + w.work + w.plot + w.idle); x.act = (Object.keys(w) as (keyof typeof w)[]).find((k) => (z -= w[k]) < 0) ?? 'work'; if ((x === dog(g) && chance(0.8)) || x.want) x.act = 'dog';
  }
  g.mood = pick(MOODS);
}
/** 強い人：ワットは、この人たちには仕返しできない */
const STRONG: CompKey[] = ['rich', 'danny', 'rosa', 'rex', 'sebas'];
/** 毎月の始まりの、社長らしい出来事。効き目はここで付け、画面は rv を見て出す */
export function reign(g: CompG): void {
  const p = pres(g); g.rv = null;
  if (g.rp !== p.i) { g.rp = p.i; p.rn = 0; if (!p.me) g.rv = { k: 'new' }; return; }
  p.rn = (p.rn ?? 0) + 1; if (p.me) return;
  const s = sea(g), L = staff(g), st = stage(p), last = order(L.filter((x) => dep(x) && x.a[g.k - 1] != null), (x) => x.a[g.k - 1]!), pct = (x: CompPerson) => ri(x.a[g.k - 1]! * 100);
  const give = (x: CompPerson, n: number) => { x.gold = Math.max(0, x.gold + n); }, levy = (n: number) => { let t = 0; for (const x of L) { const m = Math.min(n, x.gold); give(x, -m); t += m; } give(p, t); return t; };
  if (p.id === 'coco' && (p.rn === 2 || p.rn === 4)) { g.rv = { k: p.rn === 2 ? 'co1' : 'co2' }; return; }
  if (chance(0.2) && !(p.id === 'coco' && !st)) return;
  const f: Partial<Record<CompKey, () => CompReign | null>> = {
    rich: () => { const n = ri(6 * s), t = levy(n); g.S -= 5; return { k: 'levy', n, t }; },
    watt: () => { const co = L.find((x) => x.id === 'coco'); if (co) trust(co, 6); const x = order(L, (y) => -y.rel[p.i] + (rnd() - 0.5) * 0.5)[0]; if (STRONG.includes(x.id)) { trust(x, 4); return { k: 'flinch', x: x.i }; } trust(x, -12); return { k: 'grudge', x: x.i }; },
    leon: () => { if (last.length < 2) return null; const a = last[0], x = last.at(-1)!; trust(a, 7); trust(x, -9); g.S -= 8; return { k: 'rank', x: x.i, a: a.i, n: pct(x), m: pct(a) }; },
    coco: () => { if (st === 0) { const n = ri(9 * s); L.forEach((x) => give(x, n)); g.leak += n * L.length; g.S += 5; return { k: 'raise', n }; } if (st === 1) return null; const n = ri(5 * s), t = levy(n); g.S -= 6; return { k: 'colevy', n, t }; },
    monica: () => { const o = dog(g) ?? line(g)[0], C = L.filter((x) => x !== o); if (!C.length) return null; const x = pick(C), t = o.t; o.t = Math.max(3, x.t - 2); x.t = Math.min(97, t + 2); return { k: 'mood', o: o.i, x: x.i }; },
    celine: () => { const [a, b] = shuf([...L]); if (!b) return null; like(a, b, -0.18); like(b, a, -0.18); trust(a, 3); trust(b, -5); return { k: 'pit', a: a.i, x: b.i }; },
    danny: () => { const n = ri(26 * s); g.leak += n; g.S += 7; return { k: 'party', n }; },
    lance: () => { g.lazy = 1; g.W += 7; return { k: 'lazy' }; },
    mike: () => { if (!last.length) return null; const n = ri(18 * s), a = last[0]; give(a, n); g.leak += n; trust(a, 4); return { k: 'quest', a: a.i, n, m: pct(a) }; },
    emily: () => { const C = order(L, (x) => -x.gold).slice(0, 2), n = Math.min(ri(8 * s), Math.floor(p.gold / 2)); C.forEach((x) => give(x, n)); give(p, -n * C.length); g.S += 6; return { k: 'share', x: C[0].i, a: C.at(-1)!.i, n }; },
    rosa: () => { const x = order(L, (y) => -y.gold)[0], n = ri(20 * s); trust(x, -7); g.leak += n; p.lux += 40; return { k: 'taste', x: x.i, n }; },
    // クロエ：人の反応を見る。2人に、わざと逆の態度をとる
    chloe: () => { const [a, x] = shuf([...L]); if (!x) return null; trust(a, 6); trust(x, -6); g.S -= 2; return { k: 'study', a: a.i, x: x.i }; },
    // フェリックス：会社のお金で賭ける
    felix: () => { const n = ri(24 * s), ok = chance(0.5); if (ok) g.co.cash += n; else g.leak += n; g.S += ok ? 4 : -4; return { k: 'bet', n, ok }; },
    // ヘレナ：先月の仕事を採点して、ほめる人と、やり直しの人をはっきり分ける
    helena: () => { if (last.length < 2) return null; const a = last[0], x = last.at(-1)!; trust(a, 6); trust(x, -6); g.S -= 2; return { k: 'mark', a: a.i, x: x.i, m: pct(a), n: pct(x) }; },
    // ユリア：手持ちのいちばん少ない人の机に、自分のお金をだまって置く
    yulia: () => { const x = order(L, (y) => -y.gold)[0], n = Math.min(ri(12 * s), Math.floor(p.gold / 3)); give(x, n); give(p, -n); trust(x, 2); g.S += 4; return { k: 'quiet', x: x.i, n }; },
    allen: () => { const n = ri(6 * s); L.forEach((x) => trust(x, 3)); g.leak += n; g.S += 7; return { k: 'cheer', n }; },
    marlene: () => { const n = ri(16 * s); g.co.cash += n; g.S -= 3; return { k: 'thrift', n }; },
    // レックス：見た人の話や信頼から怪しい1人の机を開けさせ、隠し金を取り上げる
    rex: () => { const x = order(L, (y) => hint(g, y) * 9 + rnd() * 8 - y.t * 0.1)[0], n = drain(g, x); g.co.cash += n; trust(x, n ? -10 : 2); g.S -= n ? 4 : 6; return { k: 'search', x: x.i, n }; },
    // ノワール：2人の部署を入れ替える
    noir: () => { const C = L.filter((x) => isStaff(x)); if (C.length < 2) return null; const [a, x] = shuf([...C]), r = a.role!, u = x.role!; a.role = u; x.role = r; return { k: 'move', a: a.i, x: x.i, d: depOf(u)!, e: depOf(r)! }; },
    // ニヴェール：いちばん手持ちの多い人に、おねだりする
    niveal: () => { const x = order(L, (y) => y.gold)[0], n = Math.min(ri(16 * s), Math.floor(x.gold / 3)); give(x, -n); give(p, n); trust(x, 8); return { k: 'want', x: x.i, n }; },
    // ユリウス：自分で帳簿を読み解いて、専務より先に、どの部屋の箱が足りないかを言い当てる
    yurius: () => { const d = short(g)[0]; if (!d) return { k: 'clean' }; g.S -= 2; return { k: 'decode', d, n: gone(g, g.k - 1, d) }; },
    // セバスチャン：朝礼でクイズを出す
    sebas: () => { const x = pick(L), ok = chance(0.25 + x.read * 0.6), n = ri(14 * s); if (ok) { give(x, n); g.leak += n; trust(x, 7); } else trust(x, -4); return { k: 'quiz', x: x.i, ok, n }; },
  };
  g.rv = f[p.id]?.() ?? null; g.S = cl(g.S, 3, 97);
}

// ---------- 仕事と投資 ----------
export const aptM = (p: CompPerson, d: CompDep) => 1 + (p.ab[d] - 6) * P.apt;
const depM = (g: CompG, d: CompDep) => 1 + (g.co.lv[d] - 1) * P.lev;
const rankM = (p: CompPerson) => (head(p) ? 1.15 : 0.85);
/** 主人公の仕事の盤で見せる、稼ぎの倍率 */
export const jobM = (g: CompG, p: CompPerson, d: CompDep) => aptM(p, d) * depM(g, d) * (p.role === 'sen' ? P.help : rankM(p));
export const npcRate = (g: CompG, p: CompPerson) => cl(cl(gs(0.5 + 0.24 * p.skill, 0.085) + 0.05 * tools(p).length, 0.2, 0.95) + (p.act === 'work' ? 0.07 : p.act === 'dog' ? -0.06 : 0) + COMP_LEVEL[g.level].work, 0.1, 0.95);
export function work(g: CompG, x: CompPerson, a: number): void { const d = dep(x); if (!d) return; x.a[g.k] = a; x.e[g.k] = ri(a * P.base * sea(g) * aptM(x, d) * rankM(x) * depM(g, d)); }
export const npcWork = (g: CompG, x: CompPerson) => work(g, x, npcRate(g, x));
/** 部署の NPC 全員の、今月の仕事 */
export const allWork = (g: CompG) => on(g).forEach((x) => { if (!x.me && dep(x)) npcWork(g, x); });
/** 専務が、部署の仕事を手伝う。稼ぎはその部署に足され、足りないお金の穴うめになる */
export function help(g: CompG, x: CompPerson, d: CompDep, a: number): void { x.hd = d; x.e[g.k] = ri(a * P.base * P.help * sea(g) * aptM(x, d) * depM(g, d)); }
const helpE = (g: CompG) => { const s = sen(g); return s?.hd ? ri((s.e[g.k] ?? 0) * (g.slump ? P.slumpX : 1)) : 0; };
export const fund = (g: CompG) => ri(Math.min(P.cap[tier(g)], g.co.cash * P.lim) * (has(pres(g), 'card') ? 1.1 : 1));
/** 1つの分野に入れられるのは、使えるお金の3分の1まで */
export const one = (F: number) => Math.max(1, Math.floor(F / 3 + 0.01));
export function npcRet(g: CompG, p: CompPerson): number { const v = cl(gs(-0.05 + 0.42 * p.read + 0.06 * tools(p).length, 0.13 + 0.14 * p.bold) * P.amp[tier(g)] * (g.lazy ? 0.3 : 1), -0.6, 1) + g.tip; g.tip = 0; return v; }
export function invest(g: CompG, r: number): number { const d = ri(fund(g) * (isFinite(r) ? r : 0)); g.inv = d; faith(g, cl(d / 9, -7, 6)); return d; }
/** 投資の市場：6分野の30日の動き（1日ごとの％）。k＝1 上がる／-1 下がる／0 うわさ、st＝動き始める日、pk＝上がった後に下がる分野、en＝上がり終わる日 */
export function market(tr: number) {
  const k = shuf([1, 1, 1, -1, -1, 0]), u = shuf([0, 10, 20]), A = P.amp[tr]; let n = 0;
  const st = k.map((v) => (v > 0 ? u[n++] : v ? pick([0, 10, 20]) : 10)), up = k.map(() => 1.6 + rnd() * 1.9), dw = k.map(() => 5 + rnd() * 3), pk = k.map((v, i) => v > 0 && st[i] < 20 && chance(0.65)), en = k.map((v, i) => (v > 0 ? st[i] + (pk[i] ? 10 + Math.floor(rnd() * 5) : 10) : v ? st[i] + 5 : 10));
  const mean = (v: number, i: number, t: number) => (v > 0 ? (t < st[i] ? 0 : t < en[i] ? up[i] : pk[i] ? (t < en[i] + 9 ? -2.6 : 0) : -0.4) : v ? (t >= st[i] && t < st[i] + 5 ? -dw[i] : 0) : t < st[i] ? 1.9 : t < st[i] + 5 ? -7 : 0);
  return { k, st, pk, en, d: k.map((v, i) => Array.from({ length: 30 }, (_, t) => (gs(0, 1.5) + mean(v, i, t)) * A)) };
}

// ---------- 甘い蜜とばらまき ----------
/** 1か月に手を出せる大きさ。役職が高いほど大きい */
export const honey = (g: CompG, x: CompPerson) => ri(P.hon[cls(x)] * sea(g));
/** つかみ取る場面の、1つ分の額。小銭4・札束3・延べ棒2で、全部つかむと cap を超えない */
export function grabs(cap: number): { coin: number; bill: number; bar: number } { const coin = cap >= 40 ? 2 : 1, bill = Math.max(1, Math.floor(cap * 0.1)); return { coin, bill, bar: Math.max(1, Math.floor((cap - coin * 4 - bill * 3) / 2)) }; }
export const lootOf = (g: CompG) => (g.loot ??= []);
export const seenOf = (g: CompG) => (g.seen ??= []);
/** k 月に無くなって、まだ会社に戻っていない額（d を付けると、その箱だけ） */
export const lost = (g: CompG, k: number, d?: CompBox) => lootOf(g).reduce((s, l) => s + (l.k === k && !l.back && (!d || l.d === d) ? l.n : 0), 0);
/** 帳簿と会議の数字は、端数を切り捨てて書く（258 G は 250 G） */
export const cut = (n: number) => Math.floor(Math.max(0, n) / P.unit) * P.unit;
/** 帳簿の上で足りない額。切り捨てた数どうしの差なので、少しだけ盗まれても出ない事があり、出る時は1段ぶん出る。金庫は、その月の稼ぎから決めた、だれにも見えない端数で数える */
export function gone(g: CompG, k: number, d?: CompBox): number {
  if (!d) return gone(g, k, 'safe') + DEP.reduce((s, z) => s + gone(g, k, z), 0);
  const n = lost(g, k, d); if (!n) return 0; if (d === 'safe') return cut((g.people.reduce((s, x) => s + (x.e[k] ?? 0), 0) % P.unit) + n);
  const l = (k === g.k ? ledger(g) : g.led ?? []).find((z) => z.d === d); return l ? cut(l.sum) - cut(l.sum - n) : n;
}
/** 先月、帳簿の上でお金が足りない部署の箱。大きい順 */
export const short = (g: CompG): CompDep[] => order(DEP.filter((d) => gone(g, g.k - 1, d) > 0), (d) => gone(g, g.k - 1, d));
/** 3月は、箱も金庫もその日のうちに締める。調べる「次の月」が無いので、だれも盗めない */
export const sealed = (g: CompG) => g.k > 10;
/** 1か月に1回だけ */
export const stole = (g: CompG, x: CompPerson) => lootOf(g).some((l) => l.who === x.i && l.k === g.k);
/** いま上納箱に入っている額 */
export const boxOf = (g: CompG, d: CompDep) => Math.max(0, (rank(g).find((z) => z.d === d)?.e ?? 0) + (sen(g)?.hd === d ? helpE(g) : 0) - lost(g, g.k, d));
export function take(g: CompG, x: CompPerson, n0: number, d: CompBox = x.role === 'pres' ? 'safe' : dep(x) ?? pick(DEP)): number {
  const n = Math.max(0, ri(n0)); if (!n) return 0;
  lootOf(g).push({ who: x.i, k: g.k, d, n, left: n }); x.bag += n; x.got = (x.got ?? 0) + n; g.leak += n; x.rot = cl(x.rot + 0.05 + n / 600, 0, 1); x.lux += n; if (x.role === 'pres') g.W += (11 * n) / honey(g, x);
  return n;
}
/** 隠し金を、全部会社に戻す。戻した盗みは、もう責められない */
export function drain(g: CompG, x: CompPerson): number { const n = x.bag; x.bag = 0; for (const l of lootOf(g)) if (l.who === x.i && l.left) { l.left = 0; l.back = 1; } if (n) g.ev = g.ev.filter((e) => e.who !== x.i || e.t !== 'steal'); return n; }
/** 盗んだ次の月の定例会を越えた分は、自分の物になる。返すのは主人公の分 */
export function settle(g: CompG): number {
  let me = 0;
  for (const l of lootOf(g)) if (l.left && (l.k < g.k || g.k > 10)) { const x = g.people[l.who], n = Math.min(l.left, x.bag); l.left = 0; x.bag -= n; x.gold += n; x.hidn = (x.hidn ?? 0) + n; if (x.me) me += n; }
  return me;
}
/** 箱に触る所を見た。同じ月・同じ箱・同じ人は1回だけ残す */
export function see(g: CompG, by: CompPerson, x: CompPerson, d: CompBox): boolean { const L = seenOf(g); if (by === x || !by.role || L.some((z) => z.by === by.i && z.who === x.i && z.k === g.k && z.d === d)) return false; L.push({ k: g.k, d, who: x.i, by: by.i }); return true; }
/** 見られた事の重さ。自分の部署の箱なら納金かもしれないので軽い。専務は見られた時だけ記録が残るので、よその人と同じ */
export const weigh = (g: CompG, z: CompSeen) => (z.d === 'safe' ? 1 : dep(g.people[z.who]) === z.d ? 0.15 : 0.5);
const hint = (g: CompG, x: CompPerson, k = g.k - 1) => seenOf(g).reduce((s, z) => s + (z.who === x.i && z.k === k ? weigh(g, z) : 0), 0);
/** 主人公が社長の時、x の敬語がどれだけ崩れているか（0＝へりくだったまま、1＝ふだんの話し方）。たくらみの上手な人は、不満があっても崩れにくい。専務は、社長を下ろす決心がつくほど崩れる */
export function slip(g: CompG, x: CompPerson): number {
  const p = pres(g); if (!p.me || x === p) return 0;
  const near = x.role === 'sen' && !g.ally ? cl((g.W + (52 - g.S) * 0.7) / P.need - 0.6, 0, 0.4) : 0;
  return cl((58 - g.S) / 34 + (0.45 - x.rel[p.i]) * 0.5 + (g.turned[x.i] === 1 ? 0.25 : 0) + near - (x.sch > 0.55 ? 0.15 : 0), 0, 1);
}
/** 顔や手元に出る落ち着かなさ。隠し金のある人に出やすいが、何もしていない人にも出る */
export const shaky = (g: CompG, x: CompPerson) => ((x.i * 37 + g.k * 53 + x.i * g.k * 11 + ri(x.greed * 100)) % 100) / 100 < (x.bag > 0 ? 0.6 : 0.16);
export interface CompPlan { x: CompPerson; d: CompBox; n: number }
/** 今月、盗む NPC。多くて2人。先月盗んだ人・ばれた人は、しばらく手を引く */
export function thieves(g: CompG): CompPlan[] {
  if (sealed(g)) return [];
  const T = type(g), last = new Set(lootOf(g).filter((l) => l.k === g.k - 1).map((l) => l.who)), f = (x: CompPerson) => cl((0.62 - x.honest) * 0.7 + x.greed * 0.45 + { staff: -0.15, head: 0.05, sen: 0.08, pres: 0.12 }[cls(x)] + (x.role === 'pres' ? T.take : T.loose) + x.rot * 0.2 - (last.has(x.i) ? 0.3 : 0) + gs(0, 0.2), 0, 1) * (x.caught ? 1 - cl(x.read * 1.25 - x.greed * 0.35, 0, 1) : 1);
  const L = on(g).filter((x) => !x.me).map((x) => [x, f(x)] as const).filter((z) => z[1] > 0.2).sort((a, b) => b[1] - a[1]).slice(0, chance(P.two) ? 2 : 1);
  return L.map(([x, v]) => { const own = dep(x), d: CompBox = x.role === 'pres' ? 'safe' : own && chance(0.45) ? own : pick(DEP.filter((z) => z !== own)), n = honey(g, x) * (0.5 + v) * P.big; return { x, d, n: ri(d === 'safe' ? n : Math.min(n, boxOf(g, d) * 0.45)) }; }).filter((z) => z.n > 0);
}
/** 計画どおりに盗む。L＝その時、同じ部屋にいた人（画面なしの時は、部署の人が見ている事がある） */
export function steal(g: CompG, z: CompPlan, L?: CompPerson[]): number { const n = take(g, z.x, z.n, z.d); for (const y of L ?? on(g).filter((y) => !y.me && y !== z.x && chance(z.d === 'safe' ? P.eye * 0.3 : dep(y) === z.d ? P.eye : P.eye * 0.25))) see(g, y, z.x, z.d); return n; }
export const npcSteal = (g: CompG) => thieves(g).forEach((z) => steal(g, z));
/** 社長のばらまき：会社のお金で、社員の機嫌を取る */
export function scatter(g: CompG, n0: number): number { const n = Math.max(0, Math.min(ri(n0), ri(g.co.cash * 0.3))); g.leak += n; g.scat += n; faith(g, n * 0.26); return n; }
export const npcScatter = (g: CompG) => { const p = pres(g); return g.S < 52 + p.sch * 10 && chance(0.8) ? scatter(g, (14 + rnd() * 18 + (55 - g.S) * 0.4) * type(g).scat) : 0; };

// ---------- 社長への一言（ゴマ） ----------
const V = (a: number[]) => Object.fromEntries(AP.map((k, i) => [k, a[i]])) as Record<CompAp, number>;
const MD: Record<CompMood, Record<CompAp, number>> = { good: V([0.35, 0.35, 0.35, 0.35, 0.35, 0.1, 0.2, 0.7]), bad: V([-0.4, -0.6, 0, 0.7, 0.2, 0.2, 0.2, -0.9]), sleepy: V([0, -0.7, -0.9, 0.1, 0, 0, 0.9, 0]), doubt: V([-0.8, -0.3, 0.5, -0.2, -0.6, 1, 0, -0.2]) };
const taste = (g: CompG, ap: CompAp) => { const p = pres(g); return (p.id === 'coco' && stage(p) > 1 ? DATA.cocoTaste : WHO[p.id]?.taste ?? [0.5, 0.5, 0.5, 0.5, 0.5, 0, 0.5, 0])[AP.indexOf(ap)] + MD[g.mood][ap]; };
/** x が ap で話した時の受け取られ方（r：0 外れ・1 ふつう・2 当たり、dup：1 前の人と同じ・2 飽きられた） */
export function woo(g: CompG, x: CompPerson, ap: CompAp, prev?: CompAp | null, noise = 1) { const old = x.used?.[ap] ?? 0, v = taste(g, ap) - old * 0.8 - (prev === ap ? 0.7 : 0) + gs(0, 0.18) * noise + (x.me ? COMP_LEVEL[g.level].woo : 0); return { v, r: v > 0.9 ? 2 : v > 0.15 ? 1 : 0, dup: prev === ap ? 1 : old > 0.6 ? 2 : 0 }; }
export function useAp(x: CompPerson, ap: CompAp): void { const u = (x.used ??= {}); for (const k of AP) if (u[k]) u[k]! *= 0.5; u[ap] = (u[ap] ?? 0) + 1; }
export const giftCost = (g: CompG) => ri(8 * sea(g));
/** 主人公に出す3択。どれを選んでも外れ、にはしない */
export function woo3(g: CompG, x: CompPerson, prev?: CompAp | null): CompAp[] {
  let L: CompAp[] = [];
  for (let n = 0; n < 12; n++) { L = shuf(AP.filter((k) => (k !== 'gift' || x.gold >= giftCost(g)) && (k !== 'tell' || on(g).length > 3))).slice(0, 3); const s = L.map((k) => woo(g, x, k, prev, 0).r); if (s.some((v) => v > 0) && s.some((v) => v < 2)) break; }
  return L;
}
export const npcAp = (g: CompG, x: CompPerson) => order(AP.filter((k) => k !== 'gift' || x.gold > 30), (k) => taste(g, k) * (0.4 + x.read * 0.8) + (k === 'ask' ? -x.amb * 0.4 : 0) + (k === 'tell' ? x.sch - 0.7 : 0) - (x.used?.[k] ?? 0) * 0.4 + gs(0, 0.7))[0];
/** 主人公の一言が、月の信頼に足す分 */
export const HF = [-4, 2.2, 7];

// ---------- 主人公が社長の時：列の人の用件と、3択の答え ----------
export type CompTopic = 'praise' | 'pay' | 'fear' | 'tell' | 'tired' | 'idea';
export type CompAns = 'thank' | 'coin' | 'probe' | 'shoe' | 'cold' | 'promise' | 'work' | 'safe' | 'threat' | 'believe' | 'doubt' | 'scold' | 'rest' | 'push' | 'well' | 'steal';
const TP: Record<CompTopic, CompAns[]> = { praise: ['thank', 'coin', 'probe', 'shoe', 'cold'], pay: ['coin', 'promise', 'work', 'cold'], fear: ['safe', 'work', 'threat', 'coin'], tell: ['believe', 'doubt', 'scold'], tired: ['rest', 'coin', 'push', 'thank'], idea: ['well', 'steal', 'work', 'coin'] };
const recent = (x: CompPerson) => { const L = x.a.filter((v): v is number => v != null).slice(-3); return L.length ? avg(L) : 0.6; };
const SC: Record<CompAns, (x: CompPerson) => number> = {
  thank: (x) => 0.7 + x.warm * 0.8 - x.sus * 0.9, coin: (x) => 0.3 + x.greed * 1.2 + (x.gold < 100 ? 0.4 : 0) - (x.amb > 0.8 && x.greed < 0.5 ? 0.8 : 0), probe: (x) => x.sch * 1.6 - 0.5 - x.warm * 0.5, shoe: (x) => (noDog(x) ? -1.6 : 0.2) - x.amb * 0.8 + (x.t > 60 ? 0.5 : 0), cold: (x) => -0.7 + x.read * 1.1 - x.warm * 0.5,
  promise: (x) => 1.3 - x.sus * 0.9 - (x.prm != null ? 2.2 : 0), work: (x) => -0.3 + x.amb * 0.9 + (recent(x) > 0.68 ? 0.5 : -0.5), safe: (x) => 1.5 - x.sus * 0.7, threat: (x) => -1 + x.bold * 0.5, believe: (x) => 0.6 + x.sch * 0.8, doubt: (x) => x.read * 1.2 - 0.5, scold: (x) => -0.6 - x.sch * 0.4 + x.honest * 0.3,
  rest: (x) => 1.2 - x.amb * 0.6, push: (x) => -1 + x.amb * 0.7, well: (x) => 0.5 + x.amb * 0.8, steal: (x) => -1.2 - x.amb * 0.3 + x.warm * 0.5,
};
export function topic(g: CompG, x: CompPerson, used: CompTopic[]): CompTopic { const med = on(g).map((p) => p.gold).sort((a, b) => a - b)[3] || 80, th = seenOf(g).some((z) => z.by === x.i), w: Record<CompTopic, number> = { praise: 0.5 + x.warm * 0.3, pay: x.gold < med ? 0.5 + x.greed * 0.8 : x.greed * 0.5, fear: x.t < 48 ? 0.9 : 0.1, tell: x.sch * 0.9 + (th ? 0.2 : -0.2), tired: recent(x) < 0.6 ? 0.8 : 0.3, idea: x.amb * 0.9 }; return order((Object.keys(w) as CompTopic[]).filter((k) => !used.includes(k)), (k) => w[k] + rnd() * 0.7)[0]; }
export const ans3 = (t: CompTopic) => shuf([...TP[t]]).slice(0, 3);
export interface CompHeard { r: number; n: number; broke: boolean; env: number | null; back?: number; gain?: number; shoe?: number }
export function hear(g: CompG, x: CompPerson, a: CompAns, prev: CompAns[], L: CompPerson[] = [], who?: CompPerson): CompHeard {
  const p = pres(g), had = x.prm != null, v = SC[a](x) - (prev.includes(a) ? 0.35 : 0) + gs(0, 0.15) + COMP_LEVEL[g.level].woo, r = v > 0.65 ? 2 : v > 0 ? 1 : 0, c = sea(g), o: CompHeard = { r, n: 0, broke: had && a === 'promise', env: null };
  faith(g, [-4, 0.8, 3.2][r]); like(x, p, [-0.08, 0.01, 0.06][r]); trust(x, [0, 1, 3][r]);
  if (a === 'coin') { o.n = ri(8 * c); g.leak += o.n; x.gold += o.n; x.prm = null; const e = L.find((z) => z.greed > 0.45); if (e) { o.env = e.i; like(e, p, -0.04); g.S -= 1; } }
  if (a === 'promise') { x.prm = g.k; if (o.broke) g.S -= 2; }
  if (a === 'believe' && who) { trust(who, -9); like(who, p, -0.1); const e = L.find((z) => z.honest > 0.6); if (e) { o.env = e.i; g.S -= 1.5; } }
  if (a === 'scold') g.S += 1.5;
  if (a === 'threat') { g.W += 4; if (x.bag > 0) { o.back = drain(g, x); g.co.cash += o.back; } }
  if (a === 'rest') g.leak += ri(5 * c);
  if (a === 'steal') { o.gain = ri(12 * c); g.leak += o.gain; p.gold += o.gain; }
  if (a === 'shoe') o.shoe = 1;
  return o;
}
/** 列に並ぶ人：不満や用事の大きい順に n 人まで。残りは、不満が残る */
export function queue(g: CompG, n = 3) { const L = staff(g).filter((x) => !x.me).map((x) => [x, (55 - x.t) / 60 + (x.act === 'dog' ? 0.5 : 0) + x.amb * 0.3 + (x.gold < 100 ? 0.3 : 0) + (x.lin === g.k - 1 ? -0.35 : 0) + rnd() * 0.8] as const).sort((a, b) => b[1] - a[1]), Q = L.slice(0, n).map((z) => z[0]); Q.forEach((x) => { x.lin = g.k; }); return { Q, rest: L.slice(n).filter((z) => z[1] > 0.75).map((z) => z[0]) }; }
export const waited = (g: CompG, L: CompPerson[]) => { L.forEach((x) => like(x, pres(g), -0.02)); g.S -= L.length * 0.8; };

// ---------- 来月の約束（◯%以上） ----------
/** 選べる3段。部署の人と専務は仕事の達成率、社長は投資の利益 */
export const vowLv = (p: CompPerson): number[] => VOW[p.role === 'pres' ? 'pres' : dep(p) ?? 'sen'];
export function vow(g: CompG, x: CompPerson, v: number | null): void { x.vow = v == null || !x.role ? null : { k: g.k, v, n: vowLv(x)[v], b: x.role === 'pres', s: x.role === 'sen' }; }
/** NPC が言う数字。いつもの成果から考える。思い切りのよい人ほど上を言う。専務は、帳簿を見る係なので言わない */
export function npcVow(x: CompPerson): number | null {
  if (x.role === 'sen') return null;
  const A = x.a.filter((v): v is number => v != null), e = (x.role === 'pres' ? 0.42 * x.read - 0.12 : A.length ? avg(A) - 0.05 : 0.57) + (x.bold - 0.5) * 0.12 + (x.amb - 0.5) * 0.06 + gs(0, 0.02), L = vowLv(x), v = L.filter((n) => n / 100 <= e).length - 1;
  return v >= 0 ? v : chance(0.35 + x.prom * 0.4) ? 0 : null;
}
export const npcVows = (g: CompG) => on(g).forEach((x) => { if (!x.me) vow(g, x, npcVow(x)); });
/** 先月の約束を確かめる。評価の前に呼ぶ。専務の分は、達成率が決まる guard で確かめる */
export function vowed(g: CompG): void { for (const x of g.people) if (x.role !== 'sen') kept(g, x); }
/** 社長・専務・部署の間で席が変わった人の約束は、数字の意味が変わるので、無かった事にする */
function kept(g: CompG, x: CompPerson): void {
  const w = x.vow; x.vow = null; x.vr = null; if (!x.role || !w || w.k !== g.k - 1 || w.b !== (x.role === 'pres') || (w.s ?? x.role === 'sen') !== (x.role === 'sen')) return;
  const f = fund(g), a = w.b ? (f < 6 ? null : g.inv / f) : x.a[g.k]; if (a == null) return;
  const ok = ri(a * 100) >= w.n, d = (ok ? VOW.up : VOW.dn)[w.v]; x.vr = { v: w.v, n: w.n, a: ri(a * 100), ok, d, b: w.b };
  if (w.b) { faith(g, d); g.W -= d * 0.6; } else trust(x, d);
}
/** 約束を守った人の言い分は通りやすく、外した人の言い分は通りにくい */
const vowW = (x: CompPerson) => (x.vr ? (x.vr.ok ? VOW.w[x.vr.v] : VOW.wm) : 0);

// ---------- 社長の犬 ----------
/** 希望した人。手持ちの少ない人・信頼の低い人ほど手を挙げる */
export function wants(g: CompG): CompPerson[] { const G = g.people.map((p) => p.gold).sort((a, b) => a - b); return staff(g).filter((x) => !x.me && x.role !== 'sen' && !noDog(x) && WHO[x.id].dog! + (1 - G.indexOf(x.gold) / 7) * 0.5 + (50 - x.t) / 120 + x.greed * 0.2 - x.amb * 0.15 + (g.dogI === x.i ? 0.22 : 0) + gs(0, 0.16) > 0.42).slice(0, 5); }
/** NPC の社長は、希望した人の中でいちばん気に入っている人を選ぶ */
export const pickDog = (_g: CompG, C: CompPerson[]) => order(C, (x) => x.t)[0] ?? null;
export function setDog(g: CompG, x: CompPerson | null): void { g.dogI = x ? x.i : null; if (x) trust(x, 4); }

// ---------- 恩と弱み ----------
/** 小銭をあげた恩は、次の月から返ってくる事がある */
export function kind(g: CompG, x: CompPerson, by0: CompPerson, n: number): void { x.kind = (x.kind ?? 0) + n; x.kindK = g.k; like(x, by0, 0.05 + x.greed * 0.05 + (x.gold < 100 ? 0.04 : 0)); }
export function repay(g: CompG, x: CompPerson): 'th' | 'fo' | null { if (!x.kind || x.kindK! >= g.k) return null; x.kind = 0; return chance(0.25 + x.honest * 0.5 + x.warm * 0.3) ? 'th' : 'fo'; }
export function addEv(g: CompG, who: number, t: CompEvKind): boolean { if (g.ev.some((e) => e.who === who && e.t === t) || g.ev.length > 5) return false; g.ev.push({ who, t, k: g.k }); return true; }
/** 専務に、社長の弱みを渡す。同盟なら社長へ筒抜け（裏の約束の証拠なら、2人の仲が割れる） */
export function toSen(g: CompG, n: number, me: CompPerson): 'ok' | 'leak' | 'split' { const e = g.ev.splice(n, 1)[0], s = sen(g)!; if (g.ally && e.t !== 'pact') { trust(me, -13); g.sus = 1; return 'leak'; } const was = g.ally; g.ally = false; g.W += was ? 34 : 26; if (!was) g.weak++; g.helped = 1; like(s, me, 0.12); return was ? 'split' : 'ok'; }
/** 社長に、ほかの人の弱みを売る（密告）。お金の話なら、社長が覚えていて、次の発表の時に効く */
export function tell(g: CompG, n: number, me: CompPerson) { const e = g.ev.splice(n, 1)[0], x = g.people[e.who], p = pres(g); if (e.t === 'steal') for (const l of lootOf(g)) if (l.who === x.i && l.left) seenOf(g).push({ k: l.k, d: 'safe', who: x.i, by: p.i }); trust(x, e.t === 'steal' ? -9 : -17); trust(me, p.id === 'celine' ? 16 : 9); if (chance(0.45)) like(x, me, -0.3); return x; }
/** 主人公が見た事を、社長に話す。社長も、それを知っている人になる */
export function tip(g: CompG, z: CompSeen): CompPerson { const x = g.people[z.who]; seenOf(g).push({ ...z, by: pres(g).i }); trust(x, -5); return x; }
/** 社長に話せる、主人公が見た事（社長本人の事と、もう話した事は除く） */
export const tips = (g: CompG) => seenOf(g).filter((z) => !z.by && z.who !== pres(g).i && z.d !== 'safe' && g.people[z.who].role && dep(g.people[z.who]) !== z.d && lost(g, z.k) > 0 && !seenOf(g).some((y) => y.by === pres(g).i && y.who === z.who && y.k === z.k && y.d === z.d));
/** 会議で、評価を争う相手の弱みを出す。隠し金は会社に戻り、評価は必ず入れ替わる。相手には強く恨まれ、たくらむ人には警戒される */
export const evOf = (g: CompG, x: CompPerson) => g.ev.findIndex((e) => e.who === x.i);
export function bring(g: CompG, x: CompPerson, me: CompPerson): { t: CompEvKind; b: number } {
  const e = g.ev.splice(evOf(g, x), 1)[0], b = drain(g, x); g.co.cash += b; x.caught = 1; trust(x, -11); trust(me, 2); like(x, me, -0.35); if (e.t === 'bribe') g.W -= 8;
  for (const z of on(g)) if (!z.me && z !== x) like(z, me, z.sch > 0.55 ? -0.06 : z.honest > 0.6 ? 0.04 : -0.01);
  return { t: e.t, b };
}
/** 主人公が盗む所を見て、まだ黙っている人（社長は別） */
export const seer = (g: CompG): CompPerson | null => { const m = hero(g); if (!m?.role || !m.bag) return null; const z = seenOf(g).find((y) => y.who === m.i && lootOf(g).some((l) => l.who === m.i && l.left && l.k === y.k && l.d === y.d) && g.people[y.by].role && g.people[y.by].role !== 'pres'); return z ? g.people[z.by] : null; };
/** 口止め料。隠し金が多いほど高い */
export const hushCost = (g: CompG) => ri(8 * sea(g) + (hero(g)?.bag ?? 0) * 0.25);
export function hush(g: CompG, x: CompPerson, me: CompPerson): number { const n = hushCost(g); me.gold -= n; x.gold += n; like(x, me, 0.05); g.seen = seenOf(g).filter((z) => z.by !== x.i || z.who !== me.i); return n; }

// ---------- 定例会：先月足りなかったお金の発表 ----------
/** 先月の部署ごとの帳簿。給料の後、席が動く前に付ける */
export function ledger(g: CompG): CompLedger[] { const s = sen(g), r = g.slump ? P.slumpX : 1; return DEP.map((d) => { const L = [...on(g).filter((x) => dep(x) === d).sort((a, b) => +head(b) - +head(a)), ...(s?.hd === d ? [s] : [])].map((x) => ({ i: x.i, e: ri((x.e[g.k] ?? 0) * r) })); return { d, L, sum: L.reduce((n, x) => n + x.e, 0) }; }); }
/** 帳簿に書いてある、箱に残っていた額 */
export const boxed = (g: CompG, l: CompLedger) => cut(l.sum - lost(g, g.k - 1, l.d));
/** 帳簿に書いてある、1人ずつの稼ぎ。足すと、切り捨てた合計にちょうどなるように、端数の大きい人から1段上げる */
export function wrote(l: CompLedger): { i: number; e: number }[] {
  let n = (cut(l.sum) - l.L.reduce((s, x) => s + cut(x.e), 0)) / P.unit; const up = new Set(order(l.L, (x) => x.e - cut(x.e)).filter(() => n-- > 0).map((x) => x.i));
  return l.L.map((x) => ({ i: x.i, e: cut(x.e) + (up.has(x.i) ? P.unit : 0) }));
}
/** 今月、専務が帳簿を調べる月か（先月のお金が足りない） */
export const due = (g: CompG) => g.k > 0 && gone(g, g.k - 1) > 0;
/** 発表：d 足りない箱（null は、3つとも合っていた）、x 怪しい人（null は、分からない） */
export interface CompWord { d: CompDep | null; x: number | null }
/** by が会議で言える、x の怪しさ。自分で見た事と、仲のよい人から聞いた事 */
const doubt = (g: CompG, by: CompPerson, x: CompPerson) => seenOf(g).reduce((n, z) => n + (z.who === x.i && z.k === g.k - 1 && !g.people[z.by].me && (z.by === by.i || g.people[z.by].rel[by.i] > 0.42) ? weigh(g, z) : 0), 0);
/** NPC の専務の発表。知っているのは、帳簿と、見た人の話だけ。自分が盗んだ月は、分からないふりをするか、人のせいにする */
export function npcWord(g: CompG): CompWord {
  const s = sen(g)!, d = short(g)[0] ?? null; if (!d) return { d, x: null };
  const mine = lootOf(g).some((l) => l.who === s.i && l.k === g.k - 1 && !l.back), C = on(g).filter((x) => x !== s && x.role !== 'pres');
  if (mine) return { d, x: chance(0.25 + s.sch * 0.6) ? order(C, (x) => -s.rel[x.i] + (dep(x) === d ? 0.3 : 0) + rnd() * 0.3)[0].i : null };
  const b = order(C, (x) => doubt(g, s, x) + (dep(x) === d ? 0.12 : 0) + (shaky(g, x) ? 0.16 : 0) + (0.5 - s.rel[x.i]) * 0.2 + rnd() * 0.12)[0], v = doubt(g, s, b) + (dep(b) === d ? 0.12 : 0) + (shaky(g, b) ? 0.16 : 0);
  return { d, x: v + s.bold * 0.15 > 0.3 ? b.i : null };
}
/** 専務が名前を言わなかった・専務本人が怪しい時に、見た人が立ち上がる */
export function speaker(g: CompG, w: CompWord | null): { by: CompPerson; x: CompPerson } | null {
  const L = seenOf(g).filter((z) => { const x = g.people[z.who], y = g.people[z.by]; return z.k === g.k - 1 && z.d !== 'safe' && y.role && !y.me && y.role !== 'pres' && x.role && x.role !== 'pres' && x.i !== w?.x && lootOf(g).some((l) => l.who === x.i && l.k === z.k && l.d === z.d && l.left); });
  for (const z of shuf([...L])) { const x = g.people[z.who], y = g.people[z.by]; if (y.role === 'sen' && w) continue; if (chance(cl(0.45 + y.sch * 0.2 + y.amb * 0.15 + y.honest * 0.15 - (y.rel[x.i] ?? 0) * 0.6, 0.08, 0.85))) return { by: y, x }; }
  return null;
}
/** x が、先月の盗みの犯人か */
export const guilty = (g: CompG, x: CompPerson) => lootOf(g).some((l) => l.who === x.i && l.left > 0 && l.k === g.k - 1);
/** 社長が、by の言う事を信じる見込み。見た人の話・2人の信頼・社長の読みで決まる */
export const believe = (g: CompG, by: CompPerson, x: CompPerson) => { const p = pres(g), t = (y: CompPerson) => (y === p ? 60 : y.t); return cl(0.36 + Math.min(1, hint(g, x)) * 0.42 + (t(by) - t(x)) / 150 + (guilty(g, x) ? 1 : -1) * (0.05 + p.read * 0.13), 0.08, 0.92); };
/** 社長が信じた／信じなかった後。信じられた人は、足りない分を払う。無実の人も払うので、だれが犯人だったかは、本人が認めない限り分からない */
export function judge(g: CompG, by: CompPerson, x: CompPerson, ok: boolean): { n: number; own: boolean } {
  if (!ok) { trust(by, -4); like(x, by, -0.2); return { n: 0, own: false }; }
  const was = guilty(g, x), n = was ? drain(g, x) : Math.min(ri(honey(g, x) * 0.8), Math.max(0, x.gold)); if (!was) { x.gold -= n; like(x, pres(g), -0.12); } g.co.cash += n; if (by.role === 'sen') g.rcv = (g.rcv ?? 0) + n; x.caught = 1; trust(x, -P.bust); trust(by, by.role === 'sen' ? 6 : 3); like(x, by, -0.35);
  return { n, own: was && !x.me && chance(0.3 + x.honest * 0.5) };
}
/** 社長に、箱は3つとも合っていたと知られた時：残るのは金庫だけ */
export function hinted(g: CompG): boolean { const l = gone(g, g.k - 1, 'safe') > 0; if (l && !g.ally) { g.W += 14; g.weak++; faith(g, -4); } return l; }
/** 主人公の専務が、合っている部屋を「足りない」・足りないのに「全部合っていた」と言った時に、社長に気づかれたか */
export function fib(g: CompG, me: CompPerson, d: CompDep | null): boolean { const L = short(g), bad = d ? !L.includes(d) : L.length > 0; if (!bad || !chance(0.35 + pres(g).read * 0.5)) return false; trust(me, -8); return true; }
/** しらを切って通る見込み */
export const denyP = (g: CompG, by: CompPerson): number => cl(1 - believe(g, by, hero(g)!) + 0.05, 0.08, 0.88);
/** 名指しされた主人公の答え。hit 相手の弱みで撃ち返す／deny しらを切る／own 認めて返す。b＝主人公が会社に払った額 */
export function answer(g: CompG, x: CompPerson, a: 'hit' | 'deny' | 'own'): { ok: boolean; b: number; hit?: { t: CompEvKind; b: number } } {
  const m = hero(g)!;
  if (a === 'hit') { const hit = bring(g, x, m); trust(m, -5); return { ok: true, b: 0, hit }; }
  if (a === 'deny') { const ok = chance(denyP(g, x)), b = judge(g, x, m, !ok).n; if (!ok) trust(m, -4); return { ok, b }; }
  const b = drain(g, m); g.co.cash += b; if (x.role === 'sen') g.rcv = (g.rcv ?? 0) + b; trust(m, -6); trust(x, 3); return { ok: false, b };
}
/** 画面を通さない発表 */
function autoWord(g: CompG, h: CompAuto): void {
  if (!due(g)) return; const s = sen(g), me = hero(g), p = pres(g); let w: CompWord | null = null;
  if (s && !s.me) w = npcWord(g);
  else if (s && h.word !== 'none') { const d = short(g)[0] ?? null, C = on(g).filter((x) => x !== s && x !== p), b = order(C, (x) => hint(g, x) + (dep(x) === d ? 0.1 : 0) + rnd() * 0.1)[0], mine = guilty(g, s); w = { d, x: d && (h.word === 'lie' || (!(mine && h.word === 'hide') && hint(g, b) > 0.3)) ? (h.word === 'lie' ? pick(C) : b).i : null }; }
  if (w && !w.d) hinted(g);
  const one = (by: CompPerson, x: CompPerson) => { if (x === me && by !== me) answer(g, by, evOf(g, by) >= 0 ? 'hit' : denyP(g, by) > 0.45 || !guilty(g, me) ? 'deny' : 'own'); else judge(g, by, x, chance(believe(g, by, x))); };
  if (w?.x != null) one(s!, g.people[w.x]);
  const z = speaker(g, w); if (z && (w?.x == null || z.x === s)) one(z.by, z.x);
}
/** 部長に、社長の弱みを見せる。通れば、下ろす時に味方になる */
export function show(g: CompG, x: CompPerson, me: CompPerson): boolean { const ok = chance(cl(0.35 + x.rel[me.i] * 0.5 + (55 - x.t) / 60 - (x.rel[pres(g).i] - 0.45) * 0.5, 0.1, 0.95)); g.turned[x.i] = ok ? 1 : -1; if (!ok) trust(me, -6); return ok; }

// ---------- 専務の達成率 ----------
/** 専務が守った会社のお金：無くなった額から、発表で取り戻した額と、手伝って稼いだ額を引く。全員に見えている額だけで決まる（金庫の分も分けない） */
export function safeOf(g: CompG): { E: number; miss: number; a: number } { const E = rank(g).reduce((s, z) => s + z.e, 0) + helpE(g), miss = Math.max(0, gone(g, g.k) - (g.rcv ?? 0) - helpE(g)); return { E, miss, a: cl(1 - (P.sen * miss) / Math.max(1, E), 0, 1) }; }
/** 発表の後に、専務の達成率を付ける。約束もここで確かめる */
export function guard(g: CompG): number | null { const s = sen(g); if (!s) return null; const a = (s.a[g.k] = safeOf(g).a); if (a >= 0.72) trust(s, praise(g)); kept(g, s); return a; }

// ---------- 信頼・部署の順位 ----------
/** 仕事がよくできた月に、社長の信頼が上がる分 */
const praise = (g: CompG) => { const T = type(g).work; return (1 + pres(g).read * 5) * (T > 1 ? 1.4 : T); };
/** 月の信頼の動き。hf＝主人公が月に集めた分 */
export function favour(g: CompG, hf = 0): void {
  const p = pres(g), T = type(g), rk = rank(g), L = staff(g), dogs = L.filter((x) => x.act === 'dog').length + (hf > 4 ? 1 : 0);
  for (const x of L) {
    const d = dep(x), i = d ? rk.findIndex((z) => z.d === d) : -1; let v = i < 0 ? 0 : [4, 0, -4][i] * (0.6 + p.read * 0.6) * T.work;
    if (rk[0] && (x.a[g.k] ?? 0) >= 0.72) v += praise(g);
    v += x.me ? hf : x.act === 'dog' ? (7.5 * T.dog) / Math.max(1, dogs * 0.62) + gs(1, 2.5) : x.act === 'work' ? gs(1, 2) : gs(-2, 2);
    x.d = v; trust(x, v + (50 - x.t) * 0.07);
  }
}
export interface CompRank { d: CompDep; L: CompPerson[]; e: number }
export const rank = (g: CompG): CompRank[] => order(DEP.map((d) => { const L = [by(g, headOf(d)), by(g, d)].filter((x): x is CompPerson => !!x); return { d, L, e: ri(L.reduce((s, x) => s + (x.e[g.k] ?? 0), 0) * (g.slump ? P.slumpX : 1)) }; }).filter((z) => z.L.length), (z) => z.e + avg(z.L.map((x) => x.t)) * 0.5);

// ---------- 評価 ----------
/** 成果：部署の人は仕事の達成率。専務は、会社のお金を守れた割合 */
export const perf = (g: CompG, x: CompPerson) => x.a[g.k] ?? 0.5;
/** A と C の人数 */
export const gradeN = (n: number) => Math.max(1, Math.floor(n / 3));
const deal = (L: CompPerson[]): Record<number, CompGrade> => { const n = gradeN(L.length); return Object.fromEntries(L.map((x, i) => [x.i, i < n ? 'A' : i >= L.length - n ? 'C' : 'B'])); };
export const merit = (g: CompG) => order(staff(g), (x) => perf(g, x));
/** 成果だけで付けた時の評価 */
export const fair = (g: CompG) => deal(merit(g));
/** NPC の社長：土台は成果。気に入られていると上がりやすい。成果を見る社長ほど、成果が重い */
export function grade(g: CompG) { const p = pres(g), w = Math.sqrt(cl(type(g).work, 0.55, 2.2)), top = rank(g)[0]?.d; return deal(order(staff(g), (x) => (perf(g, x) - 0.62) * 2.3 * w + (dep(x) === top ? 0.12 : 0) + (x.vr ? (x.vr.ok ? VOW.g[x.vr.v] : VOW.gm) : 0) + (((x.t - 50) / 50) * 0.72) / w + gs(0, 0.15 + (1 - p.read) * 0.12))); }
const mul = (g: CompG, x: CompPerson) => Math.pow(P.grade[g.gr?.[x.i] ?? 'B'], type(g).gap) * (dog(g) === x ? P.dog : 1);
const gi = (v?: CompGrade) => 'ABC'.indexOf(v ?? 'B');
/** 評価が決まった後の気持ち。成果に見合わない評価ほど、恨みが残る */
export function graded(g: CompG): void {
  const p = pres(g), f = fair(g); let bad = 0;
  for (const x of staff(g)) {
    const v = g.gr![x.i], d = gi(f[x.i]) - gi(v); x.fair8 = d; if (!x.me) like(x, p, d * 0.045 + (v === 'A' ? 0.02 : v === 'C' ? -0.02 : 0)); if (!p.me) continue;
    trust(x, d * 6 + (v === 'A' ? 3 : v === 'C' ? -3 : 0)); if (d < 0) { bad -= d; g.W += x.role === 'sen' ? 9 : 1.5; }
    if (x.next8) { if (v !== 'A') { trust(x, -12); g.S -= 3; x.broke8 = 1; } x.next8 = 0; }
  }
  faith(g, p.me ? 2.5 - bad * 1.6 : -Math.max(0, staff(g).filter((x) => !x.me && x.fair8! < 0).length - 1) * 0.8);
}
/** 不満：自分より成果が低いのに、評価が上の人がいる */
export function gripe(g: CompG, x: CompPerson) { const up = order(staff(g).filter((y) => y !== x && gi(g.gr![y.i]) < gi(g.gr![x.i])), (y) => -perf(g, y))[0] ?? null; if (!up) return { x, n: -1, up: null, d: 0 }; const d = perf(g, x) - perf(g, up); return { x, up, d, n: d * 2.2 + (g.gr![x.i] === 'C' ? 0.14 : 0) + x.amb * 0.3 - (x.id === 'emily' ? 0.5 : 0) + gs(0, 0.08) }; }
export function swap(g: CompG, a: CompPerson, b: CompPerson): void { const G = g.gr!; [G[a.i], G[b.i]] = [G[b.i], G[a.i]]; }
/** x は a の味方をするか */
export const backs = (g: CompG, x: CompPerson, a: CompPerson, up: CompPerson) => (x.rel[a.i] || 0) * 1.1 + (perf(g, a) - perf(g, up)) * 1.2 - (x.rel[up.i] || 0) * 0.7 - x.rel[pres(g).i] * 0.25 + gs(0, 0.12) > 0.3;
/** 社長が評価を変えるか。n＝声をあげた人数、w＝言い分の強さ */
export const yields = (g: CompG, n: number, w: number, a: CompPerson, up: CompPerson) => chance(cl(0.12 + (w + vowW(a) - vowW(up)) * 0.55 + (n - 1) * 0.13 + pres(g).warm * 0.14 + (a.t - up.t) / 220 + (type(g).work - 1) * 0.08, 0.04, 0.88));
/** 早送りと自動：評価を付けて、大きな不満だけ片づける */
function autoGrade(g: CompG, h: CompAuto): void {
  const p = pres(g), me = hero(g); g.gr = !p.me ? grade(g) : chance(h.just ?? 0.7) ? fair(g) : deal(order(staff(g), (x) => x.t));
  if (!p.me) {
    const w = order(staff(g).filter((x) => !x.me).map((x) => gripe(g, x)), (z) => z.n)[0]; if (w?.up && w.n > 0.4 && yields(g, 1, w.d * 1.6, w.x, w.up)) swap(g, w.x, w.up);
    if (me?.role && h.speak) { const m = gripe(g, me); if (m.up && chance(h.speak) && yields(g, 1, m.d * 2, me, m.up)) swap(g, me, m.up); }
  }
  graded(g);
}

// ---------- 部署の予算 ----------
export const budCost = (g: CompG) => ri(P.bud * sea(g));
export const canBud = (g: CompG) => g.co.cash >= budCost(g) * 1.6 && DEP.some((d) => g.co.lv[d] < P.levMax);
export const bestDep = (g: CompG) => { const p = pres(g); return order(DEP.filter((d) => g.co.lv[d] < P.levMax), (d) => { const h = by(g, headOf(d)), e = g.people.reduce((s, x) => s + (dep(x) === d ? x.e[g.k] ?? 0 : 0), 0); return (e / 160) * (0.4 + p.read * 0.8) + (h ? (h.t - 50) / 90 : -0.2) + (g.plead[d] ?? 0) + gs(0, 0.14); })[0]; };
export function giveBud(g: CompG, d: CompDep): number { g.co.cash -= budCost(g); g.co.lv[d]++; g.plead = {}; return g.co.lv[d]; }

// ---------- 会社の決算（毎月） ----------
const costs = (g: CompG, n: number) => ri(P.fix * sea(g) * ((n / 8) * 0.6 + 0.4));
/** 給料を配る前の、会社の数字（会議の始めに見せる） */
export function books(g: CompG) {
  const c = g.co.cash, n = on(g).length, rk = rank(g), E = rk.reduce((s, z) => s + z.e, 0) + helpE(g), wr = ledger(g).map((l) => ({ d: l.d, e: cut(l.sum) })), fix = costs(g, n), net = E + g.inv - fix - g.leak * 0.55, minus = net < 0 || c - g.leak < 0;
  return { m: MON[g.k], rk, E, wr, inv: g.inv, fix, leak: g.leak, slump: g.slump, from: c, minus, cash: Math.max(0, ri(c - g.leak + (minus ? net : net * (1 - P.pool) - Math.max(0, c - g.leak) * P.inte * 0.5))) };
}
/** 給料か天引き。g.gr（評価）が無ければ、自動で付ける */
export function pay(g: CompG): CompRec {
  const p = pres(g), c = g.co, L0 = on(g), rk = rank(g), E = rk.reduce((s, z) => s + z.e, 0) + helpE(g), fix = costs(g, L0.length), prof = E + g.inv - fix, from = c.cash;
  c.cash -= g.leak; const net = prof - g.leak * 0.55, pool = net * P.pool + Math.max(0, c.cash) * P.inte, minus = net < 0 || c.cash < 0, W: Record<number, number> = {};
  L0.forEach((x) => { W[x.i] = x === p ? P.wP : x.role === 'sen' ? P.wS : 0; });
  const ab = P.abc.slice(0, rk.length), sm = ab.reduce((s, v) => s + v, 0);
  rk.forEach((z, i) => {
    const w = ((1 - P.wP - P.wS) * ab[i]) / sm, a = z.L.find(head), b = z.L.find((x) => !head(x)), h = a && b ? cl(P.head + (a.me ? g.myCut ?? 0 : (a.sch - 0.5) * 0.16 - (a.rel[b.i] - 0.45) * 0.25), 0.45, 0.85) : 1;
    if (a) W[a.i] += w * (b ? h : 0.8); if (b) W[b.i] += w * (a ? 1 - h : 0.7);
  });
  const L = line(g); if (!g.gr) autoGrade(g, g.h ?? {});
  const b0 = L.reduce((s, x) => s + W[x.i], 0); L.forEach((x) => { W[x.i] *= mul(g, x); }); const b1 = L.reduce((s, x) => s + W[x.i], 0) || 1; L.forEach((x) => { W[x.i] *= b0 / b1; });
  let blame: CompPerson | null = null;
  if (minus) {
    const lo = Math.min(-14, net * 0.9), last = rk.at(-1)?.d; blame = order(L0.filter((x) => x !== L[0]), (x) => -((x === p ? g.S + 24 : x.t) + (dep(x) === last ? -10 : 0) + gs(0, 7)))[0];
    const V = L0.map((x) => (x === p ? W[x.i] : W[x.i] / Math.pow(mul(g, x), 2))), sv = V.reduce((s, v) => s + v, 0) || 1;
    L0.forEach((x, i) => { x.sal = -ri((-lo * 0.5 * V[i]) / sv + (x === blame ? -lo * 0.5 : 0)); }); faith(g, -7); c.cash = Math.max(0, c.cash + ri(net));
  } else { L0.forEach((x) => { x.sal = ri(pool * W[x.i] * (x.back ? 0.7 : 1)); }); c.cash += ri(net * (1 - P.pool) - Math.max(0, c.cash) * P.inte * 0.5); faith(g, 1.5); }
  L0.forEach((x) => { const e = x.e[g.k], a = x.a[g.k]; x.com = x.role === 'sen' ? ri(Math.max(0, (a ?? 0) - P.com0) * P.comS * sea(g)) : dep(x) && e && a != null ? ri((Math.max(0, a - P.com0) * P.com * e) / Math.max(0.2, a)) : 0; x.vg = x.vr?.ok ? ri(VOW.gold[x.vr.v] * sea(g)) : 0; x.gold = Math.max(0, x.gold + x.sal + x.com + x.vg); });
  faith(g, -P.sag + (55 - g.S) * 0.05); const s = sen(g); if (s) g.W += (s.me ? 0 : 2 + s.amb * 4 + q(g) * 0.8 + type(g).W) + (g.traitor != null && g.people[g.traitor].act === 'plot' ? 9 : 0) - (s.t - 50) * 0.06;
  // クビの人：日雇いの稼ぎと、会社の人の告発
  for (const x of g.people) if (!x.role) {
    x.sal = ri(P.out * sea(g)); x.com = 0; x.gold += x.sal; if (x.me || rnd() >= 0.1 + x.sus * 0.12) continue;
    const z = order(L0.filter((y) => y.bag > 0 && (seenOf(g).some((q) => q.by === x.i && q.who === y.i) || chance(0.35))), (y) => y.bag)[0]; if (!z) continue;
    const n = drain(g, z); z.caught = 1; x.gold += ri(n * 0.7); c.cash += ri(n * 0.3); if (z === p) { g.S -= 12; g.W += 12; } else trust(z, -18); g.note.push({ t: 'expose', x: x.i, z: z.i, n });
  }
  const me = hero(g) ?? g.people[0], r: CompRec = { m: MON[g.k], rk: rk.map((z) => ({ d: z.d, e: z.e, who: z.L.map((x) => x.i) })), E, inv: g.inv, fix, leak: g.leak, prof, net, from, cash: c.cash, minus, blame: blame?.i ?? null, line: L.map((x) => x.i), slump: g.slump, me: { role: me.role, a: me.a[g.k] ?? null, sal: me.sal, com: me.com, t: ri(me.t) } };
  g.led = ledger(g); g.rec.push(r); return r;
}

// ---------- 役員会議 ----------
const anger = (g: CompG, o: CompPerson) => -(g.S - 52) - (o.t - 50) * 0.4 - (o.rel[pres(g).i] - 0.45) * 22 + g.weak * 7;
/** NPC の専務が「下ろそう」と言い出すか */
export function coupWant(g: CompG): boolean { const s = sen(g); if (!s) return false; if (g.ally && chance(0.06 * (1 + g.k / 3) + s.amb * 0.08)) { g.ally = false; g.split = 1; } return !g.ally && g.W + (52 - g.S) * 0.7 > P.need; }
/** 2人とも落とす：同盟の時、部長が全員こちらに付いている */
export const bothWant = (g: CompG) => { const H = on(g).filter((x) => head(x) && !x.me); return g.ally && H.length > 1 && H.every((x) => g.turned[x.i] === 1); };
export interface CompVotes { V: Record<number, boolean>; n: number; ok: boolean }
export function coupVotes(g: CompG, mine: boolean): CompVotes { const p = pres(g), V: Record<number, boolean> = {}; for (const o of off(g)) if (o !== p) V[o.i] = o.me ? mine : o.role === 'sen' ? !g.ally : g.turned[o.i] === 1 || (!!o.pal && mine) || anger(g, o) + o.amb * 5 + gs(0, 7) > 5; const n = Object.values(V).filter(Boolean).length; return { V, n, ok: n >= Math.max(2, Math.ceil(Object.keys(V).length * 0.7)) }; }
export interface CompMove { i: number; from: CompRole | null; to: CompRole }
const seat = (g: CompG, x: CompPerson) => { const d = DEP.find((z) => by(g, headOf(z)) && !by(g, z)) ?? DEP.find((z) => !by(g, headOf(z))) ?? 'sales'; x.role = by(g, headOf(d)) ? d : headOf(d); };
/** 空いた席を、下から順に上げて埋める */
export function fill(g: CompG): CompMove[] {
  const up: CompMove[] = [], mv = (x: CompPerson | undefined, r: CompRole) => { if (!x) return false; up.push({ i: x.i, from: x.role, to: r }); x.role = r; return true; }, best = (L: CompPerson[]) => order(L, (x) => x.t)[0];
  for (let n = 0; n < 6; n++) {
    if (!pres(g)) { mv(sen(g) ?? best(off(g)) ?? best(on(g)), 'pres'); continue; }
    if (!sen(g) && mv(best(on(g).filter(head)), 'sen')) { newSen(g); continue; }
    const d = DEP.find((z) => !by(g, headOf(z)) && (by(g, z) || on(g).some(isStaff))); if (!d || !mv(by(g, d) ?? best(on(g).filter(isStaff)), headOf(d))) break;
  }
  return up;
}
/** 社長を落とす（both＝専務も一緒に）。手を貸した主人公は、新しい社長のお気に入りになる */
export function drop(g: CompG, both = false): { p: number; s: number | null; up: CompMove[] } {
  const p = pres(g), s = sen(g)!, me = hero(g), hand = g.helped || Object.values(g.turned).includes(1); p.role = null; g.spill = drain(g, p); g.co.cash += g.spill; const up: CompMove[] = [];
  if (both) { s.role = null; const n = order(off(g), (x) => x.t)[0]; up.push({ i: n.i, from: n.role, to: 'pres' }); n.role = 'pres'; }
  up.push(...fill(g)); seat(g, p); p.dem = 1; if (both) { seat(g, s); s.dem = 1; } g.ch.push({ k: g.k, a: p.i, b: pres(g).i }); g.weak = 0; crown(g, p); if (both) s.t = Math.min(s.t, 30);
  if (hand && me?.role && me.role !== 'pres') {
    me.t = 88; g.thank = ri(45 * sea(g)); me.gold += g.thank;
    if (isStaff(me)) { const y = order(on(g).filter((z) => head(z) && !z.me), (z) => -z.t)[0]; if (y) { const r = me.role, h = y.role!; up.push({ i: me.i, from: r, to: h }, { i: y.i, from: h, to: r }); me.role = h; y.role = r; } }
  }
  g.helped = 0; g.spared = both ? [p.i, s.i] : [p.i]; return { p: p.i, s: both ? s.i : null, up };
}
/** 社長が、専務を降ろして x を専務にする。票は要らない。降ろされた人は会社に残って一般社員になり、社長を恨む。よく守っていた専務を降ろすと、社員の信用も下がる */
export function demote(g: CompG, x: CompPerson): CompMove[] {
  const p = pres(g), s = sen(g)!, r = x.role!, d = depOf(r)!, y = head(x) ? by(g, d) : undefined, up: CompMove[] = [{ i: x.i, from: r, to: 'sen' }], good = guarded(g, s);
  if (y) { up.push({ i: y.i, from: d, to: r }); y.role = r; }
  x.role = 'sen'; s.role = y || isStaffRole(r) ? d : r; up.push({ i: s.i, from: 'sen', to: s.role }); s.dem = 1; s.t = Math.min(s.t, 34); like(s, p, -0.3); trust(x, 8); like(x, p, 0.12); faith(g, good >= 0.7 ? -8 : -2);
  if (dog(g) === x) g.dogI = null; g.weak = 0; g.helped = 0; newSen(g); g.spared = [...g.spared, s.i]; return up;
}
const isStaffRole = (r: CompRole) => DEP.includes(r as CompDep);
/** この四半期の、専務としての達成率の平均（まだ1か月も働いていなければ、ふつうと見る） */
export const guarded = (g: CompG, s: CompPerson) => { const L = [g.k, g.k - 1, g.k - 2].filter((k) => k > (g.senK ?? -1)).map((k) => s.a[k]).filter((v): v is number => v != null); return L.length ? avg(L) : 0.7; };
/** 専務に上げられる人 */
export const heirs = (g: CompG) => staff(g).filter((x) => x.role !== 'sen');
/** 専務を替えられるか。席についたばかりの人は降ろせない */
export const canDemote = (g: CompG) => { const s = sen(g); return !!s && (g.senK ?? -1) < g.k && !g.spared.includes(s.i) && heirs(g).length > 0; };
/** NPC の社長が、専務を替えるか。気に入らない・お金を守れない専務ほど替えられる。裏で組んでいる時は替えない */
export function demoteWant(g: CompG): CompPerson | null {
  const p = pres(g), s = sen(g); if (!s || g.ally || p.me || !canDemote(g)) return null;
  const x = order(heirs(g), (y) => y.t + (head(y) ? 8 : 0) + gs(0, 3))[0]; if (!x) return null;
  return chance(cl((0.65 - guarded(g, s)) * 1.3 + (45 - s.t) / 70 + (p.sus - 0.5) * 0.2, 0, 0.7)) && x.t > s.t ? x : null;
}
export function coupFail(g: CompG): void { const s = sen(g), me = hero(g); faith(g, 7); if (s) { trust(s, -16); g.W = 25; } if (g.helped && me) trust(me, -14); g.helped = 0; }
/** 抜けた時の会社の損（成果の高い人ほど大きい） */
export const loss = (g: CompG, x: CompPerson) => { const L = order(on(g).filter((y) => dep(y)), (y) => -avg([g.k, g.k - 1, g.k - 2].map((k) => y.a[k]).filter((v): v is number => v != null))), r = L.indexOf(x); return r < 0 ? 4 : (r / (L.length - 1 || 1) - 0.45) * 30; };
export const cands = (g: CompG) => { const d = dog(g); return staff(g).filter((x) => x !== d && !g.spared.includes(x.i)); };
export const nominate = (g: CompG) => { const p = pres(g); return order(cands(g), (x) => -(x.t + (x.role === 'sen' ? 7 - 8 * p.sus : 0) + loss(g, x) * 0.25 * p.read * type(g).fire + (x.caught ? -14 : 0) + gs(0, 4)))[0]; };
/** 役員の票：社長に気に入られたい気持ちと、その人が抜けた時の会社の損の綱引き。plea＝弁明の強さ */
export function fireVotes(g: CompG, c: CompPerson, mine: boolean, plea = 0): CompVotes { const p = pres(g), V: Record<number, boolean> = {}; for (const o of off(g)) if (o !== c) V[o.i] = o === p ? true : c.me && o.pal ? false : o.me ? mine : (g.S - 50) * 0.15 + (o.t - 50) * 0.3 - (o.rel[c.i] - 0.45) * 30 - loss(g, c) * (0.5 + o.read * 0.8) * 1.1 + (c.caught ? 19 : 0) - plea + 2 + gs(0, 7) > 0; const n = Object.values(V).filter(Boolean).length; return { V, n, ok: n >= Math.min(3, Math.ceil(Object.keys(V).length / 2)) }; }
export const second = (g: CompG, c: CompPerson) => order(cands(g).filter((x) => x !== c), (x) => -x.t)[0];
export function fire(g: CompG, x: CompPerson): { b: number; up: CompMove[] } { const b = drain(g, x); g.co.cash += b; x.was = x.role; x.role = null; x.hist.push(g.k); if (x.i === g.traitor) { g.W -= 22; g.traitor = null; } g.ev = g.ev.filter((e) => e.who !== x.i); return { b, up: fill(g) }; }
/** 呼び戻し。beg＝主人公が会社の前で頭を下げた分 */
export function rehire(g: CompG, beg = 0): CompPerson | null { for (const f of order(g.people.filter((x) => !x.role && x.hist.length && x.hist.at(-1) !== g.k), (x) => x.t)) if (chance(0.3 + f.t / 500 + (f.me ? beg : 0))) { const d = DEP.find((z) => !by(g, z)); if (!d) return null; f.role = d; f.t = Math.max(42, f.t); f.back = 1; return f; } return null; }
/** 役員会議の終わり：名指しされた印や、下ろした恩は、次の四半期に持ち越さない */
export function keep(g: CompG): void { for (const x of g.people) x.caught = 0; g.spared = []; g.sus = 0; }
/** 1年の終わり：会社の資産の8割を、残った人で分ける（社長は1.5倍） */
export function final(g: CompG): { rk: CompPerson[]; tot: number } { const L = on(g), tot = Math.max(0, g.co.cash) * P.bonus, w = (x: CompPerson) => (x.role === 'pres' ? 1.5 : 1), s = L.reduce((n, x) => n + w(x), 0) || 1; for (const x of g.people) { x.own = x.gold; x.bn = x.role ? ri((tot * w(x)) / s) : 0; x.gold += x.bn; } return { rk: order(g.people, (x) => x.gold), tot: ri(tot) }; }

// ---------- 画面なしで進める ----------
/** 画面を通さない役員会議 */
export function autoBoard(g: CompG, h: CompAuto = {}, beg = 0): void {
  const me = hero(g), s = sen(g); if (bothWant(g)) drop(g, true); else if (s && (s.me ? h.coup : coupWant(g))) { const v = coupVotes(g, !!h.coup); if (v.ok) drop(g); else coupFail(g); }
  { const z = sen(g), x = pres(g).me ? (h.demote && z && canDemote(g) && guarded(g, z) < h.demote ? order(heirs(g), (y) => y.rel[pres(g).i])[0] : null) : demoteWant(g); if (x) demote(g, x); }
  const quit = h.quit === g.k && !!me?.role && me.role !== 'pres'; let c = quit ? me! : nominate(g);
  if (c) { if (!fireVotes(g, c, chance(0.5)).ok && !quit) { g.S -= 8; c = second(g, c) ?? c; } fire(g, c); }
  if (g.k < 11) rehire(g, beg); keep(g);
}
/** 仕事の後から月の終わりまでを、画面なしで済ませる */
export function autoEnd(g: CompG, h: CompAuto = {}, beg = g.beg ?? 0): void { g.h = h; favour(g, h.f ?? 0); vowed(g); autoWord(g, h); guard(g); pay(g); settle(g); g.h = undefined; if (g.k < 11) { npcVows(g); const me = hero(g); if (me?.role && h.vow != null) vow(g, me, h.vow); } if (isQ(g)) { if (canBud(g)) giveBud(g, bestDep(g)); autoBoard(g, h, beg); } }
/** 1か月を、画面なしで進める。h＝主人公の代わりの動き方 */
export function auto(g: CompG, h: CompAuto = {}): void {
  const me = hero(g); begin(g); const p = pres(g), s = sen(g);
  for (const x of on(g)) if (dep(x)) { if (x.me) work(g, x, cl(gs(h.a ?? 0.64, 0.08), 0.1, 0.95)); else npcWork(g, x); }
  invest(g, p.me ? gs(h.inv ?? 0.1, 0.25) : npcRet(g, p));
  npcSteal(g); if (me?.role && h.take && !(sealed(g) && me !== p)) { const d = me === p ? 'safe' : pick(DEP); take(g, me, honey(g, me) * h.take * (0.7 + rnd() * 0.6), d); for (const y of on(g)) if (!y.me && chance((d === 'safe' ? P.eye * 0.3 : dep(y) === d ? P.eye : P.eye * 0.25) * (0.35 + 0.65 * Math.min(1, h.take)))) see(g, y, me, d); }
  if (p.me) { scatter(g, (h.scat ?? 0) * (0.7 + rnd() * 0.6)); if (h.hunt && s) g.W -= h.hunt; } else npcScatter(g);
  if (me?.role && me !== p && h.plot && g.k % 3 < 2 && chance(h.plot)) { const t = chance(0.3) ? 'pact' : 'steal'; if (addEv(g, p.i, t) && !(h.wise && g.ally && t !== 'pact') && s && !s.me) toSen(g, g.ev.length - 1, me); }
  for (let i = 0; i < 2; i++) { const x = pick(on(g)), n = ri((6 + rnd() * 7) * sea(g)); if (x !== p) { x.gold += n; g.leak += n; } }
  if (p.me) {
    const { Q, rest } = queue(g), pv: CompAns[] = [], us: CompTopic[] = []; waited(g, rest);
    Q.forEach((x, i) => { const t = topic(g, x, us); us.push(t); const L = order(ans3(t), (k) => SC[k](x) + rnd() * 0.5), k = L[chance(h.court ?? 0.6) ? 0 : L.length - 1]; hear(g, x, k, pv, Q.slice(i + 1), Q.find((z) => z !== x)); pv.push(k); });
  }
  if (g.k % 3 === 0 || !dog(g)) { const C = wants(g); if (me?.role && me !== p && me.role !== 'sen' && (h.dog ?? (h.f ?? 0) >= 5)) C.push(me); setDog(g, pickDog(g, C)); }
  autoEnd(g, h); g.k++;
}
