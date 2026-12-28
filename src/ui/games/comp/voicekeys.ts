/**
 * 出だしも返事も合わない台詞に、中身の無い短い声（ふふ・はぁ・もう！）を重ねてよい場面。表情 → 台詞の鍵（docs/comp.md「台詞の鍵」）。
 * 表情だけで選ぶと、うわさ話の頭の「ふっふっふ」、専務の発表の頭の「……ほう。」のように食い違うので、読んで合う鍵だけを置く。
 * 画面に依存しない（tests/comp_voice.test.ts が全員の台詞に当てて使う）
 */
const FEEL: Record<string, string[]> = {
  smile: ['rG', 'iG', 'gA', 'pr', 'vk', 'vP', '8fl', '8sv', '9g0', '9g1', '9gs', '9gv', '9pr', '9tk', '9wg', '0b1', '0c1', '0w1', 'gr0'],
  smirk: ['vw', 'vI', 'go', '8bh', '8mT', '8re', '9by', '9g1', '9sb'],
  sad: ['pV', '8fi', '8fw', '8ls', '9pay', '9tired', 'pl0', 'pl3'],
  anger: ['gX', 'df', 'pb', '8bl', '8sB'],
  wary: ['9b0', '9b1', '9ag'],
  think: ['0n', '0w0'],
};
/** 主人公が社長の時（鍵の後ろに ^）は、社長に向かって舌打ちや鼻で笑う声を出さない */
export const feelKey = (key: string, ex = 'normal'): boolean => {
  const boss = key.endsWith('^');
  return !(boss && /^(anger|smirk|wary)$/.test(ex)) && !!FEEL[ex]?.includes(boss ? key.slice(0, -1) : key);
};
