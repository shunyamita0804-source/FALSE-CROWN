import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx, engineOf, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { t } from '../src/i18n/i18n';
import { CHECK_MAX, CHECK_PTS, DONE_PTS, type P06Result } from '../src/matches/p06';
import { P01 } from '../src/matches/p01';
import * as P2 from '../src/matches/p02';
import * as P3 from '../src/matches/p03';
import * as P4 from '../src/matches/p04';
import * as P5 from '../src/matches/p05';
import * as P6 from '../src/matches/p06';
import * as P8 from '../src/matches/p08';
import * as P9 from '../src/matches/p09';
import * as P10 from '../src/matches/p10';
import * as M3 from '../src/matches/m03';
import type { M02State } from '../src/matches/m02';
import type { M05State } from '../src/matches/m05';
import { m03BonusKey, p05Last, p10GamePts, p10Truce, splitKey, standLeft, standTitle } from '../src/ui/games/abyssfacts';
import { freshState } from './helpers';

/**
 * 奈落マッチ：画面の文（残り何回・見出し・同点の理由・直前の手・約束の残り・聞いた話・得点の説明）が、
 * 試合の状態と合っているか。種を変えて、主人公も NPC と同じ判断で最後まで戦わせる。
 */
const NPCS = ALL_IDS.filter((x) => x !== 'hero');
const TRUTH = Number(process.env.TRUTH ?? 0);
/** 画面が結果を出さない段階（abyssscene.ts の PLAYING と同じ） */
const PLAYING = ['solve', 'quiz', 'play'];

type V = { phase: string; totals?: Record<string, number>; scores?: Record<string, number>; results?: Record<string, unknown[]>; set?: number; game?: number; round: number };
interface Play { state: GameState; s: unknown; players: CharId[] }

/** 1 手ずつ進める。手のたびに step を呼ぶ */
function play(id: string, seed: number, n: number, step: (s: unknown, v: V) => void): Play {
  const state = freshState(seed);
  const players = ['hero', ...Rng.from(seed * 7 + n).shuffle([...NPCS]).slice(0, n - 1)] as CharId[];
  const slot = newSlot(state, id, players, 'prison');
  const eng = engineOf(id);
  step(slot.state, eng.view(slot.state, 'hero') as V);
  for (let k = 0; k < 5000 && !eng.done(slot.state); k++) {
    const p = eng.pending(slot.state)[0];
    const mv = eng.ai(eng.view(slot.state, p), buildCtx(state, p, id, rngOf(state)));
    eng.submit(slot.state, p, eng.validate(slot.state, p, mv) ? mv : eng.defaultMove(slot.state, p));
    step(slot.state, eng.view(slot.state, 'hero') as V);
  }
  expect(eng.done(slot.state), `${id} が終わらない`).toBe(true);
  return { state, s: slot.state, players };
}

/** 競技と人数（今の日程の候補。src/data/lineup.json の prison） */
const GAMES: [string, number[], number][] = [
  ['p01', [2, 3, 4], 4], ['p02', [2, 3, 4], 4], ['p03', [2, 3, 4], 3], ['p04', [2, 3, 4], 4], ['p05', [2, 3], 6], ['p06', [2, 3, 4], 3],
  ['p08', [2, 3, 4], 4], ['p09', [2, 3, 4], 4], ['q02', [2, 3, 4], 4], ['q03', [3, 4], 3], ['q05', [2, 4], 2],
];

describe('奈落マッチ：残りの回数と見出し', () => {
  for (const [id, ns, seeds] of GAMES) {
    it(`${id}：「残り N 回」「次が最後です」と見出しが、本当の進み方と合う`, () => {
      for (const n of ns) for (let seed = 1; seed <= (TRUTH || seeds); seed++) {
        const at: { left?: number; done: number; gap: number; title: string; end: boolean }[] = [];
        let rounds = 0, shown = 0;
        play(id, seed, n, (_s, v) => {
          rounds = id === 'p05' ? (v.phase === 'done' ? v.set! + 1 : v.set!) : v.results ? v.results.hero.length : (v as unknown as { last?: { round: number } | null }).last ? (v as unknown as { last: { round: number } }).last.round + 1 : 0;
          if (id === 'p01') rounds = Math.floor(((v as unknown as { answers: Record<string, unknown[]> }).answers.hero.length) / 2);
          if (PLAYING.includes(v.phase) || rounds === shown) return;
          at.push({ left: standLeft(id, v), done: rounds, gap: rounds - shown, title: standTitle(id, v.phase === 'done'), end: v.phase === 'done' });
          shown = rounds;
        });
        expect(at.length).toBeGreaterThan(1);
        for (const x of at) {
          if (!x.end) expect(x.left, `${id} ${n}人 種${seed} ${x.done}回目`).toBe(rounds - x.done);
          if (x.gap > 1) expect(x.title).not.toBe('abyss.round');
          if (x.end) expect(x.title).not.toBe('abyss.mid');
        }
      }
    }, 120_000);
  }
});

