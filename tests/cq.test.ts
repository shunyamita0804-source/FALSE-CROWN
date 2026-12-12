import { describe, it, expect } from 'vitest';
import { CQ, cqSubmit, cqValid, cqTick, cqView, cqConsensus, cqAi, type QuizState } from '../src/matches/cq';
import { QUESTIONS, CATEGORIES, solve } from '../src/matches/cq_questions';
import { permutations, matchesSeat } from '../src/matches/cq_bank';
import { cqCandidateScore, cqElectionVote } from '../src/matches/cq_team';
import { Rng } from '../src/core/rng';
import { newGame, aliveIds } from '../src/core/state';
import { buildCtx, newSlot, runToEndWatched } from '../src/core/runner';
const fresh = () => {
  const game = newGame({
    gender: 'm',
    name: '確認',
    difficulty: 'normal',
    seed: 48
  });
  game.day = 4;
  const ids = aliveIds(game).slice(0, 9),
    s = CQ.init(ids, Rng.from(733), {
      priority: ids
    });
  return {
    game,
    ids,
    s
  };
};
function form(s: QuizState, ids = s.players.slice(0, 3)) {
  for (const id of ids.slice(1)) {
    cqSubmit(s, ids[0], {
      t: 'form',
      move: {
        t: 'invite',
        to: id
      }
    });
    cqSubmit(s, id, {
      t: 'form',
      move: {
        t: 'reply',
        from: ids[0],
        yes: true
      }
    });
  }
  return s.teams.find(g => g.ids.includes(ids[0]))!;
}
function event(s: QuizState, team = 0) {
  const g = s.teams[team];
  for (let k = 0; k < 3; k++) cqSubmit(s, g.ids[0], {
    t: 'event'
  });
}
const playing = () => {
  const x = fresh(),
    g = form(x.s);
  event(x.s);
  for (const id of g.ids) cqSubmit(x.s, id, {
    t: 'voteLeader',
    candidate: g.ids[0]
  });
  event(x.s);
  cqSubmit(x.s, g.ids[0], {
    t: 'enter'
  });
  event(x.s);
  return {
    ...x,
    g
  };
};
function question(s: QuizState, team = 0, category = 'logic' as (typeof CATEGORIES)[number]) {
  const g = s.teams[team];
  cqSubmit(s, g.ids[0], {
    t: 'screen'
  });
  g.categoryChoice = category;
  cqTick(s, 9000);
  expect(g.step).toBe('study');
  cqTick(s, 90000);
  expect(g.step).toBe('answer');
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
describe('DAY4 team adventure', () => {
 it('does not publish an empty bulletin or finish before all three teams exist',()=>{const {s}=fresh();cqTick(s,1000);expect(s.bulletin).toBeNull();const g=form(s);g.step='feedback';g.room=10;cqSubmit(s,'hero',{t:'next'});expect(s.phase).not.toBe('done');});
  it('has 40 harder four-choice questions with unique public solutions and no cast names', () => {
    expect(QUESTIONS).toHaveLength(40);
    for (const c of CATEGORIES) expect(QUESTIONS.filter(q => q.category === c)).toHaveLength(10);
    for (const q of QUESTIONS) {
      expect(new Set(q.options).size, q.id).toBe(4);
      expect(solve(q), q.id).toBeGreaterThanOrEqual(0);
      expect(JSON.stringify(q)).not.toMatch(/レオン|マイク|クロエ/);
      if (q.task.kind === 'seating') {
        const t = q.task;
        expect(permutations(t.people).filter(p => t.clauses.every(c => matchesSeat(p, c)))).toHaveLength(1);
      }
      if (q.task.kind === 'memoryGrid') expect(q.task.cells).toHaveLength(30);
      if (q.task.kind === 'mosaic') expect(q.task.cells).toHaveLength(36);
    }
  });
  it('forms and elects a team before the other six have formed', () => {
    const {
        s,
        ids
      } = fresh(),
      g = form(s);
    expect(s.phase).toBe('forming');
    expect(s.teams).toHaveLength(1);
    expect(g.step).toBe('rally');
    event(s);
    g.ids.forEach(id => cqSubmit(s, id, {
      t: 'voteLeader',
      candidate: ids[1]
    }));
    expect(g.leader).toBe(ids[1]);
    event(s);
    expect(g.step).toBe('depart');
    cqSubmit(s, ids[0], {
      t: 'enter'
    });
    expect(g.entered).toBe(true);
    expect(g.step).toBe('arrival');
    expect(s.formation.groups.filter(g => g.length < 3)).toHaveLength(6);
  });
  it('does not let NPCs rush invitations in the grace period and prioritizes a hero invitation', () => {
    const {
        s,
        game,
        ids
      } = fresh(),
      id = ids[1],
      ctx = buildCtx(game, id, 'cq', Rng.from(1));
    const m = cqAi(cqView(s, id), ctx);
    expect(m.t === 'pulse' || m.t === 'form' && m.move.t !== 'invite').toBe(true);
    cqSubmit(s, 'hero', {
      t: 'form',
      move: {
        t: 'invite',
        to: id
      }
    });
    expect(cqAi(cqView(s, id), ctx)).toEqual({
      t: 'form',
      move: {
        t: 'reply',
        from: 'hero',
        yes: true
      }
    });
  });
  it('strong friendship/respect can elect the hero without any medal payment', () => {
    const {
        s,
        game,
        ids
      } = fresh(),
      g = form(s);
    s.standing = [...ids.slice(1), 'hero'];
    event(s);
    const ctx = buildCtx(game, ids[1], 'cq', Rng.from(2));
    ctx.friendship = id => id === 'hero' ? 100 : 0;
    ctx.respect = id => id === 'hero' ? 100 : 20;
    expect(cqElectionVote(cqView(s, ids[1]), ctx)).toBe('hero');
    expect(cqCandidateScore(cqView(s, ids[1]), ctx, 'hero')).toBeGreaterThan(cqCandidateScore(cqView(s, ids[1]), ctx, ids[2]));
    g.ids.forEach(id => cqSubmit(s, id, {
      t: 'voteLeader',
      candidate: 'hero'
    }));
    expect(g.leader).toBe('hero');
    expect(s.payments).toHaveLength(0);
  });
  it('standings and respect outweigh a small free campaign, while a paid campaign is one extra chance', () => {
    const {
        s,
        game,
        ids
      } = fresh(),
      g = form(s);
    event(s);
    cqSubmit(s, 'hero', {
      t: 'persuade',
      candidate: 'hero'
    });
    expect(cqValid(s, 'hero', {
      t: 'persuade',
      candidate: 'hero'
    })).toBe(false);
    game.actors.hero.pieces = 2;
    cqSubmit(s, 'hero', {
      t: 'campaign',
      candidate: 'hero'
    });
    CQ.settle!(game, s);
    CQ.settle!(game, s);
    expect(game.actors.hero.pieces).toBe(1);
    expect(g.influence.hero).toBe(14);
    expect(g.leader).toBeNull();
    expect(cqValid(s, 'hero', {
      t: 'campaign',
      candidate: 'hero'
    })).toBe(false);
    s.standing = ids;
    const ctx = buildCtx(game, ids[1], 'cq', Rng.from(2));
    ctx.respect = id => id === ids[1] ? 100 : 0;
    ctx.friendship = () => 0;
    expect(cqElectionVote(cqView(s, ids[1]), ctx)).toBe(ids[1]);
  });
  it('withdrawal and voting preserve only eligible candidates', () => {
    const {
        s
      } = fresh(),
      g = form(s);
    event(s);
    cqSubmit(s, 'hero', {
      t: 'withdraw'
    });
    expect(cqValid(s, g.ids[1], {
      t: 'voteLeader',
      candidate: 'hero'
    })).toBe(false);
  });
  it('uses the fixed captain for tied answers in every room', () => {
    const {
      s,
      g
    } = playing();
    g.leader = g.ids[2];
    g.ids.forEach((id, i) => s.p[id].choice = i);
    for (let room = 0; room < 10; room++) {
      g.room = room;
      expect(cqConsensus(s, g)).toBe(2);
    }
  });
  it('waits for the screen, hides choices for 90 seconds, then allows a 60-second answer', () => {
    const {
      s,
      g
    } = playing();
    cqTick(s, 200000);
    expect(g.step).toBe('waiting');
    cqSubmit(s, 'hero', {
      t: 'screen'
    });
    cqTick(s, 9000);
    expect(g.step).toBe('study');
    expect(cqView(s, 'hero').question!.options).toEqual([]);
    expect(cqValid(s, 'hero', {
      t: 'answer',
      choice: 0
    })).toBe(false);
    cqTick(s, 89999);
    expect(g.step).toBe('study');
    cqTick(s, 1);
    expect(g.step).toBe('answer');
    cqTick(s, 60000);
    expect(g.step).toBe('doors');
  });
  it('medal category designation is charged once and selects the payer choice', () => {
    const {
      s,
      g,
      game
    } = playing();
    cqSubmit(s, 'hero', {
      t: 'screen'
    });
    game.actors.hero.pieces = 2;
    cqSubmit(s, 'hero', {
      t: 'categoryBuy',
      category: 'memory'
    });
    CQ.settle!(game, s);
    CQ.settle!(game, s);
    expect(game.actors.hero.pieces).toBe(1);
    expect(g.categoryChoice).toBe('memory');
    expect(cqValid(s, 'hero', {
      t: 'categoryBuy',
      category: 'logic'
    })).toBe(false);
    cqTick(s, 3000);
    expect(g.question).toMatch(/^memory_a/);
  });
  it('category requests may be refused or paid by the requested NPC, never by the requester', () => {
    const {
        s,
        g,
        game
      } = playing(),
      to = g.ids[1];
    cqSubmit(s, 'hero', {
      t: 'screen'
    });
    const before = game.actors.hero.pieces;
    cqSubmit(s, 'hero', {
      t: 'categoryAsk',
      to
    });
    cqSubmit(s, to, {
      t: 'categoryReply',
      yes: false,
      category: 'logic'
    });
    expect(s.payments).toHaveLength(0);
    const other = g.ids[2];
    game.actors[other].pieces = 2;
    cqSubmit(s, 'hero', {
      t: 'categoryAsk',
      to: other
    });
    cqTick(s, 6500);
    cqSubmit(s, other, {
      t: 'categoryReply',
      yes: true,
      category: 'observation'
    });
    CQ.settle!(game, s);
    expect(game.actors[other].pieces).toBe(1);
    expect(game.actors.hero.pieces).toBe(before);
    expect(g.categoryChoice).toBe('observation');
  });
  it('memory observations are hidden after study and only the individual can read their memory', () => {
    const {
      s,
      g
    } = playing();
    cqSubmit(s, 'hero', {
      t: 'screen'
    });
    g.categoryChoice = 'memory';
    cqTick(s, 9000);
    const v = cqView(s, 'hero');
    expect(v.question!.prompt).not.toContain('列に置かれて');
    cqSubmit(s, g.ids[1], {
      t: 'observe',
      rows: [['1', '2']]
    });
    expect(cqView(s, 'hero').p[g.ids[1]].memory).toBeNull();
    cqTick(s, 90000);
    expect(cqView(s, 'hero').question!.task).toMatchObject({
      cells: []
    });
  });
  it('refuses wrong doors, increments the room once, and scores individuals separately', () => {
    const {
      s,
      g
    } = playing();
    question(s);
    const solution = solve(QUESTIONS.find(q => q.id === g.question)!);
    answer(s, 0, [solution, (solution + 1) % 4, (solution + 1) % 4]);
    expect(g.room).toBe(1);
    expect(g.step).toBe('feedback');
    expect(g.correct).toBe(0);
    expect(s.p.hero.correct).toBe(1);
    expect(cqValid(s, 'hero', {
      t: 'door',
      choice: g.selected!
    })).toBe(false);
    event(s);
    expect(g.step).toBe('waiting');
  });
  it('checks the selected door and screen lift before scoring', () => {
    const {
      s,
      g
    } = playing();
    question(s);
    for (const id of g.ids) {
      cqSubmit(s, id, {
        t: 'answer',
        choice: 1
      });
      cqSubmit(s, id, {
        t: 'lock'
      });
    }
    cqSubmit(s, 'hero', {
      t: 'confirm'
    });
    expect(cqValid(s, 'hero', {
      t: 'door',
      choice: 1
    })).toBe(false);
    cqTick(s, 900);
    expect(cqValid(s, 'hero', {
      t: 'door',
      choice: 0
    })).toBe(false);
    expect(cqValid(s, 'hero', {
      t: 'door',
      choice: 1
    })).toBe(true);
  });
  it('has an irreversible corridor and mid-event before the fifth-room bulletin', () => {
    const {
      s,
      g
    } = playing();
    for (let i = 0; i < 4; i++) {
      question(s);
      answer(s);
      event(s);
    }
    expect(g.room).toBe(4);
    expect(g.step).toBe('corridor');
    expect(cqValid(s, 'hero', {
      t: 'trail',
      exit: true
    })).toBe(false);
    cqSubmit(s, 'hero', {
      t: 'trail',
      exit: false
    });
    expect(g.step).toBe('midway');
    event(s);
    cqSubmit(s, 'hero', {
      t: 'trail',
      exit: true
    });
    expect(g.step).toBe('bulletin');
    expect(g.history).toHaveLength(4);
  });
  it('hint spends once and never eliminates the correct answer', () => {
    const {
      s,
      g,
      game
    } = playing();
    question(s);
    const answer = solve(QUESTIONS.find(q => q.id === g.question)!);
    game.actors.hero.pieces = 2;
    cqSubmit(s, 'hero', {
      t: 'hint'
    });
    CQ.settle!(game, s);
    CQ.settle!(game, s);
    expect(g.eliminated).toHaveLength(1);
    expect(g.eliminated).not.toContain(answer);
    expect(game.actors.hero.pieces).toBe(1);
  });
  it('JSON save/resume preserves event, captain, roulette, payments and results', () => {
    const {
      s,
      g,
      game
    } = playing();
    cqSubmit(s, 'hero', {
      t: 'screen'
    });
    cqSubmit(s, 'hero', {
      t: 'categoryBuy',
      category: 'number'
    });
    CQ.settle!(game, s);
    const copy = JSON.parse(JSON.stringify(s));
    cqTick(s, 3000);
    cqTick(copy, 3000);
    expect(copy).toEqual(s);
    expect(g.leader).toBe('hero');
  });
  it('finishes autonomous play via the shared runner with all teams scoring exactly 10 questions', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const game = newGame({
        gender: 'm',
        name: 'CPU',
        difficulty: 'normal',
        seed
      });
      game.day = 4;
      const slot = newSlot(game, 'cq', aliveIds(game).slice(0, 9), 'main');
      let n = 0;
      runToEndWatched(game, slot, () => {
        if (++n % 503 === 0) slot.state = JSON.parse(JSON.stringify(slot.state));
      });
      const s = slot.state as QuizState;
      expect(s.phase).toBe('done');expect(s.bulletin).toHaveLength(3);expect(cqView(s,'hero').phase).toBe('done');
      expect(s.teams.map(g => g.history.length)).toEqual([10, 10, 10]);
      expect(s.teams.every(g => g.leader && g.midpoint)).toBe(true);
      expect(Object.values(s.scores).reduce((a, b) => a + b, 0)).toBeCloseTo(75);
      expect(n).toBeLessThan(80000);
    }
  }, 120000);
});
