/**
 * インサイトの相談の始まり（2026-12-06 本人の案）：答えに取りかかった時・新しいヒントが出た時、いきなり候補を出し合うのではなく、
 * ヒントから考えられることをみんなで話すところから、のろのろと始める。
 * 何を言うかは、その人の推理の強さ（sharp 0〜1）しだい。弱い人はヒントに合わない的外れなことを言い、強い人は正解に近いこと
 * （正解そのものもある。正解とは発表されない）を言う。少し経つと、それぞれが候補を出し始める（ここから先は cinAi の手）。
 *
 * 画面（ui/games/cinhall.ts）が、ここで作った台詞を間を空けて相談のチャットに流し、その間は NPC の手（提案・賛成）を止める。
 * 台詞の文は ui.json の cin.br.*（口調の型 @polite など、npc/speech.ts の tn）。
 */
import { clueFits, type CinCandData } from '../matches/cin';

export interface BrainIn {
  /** 答えの文字数 */
  n: number;
  /** チームに見えているヒント（段の順） */
  hints: string[];
  /** 推理の母数（fit はチームのヒントでの当てはまり） */
  cands: CinCandData[];
  stage: number;
  /** お題の名前（無ければ空） */
  topic: string;
  /** 何の始まりか：答えに取りかかった（lane）・新しいヒント（hint） */
  fresh: 'lane' | 'hint';
}
export interface BrainSpeaker { id: string; sharp: number }
export interface BrainLine { who: string; key: string; vars: Record<string, string | number>; kind: string }
/** 強い人が口にした「それっぽい」答え（後で「さっき〇〇が言ってた」と拾う） */
export interface BrainOut { lines: BrainLine[]; near: { who: string; text: string } | null }

const h32 = (s: string) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; return x; };
const pick = <T>(xs: T[], seed: string): T | undefined => (xs.length ? xs[h32(seed) % xs.length] : undefined);
const len = (t: string) => [...t].length;
/** ヒントの文を「」で囲む（「ペ」から始まる、のように中に「」がある時はそのまま） */
export const hintQ = (hint: string) => `「${nestQ(hint)}」`;
/** 台詞の「」の中に入れるヒント。中の「ご」などは二重かぎに（「3文字目は『ご』」。「「ー」で終わる」と並べない） */
export function nestQ(hint: string): string { return hint.replace(/「/g, '『').replace(/」/g, '』'); }

/** 推理の強さの段：弱い（的外れ）・ふつう・強い（正解に近い） */
export const brainTier = (sharp: number): 'weak' | 'mid' | 'strong' => (sharp < 0.4 ? 'weak' : sharp >= 0.7 ? 'strong' : 'mid');

