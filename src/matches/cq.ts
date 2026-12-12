/** DAY4 four-door quiz. Teams advance independently; state is JSON serializable. */
import { CC, ccAi, ccGroup, ccSubmit, ccTick, ccValid, type CcMove, type CcState } from './cc';
import { Rng, type RngState } from '../core/rng';
import type { CharId } from '../data/characters';
import type { AiCtx, MatchEngine } from './types';
import { transfer } from '../core/state';
import { cqNewTeam, cqElect, cqElectionVote } from './cq_team';
import conf from '../data/cq.json';
import { CATEGORIES, QUESTIONS, ALL_QUESTIONS, solve, type Category, type Question, type Task } from './cq_questions';
export const CQ_CONF = conf;
export const CQ_NAME = '四択の回廊（仮）';
export type Step = 'arrival' | 'rally' | 'council' | 'pledge' | 'depart' | 'study' | 'corridor' | 'midway' | 'waiting' | 'category' | 'memorize' | 'answer' | 'doors' | 'feedback' | 'bulletin' | 'finished';
export interface QuizPerson {
  choice: number | null;
  locked: boolean;
  categories: Category | null;
  correct: number;
  memory: string[][] | null;
  confidence: number;
  observed: boolean;
  next: number;
}
export interface QuizTeam {
  entered: boolean;
  leader: CharId | null;
  votes: Partial<Record<CharId, CharId>>;
  withdrawn: CharId[];
  influence: Partial<Record<CharId, number>>;
  persuaded: CharId[];
  campaigns: CharId[];
  eventIndex: number;
  midpoint: boolean;
  categoryChoice: Category | null;
  categoryBy: CharId | null;
  categoryRequest: {
    from: CharId;
    to: CharId;
  } | null;
  categoryDeclined: CharId[];
  rouletteAt: number;
  rolledCategory: Category | null;
  ids: CharId[];
  room: number;
  step: Step;
  at: number;
  used: Record<Category, number>;
  question: string | null;
  eliminated: number[];
  selected: number | null;
  hintUsed: boolean;
  correct: number;
  history: {
    question: string;
    answers: (number | null)[];
    choice: number;
    correct: boolean;
    solution: number;
  }[];
  request: {
    from: CharId;
    to: CharId;
  } | null;
  requestResolved: boolean;
  rejected: CharId[];
  payout: number[];
}
export interface QuizState {
  version: 1;
  standing: CharId[];
  phase: 'forming' | 'entry' | 'playing' | 'done';
  formation: CcState;
  players: CharId[];
  priority: CharId[];
  seed: RngState;
  t: number;
  teams: QuizTeam[];
  p: Record<string, QuizPerson>;
  scores: Record<string, number>;
  live: boolean;
  acted: CharId[];
  seq: number;
  bulletin: number[] | null;
  payments: {
    id: number;
    who: CharId;
    team: number;
    room: number;
    settled: boolean;
    paid: boolean;
    kind?: 'hint' | 'campaign' | 'category';
    candidate?: CharId;
    category?: Category;
  }[];
}
export type QuizMove = {
  t: 'event';
} | {
  t: 'voteLeader';
  candidate: CharId;
} | {
  t: 'withdraw';
} | {
  t: 'persuade';
  candidate: CharId;
} | {
  t: 'campaign';
  candidate: CharId;
} | {
  t: 'categoryBuy';
  category: Category;
} | {
  t: 'categoryAsk';
  to: CharId;
} | {
  t: 'categoryReply';
  yes: boolean;
  category: Category;
} | {
  t: 'trail';
  exit: boolean;
} | {
  t: 'form';
  move: CcMove;
} | {
  t: 'enter';
} | {
  t: 'screen';
} | {
  t: 'category';
  category: Category;
} | {
  t: 'observe';
  rows: string[][];
} | {
  t: 'answer';
  choice: number;
  confidence?: number;
} | {
  t: 'lock';
} | {
  t: 'confirm';
} | {
  t: 'door';
  choice: number;
} | {
  t: 'next';
} | {
  t: 'hint';
} | {
  t: 'ask';
  to: CharId;
} | {
  t: 'replyHint';
  yes: boolean;
} | {
  t: 'pulse';
};
export interface QuizView {
  phase: QuizState['phase'];
  formation: ReturnType<typeof CC.view> | null;
  me: CharId | null;
  t: number;
  team: QuizTeam | null;
  p: Record<string, QuizPerson>;
  question: Omit<Question, 'explanation'> | null;
  progress: {
    room: number;
    step: Step;
    correct: number | null;
  }[];
  bulletin: number[] | null;
  scores: Record<string, number>;
  paymentPending: boolean;
  standing: CharId[];
}
const qOf = (g: QuizTeam) => ALL_QUESTIONS.find(q => q.id === g.question)!;
export const cqTeam = (s: QuizState, id: CharId) => s.teams.find(g => g.ids.includes(id));
const change = (s: QuizState, g: QuizTeam, step: Step) => {
  g.step = step;
  g.at = s.t;
  s.seq++;
};
function reset(s: QuizState, g: QuizTeam) {
  g.question = null;
  g.eliminated = [];
  g.selected = null;
  g.hintUsed = false;
  g.request = null;
  g.requestResolved = false;
  g.rejected = [];
  for (const id of g.ids) {
    Object.assign(s.p[id], {
      choice: null,
      locked: false,
      categories: null,
      memory: null,
      observed: false,
      confidence: 0
    });
  }
}
function beginQuestion(s: QuizState, g: QuizTeam) {
  const selected = g.categoryChoice ?? g.rolledCategory ?? CATEGORIES[new Rng(s.seed).int(0, 3)];
  const pool = QUESTIONS.filter(q => q.category === selected);
  g.question = pool[g.used[selected]++ % pool.length].id;
  change(s, g, 'study');
}
export function cqConsensus(s: QuizState, g: QuizTeam): number {
  const choices = g.ids.map(id => s.p[id].choice);
  const counts = [0, 1, 2, 3].map(i => choices.filter(c => c === i).length);
  const max = Math.max(...counts);
  const lead = choices[g.leader ? g.ids.indexOf(g.leader) : g.room % 3];
  if (lead !== null && counts[lead] === max) return lead;
  return counts.indexOf(max);
}
function finish(s: QuizState) {
  if(s.teams.length!==3||!s.teams.every(g=>g.step==='finished'))return;
  const sorted = [...s.teams].sort((a, b) => b.correct - a.correct);
  for (const g of sorted) {
    const ties = sorted.filter(h => h.correct === g.correct),
      start = sorted.findIndex(h => h.correct === g.correct);
    const slots = [0, 1, 2].map(i => ties.reduce((n, _, j) => n + conf.approved.shares[start + j][i], 0) / ties.length);
    const members = [...g.ids].sort((a, b) => s.p[b].correct - s.p[a].correct);
    for (const id of members) {
      const same = members.filter(x => s.p[x].correct === s.p[id].correct),
        at = members.findIndex(x => s.p[x].correct === s.p[id].correct);
      s.scores[id] = same.reduce((n, _, j) => n + slots[at + j], 0) / same.length;
    }
    g.payout = g.ids.map(id => s.scores[id]);
  }
  s.phase = 'done';
  s.seq++;
}
export function cqUpgrade(s: QuizState) {
  s.standing ??= [];
  for (const g of s.teams) if (g.entered === undefined) {
    const old = {
      ...g
    };
    Object.assign(g, cqNewTeam(g.ids, s.t), old, {
      entered: true,
      leader: g.ids[0]
    });
  }
}
export function cqValid(s: QuizState, id: CharId, m: QuizMove): boolean {
  cqUpgrade(s);
  if (!s.players.includes(id) || !m || typeof m.t !== 'string') return false;
  if (m.t === 'pulse') return s.phase !== 'done';
  if (m.t === 'form') return !cqTeam(s, id) && s.formation.phase === 'forming' && ccValid(s.formation, id, m.move);
  if (m.t === 'enter') return cqTeam(s, id)?.step === 'depart';
  const g = cqTeam(s, id);
  if (s.phase === 'done' || !g) return false;
  const p = s.p[id];
  switch (m.t) {
    case 'event':
      return ['arrival', 'rally', 'pledge', 'midway', 'feedback'].includes(g.step);
    case 'voteLeader':
      return g.step === 'council' && g.ids.includes(m.candidate) && !g.withdrawn.includes(m.candidate);
    case 'withdraw':
      return g.step === 'council' && !g.withdrawn.includes(id) && g.withdrawn.length < 2;
    case 'persuade':
      return g.step === 'council' && g.ids.includes(m.candidate) && !g.persuaded.includes(id);
    case 'campaign':
      return g.step === 'council' && g.ids.includes(m.candidate) && !g.campaigns.includes(id) && !s.payments.some(x => !x.settled && x.team === s.teams.indexOf(g));
    case 'categoryBuy':
      return g.step === 'category' && !g.categoryChoice && s.t - g.at < 6000 && CATEGORIES.includes(m.category) && !s.payments.some(x => !x.settled && x.team === s.teams.indexOf(g));
    case 'categoryAsk':
      return g.step === 'category' && !g.categoryChoice && !g.categoryRequest && s.t - g.at < 6000 && g.ids.includes(m.to) && m.to !== id && !g.categoryDeclined.includes(m.to);
    case 'categoryReply':
      return g.step === 'category' && g.categoryRequest?.to === id && CATEGORIES.includes(m.category);
    case 'trail':
      return g.step === 'corridor' && (!m.exit || g.midpoint);
    case 'screen':
      return g.step === 'waiting';
    case 'category':
      return false;
    case 'observe':
      return (g.step === 'study' || g.step === 'memorize') && !p.observed && Array.isArray(m.rows);
    case 'answer':
      return g.step === 'answer' && !p.locked && Number.isInteger(m.choice) && m.choice >= 0 && m.choice < 4 && !g.eliminated.includes(m.choice);
    case 'lock':
      return g.step === 'answer' && !p.locked && p.choice !== null;
    case 'confirm':
      return g.step === 'answer' && g.ids.every(x => s.p[x].locked);
    case 'door':
      return g.step === 'doors' && s.t - g.at >= conf.provisional.liftMs && m.choice === g.selected;
    case 'next':
      return g.step === 'feedback' || g.step === 'bulletin' && s.bulletin !== null;
    case 'hint':
      return g.step === 'answer' && !p.locked && !g.hintUsed && !s.payments.some(x => !x.settled && x.team === s.teams.indexOf(g));
    case 'ask':
      return cqValid(s, id, {
        t: 'hint'
      }) && g.ids.includes(m.to) && m.to !== id && !s.p[m.to].locked && !g.request && !g.rejected.includes(m.to);
    case 'replyHint':
      return g.step === 'answer' && g.request?.to === id;
    default:
      return false;
  }
}
export function cqSubmit(s: QuizState, id: CharId, m: QuizMove): void {
  if (!cqValid(s, id, m)) throw Error(`Illegal quiz move: ${id} ${m.t}`);
  const g = cqTeam(s, id),
    p = s.p[id];
  s.seq++;
  if (m.t === 'form') {
    ccSubmit(s.formation, id, m.move);
    for (const ids of s.formation.groups.filter(g => g.length === 3)) if (!s.teams.some(g => g.ids.includes(ids[0]))) s.teams.push(cqNewTeam(ids, s.t));
    if (s.teams.length === 3) s.phase = 'playing';
    return;
  }
  if (m.t === 'pulse') return;
  if (m.t === 'enter') {
    if (g) {
      g.entered = true;
      g.eventIndex = 0;
      change(s, g, 'arrival');
    }
    return;
  }
  if (!g) return;
  if (m.t === 'event') {
    const old = g.step;
    g.eventIndex++;
    if (g.eventIndex >= 3) {
      g.eventIndex = 0;
      if (old === 'feedback') cqSubmit(s, id, {
        t: 'next'
      });else change(s, g, old === 'arrival' ? 'waiting' : old === 'rally' ? 'council' : old === 'pledge' ? 'depart' : 'corridor');
    }
  }
  if (m.t === 'voteLeader') {
    g.votes[id] = m.candidate;
    if (g.ids.every(x => g.votes[x])) {
      cqElect(s, g);
      change(s, g, 'pledge');
    }
  }
  if (m.t === 'withdraw') {
    g.withdrawn.push(id);
    for (const voter of g.ids) if (g.votes[voter] === id) delete g.votes[voter];
  }
  if (m.t === 'persuade') {
    g.persuaded.push(id);
    g.influence[m.candidate] = (g.influence[m.candidate] ?? 0) + 4;
  }
  if (m.t === 'campaign') s.payments.push({
    id: s.payments.length,
    who: id,
    team: s.teams.indexOf(g),
    room: g.room,
    settled: false,
    paid: false,
    kind: 'campaign',
    candidate: m.candidate
  });
  if (m.t === 'categoryBuy') s.payments.push({
    id: s.payments.length,
    who: id,
    team: s.teams.indexOf(g),
    room: g.room,
    settled: false,
    paid: false,
    kind: 'category',
    category: m.category
  });
  if (m.t === 'categoryAsk') {
    g.categoryRequest = {
      from: id,
      to: m.to
    };
    g.rouletteAt = Math.max(g.rouletteAt, s.t + 8000);
  }
  if (m.t === 'categoryReply') {
    g.categoryRequest = null;
    if (m.yes && !g.categoryChoice) s.payments.push({
      id: s.payments.length,
      who: id,
      team: s.teams.indexOf(g),
      room: g.room,
      settled: false,
      paid: false,
      kind: 'category',
      category: m.category
    });else g.categoryDeclined.push(id);
  }
  if (m.t === 'trail') {
    if (m.exit) {
      change(s, g, 'bulletin');
    } else {
      g.midpoint = true;
      g.eventIndex = 0;
      change(s, g, 'midway');
    }
  }
  if (m.t === 'screen') {
    g.rolledCategory = new Rng(s.seed).pick(CATEGORIES);
    g.categoryChoice = null;
    g.categoryBy = null;
    g.categoryDeclined = [];
    g.categoryRequest = null;
    g.rouletteAt = s.t + 6000;
    change(s, g, 'category');
  }
  if (m.t === 'observe') {
    p.memory = structuredClone(m.rows);
    p.observed = true;
  }
  if (m.t === 'answer') {
    p.choice = m.choice;
    p.confidence = Math.max(0, Math.min(1, m.confidence ?? 0.5));
  }
  if (m.t === 'lock') p.locked = true;
  if (m.t === 'confirm') {
    g.selected = cqConsensus(s, g);
    g.request = null;
    change(s, g, 'doors');
  }
  if (m.t === 'door') {
    const q = qOf(g),
      answer = solve(q),
      answers = g.ids.map(x => s.p[x].choice),
      correct = m.choice === answer && answers.some(x => x !== null);
    g.history.push({
      question: q.id,
      answers,
      choice: m.choice,
      correct,
      solution: answer
    });
    if (correct) g.correct++;
    g.ids.forEach((x, i) => {
      if (answers[i] === answer) s.p[x].correct++;
    });
    g.room++;
    g.eventIndex = 0;
    change(s, g, 'feedback');
  }
  if (m.t === 'next') {
    if (g.step === 'bulletin') {
      change(s, g, 'waiting');
    } else {
      reset(s, g);
      g.eventIndex = 0;
      change(s, g, g.room === 10 ? 'finished' : g.room === 4 ? 'corridor' : 'waiting');
      finish(s);
    }
  }
  if (m.t === 'ask') g.request = {
    from: id,
    to: m.to
  };
  if (m.t === 'replyHint') {
    const request = g.request!;
    g.request = null;
    g.requestResolved = true;
    if (m.yes && cqValid(s, id, {
      t: 'hint'
    })) cqSubmit(s, id, {
      t: 'hint'
    });else g.rejected.push(request.to);
  }
  if (m.t === 'hint') s.payments.push({
    id: s.payments.length,
    who: id,
    team: s.teams.indexOf(g),
    room: g.room,
    settled: false,
    paid: false
  });
}
export function cqTick(s: QuizState, dt: number) {
  if (s.formation.phase === 'forming') ccTick(s.formation, dt);
  s.t += Math.max(0, dt);
  if (s.phase === 'done') return;
  for (const g of s.teams) {
    if (g.step === 'category' && s.t >= g.rouletteAt + 3000) {
      g.categoryRequest = null;
      beginQuestion(s, g);
    }
    if (g.step === 'study' && s.t - g.at >= 90000) change(s, g, 'answer');
    if (g.step === 'memorize' && s.t - g.at >= qOf(g).previewMs) change(s, g, 'answer');
    if (g.step === 'answer' && s.t - g.at >= conf.provisional.answerMs) {
      g.ids.forEach(id => s.p[id].locked = true);
      g.selected = cqConsensus(s, g);
      g.request = null;
      change(s, g, 'doors');
    }
  }
  if(!s.bulletin&&s.teams.length===3&&s.teams.every(g=>g.room>=4)) s.bulletin = s.teams.map(g => g.history.slice(0, 4).filter(h => h.correct).length);
}
export function cqView(s: QuizState, id: CharId | 'spectator'): QuizView {
  cqUpgrade(s);
  const me = id === 'spectator' ? null : id,
    g = me ? cqTeam(s, me) : undefined;
  const q = g?.question ? qOf(g) : null;
  let question: QuizView['question'] = null;
  if (q) {
    const {
      explanation: _explanation,
      ...publicQ
    } = structuredClone(q);
    question = publicQ;
    if (g?.step === 'study') {
      question.options = [];
    }
    if (q.category === 'memory' && q.task.kind === 'memoryGrid') {
      if (g?.step === 'study') {
        question.prompt = '紋章盤を覚えてください。質問は90秒後に表示します。';
        question.task = {
          ...q.task,
          anchorColor: -1,
          anchorShape: -1,
          targetColor: -1,
          targetShape: -1
        };
      } else if (g?.step !== 'feedback') question.task = {
        ...q.task,
        cells: []
      };
    }
    if (q.category === 'memory' && q.task.kind === 'lookup') {
      if (g?.step === 'memorize' || g?.step === 'study') {
        question.prompt = '画像を覚えてください。質問はこの後に表示します。';
        question.options = [];
        question.task = {
          kind: 'lookup',
          rows: structuredClone((q.task as Extract<Task, {
            kind: 'lookup';
          }>).rows),
          match: '',
          matchColumn: 0,
          resultColumn: 0,
          offset: 0
        };
      } else if (g?.step !== 'feedback') question.task = {
        ...question.task,
        rows: []
      } as Task;
    }
  }
  const own = Object.fromEntries((g?.ids ?? []).map(x => [x, {
    ...s.p[x],
    memory: x === me ? structuredClone(s.p[x].memory) : null
  }]));
  return {
    phase:s.phase==='done'?'done':g?'playing':s.phase,
    formation: !g ? CC.view(s.formation, id) : null,
    standing: [...s.standing],
    me,
    t: s.t,
    team: g ? {
      ...structuredClone(g),
      rolledCategory: g.step === 'category' && s.t - g.at < 6000 && !g.categoryChoice ? null : g.rolledCategory
    } : null,
    p: own,
    question,
    progress: s.teams.map(h => ({
      room: h.room,
      step: h.step,
      correct: s.phase === 'done' ? h.correct : null
    })),
    bulletin: s.bulletin ? [...s.bulletin] : null,
    scores: {
      ...s.scores
    },
    paymentPending: !!g && s.payments.some(x => !x.settled && x.team === s.teams.indexOf(g))
  };
}
export function cqAi(v: QuizView, ctx: AiCtx): QuizMove {
  if (!v.team && v.phase === 'forming') {
    // Use only the legacy team's public formation view. No combat state is consulted.
    const f = v.formation!;
    const state = {
      ...f,
      seed: ctx.rng.state,
      priority: f.players,
      phaseAt: 0,
      live: false,
      acted: [],
      seq: 0
    } as CcState;
    const incoming = f.invites.find(x => x.to === ctx.self && x.from === 'hero');
    if (incoming) return {
      t: 'form',
      move: {
        t: 'reply',
        from: 'hero',
        yes: true
      }
    };
    const move = ccAi(state, ctx.self, ctx, f);
    if (ctx.self !== 'hero' && move.t === 'invite' && (v.t < 45000 || move.to !== 'hero' && v.t < 60000)) return {
      t: 'pulse'
    };
    return {
      t: 'form',
      move
    };
  }
  const g = v.team,
    p = v.p[ctx.self];
  if (!g || !p) return {
    t: 'pulse'
  };
  if (['arrival', 'rally', 'pledge', 'midway', 'feedback'].includes(g.step) && (!g.ids.includes('hero') || ctx.self === 'hero')) return {
    t: 'event'
  };
  if (g.step === 'council') {
    if (ctx.personality.dominance < 30 && ctx.personality.independence > 60 && !g.withdrawn.includes(ctx.self) && g.withdrawn.length < 2) return {
      t: 'withdraw'
    };
    if (g.ids.includes('hero') && ctx.self !== 'hero' && !g.votes.hero) return {
      t: 'pulse'
    };
    if (!g.votes[ctx.self]) return {
      t: 'voteLeader',
      candidate: cqElectionVote(v, ctx)
    };
  }
  if (g.step === 'depart') return {
    t: 'enter'
  };
  if (g.step === 'corridor' && (!g.ids.includes('hero') || ctx.self === 'hero')) return {
    t: 'trail',
    exit: g.midpoint
  };
  if (g.step === 'waiting' && (!g.ids.includes('hero') || ctx.self === 'hero')) return {
    t: 'screen'
  };
  if (g.step === 'category') {
    if (g.categoryRequest?.to === ctx.self) {
      const weight = {
        logic: ctx.stats.logic,
        memory: ctx.stats.memory,
        observation: ctx.stats.observation,
        number: ctx.stats.logic
      };
      const category = [...CATEGORIES].sort((a, b) => weight[b] - weight[a])[0];
      return {
        t: 'categoryReply',
        category,
        yes: ctx.pieces > 0 && ctx.rng.chance(.15 + (ctx.friendship?.(g.categoryRequest.from) ?? 40) / 180 + (ctx.respect?.(g.categoryRequest.from) ?? 40) / 180)
      };
    }
  }
  if ((g.step === 'study' || g.step === 'memorize') && !p.observed && v.question?.category === 'memory') {
    const task = v.question!.task as Extract<Task, {
      kind: 'lookup';
    }>;
    const rows = v.question!.task.kind === 'memoryGrid' ? Array.from({
      length: 5
    }, (_, i) => v.question!.task.kind === 'memoryGrid' ? v.question!.task.cells.slice(i * 6, i * 6 + 6).map(String) : []) : structuredClone(task.rows);
    // Snapshot while the image is actually visible; forgotten cells stay forgotten after hiding.
    for (const row of rows) for (let i = 0; i < row.length; i++) if (ctx.rng.chance(Math.max(0.015, ctx.memoryLoss))) row[i] = '?';
    return {
      t: 'observe',
      rows
    };
  }
  if (g.step === 'answer') {
    if (g.request?.to === ctx.self) return {
      t: 'replyHint',
      yes: ctx.pieces > 0 && ctx.rng.chance(Math.min(.95, .35 + ctx.personality.loyalty / 300 + (ctx.friendship?.(g.request.from) ?? 40) / 250))
    };
    if (p.choice === null) {
      const q = structuredClone(v.question!);
      if (q.task.kind === 'lookup') q.task.rows = p.memory ?? [];
      if (q.task.kind === 'memoryGrid') q.task.cells = (p.memory ?? []).flat().map(Number);
      const derived = solve(q);
      const skill = q.category === 'memory' ? ctx.stats.memory : q.category === 'observation' ? ctx.stats.observation : ctx.stats.logic;
      const confidence = Math.max(.25, Math.min(.94, .40 + skill * .055 - ctx.noise * .035));
      const options = [0, 1, 2, 3].filter(i => !g.eliminated.includes(i));
      let choice = derived >= 0 && options.includes(derived) && ctx.rng.chance(confidence) ? derived : ctx.rng.pick(options);
      const peers = g.ids.filter(x => x !== ctx.self && v.p[x].choice !== null).sort((a, b) => v.p[b].confidence - v.p[a].confidence);
      const peer = peers[0];
      if (peer && v.p[peer].confidence > confidence && ctx.rng.chance(ctx.personality.followership / 150 + ctx.relation(peer).trust / 400)) choice = v.p[peer].choice!;
      return {
        t: 'answer',
        choice,
        confidence
      };
    }
    if (!p.locked) {
      if (!g.hintUsed && !v.paymentPending && p.confidence < .70 && ctx.pieces > 0 && !g.requestResolved) {
        if (!g.request && ctx.rng.chance(.3) && !g.rejected.includes('hero') && g.ids.includes('hero') && !v.p.hero.locked) return {
          t: 'ask',
          to: 'hero'
        };
        if (!g.request && ctx.rng.chance(.25)) return {
          t: 'hint'
        };
      }
      if (g.ids.some(x => v.p[x].choice === null)) return {
        t: 'pulse'
      };
      if (g.ids.includes('hero') && ctx.self !== 'hero' && !v.p.hero.locked) return {
        t: 'pulse'
      };
      return {
        t: 'lock'
      };
    }
    if (g.ids.every(x => v.p[x].locked) && (!g.ids.includes('hero') || !v.p.hero)) return {
      t: 'confirm'
    };
  }
  if (g.step === 'doors' && !g.ids.includes('hero') && v.t - g.at >= conf.provisional.liftMs) return {
    t: 'door',
    choice: g.selected!
  };
  if (g.step === 'feedback' && !g.ids.includes('hero')) return {
    t: 'next'
  };
  if (g.step === 'bulletin' && v.bulletin && !g.ids.includes('hero')) return {
    t: 'next'
  };
  return {
    t: 'pulse'
  };
}
export const CQ: MatchEngine<QuizState, QuizMove, QuizView> = {
  id: 'cq',
  name: CQ_NAME,
  kind: 'main',
  minPlayers: 9,
  maxPlayers: 9,
  summary: '3人で考え、四択の扉を進む。チームの成績と個人の正解数が得点を決める。',
  rules: ['3人の固定チームを作り、順位・尊敬・友好を考えて代表を一度選びます。会話とメダルで追加説得もできます。', '成立したチームから受付奥へ。各室でカテゴリを抽選し、メダル1個で自分か仲間がカテゴリを指定できます。', '挑戦90秒の後に四択・相談60秒。個人回答を記録し、同票では固定代表の回答を優先。メダル1個で不正解を1つ消せます。', '選んだ扉へ歩き込むと次の部屋へ。戻ることはできません。4問目の後は廊下を歩き、第5室で中間発表を見ます。', '全10問の正解数でチーム順位。30/25/20点を個人正解数順の12/10/8、11/8/6、9/7/4の枠で分配。同点は対象枠を同額に分けます。'],
  init(players, r, opts) {
    const f = CC.init(players, r, opts);
    return {
      version: 1,
      standing: opts?.standing as CharId[] | undefined ?? [],
      phase: 'forming',
      formation: f,
      players: [...players],
      priority: [...f.priority],
      seed: {
        s: r.int(1, 0xffffffff)
      },
      t: 0,
      teams: [],
      p: Object.fromEntries(players.map(id => [id, {
        choice: null,
        locked: false,
        categories: null,
        correct: 0,
        memory: null,
        confidence: 0,
        observed: false,
        next: 0
      }])),
      scores: Object.fromEntries(players.map(id => [id, 0])),
      live: false,
      acted: [],
      seq: 0,
      bulletin: null,
      payments: []
    };
  },
  pending: s => s.phase === 'done' ? [] : s.players.filter(id => !s.acted.includes(id)),
  stage: s => ({
    label: CQ_NAME,
    time: 3600000,
    hall: s.phase !== 'done'
  }),
  validate: cqValid,
  defaultMove: () => ({
    t: 'pulse'
  }),
  submit(s, id, m) {
    cqSubmit(s, id, m);
    if (!s.live) {
      s.acted.push(id);
      if (s.players.every(x => s.acted.includes(x))) {
        s.acted = [];
        cqTick(s, 500);
      }
    }
  },
  view: cqView,
  ai(v, ctx) {
    const m = cqAi(v, ctx);
    if (!v.team?.ids.includes('hero') || !v.me || v.me === 'hero') {
      // Headless play also needs to confirm and traverse the team containing hero.
      if (v.team?.step === 'answer' && v.team.ids.every(x => v.p[x].locked)) return {
        t: 'confirm'
      };
      if (v.team?.step === 'doors' && v.t - v.team.at >= conf.provisional.liftMs) return {
        t: 'door',
        choice: v.team.selected!
      };
      if (v.team?.step === 'bulletin' && v.bulletin) return {
        t: 'next'
      };
    }
    return m;
  },
  settle(game, s) {
    if (!s.standing.length) {
      const last = [...game.history].reverse().find(x => x.mainRanking?.length);
      if (last) s.standing = last.mainRanking.filter(x => s.players.includes(x));
    }
    for (const payment of s.payments) {
      if (payment.settled) continue;
      payment.settled = true;
      const g = s.teams[payment.team];
      if (g.room !== payment.room) continue;
      if (payment.kind === 'campaign') {
        if (g.step !== 'council' || g.campaigns.includes(payment.who) || !payment.candidate) continue;
        if (transfer(game, payment.who, 'host', 1, '代表選びの追加説得')) {
          payment.paid = true;
          g.campaigns.push(payment.who);
          g.influence[payment.candidate] = (g.influence[payment.candidate] ?? 0) + 10;
          s.seq++;
        }
        continue;
      }
      if (payment.kind === 'category') {
        if (g.step !== 'category' || g.categoryChoice || !payment.category) continue;
        if (transfer(game, payment.who, 'host', 1, 'カテゴリ指定')) {
          payment.paid = true;
          g.categoryChoice = payment.category;
          g.categoryBy = payment.who;
          g.categoryRequest = null;
          g.rouletteAt = Math.min(g.rouletteAt, s.t);
          s.seq++;
        }
        continue;
      }
      if (g.step !== 'answer' || g.hintUsed) continue;
      if (!transfer(game, payment.who, 'host', 1, `${CQ_NAME}：不正解を1つ消す`)) continue;
      payment.paid = true;
      g.hintUsed = true;
      g.request = null;
      const solution = solve(qOf(g));
      const wrong = [0, 1, 2, 3].filter(i => i !== solution && !g.eliminated.includes(i));
      g.eliminated.push(new Rng(s.seed).pick(wrong));
      for (const id of g.ids) if (g.eliminated.includes(s.p[id].choice ?? -1)) {
        s.p[id].choice = null;
        s.p[id].locked = false;
      }
      s.seq++;
    }
  },
  done: s => s.phase === 'done',
  scores: s => ({
    ...s.scores
  }),
  ranking: s => [...s.players].sort((a, b) => s.scores[b] - s.scores[a] || s.priority.indexOf(a) - s.priority.indexOf(b)).map(x => [x]),
  live: s => {
    s.live = true;
  },
  held: s => s.live,
  unhold: () => {},
  timeUp: () => {},
  waiting: () => [],
  open: s => s.phase !== 'done'
};
export { ccGroup };
