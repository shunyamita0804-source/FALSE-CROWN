/**
 * 上の帯の競技の段階が 1 つの欄に入りきらない時、後ろの分（「あなた 0 点・4 位／7 人」など）を右隣の欄に出す（2026-12-23 本人の画像：「…」で切れていた）。
 * 出ている間は、その欄の部屋の名前を隠す（競技の間は、いる部屋が画面で分かる）。null で元に戻す。
 */

export function hudMatchSub(band: Element | null | undefined, text: string | null): void {
  const cell = band?.querySelector('.hud-room')?.parentElement;
  if (!cell) return;
  cell.classList.toggle('has-sub', !!text);
  let el = cell.querySelector<HTMLElement>(':scope > .hud-match-sub');
  if (!text) { el?.remove(); return; }
  if (!el) { el = document.createElement('span'); el.className = 'hud-match-sub'; cell.append(el); }
  if (el.textContent !== text) el.textContent = text;
}

/** 題を「前」と「後ろ」に分ける所（全角の空き）を、後ろを短くする順に返す。「A　B　C」→ [A　B, C], [A, B　C] */
export function titleSplits(title: string): [string, string][] {
  const p = title.split('　').filter(Boolean);
  return p.slice(1).map((_, i) => [p.slice(0, p.length - 1 - i).join('　'), p.slice(p.length - 1 - i).join('　')]);
}

/** 題を欄に収める。入りきらない時は後ろの分を右隣の欄へ移し、それでも長い時だけ文字を小さくする。まだ画面に無くて測れない時は false */
export function fitHudTitle(el: HTMLElement, title: string): boolean {
  // 端数だけはみ出した時も「…」になるので、文字の実際の幅でも比べる
  const fits = () => {
    if (el.scrollWidth > el.clientWidth) return false;
    const r = document.createRange(); r.selectNodeContents(el);
    const k = el.getBoundingClientRect().width / (el.offsetWidth || 1);
    return r.getBoundingClientRect().width / k <= el.clientWidth - 1;
  };
  el.style.fontSize = '';
  el.textContent = title;
  if (!el.isConnected || !el.clientWidth) return false;
  const band = el.closest('.hud-band');
  hudMatchSub(band, null);
  for (const [head, tail] of fits() ? [] : titleSplits(title)) {
    el.textContent = head;
    hudMatchSub(band, tail);
    if (fits()) break;
  }
  if (!fits()) el.style.fontSize = `${(parseFloat(getComputedStyle(el).fontSize) * Math.max(0.72, el.clientWidth / el.scrollWidth)).toFixed(1)}px`;
  return true;
}
