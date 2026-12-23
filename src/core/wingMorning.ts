/**
 * 奈落棟の朝の団結「そろい札」（2026-12-04 本人の依頼。docs/wing_rivalry.md「朝のそろい札」）。
 *
 * 本人：「DAY2 のクラウン・マッチに入る前の待機時間で、初日の奈落メンバーとのイベントが起きるように。
 * 奈落メンバーの相性が良ければ DAY2 のクラウン・マッチ前から団結が始まる。プレイヤーが奈落に行けば、団結を深めるイベントやゲームが起き、上手くいけば団結できる」
 *
 * - 棟分けの翌朝（8:30 から）、奈落棟の誰かが言い出して、紙きれで遊ぶ。お題 3 つに、全員が「せーの」で同じ答えを書けるか。
 * - 言い出し役は 1 人に決めない（主導性・支配欲・対抗心の強い人。全イベント共通の決まり 2026-12-04）。
 * - そろうかどうかは、人の仲（相性）と人柄で決まる。主人公への補正はない：主人公が「〇〇にしよう」と言った時の引っぱる力は、
 *   NPC の言い出し役と同じ式（その人から見た仲・追従性・自立志向・団結）。
 * - 主人公が生活棟にいる時・共同牢に来なかった時・断った時も、奈落棟の NPC だけで裏で遊ぶ（結果は固定しない）。
 * - そろった数で団結が動き、翌日（その日）のクラウン・マッチの競技の中の関係に効く（core/wing.ts matchRel・matchTrust）。
 *   「生活棟でいちばん手ごわいのは誰？」がそろうと、奈落組はその人を特に警戒する。合図がそろうと、合流タイムに合図を見せ合う。
 * - 数値は画面に出さない（本人の決定 12-02）。
 *
 * 描画から独立。画面は ui/soroe.ts、起き方は app/wingMorning.ts、合流タイムの円陣と警告は app/merge.ts。
 */
import data from '../data/wing_morning.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { CLOCK, clockMinutes } from './clock';
import { Rng } from './rng';
import { adjustRel, aliveIds, aliveNpcs, rel } from './state';
import { lifeFriend } from './life';
import { affOf, prisonNpcs, rivalryOf, WING, wingSlot } from './wing';
import type { GameState } from './types';
import lifeData from '../data/life.json';

type Pers = NonNullable<(typeof NPC_BY_ID)[NpcId]>['personality'];
type Slot = 'host' | 'lean' | 'follow' | 'stick' | 'match' | 'huddle' | 'warn' | 'warnHero';

export const SOROE_DATA = data as unknown as {
  game: {
    title: string; intro: { s: string; t: string }[]; rules: string; join: string; decline: { s: string; t: string }[];
    seeno: string; miss1: string; missMany: string; end: Record<string, string>; toast: { good: string; bad: string };
  };
  prompts: {
    threat: { q: string };
    menu: { q: string; tart: string; fill: string[] };
    sign: { q: string; opts: SoroeOpt[] };
    name: { q: string; opts: SoroeOpt[] };
    word: { q: string; opts: SoroeOpt[] };
  };
  merge: Record<'tightLife' | 'signLife' | 'tightPrison' | 'invite' | 'join' | 'later' | 'joined' | 'splitLife' | 'splitPrison', string>;
  fallback: Record<Slot, string>;
  people: Partial<Record<NpcId, Partial<Record<Slot, string>>>>;
};

/** 調整値（仮。遊んだ感じで直す） */
export const SOROE = {
  /** 始まる時刻（朝の配給のあと） */
  from: CLOCK.breakfast + 30,
  /** これを過ぎても主人公が共同牢に来なければ、NPC だけで済ませる */
  autoAt: CLOCK.prep,
  rounds: 3,
  /** そろった数（0〜3）ごとの団結の動き */
  unity: [-4, 5, 11, 20],
  /** 1 人だけずれた問ごとの団結 */
  near: 2,
  /** 「手ごわい人」がそろった時の対抗心 */
  threatRivalry: 4,
  /** そろった問ごとの、奈落棟の NPC どうしの好意 */
  likePerMatch: 2,
  /** 2 問以上ずれた人へ、ほかの人の好意 */
  oddLike: -3,
  /** 主人公が断った時の団結 */
  declineUnity: -3,
  /** 合流タイムに、主人公が奈落組の輪に入った時の団結 */
  huddleJoin: 3,
  /** 合流タイムの様子：団結がこれ以上でまとまる、これ未満でばらばら */
  tight: 58,
  split: 44,
  /** 合流タイムに生活棟の主人公へ、こっそり知らせに来る人の友好度 */
  warnFriend: 55,
} as const;

