/**
 * 奈落マッチの「組み決め」（2026-12-11 本人了承の案。docs/pair_draft.md）。
 * 2 人 1 組の奈落マッチ（ツイン・リンク Q03・ナンバー・リレー Q05）の始めに、奈落棟の 4 人で相方を決める。
 * - 根回し：主人公は「組もうと頼む」「誰と組みたいか聞く」を 2 回まで（NPC の返事は嘘のこともある。ui/games/pairdraft.ts）。
 * - 指名：全員が同時に 1 人を指名。両思いの組から決まり、残った 2 人が組になる。誰も両思いでなければ、
 *   指名された数が多い人（同数は今日のクラウン・マッチの順位が上の人）が指名した相手と組む。
 * - NPC の指名：相手の強さの見込み（今日のクラウン・マッチの順位＝公開の情報）と関係（好意・信用・恩義・敵意、主人公は友好度）を
 *   性格の重みで足し、自由時間の「組もう」の約束（協力の約束）と、根回しで「組む」と答えた相手には、約束を守る性格の分だけ上乗せ。
 *   主人公補正なし（主人公にも同じ式）。
 * 試合の決まり自体は変えない。組の決め方だけを差し替える（Q03 は相方を最後まで固定、Q05 は前半と、組替えの所でもう一度）。
 * 4 人の時だけ（3 人・2 人の奈落マッチは今まで通り）。練習卓・古いセーブ（opts.draft が無い）も今まで通り。
 */
import { friendAsRel } from '../core/friendship';
import type { CharId } from '../data/characters';
import type { AiCtx, MatchEngine, StageInfo } from './types';

export const DRAFT = {
  /** 組み決めの時間（ミリ秒） */
  time: 90_000,
  /** 主人公が根回しできる回数 */
  acts: 2,
  /** 「組もう」の約束（自由時間）の上乗せ（約束を守る性格の分だけ効く） */
  pledge: 0.6,
  /** 根回しで「組む」と答えた相手への上乗せ（同上） */
  saidYes: 0.5,
  /** 頼まれたこと自体の上乗せ */
  asked: 0.1,
  /** 判断のぶれ */
  noise: 0.1,
  /** 迷う：いちばんの相手との差がこれ以内 */
  maybe: 0.15,
} as const;

export type DraftAnswer = 'yes' | 'maybe' | 'no';
export interface DraftState {
  /** 何回目の組み決めか（0＝始め、1＝Q05 の組替え） */
  n: number;
  /** 今日のクラウン・マッチの順位から見た強さの見込み（0〜1、1 が上位。公開の情報） */
  hint: Record<string, number>;
  picks: Record<string, CharId | null>;
  /** 根回し：誰が誰に頼んだか（頼んだ人 → 相手） */
  asked: { from: CharId; to: CharId; ans: DraftAnswer }[];
  /** 決まった組と、決まり方 */
  pairs?: [CharId, CharId][];
  mutual?: [CharId, CharId][];
  /** 組めない組（Q05 の組替えでは前半の組。公開） */
  ban?: [CharId, CharId][];
  /** これまでの組み決めの結果（n ごと） */
  past?: { picks: Record<string, CharId | null>; pairs: [CharId, CharId][]; mutual: [CharId, CharId][]; asked?: { from: CharId; to: CharId; ans: DraftAnswer }[] }[];
}
export type DraftMove = { t: 'draftAsk'; to: CharId; ans: DraftAnswer } | { t: 'draftPick'; who: CharId };
export interface DraftView {
  n: number;
  hint: Record<string, number>;
  picked: boolean;
  /** 自分が関わる根回し */
  asked: { from: CharId; to: CharId; ans: DraftAnswer }[];
  /** 組めない組（組替えでは前半の組） */
  ban?: [CharId, CharId][];
  /** 直前の組み決めの結果（公開） */
  last?: { picks: Record<string, CharId | null>; pairs: [CharId, CharId][]; mutual: [CharId, CharId][] };
}

