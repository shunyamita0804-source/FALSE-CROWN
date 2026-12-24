/**
 * 配膳台の「食事に誘う」画面（2026-11-30 本人の案）。
 * 参加者を並べ、いまリビングにいて誘える人は明るく、誘えない人は暗く名前だけ出す。誘える人を押して選び（何人でも、上限まで）、
 * 「誘って食べる」で誘う。誰も選ばなければ「ひとりで食べる」。
 */
import type { GameState } from '../core/types';
import type { CharId } from '../data/characters';
import { shortName } from '../core/state';
import { t } from '../i18n/i18n';
import { MEAL_MAX, mealList } from '../app/meal';
import { button, clear, closablePanel, closeLayer, h, openLayer, toast, type Layer } from './dom';

/** 選んだ人を返す（空なら一人で食べる。null はやめる） */
export function mealPicker(s: GameState): Promise<CharId[] | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    const picked = new Set<CharId>();
    const list = mealList(s);
    const grid = h('div', { class: 'meal-grid' });
    const note = h('div', { class: 'meal-note' });
    const go = button('', () => done([...picked]), { kind: 'primary', cls: 'meal-go' });
    const done = (v: CharId[] | null) => {
      closeLayer(layer);
      resolve(v);
    };
    const render = () => {
      clear(grid);
      for (const p of list) {
        const ok = p.state === 'ok';
        const on = picked.has(p.id);
        const b = h('button', { type: 'button', class: `meal-person${ok ? '' : ' off'}${on ? ' on' : ''}`, 'aria-disabled': ok ? undefined : 'true', 'aria-pressed': on ? 'true' : 'false' },
          h('span', { class: 'meal-name' }, shortName(s, p.id)),
          ok ? h('span', { class: 'meal-sub' }, p.eating ? t('mealp.eating') : t('mealp.here')) : null);
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!ok) { toast(t('why.mealAway', { name: shortName(s, p.id) }), 'bad'); return; }
          if (picked.has(p.id)) picked.delete(p.id);
          else if (picked.size < MEAL_MAX) picked.add(p.id);
          else { toast(t('why.mealMax', { n: MEAL_MAX }), 'bad'); return; }
          render();
        });
        grid.append(b);
      }
      const n = picked.size;
      note.textContent = list.some((p) => p.state === 'ok') ? t('mealp.note', { max: MEAL_MAX }) : t('mealp.nobody');
      go.querySelector('span')!.textContent = n ? t('mealp.invite', { n }) : t('mealp.alone');
    };
    render();
    // やめるは右上の丸い ×（2026-12-03 本人の指示）
    const el = closablePanel(t('mealp.title'), [note, grid], () => done(null), { cls: 'dialog meal-pick', label: t('common.cancel'), footer: h('div', { class: 'choices' }, go) });
    layer = openLayer(el, { onCancel: () => done(null), pausesClock: true, name: 'mealPick' });
  });
}
