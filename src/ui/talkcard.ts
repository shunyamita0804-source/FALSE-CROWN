/**
 * 全競技共通の会話の札（設計メモ 2026-12-01、/mnt/project-files/talk_system_1201/）の画面の部品。
 *
 * - 札は 4 つの見出し（聞く／伝える／頼む・組む／約束）にまとめる。競技ごとに変わるのは札の中身だけ（HallCommand.head）。
 * - 1 枚の札は穴あきの文（「［誰］は［どこ］へ行くらしい」）。穴は「誰」と「どこ」の 2 つまで。
 *   穴を埋めると、送る前に出来上がった文を 1 行で見せる（composeCard）。
 * - 「誰に」の穴は無い（話しかけた相手が「誰に」）。
 */
import { Sound } from '../audio/audio';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { face } from './art';
import { button, clear, closeLayer, h, openLayer, type Child, type Layer } from './dom';
import { MANNERS, type Manner } from '../core/talkjudge';

/** 札の見出し（全競技で同じ 4 つ） */
export type TalkHead = 'ask' | 'tell' | 'deal' | 'promise';
export const TALK_HEADS: TalkHead[] = ['ask', 'tell', 'deal', 'promise'];
/** 見出しのアイコン（既存の会話アイコンを流用） */
export const HEAD_ICON: Record<TalkHead, string> = { ask: 'cmd_gate_ask', tell: 'rumor', deal: 'cmd_gate_coop', promise: 'cmd_promise_check' };

export interface WhereOpt<W extends string> { value: W; label: string; cls?: string; /** ボタンの下の小さな説明（例：定員 3・4 点） */ sub?: string }

export interface CardSpec<W extends string> {
  /** 札の名前（穴あきの文。例：「［誰］は［どこ］へ行くらしい」） */
  title: string;
  /** 「誰」の穴：選べる人（自分と相手は入れない） */
  who?: CharId[];
  /** 「どこ」の穴（選んだ「誰」で変わる時は関数で渡す。例：その人が次の手で行ける区域） */
  where?: WhereOpt<W>[] | ((who: CharId | null) => WhereOpt<W>[]);
  /** 名前の書き方 */
  name: (id: CharId) => string;
  /** 埋まった所までの文（送る前に見せる 1 行）。穴が空いている所は［誰］［どこ］のまま */
  sentence: (who: CharId | null, where: W | null) => string;
  /** 文の下の小さな注意（本当か嘘か、聞いた話の有無、相手が乗った時に起きること） */
  note?: (who: CharId | null, where: W | null) => Child;
  /** 「どこ」の穴の見出し（無ければ「どの門」） */
  whereLabel?: string;
  /** 送るボタンの文字 */
  send: string;
  /** 初めから選んでおく値 */
  init?: { who?: CharId; where?: W };
  /** 頼む・組む の札：口調の 3 択を出す（初めは「対等」。設計メモ 2.3） */
  manner?: boolean;
}

/**
 * 口調の 3 択（丁寧に頼む／対等に持ちかける／強く押す）。初めは「対等」。下に選んだ口調の得と代わりを 1 行で出す。
 * 札の画面（composeCard）にも、競技ごとの専用の画面（ゲートの協力の提案など）にも同じ物を置く。
 */
export function mannerRow(get: () => Manner, set: (m: Manner) => void): HTMLElement {
  const box = h('div', { class: 'tc-manner' });
  const draw = () => {
    clear(box);
    const cur = get();
    box.append(h('div', { class: 'req-lbl' }, t('tc.manner')),
      h('div', { class: 'req-gates tc-where' }, MANNERS.map((m) => button(t(`tc.manner.${m}`), () => { set(m); Sound.se('chip'); draw(); }, { small: true, cls: `tc-zone${cur === m ? ' on' : ''}` }))),
      h('div', { class: 'dim small tc-mnote' }, t(`tc.mannerNote.${cur}`)));
  };
  draw();
  return box;
}

/**
 * 穴あきの文を組む画面。返り値は埋めた値（やめたら null）。
 * 顔の列 → 門などのボタン → 出来上がった文の 1 行 → 送る、の順に並べる（最大 2 つの穴）。
 */
export function composeCard<W extends string>(spec: CardSpec<W>): Promise<{ who: CharId | null; where: W | null; manner?: Manner } | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    let who: CharId | null = spec.init?.who ?? (spec.who && spec.who.length === 1 ? spec.who[0] : null);
    let where: W | null = spec.init?.where ?? null;
    let manner: Manner = 'equal';
    const body = h('div', { class: 'tc-compose' });
    const done = (v: { who: CharId | null; where: W | null; manner?: Manner } | null) => { closeLayer(layer); resolve(v); };
    const ready = () => (!spec.who || !!who) && (!spec.where || !!where);
    const draw = () => {
      clear(body);
      if (spec.who) {
        body.append(h('div', { class: 'req-lbl' }, t('tc.who')), h('div', { class: 'tc-faces' }, spec.who.map((id) =>
          button([face(id), h('span', { class: 'nm' }, spec.name(id))], () => { who = id; Sound.se('chip'); draw(); }, { small: true, cls: `tc-face${who === id ? ' on' : ''}` }))));
      }
      const opts = typeof spec.where === 'function' ? spec.where(who) : spec.where;
      if (opts && where && !opts.some((o) => o.value === where)) where = null;
      if (opts) {
        body.append(h('div', { class: 'req-lbl' }, spec.whereLabel ?? t('tc.where')), h('div', { class: 'req-gates tc-where' }, opts.map((o) =>
          button(o.sub ? [h('span', { class: 'tc-wl' }, o.label), h('small', { class: 'tc-ws' }, o.sub)] : o.label, () => { where = o.value; Sound.se('chip'); draw(); }, { small: true, cls: `${o.cls ?? ''}${o.sub ? ' has-sub' : ''}${where === o.value ? ' on' : ''}` }))));
      }
      body.append(h('div', { class: 'tc-sentence' }, `「${spec.sentence(who, where)}」`));
      const note = spec.note?.(who, where);
      if (note) body.append(h('div', { class: 'dim small tc-note' }, note));
      if (spec.manner) body.append(mannerRow(() => manner, (m) => { manner = m; }));
      body.append(h('div', { class: 'row', style: 'gap:8px;justify-content:center;flex-wrap:wrap' },
        button(t('common.cancel'), () => done(null), { kind: 'ghost' }),
        button(spec.send, () => ready() && done({ who, where, ...(spec.manner ? { manner } : {}) }), { kind: 'primary', disabled: !ready() })));
    };
    draw();
    layer = openLayer(h('div', { class: 'overlay' }, h('div', { class: 'panel dialog tc-panel' }, h('div', { class: 'panel-title' }, spec.title), body)), { pausesClock: false, name: 'choose', onCancel: () => done(null) });
  });
}