export type SoroeKind = 'threat' | 'menu' | 'sign' | 'name' | 'word';
export interface SoroeOpt { id: string; label: string; who?: CharId; act?: string }
export interface SoroePrompt { kind: SoroeKind; q: string; opts: SoroeOpt[] }
export interface SoroeSetup { key: string; day: number; leader: NpcId; npcs: NpcId[]; heroIn: boolean; prompts: SoroePrompt[] }
export interface SoroeTalk { who: CharId; opt: number; kind: 'propose' | 'lean' | 'follow' | 'stick' }
export interface SoroeRound { i: number; prompt: SoroePrompt; talk: SoroeTalk[]; picks: Partial<Record<CharId, number>>; matched: boolean; offs: CharId[]; agreed: number | null }
export interface SoroeResult {
  day: number;
  /** そろった問の数 */
  matched: number;
  leader: NpcId;
  /** 遊んだ人（主人公が加わったなら hero も） */
  members: CharId[];
  heroIn: boolean;
  /** 主人公が誘われて断った */
  declined?: boolean;
  /** そろった「いちばん手ごわい人」 */
  target?: CharId;
  /** そろった合図の id */
  sign?: string;
  /** 2 問以上、一人だけずれた人 */
  odd?: CharId;
}

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const pct = (v: number | undefined) => v ?? 50;
const persOf = (n: NpcId): Pers | undefined => NPC_BY_ID[n]?.personality;
const P = (n: NpcId, k: keyof Pers) => pct(persOf(n)?.[k] as number | undefined) / 100;

// ---------------- 起きる時 ----------------

/** 今朝のそろい札がまだで、起きてよい時か（棟分けの翌朝、8:30 から。奈落棟に NPC が 2 人以上） */
export function soroeDue(s: GameState): boolean {
  const w = s.wing;
  if (!w || s.phase !== 'morning' || s.day !== w.day + 1) return false;
  if (w.soroe?.day === s.day) return false;
  const now = clockMinutes(s);
  if (now < SOROE.from) return false;
  // 点呼などの朝の出来事が先（主人公が共同牢に来ないまま 11:00 を過ぎたら待たない）
  if (now < SOROE.autoAt && wingSlot(s) === 'morning' && !w.slots.includes(`${w.day}:morning`) && prisonNpcs(s).length >= 2) return false;
  return prisonNpcs(s).length >= 2;
}

/** 言い出し役：主導性・支配欲・対抗心の強い人（少しだけ揺らす。1 人に固定しない） */
export function soroeLeader(s: GameState, npcs: readonly NpcId[]): NpcId {
  const rng = Rng.derive(s.seed, `soroeLead:${s.day}`);
  const score = (n: NpcId) => P(n, 'initiative') * 50 + P(n, 'dominance') * 25 + rivalryOf(s, n) * 0.3 + P(n, 'warmth') * 10 + rng.next() * 12;
  const sc = new Map(npcs.map((n) => [n, score(n)]));
  return [...npcs].sort((a, b) => sc.get(b)! - sc.get(a)! || a.localeCompare(b))[0];
}

/** 今朝のそろい札の準備（お題 3 つ。「手ごわい人」は生活棟に 2 人以上いれば必ず最後に出す） */
export function soroeSetup(s: GameState, heroIn: boolean): SoroeSetup {
  const npcs = prisonNpcs(s);
  const leader = soroeLeader(s, npcs);
  const rng = Rng.derive(s.seed, `soroe:${s.day}`);
  const others = rng.shuffle(['menu', 'sign', 'name', 'word'] as SoroeKind[]);
  const threat = threatPrompt(s, npcs);
  const kinds: SoroeKind[] = threat ? [...others.slice(0, SOROE.rounds - 1), 'threat'] : others.slice(0, SOROE.rounds);
  const prompts = kinds.map((k) => (k === 'threat' ? threat! : k === 'menu' ? menuPrompt(s, npcs, rng) : fixedPrompt(k, rng)));
  return { key: `${s.day}`, day: s.day, leader, npcs, heroIn, prompts };
}

