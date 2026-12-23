/**
 * 声のファイルの中で、文ごとに声が始まる時刻（秒）。data/voice_cues.json は scripts/voice/build_cues.py が音源を測って作る。
 * 2026-12-22 本人：説明の字幕が声より先に次の文へ替わる／タップで次の文へ進めても、声が前の文のまま喋り続ける。
 * 前は文字数の割合で文を替えていて、実際の声の切れ目を見ていなかった。
 * 音にも画面にも依存しない（テストから使う）。
 */
import table from '../data/voice_cues.json';

/** 音源の道のり（assets/ の下）→ [2 文目, 3 文目 …] の声が始まる秒 */
const CUES = (table as unknown as { cues: Record<string, number[]> }).cues;
const pathOf = (url: string): string => url.replace(/^.*?assets\//, '').replace(/\?.*$/, '');
/** 声の速さの目安（1 文字の秒数）。表にも長さにも頼れない時だけ使う */
const SEC_PER_CHAR = 0.13;

/**
 * n 個の文それぞれの声が始まる秒（1 文目は 0）。
 * 表に無い声や、文の数が合わない時（英語の字幕など）は、文字数の割合で見積もる。sec は声全体の長さ（分からなければ省く）
 */
export function sentenceTimes(url: string, sentences: string[], sec?: number): number[] {
  const cue = CUES[pathOf(url)];
  if (cue && cue.length === sentences.length - 1) return [0, ...cue];
  const lens = sentences.map((x) => Math.max(1, x.replace(/\[\[|\]\]/g, '').length));
  const total = lens.reduce((a, b) => a + b, 0);
  const all = sec ?? total * SEC_PER_CHAR;
  let sum = 0;
  return lens.map((l) => { const at = (sum / total) * all; sum += l; return at; });
}

/** 何文かずつまとめて出す台詞（parts）の、それぞれの声が始まる秒。split は文の分け方（表と同じ物） */
export function partTimes(url: string, parts: string[], split: (x: string) => string[], sec?: number): number[] {
  const counts = parts.map((p) => split(p).length);
  const times = sentenceTimes(url, parts.flatMap(split), sec);
  let i = 0;
  return counts.map((n) => { const at = times[i] ?? 0; i += n; return at; });
}
