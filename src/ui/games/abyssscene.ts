/** 同点の次に、正解・完成の数 → かかった時間で決める競技 */
const BY_TIME = ['p01', 'p02', 'p04', 'p06', 'p08', 'p09', 'q02', 'q03', 'q05'];
/**
 * 奈落マッチの大事な場面の全画面（2026-12-23 本人：大事な場面・結果開示は 1 つずつ重みを持たせる）。
 * - ラウンドの終わり：前の順位で並べ、増えた点を下の人から 1 人ずつ出し、合計が増えてから行が入れ替わる（短く）。
 * - 競技の終わり：上の順位から決まっていき、最後の 2 人だけ残して溜め、最下位を出す。
 * 点・順位は競技の状態をそのまま見せるだけ。最下位が同点の時は「同点」と出し、決着は共通の決定戦に任せる。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { standRows } from '../../matches/stand_rows';
import { portraitUrl } from '../art';
import { h } from '../dom';
import type { MatchUi } from '../matchui';
import { playScene, sceneHint, type SceneStep } from './bigscene';
import './abyssscene.css';

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '+0');
const nameOf = (ui: MatchUi, id: CharId) => (id === 'hero' ? t('p05.you') : ui.name(id));

function roundStep(ui: MatchUi, rows: ReturnType<typeof standRows>, title: string, sub: string, stage: HTMLElement): SceneStep {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.before, r.after)));
  const wide = (n: number) => `width:${Math.max(0, (n / max) * 100)}%`;
  const low = Math.min(...rows.map((r) => r.after));
  const lows = rows.filter((r) => r.after === low);
  const line = rows.map((r) => {
    const no = h('b', { class: 'aby-no' }, String(r.from));
    const bar = h('i', { style: wide(r.before) });
    const sum = h('b', { class: 'aby-sum' }, String(r.before));
    const tag = r.after === low && lows.length < rows.length ? h('span', { class: 'aby-tag' }, t(lows.length > 1 ? 'abyss.tie' : 'abyss.last')) : null;
    const el = h('div', { class: `aby-row${r.id === 'hero' ? ' me' : ''}`, style: `--at:${r.at}` }, no, h('img', { src: portraitUrl(r.id, 'normal'), alt: '' }),
      h('b', { class: 'aby-name' }, nameOf(ui, r.id)), h('span', { class: 'aby-bar' }, bar), h('b', { class: `aby-gain${r.after === r.before ? ' none' : r.after < r.before ? ' down' : ''}` }, signed(r.after - r.before)), sum, tag);
    return { r, el, no, bar, sum };
  });
  const root = h('div', { class: 'aby-round' }, h('h2', null, title), sub ? h('p', { class: 'aby-sub' }, sub) : null, h('div', { class: 'aby-list', style: `--n:${rows.length}` }, ...line.map((l) => l.el)));
  const moved = rows.some((r) => r.next !== r.at);
  return {
    enter: () => { stage.replaceChildren(root); Sound.se('notice'); },
    beats: [
      ...[...line].reverse().map((l, i): [number, (fast: boolean) => void] => [i ? 270 : 480, (fast) => { l.el.classList.add('gained'); if (!fast) Sound.se(l.r.after > l.r.before ? 'chip' : 'click', { gap: 0 }); }]),
      [520, (fast) => {
        for (const l of line) { l.sum.textContent = String(l.r.after); l.bar.style.cssText = wide(l.r.after); if (l.r.after !== l.r.before) l.sum.classList.add('hit'); }
        if (!fast) Sound.se('chipsHit', { gap: 0 });
      }],
      [480, (fast) => {
        for (const l of line) { l.el.style.setProperty('--at', String(l.r.next)); l.no.textContent = String(l.r.to); }
        root.classList.add('moved');
        if (!fast && moved) Sound.se('shuffle', { gap: 0 });
      }],
      [440, (fast) => {
        root.classList.add('tags');
        for (const l of line) if (l.r.after === low && lows.length === 1) l.el.classList.add('low');
        if (!fast && lows.length === 1) Sound.se(lows[0].id === 'hero' ? 'fhxLose' : 'select', { gap: 0 });
      }],
    ],
    hold: 1300,
  };
}

/** 残りのラウンドと、主人公の瀬戸際の点差（最下位なら 1 つ上まで、そうでなければ最下位との差。2026-12-24） */
function edgeLine(ui: MatchUi, rows: ReturnType<typeof standRows>, left?: number): string {
  const out = left ? [left === 1 ? t('abyss.nextLast') : t('abyss.left', { n: left })] : [];
  const me = rows.find((r) => r.id === 'hero');
  if (me) {
    const rest = rows.filter((r) => r !== me).sort((a, b) => a.after - b.after);
    const low = rest[0];
    if (me.after === low.after) out.push(t('abyss.edgeTie', { name: ui.name(low.id) }));
    else out.push(t(me.after < low.after ? 'abyss.edgeDown' : 'abyss.edgeUp', { name: ui.name(low.id), n: Math.abs(me.after - low.after) }));
  }
  return out.join('　');
}

