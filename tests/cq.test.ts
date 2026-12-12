import { describe, expect, it } from 'vitest';
import { CQ, cqSubmit, cqValid, cqView, cqTick, cqConsensus, type QuizState } from '../src/matches/cq';
import { CATEGORIES, QUESTIONS, solve } from '../src/matches/cq_questions';
import { newGame, aliveIds } from '../src/core/state';
import { Rng } from '../src/core/rng';
import { newSlot, runToEndWatched } from '../src/core/runner';
const fresh = () => {
  const game = newGame({
    gender: 'm',
    name: '試験',
    difficulty: 'normal',
    seed: 31
  });
  game.day = 4;
  const ids = aliveIds(game).slice(0, 9);
  const s = CQ.init(ids, Rng.from(77), {
    priority: ids
  });
  return {
    game,
    ids,
    s
  };
};
const formed = () => {
  const x = fresh(),
    {
      s,
      ids
    } = x;
  for (let i = 0; i < 9; i += 3) {
    for (let k = 1; k < 3; k++) {
      cqSubmit(s, ids[i], {
        t: 'form',
        move: {
          t: 'invite',
          to: ids[i + k]
        }
      });
      cqSubmit(s, ids[i + k], {
        t: 'form',
        move: {
          t: 'reply',
          from: ids[i],
          yes: true
        }
      });
    }
  }
  return x;
};
const playing = () => {
  const x = formed();
  cqSubmit(x.s, x.ids[0], {
    t: 'enter'
  });
  return x;
};
function question(s: QuizState, team = 0, category = 'logic' as (typeof CATEGORIES)[number]) {
  if (s.teams[team].step === 'waiting') cqSubmit(s, s.teams[team].ids[0], {
    t: 'screen'
  });
  for (const id of s.teams[team].ids) cqSubmit(s, id, {
    t: 'category',
    category
  });
  if (s.teams[team].step === 'memorize') cqTick(s, 12000);
}
function answer(s: QuizState, team = 0, choices = [0, 0, 0]) {
  const g = s.teams[team];
  g.ids.forEach((id, i) => {
    cqSubmit(s, id, {
      t: 'answer',
      choice: choices[i]
    });
    cqSubmit(s, id, {
      t: 'lock'
    });
  });
  cqSubmit(s, g.ids[0], {
    t: 'confirm'
  });
  cqTick(s, 900);
  cqSubmit(s, g.ids[0], {
    t: 'door',
    choice: g.selected!
  });
}
describe('four-door DAY4', () => {
  it('waits for the screen command in every room without starting the question timer', () => {
    const {
        s
      } = playing(),
      g = s.teams[0];
    expect(g.step).toBe('waiting');
    cqTick(s, 180000);
    expect(g.step).toBe('waiting');
    expect(g.question).toBeNull();
    expect(cqValid(s, g.ids[0], {
      t: 'category',
      category: 'logic'
    })).toBe(false);
    question(s);
    answer(s);
    cqSubmit(s, g.ids[0], {
      t: 'next'
    });
    expect(g.step).toBe('waiting');
    cqTick(s, 180000);
    expect(g.question).toBeNull();
  });
  it('has twelve solvable questions, anonymous people and four choices', () => {
    const expected = [0, 0, 1, 2, 1, 3, 1, 3, 2, 1, 2, 3];
    expect(QUESTIONS).toHaveLength(12);
    QUESTIONS.forEach((q, i) => {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(solve(q)).toBe(expected[i]);
      expect(JSON.stringify(q)).not.toMatch(/レオン|マイク|クロエ|ヴィクター/);
    });
    for (const c of CATEGORIES) expect(QUESTIONS.filter(q => q.category === c)).toHaveLength(3);
  });
  it('keeps formation by consent and blocks premature entry', () => {
    const {
      s,
      ids
    } = fresh();
    expect(cqValid(s, ids[0], {
      t: 'enter'
    })).toBe(false);
    cqSubmit(s, ids[0], {
      t: 'form',
      move: {
        t: 'invite',
        to: ids[1]
      }
    });
    expect(s.formation.groups.find(g => g.includes(ids[0]))).toHaveLength(1);
    cqSubmit(s, ids[1], {
      t: 'form',
      move: {
        t: 'reply',
        from: ids[0],
        yes: false
      }
    });
    expect(s.formation.groups.find(g => g.includes(ids[0]))).toHaveLength(1);
    expect(formed().s.phase).toBe('entry');
  });
  it('opens only the selected door after raising the screen, scores once, and distinguishes individual answers', () => {
    const {
      s
    } = playing();
    question(s);
    const g = s.teams[0];
    g.ids.forEach((id, i) => {
      cqSubmit(s, id, {
        t: 'answer',
        choice: i === 0 ? 0 : 1
      });
      cqSubmit(s, id, {
        t: 'lock'
      });
    });
    cqSubmit(s, g.ids[0], {
      t: 'confirm'
    });
    expect(g.selected).toBe(1);
    expect(cqValid(s, g.ids[0], {
      t: 'door',
      choice: 1
    })).toBe(false);
    cqTick(s, 900);
    expect(cqValid(s, g.ids[0], {
      t: 'door',
      choice: 0
    })).toBe(false);
    cqSubmit(s, g.ids[0], {
      t: 'door',
      choice: 1
    });
    expect(g.correct).toBe(0);
    expect(s.p[g.ids[0]].correct).toBe(1);
    expect(s.p[g.ids[1]].correct).toBe(0);
    expect(cqValid(s, g.ids[0], {
      t: 'door',
      choice: 1
    })).toBe(false);
    cqSubmit(s, g.ids[0], {
      t: 'next'
    });
    expect(g.room).toBe(1);
  });
  it('rotates tie-breaking representative without changing personal responses', () => {
    const {
        s
      } = playing(),
      g = s.teams[0];
    g.ids.forEach((id, i) => s.p[id].choice = i);
    expect(cqConsensus(s, g)).toBe(0);
    g.room = 1;
    expect(cqConsensus(s, g)).toBe(1);
  });
  it('shows the fifth-room bulletin before question five using a synchronized four-question snapshot', () => {
    const {
      s
    } = playing();
    for (let n = 0; n < 4; n++) {
      for (let t = 0; t < 3; t++) {
        question(s, t, n < 3 ? 'logic' : 'number');
        answer(s, t);
        cqSubmit(s, s.teams[t].ids[0], {
          t: 'next'
        });
      }
    }
    cqTick(s, 1);
    expect(s.teams.every(g => g.step === 'bulletin' && g.room === 4)).toBe(true);
    expect(s.bulletin).toEqual(s.teams.map(g => g.history.filter(h => h.correct).length));
    const snapshot = [...s.bulletin!];
    cqSubmit(s, s.teams[0].ids[0], {
      t: 'next'
    });
    question(s, 0, 'number');
    answer(s, 0);
    expect(s.bulletin).toEqual(snapshot);
  });
  it('hides memory stimulus and question until their respective phases; never leaks other people’s memory', () => {
    const {
      s
    } = playing();
    question(s, 1, 'logic');
    const g = s.teams[0];
    cqSubmit(s, g.ids[0], {
      t: 'screen'
    });
    for (const id of g.ids) cqSubmit(s, id, {
      t: 'category',
      category: 'memory'
    });
    const preview = cqView(s, g.ids[0]);
    expect(preview.question!.options).toEqual([]);
    expect(preview.question!.prompt).not.toContain('鍵と同じ');
    expect('explanation' in preview.question!).toBe(false);
    cqSubmit(s, g.ids[1], {
      t: 'observe',
      rows: [['秘密の記憶']]
    });
    expect(cqView(s, g.ids[0]).p[g.ids[1]].memory).toBeNull();
    cqTick(s, 10000);
    const v = cqView(s, g.ids[0]);
    expect(v.question!.task).toMatchObject({
      rows: []
    });
    expect(v.question!.prompt).toContain('鍵と同じ');
    expect(v.progress[1].correct).toBeNull();
  });
  it('charges host only once, removes only a wrong choice, and allows refusal or zero balance without spending', () => {
    const {
      s,
      game
    } = playing();
    question(s);
    const g = s.teams[0],
      id = g.ids[0];
    game.actors[id].pieces = 2;
    cqSubmit(s, id, {
      t: 'hint'
    });
    expect(g.eliminated).toHaveLength(0);
    CQ.settle!(game, s);
    CQ.settle!(game, s);
    expect(game.actors[id].pieces).toBe(1);
    expect(g.eliminated).toHaveLength(1);
    expect(g.eliminated).not.toContain(solve(QUESTIONS[0]));
    expect(cqValid(s, id, {
      t: 'hint'
    })).toBe(false);
    const next = playing();
    question(next.s);
    const a = next.s.teams[0];
    cqSubmit(next.s, a.ids[0], {
      t: 'ask',
      to: a.ids[1]
    });
    cqSubmit(next.s, a.ids[1], {
      t: 'replyHint',
      yes: false
    });
    expect(next.s.payments).toHaveLength(0);
    next.game.actors[a.ids[0]].pieces = 0;
    cqSubmit(next.s, a.ids[0], {
      t: 'hint'
    });
    CQ.settle!(next.game, next.s);
    expect(a.eliminated).toHaveLength(0);
    expect(next.game.actors[a.ids[0]].pieces).toBe(0);
  });
  it('does not invent correct personal answers on time-out', () => {
    const {
      s
    } = playing();
    question(s);
    cqTick(s, 90000);
    const g = s.teams[0];
    cqTick(s, 900);
    cqSubmit(s, g.ids[0], {
      t: 'door',
      choice: g.selected!
    });
    expect(g.correct).toBe(0);
    expect(g.ids.map(id => s.p[id].correct)).toEqual([0, 0, 0]);
  });
  it('retains exact progress across JSON reload', () => {
    const {
      s
    } = playing();
    question(s);
    answer(s);
    const copy = JSON.parse(JSON.stringify(s));
    cqSubmit(s, s.players[0], {
      t: 'next'
    });
    cqSubmit(copy, s.players[0], {
      t: 'next'
    });
    expect(copy).toEqual(s);
  });
  it('awards pool shares by individual correctness, splits ties equally, and does not use arrival time', () => {
    const {
      s
    } = playing();
    s.teams.forEach((g, t) => {
      g.correct = 10 - t;
      g.step = 'finished';
    });
    const g = s.teams[0];
    g.ids.forEach((id, i) => s.p[id].correct = 9 - i);
    s.teams[2].step = 'feedback';
    s.teams[2].room = 9;
    cqSubmit(s, s.teams[2].ids[0], {
      t: 'next'
    });
    expect(g.ids.map(id => s.scores[id])).toEqual([12, 10, 8]);
    expect(s.teams[1].payout).toEqual([25 / 3, 25 / 3, 25 / 3]);
    expect(Object.values(s.scores).reduce((a, b) => a + b, 0)).toBeCloseTo(75);
  });
  it('shares team-tied reward slots equally', () => {
    const {
      s
    } = playing();
    s.teams.forEach(g => {
      g.correct = 6;
      g.step = 'finished';
    });
    s.teams[2].step = 'feedback';
    s.teams[2].room = 9;
    cqSubmit(s, s.teams[2].ids[0], {
      t: 'next'
    });
    for (const score of Object.values(s.scores)) expect(score).toBeCloseTo(25 / 3);
  });
  it('finishes with the shared runner over different seeds and after save/reload', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const game = newGame({
        gender: 'm',
        name: '確認',
        difficulty: seed % 2 ? 'normal' : 'hard',
        seed
      });
      game.day = 4;
      const slot = newSlot(game, 'cq', aliveIds(game).slice(0, 9), 'main');
      let n = 0;
      runToEndWatched(game, slot, () => {
        if (++n % 211 === 0) slot.state = JSON.parse(JSON.stringify(slot.state));
      });
      const s = slot.state as QuizState;
      expect(s.phase).toBe('done');
      expect(s.teams.map(g => g.history.length)).toEqual([10, 10, 10]);
      expect(s.teams.every(g => CATEGORIES.every(c => g.used[c] <= 3))).toBe(true);
      expect(CQ.ranking(s)).toHaveLength(9);
      expect(Object.values(s.scores).reduce((a, b) => a + b, 0)).toBeCloseTo(75);
      expect(n).toBeLessThan(30000);
    }
  }, 60000);
});