function fixedPrompt(k: 'sign' | 'name' | 'word', rng: Rng): SoroePrompt {
  const p = SOROE_DATA.prompts[k];
  return { kind: k, q: p.q, opts: rng.shuffle([...p.opts]) };
}

/** 生活棟でいちばん手ごわいのは誰？（奈落棟の NPC から見た手ごわさの合計で上位 4 人） */
function threatPrompt(s: GameState, npcs: readonly NpcId[]): SoroePrompt | null {
  const life = aliveIds(s).filter((id) => s.actors[id].house !== 'prison');
  if (life.length < 2) return null;
  const sum = (x: CharId) => npcs.reduce((t, n) => t + threatOf(s, n, x), 0);
  const top = life.map((x) => ({ x, v: sum(x) })).sort((a, b) => b.v - a.v || a.x.localeCompare(b.x)).slice(0, 4).map((o) => o.x);
  // 並びは名前順（上から順に強い、と見えないように）
  top.sort((a, b) => a.localeCompare(b));
  return { kind: 'threat', q: SOROE_DATA.prompts.threat.q, opts: top.map((x) => ({ id: x, label: x === 'hero' ? '{player}' : `{short:${x}}`, who: x })) };
}

/** n から見た x の手ごわさ（脅威・警戒・敵意、仲の悪い知り合い） */
function threatOf(s: GameState, n: NpcId, x: CharId): number {
  const r = rel(s, n, x);
  return r.threat * 0.5 + r.wary * 0.3 + r.hostility * 0.8 + Math.max(0, -r.like) * 0.2;
}

type ItemDef = { id: string; name: string };
type PeopleFood = Partial<Record<NpcId, { love?: string[]; like?: string[]; dislike?: string[] }>>;
const ITEMS = (lifeData as unknown as { items: ItemDef[] }).items;
const FOOD = (lifeData as unknown as { people: PeopleFood }).people;

/** 口にできる物だけ（香水・チェスセット・金貨なども好物の表にある。「口にしたいもの」の札に出ていた。2026-12-24 通し点検） */
const EDIBLE = new Set(['beer', 'wine', 'whisky', 'snacks', 'cake', 'pudding', 'chocolate', 'chips', 'dorayaki', 'fruit', 'coffee', 'energy', 'vintage_wine', 'jar_pudding', 'herb_tea', 'choco_box', 'vintage_whisky']);

/** 上に戻れたら最初に口にしたいもの：奈落組の好物 + 前の日の献立の「タルト」（出来事があった時） */
function menuPrompt(s: GameState, npcs: readonly NpcId[], rng: Rng): SoroePrompt {
  const p = SOROE_DATA.prompts.menu;
  const opts: SoroeOpt[] = [];
  if (menuShared(s) !== null) opts.push({ id: 'tart', label: p.tart });
  for (const n of rng.shuffle([...npcs])) {
    for (const id of FOOD[n]?.love ?? []) {
      if (opts.length >= 4 || !EDIBLE.has(id) || opts.some((o) => o.id === id)) continue;
      const it = ITEMS.find((x) => x.id === id);
      if (it) opts.push({ id, label: it.name });
    }
  }
  for (const f of p.fill) if (opts.length < 4 && !opts.some((o) => o.label === f)) opts.push({ id: `fill:${f}`, label: f });
  return { kind: 'menu', q: p.q, opts: rng.shuffle(opts) };
}

/** 前の日の午後、看守が生活棟の献立を読み上げた出来事（wing_menu）があったか。あれば選んだ番号 */
function menuShared(s: GameState): number | null {
  const w = s.wing;
  if (!w) return null;
  const e = w.log.find((x) => x.startsWith(`${w.day}:`) && x.includes(':wing_menu:'));
  if (!e) return null;
  return Number(e.split(':')[3]);
}

// ---------------- 人の考え ----------------

