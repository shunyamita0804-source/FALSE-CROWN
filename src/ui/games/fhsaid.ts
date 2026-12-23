/** フォールス・ハンド：聞いた色の答え合わせの表示（2026-12-23）。決まりは matches/fh_said.ts */
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import type { FhBout, FhColor, FhView } from '../../matches/fh';
import { saidChecks, saidOff, saidRecord, type SaidCheck } from '../../matches/fh_said';
import { h } from '../dom';
import { face } from '../art';
import type { MatchUi } from '../matchui';
import './fhsaid.css';

const cn = (c: FhColor) => t(`fh.color.${c}`);

/** 1 件の文：「青を出す」と言って、赤を出した */
export const saidText = (c: SaidCheck): string =>
  t(!c.shown ? 'lie.fhNone' : c.shown === c.said ? 'lie.fhSame' : 'lie.fhDiff', { said: cn(c.said), shown: c.shown ? cn(c.shown) : '' });

/** 自分の対戦で、相手が言った色と実際に出した色（札をめくった後に 1 つ置く）。聞いていない・2 人で色を約束した時（約束の表示が出る）は null */
export function fhSaidEl(v: FhView, bout: FhBout, ui: MatchUi): HTMLElement | null {
  const me = v.me;
  if (!me || (bout.a !== me && bout.b !== me)) return null;
  const q = bout.a === me ? bout.b : bout.a;
  const round = v.log.find((r) => r.bouts.includes(bout))?.round;
  const c = round === undefined ? undefined : saidChecks(v, me, round).find((x) => x.who === q && !x.dealt);
  return c ? h('div', { class: `fh-saidone${saidOff(c) ? ' off' : ''}` }, h('b', null, ui.name(q)), h('span', null, saidText(c))) : null;
}

/** ほかの人から聞いた色の答え合わせ（自分の対戦相手は上に出ているので除く）。無ければ null */
export function saidList(v: FhView, round: number, skip: CharId | null): HTMLElement | null {
  const list = v.me ? saidChecks(v, v.me, round).filter((c) => c.who !== skip) : [];
  if (!list.length) return null;
  return h('div', { class: 'fh-saidlist' }, h('small', { class: 'dim' }, t('lie.fhTitle')),
    list.map((c) => h('div', { class: `fh-saidrow${saidOff(c) ? ' off' : ''}` }, face(c.who, 'fh-mini'), h('span', null, saidText(c)))));
}

/** その人がこの試合で、言った色と違う札を出した回数（1 回でもあれば） */
export function saidBadge(v: FhView, q: CharId): HTMLElement | null {
  const r = v.me ? saidRecord(v, v.me, q) : { off: 0, of: 0 };
  return r.off ? h('span', { class: 'fh-broke' }, t('lie.fhCount', { n: r.off, of: r.of })) : null;
}

/** 端末の記録に並べる、前のラウンドまでの答え合わせ */
export const saidHistory = (v: FhView): { who: CharId; text: string; state: string }[] =>
  (v.me ? saidChecks(v, v.me) : []).reverse().map((c) => ({ who: c.who, text: saidText(c), state: t('fh.roundShort', { n: c.round + 1 }) }));
