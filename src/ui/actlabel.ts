/**
 * 右下の丸い行動ボタンの文字を、輪の内側に収まる大きさと行に決める。
 * 短い言葉は1行で大きく、入らない言葉は切れ目のよい所で2行にする（「演台に／立つ」）。
 */
export interface ActLabelFit { lines: string[]; size: 'big' | 'mid' | 'long' }

/** 文字の幅（全角＝1）。英数字と空白は約半分 */
const units = (s: string) => [...s].reduce((n, c) => n + (/[ -~]/.test(c) ? 0.55 : 1), 0);

/** 2行に分ける位置の候補：英語は空白の後、日本語は助詞（に・を・が・で・と）の後 */
function breaks(text: string): number[] {
  const out: number[] = [];
  for (let i = 1; i < text.length; i++) if (/[ にをがでと]/.test(text[i - 1])) out.push(i);
  return out;
}

export function fitActLabel(text: string): ActLabelFit {
  const w = units(text);
  if (w <= 3) return { lines: [text], size: 'big' };
  if (w <= 4) return { lines: [text], size: 'mid' };
  // 長い方の行がいちばん短くなる所で分ける。切れ目が無い言葉は真ん中で
  const longest = (i: number) => Math.max(units(text.slice(0, i).trimEnd()), units(text.slice(i)));
  const all = breaks(text);
  const at = (all.length ? all : [Math.ceil(text.length / 2)]).reduce((a, b) => (longest(b) < longest(a) ? b : a));
  return { lines: [text.slice(0, at), text.slice(at)], size: longest(at) <= 3 ? 'mid' : 'long' };
}

/** ボタンの文字を書き換える。textContent は元の言葉のまま（改行は <br> だけ） */
export function setActLabel(el: HTMLElement, text: string): void {
  if (el.textContent === text) return;
  const { lines, size } = fitActLabel(text);
  el.replaceChildren(...lines.flatMap((l, i) => (i ? [document.createElement('br'), l] : [l])));
  el.classList.toggle('mid', size === 'mid');
  el.classList.toggle('long', size === 'long');
}