/** n にとって、その答えがどれだけ「自分の答え」か（0〜1） */
export function leanOf(s: GameState, n: NpcId, pr: SoroePrompt, oi: number): number {
  const o = pr.opts[oi];
  if (!o) return 0;
  switch (pr.kind) {
    case 'threat': {
      const vs = pr.opts.map((x) => threatOf(s, n, x.who!));
      const lo = Math.min(...vs), hi = Math.max(...vs);
      return hi - lo < 1 ? 0.5 : (vs[oi] - lo) / (hi - lo);
    }
    case 'menu': {
      const f = FOOD[n];
      if (o.id === 'tart') {
        const sweet = (f?.love ?? []).some((x) => ['cake', 'fruit', 'pudding'].includes(x)) ? 0.35 : (f?.like ?? []).some((x) => ['cake', 'fruit'].includes(x)) ? 0.2 : 0;
        const shared = menuShared(s);
        // 前の日に「タルトは明日、こっちが食べる」と笑い合った（皆の頭に残っている）
        return Math.min(1, 0.3 + sweet + (shared === 0 ? 0.55 : shared !== null ? 0.3 : 0));
      }
      if (f?.love?.includes(o.id)) return 1;
      if (f?.like?.includes(o.id)) return 0.55;
      if (f?.dislike?.includes(o.id)) return 0;
      return 0.3;
    }
    case 'sign': {
      const v: Record<string, number> = {
        tap: P(n, 'rational'), sleeve: (P(n, 'risk') + P(n, 'dominance')) / 2, nod: (P(n, 'warmth') + P(n, 'followership')) / 2, cough: (P(n, 'scheming') + P(n, 'suspicion')) / 2,
      };
      return v[o.id] ?? 0.3;
    }
    case 'name': {
      const v: Record<string, number> = {
        crown: (P(n, 'pride') + P(n, 'ambition')) / 2, bars: P(n, 'warmth') * 0.9, bottom: (P(n, 'rational') + P(n, 'suspicion')) / 2 * 0.85, dawn: (P(n, 'ambition') + P(n, 'initiative')) / 2 * 0.9,
      };
      return v[o.id] ?? 0.3;
    }
    case 'word': {
      const host = Math.max(0, ...aliveIds(s).filter((x) => s.actors[x].house !== 'prison').map((x) => rel(s, n, x).hostility));
      const v: Record<string, number> = {
        allup: P(n, 'warmth'), watch: clamp(rivalryOf(s, n) / 80, 0, 1), usual: P(n, 'rational') * 0.9, payback: (P(n, 'pride') + host / 100) / 2,
      };
      return v[o.id] ?? 0.3;
    }
  }
}

/** n がいちばん書きたい答え（自分の答え。少しだけ揺れる） */
function ownPick(s: GameState, n: NpcId, pr: SoroePrompt, rng: Rng): number {
  let best = 0, bv = -Infinity;
  pr.opts.forEach((_, i) => { const v = leanOf(s, n, pr, i) + rng.gauss(0, 0.08); if (v > bv) { bv = v; best = i; } });
  return best;
}

/**
 * 言い出した人 p が、n をどれだけ引っぱるか（-0.3〜0.9）。主人公も NPC も同じ式：n から見た p との仲、追従性、自立志向、敵意、団結。
 */
export function pullOf(s: GameState, n: NpcId, p: CharId): number {
  const unity = s.wing?.unity ?? WING.unityStart;
  const host = rel(s, n, p).hostility;
  return clamp((affOf(s, n, p) - 25) / 90 + P(n, 'followership') / 3 - P(n, 'independence') / 4 - host / 80 + unity / 250, -0.3, 0.9);
}

/** 話に出た答え（その人の最後の発言）。自分の発言は除く */
function heard(round: SoroeRound, n: CharId): Map<number, number> {
  const last = new Map<CharId, number>();
  for (const t of round.talk) if (t.who !== n) last.set(t.who, t.opt);
  const m = new Map<number, number>();
  for (const o of last.values()) m.set(o, (m.get(o) ?? 0) + 1);
  return m;
}