function finalStep(ui: MatchUi, groups: CharId[][], score: Record<string, number>, pts: string, stage: HTMLElement): SceneStep {
  const order = groups.flat();
  const lastGroup = groups[groups.length - 1];
  const even = lastGroup.length > 1;
  const card = order.map((id) => {
    const img = h('img', { src: portraitUrl(id, 'normal'), alt: '' });
    const at = groups.findIndex((g) => g.includes(id));
    const bottom = at === groups.length - 1;
    const no = 1 + groups.slice(0, at).reduce((n, g) => n + g.length, 0);
    const mark = h('b', { class: 'aby-mark' }, bottom ? t(even ? 'abyss.even' : 'abyss.bottom') : t('abyss.rank', { n: no }));
    return { id, img, bottom, el: h('div', { class: `aby-card${id === 'hero' ? ' me' : ''}` }, h('div', { class: 'aby-face' }, img, mark), h('b', { class: 'aby-name' }, nameOf(ui, id)), h('span', { class: 'aby-pts' }, t(pts, { n: score[id] ?? 0 }))) };
  });
  // 同点の人は一緒に出す。そうでなければ最後の 2 人を残す
  const keep = Math.min(card.length, Math.max(2, lastGroup.length));
  const early = card.slice(0, card.length - keep);
  const late = card.slice(card.length - keep);
  const show = (c: (typeof card)[number]) => {
    c.el.classList.add('on', c.bottom ? (even ? 'even' : 'bottom') : 'safe');
    c.img.src = portraitUrl(c.id, c.bottom ? (even ? 'wary' : 'sad') : 'smile');
  };
  // 顔は並び順で決まりが分からないように、参加順で置く
  // 点が同じなのに「1位」と「最下位」に分かれた時は、何で決まったかを書く（同点の次の基準は、競技ごとの ranking）
  const low = lastGroup[0], split = !even && order.some((id) => id !== low && score[id] === score[low]);
  const why = even ? t('abyss.evenNote') : split ? t(BY_TIME.includes(ui.slot.id) ? 'abyss.splitTime' : 'abyss.split') : ' ';
  const root = h('div', { class: 'aby-final' }, h('h2', null, t('abyss.final')), h('div', { class: 'aby-cards' }, ...ui.slot.players.flatMap((p) => card.filter((c) => c.id === p).map((c) => c.el))),
    h('p', { class: 'aby-note' }, why));
  return {
    enter: () => { stage.replaceChildren(root); Sound.se('fhxOpen', { gap: 0 }); },
    beats: [
      ...early.map((c, i): [number, (fast: boolean) => void] => [i ? 760 : 1000, (fast) => { show(c); if (!fast) Sound.se(i ? 'rank' : 'rankTop', { gap: 0 }); }]),
      [900, (fast) => { root.classList.add('wait'); for (const c of late) c.el.classList.add('hold'); if (!fast) Sound.se('fhxRoll', { gap: 0 }); }],
      [1500, (fast) => {
        root.classList.remove('wait');
        for (const c of late) { c.el.classList.remove('hold'); show(c); }
        root.classList.add('shut');
        if (!fast || !even) Sound.se(even ? 'fhxSame' : lastGroup[0] === 'hero' ? 'fhxLose' : 'cgxLand', { gap: 0 });
      }],
    ],
    hold: 'tap',
  };
}

/** 競技ごとに、最後に見せた時の点を覚える（画面を描き直しても、読み込み直しても、同じ結果を 2 回流さない） */
const SHOWN = new WeakMap<object, { pts: Record<string, number>; done: boolean }>();
const PLAYING = ['solve', 'quiz', 'play'];

/**
 * 奈落マッチの画面が描かれるたびに呼ぶ。ラウンドが終わって点が動いていれば、その結果を 1 回だけ流す。
 * replaying は、相手の手をまだ順に見せている間（見せ終わるまで結果を出さない）。
 * finalOnly は、点が 1 手ごとに見えている競技（途中経過は出さず、最後だけ流す）。
 */
export function abyssStand(ui: MatchUi, v: { players: CharId[]; phase: string }, totals: Record<string, number>, o: { replaying?: boolean; finalOnly?: boolean; title?: string; pts?: string; /** この後に残っているラウンドの数 */ left?: number } = {}): void {
  // 決勝・裏の遊びは同じ画面の部品を使うが、奈落マッチではない
  if (!/^[pq]\d\d$/.test(ui.slot.id)) return;
  const S = SHOWN.get(ui.slot);
  const done = v.phase === 'done';
  if (!S) { SHOWN.set(ui.slot, { pts: { ...totals }, done }); return; }
  if (o.replaying || PLAYING.includes(v.phase) || S.done) return;
  const changed = v.players.some((p) => S.pts[p] !== totals[p]);
  if (!changed && !done) return;
  const rows = standRows(v.players, S.pts, totals);
  S.pts = { ...totals };
  S.done = done;
  const stage = h('div', { class: 'aby-stage' });
  const steps: SceneStep[] = [];
  if (changed && !o.finalOnly) steps.push(roundStep(ui, rows, o.title ?? t('abyss.round'), done ? '' : edgeLine(ui, rows, o.left), stage));
  if (done) steps.push(finalStep(ui, ui.engine.ranking(ui.slot.state), totals, o.pts ?? 'abyss.pts', stage));
  if (!steps.length) return;
  const root = h('div', { class: 'aby' }, stage, sceneHint(t('scene.tap')));
  setTimeout(() => void playScene(root, steps, { name: done ? 'abyssFinal' : 'abyssRound', pause: true }), 0);
}
