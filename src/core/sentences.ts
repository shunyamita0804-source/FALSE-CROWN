/** 台詞を 1 文ずつに分ける所と、吹き出しを出しておく長さ。描画から独立（tests/sentences.test.ts） */

/** 文の区切り（。！？ と、その後に続く閉じかっこ）で分ける。区切りの無い文はそのまま。色付けの印 [[ ]] の中で切れた時は、印を閉じて次の文で開き直す */
export function splitSentences(text: string): string[] {
  const raw = (text.match(/[^。！？!?]+(?:[。！？!?]+[」』）)\]]*|$)/g) ?? [text]).map((x) => x.trim()).filter(Boolean);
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
  const ms = splitSentences(text).reduce((n, x) => n + 600 + x.replace(/…/g, '').length * 110, 0);
  return Math.min(Math.max(min, ms), Math.max(min, 7000));
}