/** n が書く答え（話の流れを聞いた上で）。自分の答え・話に多く出た答え・言い出した人への信頼・自分の発言 */
export function npcPick(s: GameState, round: SoroeRound, n: NpcId, rng: Rng): number {
  const pr = round.prompt;
  const L = 0.55 + P(n, 'independence') / 2.5 + P(n, 'pride') / 4;
  const C = 0.35 + P(n, 'followership') / 2.5 + P(n, 'warmth') / 4 - P(n, 'independence') / 4;
  const h = heard(round, n);
  const spoke = h.size ? [...h.values()].reduce((a, b) => a + b, 0) : 0;
  const said = [...round.talk].reverse().find((t) => t.who === n)?.opt;
  const proposers = round.talk.filter((t) => t.kind === 'propose' && t.who !== n);
  const noise = 0.16 + (1 - P(n, 'rational')) * 0.1;
  let best = 0, bv = -Infinity;
  pr.opts.forEach((_, i) => {
    let v = L * leanOf(s, n, pr, i) + (spoke ? C * (h.get(i) ?? 0) / spoke : 0);
    for (const t of proposers) if (t.opt === i) v += pullOf(s, n, t.who);
    // 言ったことは守る（素直な人ほど。言ったのと違う答えを書くのは、腹黒い人のほうが平気）
    if (said === i) v += 0.25 + P(n, 'honesty') * 0.4;
    v += rng.gauss(0, noise);
    if (v > bv) { bv = v; best = i; }
  });
  return best;
}

const rngOf = (s: GameState, r: SoroeRound, tag: string) => Rng.derive(s.seed, `soroe:${s.day}:${r.i}:${tag}`);

export function newRound(setup: SoroeSetup, i: number): SoroeRound {
  return { i, prompt: setup.prompts[i], talk: [], picks: {}, matched: false, offs: [], agreed: null };
}

/** 主人公が話す前の流れ：言い出し役が案を出し、話したがる人が 2 人まで続く */
export function openTalk(s: GameState, setup: SoroeSetup, round: SoroeRound): SoroeTalk[] {
  const rng = rngOf(s, round, 'open');
  const out: SoroeTalk[] = [];
  round.talk.push({ who: setup.leader, opt: ownPick(s, setup.leader, round.prompt, rng), kind: 'propose' });
  out.push(round.talk[round.talk.length - 1]);
  const rest = rng.shuffle(setup.npcs.filter((n) => n !== setup.leader));
  let spoke = 0;
  for (const n of rest) {
    if (spoke >= 2) break;
    if (!rng.chance(0.25 + (P(n, 'initiative') + P(n, 'honesty')) / 2 * 0.6)) continue;
    const pick = npcPick(s, round, n, rng);
    const kind: SoroeTalk['kind'] = round.talk.some((t) => t.opt === pick) ? 'follow' : 'lean';
    round.talk.push({ who: n, opt: pick, kind });
    out.push(round.talk[round.talk.length - 1]);
    spoke++;
  }
  return out;
}

/** 主人公の一言：誰かの案に乗る（follow）・自分の案を言う（propose）・黙っている（null） */
export function heroSays(round: SoroeRound, opt: number | null): void {
  if (opt === null) return;
  round.talk.push({ who: 'hero', opt, kind: round.talk.some((t) => t.opt === opt) ? 'follow' : 'propose' });
}

/** 主人公が新しい案を出した時、いちばん心が動いた人（または動かなかった人）の返事 */
export function reactTalk(s: GameState, setup: SoroeSetup, round: SoroeRound): SoroeTalk | null {
  const h = round.talk[round.talk.length - 1];
  if (!h || h.who !== 'hero' || h.kind !== 'propose') return null;
  const rng = rngOf(s, round, 'react');
  // 返事をするのは、主人公にいちばん引っぱられる人か、いちばん引っぱられない人（どちらかを揺らして選ぶ）
  const by = [...setup.npcs].sort((a, b) => pullOf(s, b, 'hero') - pullOf(s, a, 'hero') || a.localeCompare(b));
  const n = rng.chance(0.6) ? by[0] : by[by.length - 1];
  const pick = npcPick(s, round, n, rng);
  const t: SoroeTalk = { who: n, opt: pick, kind: pick === h.opt ? 'follow' : 'stick' };
  round.talk.push(t);
  return t;
}

