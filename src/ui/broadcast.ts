/**
 * 生活棟のリビングのスクリーン：監獄マッチの観戦（本人の指示 2026-11-28・2026-11-29）。
 * スクリーン（館内の画面。ui/worldscreen.ts）と、スクリーンを調べると開く拡大の窓の 2 つで、同じ内容を出す。
 * - 開催前：その日の監獄マッチの名前と紋章、開始の時刻（棟分けが決まってから、試合が始まるまで）。
 * - 開催中（18:00〜19:00、主人公が生活棟の日）：LIVE、出場者の顔、公開されている得点・途中経過。18:50 からは最終の得点順。
 *   最下位の印は出すが、脱落とは書かない（脱落は 19:00 の正式発表で確定する）。
 * - 終了後（19:00 の発表の後、その日のうち）：最終順位と、確定した脱落者。
 * 出すのは公開されている内容だけ（core/broadcast.ts。持ち札や選択などの非公開情報は記録していない）。
 * 見るかどうかで結果は変わらない（試合は 18:00 に先に最後まで進めてある）。参加者へ助言を送る操作はない。
 * 窓は自由時間の操作を止めない（時計は進み、歩ける）。リビングを出るか「見るのをやめる」で閉じる。開き直すと、その時の最新を出す。
 */
import { G } from '../app/game';
import { broadcastAt, type Broadcast } from '../core/broadcast';
import { CLOCK, clockMinutes, fmtClock } from '../core/clock';
import { actorsIn } from '../world/sim';
import { engineOf } from '../core/runner';
import { aliveIds, shortName } from '../core/state';
import { prisonMatchId } from '../core/tournament';
import type { GameState } from '../core/types';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { emblem, face } from './art';
import { button, clear, closeLayer, h, openLayer, type Layer } from './dom';
import { Sound } from '../audio/audio';
import { setScreenProvider } from './worldscreen';

let layer: Layer | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let lastKey = '';

export type LivingView =
  | { mode: 'before'; match: string; players: CharId[] }
  | { mode: 'live'; match: string; b: Broadcast; at: ReturnType<typeof broadcastAt> }
  | { mode: 'after'; match: string; ranking: CharId[]; scores: Partial<Record<CharId, number>>; out: CharId | null };

/** いまリビングのスクリーンに出す内容（何も無ければ null：いつもの FALSE CROWN） */
export function livingView(s: GameState): LivingView | null {
  const b = s.broadcast;
  if (s.phase === 'watch' && b && b.day === s.day) return { mode: 'live', match: b.match, b, at: broadcastAt(b, clockMinutes(s)) };
  const id = prisonMatchId(s, s.day);
  if (!id) return null;
  const ranking = s.today.prisonRanking;
  if (ranking?.length) {
    // 19:00 の発表で確定した後だけ、脱落を出す
    const out = ranking[ranking.length - 1];
    return { mode: 'after', match: id, ranking, scores: s.today.prisonScores ?? {}, out: !s.actors[out]?.alive && s.actors[out]?.eliminatedDay === s.day ? out : null };
  }
  // 開催前：棟分けが決まり（メインマッチの順位が出た後）、監獄棟に 2 人以上いる日
  const players = aliveIds(s).filter((p) => s.actors[p].house === 'prison');
  if (s.today.mainRanking && players.length >= 2) return { mode: 'before', match: id, players };
  return null;
}

const viewKey = (v: LivingView | null) => (!v ? '' : v.mode === 'live' ? `live:${v.match}:${v.at.shown}:${v.at.final}` : v.mode === 'after' ? `after:${v.match}:${v.out ?? '-'}` : `before:${v.match}`);

/** 暫定の順位（同じ点は同じ順位） */
function ranks(vals: number[]): number[] {
  let rank = 0;
  let prev = NaN;
  return vals.map((v, i) => { if (v !== prev) { rank = i + 1; prev = v; } return rank; });
}

// ---------------- 館内のスクリーン（910×233） ----------------

