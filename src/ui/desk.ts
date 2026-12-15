/**
 * 管理人の窓口の画面（受付室の受付台。どの競技でも使う共通の部品。core/desk.ts）。
 *
 * - 競技が HallHooks.desk で「売るもの」を渡す。ここは並べて、買った時の音と結果の見せ方だけを受け持つ。
 * - 買う前に「値段・中身・残りの回数」、買えない時は理由を出す（所持不足・このラウンドは買った など）。
 * - 払う音（メダル → 呼び鈴）→ 効き目が出た音（desk_effect）の順に鳴らす。効果音は効き目が出た時に必ず鳴らす（本人の依頼 2026-12-01）。
 */
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, h } from './dom';
import { portraitUrl } from './art';

export interface DeskItem {
  id: string;
  /** ボタンの名前（値段は画面側で足す） */
  label: string;
  /** 何が分かる・何が起きるか（短く） */
  detail: string;
  cost: number;
  /** 買えない理由（あれば押せない） */
  disabled?: string;
  /** 代金の無い受け取り（アウトブレイクの端末など）。値段を出さず、払う音も鳴らさない */
  free?: boolean;
}

export interface DeskHooks {
  /** いま窓口で買えるもの（この競技のもの） */
  items(): DeskItem[];
  /** 買う：払いと効き目まで済ませ、見せる結果を返す。払えなかった時は null */
  buy(id: string): HTMLElement | string | null;
  /** 窓口のあいさつを差し替える（代金の無い受け取りだけの時。メダルの説明を出さない。2026-12-11 ゲートの端末） */
  hello?: () => string;
  /** 受け取ったら結果の窓を出さずに閉じる（受け取った物は呼び出し側がすぐ見せる） */
  quick?: boolean;
}

/** 管理人の顔（受付係の絵。オブザーバーではない、その下で働く係員） */
const managerFace = () => h('img', { class: 'face lg desk-face', src: portraitUrl('reception_clerk'), alt: '' });

/** 受付台で、管理人に用件を言う */
export async function openDesk(d: DeskHooks, have: () => number, room: () => number = () => Infinity): Promise<void> {
  for (;;) {
    // 1 試合で窓口に使えるのは合計 3 枚まで（core/desk.ts、2026-12-15）。上限を超える品は押せない
    const left = room();
    const items = d.items().map((it) => (!it.free && !it.disabled && it.cost > left ? { ...it, disabled: t('desk.cap', { n: left }) } : it));
    const head = h('div', { class: 'desk-head' }, managerFace(), d.hello ? h('div', null, h('div', null, d.hello())) : h('div', null,
      h('div', null, t('desk.hello')),
      h('div', { class: 'dim small' }, t('desk.have', { n: have() }) + (Number.isFinite(left) ? t('desk.room', { n: left }) : '')),
      h('div', { class: 'dim small' }, t('desk.note'))));
    const pick = await choose<string | null>(t('desk.title'), head, [
      ...items.map((it) => ({ label: it.free ? it.label : t('desk.itemLabel', { label: it.label, n: it.cost }), value: it.id as string | null, kind: 'primary' as const, disabled: !!it.disabled, hint: it.disabled ?? it.detail })),
      { label: t('desk.bye'), value: null },
    ], { pauses: false, cancel: null, closeX: true });
    if (!pick) return;
    const it = items.find((x) => x.id === pick);
    if (!it) return;
    if (!it.free) Sound.se('coins');
    const res = d.buy(pick);
    if (res === null) { Sound.se('error'); await choose(t('desk.title'), t('desk.failed'), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true }); continue; }
    if (d.quick) return;
    Sound.se('deskBell');
    window.setTimeout(() => Sound.se('deskEffect'), 380);
    const again = await choose(t('desk.resultTitle', { label: it.label }), h('div', { class: 'desk-head' }, managerFace(), h('div', { class: 'desk-result' }, res)), [
      { label: t('common.close'), value: false, kind: 'primary' },
      { label: t('desk.more'), value: true },
    ], { pauses: false, cancel: false });
    if (!again) return;
  }
}