describe('奈落マッチ：同点の時に書く理由', () => {
  type Row = Record<string, unknown>;
  /** 正解・完成の数と、かかった時間（競技ごとの説明にある次の基準） */
  const count: Record<string, (r: Row) => number> = {
    p01: (r) => +!!r.ok, p02: (r) => r.correct as number, p04: (r) => r.hits as number, p06: (r) => +!!r.done, p08: (r) => +!!r.ok, p09: (r) => +!!r.perfect,
    q02: (r) => r.correct as number, q03: (r) => r.done as number, q05: (r) => +!!r.correct,
  };
  it('「正解や完成の数と、かかった時間の短さ」と書く競技は、本当にその順で決まる', () => {
    expect(Object.keys(count).every((id) => splitKey(id) === 'abyss.splitTime')).toBe(true);
    for (const id of ['p03', 'p05', 'p07', 'p10']) expect(splitKey(id)).toBe('abyss.split');
    for (const [id, f] of Object.entries(count)) {
      const eng = engineOf(id);
      const n = id === 'q05' ? 2 : 3;
      const { s, players } = play(id, 5, n, () => undefined);
      const st = s as Record<string, Record<string, Row[]>>;
      const rec = st.results ?? st.answers;
      // 点と数を全員同じにして、時間だけを変える → 速い人が上
      const base = rec[players[0]];
      players.forEach((p, i) => { rec[p] = base.map((r) => ({ ...r, ms: 1000 * (i + 1), okMs: 1000 * (i + 1), ...(Array.isArray(r.times) ? { times: (r.times as number[]).map((x) => (x >= 0 ? 1000 * (i + 1) : x)) } : {}) })); });
      const any = base.some((r) => f(r) > 0);
      const rank = eng.ranking(s);
      if (any) expect(rank.map((g) => g[0]), id).toEqual(players);
      // 点を同じにしたまま、数だけを 1 人多くする → その人が上（時間より先）
      const lastP = players[players.length - 1];
      const key = { p01: 'ok', p02: 'correct', p04: 'hits', p06: 'done', p08: 'ok', p09: 'perfect', q02: 'correct', q03: 'done', q05: 'correct' }[id]!;
      const k = base.findIndex((r) => typeof r[key] === 'number' || !r[key]);
      if (k >= 0) {
        const r = rec[lastP][k];
        r[key] = typeof r[key] === 'number' ? (r[key] as number) + 1 : true;
        expect(eng.ranking(s)[0], `${id} 数`).toEqual([lastP]);
      }
    }
  }, 120_000);
});

describe('21の攻防：帯の文と場', () => {
  it('直前の 1 枚の文に書いた合計が、場の合計と合う。次のセットの頭に、前のセットの札を出さない', () => {
    let fresh = 0;
    for (const n of [2, 3]) for (let seed = 1; seed <= (TRUTH || 12); seed++) {
      let first: CharId | null = null;
      const { players } = play('p05', seed, n, (s, v0) => {
        const st = s as P5.P05State, v = v0 as unknown as P5.P05View;
        first ??= v.toMove;
        const last = p05Last(v.log[v.log.length - 1], v.set);
        if (v.phase === 'play') {
          if (!last) { expect(v.total).toBe(0); expect(v.players.every((p) => v.hands[p].length === 9)).toBe(true); if (v.log.length) fresh++; }
          else expect(v.total).toBe(last.kind === 'add' ? last.total : 0);
          expect((P5.P05.defaultMove(st, v.toMove!) as { card: number }).card).toBe(Math.min(...v.hands[v.toMove!]));
        }
        for (const l of v.log.slice(-1)) {
          if (l.kind === 'hit') expect(l.total).toBe(P5.GOAL);
          if (l.kind === 'bust') expect(l.total).toBeGreaterThan(P5.GOAL);
        }
        // 休憩で決めた約束は、次のセットの話
        if (v.phase === 'break') for (const w of v.words) if (w.set === v.set) expect(v.log.some((l) => l.set === w.set)).toBe(false);
      });
      // 「くじの結果、先手は」＝並びの先頭
      expect(players).toContain(first);
    }
    expect(fresh).toBeGreaterThan(20);
    expect(t('p05.log.hit', { name: '', c: 1 })).toContain(`+${P5.HIT} 点`);
    expect(t('p05.log.bust', { name: '', c: 1, s: 1 })).toContain(`−${-P5.BUST} 点`);
    expect(t('p05.pvBust', { n: P5.BUST })).toContain(`−${-P5.BUST}`);
    expect(t('p05.pactNow', { name: '', target: '' })).toContain('次のセット');
  }, 120_000);
});