/** せーの：全員の答え（主人公の答えは画面で選んだもの）。そろったか、ずれた人 */
export function revealRound(s: GameState, setup: SoroeSetup, round: SoroeRound, heroPick: number | null): SoroeRound {
  const rng = rngOf(s, round, 'pick');
  for (const n of setup.npcs) round.picks[n] = npcPick(s, round, n, rng);
  if (heroPick !== null) round.picks.hero = heroPick;
  const ids = Object.keys(round.picks) as CharId[];
  const count = new Map<number, number>();
  for (const id of ids) count.set(round.picks[id]!, (count.get(round.picks[id]!) ?? 0) + 1);
  const [top, n] = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  round.matched = n === ids.length;
  round.agreed = round.matched ? top : null;
  // ずれた人：一番多い答えが 1 つに決まる時だけ（2 対 2 などは全員ずれ）
  const tie = [...count.values()].filter((v) => v === n).length > 1;
  round.offs = round.matched ? [] : tie ? ids : ids.filter((id) => round.picks[id] !== top);
  return round;
}

/** 主人公抜きで最後まで（生活棟にいる・来なかった・断った時） */
export function autoRounds(s: GameState, setup: SoroeSetup): SoroeRound[] {
  return setup.prompts.map((_, i) => {
    const r = newRound(setup, i);
    openTalk(s, setup, r);
    return revealRound(s, setup, r, null);
  });
}