type Drafted = { phase: string; draft?: DraftState & { free?: boolean }; draftPrev?: string; players: CharId[] };

/** 指名から組を作る（順番の決まりは上の説明） */
export function resolveDraft(players: CharId[], picks: Record<string, CharId | null>, hint: Record<string, number>): { pairs: [CharId, CharId][]; mutual: [CharId, CharId][] } {
  const left = new Set(players);
  const pairs: [CharId, CharId][] = [];
  const mutual: [CharId, CharId][] = [];
  for (const a of players) {
    const b = picks[a];
    if (!b || !left.has(a) || !left.has(b) || picks[b] !== a) continue;
    pairs.push([a, b]);
    mutual.push([a, b]);
    left.delete(a);
    left.delete(b);
  }
  if (!mutual.length && left.size === 4) {
    const count = (p: CharId) => players.filter((x) => picks[x] === p).length;
    const first = [...left].sort((a, b) => count(b) - count(a) || (hint[b] ?? 0) - (hint[a] ?? 0) || players.indexOf(a) - players.indexOf(b))[0];
    const b = picks[first] && left.has(picks[first]!) ? picks[first]! : [...left].find((x) => x !== first)!;
    pairs.push([first, b]);
    left.delete(first);
    left.delete(b);
  }
  const rest = [...left];
  for (let i = 0; i + 1 < rest.length; i += 2) pairs.push([rest[i], rest[i + 1]]);
  return { pairs, mutual };
}

