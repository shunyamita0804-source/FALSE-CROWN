/**
 * 競技説明のスライドの部品（インサイト・クエスト・テリトリー。2026-12-03 本人「アセンブル・ゲートのように流れるスライドに」）。
 * 見た目は開会式（ui/ceremony.ts）の札に合わせる：大きな数字の札（cer-big）、色分けの枠の札（cer-box）、矢印（cer-arrow）。
 * 札のアイコンはデザイン依頼 UI 1203_3（ui/icons/sl_*）。届くまでは、今あるアイコンか、アイコン無しで出す。
 */
import { G } from '../app/game';
import { getLang, hasKey, t } from '../i18n/i18n';
import { emblem, icon } from './art';
import { h, type Child } from './dom';
import './slides.css';

/** 札のアイコン：sl_* の正式の絵 → 今あるアイコン（fallback）→ 無し */
export const slIcon = (name: string, fallback?: string): HTMLImageElement | null => icon(`sl_${name}`, 'sl-ic') ?? (fallback ? icon(fallback, 'sl-ic') : null);

/** 大きな数字の札（開会式の cer-big と同じ見た目） */
export const big = (n: Child, label: Child, cls = '', f?: string) => h('div', { class: `cer-big ${cls}`, 'data-f': f }, h('b', null, n), h('small', null, label));
/** 枠の札。cls：gold・living（青）・prison（赤）・ok・ng など */
export const card = (cls: string, f: string | undefined, ...c: Child[]) => h('div', { class: `cer-box sl-card ${cls}`, 'data-f': f }, ...c);
export const arrow = (s = '→') => h('span', { class: 'cer-arrow' }, s);
export const row = (cls: string, ...c: Child[]) => h('div', { class: `cer-row ${cls}` }, ...c);
export const col = (cls: string, ...c: Child[]) => h('div', { class: `cer-col ${cls}` }, ...c);

/**
 * 競技の副題（eng.<id>.sub。2026-12-25 本人の決定、形は「～極寒の生存～」）。題名の演出・説明の題の札が同じ物を出す。
 * 空のまま（または鍵が無い）競技には出さない。
 */
export const matchSub = (id: string): string => (hasKey(`eng.${id}.sub`) ? t(`eng.${id}.sub`) : '');

/** 題の札（大きな競技名。開会式の題と同じ調子）。sub を渡さなければ、その競技の副題を添える */
export function titleCard(name: string, en: string, sub?: Child, matchId?: string): HTMLElement {
  return h('div', { class: 'vt-titlecard sl-title' },
    matchId ? emblem(matchId, 'sl-title-emblem') : null,
    h('small', null, t(matchId === 'fin' ? 'sl.finalMatch' : 'sl.mainMatch', { day: G.state?.day ?? 1 })),
    h('b', null, name),
    getLang() === 'ja' ? h('span', null, en) : null,
    sub ?? (matchId && matchSub(matchId) ? h('span', { class: 'sl-sub' }, matchSub(matchId)) : null));
}

/** 要素が画面から外れるまで、一定の間隔でくり返す（説明のページを進めると止まる） */
export function loop(el: HTMLElement, period: number, run: (alive: () => boolean) => void): void {
  let started = false;
  let tries = 0;
  const tick = () => {
    if (!el.isConnected) {
      if (started || ++tries > 40) return;
      setTimeout(tick, 100);
      return;
    }
    started = true;
    run(() => el.isConnected);
    setTimeout(tick, period);
  };
  setTimeout(tick, 60);
}

export const wait = (ms: number, alive: () => boolean) => new Promise<boolean>((r) => setTimeout(() => r(alive()), ms));

/** 説明の段階の「やること」の一言を差し替える（練習の途中の案内） */
export function sayPrompt(from: HTMLElement, text: string): void {
  from.closest('.vt')?.querySelector('.vt-prompt')?.replaceChildren(text);
}
