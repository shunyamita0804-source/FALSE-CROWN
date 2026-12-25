/** 台詞を 1 文ずつに分ける所と、吹き出しを出しておく長さ。描画から独立（tests/sentences.test.ts） */

/** 日本語の文字を含まない文か（英語など、文の間を空白で区切る言葉） */
export const isLatin = (text: string): boolean => !/[\u3040-\u30ff\u4e00-\u9fff。、！？]/.test(text);
/** 読む長さ（日本語の文字数に直した目安）。英語は同じ内容でも字数が 2 倍あまりになる */
export const readLen = (text: string): number => (isLatin(text) ? Math.ceil(text.length * 0.45) : text.length);
/** 英語の文を分ける。終わりの印（. ! ?）の後に空白があり、次が文の始まりの所だけで切る（Mr. や 3.5 では切らない） */
export function latinSentences(text: string): string[] {
  const out: string[] = [];
  const re = /[.!?…]+[)"'”’\]♡♪]*\s+(?=[("'“‘[]*(?:[A-Z0-9{]|\.\.\.|…))/g;
  let from = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m.index + m[0].trimEnd().length;
    if (/(?:^|\s)(?:Mr|Mrs|Ms|Dr|vs|No|St)\.$/.test(text.slice(from, end))) continue;
    out.push(text.slice(from, end));
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}
/** 分けた文をつなぎ直す（英語は間に空白を入れる） */
export const joinSentence = (a: string, b: string): string => (isLatin(a) && isLatin(b) ? `${a} ${b}` : a + b);

/** 文の区切り（。！？ と、その後に続く閉じかっこ）で分ける。区切りの無い文はそのまま。色付けの印 [[ ]] の中で切れた時は、印を閉じて次の文で開き直す */
export function splitSentences(text: string): string[] {
  const raw = (isLatin(text) ? latinSentences(text) : text.match(/[^。！？!?]+(?:[。！？!?]+[」』）)\]]*|$)/g) ?? [text]).map((x) => x.trim()).filter(Boolean);
  let open = false;
  return raw.map((x) => {
    let y = open ? `[[${x}` : x;
    const n = (y.match(/\[\[/g)?.length ?? 0) - (y.match(/\]\]/g)?.length ?? 0);
    open = n > 0;
    if (open) y += ']]';
    return y;
  });
}

/**
 * 頭の上の吹き出しを出しておく長さ（ミリ秒）。1 文ずつ順に出すので、文の数と長さが増えるほど延ばす（min より短くはしない）。
 * 2026-12-24：人ごとに書き分けて 2 文の台詞が増え、決まった秒数のままだと 1 文目が一瞬で替わった
 */
export function bubbleMs(text: string, min: number): number {
  const ms = splitSentences(text).reduce((n, x) => n + 600 + readLen(x.replace(/…/g, '')) * 110, 0);
  return Math.min(Math.max(min, ms), Math.max(min, 7000));
}
