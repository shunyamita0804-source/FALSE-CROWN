/**
 * 個室で 2 人で話す時のコマンド（2026-12-23 本人。見本 https://claude.ai/artifact/8zH39JvWjzemjcmgXEWADG）。
 * - 上に「話題」（最大 5 つ、続きは「ほかの話題」）。押すと出し方が 1〜2 つ出て、選ぶと相手が答える。
 * - 下にいつも「雑談・メダル・組む」。今までのコマンドは全部この 3 つの中にある。
 * - 友好度が動いたら、その場で大きく数字を出す（上がる＝オレンジ、下がる＝水色）。会話の後に、全体のまとめを出す。
 * 結果は npc/topicPlay.ts、話題の一覧は core/topics.ts。台詞を出す・画面を閉じるのは ui/talk.ts（PairApi）。
 */
import './pairTopics.css';
import { Sound } from '../audio/audio';
import { addFriend, daily, FRIEND, friendOf, isTrueAlly } from '../core/friendship';
import { shortName } from '../core/state';
import { accountOf, arrowOf, otherOf, TOPIC, topicsFor, usesLeft, usesMax, type Topic, type WayId } from '../core/topics';
import type { GameState } from '../core/types';
import type { NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { playTopic, type Said } from '../npc/topicPlay';
import { day12, face, fieldArt, icon } from './art';
import { button, closeLayer, h, openLayer, panel, type Layer } from './dom';

/** 画面の側の用事（差し入れ・謝る など）と、下の段の中身 */
export interface PairItem { id: string; label: string; ic?: string; /** カードに出す題と絵（無ければ tp.act の題と ic） */ title?: string; pic?: HTMLElement | null; run: () => void | Promise<void>; /** まとめに書く理由（tp.why.*） */ why?: string }
export interface PairApi {
  s: GameState;
  npc: NpcId;
  root: () => HTMLElement;
  /** 台詞を順に出す（1 つの箱に 1 文。最後の文が出たら終わる） */
  play: (said: Said[]) => Promise<void>;
  closed: () => boolean;
  refresh: () => void;
  rebuild: () => void;
  acts: () => PairItem[];
  chat: () => PairItem[];
  medal: () => PairItem[];
  team: () => PairItem[];
  /** 同盟の仲間だけ */
  /** 同盟の仲間の時だけ。会話の途中で同盟を結んだら、その場で出せるように毎回聞く */
  consult: () => (() => void | Promise<void>) | null;
}

const art = (name: string, cls: string): HTMLElement | null => (name.startsWith('cmd_') || name.startsWith('topic_') ? day12(name, cls) ?? fieldArt(name, cls) : icon(name, cls));

/** 友好度の動きを、相手の絵の横に大きく出す（2 秒） */
export function friendFloat(root: HTMLElement, n: number): void {
  root.querySelector('.fr-float')?.remove();
  const el = h('div', { class: `fr-float ${n > 0 ? 'up' : 'dn'}`, 'aria-live': 'polite' }, h('small', null, t('fr.label')), h('b', null, n > 0 ? `+${n}` : `−${-n}`));
  root.append(el);
  window.setTimeout(() => el.remove(), 2100);
}

/** 数字の出ない知らせ */
function popNotes(root: HTMLElement, notes: string[]): void {
  root.querySelector('.pt-pops')?.remove();
  const el = h('div', { class: 'pt-pops', role: 'status' }, ...notes.map((x) => h('div', { class: 'pt-pop' }, x)));
  root.append(el);
  window.setTimeout(() => el.remove(), 2900);
}

export function createPairTopics(api: PairApi) {
  const { s, npc } = api;
  const start = { friend: friendOf(s, npc), medal: s.actors.hero.pieces, knows: new Set(Object.keys(s.actors.hero.knows)) };
  let last = start.friend;
  let acted = false;
  let sour = false;
  let ended = false;
  const log: { why: string; n: number }[] = [];
  /** いま開いている並び。null＝話題の一覧 */
  let view: { k: 'topic'; tp: Topic } | { k: 'act'; it: PairItem } | { k: 'sub'; items: PairItem[]; title: string } | null = null;
  let page = 0;
  /** NEW の印：会話の途中で増えた話題 */
  let known: Set<string> | null = null;

  /** 友好度が動いていたら、数字を出してまとめに書く */
  const settle = (why: string): void => {
    const now = friendOf(s, npc);
    const d = now - last;
    last = now;
    if (!d) return;
    const row = log.find((x) => x.why === why);
    if (row) row.n += d; else log.push({ why, n: d });
    api.refresh();
    friendFloat(api.root(), d);
  };

  const show = (v: typeof view) => { view = v; Sound.se('select'); api.rebuild(); };

  /** 前の用事が終わらないうちは、次の用事を始めない（2 つの話が重なって流れていた） */
  let running = false;
  const once = async (f: () => void | Promise<void>): Promise<boolean> => {
    if (running) return false;
    running = true;
    try { await f(); } finally { running = false; }
    return true;
  };
  const runItem = async (it: PairItem): Promise<void> => {
    const before = snapshot();
    if (!(await once(it.run))) return;
    if (snapshot() !== before) acted = true;
    if (api.closed() || ended) return;
    settle(it.why ?? 'other');
    view = null;
    api.rebuild();
  };
  /** 何かしたか（選ぶ窓を閉じただけの時は「話した」と数えない） */
  const snapshot = (): string => `${api.root().querySelector('.dlg-text')?.textContent}|${friendOf(s, npc)}|${s.actors.hero.pieces}|${s.deals.length}|${Object.keys(s.actors.hero.knows).length}`;

  const runWay = async (tp: Topic, way: WayId): Promise<void> => {
    if (running) return;
    acted = true;
    view = null;
    page = 0;
    const r = playTopic(s, npc, tp, way);
    if (r.sour) sour = true;
    settle(r.friend?.why ?? 'other');
    await once(() => api.play(r.said));
    if (api.closed() || ended) return;
    if (r.notes.length) popNotes(api.root(), r.notes);
    api.refresh();
    api.rebuild();
  };

  // ---------------- 文言 ----------------
  const wayLabel = (tp: Topic, w: WayId): { label: string; note: string } => {
    const e = tp.ev;
    const nm = (x?: string) => (x ? shortName(s, x as NpcId) : '');
    const v: Record<string, string> = { o: e && (e.a === npc || e.b === npc) ? nm(otherOf(e, npc)) : '', a: nm(tp.faces[0]), b: nm(tp.faces[1]) };
    let k: string = w;
    if (w === 'ask' && e?.how === 'aloud') k = 'askDeal';
    else if (w === 'probe' && e && e.day < s.day) k = 'probeY';
    else if (w === 'hit' && e && accountOf(s, e.id, npc)?.st !== 'N') k = 'hitTold';
    else if (w === 'arrow' || w === 'arrowTease') {
      const ar = arrowOf(s, npc);
      const o = w === 'arrow' ? ar?.picked.find((x) => x !== 'hero') : ar?.mutual.find((x) => x !== 'hero');
      if (o) v.o = nm(o);
      else if (w === 'arrow') k = 'arrowMe';
      else if (ar?.mutual.includes('hero')) k = 'arrowTeaseMe';
      else { k = 'arrowBy'; v.o = nm(ar?.pickedBy.find((x) => x !== 'hero')); }
    }
    return { label: t(`tp.w.${k}`, v), note: t(`tp.w.${w}.n`, v) };
  };

  // ---------------- 並び ----------------
  const card = (tag: string, title: string, pic: (HTMLElement | null)[], onclick: () => void, o: { hot?: boolean; fresh?: boolean; disabled?: boolean } = {}): HTMLElement => {
    const b = h('button', { class: `pt-card${o.hot ? ' hot' : ''}`, type: 'button', disabled: o.disabled },
      h('span', { class: 'pt-tag' }, tag), h('span', { class: 'pt-pic' }, ...pic), h('span', { class: 'pt-title' }, title), o.fresh ? h('i', { class: 'pt-new' }, t('tp.new')) : null);
    b.addEventListener('click', (ev) => { ev.stopPropagation(); if (!b.disabled) onclick(); });
    return b;
  };
  const wayBtn = (label: string, note: string, onclick: () => void): HTMLElement => {
    const b = h('button', { class: 'pt-way', type: 'button' }, h('b', null, label), h('small', null, note));
    b.addEventListener('click', (ev) => { ev.stopPropagation(); onclick(); });
    return b;
  };
  const cmd = (label: string, ic: string | undefined, onclick: () => void) => button([ic ? art(ic, 'ic') : null, label], onclick, { small: true });
  const back = () => button(t('tp.back'), () => { Sound.se('back'); view = null; api.rebuild(); }, { small: true, kind: 'ghost' });

  const count = (): HTMLElement => {
    const max = usesMax(s, npc), left = usesLeft(s, npc);
    return h('div', { class: 'pt-count hud-box', role: 'status', 'aria-label': `${t('tp.count')} ${left}/${max}` }, h('span', null, t('tp.count')), ...Array.from({ length: max }, (_, i) => h('i', { class: i < left ? 'on' : '' })));
  };

  function build(menu: HTMLElement): void {
    menu.classList.add('pt-menu');
    const root = api.root();
    root.querySelector('.pt-count')?.remove();
    root.append(count());
    if (view?.k === 'topic') {
      const { tp } = view;
      menu.append(h('div', { class: 'pt-ways' }, ...tp.ways.map((w) => { const x = wayLabel(tp, w); return wayBtn(x.label, x.note, () => void runWay(tp, w)); })), h('div', { class: 'pt-row' }, back()));
      return;
    }
    if (view?.k === 'act') {
      const { it } = view;
      menu.append(h('div', { class: 'pt-ways' }, wayBtn(it.id === 'gift' ? it.label : t(`tp.act.${it.id}`), `${t(`tp.act.${it.id}.n`)}（${t('tp.free')}）`, () => void runItem(it))), h('div', { class: 'pt-row' }, back()));
      return;
    }
    if (view?.k === 'sub') {
      menu.append(h('div', { class: 'pt-sub' }, ...view.items.map((it) => cmd(it.label, it.ic, () => void runItem(it)))), h('div', { class: 'pt-row' }, back()));
      return;
    }
    const left = usesLeft(s, npc);
    const tps = topicsFor(s, npc);
    const fresh = known;
    known = new Set([...(known ?? []), ...tps.map((x) => x.id)]);
    const acts = api.acts();
    // 回数を使い切った後は、回数の要らない用事を前に。それ以外は 急ぐ話題（食い違い・見たこと）→ 気がかり・持ち物 → 噂 の順に並べる
    const cards = [
      ...tps.map((tp) => ({ pri: tp.pri, free: false, el: () => card(tp.tag, tp.title, tp.faces.slice(0, 2).map((x) => face(x, 'pt-face')), () => show({ k: 'topic', tp }), { hot: tp.hot, fresh: !!fresh && !fresh.has(tp.id), disabled: left <= 0 }) })),
      ...acts.map((it) => ({ pri: it.id === 'sorry' ? 93 : it.id === 'gift' ? 75 : 58, free: true, el: () => card(t(`tp.tag.${{ gift: 'gift', meal: 'meal', personal: 'self' }[it.id] ?? 'act'}`), it.title ?? t(`tp.act.${it.id}.t`), [it.pic ? h('span', { class: 'pt-ic' }, it.pic) : it.ic ? art(it.ic, 'pt-ic') : face(npc, 'pt-face')], () => show({ k: 'act', it })) })),
    ].sort((x, y) => (left <= 0 ? Number(y.free) - Number(x.free) : 0) || y.pri - x.pri);
    const pages = Math.max(1, Math.ceil(cards.length / TOPIC.show));
    page %= pages;
    const shown = cards.slice(page * TOPIC.show, (page + 1) * TOPIC.show);
    menu.append(h('div', { class: 'pt-cards' }, ...(shown.length ? shown.map((c) => c.el()) : [])));
    const note = left <= 0 ? t('tp.empty') : cards.length ? '' : t('tp.none');
    if (note) menu.append(h('div', { class: 'pt-note' }, note));
    const consult = api.consult();
    const sub = (title: string, items: () => PairItem[]) => () => show({ k: 'sub', items: items(), title });
    menu.append(h('div', { class: 'pt-row' },
      pages > 1 ? cmd(t('tp.more'), undefined, () => { page++; Sound.se('page'); api.rebuild(); }) : null,
      cmd(t('tp.chat'), 'cmd_chat', sub(t('tp.chat'), api.chat)),
      cmd(t('tp.medal'), 'cmd_pieces', sub(t('tp.medal'), api.medal)),
      cmd(t('tp.team'), 'cmd_ally_propose', sub(t('tp.team'), api.team)),
      consult ? cmd(t('tp.consult'), 'cmd_ally_consult', () => void runItem({ id: 'consult', label: '', run: consult })) : null));
  }

  /** 会話を終える時：気まずく別れた時を除いて「2 人で話した」分の友好度（1 人 1 日 1 回） */
  function leaveGain(): void {
    ended = true;
    if (sour) return;
    addFriend(s, 'hero', npc, FRIEND.gain.pair, daily(s, 'pairTalk'));
    settle('talk');
  }

  /** 会話の後のまとめ */
  function recap(): Promise<void> {
    return new Promise((resolve) => {
      let layer: Layer;
      const now = friendOf(s, npc), sum = now - start.friend;
      const sg = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
      const got = Object.keys(s.actors.hero.knows).filter((k) => !start.knows.has(k)).map((k) => s.infos[k]).filter((i) => i && i.source !== 'public' && i.kind !== 'profile' && !i.tags.includes('account')).map((i) => i.text);
      const lo = Math.min(start.friend, now);
      const row = (label: string, n: number, cls = '') => h('div', { class: `pt-re-row ${cls}` }, h('span', null, label), h('b', { class: n < 0 ? 'dn' : n > 0 ? 'up' : '' }, sg(n)));
      const body = h('div', { class: 'pt-recap' },
        h('div', { class: 'pt-re-col' },
          h('div', { class: 'pt-re-head' }, face(npc, 'pt-face'), h('b', null, isTrueAlly(s, npc) ? t('tp.re.true') : t('tp.re.friend', { a: start.friend, b: now }))),
          h('div', { class: 'pt-re-bar' }, h('i', { style: `width:${lo}%` }), h('u', { class: sum < 0 ? 'dn' : '', style: `width:${Math.abs(sum)}%` })),
          ...(log.length ? [...log.map((x) => row(t(`tp.why.${x.why}`), x.n)), row(t('tp.re.total'), sum, 'total')] : [h('p', { class: 'dim' }, t('tp.re.none'))])),
        h('div', { class: 'pt-re-col' },
          h('h4', null, t('tp.re.got')),
          ...(got.length ? [...got.slice(0, 3).map((x) => h('p', null, x)), got.length > 3 ? h('p', { class: 'dim' }, t('tp.gotMore', { n: got.length - 3 })) : null] : [h('p', { class: 'dim' }, t('tp.re.gotNone'))]),
          start.medal !== s.actors.hero.pieces ? h('p', { class: 'pt-re-medal' }, t('tp.re.medal', { a: start.medal, b: s.actors.hero.pieces })) : null));
      const done = () => { closeLayer(layer); resolve(); };
      const el = h('div', { class: 'overlay pt-recap-ov' }, panel(t('tp.re.title', { name: shortName(s, npc) }), body, { cls: 'dialog', footer: button(t('tp.re.ok'), done, { kind: 'primary', autofocus: true }) }));
      layer = openLayer(el, { onCancel: done, pausesClock: true, name: 'pairrecap' });
    });
  }

  return { build, settle, leaveGain, recap, acted: () => acted, sour: () => sour, ended: () => ended };
}