export function brainstorm(inp: BrainIn, speakers: BrainSpeaker[], seed: string): BrainOut {
  const sp = speakers.filter((x) => !!x.id);
  if (!sp.length || !inp.hints.length) return { lines: [], near: null };
  const latest = inp.hints[inp.hints.length - 1];
  const fitsAll = (c: CinCandData) => inp.hints.every((h) => clueFits(c.t, c.tags, h));
  const fitsLatest = inp.cands.filter((c) => clueFits(c.t, c.tags, latest));
  const good = inp.cands.filter((c) => fitsAll(c) && len(c.t) === inp.n);
  const si = Math.max(0, Math.min(2, inp.stage - 1));
  const top = [...good].sort((a, b) => (b.fit[si] ?? 0) - (a.fit[si] ?? 0) || h32(`${seed}:${a.t}`) - h32(`${seed}:${b.t}`))[0];
  // 連想（ヒントに合う物。文字数は問わない）・文字数で外れる物・的外れ（最新のヒントに合わない物）・新しいヒントで消える物
  const assoc = fitsLatest.filter((c) => c !== top);
  const longShort = inp.cands.filter((c) => fitsAll(c) && len(c.t) !== inp.n);
  const off = inp.cands.filter((c) => !clueFits(c.t, c.tags, latest));
  const gone = inp.hints.length > 1 ? inp.cands.filter((c) => len(c.t) === inp.n && inp.hints.slice(0, -1).every((h) => clueFits(c.t, c.tags, h)) && !clueFits(c.t, c.tags, latest)) : [];
  const order = [...sp].sort((a, b) => h32(`${seed}:o:${a.id}`) - h32(`${seed}:o:${b.id}`));
  const bySharp = [...sp].sort((a, b) => b.sharp - a.sharp);
  const strongest = bySharp[0];
  const weakest = bySharp[bySharp.length - 1];
  const base = { hq: hintQ(latest), n: inp.n, topic: inp.topic };
  const lines: BrainLine[] = [];
  const say = (who: string, key: string, kind: string, vars: Record<string, string | number> = {}) => lines.push({ who, key, kind, vars: { ...base, ...vars } });
  let near: BrainOut['near'] = null;
  const other = (not: string[], seedK: string) => pick(order.filter((x) => !not.includes(x.id)), `${seed}:${seedK}`) ?? order.find((x) => !not.includes(x.id)) ?? order[0];

  // 1 人目：何の話かを口にする
  const a = order[0];
  if (inp.fresh === 'hint') say(a.id, 'cin.br.newHint', 'open');
  else say(a.id, inp.topic ? 'cin.br.open' : 'cin.br.openNoTopic', 'open');

  // 2 人目：連想。弱い人は的外れ、ふつう以上はヒントに合う物を並べる
  const b = other([a.id], 'b');
  const bt = brainTier(b.sharp);
  if (inp.fresh === 'hint' && gone.length && bt !== 'weak') {
    const x = pick(gone, `${seed}:gone`)!;
    say(b.id, 'cin.br.elim', 'elim', { x: x.t });
  } else if (bt === 'weak') {
    const x = pick(off, `${seed}:off`) ?? pick(longShort, `${seed}:ls`);
    if (x) {
      say(b.id, 'cin.br.off', 'off', { x: x.t });
      // 気づいた人が指摘し、言った本人は素直に引くか、粘る
      const c = bySharp.find((y) => y.id !== b.id && y.sharp > b.sharp + 0.1);
      if (c) {
        const wrongLen = len(x.t) !== inp.n && clueFits(x.t, x.tags, latest);
        say(c.id, wrongLen ? 'cin.br.offLen' : 'cin.br.offNo', 'offNo', { x: x.t, m: len(x.t) });
        say(b.id, h32(`${seed}:stub`) % 3 === 0 ? 'cin.br.offStub' : 'cin.br.offOk', 'offRe', { x: x.t });
      }
    } else say(b.id, 'cin.br.lost', 'lost');
  } else {
    const ex = assoc.filter((c) => c.t !== top?.t);
    const e1 = pick(ex, `${seed}:e1`);
    const e2 = pick(ex.filter((c) => c !== e1), `${seed}:e2`);
    if (e1 && e2) say(b.id, 'cin.br.cat', 'cat', { a: e1.t, b: e2.t });
    else if (e1) say(b.id, 'cin.br.cat1', 'cat', { a: e1.t });
    else say(b.id, 'cin.br.lost', 'lost');
  }

  // 3 人目：文字数から絞る（ふつう以上）。弱い人は分からないと言う
  if (inp.fresh === 'lane' && sp.length >= 2) {
    const c = other([a.id, b.id], 'c');
    if (brainTier(c.sharp) !== 'weak' && longShort.length) say(c.id, 'cin.br.len', 'len', { a: pick(longShort, `${seed}:len`)!.t, m: inp.n });
    else if (brainTier(c.sharp) === 'weak') say(c.id, h32(`${seed}:wk`) % 2 ? 'cin.br.weakAsk' : 'cin.br.lost', 'lost');
  }

  // いちばん推理の強い人：正解に近いこと（強い人は 1 つに絞る。ふつうは 2 つ並べる。弱い人しかいなければ迷う）
  // 直前に話した人が続けて話さないように：いちばん強い人が直前の人なら、次に強い人（ふつう以上）に回す
  const lastWho = lines[lines.length - 1]?.who;
  const sec = bySharp.find((y) => y.id !== lastWho && brainTier(y.sharp) !== 'weak');
  // （強い人の「それっぽい」は直前の指摘からの続きなので、同じ人でもそのまま）
  const speaker = strongest.id === lastWho && sec && brainTier(strongest.sharp) !== 'strong' ? sec : strongest;
  const st = brainTier(speaker.sharp);
  if (top && st === 'strong') {
    say(speaker.id, 'cin.br.near', 'near', { x: top.t });
    near = { who: speaker.id, text: top.t };
    const r = bySharp.find((y) => y.id !== speaker.id);
    if (r) say(r.id, brainTier(r.sharp) === 'weak' ? 'cin.br.nearWow' : h32(`${seed}:nr`) % 2 ? 'cin.br.nearRe' : 'cin.br.nearWait', 'nearRe', { x: top.t });
  } else if (top && st === 'mid') {
    const alt = good.filter((c) => c !== top);
    const second = pick(alt, `${seed}:2nd`);
    if (second) say(speaker.id, 'cin.br.lean', 'lean', { a: top.t, b: second.t });
    else { say(speaker.id, 'cin.br.near', 'near', { x: top.t }); near = { who: speaker.id, text: top.t }; }
  } else if (weakest.id !== a.id) say(weakest.id, 'cin.br.lost', 'lost');
  // 同じ人の連続と、同じ台詞を 2 回続けない
  return { lines: lines.filter((l, i) => !(i > 0 && lines[i - 1].key === l.key && lines[i - 1].who === l.who)), near };
}
