/**
 * 生活棟のリビングのスクリーン：監獄マッチの観戦（本人の指示 2026-11-28・2026-11-29）。
 * 速報は館内のスクリーン（ui/worldscreen.ts）の中だけに出す（2026-11-30 本人の指示：右に浮かぶ窓が会話のコマンドと重なるため、
 * 窓をやめて、競技名・状況・全員の順位と得点・出場者と観戦者をスクリーンに収めた）。
 * - 開催前：その日の監獄マッチの名前と紋章、開始の時刻（棟分けが決まってから、試合が始まるまで）。
 * - 開催中（18:00〜19:00、主人公が生活棟の日）：LIVE、出場者の顔、公開されている得点・途中経過。18:50 からは最終の得点順。
 *   最下位の印は出すが、脱落とは書かない（脱落は 19:00 の正式発表で確定する）。
 * - 終了後（19:00 の発表の後、その日のうち）：最終順位と、確定した脱落者。
 * 出すのは公開されている内容だけ（core/broadcast.ts。持ち札や選択などの非公開情報は記録していない）。
 * 見るかどうかで結果は変わらない（試合は 18:00 に先に最後まで進めてある）。参加者へ助言を送る操作はない。
 * スクリーンは自由時間の操作を止めない（時計は進み、歩ける）。リビングに戻ると、その時の最新が映っている。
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
import { getLang, t } from '../i18n/i18n';
import { emblem, face } from './art';
import { h } from './dom';
import { Sound } from '../audio/audio';
import { setScreenProvider } from './worldscreen';

let lastSoundKey = '';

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

const viewKey = (v: LivingView | null) => (!v ? '' : v.mode === 'live' ? `live:${v.match}:${v.at.shown}:${v.at.final}:${v.b.ranking.join(',')}` : v.mode === 'after' ? `after:${v.match}:${v.out ?? '-'}` : `before:${v.match}`);

/** 暫定の順位（同じ点は同じ順位） */
function ranks(vals: number[]): number[] {
  let rank = 0;
  let prev = NaN;
  return vals.map((v, i) => { if (v !== prev) { rank = i + 1; prev = v; } return rank; });
}

// ---------------- 館内のスクリーン（910×233） ----------------
// 1 行目：LIVE／結果の札・競技名（右上は、会話中に「人目あり・所持」の札が重なるので空けておく）
// 2 段目：出場者全員の札（順位・顔・名前・得点）。人数で 1〜3 段に並べ替え、はみ出さない
// 3 行目：いまの状況（途中経過・休憩・最終結果）、出場の人数、一緒に見ている人

const names = (s: GameState, ids: CharId[]) => ids.map((p) => shortName(s, p)).join(getLang() === 'ja' ? '、' : ', ');

/**
 * 競技側の途中経過の文（「ラウンド 2 / 3」「休憩（次はラウンド 2）」など。各競技の stage() が日本語で返す）を、
 * 日本語以外の時だけスクリーン用に置き換える。知らない言い回しは原文のまま。
 */
function stageText(label: string): string {
  if (getLang() === 'ja') return label;
  return label
    .replace(/^(休憩|相談)（次は(.+)）$/, (_, k: string, x: string) => `${k === '相談' ? 'Talk' : 'Break'} (next: ${x.trim()})`)
    .replace(/第 ?(\d+) ?巡/g, 'Turn $1')
    .replace(/(\d+) 巡目/g, 'Turn $1')
    .replace(/第 ?(\d+) ?問/g, 'Q$1')
    .replace(/ラウンド/g, 'Round').replace(/セット/g, 'Set').replace(/ステージ/g, 'Stage').replace(/ゲーム/g, 'Game')
    .replace(/記憶と回答/g, 'Memorize & answer').replace(/準備/g, 'Get ready').replace(/^終了$/, 'Finished')
    .replace(/　/g, ' · ');
}

/** リビングで速報を見ている人（主人公以外） */
function watchersOf(s: GameState): CharId[] {
  return actorsIn(s, 'dining').filter((a) => a.id !== 'hero' && a.goal?.note === 'watching').map((a) => a.id as CharId);
}

