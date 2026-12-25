/**
 * 試合の前のゲームマスターの紹介（2026-11-30 本人の依頼）。
 * 「皆様、お揃いになりましたので…」→「本日は、大会初日です。」→「これより、クラウン・マッチを開始いたします。」
 * - 声は 3 つの部品（data/match_intro.json の gathered・day・kind）を順に流す。競技を別の日へ動かしても、
 *   日の部品と試合の部品を組み替えるだけで言い分けられる。
 * - 音源の無い部品は飛ばして（字幕には出す）、ほかの部品の声だけ流す。声が無くても字幕を読む時間だけ置いて進む。
 * - 見た目は、この後に続く競技の説明（voicetut.ts）と同じ枠。押せばいつでも先へ進める。
 */
import { availableAssets } from '../assets/registry';
import { Sound } from '../audio/audio';
import { FINAL_DAY } from '../data/config';
import { introPlan, MATCH_INTRO, type IntroKind, type IntroSlot } from '../core/matchintro';
import { getLang, t } from '../i18n/i18n';
import { bust } from './art';
import { button, closeLayer, h, openLayer, type Layer } from './dom';
import { readMs } from './voicetut';

const files = new Set(availableAssets());
const BASE = import.meta.env.BASE_URL;
/** 声が終わってから閉じるまでの間 */
const AFTER_MS = 900;
/** 部品と部品の間（文の区切りの息つぎ） */
const PART_GAP_MS = 250;

/** 日の呼び名（題の札）：初日、2日目…、最終日 */
export function dayLabel(day: number): string {
  if (day >= FINAL_DAY) return t('mi.dayFinal');
  return day === 1 ? t('mi.dayFirst') : t('mi.dayN', { n: day });
}

/** 字幕（日本語はデータの文、ほかの言語は ui.json の訳） */
function partText(slot: IntroSlot, key: string, ja: string, day: number): string {
  if (getLang() === 'ja') return ja;
  if (slot === 'gathered') return t('mi.line.gathered');
  if (slot === 'kind') return t(`mi.line.${key}`);
  return t('mi.line.day', { day: dayLabel(day) });
}

/** 紹介の部品（順番どおり）。url は音源が置かれている時だけ */
function introParts(day: number, kind: IntroKind): { text: string; url: string | null; gain: number }[] {
  return introPlan(day, kind).map(({ slot, key, part }) => ({
    text: partText(slot, key, part.text, day),
    url: part.file && files.has(part.file) ? `${BASE}assets/${part.file}` : null,
    gain: part.gain,
  }));
}

export function matchIntro(day: number, kind: IntroKind): Promise<void> {
  const parts = introParts(day, kind);
  const text = parts.map((p) => p.text).join(getLang() === 'ja' ? '' : ' ');
  return new Promise((resolve) => {
    let layer: Layer;
    let alive = true;
    let timer = 0;
    let guard = 0;
    const started = performance.now();
    const close = () => {
      if (!alive) return;
      alive = false;
      clearTimeout(timer);
      clearTimeout(guard);
      Sound.stopVoice();
      closeLayer(layer);
      resolve();
    };
    const finish = () => {
      if (!alive) return;
      // 声が短くても（無くても）、字幕を読み終えるだけの時間は置く
      const rest = Math.max(AFTER_MS, readMs(text) - (performance.now() - started));
      timer = window.setTimeout(close, rest);
    };
    const voiced = parts.filter((p) => p.url);
    // 1 つの枠に 1 文（2026-12-22 本人）：いま鳴らしている部品の文だけを字幕に出す。声の無い部品は読む時間だけ置く
    const chain = (i: number) => {
      if (!alive) return;
      if (i >= parts.length) { finish(); return; }
      line.textContent = parts[i].text;
      const next = () => { timer = window.setTimeout(() => chain(i + 1), PART_GAP_MS); };
      if (parts[i].url) Sound.voice(parts[i].url!, parts[i].gain, { duck: true, onEnd: next });
      else timer = window.setTimeout(() => chain(i + 1), readMs(parts[i].text));
    };
    // 見張り：端末で音が止まっても、紹介のまま止まらないようにする
    guard = window.setTimeout(close, readMs(text) + 4000 * Math.max(1, voiced.length));
    const tag = kind === 'main' ? 'CROWN MATCH' : kind === 'prison' ? 'ABYSS MATCH' : 'FINAL MATCH';
    const card = h('div', { class: `vt-titlecard mi-card mi-${kind}` },
      h('small', null, `DAY ${day}  ${tag}`),
      h('span', { class: 'mi-day' }, dayLabel(day)),
      h('b', null, t(`mi.kind.${kind}`)));
    const line = h('div', { class: 'vt-line mi-line' }, parts[0]?.text ?? text);
    const sub = h('div', { class: 'vt-sub' }, h('b', { class: 'vt-who' }, t('vt.gm')), line);
    const next = button(t('common.next'), close, { kind: 'primary', autofocus: true, cls: 'vt-next' });
    layer = openLayer(
      h('div', { class: 'overlay solid vt-wrap mi-wrap', onclick: (e: Event) => { if (!(e.target as HTMLElement).closest('.btn')) close(); } },
        bust(MATCH_INTRO.speaker, 'present', 'vt-gm'),
        h('div', { class: 'vt' }, h('div', { class: 'vt-stage' }, card), sub, h('div', { class: 'vt-foot' }, h('div', { class: 'grow' }), next))),
      { pausesClock: true, name: 'matchIntro', onCancel: close, onKey: (k) => (k === 'a' ? (close(), true) : false) },
    );
    Sound.se('gong');
    // 銅鑼の余韻に声を重ねない
    timer = window.setTimeout(() => chain(0), 700);
  });
}