function screenContent(s: GameState, v: LivingView): HTMLElement {
  const name = engineOf(v.match).name;
  if (v.mode === 'before') {
    return h('div', { class: 'ws-bc before' },
      emblem(v.match, 'ws-emblem') ?? h('div', { class: 'ws-emblem none' }, '◆'),
      h('div', { class: 'ws-bc-text' },
        h('small', null, t('bc.todayPrison')),
        h('b', null, t('bc.match', { name })),
        h('span', null, t('bc.startsAt', { time: fmtClock(CLOCK.prison) }))));
  }
  const tile = (id: CharId, no: number | null, val: string | null, tag: string | null, cls = '') =>
    h('div', { class: `ws-bc-p ${cls}` }, no !== null ? h('i', { class: 'ws-bc-no' }, String(no)) : null, face(id, 'ws-bc-face'), h('span', { class: 'ws-bc-nm' }, shortName(s, id)), val !== null ? h('b', null, val) : null, tag ? h('em', null, tag) : null);
  if (v.mode === 'live') {
    const { b, at } = v;
    let row: HTMLElement[];
    let stage: string;
    if (at.final) {
      stage = t('bc.final');
      row = b.ranking.map((p, i) => tile(p, i + 1, b.scores[p] !== undefined ? t('bc.points', { n: b.scores[p]! }) : null, i === b.ranking.length - 1 ? t('bc.lowest') : null, i === b.ranking.length - 1 ? 'last' : ''));
    } else if (at.snap?.standings) {
      stage = at.snap.label;
      const st = at.snap.standings;
      const rk = ranks(st.map((r) => r.v));
      row = st.map((r, i) => tile(r.id, rk[i], t('bc.points', { n: r.v }), null));
    } else {
      stage = at.snap ? at.snap.label : t('bc.screenStart');
      row = b.players.map((p) => tile(p, null, null, null));
    }
    return h('div', { class: 'ws-bc live' },
      h('div', { class: 'ws-bc-head' }, h('span', { class: 'ws-live' }, 'LIVE'), h('b', null, t('bc.match', { name })), h('span', { class: 'ws-bc-stage' }, stage)),
      h('div', { class: 'ws-bc-row' }, row));
  }
  return h('div', { class: 'ws-bc after' },
    h('div', { class: 'ws-bc-head' }, h('span', { class: 'ws-done' }, t('bc.resultTag')), h('b', null, t('bc.match', { name }))),
    h('div', { class: 'ws-bc-row' }, v.ranking.map((p, i) => tile(p, i + 1, v.scores[p] !== undefined ? t('bc.points', { n: v.scores[p]! }) : null, p === v.out ? t('bc.eliminated') : null, p === v.out ? 'out' : ''))));
}

setScreenProvider('dining', () => {
  const s = G.state;
  const v = s ? livingView(s) : null;
  return v && s ? { key: viewKey(v), build: () => screenContent(s, v) } : null;
});

// ---------------- 拡大の窓 ----------------

/** スクリーンを調べた時：映っている内容があれば拡大の窓を開く（無ければ false） */
export function broadcastOpen(): boolean {
  const s = G.state;
  if (!s || !livingView(s)) return false;
  if (layer) return true;
  const head = h('div', { class: 'bc-head' });
  const body = h('div', { class: 'bc-body' });
  const el = h('div', { class: 'bc-wrap' },
    h('div', { class: 'bc-panel' },
      head,
      body,
      h('div', { class: 'bc-foot' }, h('span', { class: 'small dim' }, t('bc.noAdvice')), button(t('bc.stop'), () => broadcastClose(), { small: true, kind: 'ghost' })),
    ),
  );
  layer = openLayer(el, { modal: false, pausesClock: false, name: 'broadcast' });
  lastKey = '';
  render(head, body);
  timer = setInterval(() => {
    const st = G.state;
    // リビングを出た、または映す内容が無くなった：閉じる（途中退出）
    if (!st || st.actors.hero.pos.room !== 'dining' || !livingView(st)) { broadcastClose(); return; }
    render(head, body);
  }, 400);
  return true;
}

