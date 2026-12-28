/**
 * 人の並び（顔・名前・返事の状態）と、その間の線。DAY1〜2 UI 納品の部品で組む。
 * - 同盟の提案・承諾待ち：顔を金の線（alliance_link）で結び、各人に状態の印（提案者・返事待ち・承諾・断った）
 * - NPC からの同行の誘い：誘った人 → 同行の印（companion）→ 自分
 * 顔の上には輪だけの枠（portrait_*_ring）。自分はオレンジの選択の枠。文言はゲーム側（日本語・英語）。
 */
import { G } from '../app/game';
import { shortName } from '../core/state';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { day12, face } from './art';
import { h } from './dom';

export type SlotState = 'self' | 'pending' | 'success' | 'failed';
export interface PersonSlot { id: CharId; state?: SlotState; label?: string }

const STATUS_ART: Record<SlotState, string | null> = { self: null, pending: 'status_pending', success: 'status_success', failed: 'status_failed' };

function slotEl(p: PersonSlot): HTMLElement {
  const s = G.state!;
  const st = p.state ? STATUS_ART[p.state] : null;
  return h('div', { class: `pc-slot${p.state ? ` st-${p.state}` : ''}`, 'data-id': p.id },
    h('div', { class: 'pc-fw' }, face(p.id, 'pc-face'), day12(p.id === 'hero' ? 'portrait_selected_ring' : 'portrait_socket_ring', 'pc-ring')),
    h('b', { class: 'pc-name' }, p.id === 'hero' ? t('pf.you') : shortName(s, p.id)),
    p.label ? h('span', { class: 'pc-st' }, st ? day12(st, 'pc-st-ic') : null, h('span', null, p.label)) : null);
}

/** 人を横に並べ、間を線（同盟）か同行の印でつなぐ */
export function peopleRow(people: PersonSlot[], link: 'alliance' | 'companion'): HTMLElement {
  const row = h('div', { class: `pc-row ${link}` });
  people.forEach((p, i) => {
    if (i) row.append(link === 'alliance'
      ? (day12('alliance_link', 'pc-link') ?? h('i', { class: 'pc-link-css' }))
      : h('div', { class: 'pc-go' }, day12('companion', 'pc-comp'), h('i', { class: 'pc-arrow' }, '→')));
    row.append(slotEl(p));
  });
  return row;
}

/** その場にいる人の顔を、上に小さく並べておく（NPC が開く集会。app/gathering.ts） */
export const seatedRow = (ids: readonly CharId[]): HTMLElement => h('div', { class: 'pc-seated' }, ids.map((id) => slotEl({ id })));

/** 返事の結果を短く見せる（同盟を断られた時など）。1.6 秒で消える */
export function peopleFx(title: string, people: PersonSlot[], link: 'alliance' | 'companion'): void {
  const el = h('div', { class: 'pc-fx' }, h('div', { class: 'pc-fx-title' }, title), peopleRow(people, link));
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('go')));
  setTimeout(() => el.classList.add('out'), 1500);
  setTimeout(() => el.remove(), 1900);
}
