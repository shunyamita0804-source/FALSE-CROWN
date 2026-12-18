/**
 * 台詞の箱に 1 文ずつ出す（2026-12-19 本人「2行出てるの嫌です。1文目を出して、タップしてから2文目を出すように。全セリフ」）。
 * 複数の文（何人かの返事など）は、最初の文を出し、箱を押すたびに次の文に替える。続きがある間はコマンドの並びを隠す。
 * 新しく台詞を出したら、前の残りは捨てる。会話の画面（ui/talk.ts）は同じ形を自前で持っている
 */
import { Sound } from '../audio/audio';
import { h } from './dom';

/** 押すまで待つ（▼ の印）。cancelled が true になった・箱が画面から外れた時は false */
export function waitLineTap(text: HTMLElement, cancelled: () => boolean): Promise<boolean> {
  return new Promise((res) => {
    const mark = h('span', { class: 'dlg-tapnext', 'aria-hidden': 'true' }, '▼');
    text.append(mark);
    const scr = text.closest('.dlg-screen') as HTMLElement | null;
    scr?.classList.add('tapwait');
    let iv = 0;
    let to = 0;
    const done = (ok: boolean) => { mark.remove(); scr?.classList.remove('tapwait'); document.removeEventListener('pointerup', onUp, true); window.clearInterval(iv); window.clearTimeout(to); res(ok); };
    const onUp = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (!el || el.closest('button, .talk-x, .choose, .overlay:not(.dlg-screen)')) return;
      if (scr && !scr.contains(el)) return;
      Sound.se('page');
      done(true);
    };
    to = window.setTimeout(() => document.addEventListener('pointerup', onUp, true), 250);
    iv = window.setInterval(() => { if (cancelled() || !text.isConnected) done(false); }, 120);
  });
}

/** 文の並びを 1 文ずつ出す関数を作る。menu を渡すと、続きがある間は隠す */
export function lineSeq(text: HTMLElement, menu?: HTMLElement): (lines: string[]) => Promise<void> {
  let gen = 0;
  return (lines: string[]) => {
    const my = ++gen;
    const [first = '', ...rest] = lines.flatMap((l) => l.split('\n')).map((l) => l.trim()).filter(Boolean);
    text.textContent = first;
    if (!rest.length) { menu?.classList.remove('beat-wait'); return Promise.resolve(); }
    menu?.classList.add('beat-wait');
    return (async () => {
      for (const l of rest) {
        if (!(await waitLineTap(text, () => gen !== my))) break;
        if (gen !== my) break;
        text.textContent = l;
      }
      if (gen === my) menu?.classList.remove('beat-wait');
    })();
  };
}