describe('最後の一手：約束とゲームごとの点', () => {
  it('取り合わない約束は、駒を取られたら「破れた」と出す。残りの巡と、ゲームごとの点も記録と合う', () => {
    let live = 0, broke = 0;
    for (let seed = 1; seed <= (TRUTH || 16); seed++) {
      let asked = '';
      play('p10', seed, 2, (s, v0) => {
        const st = s as P10.P10State, v = v0 as unknown as P10.P10View;
        // 休憩のたびに、守らない人どうしの約束を作る（守られない時の文を確かめる）
        const key = `${st.game}:${st.round}`;
        if (st.phase === 'break' && st.round > 0 && asked !== key && !(st.words ?? []).some((x) => x.kind === 'pact' && x.game === st.game && x.start === st.round)) {
          asked = key;
          (st.words ??= []).push({ id: 9000 + seed * 100 + st.log.length, game: st.game, start: st.round, kind: 'pact', from: st.players[0], to: st.players[1], n: 5, reply: 'yes', will: { [st.players[0]]: seed % 3 !== 0, [st.players[1]]: seed % 3 !== 1 } });
          return;
        }
        if (st.phase === 'play') {
          const tr = p10Truce(v);
          if (tr) {
            const span = v.log.filter((l) => l.game === v.game && l.round >= tr.word.start);
            const cap = span.find((l) => l.cap !== undefined);
            expect(tr.broken).toBe(cap ? cap.seat : null);
            expect(tr.left).toBe(tr.word.start + tr.word.n! - v.round);
            expect(tr.left).toBeGreaterThan(0);
            if (tr.broken === null) live++; else broke++;
          }
        }
        // 相手の手を順に見せている途中（記録の途中まで）でも、ゲームごとの点は、そこまでの点
        const l = v.log[v.log.length - 1];
        if (l) {
          const pts = p10GamePts(v.gamePts, l.points, l.game);
          expect(pts.length).toBe(l.game + 1);
          const sum = [0, 1].map((i) => v.log.filter((x) => x.game === l.game).reduce((a, x) => a + (x.kind === 'score' ? x.gain![i] : x.cap !== undefined && x.seat === i ? P10.CAP_PTS : 0), 0));
          expect(pts[l.game]).toEqual(sum);
        }
      });
    }
    expect(live).toBeGreaterThan(20);
    expect(broke).toBeGreaterThan(5);
  }, 120_000);
});

describe('ツイン・リンクとナンバー・リレーとフラッグ・フラッシュ', () => {
  it('+15 の理由は、相手のいる人は 2 人とも、いない人は自分が 3 問以上', () => {
    const got = { pair: 0, solo: 0 };
    for (const n of [3, 4]) for (let seed = 1; seed <= (TRUTH || 6); seed++) {
      const { s, players } = play('q03', seed, n, () => undefined);
      const R = (s as { results: Record<string, M3.M03Result[]> }).results;
      for (const p of players) R[p].forEach((r, i) => {
        const mate = r.partner ? R[r.partner][i] : null;
        const ok = r.done >= M3.PAIR_NEED && (!mate || mate.done >= M3.PAIR_NEED);
        expect(r.bonus).toBe(ok ? M3.PAIR_BONUS : 0);
        expect(m03BonusKey(r.partner)).toBe(mate ? 'm03.pairBonus' : 'm03.soloBonus');
        if (r.bonus) got[mate ? 'pair' : 'solo']++;
      });
    }
    expect(got.solo).toBeGreaterThan(0);
    expect(got.pair).toBeGreaterThan(0);
    for (const k of ['m03.pairBonus', 'm03.soloBonus']) expect(t(k)).toContain(`${M3.PAIR_NEED} 問以上`);
  }, 120_000);

  it('2 人のナンバー・リレーは、2 人が同じ目標を選ぶこともある（「別々の目標」と言い切らない）', () => {
    let same = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const { s, players: [a, b] } = play('q05', seed, 2, () => undefined);
      const R = (s as M05State).results;
      R[a].forEach((r, i) => { if (r.target === R[b][i].target) same++; });
    }
    expect(same).toBeGreaterThan(0);
    expect(t('m05.soloNote', { b: 10 })).not.toContain('別々');
  }, 120_000);

  it('出題者から聞いた話：休憩で聞いた「選ぶつもり」も印になる。嘘と書くのは、選んだ候補と違う時だけ', () => {
    let fromBreak = 0;
    for (const n of [3, 4]) for (let seed = 1; seed <= (TRUTH || 16); seed++) {
      play('q02', seed, n, (s, v0) => {
        const st = s as M02State, v = v0 as unknown as { phase: string; round: number; tip: number | null; setter: CharId };
        if (v.phase !== 'prep' || v.tip === null) return;
        const w = (st.words ?? []).filter((x) => x.round === v.round && x.card === v.tip && (x.from === 'hero' || x.to === 'hero'));
        if (!w.length) return;
        fromBreak++;
        // NPC が本心で言った候補は、そのまま選ばれる。違うのは、嘘をついた時だけ
        if (v.setter !== 'hero') expect(st.chosen[v.round] === v.tip).toBe(!w[w.length - 1].lie);
      });
    }
    expect(fromBreak).toBeGreaterThan(0);
    expect(t('m02.prepTip')).not.toContain('選んだ');
  }, 120_000);
});

