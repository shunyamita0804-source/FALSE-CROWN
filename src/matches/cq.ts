/** DAY4 four-door quiz. Teams advance independently; state is JSON serializable. */
import { CC, ccAi, ccGroup, ccSubmit, ccTick, ccValid, type CcMove, type CcState } from './cc';
import { Rng, type RngState } from '../core/rng';
import type { CharId } from '../data/characters';
import type { AiCtx, MatchEngine } from './types';
import { transfer } from '../core/state';
import conf from '../data/cq.json';
import { CATEGORIES, QUESTIONS, solve, type Category, type Question, type Task } from './cq_questions';
export const CQ_CONF = conf;
export const CQ_NAME = '四択の回廊（仮）';
export type Step = 'waiting' | 'category' | 'memorize' | 'answer' | 'doors' | 'feedback' | 'bulletin' | 'finished';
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
  }[];
}
export type QuizMove = {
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
}
const qOf = (g: QuizTeam) => QUESTIONS.find(q => q.id === g.question)!;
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
  const votes = g.ids.map(id => s.p[id].categories).filter((x): x is Category => x !== null && g.used[x] < 3);
  const available = CATEGORIES.filter(c => g.used[c] < 3);
  const lead = s.p[g.ids[g.room % 3]].categories;
  const pick = [...available].sort((a, b) => votes.filter(x => x === b).length - votes.filter(x => x === a).length || (a === lead ? -1 : b === lead ? 1 : available.indexOf(a) - available.indexOf(b)))[0];
  g.question = QUESTIONS.filter(q => q.category === pick)[g.used[pick]++].id;
  change(s, g, pick === 'memory' ? 'memorize' : 'answer');
}
export function cqConsensus(s: QuizState, g: QuizTeam): number {
  const choices = g.ids.map(id => s.p[id].choice);
  const counts = [0, 1, 2, 3].map(i => choices.filter(c => c === i).length);
  const max = Math.max(...counts);
  const lead = choices[g.room % 3];
  if (lead !== null && counts[lead] === max) return lead;
  return counts.indexOf(max);
}
function finish(s: QuizState) {
  if (!s.teams.every(g => g.step === 'finished')) return;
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
export function cqValid(s: QuizState, id: CharId, m: QuizMove): boolean {
  if (!s.players.includes(id) || !m || typeof m.t !== 'string') return false;
  if (m.t === 'pulse') return s.phase !== 'done';
  if (m.t === 'form') return s.phase === 'forming' && ccValid(s.formation, id, m.move);
  if (m.t === 'enter') return s.phase === 'entry';
  const g = cqTeam(s, id);
  if (s.phase !== 'playing' || !g) return false;
  const p = s.p[id];
  switch (m.t) {
    case 'screen':
      return g.step === 'waiting';
    case 'category':
      return g.step === 'category' && CATEGORIES.includes(m.category) && g.used[m.category] < 3;
    case 'observe':
      return g.step === 'memorize' && !p.observed && Array.isArray(m.rows);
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
    if (s.formation.phase === 'entry') {
      s.teams = s.formation.groups.map(ids => ({
        ids: [...ids],
        room: 0,
        step: 'waiting',
        at: s.t,
        used: {
          logic: 0,
          memory: 0,
          observation: 0,
          number: 0
        },
        question: null,
        eliminated: [],
        selected: null,
        hintUsed: false,
        correct: 0,
        history: [],
        request: null,
        requestResolved: false,
        rejected: [],
        payout: []
      }));
      s.phase = 'entry';
    }
    return;
  }
  if (m.t === 'pulse') return;
  if (m.t === 'enter') {
    s.phase = 'playing';
    s.teams.forEach(g => change(s, g, 'waiting'));
    return;
  }
  if (!g) return;
  if (m.t === 'screen') change(s, g, 'category');
  if (m.t === 'category') {
    p.categories = m.category;
    if (g.ids.every(x => s.p[x].categories)) beginQuestion(s, g);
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
    change(s, g, 'feedback');
  }
  if (m.t === 'next') {
    if (g.step === 'bulletin') change(s, g, 'category');else {
      g.room++;
      reset(s, g);
      change(s, g, g.room === 10 ? 'finished' : g.room === 4 ? 'bulletin' : 'waiting');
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
  if (s.phase === 'forming') ccTick(s.formation, dt);
  s.t += Math.max(0, dt);
  if (s.phase !== 'playing') return;
  for (const g of s.teams) {
    if (g.step === 'category' && s.t - g.at >= conf.provisional.categoryMs) beginQuestion(s, g);
    if (g.step === 'memorize' && s.t - g.at >= qOf(g).previewMs) change(s, g, 'answer');
    if (g.step === 'answer' && s.t - g.at >= conf.provisional.answerMs) {
      g.ids.forEach(id => s.p[id].locked = true);
      g.selected = cqConsensus(s, g);
      g.request = null;
      change(s, g, 'doors');
    }
  }
  if (!s.bulletin && s.teams.every(g => g.room >= 4)) s.bulletin = s.teams.map(g => g.history.slice(0, 4).filter(h => h.correct).length);
}
export function cqView(s: QuizState, id: CharId | 'spectator'): QuizView {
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
    if (q.category === 'memory') {
      if (g?.step === 'memorize') {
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
    phase: s.phase,
    formation: s.phase === 'forming' ? CC.view(s.formation, id) : null,
    me,
    t: s.t,
    team: g ? structuredClone(g) : null,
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
  if (v.phase === 'forming') {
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
    return {
      t: 'form',
      move: ccAi(state, ctx.self, ctx, f)
    };
  }
  if (v.phase === 'entry') return {
    t: 'enter'
  };
  const g = v.team,
    p = v.p[ctx.self];
  if (!g || !p) return {
    t: 'pulse'
  };
  if (g.step === 'waiting' && (!g.ids.includes('hero') || ctx.self === 'hero')) return {
    t: 'screen'
  };
  if (g.step === 'category') {
    if (p.categories) return {
      t: 'pulse'
    };
    const weights = {
      logic: ctx.stats.logic,
      memory: ctx.stats.memory,
      observation: ctx.stats.observation,
      number: ctx.stats.logic
    };
    const category = CATEGORIES.filter(c => g.used[c] < 3).sort((a, b) => weights[b] - weights[a] || CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b))[0];
    return {
      t: 'category',
      category
    };
  }
  if (g.step === 'memorize' && !p.observed) {
    const task = v.question!.task as Extract<Task, {
      kind: 'lookup';
    }>;
    const rows = structuredClone(task.rows);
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
  rules: ['9人が3人ずつの固定チームを組み、同じ形の部屋で全10問に挑みます。', '論理・記憶・観察・数理から選び、各カテゴリは最大3問。個人回答を記録し、多数決でチームの扉を決定。同票は交代代表者の票を優先します。', 'メダル1個で不正解を1つ消します。初版は1問1回。自分で使うか、仲間に頼みます。', '5部屋目の出題前に、全チームの第4問終了時点の速報。チーム順位は正解数で決まり、到着順は関係ありません。', 'チーム1位30・2位25・3位20点。個人正解数順の枠は12/10/8、11/8/6、9/7/4。同数は対象枠を平均して同額に分配。チーム同点も対象枠を平均します。'],
  init(players, r, opts) {
    const f = CC.init(players, r, opts);
    return {
      version: 1,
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
      if (v.team?.step === 'feedback' || v.team?.step === 'bulletin' && v.bulletin) return {
        t: 'next'
      };
    }
    return m;
  },
  settle(game, s) {
    for (const payment of s.payments) {
      if (payment.settled) continue;
      payment.settled = true;
      const g = s.teams[payment.team];
      if (g.room !== payment.room || g.step !== 'answer' || g.hintUsed) continue;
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
