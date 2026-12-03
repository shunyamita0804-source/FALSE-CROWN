/**
 * クラウン・クエストの小さな絵（仮）。正式素材が届くまで、端末・ログ・装置の絵はここで描く（SVG とキャンバス）。
 * 正式の絵は design 依頼 ZIP（/mnt/project-files/day2_quest_1203/design/）。届いたら EVENT_IMG などに差し替える。
 *
 * - A の 8 つの出来事（手紙・電話・荷物・喫茶・時計・鍵・駅・館）
 * - B の 4 色（色だけでなく形 ●▲■◆ でも見分けられる）と法則の式
 * - C の未知のおもり A〜H と基準のおもり
 */
import { h } from '../dom';
import { t } from '../../i18n/i18n';
import { A_EVENTS, B_COLORS, C_IDS, type AClue, type BRule } from '../../matches/quest_gen';
import type { QLog } from '../../matches/quest';
import { face } from '../art';

const NS = 'http://www.w3.org/2000/svg';
function svg(view: string, body: string, cls: string): SVGSVGElement {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', view);
  el.setAttribute('class', cls);
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = body;
  return el;
}

/** A の出来事の絵（線画。金の線） */
const EVENT_PATH: Record<(typeof A_EVENTS)[number], string> = {
  letter: '<rect x="8" y="14" width="32" height="22" rx="2"/><path d="M8 16 L24 28 L40 16"/>',
  phone: '<path d="M14 10 C10 12 10 18 14 26 C18 34 26 40 32 38 L36 32 L30 27 L26 30 C22 28 18 22 18 18 L22 15 L18 9 Z"/>',
  luggage: '<rect x="10" y="16" width="28" height="22" rx="3"/><path d="M19 16 V11 H29 V16 M18 16 V38 M30 16 V38"/>',
  cafe: '<path d="M10 18 H32 V28 C32 34 28 37 21 37 C14 37 10 34 10 28 Z M32 21 C38 21 38 29 32 29 M14 13 C14 10 17 10 17 7 M22 13 C22 10 25 10 25 7"/>',
  watch: '<circle cx="24" cy="24" r="10"/><path d="M24 18 V24 L28 27 M19 14 L20 6 H28 L29 14 M19 34 L20 42 H28 L29 34"/>',
  key: '<circle cx="15" cy="24" r="7"/><path d="M22 24 H40 M34 24 V30 M39 24 V29"/>',
  station: '<rect x="13" y="8" width="22" height="26" rx="5"/><path d="M13 22 H35 M18 14 H30 M17 40 L20 34 M31 40 L28 34"/><circle cx="18" cy="28" r="1.6"/><circle cx="30" cy="28" r="1.6"/>',
  mansion: '<path d="M8 38 V22 L14 16 L20 22 V38 M28 38 V22 L34 16 L40 22 V38 M20 26 H28 V38 M6 38 H42 M22 38 V32 H26 V38"/>',
};

/** A の出来事の札（番号 0〜7）。名前は読み上げと小さな字幕に */
export function eventIcon(e: number, cls = ''): HTMLElement {
  const id = A_EVENTS[e];
  const el = h('span', { class: `qe-ic qe-${id}${cls ? ' ' + cls : ''}`, title: t(`quest.ev.${id}`) });
  el.append(svg('0 0 48 48', `<g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${EVENT_PATH[id]}</g>`, 'qe-svg'));
  return el;
}

/** B の色の形（色だけに頼らない） */
const SHAPE: string[] = [
  '<circle cx="12" cy="12" r="8"/>',
  '<path d="M12 3 L21 20 H3 Z"/>',
  '<rect x="4" y="4" width="16" height="16" rx="2"/>',
  '<path d="M12 2 L22 12 L12 22 L2 12 Z"/>',
];
export const B_HEX = ['#d9534f', '#3f7fd6', '#3fa765', '#e6b93a'];
export function colorChip(c: number, n?: number, cls = ''): HTMLElement {
  const el = h('span', { class: `qb-chip qb-${B_COLORS[c]}${cls ? ' ' + cls : ''}`, title: t(`quest.color.${B_COLORS[c]}`) });
  el.append(svg('0 0 24 24', `<g fill="currentColor">${SHAPE[c]}</g>`, 'qb-shape'));
  if (n !== undefined) el.append(h('b', null, String(n)));
  return el;
}
/** キャンバスに形を描く（床） */
export function drawShape(g: CanvasRenderingContext2D, c: number, x: number, y: number, r: number): void {
  g.beginPath();
  if (c === 0) g.arc(x, y, r, 0, Math.PI * 2);
  else if (c === 1) { g.moveTo(x, y - r); g.lineTo(x + r * 1.05, y + r * 0.8); g.lineTo(x - r * 1.05, y + r * 0.8); g.closePath(); }
  else if (c === 2) g.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
  else { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); }
}