/** 結果を当てる（団結・対抗心・仲・友好度）。数値は画面に出さない */
export function resolveSoroe(s: GameState, setup: SoroeSetup, rounds: SoroeRound[], opt: { heroPlayed: boolean; declined?: boolean }): SoroeResult {
  const w = s.wing!;
  const matched = rounds.filter((r) => r.matched).length;
  const near = rounds.filter((r) => !r.matched && r.offs.length === 1).length;
  const members: CharId[] = opt.heroPlayed ? [...setup.npcs, 'hero'] : [...setup.npcs];
  w.unity = Math.round(clamp(w.unity + SOROE.unity[matched] + near * SOROE.near + (opt.declined ? SOROE.declineUnity : 0)));
  const threat = rounds.find((r) => r.prompt.kind === 'threat');
  const sign = rounds.find((r) => r.prompt.kind === 'sign');
  const target = threat?.matched ? threat.prompt.opts[threat.agreed!].who : undefined;
  if (target) for (const n of setup.npcs) w.rivalry[n] = Math.round(clamp((w.rivalry[n] ?? rivalryOf(s, n)) + SOROE.threatRivalry));
  // 奈落棟の NPC どうしの好意（そろった問の数だけ）
  if (matched) for (const a of setup.npcs) for (const b of setup.npcs) if (a !== b) adjustRel(s, a, b, { like: matched * SOROE.likePerMatch });
  // 2 問以上、一人だけずれた人
  const offCount = new Map<CharId, number>();
  for (const r of rounds) if (r.offs.length === 1) offCount.set(r.offs[0], (offCount.get(r.offs[0]) ?? 0) + 1);
  const odd = [...offCount.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (odd && odd !== 'hero') for (const n of setup.npcs) if (n !== odd) adjustRel(s, n, odd, { like: SOROE.oddLike });
  if (opt.heroPlayed) {
    // 友好度：そろった問ごとに +1（一緒にそろえた人だけ）。主人公が何度も一人だけずれたら、言い出し役が少しがっかり
    for (const n of setup.npcs) {
      const k = rounds.filter((r) => r.matched).length;
      if (k) lifeFriend(s, n, k, `soroe:${s.day}:${n}`);
    }
    if (odd === 'hero') lifeFriend(s, setup.leader, -1, `soroe:${s.day}:odd`);
  }
  if (opt.declined) lifeFriend(s, setup.leader, -1, `soroe:${s.day}:decline`);
  const res: SoroeResult = {
    day: s.day, matched, leader: setup.leader, members, heroIn: setup.heroIn, ...(opt.declined ? { declined: true } : {}),
    ...(target ? { target } : {}), ...(sign?.matched ? { sign: sign.prompt.opts[sign.agreed!].id } : {}), ...(odd ? { odd } : {}),
  };
  w.soroe = res;
  w.log.push(`${s.day}:soroe:${matched}:${opt.heroPlayed ? 'hero' : 'auto'}`);
  return res;
}

/** 主人公抜きで済ませる（生活棟にいる時、8:30 を過ぎたら。奈落棟にいて共同牢に来なかった時は 11:00 で） */
export function autoSoroe(s: GameState, declined = false): SoroeResult {
  const setup = soroeSetup(s, false);
  return resolveSoroe(s, setup, autoRounds(s, setup), { heroPlayed: false, declined });
}

// ---------------- 台詞 ----------------

/** 人ごとの台詞（無い人は共通の文）。{opt} は答え、{target} は手ごわい人 */
export function soroeLine(n: CharId, slot: Slot, vars: { opt?: string; target?: string } = {}): string {
  const t = (n !== 'hero' && SOROE_DATA.people[n as NpcId]?.[slot]) || SOROE_DATA.fallback[slot];
  return t.replace(/\{opt\}/g, vars.opt ?? '').replace(/\{target\}/g, vars.target ?? '');
}

/** 発言の台詞 */
export function talkLine(t: SoroeTalk, pr: SoroePrompt): string {
  const opt = pr.opts[t.opt]?.label ?? '';
  return soroeLine(t.who, t.kind === 'propose' ? 'lean' : t.kind, { opt });
}

// ---------------- 合流タイム ----------------

export type WingMood = 'tight' | 'loose' | 'split';

/**
 * 合流タイムの奈落組の様子（団結しだい）。まとまっていれば奈落棟の扉のそばに集まり、ばらばらなら一人が離れる。
 * 奈落棟の NPC が 2 人以上いる、棟分けの翌日だけ。
 */
export function wingMood(s: GameState): { mood: WingMood; npcs: NpcId[]; leader: NpcId; odd?: NpcId } | null {
  const w = s.wing;
  if (!w || s.day !== w.day + 1) return null;
  const npcs = prisonNpcs(s);
  if (npcs.length < 2) return null;
  const mood: WingMood = w.unity >= SOROE.tight ? 'tight' : w.unity < SOROE.split ? 'split' : 'loose';
  const leader = w.soroe && npcs.includes(w.soroe.leader) ? w.soroe.leader : soroeLeader(s, npcs);
  let odd: NpcId | undefined;
  if (mood === 'split') {
    const so = w.soroe?.odd;
    if (so && so !== 'hero' && npcs.includes(so as NpcId)) odd = so as NpcId;
    else {
      const avg = (n: NpcId) => npcs.filter((m) => m !== n).reduce((t, m) => t + affOf(s, n, m) + affOf(s, m, n), 0);
      odd = [...npcs].sort((a, b) => avg(a) - avg(b) || a.localeCompare(b))[0];
    }
  }
  return { mood, npcs, leader, ...(odd ? { odd } : {}) };
}

/**
 * 合流タイムに、奈落組の様子を生活棟の主人公へこっそり知らせに来る人（友好度 55 以上、または真同盟）。
 * 奈落組が「いちばん手ごわい」とそろえた相手がいる時だけ。主人公が奈落棟なら無し。
 */
export function wingWarner(s: GameState, friendOf: (n: NpcId) => number): { npc: NpcId; target: CharId } | null {
  const w = s.wing;
  if (!w || s.day !== w.day + 1 || s.actors.hero.house === 'prison') return null;
  const tg = w.soroe?.day === s.day ? w.soroe.target : undefined;
  if (!tg || !s.actors[tg]?.alive) return null;
  const m = wingMood(s);
  if (!m || m.mood === 'split') return null;
  const c = m.npcs.filter((n) => friendOf(n) >= SOROE.warnFriend && n !== tg).sort((a, b) => friendOf(b) - friendOf(a) || a.localeCompare(b));
  return c[0] ? { npc: c[0], target: tg } : null;
}

/** 合流タイム：主人公（奈落棟）が奈落組の輪に入った */
export function joinHuddle(s: GameState, npcs: readonly NpcId[]): void {
  const w = s.wing;
  if (!w) return;
  w.unity = Math.round(clamp(w.unity + SOROE.huddleJoin));
  for (const n of npcs) lifeFriend(s, n, 1, `huddle:${s.day}:${n}`);
}

/** 奈落棟の NPC（生存） */
export const prisonMates = (s: GameState): NpcId[] => aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');
