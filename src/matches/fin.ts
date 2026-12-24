/**
 * DAY11 の決勝（id fin、docs/fin.md）。2 人で 3 競技（ヒット&ブロー・モンスターの盤上戦・直感の早解き勝負）を、くじの順に戦い、先に 2 勝した人が優勝。
 * メダル・相談・取引・アセンブルパズルの順位は使わない。引き分けは、それぞれの競技の中で決着まで続ける。
 * 主人公がいれば必ず左（0）に置く（画面を左右で入れ替えないため。先手はくじ）。
 */
import DATA from '../data/fin.json';
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import { t } from '../i18n/i18n';
import { FIN_HB, type HbMove, type HbState, type HbView } from './fin_hb';
import { FIN_MON, type MonMove, type MonState, type MonView } from './fin_mon';
import { FIN_RUSH, type RushMove, type RushState, type RushView } from './fin_rush';
import type { FinSub, Side } from './fin_util';
import type { MatchEngine } from './types';

export type FinGame = 'hb' | 'mon' | 'rush';
export const FIN_GAMES: FinGame[] = ['hb', 'mon', 'rush'];
export const FIN_NEED = DATA.approved.need;
const SUBS: Record<FinGame, FinSub<any, any, any>> = { hb: FIN_HB, mon: FIN_MON, rush: FIN_RUSH };

export type FinSubState = HbState | MonState | RushState;
export type FinSubView = HbView | MonView | RushView;
export type FinMove = HbMove | MonMove | RushMove;
export interface FinState {
  players: [CharId, CharId]; order: FinGame[]; idx: number; wins: [number, number];
  /** draw＝順番のくじ、intro＝競技の題と短い説明、play＝競技、won＝その競技の勝者 */
  phase: 'draw' | 'intro' | 'play' | 'won' | 'done';
  sub: FinSubState | null; results: { game: FinGame; winner: Side }[];
  only: FinGame | null; live: boolean; stage: string; serial: number; rng: { s: number };
}
export interface FinView extends Omit<FinState, 'sub' | 'rng'> { me: Side | null; sub: FinSubView | null }

const game = (s: Pick<FinState, 'order' | 'idx'>) => s.order[s.idx];
const need = (s: Pick<FinState, 'only'>) => (s.only ? 1 : FIN_NEED);
const mark = (s: FinState) => { s.stage = s.phase === 'play' ? `${s.serial}:${SUBS[game(s)].key(s.sub)}` : `${s.serial}`; };
function advance(s: FinState): void {
  s.serial++;
  if (s.phase === 'draw') s.phase = 'intro';
  else if (s.phase === 'intro') { s.phase = 'play'; s.sub = SUBS[game(s)].init(new Rng(s.rng), s.live); } else if (s.phase === 'won') {
    if (Math.max(...s.wins) >= need(s)) s.phase = 'done';
    else { s.idx++; s.sub = null; s.phase = 'intro'; }
  }
  if (!s.live && (s.phase as string) === 'intro') { advance(s); return; }
  mark(s);
}
/** 画面で遊ぶ時に呼ぶ（公開の間を「次へ」で進め、NPC の手を 1 つずつ見せる）。何度呼んでもよい */
export function finLive(s: FinState): void {
  if (s.live) return;
  s.live = true;
  if (s.sub) s.sub.live = true;
}

export const FIN: MatchEngine<FinState, FinMove, FinView> = {
  id: 'fin', kind: 'final', minPlayers: 2, maxPlayers: 2,
  get name() { return t('eng.fin.name'); },
  get summary() { return t('eng.fin.summary'); },
  get rules() { return Array.from({ length: 9 }, (_, i) => t(`fin.rules.${i}`)); },
  init(players, rng, opts) {
    const ps = [...players].sort((a, b) => Number(b === 'hero') - Number(a === 'hero')) as [CharId, CharId];
    const only = FIN_GAMES.find((g) => g === opts?.only) ?? null;
    const s: FinState = { players: ps, order: only ? [only] : rng.shuffle([...FIN_GAMES]), idx: 0, wins: [0, 0], phase: only ? 'intro' : 'draw', sub: null, results: [], only, live: false, stage: '0', serial: 0, rng: { s: rng.int(1, 2 ** 31) } };
    return s;
  },
  live: finLive,
  held: (s, p) => s.live && p !== 'hero',
  pending(s) {
    if (s.phase === 'done') return [];
    return s.phase === 'play' ? SUBS[game(s)].pending(s.sub).map((i) => s.players[i]) : [s.players[0]];
  },
  stage(s) {
    if (s.phase !== 'play') return { label: t(`fin.st.${s.phase}`) };
    return { label: SUBS[game(s)].label(s.sub), time: SUBS[game(s)].time(s.sub), deadline: true };
  },
  validate(s, p, m) {
    if (!m || !FIN.pending(s).includes(p)) return false;
    return s.phase === 'play' ? SUBS[game(s)].validate(s.sub, s.players.indexOf(p) as Side, m) : m.t === 'next';
  },
  defaultMove: (s, p) => (s.phase === 'play' ? SUBS[game(s)].fallback(s.sub, s.players.indexOf(p) as Side) : { t: 'next' }),
  submit(s, p, m) {
    if (!FIN.validate(s, p, m)) throw new Error('fin: 不正な手');
    if (s.phase !== 'play') { advance(s); return; }
    const e = SUBS[game(s)];
    e.submit(s.sub, s.players.indexOf(p) as Side, m);
    const w = e.winner(s.sub);
    if (w === null) { mark(s); return; }
    s.wins[w]++; s.results.push({ game: game(s), winner: w }); s.phase = 'won'; s.serial++;
    if (s.live) mark(s); else advance(s);
  },
  view(s, p) {
    const { sub, rng: _r, ...pub } = s, me = p === 'spectator' ? null : (s.players.indexOf(p) as Side);
    return { ...structuredClone(pub), me, sub: sub ? SUBS[game(s)].view(sub, me) : null };
  },
  ai: (v, ctx) => (v.phase === 'play' ? SUBS[game(v)].ai(v.sub, ctx) : { t: 'next' }),
  done: (s) => s.phase === 'done',
  scores: (s) => Object.fromEntries(s.players.map((p, i) => [p, s.wins[i]])) as Partial<Record<CharId, number>>,
  ranking: (s) => (s.wins[0] === s.wins[1] ? [[...s.players]] : s.wins[0] > s.wins[1] ? [[s.players[0]], [s.players[1]]] : [[s.players[1]], [s.players[0]]]),
};
/** その競技の NPC の手（画面が、その人の番に 1 手ずつ出す） */
export const finSub = (g: FinGame) => SUBS[g];

/** 1つの競技を取った人の一言：優勝が決まった・1勝1敗に追いついた・先に取った、を言い分ける */
export const finWinKey = (wins: [number, number], need: number): 'winAll' | 'even' | 'win' => (Math.max(...wins) >= need ? 'winAll' : wins[0] === wins[1] ? 'even' : 'win');
