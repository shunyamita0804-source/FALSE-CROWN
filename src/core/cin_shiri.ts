/**
 * エミリーとのしりとり（個別チャット。2026-12-04 本人「エミリーとかだと信頼度が高くなると個別チャットでしりとりを始める。2回目・3回目のお題の時に、
 * さてさて、さっきの続きやりますかぁ！みたいな。定型文みたいな返しは表面的でおもしろくないから、リアルなやりとりに」）。
 *
 * - 言葉は src/data/shiri_words.json（scripts/locale/shiri.py）。主人公は 3 つから選ぶ（「る」「ぬ」などで終わる攻めの言葉、わざと「ん」で負ける言葉もある）。
 * - エミリーは、攻められると言い返し、むずかしい字だと詰まって降参もする。たまに前に出た言葉をこっそり使う（気づけば指摘できる）。食べ物・動物には反応する。
 * - 相談中に打つと、仲間に端末を使っているところを見られる（cinpm の「見られる」はそのまま効く）。エミリーも相談が忙しいと一時停止する。
 * - 続きは次のお題で、エミリーから持ち出す。勝ち負けは試合の間ずっと数える。
 * 描画から独立（tests/cin_shiri.test.ts）。
 */
import data from '../data/shiri_words.json';

/** [表示, よみ, 種類] */
export type SWord = [string, string, string];
export const SHIRI_WORDS = (data as unknown as { words: SWord[] }).words;

export interface ShiriState {
  /** 次に続ける字 */
  k: string;
  /** 出た言葉（よみ） */
  used: string[];
  /** 主人公とエミリーの勝ち数 */
  h: number;
  e: number;
  /** 始めた・最後に打ったお題 */
  q: number;
  /** 一時停止中（次のお題で続き） */
  paused: boolean;
  /** 1 回が終わった（もう 1 回を聞いている） */
  over: boolean;
  /** エミリーがこっそり使った、前に出た言葉（よみ） */
  cheat: string | null;
  /** このお題での往復の数と、主人公に攻められた回数 */
  moves: number;
  trap: number;
}

export interface ShiriLine { key: string; vars?: Record<string, string | number> }
export interface ShiriTurn { lines: ShiriLine[]; next: ShiriState; ask: 'n.shiri' | 'n.shiriAgain' | null; like: number }

const SMALL: Record<string, string> = { ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゎ: 'わ' };
/** 続ける字（ー は一つ前、小さい字は大きく） */
export function lastKana(r: string): string {
  let i = r.length - 1;
  while (i > 0 && r[i] === 'ー') i--;
  return SMALL[r[i]] ?? r[i];
}
/** むずかしい字（攻め） */
export const HARD = new Set([...'るぬずぷぴぺぽぞぜ']);
const hashN = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
const roll = (x: string) => (hashN(x) % 10000) / 10000;
const pick = <T>(xs: T[], seed: string): T => xs[hashN(seed) % xs.length];
/** 文の言い方の数（cin.pm.n.s.<key>.<n>） */
const N: Record<string, number> = { start: 2, resume: 2, food: 3, animal: 3, hard: 3, plain: 4, say: 4, attack: 2, think: 2, stuck: 2, heroN: 2, heroNKind: 2, selfN: 2, giveUp: 2, cheatOk: 2, cheatStuck: 2, score: 2, again: 2, againYes: 2, againNo: 2, pauseHero: 2, pauseSelf: 2, busy: 2 };
const line = (key: string, seed: string, vars?: Record<string, string | number>): ShiriLine => ({ key: `cin.pm.n.s.${key}.${hashN(`${seed}:${key}`) % (N[key] ?? 1)}`, ...(vars ? { vars } : {}) });
const byReading = new Map(SHIRI_WORDS.map((w) => [w[1], w]));
export const wordOf = (reading: string): SWord | undefined => byReading.get(reading);

export function shiriStart(q: number): ShiriState {
  return { k: 'り', used: ['しりとり'], h: 0, e: 0, q, paused: false, over: false, cheat: null, moves: 0, trap: 0 };
}

