/**
 * 説明の字幕を 1 つの枠に 1 文ずつ出すための分け方（2026-12-22 本人「その方が見やすいので全部変えて」）。
 * 画面に触らない部品なので、テストからも読める（ui/voicetut.ts が使う）
 */
const plain = (text: string): string => text.replace(/\[\[|\]\]/g, '');

/**
 * 字幕を 1 文ずつに分ける（「。」「！」「？」の後。閉じかっこは前の文に付ける。[[ ]] の強調とかぎかっこの中では切らない）。
 * 強調の印はそのまま残すので、分けた文も setRichText でそのまま出せる
 */
export function subSentences(text: string): string[] {
  const out: string[] = [];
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
    if (depth === 0 && quote === 0 && /[。！？!?]/.test(c)) {
      while (i + 1 < text.length && /[」』）)】]/.test(text[i + 1])) cur += text[++i];
      while (text.startsWith(']]', i + 1)) { cur += ']]'; i += 2; }
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.length ? out : [text];
}
/** 声の進み k（0〜1）で、いま読んでいる文（文字数の割合で区切る） */
export function sentenceAt(text: string, k: number): string {
  const parts = subSentences(text);
  if (parts.length < 2) return parts[0] ?? text;
  const lens = parts.map((p) => plain(p).length);
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  const at = Math.max(0, Math.min(1, k)) * total;
  let sum = 0;
  for (let i = 0; i < parts.length; i++) {
    sum += lens[i];
    if (at < sum) return parts[i];
  }
  return parts[parts.length - 1];
}