/** B の法則の式（前＝直前のマスの数字、次＝踏むマスの数字） */
export function ruleText(r: BRule): string {
  return t(`quest.rule.${r}`);
}
export function ruleChip(r: BRule, cls = ''): HTMLElement {
  return h('span', { class: `qb-rule${cls ? ' ' + cls : ''}` }, ruleText(r));
}

/** C のおもり（未知は A〜H、基準は 1・5・10 g） */
export function weightChip(id: string, cls = ''): HTMLElement {
  const ref = /^r(\d+)/.exec(id);
  return h('span', { class: `qc-w${ref ? ' ref' : ''}${cls ? ' ' + cls : ''}` }, ref ? `${ref[1]}g` : id);
}
export const cIndex = (id: string) => (C_IDS as readonly string[]).indexOf(id);

/** 鍵の印（取った鍵は金色） */
export function keyBadge(k: string, got: boolean): HTMLElement {
  const el = h('span', { class: `q-key${got ? ' got' : ''}` });
  el.append(svg('0 0 48 48', `<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">${EVENT_PATH.key}</g>`, 'qe-svg'));
  el.append(h('b', null, k));
  return el;
}

/** A のヒント 1 つを絵で（字は関係の短い言葉だけ） */
export function clueView(c: AClue): HTMLElement {
  switch (c.k) {
    case 'next': return h('span', { class: 'qa-clue' }, eventIcon(c.a), h('i', { class: 'qa-rel tight' }, '→'), eventIcon(c.b), h('small', null, t('quest.clue.next')));
    case 'before': return h('span', { class: 'qa-clue' }, eventIcon(c.a), h('i', { class: 'qa-rel' }, '…'), eventIcon(c.b), h('small', null, t('quest.clue.before')));
    case 'gap': return h('span', { class: 'qa-clue' }, eventIcon(c.a), h('i', { class: 'qa-rel' }, '→ ? →'), eventIcon(c.b), h('small', null, t('quest.clue.gap')));
    case 'pos': return h('span', { class: 'qa-clue' }, eventIcon(c.a), h('i', { class: 'qa-pos' }, String(c.p + 1)), h('small', null, t('quest.clue.pos', { n: c.p + 1 })));
    case 'half': return h('span', { class: 'qa-clue' }, eventIcon(c.a), h('i', { class: `qa-half ${c.first ? 'first' : 'second'}` }, h('b'), h('b'), h('b'), h('b'), h('b'), h('b'), h('b'), h('b')), h('small', null, t(c.first ? 'quest.clue.first' : 'quest.clue.second')));
  }
}

/** 並び（8 枚） */
export function orderView(order: number[], cls = ''): HTMLElement {
  return h('span', { class: `qa-order${cls ? ' ' + cls : ''}` }, order.map((e, i) => h('span', { class: 'qa-slot' }, h('small', null, String(i + 1)), eventIcon(e))));
}

/** 天秤の結果（左の皿・右の皿・重い側） */
export function weighView(w: NonNullable<QLog['w']>): HTMLElement {
  const sign = w.res > 0 ? '>' : w.res < 0 ? '<' : '=';
  return h('span', { class: 'qc-weigh' }, h('span', { class: 'qc-pan' }, w.l.map((x) => weightChip(x))), h('b', { class: `qc-sign r${w.res}` }, sign), h('span', { class: 'qc-pan' }, w.r.map((x) => weightChip(x))));
}

/** ログ 1 件（絵と数字。聞いた話は言った人の顔と「?」） */
export function logView(e: QLog, opts: { compact?: boolean } = {}): HTMLElement {
  const body: (Node | string | null)[] = [];
  if (e.clue) body.push(clueView(e.clue));
  else if (e.dud !== undefined) body.push(h('span', { class: 'qa-dud' }, t('quest.dud')));
  else if (e.order) body.push(orderView(e.order, 'small'), e.ok === undefined ? null : h('b', { class: e.ok ? 'q-ok' : 'q-ng' }, e.ok ? '○' : '×'));
  else if (e.mv) body.push(h('span', { class: 'qb-mv' }, h('span', { class: 'qb-num' }, String(e.mv.p)), h('i', null, '→'), colorChip(e.mv.c, e.mv.n), h('b', { class: e.mv.ok ? 'q-ok' : 'q-ng' }, e.mv.ok ? '○' : '×')));
  else if (e.rule) body.push(h('span', { class: 'qb-mv' }, colorChip(e.rule.c), h('i', null, '='), ruleChip(e.rule.r)));
  else if (e.w) body.push(weighView(e.w));
  else if (e.wt) body.push(h('span', { class: 'qc-wt' }, weightChip(C_IDS[e.wt.i]), h('i', null, '='), h('b', null, `${e.wt.g}g`)));
  const tag = e.src === 'heard' && e.from ? h('span', { class: 'q-from' }, face(e.from, 'q-from-face'), h('i', null, '?')) : e.src === 'note' ? h('span', { class: 'q-from mine' }, '✎') : null;
  return h('div', { class: `q-log${opts.compact ? ' compact' : ''} src-${e.src}` }, h('span', { class: `q-room r-${e.r}` }, e.r), tag, ...body);
}
