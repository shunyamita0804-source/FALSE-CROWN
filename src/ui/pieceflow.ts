/**
 * メダルの受け渡しを、文章ではなく「顔 → 枚数 → 顔」で見せる画面（第一フェーズ集中開発指示 11・13 章）。
 * - 渡す：自分の顔 → 枚数 → 相手の顔。借りる：相手の顔 → 枚数 → 自分の顔（実際に動く向き）。返す：自分 → 相手。
 * - 枚数は −／＋ で選ぶ。借りる時は返済期限も選ぶ。双方の「いま → 成立後」の所持数を並べる。
 * - この画面ではメダルを動かさない（相手が承諾してから動かす）。成立した後に pieceFly で動きを見せる。
 * ピースの粒・同盟の板・顔の枠・つなぐ線は DAY1〜2 UI 納品（2026-11-30、ui/v11/day12）。届いていなければ CSS の仮表示。
 * 演出の順番と時間は納品の MOTION.md（譲渡：変更前 0.25 → 粒 0.65 → 変更後 0.25 秒、同盟：承諾 0.20 → 線 0.45 → 板 0.35 秒）。
 */
import { Sound } from '../audio/audio';
import { G } from '../app/game';
import { shortName } from '../core/state';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { day12, face, icon, stepButton } from './art';
import { button, closeLayer, h, openLayer, panel, type Layer } from './dom';

export interface PieceAsk {
  title: string;
  /** メダルが動く向き：from が渡す人、to が受け取る人 */
  from: CharId;
  to: CharId;
  min: number;
  max: number;
  init?: number;
  /** 借りる時の返済期限の選択肢（今日から何日後） */
  dueDays?: number[];
  note?: string;
  okLabel: string;
}

export function pieceDialog(o: PieceAsk): Promise<{ n: number; dueDay?: number } | null> {
  const s = G.state!;
  return new Promise((resolve) => {
    let layer: Layer;
    let n = Math.max(o.min, Math.min(o.max, o.init ?? o.min));
    let due = o.dueDays?.[0] ?? 0;
    const num = h('b', { class: 'pf-n' });
    const balFrom = h('span', { class: 'pf-bal' });
    const balTo = h('span', { class: 'pf-bal' });
    const okBtn = button(o.okLabel, () => done({ n, dueDay: o.dueDays ? s.day + due : undefined }), { kind: 'primary', cls: 'btn-go mid' });
    const draw = () => {
      num.textContent = String(n);
      const fa = s.actors[o.from].pieces, ta = s.actors[o.to].pieces;
      balFrom.textContent = t('pf.bal', { a: fa, b: fa - n });
      balTo.textContent = t('pf.bal', { a: ta, b: ta + n });
      okBtn.disabled = n < Math.max(1, o.min) || n > o.max;
      for (const b of dueRow.querySelectorAll('button')) b.classList.toggle('selected', Number((b as HTMLElement).dataset.d) === due);
    };
    const set = (d: number) => { n = Math.max(o.min, Math.min(o.max, n + d)); Sound.se('chip'); draw(); };
    const person = (id: CharId, bal: HTMLElement) => h('div', { class: 'pf-person' }, face(id, 'pf-face'), h('span', { class: 'pf-name' }, id === 'hero' ? t('pf.you') : shortName(s, id)), bal);
    const dueRow = h('div', { class: 'pf-due' }, ...(o.dueDays ?? []).map((d) => {
      const b = button(t('pf.dueOpt', { day: s.day + d }), () => { due = d; Sound.se('select'); draw(); }, { small: true });
      b.dataset.d = String(d);
      return b;
    }));
    const body = h('div', { class: 'pf' },
      h('div', { class: 'pf-flow' },
        person(o.from, balFrom),
        h('div', { class: 'pf-mid' },
          h('div', { class: 'pf-arrow' }, day12('piece_particle', 'pf-piece') ?? icon('piece_gold', 'pf-piece'), h('i', null, '→')),
          h('div', { class: 'stepper pf-step' }, stepButton('minus', () => set(-1), { cls: 'pf-pm' }), num, stepButton('plus', () => set(1), { cls: 'pf-pm' })),
          h('small', { class: 'dim' }, t('pf.range', { min: o.min, max: o.max }))),
        person(o.to, balTo)),
      o.dueDays?.length ? h('div', { class: 'pf-dueBox' }, h('small', null, t('pf.due')), dueRow) : null,
      o.note ? h('div', { class: 'small dim pf-note' }, o.note) : null);
    const done = (v: { n: number; dueDay?: number } | null) => { closeLayer(layer); resolve(v); };
    layer = openLayer(h('div', { class: 'overlay' }, panel(o.title, body, { cls: 'dialog pf-dialog', footer: [button(t('common.cancel'), () => done(null), { kind: 'ghost', cls: 'btn-go mid' }), okBtn] })), { onCancel: () => done(null), name: 'number', pausesClock: false });
    draw();
  });
}