/** 主人公の選択肢：続く言葉 3 つまで（攻めを 1 つ混ぜる）と、わざと負ける「ん」の言葉 */
export function heroWords(st: ShiriState, seed: string): { words: SWord[]; lose: SWord | null } {
  const pool = SHIRI_WORDS.filter((w) => w[1][0] === st.k && !st.used.includes(w[1]));
  const ok = pool.filter((w) => lastKana(w[1]) !== 'ん');
  const traps = ok.filter((w) => HARD.has(lastKana(w[1])));
  const plain = ok.filter((w) => !HARD.has(lastKana(w[1])));
  const sorted = (xs: SWord[], s: string) => [...xs].sort((a, b) => hashN(`${s}:${a[1]}`) - hashN(`${s}:${b[1]}`));
  const words = [...sorted(plain, seed).slice(0, traps.length ? 2 : 3), ...sorted(traps, `${seed}:t`).slice(0, 1)];
  const loses = pool.filter((w) => lastKana(w[1]) === 'ん');
  return { words: sorted(words, `${seed}:o`), lose: loses.length ? pick(loses, `${seed}:n`) : null };
}

/** エミリーが言う言葉（無ければ null＝詰まる） */
function emilyWord(st: ShiriState, seed: string, avoid: string[] = []): SWord | null {
  const pool = SHIRI_WORDS.filter((w) => w[1][0] === st.k && !st.used.includes(w[1]) && !avoid.includes(w[1]) && lastKana(w[1]) !== 'ん');
  if (!pool.length) return null;
  // 好きな物（甘い物・動物）を選びがち。攻められたら攻め返す
  const wt = (w: SWord) => (w[2] === 'f' || w[2] === 'a' ? 2 : 1) * (st.trap > 0 && HARD.has(lastKana(w[1])) ? 2.5 : 1);
  const tot = pool.reduce((a, w) => a + wt(w), 0);
  let r = roll(`${seed}:ew`) * tot;
  for (const w of pool) { r -= wt(w); if (r <= 0) return w; }
  return pool[pool.length - 1];
}

/** 勝ち負けが付いた後：成績（たまに）と「もう 1 回」 */
function endLines(lines: ShiriLine[], st: ShiriState, seed: string): void {
  if (st.h + st.e >= 2 && roll(`${seed}:sc`) < 0.6) lines.push(line('score', seed, { h: st.h, e: st.e }));
  lines.push(line('again', seed));
}

/**
 * エミリーの番。hero：選んだ言葉（よみ）／'giveUp' 降参／'call' ズルの指摘／'pause' 一時停止。busy：エミリーが相談で忙しい
 */
