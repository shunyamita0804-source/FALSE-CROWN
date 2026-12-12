import type { CharId } from '../data/characters';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import type { AiCtx } from './types';
import type { QuizTeam, QuizState, QuizView } from './cq';
/** Public standings and the voter's own respect/friendship drive the election. No payment requirement. */
export function cqCandidateScore(v: QuizView, ctx: AiCtx, candidate: CharId): number {
  const rank = v.standing.indexOf(candidate),
    n = Math.max(1, v.standing.length - 1);
  const performance = rank < 0 ? .5 : 1 - rank / n;
  const respect = ctx.respect?.(candidate) ?? 40,
    friend = ctx.friendship?.(candidate) ?? 40;
  const stats = NPC_BY_ID[candidate as NpcId]?.stats;
  const ability = stats ? (stats.logic + stats.memory + stats.observation + stats.strategy) / 40 : .7;
  const willing = v.team?.withdrawn.includes(candidate) ? -100 : 0;
  // Respect and standings dominate, but strong friendship can turn an otherwise close vote.
  return performance * 40 + respect * .4 + friend * .18 + ability * 10 + (candidate === ctx.self ? (ctx.personality.dominance - ctx.personality.independence) * .06 : 0) + (v.team?.influence[candidate] ?? 0) + willing;
}
export function cqElectionVote(v: QuizView, ctx: AiCtx): CharId {
  return [...v.team!.ids].filter(id => !v.team!.withdrawn.includes(id)).sort((a, b) => cqCandidateScore(v, ctx, b) - cqCandidateScore(v, ctx, a) || v.team!.ids.indexOf(a) - v.team!.ids.indexOf(b))[0] ?? ctx.self;
}
export function cqElect(s: QuizState, g: QuizTeam) {
  const count = (id: CharId) => Object.values(g.votes).filter(x => x === id).length;
  g.leader = [...g.ids].sort((a, b) => count(b) - count(a) || (s.standing.indexOf(a) < 0 ? 99 : s.standing.indexOf(a)) - (s.standing.indexOf(b) < 0 ? 99 : s.standing.indexOf(b)) || s.priority.indexOf(a) - s.priority.indexOf(b))[0];
}
export function cqNewTeam(ids: CharId[], t: number): QuizTeam {
  return {
    ids: [...ids],
    room: 0,
    step: 'rally',
    at: t,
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
    payout: [],
    entered: false,
    leader: null,
    votes: {},
    withdrawn: [],
    influence: {},
    persuaded: [],
    campaigns: [],
    eventIndex: 0,
    midpoint: false,
    categoryChoice: null,
    categoryBy: null,
    categoryRequest: null,
    categoryDeclined: [],
    rouletteAt: 0,
    rolledCategory: null
  };
}
