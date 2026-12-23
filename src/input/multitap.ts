/**
 * 歩きながら（1 本目の指をスティックに置いたまま）2 本目の指で押したボタンを、必ず効かせる。
 * iPhone の Safari は、指が 2 本触れている間の 2 本目のタップには click を出さない。画面のボタンの多くは onclick なので、
 * 歩いている間は押しても反応しなかった（2026-12-22 全競技の点検）。ボタンごとに pointerdown へ書き換えず、ここで一括して補う。
 * - 2 本目以降の指が、同じボタンの上で、ほとんど動かずに離れた時だけ click を送る（離した時に効くのは 1 本指の時と同じ）
 * - 自分で pointerdown を受けて preventDefault しているボタン（アークの丸いボタンなど）と、InputState が受ける [data-key]・[data-stick] には送らない
 * - ブラウザも click を出した時は、二重に効かないよう後から来た方を捨てる
 */
const TAP_MOVE = 24;
const DUP_MS = 500;
const SEL = 'button, [role="button"]';

interface Tap { el: HTMLElement; target: Element; down: PointerEvent }

export function installMultiTap(doc: Document = document): void {
  const fingers = new Set<number>();
  const taps = new Map<number, Tap>();
  let sent: { el: HTMLElement; at: number } | null = null;

  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    const second = [...fingers].some((id) => id !== e.pointerId);
    fingers.add(e.pointerId);
    if (!second || !(e.target instanceof Element)) return;
    const el = e.target.closest<HTMLElement>(SEL);
    if (!el || el.closest('[data-key],[data-stick]')) return;
    taps.set(e.pointerId, { el, target: e.target, down: e });
  };
  const up = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    const t = taps.get(e.pointerId);
    taps.delete(e.pointerId);
    // defaultPrevented：押した瞬間に自分で受けたボタン
    if (!t || t.down.defaultPrevented || !t.target.isConnected || (t.el as HTMLButtonElement).disabled) return;
    if (Math.hypot(e.clientX - t.down.clientX, e.clientY - t.down.clientY) > TAP_MOVE) return;
    const hit = doc.elementFromPoint(e.clientX, e.clientY);
    if (!hit || !t.el.contains(hit)) return;
    sent = { el: t.el, at: performance.now() };
    t.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1, clientX: e.clientX, clientY: e.clientY }));
  };
  const cancel = (e: PointerEvent) => { fingers.delete(e.pointerId); taps.delete(e.pointerId); };
  // stopPropagation しているボタンでも指の数を数え違えないよう、数えるのは捕捉の段階で
  doc.addEventListener('pointerdown', down, true);
  doc.addEventListener('pointerup', up, true);
  doc.addEventListener('pointercancel', cancel, true);
  // 離した通知が届かなかった指を残さない
  const sync = (e: TouchEvent) => { if (e.touches.length === 0) { fingers.clear(); taps.clear(); } };
  doc.addEventListener('touchend', sync, true);
  doc.addEventListener('touchcancel', sync, true);
  doc.addEventListener('click', (e) => {
    if (!e.isTrusted || !sent || performance.now() - sent.at > DUP_MS) return;
    if (!(e.target instanceof Node) || !sent.el.contains(e.target)) return;
    sent = null;
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);
}
