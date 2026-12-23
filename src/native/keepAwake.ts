/**
 * 声の説明や話し合いの間は画面に触らないので、そのままだと iPhone の自動ロックで画面が消える。
 * 触ってから IDLE_MS の間だけ自動ロックを止め、置きっぱなしの時は iPhone の設定どおりに消えるようにする（電池のため）。
 */
export const IDLE_MS = 5 * 60_000;

export function installKeepAwake(set: (on: boolean) => void, target: Pick<Window, 'addEventListener'> = window): void {
  let on = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const touched = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => { on = false; set(false); }, IDLE_MS);
    if (!on) { on = true; set(true); }
  };
  target.addEventListener('pointerdown', touched, { capture: true, passive: true });
  touched();
}