type DraftInfo = Pick<DraftState, 'hint' | 'asked' | 'ban'>;
/** a と b が組めるか（組替えでは前半の相方とは組めない） */
export const canPair = (d: Pick<DraftState, 'ban'>, a: CharId, b: CharId): boolean => a !== b && !(d.ban ?? []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** me が指名できる相手 */
export const draftCands = (players: CharId[], d: Pick<DraftState, 'ban'>, me: CharId): CharId[] => players.filter((x) => canPair(d, me, x));

/** 約束を守る性格（0〜1） */
export const keepOf = (ctx: Pick<AiCtx, 'personality'>) => Math.max(0.1, Math.min(1, (ctx.personality.loyalty * 0.6 + ctx.personality.morality * 0.4) / 100));

/** me から見た相方の候補の点（NPC の指名にも、根回しの返事にも使う。主人公補正なし） */
export function draftScore(ctx: AiCtx, cand: CharId, d: DraftInfo, noise = true): number {
  const me = ctx.self;
  const P = ctx.personality;
  const wA = 0.6 + (P.ambition - 50) / 200 + (P.independence - 50) / 250;
  const wR = 0.6 + (P.loyalty - 50) / 200 + (P.followership - 50) / 300;
  const r = ctx.relation(cand);
  let rel = (r.like + r.trust * 0.5 + r.debt * 0.6 - r.hostility) / 100;
  if (cand === 'hero' && ctx.friendship) rel += (friendAsRel(ctx.friendship('hero')) - 40) / 80;
  const keep = keepOf(ctx);
  let v = wA * (d.hint[cand] ?? 0.5) + wR * rel;
  if (ctx.trueAllies?.includes(cand)) v += 2;
  if (ctx.pledged?.includes(cand)) v += DRAFT.pledge * keep;
  if (d.asked.some((x) => x.from === cand && x.to === me)) v += DRAFT.asked;
  if (d.asked.some((x) => x.from === cand && x.to === me && x.ans === 'yes')) v += DRAFT.saidYes * keep;
  if (noise) v += ctx.rng.gauss(0, DRAFT.noise);
  return v;
}

/** 指名（NPC） */
export function draftAi(players: CharId[], d: DraftInfo, ctx: AiCtx): CharId {
  const others = draftCands(players, d, ctx.self);
  return others.map((c) => ({ c, v: draftScore(ctx, c, d) })).sort((a, b) => b.v - a.v)[0].c;
}

/**
 * 根回しで「組もう」と頼まれた時の返事（NPC）。本当にいちばんの相手なら yes、僅差なら maybe、それ以外は no。
 * 嘘：約束を守らない性格の人は、そうでなくても yes と言うことがある（指名の時に分かる）。嘘をつかない相手（アレン・ユリアの主人公）・真同盟には嘘をつかない。
 */
export function draftReply(players: CharId[], d: DraftInfo, ctx: AiCtx, from: CharId): DraftAnswer {
  if (!canPair(d, ctx.self, from)) return 'no';
  const asked = { ...d, asked: [...d.asked, { from, to: ctx.self, ans: 'maybe' as DraftAnswer }] };
  const sc = draftCands(players, d, ctx.self).map((c) => ({ c, v: draftScore(ctx, c, asked, false) })).sort((a, b) => b.v - a.v);
  const top = sc[0];
  const mine = sc.find((x) => x.c === from)!;
  if (top.c === from) return 'yes';
  const honest = ctx.honestTo?.includes(from) || ctx.trueAllies?.includes(from);
  if (!honest && ctx.rng.chance(Math.max(0, (0.55 - keepOf(ctx)) * 1.2))) return 'yes';
  return top.v - mine.v <= DRAFT.maybe ? 'maybe' : 'no';
}

/** 「誰と組みたい？」に本当のことを言うか。言うなら、その相手 */
export function draftTell(players: CharId[], d: DraftInfo, ctx: AiCtx, from: CharId): CharId | null {
  const top = draftCands(players, d, ctx.self).map((c) => ({ c, v: draftScore(ctx, c, d, false) })).sort((a, b) => b.v - a.v)[0].c;
  const r = ctx.relation(from);
  const open = ctx.honestTo?.includes(from) || ctx.trueAllies?.includes(from) || r.trust >= 45 || keepOf(ctx) >= 0.7;
  return open ? top : null;
}

/**
 * 2 人 1 組の試合に組み決めを足す。apply は決まった組を試合の状態に入れる（n＝何回目か）。
 * redraft は、手を出した後に 2 回目の組み決めに入るかを返す（Q05 の組替え）。
 */
export function withDraft<S extends Drafted, M, V>(engine: MatchEngine<S, M, V>, apply: (s: S, pairs: [CharId, CharId][], n: number) => void, redraft?: (s: S) => boolean): MatchEngine<S, M | DraftMove, V & { draft?: DraftView }> {
  const enter = (s: S, n: number) => {
    const d = s.draft!;
    d.past ??= [];
    d.n = n;
    d.picks = Object.fromEntries(s.players.map((p) => [p, null]));
    d.asked = [];
    d.ban = n > 0 ? d.past.flatMap((x) => x.pairs) : undefined;
    delete d.free;
    delete d.pairs;
    delete d.mutual;
    s.draftPrev = s.phase;
    s.phase = 'team';
  };
  const inDraft = (s: S) => s.phase === 'team' && !!s.draft;
  return {
    ...engine,
    init(players, rng, opts) {
      const s = engine.init(players, rng, opts);
      const hint = opts?.draftHint as Record<string, number> | undefined;
      if (opts?.draft && players.length === 4) {
        s.draft = { n: 0, hint: hint ?? {}, picks: {}, asked: [] };
        enter(s, 0);
      }
      return s;
    },
    pending(s) {
      if (inDraft(s)) return s.players.filter((p) => !s.draft!.picks[p]);
      return engine.pending(s);
    },
    stage(s): StageInfo {
      if (inDraft(s)) return { label: s.draft!.n ? '組替えの組み決め' : '組み決め', time: DRAFT.time };
      return engine.stage(s);
    },
    validate(s, p, m) {
      if (inDraft(s)) {
        const x = m as DraftMove;
        if (!x || !s.players.includes(p) || s.draft!.picks[p]) return false;
        if (x.t === 'draftPick') return canPair(s.draft!, p, x.who) && s.players.includes(x.who);
        if (x.t === 'draftAsk') return x.to !== p && s.players.includes(x.to) && ['yes', 'maybe', 'no'].includes(x.ans);
        return false;
      }
      return engine.validate(s, p, m as M);
    },
    defaultMove(s, p) {
      if (inDraft(s)) {
        const d = s.draft!;
        const others = draftCands(s.players, d, p);
        return { t: 'draftPick', who: [...others].sort((a, b) => (d.hint[b] ?? 0) - (d.hint[a] ?? 0))[0] };
      }
      return engine.defaultMove(s, p);
    },
    submit(s, p, m) {
      if (inDraft(s)) {
        const x = m as DraftMove;
        const d = s.draft!;
        if (x.t === 'draftAsk') { d.asked.push({ from: p, to: x.to, ans: x.ans }); return; }
        d.picks[p] = x.who;
        if (s.players.every((q) => d.picks[q])) {
          const { pairs, mutual } = resolveDraft(s.players, d.picks, d.hint);
          d.pairs = pairs;
          d.mutual = mutual;
          d.past!.push({ picks: { ...d.picks }, pairs, mutual, asked: [...d.asked] });
          s.phase = s.draftPrev!;
          delete s.draftPrev;
          apply(s, pairs, d.n);
        }
        return;
      }
      engine.submit(s, p, m as M);
      if (s.draft && redraft?.(s) && s.draft.past!.length < 2) enter(s, 1);
    },
    view(s, p) {
      const base = (inDraft(s) ? engine.view({ ...s, phase: s.draftPrev } as S, p) : engine.view(s, p)) as V & { phase?: string; draft?: DraftView };
      if (!s.draft) return base;
      const d = s.draft;
      const draft: DraftView = {
        n: d.n,
        hint: d.hint,
        picked: p !== 'spectator' && !!d.picks[p],
        asked: d.asked.filter((x) => x.from === p || x.to === p),
        ban: d.ban,
        last: (() => { const l = d.past?.[d.past.length - 1]; return l && { picks: l.picks, pairs: l.pairs, mutual: l.mutual }; })(),
      };
      return { ...base, ...(inDraft(s) ? { phase: 'team' } : {}), draft };
    },
    ai(v, ctx) {
      const vv = v as V & { phase?: string; draft?: DraftView; players?: CharId[] };
      if (vv.phase === 'team' && vv.draft) {
        if (vv.draft.picked) return { t: 'draftPick', who: draftCands(vv.players ?? [], vv.draft, ctx.self)[0] };
        return { t: 'draftPick', who: draftAi(vv.players ?? [], vv.draft, ctx) };
      }
      return engine.ai(v, ctx);
    },
    // 主人公がいる組み決めでは、主人公が指名するまで NPC は指名を出さない（根回しが効くように）。締切で外す
    held(s, p) {
      if (inDraft(s)) return p !== 'hero' && s.players.includes('hero') && !s.draft!.picks.hero && !s.draft!.free;
      return engine.held?.(s, p) ?? false;
    },
    unhold(s) {
      if (inDraft(s)) { s.draft!.free = true; return; }
      engine.unhold?.(s);
    },
    intent(v, ctx) {
      if ((v as { phase?: string }).phase === 'team') return null;
      return engine.intent?.(v, ctx) ?? null;
    },
  } as MatchEngine<S, M | DraftMove, V & { draft?: DraftView }>;
}

/** 奈落マッチを作る時の opts（組み決めを使う。強さの見込みは今日のクラウン・マッチの順位） */
export function draftOpts(mainRanking: CharId[] | undefined, players: CharId[]): Record<string, unknown> {
  const r = mainRanking ?? [];
  const n = Math.max(1, r.length - 1);
  return { draft: true, draftHint: Object.fromEntries(players.map((p) => [p, r.includes(p) ? 1 - r.indexOf(p) / n : 0.5])) };
}