export function emilyTurn(st0: ShiriState, hero: string, seed: string, busy: boolean, q: number): ShiriTurn {
  const st: ShiriState = { ...st0, used: [...st0.used], q };
  const lines: ShiriLine[] = [];
  let like = 0;
  const k = st.k;
  if (hero === 'pause') {
    st.paused = true;
    return { lines: [line('pauseHero', seed, { k })], next: st, ask: null, like: 0 };
  }
  if (hero === 'giveUp') {
    st.e++; st.over = true;
    lines.push(line('giveUp', seed, { k }));
    endLines(lines, st, seed);
    return { lines, next: st, ask: 'n.shiriAgain', like: 1 };
  }
  if (hero === 'call') {
    // ズルを見抜かれた：言い直す（無ければ負け）
    const bad = st.cheat;
    st.cheat = null;
    if (bad) st.used = st.used.filter((x, i) => !(x === bad && i === st.used.lastIndexOf(bad)));
    st.k = bad ? bad[0] : st.k;
    const w = emilyWord(st, `${seed}:re`, bad ? [bad] : []);
    if (!w) {
      st.h++; st.over = true;
      lines.push(line('cheatStuck', seed));
      endLines(lines, st, seed);
      return { lines, next: st, ask: 'n.shiriAgain', like: 2 };
    }
    st.used.push(w[1]); st.k = lastKana(w[1]);
    lines.push(line('cheatOk', seed, { w: w[0] }));
    return { lines, next: st, ask: 'n.shiri', like: 1 };
  }
  const hw = wordOf(hero);
  if (!hw) return { lines: [line('plain', seed)], next: st, ask: 'n.shiri', like: 0 };
  st.used.push(hw[1]);
  st.cheat = null;
  st.moves++;
  like = st.moves <= 6 ? 1 : 0;
  const hk = lastKana(hw[1]);
  // 「ん」：主人公の負け（わざとだと分かる）
  if (hk === 'ん') {
    st.e++; st.over = true;
    lines.push(line('heroN', seed, { w: hw[0] }), line('heroNKind', seed));
    endLines(lines, st, seed);
    return { lines, next: st, ask: 'n.shiriAgain', like: 3 };
  }
  st.k = hk;
  // 主人公の言葉への反応（いつもではない）
  const rr = roll(`${seed}:react`);
  if (HARD.has(hk)) { st.trap++; if (rr < 0.8) lines.push(line('hard', seed, { k: hk })); }
  else if (hw[2] === 'f' && rr < 0.55) lines.push(line('food', seed, { w: hw[0] }));
  else if (hw[2] === 'a' && rr < 0.55) lines.push(line('animal', seed, { w: hw[0] }));
  else if (rr < 0.25) lines.push(line('plain', seed));
  // むずかしい字は詰まりやすい
  const w = emilyWord(st, seed);
  const stuck = !w || roll(`${seed}:stuck`) < (HARD.has(hk) ? 0.3 + st.trap * 0.05 : 0.02);
  if (stuck) {
    st.h++; st.over = true;
    lines.push(line('think', seed, { k: hk }), line('stuck', seed));
    endLines(lines, st, seed);
    return { lines, next: st, ask: 'n.shiriAgain', like: like + 2 };
  }
  // たまに、前に出た言葉をこっそり使う（気づけば指摘できる）
  const old = st.used.filter((x) => x[0] === hk && x !== hw[1] && lastKana(x) !== 'ん');
  if (old.length && roll(`${seed}:cheat`) < 0.1) {
    const ow = wordOf(old[0]);
    if (ow) {
      st.cheat = ow[1]; st.used.push(ow[1]); st.k = lastKana(ow[1]);
      lines.push(line('say', seed, { w: ow[0] }));
      return { lines, next: st, ask: 'n.shiri', like };
    }
  }
  // うっかり「ん」で負ける（まれ）
  const oops = SHIRI_WORDS.filter((x) => x[1][0] === hk && !st.used.includes(x[1]) && lastKana(x[1]) === 'ん');
  if (oops.length && roll(`${seed}:oops`) < 0.05) {
    const ow = pick(oops, `${seed}:op`);
    st.used.push(ow[1]); st.h++; st.over = true;
    lines.push(line('selfN', seed, { w: ow[0] }));
    endLines(lines, st, seed);
    return { lines, next: st, ask: 'n.shiriAgain', like: like + 1 };
  }
  st.used.push(w![1]);
  st.k = lastKana(w![1]);
  const attack = HARD.has(st.k);
  lines.push(line(busy && roll(`${seed}:bz`) < 0.4 ? 'busy' : attack ? 'attack' : 'say', seed, { w: w![0] }));
  // 相談で忙しい時は、自分から一時停止
  if (busy && st.moves >= 2 && roll(`${seed}:ps`) < 0.35) {
    st.paused = true;
    lines.push(line('pauseSelf', seed, { k: st.k }));
    return { lines, next: st, ask: null, like };
  }
  return { lines, next: st, ask: 'n.shiri', like };
}

/** 「もう 1 回」への返事 */
export function shiriAgain(st0: ShiriState, yes: boolean, seed: string, q: number): ShiriTurn {
  if (!yes) return { lines: [line('againNo', seed)], next: { ...st0, over: true, paused: true, q }, ask: null, like: 0 };
  const st: ShiriState = { ...st0, used: [], k: '', over: false, paused: false, cheat: null, moves: 0, trap: 0, q };
  const first = SHIRI_WORDS.filter((w) => lastKana(w[1]) !== 'ん' && !HARD.has(lastKana(w[1])));
  const w = pick(first, `${seed}:first`);
  st.used.push(w[1]);
  st.k = lastKana(w[1]);
  return { lines: [line('againYes', seed, { w: w[0] })], next: st, ask: 'n.shiri', like: 1 };
}

/** 始める・続きを持ち出す一言 */
export const shiriOpen = (st: ShiriState, resume: boolean, seed: string): ShiriLine => (resume ? line('resume', seed, { k: st.k }) : line('start', seed));
