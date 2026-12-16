/**
 * インサイト：最初の案が出るまでの相談のつぶやき（2026-12-16 本人）。
 *
 * 個別チャットをやめた分、ヒントは同じチームの仲間の話から拾えるようにする。連想の話（core/cin_brain.ts）が終わってから、
 * その答えで最初の案が出るまでの間に、「お題だけだと範囲が広いよね」「ん〜〇〇かなあ」のような、答えではない「これかな」をぽつぽつ言う。
 * 推理の強い人ほどヒントに合う言葉を言い（主人公にとってのヒントになる）、弱い人は的外れなことも言う。
 * NPC の手（提案・賛成）には一切関わらない（答えまでの進み具合は今のまま。本人「ちょうどいい」）。
 * 台詞の文は ui.json の cin.mm.*（口調の型）と npc_lines.json の人ごとの族。
 */
import { clueFits, type CinCandData } from '../matches/cin';
import { brainTier, hintQ, type BrainLine, type BrainSpeaker } from './cin_brain';

export interface MurmurIn {
  /** 答えの文字数 */
  n: number;
  /** チームに見えているヒント（段の順） */
  hints: string[];
  cands: CinCandData[];
  stage: number;
  /** お題の名前（無ければ空） */
  topic: string;
  /** 何の始まりか：答えに取りかかった（lane）・新しいヒント（hint） */
  fresh: 'lane' | 'hint';
  /** この間にもう言った言葉（同じ言葉を繰り返さない） */
  used: string[];
  /** この間にもう出した種類 */
  kinds: string[];
  /** 主人公が同じ部屋にいる（「何か浮かんだ？」と振る） */
  heroHere: boolean;
}

/** 1 つの間（答え×段）に言う回数の上限 */
export const MURMUR_MAX = 7;

const h32 = (s: string) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; return x; };
const pick = <T>(xs: T[], seed: string): T | undefined => (xs.length ? xs[h32(seed) % xs.length] : undefined);
const len = (t: string) => [...t].length;

/**
 * 次のつぶやき（1〜2 行。問いかけには別の人が返す）。idx はこの間に言った回数。言うことが無ければ空
 */
