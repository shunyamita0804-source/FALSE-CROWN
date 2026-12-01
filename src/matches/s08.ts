/**
 * S08 腕立て勝負（監獄棟の運動の一角、2 人。2026-12-01 本人の選択「両方入れる」）
 * 2 人が同時に 20 秒、腕立てをする。動く印が下の枠に入った時に押すと 1 回。外すとふらついて少し止まる。回数の多い方の勝ち。
 * 回数ごとに枠が狭くなる（疲れ）。
 *
 * 主人公補正なし：主人公の回数は画面の操作そのもの。CPU は観察（動きの読み）から、人が遊んだ時と同じくらいの幅で回数が決まる。
 */
import type { CharId } from '../data/characters';
import type { Rng } from '../core/rng';
import { skill, sortGroups, type AiCtx, type MatchEngine } from './types';

export const S08_SEC = 20;
/** 動く印が上から下へ行って戻る 1 往復（ミリ秒）。回数が増えるほど少し遅くなる（疲れ） */
export const S08_PERIOD = 1150;
/** 下の枠の高さ（印の動く幅に対する割合）。回数ごとに狭くなる */
export const s08Zone = (reps: number) => Math.max(0.12, 0.3 - reps * 0.012);
export const s08Period = (reps: number) => S08_PERIOD + reps * 18;
export const S08_MAX = 40;

export type S08Move = { t: 'done'; reps: number } | { t: 'ok' };

export interface S08State {
  players: CharId[];
  reps: (number | null)[];
  phase: 'go' | 'show' | 'done';
  acks: boolean[];
  stage: string;
}

export interface S08View {
  self: CharId | 'spectator';
  me: number;
  players: CharId[];
  /** 結果が出るまで、ほかの人の回数は見えない */
  reps: (number | null)[];
  submitted: boolean;
  phase: S08State['phase'];
  acked: boolean;
}

function ai(v: S08View, ctx: AiCtx): S08Move {
  if (v.phase !== 'go') return { t: 'ok' };
  const ob = skill(ctx.stats.observation);
  const reps = Math.round(9 + 8 * ob + ctx.rng.gauss(0, 2.2 + ctx.noise * 2));
  return { t: 'done', reps: Math.max(3, Math.min(S08_MAX, reps)) };
}

export const S08: MatchEngine<S08State, S08Move, S08View> = {
  id: 's08',
  name: '腕立て勝負',
  kind: 'sub',
  minPlayers: 2,
  maxPlayers: 2,
  summary: '20 秒で腕立ての回数を競う。動く印が下の枠に入った時に押すと 1 回。',
  rules: [
    '2 人が同時に、20 秒間の腕立てをします。',
    '動く印が上下に動きます。印が下の枠に入った時に「押す」と 1 回。',
    '枠の外で押すと、ふらついて少しの間押せません。',
    '回数が増えるほど疲れて、枠が狭く、動きが少し遅くなります。',
    '回数の多い方の勝ち。同じなら引き分けです。',
  ],
  init(players, _rng: Rng) {
    return { players: [...players], reps: players.map(() => null), phase: 'go', acks: players.map(() => false), stage: 'go' };
  },
  pending(s) {
    if (s.phase === 'go') return s.players.filter((_, i) => s.reps[i] === null);
    if (s.phase === 'show') return s.players.filter((_, i) => !s.acks[i]);
    return [];
  },
  stage(s) {
    if (s.phase === 'done') return { label: '終了' };
    if (s.phase === 'show') return { label: '結果', time: 15_000 };
    return { label: '腕立て', time: 90_000 };
  },
  validate(s, p, m) {
    const i = s.players.indexOf(p);
    if (!m || i < 0) return false;
    if (s.phase === 'show') return m.t === 'ok' && !s.acks[i];
    return s.phase === 'go' && m.t === 'done' && s.reps[i] === null && Number.isInteger(m.reps) && m.reps >= 0 && m.reps <= S08_MAX;
  },
  defaultMove(s) {
    return s.phase === 'show' ? { t: 'ok' } : { t: 'done', reps: 0 };
  },
  submit(s, p, m) {
    if (!this.validate(s, p, m)) throw new Error(`s08: illegal move ${JSON.stringify(m)}`);
    const i = s.players.indexOf(p);
    if (m.t === 'ok') {
      s.acks[i] = true;
      if (s.acks.every(Boolean)) { s.phase = 'done'; s.stage = 'done'; }
      return;
    }
    s.reps[i] = m.reps;
    if (s.reps.every((r) => r !== null)) { s.phase = 'show'; s.stage = 'show'; }
  },
  view(s, p) {
    const me = p === 'spectator' ? -1 : s.players.indexOf(p);
    return { self: p, me, players: s.players, reps: s.phase === 'go' ? s.reps.map((r, i) => (i === me ? r : null)) : [...s.reps], submitted: me >= 0 && s.reps[me] !== null, phase: s.phase, acked: me >= 0 && s.acks[me] };
  },
  ai,
  done(s) {
    return s.phase === 'done';
  },
  scores(s) {
    return Object.fromEntries(s.players.map((p, i) => [p, s.reps[i] ?? 0]));
  },
  ranking(s) {
    return sortGroups(s.players, (p) => s.reps[s.players.indexOf(p)] ?? 0);
  },
};