function screenContent(s: GameState, v: LivingView, watchers: CharId[]): HTMLElement {
  const name = engineOf(v.match).name;
  if (v.mode === 'before') {
    return h('div', { class: 'ws-bc before' },
      emblem(v.match, 'ws-emblem') ?? h('div', { class: 'ws-emblem none' }, '◆'),
      h('div', { class: 'ws-bc-text' },
        h('small', null, t('bc.todayPrison')),
        h('b', null, t('bc.match', { name })),
        h('span', null, t('bc.startsAt', { time: fmtClock(CLOCK.prison) })),
        h('span', { class: 'ws-bc-who' }, t('bc.players', { names: names(s, v.players) }))));
  }
  const tile = (id: CharId, no: number | null, val: string | null, tag: string | null, cls = '') =>
    h('div', { class: `ws-bc-p ${cls}` },
      h('i', { class: 'ws-bc-no' }, no !== null ? String(no) : ''),
      face(id, 'ws-bc-face'),
      h('span', { class: 'ws-bc-nm' }, shortName(s, id)),
      h('b', null, val ?? ''),
      tag ? h('em', null, tag) : null);
  let head: HTMLElement[];
  let stageEl: HTMLElement;
  let row: HTMLElement[];
  let players: CharId[];
  if (v.mode === 'live') {
    const { b, at } = v;
    players = b.players;
    let stage: string;
    let final = false;
    if (at.final) {
      stage = t('bc.screenFinal');
      final = true;
      row = b.ranking.map((p, i) => tile(p, i + 1, b.scores[p] !== undefined ? t('bc.points', { n: b.scores[p]! }) : null, i === b.ranking.length - 1 ? t('bc.lowest') : null, i === b.ranking.length - 1 ? 'last' : ''));
    } else if (at.snap?.standings) {
      stage = stageText(at.snap.label);
      const st = at.snap.standings;
      const rk = ranks(st.map((r) => r.v));
      const listed = new Set(st.map((r) => r.id));
      row = [...st.map((r, i) => tile(r.id, rk[i], t('bc.points', { n: r.v }), null)), ...b.players.filter((p) => !listed.has(p)).map((p) => tile(p, null, null, null))];
    } else {
      stage = at.snap ? stageText(at.snap.label) : t('bc.screenStart');
      row = b.players.map((p) => tile(p, null, null, null));
      if (at.snap) stage += `　${t('bc.screenNoScores')}`;
    }
    head = [h('span', { class: 'ws-live' }, 'LIVE'), h('b', null, t('bc.match', { name }))];
    stageEl = h('span', { class: `ws-bc-stage${final ? ' final' : ''}` }, stage);
  } else {
    players = v.ranking;
    head = [h('span', { class: 'ws-done' }, t('bc.resultTag')), h('b', null, t('bc.match', { name }))];
    stageEl = h('span', { class: 'ws-bc-stage final' }, t('bc.afterStage'));
    row = v.ranking.map((p, i) => tile(p, i + 1, v.scores[p] !== undefined ? t('bc.points', { n: v.scores[p]! }) : null, p === v.out ? t('bc.eliminated') : null, p === v.out ? 'out' : ''));
  }
  const n = row.length;
  // 6 人までは 1 段、7〜10 人は 2 段、11 人からは 3 段（1 段に並ぶ数を揃える。名前が切れない幅を保つ）
  const lines = n <= 6 ? 1 : n <= 10 ? 2 : 3;
  const cols = Math.ceil(n / lines);
  const foot = h('div', { class: 'ws-bc-foot' },
    stageEl,
    h('span', null, t('bc.screenPlayers', { n: players.length })),
    watchers.length ? h('span', { class: 'ws-bc-watch' }, t('bc.watchers', { names: names(s, watchers) })) : null);
  return h('div', { class: `ws-bc ${v.mode}` },
    h('div', { class: 'ws-bc-head' }, head),
    h('div', { class: `ws-bc-row${lines > 1 ? ' two' : ''}${lines > 2 ? ' three' : ''}`, style: `grid-template-columns: repeat(${cols}, ${lines > 1 ? 'minmax(0, 1fr)' : 'minmax(0, 150px)'})` }, row),
    foot);
}

setScreenProvider('dining', () => {
  const s = G.state;
  const v = s ? livingView(s) : null;
  if (!v || !s) return null;
  const watchers = v.mode === 'before' ? [] : watchersOf(s);
  const base = viewKey(v);
  // 途中経過が更新された時に小さく音を鳴らす（リビングで見ている時だけ。窓の頃と同じ）
  if (v.mode === 'live' && v.at.shown > 0 && lastSoundKey && lastSoundKey !== base && s.actors.hero.pos.room === 'dining') Sound.se(v.at.final ? 'result' : 'select');
  lastSoundKey = base;
  return { key: JSON.stringify([base, watchers, getLang()]), build: () => screenContent(s, v, watchers) };
});

/** スクリーンに速報が映っているか（調べた時の一言を変える） */
export function broadcastShowing(): boolean {
  const s = G.state;
  return !!s && !!livingView(s);
}
