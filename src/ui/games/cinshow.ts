/**
 * 新クラウン・インサイトの「画面の時間」と、会議室・ホールでの短いやり取り（2026-12-03 本人の試遊の指摘）。
 *
 * - お題の発表：問題が変わるたびに、ゲームホールの大型スクリーンへカメラを向け、スクリーンから画面いっぱいへ飛び出す板で一斉に見せる。
 *   その間は操作とコマンドを隠し、NPC はスクリーンを向いて止まる。最後に何人かが頭の上で反応する（「むずすぎだろ」など）。
 * - 段階の結果：会議室の大画面から飛び出す板で 3 チームの○×と自分のチームの答えを見せる（同じく操作を隠す）。
 * - 会議室に入った時の短いイベント：前の問題の振り返り（ほめる・責める・怪しむ）を、仲間の頭の上で 2〜3 言。
 * - 部屋を出入りする時の「どこ行くの？」（NPC どうし、主人公が聞かれる）。
 *
 * iPhone では会議室の壁の画面・ホールのスクリーンは小さいので、読ませる中身は飛び出す板に出す（アセンブルパズルの導入と同じ考え）。
 * 世界の中のスクリーンにも同じ物を映したままにする（あとで見返せる）。
 */
import { Sound } from '../../audio/audio';
import { shortName } from '../../core/state';
import type { GameState } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { tn } from '../../npc/speech';
import { STAGES, type CinState, type TeamId } from '../../matches/cin';
import { h } from '../dom';
import { screenRect } from '../worldscreen';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ホールの大型スクリーン（マス。asmbrief.ts と同じ） */
export const HALL_SCREEN = { x: 18.5, y: 4 };

let showing = 0;
/** 画面の時間（操作を隠す）。入れ子にしても最後に外れる */
export function showMode(on: boolean): void {
  showing = Math.max(0, showing + (on ? 1 : -1));
  document.body.classList.toggle('cin-show', showing > 0);
}
export const inShow = () => showing > 0;

/** 頭の上の吹き出し */
export function say(s: GameState, id: CharId, text: string, ms = 3600): void {
  const a = s.actors[id];
  if (a?.alive) a.bubble = { text, until: s.simTime + ms };
}

/**
 * スクリーンから画面いっぱいへ飛び出す板。hold の間見せて、スクリーンへ戻る。
 * 押すと少し早く閉じる（読み終えた人を待たせない）
 */
export async function popOut(body: HTMLElement, hold: number, cls = ''): Promise<void> {
  const vw = window.innerWidth, vh = window.innerHeight;
  const r = screenRect() ?? { left: vw * 0.4, top: vh * 0.12, width: vw * 0.2, height: vh * 0.1 };
  const w = Math.min(vw * 0.92, 760), hh = Math.min(vh * 0.8, 420);
  const big = { left: (vw - w) / 2, top: Math.max(12, (vh - hh) / 2 - vh * 0.04), width: w, height: hh };
  const place = (el: HTMLElement, q: { left: number; top: number; width: number; height: number }) => Object.assign(el.style, { left: `${q.left}px`, top: `${q.top}px`, width: `${q.width}px`, height: `${q.height}px` });
  const frame = h('div', { class: `cin-pop ${cls}` }, h('div', { class: 'cin-pop-body' }, body));
  const shade = h('div', { class: 'cin-pop-shade' });
  place(frame, r);
  document.body.append(shade, frame);
  Sound.se('phase');
  await wait(30);
  frame.classList.add('go');
  shade.classList.add('go');
  place(frame, big);
  let skip: () => void = () => {};
  const early = new Promise<void>((res) => { skip = res; });
  frame.addEventListener('click', () => skip());
  await Promise.race([wait(hold + 450), early.then(() => wait(0))]);
  frame.classList.remove('go');
  shade.classList.remove('go');
  place(frame, screenRect() ?? r);
  await wait(420);
  frame.remove();
  shade.remove();
}

/** 伏せ字の大きなマス */
function bigMask(mask: string): HTMLElement {
  return h('div', { class: 'cin-mask cin-pop-mask' }, [...mask].map((c) => h('span', { class: c === '○' ? 'tile' : 'tile open' }, c === '○' ? '' : c)));
}

/** お題の板（ホールの大型スクリーン） */
export function questionCard(st: CinState, mask: string, hint: string, team: TeamId | undefined): HTMLElement {
  return h('div', { class: 'cin-pop-q' },
    h('div', { class: 'cin-pop-head' }, t('cin.show.qHead', { n: st.qi + 1, max: st.qs.length })),
    bigMask(mask),
    h('div', { class: 'cin-pop-sub' }, t('cin.show.letters', { n: [...mask].length })),
    h('div', { class: 'cin-pop-hint' }, h('small', null, t('cin.show.hint1')), h('b', null, hint)),
    team ? h('div', { class: 'cin-pop-foot' }, t('cin.show.goRoom', { team })) : null);
}