/** 成立した受け渡しを見せる：メダルが from から to へ動き、双方の所持数が変わる（1.6 秒で消える） */
export function pieceFly(from: CharId, to: CharId, n: number, before: { from: number; to: number }): void {
  const s = G.state!;
  if (n <= 0) return;
  const col = (id: CharId, a: number, b: number) => h('div', { class: 'pf-person' }, face(id, 'pf-face'), h('span', { class: 'pf-name' }, id === 'hero' ? t('pf.you') : shortName(s, id)), h('span', { class: 'pf-bal big' }, t('pf.bal', { a, b })));
  // 粒は 3〜5 個（実際の枚数とは別。枚数は ×n の文字で示す）。少しずつずらして元の顔から相手の顔へ
  const k = Math.max(3, Math.min(5, n));
  const parts = Array.from({ length: k }, (_, i) => {
    const p = day12('piece_particle', 'pf-particle');
    if (p) { p.style.transitionDelay = `${0.25 + i * 0.09}s`; p.style.setProperty('--dy', `${(i % 2 ? -1 : 1) * (6 + i * 3)}px`); }
    return p;
  });
  const coin = h('div', { class: 'pf-coin' }, parts[0] ? null : icon('piece_gold', 'pf-piece'), h('b', null, `×${n}`));
  const el = h('div', { class: 'pf-fly' }, col(from, before.from, s.actors[from].pieces), h('div', { class: 'pf-track' }, ...parts, coin), col(to, before.to, s.actors[to].pieces));
  document.body.append(el);
  Sound.se('coins');
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('go')));
  setTimeout(() => el.classList.add('out'), 1500);
  setTimeout(() => el.remove(), 1900);
}

/** 同盟成立の演出：顔を線で結び「同盟成立」（板・顔の枠・線は DAY1〜2 UI 納品） */
export function allianceFx(members: CharId[], title = t('ally.formed')): void {
  const s = G.state!;
  const row = h('div', { class: 'af-row' });
  members.forEach((m, i) => {
    if (i) row.append(day12('alliance_link', 'af-link') ?? h('i', { class: 'af-line' }));
    // 顔の上に輪だけの枠を重ねる（第2便の portrait_socket_ring）
    const socket = day12('portrait_socket_ring', 'af-socket');
    row.append(h('div', { class: 'af-p' }, h('div', { class: 'af-fw' }, face(m, 'af-face'), socket), h('span', null, m === 'hero' ? t('pf.you') : shortName(s, m))));
  });
  const plate = !!getComputedStyle(document.documentElement).getPropertyValue('--asset-v11-day12-reveal-plate').trim();
  const el = h('div', { class: `af-fx${plate ? ' plate' : ''}` }, h('div', { class: 'af-title' }, title), row);
  document.body.append(el);
  Sound.se('result');
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('go')));
  setTimeout(() => el.classList.add('out'), 2300);
  setTimeout(() => el.remove(), 2800);
}
