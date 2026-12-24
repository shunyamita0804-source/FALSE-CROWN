/**
 * インサイトの「チームの議論」（2026-12-04 本人「指摘のみで終わらずそれについてチームが議論し始める。10 億円がかかっているのに、そんなことしてたら怒る。ただ打開策もしっかりある」）。
 *
 * 問い詰め（core/cin_grill.ts）の答えが怪しい・やましい時、ほかの仲間が口を出し、チームのチャットで議論になる。
 * - 仲間の立場：追及（信用が低い・支配欲・欲が強い・点で負けている）／かばう（好意と信用が高い）／取り決めを言い出す（論理・主導性）／黙る。
 * - 熱（heat）：追及の重み − かばう重み。端末を何度も見られている・前にも約束を破った・締切が近い・点で負けていると上がる。
 * - 打開策（聞かれた人が選ぶ。主人公は選択肢、NPC は性格）：聞いた事をここで全部出す／取り決めに乗る／チームのためだったと言う（裏付けがあれば通りやすい）／
 *   相手にも怪しい所を突き返す／謝る／突っぱねる。どれが通るかは熱・信用・裏付けしだいで、通れば関係が戻り、外せば疑いが残る（票と報告の信じ方に効く）。
 * 描画から独立（tests/cin_debate.test.ts）。台詞は locales/ja/chat.json の cin.deb.*（口調の型つき）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { cinGuilt, type CinSight, type CinState } from '../matches/cin';
import { adjustRel, rel, shortName } from './state';
import type { GameState } from './types';
import type { GrillOutcome } from './cin_grill';

export type Stance = 'angry' | 'defend' | 'rule' | 'quiet';
export type DebateOut = 'share' | 'rule' | 'justify' | 'counter' | 'sorry' | 'firm' | 'silly';
export interface DebateLine { who: CharId; key: string; vars?: Record<string, string | number> }
export interface Debate {
  asker: CharId;
  target: CharId;
  /** 0〜100 くらい。高いほど荒れている */
  heat: number;
  /** 口を出した順の台詞 */
  lines: DebateLine[];
  stances: Partial<Record<CharId, Stance>>;
  /** 聞かれた人が選べる打開策 */
  outs: DebateOut[];
  /** ここで出せる、聞いた事（ほかのチームから受け取ったヒント・答え） */
  info: { from: CharId; text: string; kind: 'clue' | 'tip' }[];
  /** 突き返せる相手（聞かれた人が見た、仲間の怪しい件） */
  counter: CinSight | null;
}
export interface DebateCtx {
  /** その人がこの問題で端末を使うのを見られた回数 */
  deviceSeen: number;
  /** 前にも同じ取り決めを破った */
  broke: boolean;
  /** 残り時間（ミリ秒）と、チームが点で負けている */
  left: number;
  behind: boolean;
  /** 件の種類（grill の info） */
  kind: string;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const hashN = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
export const droll = (x: string) => (hashN(x) % 1000) / 1000;
/** 言い方の候補（.0〜.n-1）から、人と場面で決まった 1 つ */
const vk = (base: string, n: number, salt: string) => `${base}.${hashN(salt) % n}`;
const ps = (id: CharId) => {
  const p = id === 'hero' ? undefined : NPC_BY_ID[id as NpcId]?.personality;
  return { dominance: p?.dominance ?? 50, greed: p?.greed ?? 50, initiative: p?.initiative ?? 50, honesty: p?.honesty ?? 50, scheming: p?.scheming ?? 50, loyalty: p?.loyalty ?? 50, morality: p?.morality ?? 50 };
};
const logicOf = (id: CharId) => (id === 'hero' ? 5 : NPC_BY_ID[id as NpcId]?.stats.logic ?? 5);

/** 議論になるか（答えが怪しい・やましさを認めた・何度も見られている時） */
export function sparks(o: GrillOutcome, c: DebateCtx): boolean {
  if (o.reply === 'explain' && o.react === 'accept' && c.deviceSeen < 2 && !c.broke) return false;
  if (o.reply === 'admit' && (o.guilt.what === 'tip' || o.guilt.what === 'gift' || o.guilt.what === 'xhint')) return c.deviceSeen >= 2 || c.broke;
  return o.react === 'doubt' || o.react === 'drop' || o.reply === 'offended' || (o.reply === 'admit' && o.guilt.guilty) || c.deviceSeen >= 2 || c.broke;
}

/** 仲間 1 人の立場 */
export function stanceOf(s: GameState, m: CharId, target: CharId, c: DebateCtx, seed: string): Stance {
  const p = ps(m);
  const r = rel(s, m, target);
  const angry = (50 - r.trust) / 40 + r.wary / 40 + (p.dominance - 50) / 60 + (p.greed - 50) / 80 + (c.behind ? 0.3 : 0) + (c.left < 40_000 ? 0.25 : 0) + c.deviceSeen * 0.25 + (c.broke ? 0.6 : 0) - r.like / 120;
  const defend = r.like / 45 + (r.trust - 50) / 50 - r.wary / 60 + (p.loyalty - 50) / 120;
  const rule = (logicOf(m) - 5) / 4 + (p.initiative - 50) / 80;
  const k = droll(`${seed}:${m}`) * 0.5;
  const best = Math.max(angry + k, defend + (0.5 - k), rule + 0.1);
  if (best < 0.35) return 'quiet';
  if (best === angry + k) return 'angry';
  if (best === defend + (0.5 - k)) return 'defend';
  return 'rule';
}

/** 聞いた事（この問題で、ほかのチームの人から受け取ったヒント・答え） */
export function heardInfo(S: CinState, who: CharId): Debate['info'] {
  const out: Debate['info'] = [];
  for (const x of S.xhints ?? []) if (x.q === S.qi && x.to === who && S.team[x.from] !== S.team[who]) out.push({ from: x.from, text: x.text, kind: 'clue' });
  for (const x of S.tips) if (x.q === S.qi && x.to === who && S.team[x.from] !== S.team[who]) out.push({ from: x.from, text: x.text, kind: 'tip' });
  return out;
}

/** 議論の始まり：誰が何と言うか（聞いた人は問い詰めの時に言ったので、ほかの仲間から） */
export function planDebate(s: GameState, S: CinState, members: CharId[], asker: CharId, target: CharId, o: GrillOutcome, c: DebateCtx, seed: string): Debate {
  const others = members.filter((m) => m !== asker && m !== target && m !== 'hero');
  const stances: Debate['stances'] = { [asker]: 'angry' };
  let heat = 25 + c.deviceSeen * 12 + (c.broke ? 25 : 0) + (o.reply === 'offended' ? 12 : 0) + (o.reply === 'deflect' ? 8 : 0) + (o.reply === 'admit' && (o.guilt.what === 'gave' || o.guilt.what === 'lie') ? 20 : 0) + (c.behind ? 8 : 0) + (c.left < 40_000 ? 8 : 0);
  const lines: DebateLine[] = [];
  const v = { name: target, n: c.deviceSeen };
  // 聞いた人がもう一押し（10 億かかっている）
  lines.push({ who: asker, key: vk(c.broke ? 'cin.deb.broke' : c.deviceSeen >= 2 ? 'cin.deb.many' : 'cin.deb.stakes', 3, `${seed}:${asker}`), vars: v });
  // 1 問目の第 1 ラウンドには「前の段階」が無いので、前の事に触れる言い方（.0）を使わない
  const first = S.qi === 0 && S.stage === 1;
  const order = [...others].sort((a, b) => droll(`${seed}:o:${a}`) - droll(`${seed}:o:${b}`));
  for (const m of order) {
    const st = stanceOf(s, m, target, c, seed);
    stances[m] = st;
    // その人の案にもう賛成している人は、「〇〇の案には乗れない」と言わない（賛成した直後に言っていた）
    const backs = S.teams.some((x) => x.cands.some((y) => !y.out && y.by === target && y.support[m] !== undefined));
    if (st === 'angry') { heat += 14; if (!backs) lines.push({ who: m, key: first ? 'cin.deb.pile.1' : vk('cin.deb.pile', 3, `${seed}:${m}`), vars: v }); }
    else if (st === 'defend') { heat -= 12; lines.push({ who: m, key: vk('cin.deb.defend', 3, `${seed}:${m}`), vars: v }); }
    else if (st === 'rule') { heat -= 4; lines.push({ who: m, key: vk('cin.deb.rule', 2, `${seed}:${m}`), vars: v }); }
  }
  // 主人公は口を出していない（主人公が聞かれた人でなければ、あとで選ぶ）
  const info = heardInfo(S, target);
  const counter = (S.sights ?? []).find((x) => x.q === S.qi && x.by.includes(target) && x.who !== target && members.includes(x.who)) ?? null;
  const outs: DebateOut[] = [];
  if (info.length) outs.push('share');
  if (Object.values(stances).includes('rule') || heat >= 40) outs.push('rule');
  outs.push('justify');
  if (counter) outs.push('counter');
  outs.push('sorry', 'firm');
  return { asker, target, heat: clamp(heat, 0, 100), lines, stances, outs, info, counter };
}

/** NPC が聞かれた人の時の打開策（性格しだい） */
export function npcOut(d: Debate, target: CharId, seed: string): DebateOut {
  const p = ps(target);
  const w: [DebateOut, number][] = d.outs.map((o) => [o, ({
    share: 0.6 + p.honesty / 100 + (d.heat >= 50 ? 0.3 : 0),
    rule: 0.3 + p.loyalty / 150,
    justify: 0.35 + p.scheming / 150,
    counter: 0.2 + p.scheming / 120 + p.dominance / 200,
    sorry: 0.2 + p.morality / 150 - p.dominance / 200,
    firm: 0.05 + (p.dominance - 50) / 80,
  } as Record<DebateOut, number>)[o]]);
  const tot = w.reduce((a, [, x]) => a + Math.max(0, x), 0);
  let k = droll(`${seed}:out`) * tot;
  for (const [o, x] of w) { k -= Math.max(0, x); if (k <= 0) return o; }
  return 'justify';
}

export interface DebateEnd {
  /** 通ったか（熱が下がって収まった） */
  ok: boolean;
  /** 聞かれた人の台詞と、仲間の受け止め */
  lines: DebateLine[];
  /** その後の熱 */
  heat: number;
  /** 取り決めができた（端末で聞いた事は全部ここで出す） */
  rule: boolean;
  /** 突き返した相手（次はその人が答える番） */
  turned?: CharId;
}

/**
 * 打開策の結果。関係も動かす（収まれば戻り、外せば疑いが残る）。
 * 主人公が仲間の議論に加わった時（hero：'press' 追及・'cover' かばう・'watch' 黙る）は、その分も熱と関係に入れる
 */
export function resolveOut(s: GameState, S: CinState, members: CharId[], d: Debate, out: DebateOut, seed: string, hero: 'press' | 'cover' | 'watch' = 'watch'): DebateEnd {
  const t = d.target;
  const p = ps(t);
  const others = members.filter((m) => m !== t);
  const lines: DebateLine[] = [];
  let heat = d.heat + (hero === 'press' ? 12 : hero === 'cover' ? -15 : 0);
  if (hero === 'cover') adjustRel(s, t, 'hero', { like: 6, trust: 5 });
  if (hero === 'press') adjustRel(s, t, 'hero', { like: -4, wary: 3 });
  const trustAvg = others.reduce((a, m) => a + (m === 'hero' ? 50 : rel(s, m, t).trust), 0) / Math.max(1, others.length);
  const guilt = cinGuilt(S, { id: 0, q: S.qi, stage: S.stage, by: [], who: t, with: null, kind: d.counter?.kind ?? 'device' } as CinSight);
  const r = droll(`${seed}:res:${out}`);
  let ok = false;
  let rule = false;
  let turned: CharId | undefined;
  const v = { name: t };
  switch (out) {
    case 'share': {
      // 聞いた事を全部出す：中身があればチームの得になり、空気が変わる
      const x = d.info;
      for (const i of x.slice(0, 2)) lines.push({ who: t, key: i.kind === 'clue' ? 'cin.deb.out.shareClue' : 'cin.deb.out.shareTip', vars: { from: i.from, team: S.team[i.from] ?? '', text: i.text } });
      heat -= 30 + x.length * 10;
      ok = heat < 45 || r < 0.75;
      break;
    }
    case 'rule':
      lines.push({ who: t, key: 'cin.deb.out.rule', vars: v });
      heat -= 22;
      rule = true;
      ok = heat < 55 || r < 0.6;
      break;
    case 'justify': {
      const backed = d.info.length > 0 || !guilt.guilty;
      lines.push({ who: t, key: 'cin.deb.out.justify', vars: v });
      heat -= (backed ? 18 : 6) + (trustAvg - 50) / 3 + (p.dominance - 50) / 10;
      ok = heat < 40 && (backed || r < 0.45);
      break;
    }
    case 'counter':
      if (d.counter) {
        turned = d.counter.who;
        lines.push({ who: t, key: 'cin.deb.out.counter', vars: { name: d.counter.who, team: d.counter.with ? S.team[d.counter.with] ?? '' : '' } });
        heat -= 10;
        ok = r < 0.55;
        adjustRel(s, d.counter.who, t, { like: -4, wary: 3 });
      }
      break;
    case 'sorry':
      lines.push({ who: t, key: 'cin.deb.out.sorry', vars: v });
      heat -= 20 + p.morality / 10;
      ok = heat < 50;
      rule = true;
      break;
    case 'silly': {
      // しりとりを白状：仲のいい人が多いと笑いで収まり、そうでなければ「10 億かかってるのに」と怒られる。どちらでも、相談中はやめる取り決めになる
      lines.push({ who: t, key: 'cin.deb.out.silly', vars: { ...v, emily: shortName(s, 'npc_09_asahina') } });
      const likeAvg = others.reduce((a, m) => a + (m === 'hero' ? 0 : rel(s, m, t).like), 0) / Math.max(1, others.length);
      const laugh = likeAvg + (r - 0.5) * 40 > 10 && d.heat < 70;
      const em = others.find((m) => m === 'npc_09_asahina');
      if (em) lines.push({ who: em, key: 'cin.deb.end.sillyEmily', vars: v });
      const by = (others.find((m) => m !== em && m !== 'hero') ?? d.asker) as CharId;
      if (by !== 'hero') lines.push({ who: by, key: laugh ? 'cin.deb.end.sillyLaugh' : 'cin.deb.end.sillyAngry', vars: v });
      heat -= laugh ? 35 : 12;
      ok = laugh || heat < 45;
      rule = true;
      break;
    }
    case 'firm':
      lines.push({ who: t, key: 'cin.deb.out.firm', vars: v });
      heat += 10 - (p.dominance - 50) / 4;
      ok = heat < 30;
      break;
  }
  heat = clamp(Math.round(heat), 0, 100);
  // 仲間の受け止め：いちばん荒れていた人が締める（収まった・収まらない）
  const closer = (Object.entries(d.stances).find(([m, st]) => st === 'angry' && m !== t && m !== 'hero')?.[0] ?? d.asker) as CharId;
  if (closer !== 'hero' && closer !== t && out !== 'silly') lines.push({ who: closer, key: ok ? (rule ? 'cin.deb.end.rule' : out === 'share' ? 'cin.deb.end.share' : 'cin.deb.end.ok') : out === 'firm' ? 'cin.deb.end.firm' : 'cin.deb.end.ng', vars: v });
  for (const m of others) {
    if (m === 'hero' || !s.actors[m]) continue;
    if (ok) adjustRel(s, m, t, { trust: out === 'share' ? 4 : 1, wary: -2 });
    else adjustRel(s, m, t, { trust: -3, wary: 4 });
    if (out === 'firm') adjustRel(s, m, t, { like: -2 });
  }
  return { ok, lines, heat, rule, ...(turned ? { turned } : {}) };
}