/** 段階の結果の板（会議室の大画面） */
export function verdictCard(st: CinState, mine: TeamId | undefined): HTMLElement {
  const rows = (['A', 'B', 'C'] as TeamId[]).map((tm) => {
    const team = st.teams.find((x) => x.id === tm);
    const cells = Array.from({ length: STAGES }, (_, i) => {
      const x = team?.adopted.find((y) => y.stage === i + 1);
      return h('span', { class: `cin-vd ${x ? (x.ok ? 'ok' : 'ng') : ''}` }, x ? (x.ok ? '○' : '×') : '');
    });
    return h('div', { class: `cin-vrow cin-${tm.toLowerCase()}${tm === mine ? ' mine' : ''}` }, h('b', null, tm), ...cells);
  });
  const my = st.teams.find((x) => x.id === mine);
  const last = my?.adopted.find((y) => y.stage === st.stage);
  const head = t('cin.show.vHead', { n: st.qi + 1, st: st.stage });
  const res = !my ? '' : last ? t(last.ok ? 'cin.show.vOk' : 'cin.show.vNg', { text: last.text ?? t('cin.noAnswer') }) : my.status === 'solving' ? t('cin.show.vNone') : t('cin.show.vDone');
  const next = last && !last.ok && st.stage < STAGES ? t('cin.show.vNext') : '';
  return h('div', { class: 'cin-pop-v' },
    h('div', { class: 'cin-pop-head' }, head),
    h('div', { class: 'cin-board cin-pop-board' }, h('div', { class: 'cin-vrow head' }, h('b', null, ''), ...Array.from({ length: STAGES }, (_, i) => h('span', { class: 'cin-vd head' }, String(i + 1)))), ...rows),
    res ? h('div', { class: `cin-pop-res ${last?.ok ? 'ok' : 'ng'}` }, res) : null,
    next ? h('div', { class: 'cin-pop-sub' }, next) : null);
}

/** お題を見た反応（頭の上）。1 問目は多め、2 問目からは 2 人だけ（試合を長くしない） */
export function reactToQuestion(s: GameState, st: CinState, ids: NpcId[]): void {
  const n = st.qi === 0 ? 4 : 2;
  const pick = [...ids].sort((a, b) => hash(`${a}:${st.qi}`) - hash(`${b}:${st.qi}`)).slice(0, n);
  pick.forEach((id, i) => window.setTimeout(() => say(s, id, tn(`cin.react.${hash(`${id}>${st.qi}`) % 8}`, id), 3000), i * 650));
}

/**
 * 会議室に入った時の短いイベント：前の問題の振り返り（ほめる・責める・怪しむ）。
 * 材料は前の問題の推理信用度の動き（正解の採用・誤答の採用・嘘の報告）と、チームの正誤。主人公も話題になる
 */
export function roomOpener(s: GameState, st: CinState, myTeam: TeamId, mates: NpcId[], fast: boolean): { a: NpcId; textA: string; b: CharId; textB: string; c?: { id: NpcId; text: string } } | null {
  if (mates.length < 1) return null;
  const nm = (id: CharId) => shortName(s, id);
  const sorted = [...mates].sort((x, y) => hash(`${x}#${st.qi}`) - hash(`${y}#${st.qi}`));
  const speaker = sorted[0];
  const other = sorted[1] ?? speaker;
  if (st.qi === 0) return { a: speaker, textA: tn('cin.room.first.a', speaker), b: other, textB: tn('cin.room.first.b', other), c: sorted[2] ? { id: sorted[2], text: tn('cin.room.first.c', sorted[2]) } : undefined };
  const prevQ = st.qi - 1;
  const team = st.teams.find((x) => x.id === myTeam)!;
  const members = team.members;
  const log = st.creditLog.filter((x) => x.q === prevQ && members.includes(x.who));
  const liar = log.find((x) => x.kind === 'falseHint');
  const star = log.find((x) => x.kind === 'acceptedCorrect');
  const wrong = log.find((x) => x.kind === 'acceptedWrong');
  const pick = (exclude: CharId) => (sorted.find((x) => x !== exclude) ?? speaker);
  // 怪しむ（嘘の報告）が一番強い話題
  if (liar) {
    const a = pick(liar.who);
    const b: CharId = liar.who === 'hero' ? 'hero' : liar.who;
    return { a, textA: tn('cin.room.sus.a', a, { name: nm(liar.who) }), b, textB: b === 'hero' ? '' : tn('cin.room.sus.b', b as NpcId), c: (() => { const c = sorted.find((x) => x !== a && x !== liar.who); return c ? { id: c, text: tn('cin.room.sus.c', c) } : undefined; })() };
  }
  if (star) {
    const a = pick(star.who);
    return { a, textA: tn(fast ? 'cin.room.fast.a' : 'cin.room.star.a', a, { name: nm(star.who) }), b: star.who, textB: star.who === 'hero' ? '' : tn('cin.room.star.b', star.who as NpcId) };
  }
  if (wrong) {
    const a = pick(wrong.who);
    return { a, textA: tn('cin.room.wrong.a', a, { name: nm(wrong.who) }), b: wrong.who, textB: wrong.who === 'hero' ? '' : tn('cin.room.wrong.b', wrong.who as NpcId) };
  }
  return { a: speaker, textA: tn('cin.room.miss.a', speaker), b: other, textB: tn('cin.room.miss.b', other) };
}

/** 部屋を出る NPC と、仲間の「どこ行くの？」 */
export type Errand = 'buy' | 'gift' | 'tip' | 'step';
export function errandLines(s: GameState, who: NpcId, asker: NpcId | null, kind: Errand, lie: boolean): void {
  if (asker) say(s, asker, tn('cin.where.ask', asker), 2600);
  window.setTimeout(() => say(s, who, tn(lie ? `cin.where.lie.${hash(who) % 3}` : `cin.where.${kind}`, who), 3000), asker ? 1300 : 0);
}

export function hash(x: string): number { let v = 7; for (const c of x) v = (v * 31 + c.charCodeAt(0)) >>> 0; return v; }

export { wait };