describe('得点と説明の数字', () => {
  it('結果の欄の点と、正解の一例', () => {
    for (let seed = 1; seed <= (TRUTH || 4); seed++) {
      const a = play('p06', seed, 3, () => undefined).s as { results: Record<string, P06Result[]> };
      for (const r of Object.values(a.results).flat()) if (r.done) expect(r.points).toBeGreaterThanOrEqual(DONE_PTS); else expect(r.points).toBe(Math.min(CHECK_MAX, r.checks * CHECK_PTS));
      const b = play('p08', seed, 3, () => undefined).s as P8.P08State;
      b.scales.forEach((sc, i) => expect(P8.judge(sc, b.examples[i]).ok).toBe(true));
      for (const r of Object.values(b.results).flat()) if (!r.ok) expect(r.points).toBe(0);
      const c = play('p03', seed, 3, () => undefined).s as { results: Record<string, P3.P03Result[]> };
      for (const r of Object.values(c.results).flat()) expect(r.points).toBe(r.played * 2 + (r.cleared ? 8 : 0));
    }
  }, 120_000);

  it('遊び方の説明の数字が、いまの決まりと合う', () => {
    const has = (k: string, ...xs: (string | number)[]) => { for (const x of xs) expect(t(k), k).toContain(String(x)); };
    expect(P01.minPlayers).toBe(2);
    const show = P2.ROUND_SPECS.map((x) => x.showMs / 1000);
    has('tut.p02.p1', `${Math.min(...show)}〜${Math.max(...show)} 秒`);
    has('tut.p02.p3', `${P2.QUESTIONS} 問すべて`);
    has('tut.p03.p2', `${P3.MAX_REFRESH} 回まで`);
    has('tut.p04.p1', `${P4.SHOW_MS / 1000} 秒`);
    has('tut.p04.p4', `${P4.HIT} 点`, `−${P4.MISS} 点`, `+${P4.PERFECT}`);
    has('tut.p05.p2', `+${P5.HIT} 点`, `−${-P5.BUST} 点`);
    has('tut.p05.p4', `全 ${P5.SETS} セット`, `全 ${P5.SETS_DUEL} セット`);
    has('tut.p06.p4', `完成で ${P6.DONE_PTS} 点`, `最大 ${P6.TIME_PTS} 点`, `${P6.CHECK_PTS} 点`);
    has('tut.p08.p4', `全 ${P8.ROUNDS} ラウンド`, `各 ${P8.ROUND_MS / 1000} 秒`, `${P8.OK_PTS} 点`, `最大 ${P8.TIME_PTS} 点`);
    has('tut.p09.p4', `全 ${P9.ROUNDS} ラウンド`, `各 ${P9.ROUND_MS / 1000} 秒`, `${P9.OK_PTS} 点`, `最大 ${P9.TIME_PTS} 点`);
    has('tut.p10.p2', `${P10.CAP_PTS} 点`);
    has('tut.p10.p3', `${P10.CENTER_PTS} 点`);
    has('tut.p10.p4', `${P10.ROUNDS} 巡`, `${P10.GAMES} ゲーム`, `${P10.MOVE_MS / 1000} 秒`);
    // 鏡の決闘「後半の 2 ラウンドは、線が斜め」
    for (let seed = 1; seed <= 10; seed++) {
      const s = P9.P09.init(['hero', NPCS[0]] as CharId[], Rng.from(seed), {}) as P9.P09State;
      const slant = s.mirrors.map((m) => !['v', 'h'].includes(m.axis));
      expect(slant.filter(Boolean).length).toBe(2);
      expect(slant.slice(-3).filter(Boolean).length).toBe(2);
    }
  });
});