export function murmur(inp: MurmurIn, speakers: BrainSpeaker[], idx: number, seed: string): BrainLine[] {
  const sp = speakers.filter((x) => !!x.id);
  if (!sp.length || !inp.hints.length || idx >= MURMUR_MAX) return [];
  const latest = inp.hints[inp.hints.length - 1];
  const si = Math.max(0, Math.min(2, inp.stage - 1));
  const fitsAll = (c: CinCandData) => inp.hints.every((x) => clueFits(c.t, c.tags, x));
  const fresh = (c: CinCandData) => !inp.used.includes(c.t);
  const good = inp.cands.filter((c) => fitsAll(c) && len(c.t) === inp.n);
  const ranked = [...good].sort((a, b) => (b.fit[si] ?? 0) - (a.fit[si] ?? 0) || (b.w ?? 1) - (a.w ?? 1) || h32(`${seed}:${a.t}`) - h32(`${seed}:${b.t}`));
  const longShort = inp.cands.filter((c) => fitsAll(c) && len(c.t) !== inp.n);
  const off = inp.cands.filter((c) => !clueFits(c.t, c.tags, latest));
  const base = { hq: hintQ(latest), n: inp.n, topic: inp.topic };
  const out: BrainLine[] = [];
  const say = (who: string, key: string, kind: string, vars: Record<string, string | number> = {}) => out.push({ who, key, kind, vars: { ...base, ...vars } });
  const s0 = `${seed}:${idx}`;
  const order = [...sp].sort((a, b) => h32(`${s0}:o:${a.id}`) - h32(`${s0}:o:${b.id}`));
  const a = order[0];
  const b = order[1] ?? null;
  /** その人が思い浮かべる言葉：強い人は上位から、ふつうは合う物から、弱い人は外れも */
  const wordFor = (who: BrainSpeaker, salt: string): { c: CinCandData; fits: boolean; lenOk: boolean } | null => {
    const tier = brainTier(who.sharp);
    const r = h32(`${s0}:${salt}:r`) % 100;
    const pool = tier === 'strong' ? ranked.slice(0, 3).filter(fresh)
      : tier === 'mid' ? (r < 75 ? good.filter(fresh) : longShort.filter(fresh))
        : r < 45 ? good.filter(fresh) : r < 70 ? longShort.filter(fresh) : off.filter(fresh);
    const c = pick(pool.length ? pool : good.filter(fresh), `${s0}:${salt}:w`);
    return c ? { c, fits: fitsAll(c), lenOk: len(c.t) === inp.n } : null;
  };
  const words = (w: { c: CinCandData }) => inp.used.push(w.c.t);

  // 1 回目：何の話かを言う（お題の広さ・新しいヒント）
  if (idx === 0) {
    if (inp.fresh === 'lane' && inp.topic && inp.stage === 1) {
      say(a.id, `cin.mm.scope.${h32(`${s0}:sc`) % 3}`, 'scope');
      if (b) say(b.id, `cin.mm.scopeRe.${h32(`${s0}:sr`) % 2}`, 'scopeRe');
      return out;
    }
    if (inp.fresh === 'hint') { say(a.id, 'cin.mm.newHint', 'newHint'); return out; }
  }
  const strongest = [...sp].sort((x, y) => y.sharp - x.sharp)[0];
  // 後半：強い人が「なくはない気がしてきた」（一度だけ）、だれかが「そろそろ案を」
  if (idx >= 4 && !inp.kinds.includes('near') && brainTier(strongest.sharp) === 'strong') {
    const top = ranked.find(fresh);
    if (top) { inp.used.push(top.t); say(strongest.id, 'cin.mm.near', 'near', { x: top.t }); return out; }
  }
  if (idx >= 5 && !inp.kinds.includes('soon') && b) {
    say(a.id, 'cin.mm.soon', 'soon');
    say(b.id, 'cin.mm.soonRe', 'soonRe');
    return out;
  }
  // それ以外：重みで選ぶ（同じ種類が続かないように）
  const last = inp.kinds[inp.kinds.length - 1];
  const tagPool = (() => {
    const shown = new Set(inp.hints);
    const cnt = new Map<string, number>();
    for (const c of good) for (const tg of c.tags) if (!shown.has(tg) && !inp.used.includes(`#${tg}`)) cnt.set(tg, (cnt.get(tg) ?? 0) + 1);
    return [...cnt].filter(([, k]) => k >= 2).map(([tg]) => tg);
  })();
  const opts: [string, number][] = [
    ['hmm', 34],
    ['two', good.length >= 2 ? 14 : 0],
    ['ask', b ? 16 : 0],
    ['feel', tagPool.length && brainTier(a.sharp) !== 'weak' ? 10 : 0],
    ['len', longShort.some(fresh) ? 9 : 0],
    ['you', inp.heroHere && !inp.kinds.includes('you') ? 8 : 0],
    ['mask', !inp.kinds.includes('mask') ? 6 : 0],
  ];
  const live = opts.filter(([k, w]) => w > 0 && k !== last);
  let roll = h32(`${s0}:k`) % Math.max(1, live.reduce((x, [, w]) => x + w, 0));
  let kind = live[0]?.[0] ?? 'hmm';
  for (const [k, w] of live) { if (roll < w) { kind = k; break; } roll -= w; }

  if (kind === 'two') {
    const pool = (brainTier(a.sharp) === 'strong' ? ranked.slice(0, 4) : good).filter(fresh);
    const x = pick(pool, `${s0}:2a`);
    const y = pick(pool.filter((c) => c !== x), `${s0}:2b`);
    if (x && y) { inp.used.push(x.t, y.t); say(a.id, `cin.mm.two.${h32(`${s0}:2k`) % 2}`, 'two', { a: x.t, b: y.t }); return out; }
    kind = 'hmm';
  }
  if (kind === 'ask' && b) {
    const w = wordFor(a, 'ask');
    if (w) {
      words(w);
      say(a.id, 'cin.mm.ask', 'ask', { x: w.c.t });
      // 返す人は、合っていれば「なくはない」、ヒントに合わなければ指摘（文字数違いは「なくはない」で流す：見落としもある）
      say(b.id, clueFits(w.c.t, w.c.tags, latest) ? 'cin.mm.askYes' : 'cin.mm.askNo', 'askRe', { x: w.c.t });
      return out;
    }
    kind = 'hmm';
  }
  if (kind === 'feel') {
    const tg = pick(tagPool, `${s0}:tg`);
    if (tg) { inp.used.push(`#${tg}`); say(a.id, `cin.mm.feel.${h32(`${s0}:fk`) % 2}`, 'feel', { tag: `「${tg}」` }); return out; }
    kind = 'hmm';
  }
  if (kind === 'len') {
    const c = pick(longShort.filter(fresh), `${s0}:ls`);
    if (c) { inp.used.push(c.t); say(a.id, 'cin.mm.len', 'len', { x: c.t, m: len(c.t) }); return out; }
    kind = 'hmm';
  }
  if (kind === 'you') { say(a.id, 'cin.mm.you', 'you'); return out; }
  if (kind === 'mask') { say(a.id, 'cin.mm.mask', 'mask'); return out; }
  const w = wordFor(a, 'hmm');
  if (!w) {
    // 言える言葉が尽きた：言葉の要らない一言（それも済んでいれば何も言わない）
    if (inp.heroHere && !inp.kinds.includes('you')) say(a.id, 'cin.mm.you', 'you');
    else if (!inp.kinds.includes('mask')) say(a.id, 'cin.mm.mask', 'mask');
    else if (!inp.kinds.includes('soon') && b) { say(a.id, 'cin.mm.soon', 'soon'); say(b.id, 'cin.mm.soonRe', 'soonRe'); }
    return out;
  }
  words(w);
  // 自分で言って、合わないと気づく（弱い人の的外れ）
  if (!clueFits(w.c.t, w.c.tags, latest)) say(a.id, 'cin.mm.hmmNo', 'hmmNo', { x: w.c.t });
  else if (!w.lenOk) say(a.id, 'cin.mm.len', 'len', { x: w.c.t, m: len(w.c.t) });
  else say(a.id, `cin.mm.hmm.${h32(`${s0}:hk`) % 4}`, 'hmm', { x: w.c.t });
  return out;
}