export function broadcastClose(): void {
  if (timer) clearInterval(timer);
  timer = null;
  if (layer) closeLayer(layer);
  layer = null;
}

export function broadcastOpenNow(): boolean {
  return !!layer;
}

function render(head: HTMLElement, body: HTMLElement): void {
  const s = G.state!;
  const v = livingView(s);
  if (!v) return;
  const now = clockMinutes(s);
  const watchers = actorsIn(s, 'dining').filter((a) => a.id !== 'hero' && a.goal?.note === 'watching').map((a) => shortName(s, a.id));
  const key = JSON.stringify([viewKey(v), watchers]);
  if (key === lastKey) return;
  if (lastKey && v.mode === 'live' && v.at.shown > 0) Sound.se(v.at.final ? 'result' : 'select');
  lastKey = key;
  clear(head);
  head.append(
    v.mode === 'live' ? h('span', { class: 'bc-live' }, 'LIVE') : h('span', { class: 'bc-tag2' }, t(v.mode === 'before' ? 'bc.beforeTag' : 'bc.resultTag')),
    h('b', null, t('bc.title')));
  if (v.mode === 'live') head.append(h('span', { class: 'bc-tag' }, t('bc.provisional')));
  clear(body);
  const name = engineOf(v.match).name;
  body.append(h('div', { class: 'bc-match' }, emblem(v.match, 'bc-emblem'), t('bc.match', { name }), h('span', { class: 'small dim' }, `　${fmtClock(now)}`)));
  const li = (p: CharId, no: string, val: number | undefined, mark: string | null, cls = '') =>
    h('li', { class: cls }, h('span', { class: 'bc-no' }, no), face(p, 'bc-face'), h('span', { class: 'bc-name' }, shortName(s, p)), val !== undefined ? h('span', { class: 'bc-v' }, t('bc.points', { n: val })) : null, mark ? h('span', { class: 'bc-mark' }, mark) : null);
  if (v.mode === 'before') {
    body.append(
      h('div', { class: 'bc-stage' }, t('bc.beforeText', { time: fmtClock(CLOCK.prison) })),
      h('div', { class: 'bc-players small' }, t('bc.players', { names: v.players.map((p) => shortName(s, p)).join('、') })));
  } else if (v.mode === 'after') {
    body.append(h('div', { class: 'bc-stage final' }, t('bc.afterStage')));
    body.append(h('ol', { class: 'bc-rank' }, v.ranking.map((p, i) => li(p, String(i + 1), v.scores[p], p === v.out ? t('bc.eliminated') : null, p === v.out ? 'last' : ''))));
  } else {
    const { b, at } = v;
    body.append(h('div', { class: 'bc-players small' }, t('bc.players', { names: b.players.map((p) => shortName(s, p)).join('、') })));
    if (at.final) {
      body.append(h('div', { class: 'bc-stage final' }, t('bc.final')));
      body.append(h('ol', { class: 'bc-rank' }, b.ranking.map((p, i) => li(p, String(i + 1), b.scores[p], i === b.ranking.length - 1 ? t('bc.lowest') : null, i === b.ranking.length - 1 ? 'last' : ''))));
      if (b.notes.length) body.append(h('div', { class: 'small dim' }, b.notes.join('　')));
      body.append(h('div', { class: 'small' }, t('bc.finalNote')));
    } else if (!at.snap) {
      body.append(h('div', { class: 'bc-stage' }, t('bc.waiting')));
    } else {
      body.append(h('div', { class: 'bc-stage' }, t('bc.progress', { label: at.snap.label })));
      if (at.snap.standings) {
        const rk = ranks(at.snap.standings.map((r) => r.v));
        body.append(h('ol', { class: 'bc-rank' }, at.snap.standings.map((r, i) => li(r.id, String(rk[i]), r.v, null))));
        body.append(h('div', { class: 'small dim' }, t('bc.provRank')));
      } else body.append(h('div', { class: 'small dim' }, t('bc.noScores')));
    }
  }
  if (watchers.length) body.append(h('div', { class: 'small dim' }, t('bc.watchers', { names: watchers.join('、') })));
}
