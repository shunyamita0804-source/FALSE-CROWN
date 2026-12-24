/**
 * 説明の字幕を 1 つの枠に 1 文ずつ出すための分け方（2026-12-22 本人「その方が見やすいので全部変えて」）。
 * 画面に触らない部品なので、テストからも読める（ui/voicetut.ts が使う）
 */
import { isLatin, readLen } from '../core/sentences';

const plain = (text: string): string => text.replace(/\[\[|\]\]/g, '');

/**
 * 字幕を 1 文ずつに分ける（「。」「！」「？」の後。閉じかっこは前の文に付ける。[[ ]] の強調とかぎかっこの中では切らない）。
 * 強調の印はそのまま残すので、分けた文も setRichText でそのまま出せる
 */
export function subSentences(text: string): string[] {
  const out: string[] = [];
  const latin = isLatin(text);
  let cur = '';
  let depth = 0;
  let quote = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('[[', i)) { depth++; cur += '[['; i++; continue; }
    if (text.startsWith(']]', i)) { depth = Math.max(0, depth - 1); cur += ']]'; i++; continue; }
    const c = text[i];
    cur += c;
    // かぎかっこの中の「。」では切らない（「行こう。」と言った。→ 1 文）
    if (/[「『（(【]/.test(c)) quote++;
    else if (/[」』）)】]/.test(c)) quote = Math.max(0, quote - 1);
    // 英語は、終わりの印の後に空白がある所だけで切る（3.5 や ... の途中では切らない）
    const stop = latin ? /[.!?]/.test(c) && /^[)"'”\]]*\s+[("'“[]*[A-Z0-9{]/.test(text.slice(i + 1)) : /[。！？!?]/.test(c);
    if (depth === 0 && quote === 0 && stop) {
      while (i + 1 < text.length && /[」』）)】"'”]/.test(text[i + 1])) cur += text[++i];
      while (text.startsWith(']]', i + 1)) { cur += ']]'; i += 2; }
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.length ? out : [text];
}
/** 声の無い文を読む時間の目安（ミリ秒）。短い文がすぐ消えないように、1 文ごとに読み始めの間を足す */
export const readSentenceMs = (one: string): number => 800 + readLen(plain(one)) * 130;
/** 声が無い時の、文ごとの始まり（0〜1）。読む時間の割合で分ける */
export function readStarts(text: string): number[] {
  const ms = subSentences(text).map(readSentenceMs);
  const total = ms.reduce((a, b) => a + b, 0) || 1;
  let sum = 0;
  return ms.map((m) => { const at = sum / total; sum += m; return at; });
}
/**
 * 進み k（0〜1）で、いま出す文。starts は文ごとの始まり（0〜1）。声がある時は、声のファイルで実際に文が始まる所（audio/voiceCue.ts）を渡す。
 * 省くと読む時間の割合（2026-12-22 本人「1つ目の文から2つ目の文への切り替わりがとても早い」。前は文字数の割合だけで、声より先に替わっていた）
 */
export function sentenceAt(text: string, k: number, starts: number[] = readStarts(text)): string {
  const parts = subSentences(text);
  let i = 0;
  while (i + 1 < parts.length && k >= (starts[i + 1] ?? 2)) i++;
  return parts[i] ?? text;
}
