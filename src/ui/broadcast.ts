/**
 * 生活棟のリビングのモニター：監獄マッチ速報（仮表示。正式の画面素材が届いたら差し替える）。
 * 自由時間の操作を止めない小さな窓（時計は進み続け、歩くこともできる）。リビングを出るか「見るのをやめる」で閉じる。
 * 出すのは公開されている途中経過・暫定順位・最終結果だけ（core/broadcast.ts）。参加者へ助言を送る操作はない。
 */
import { G } from '../app/game';
import { broadcastAt, type Broadcast } from '../core/broadcast';
import { clockMinutes, fmtClock } from '../core/clock';
import { actorsIn } from '../world/sim';
import { engineOf } from '../core/runner';
import { shortName } from '../core/state';
import { t } from '../i18n/i18n';
import { face } from './art';
import { button, clear, closeLayer, h, openLayer, type Layer } from './dom';
import { Sound } from '../audio/audio';

let layer: Layer | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let lastKey = '';

export function broadcastOpen(): void {
  const s = G.state;
  if (!s?.broadcast || layer) return;
  const body = h('div', { class: 'bc-body' });
  const el = h('div', { class: 'bc-wrap' },
    h('div', { class: 'bc-panel' },
      h('div', { class: 'bc-head' }, h('span', { class: 'bc-live' }, 'LIVE'), h('b', null, t('bc.title')), h('span', { class: 'bc-tag' }, t('bc.provisional'))),
      body,
      h('div', { class: 'bc-foot' }, h('span', { class: 'small dim' }, t('bc.noAdvice')), button(t('bc.stop'), () => broadcastClose(), { small: true, kind: 'ghost' })),
    ),
  );
  layer = openLayer(el, { modal: false, pausesClock: false, name: 'broadcast' });
  lastKey = '';
  render(body);
  timer = setInterval(() => {
    const st = G.state;
    // リビングを出た、または速報の時間が終わった：閉じる（途中退出）
    if (!st?.broadcast || st.phase !== 'watch' || st.actors.hero.pos.room !== 'dining') { broadcastClose(); return; }
    render(body);
  }, 400);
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

function render(body: HTMLElement): void {
  const s = G.state!;
  const b = s.broadcast as Broadcast;
  const now = clockMinutes(s);
  const at = broadcastAt(b, now);
  const watchers = actorsIn(s, 'dining').filter((a) => a.id !== 'hero' && a.goal?.note === 'watching').map((a) => shortName(s, a.id));
  const key = JSON.stringify([at.shown, at.final, watchers]);
  if (key === lastKey) return;
  if (lastKey && at.shown > 0) Sound.se(at.final ? 'result' : 'select');
  lastKey = key;
  clear(body);
  const name = engineOf(b.match).name;
  body.append(
    h('div', { class: 'bc-match' }, t('bc.match', { name }), h('span', { class: 'small dim' }, `　${fmtClock(now)}`)),
    h('div', { class: 'bc-players small' }, t('bc.players', { names: b.players.map((p) => shortName(s, p)).join('、') })),
  );
  if (at.final) {
    body.append(h('div', { class: 'bc-stage final' }, t('bc.final')));
    body.append(h('ol', { class: 'bc-rank' }, b.ranking.map((p, i) => h('li', { class: i === b.ranking.length - 1 ? 'last' : '' },
      h('span', { class: 'bc-no' }, String(i + 1)), face(p, 'bc-face'), h('span', { class: 'bc-name' }, shortName(s, p)),
      b.scores[p] !== undefined ? h('span', { class: 'bc-v' }, t('bc.points', { n: b.scores[p]! })) : null,
      i === b.ranking.length - 1 ? h('span', { class: 'bc-mark' }, t('bc.lowest')) : null))));
    if (b.notes.length) body.append(h('div', { class: 'small dim' }, b.notes.join('　')));
    body.append(h('div', { class: 'small' }, t('bc.finalNote')));
  } else if (!at.snap) {
    body.append(h('div', { class: 'bc-stage' }, t('bc.waiting')));
  } else {
    body.append(h('div', { class: 'bc-stage' }, t('bc.progress', { label: at.snap.label })));
    if (at.snap.standings) {
      // 暫定順位（同じ点は同じ順位）
      let rank = 0;
      let prev = NaN;
      body.append(h('ol', { class: 'bc-rank' }, at.snap.standings.map((r, i) => {
        if (r.v !== prev) { rank = i + 1; prev = r.v; }
        return h('li', null, h('span', { class: 'bc-no' }, String(rank)), face(r.id, 'bc-face'), h('span', { class: 'bc-name' }, shortName(s, r.id)), h('span', { class: 'bc-v' }, t('bc.points', { n: r.v })));
      })));
      body.append(h('div', { class: 'small dim' }, t('bc.provRank')));
    } else body.append(h('div', { class: 'small dim' }, t('bc.noScores')));
  }
  if (watchers.length) body.append(h('div', { class: 'small dim' }, t('bc.watchers', { names: watchers.join('、') })));
}
