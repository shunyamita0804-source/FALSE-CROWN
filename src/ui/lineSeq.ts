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
        // 押して次の文へ進めたら、前の文の声は止める（2026-12-22 本人）
        Sound.stopVoice();
        text.textContent = l;
      }
      if (gen === my) menu?.classList.remove('beat-wait');
    })();
  };
}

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

/** 要素の中の文が何行に折り返して見えているか（行の頭の高さの数） */
function lineCount(el: HTMLElement): number {
  const r = document.createRange();
  r.selectNodeContents(el);
  const tops = [...r.getClientRects()].filter((x) => x.width > 0.5).map((x) => x.top + x.height / 2).sort((a, b) => a - b);
  if (!tops.length) return 0;
  const k = el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1;
  const lh = (parseFloat(getComputedStyle(el).fontSize) || 14) * k * 0.6;
  let n = 1;
  for (let i = 1; i < tops.length; i++) if (tops[i] - tops[i - 1] > lh) n++;
  return n;
}

/**
 * 箱の 1 行に収まらない台詞を、文の区切りで 1 行ずつに分ける（2 行に折り返して上下に重ならないように。2026-12-19 本人「2行出てるの嫌です。全セリフ」）。
 * 1 行に収まる文どうしはまとめたまま。1 文だけで 1 行を超える物は分けられないのでそのまま。
 * el は台詞を入れる要素（画面に付いている時だけ実際に入れて測る）。render は文を入れる関数（色付けの印を使う時は setRichText）。
 * 戻る時、el の中身は最初の分になっている
 */
export function oneLineParts(text: string, el: HTMLElement, render: (el: HTMLElement, x: string) => void = (e, x) => { e.textContent = x; }): string[] {
  if (text.includes('\n')) return text.split('\n').map((x) => x.trim()).filter(Boolean);
  if (!el.isConnected || !el.clientWidth) return [text];
  render(el, text);
  if (lineCount(el) <= 1) return [text];
  const parts: string[] = [];
  let cur = '';
  for (const s of splitSentences(text)) {
    if (!cur) { cur = s; continue; }
    render(el, cur + s);
    if (lineCount(el) > 1) { parts.push(cur); cur = s; } else cur += s;
  }
  if (cur) parts.push(cur);
  // 色付けの印の閉じ・開き直しがつながった所（]][[）は消す
  const out = parts.map((x) => x.replace(/\]\]\[\[/g, ''));
  render(el, out[0]);
  return out;
}

/**
 * oneLineParts を、見えている台詞を書き換えずに測る（同じ見た目の見えない箱を横に置いて測る）。
 * 今の台詞を出したまま、次に出す台詞を前もって分けたい時に使う
 */
export function measureParts(text: string, ref: HTMLElement, render?: (el: HTMLElement, x: string) => void): string[] {
  if (!ref.isConnected || !ref.clientWidth || !ref.parentElement) return text.split('\n').map((x) => x.trim()).filter(Boolean);
  const probe = ref.cloneNode(false) as HTMLElement;
  probe.removeAttribute('id');
  probe.style.cssText += `;position:absolute;visibility:hidden;pointer-events:none;left:0;top:0;width:${ref.clientWidth}px;height:auto;min-height:0;`;
  ref.parentElement.append(probe);
  try { return oneLineParts(text, probe, render); } finally { probe.remove(); }
}

/** 台詞全体を 1 組のかぎかっこで包んだ文は、かっこを外す（会話の箱は話し手の名前が出ているので、かっこは付けない形にそろえる） */
export const unquote = (x: string): string => { const m = /^「([^「」]*)」$/.exec(x.trim()); return m ? m[1] : x; };
