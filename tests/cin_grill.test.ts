/**
 * インサイトの「問い詰める」（2026-12-04 本人「チーム内の人が他の人と話してたとか、問いかけられるように」）。
 * - 見た事（saw）は、見た人だけが問い詰められる。ヒントの食い違いはチーム全員が気づく。
 * - 同じ件はチームで 1 回。返事はやましさ・信頼・性格・聞き方で決まる（core/cin_grill.ts）。
 * - 認めた時は、受け取った答えがチームのチャットに出る。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, cinGuilt, cinQuestion, grillTopics, type CinState, type CinView } from '../src/matches/cin';
import { applyGrill, grillAnswer, grillReact, grillReply, heroAnswer, type GrillIn } from '../src/core/cin_grill';
import { rel } from '../src/core/state';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start() {
  const state = freshState(21);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const mine = s.teams.find((x) => x.members.includes('hero'))!;
  const mates = mine.members.filter((m) => m !== 'hero');
  const other = s.teams.find((x) => x !== mine)!.members[0];
  return { state, s, mates, other };
}

const base: GrillIn = { guilt: { guilty: false, what: 'none' }, tone: 'soft', trust: 50, like: 0, honesty: 50, scheming: 50, dominance: 50, counter: false, rumor: false, roll: 0.5, roll2: 0.5 };

describe('インサイト：問い詰める', () => {
  it('見た人だけが件を持ち、聞くと消える（チームで 1 回）', () => {
    const { state, s, mates, other } = start();
    const [a, b] = mates;
    expect(E.validate(s, a, { t: 'saw', who: b, with: other, kind: 'door' })).toBe(true);
    E.submit(s, a, { t: 'saw', who: b, with: other, kind: 'door' });
    // 同じ人が同じ物を二度見ても 1 件
    expect(E.validate(s, a, { t: 'saw', who: b, with: other, kind: 'door' })).toBe(false);
    expect(grillTopics(s, a).map((x) => x.who)).toEqual([b]);
    expect((E.view(s, 'hero') as CinView).grillTopics).toEqual([]);
    E.submit(s, 'hero', { t: 'saw', who: b, with: other, kind: 'door' });
    expect(s.sights).toHaveLength(1);
    const topic = (E.view(s, 'hero') as CinView).grillTopics[0];
    expect(topic.who).toBe(b);
    const o = grillAnswer(state, s, 'hero', topic, 'soft');
    expect(o.reply).toBe('explain');
    E.submit(s, 'hero', { t: 'grill', sid: topic.id, tone: 'soft', reply: o.reply, react: o.react });
    const log = s.log.filter((x) => x.kind === 'grill' || x.kind === 'grillRe');
    expect(log.map((x) => [x.kind, x.who])).toEqual([['grill', 'hero'], ['grillRe', b]]);
    expect(log[0].info).toBe('door');
    // もうチームの誰も同じ件では聞けない
    expect(grillTopics(s, a)).toEqual([]);
    expect(E.validate(s, a, { t: 'grill', sid: topic.id, tone: 'hard', reply: 'deny', react: 'doubt' })).toBe(false);
  });

  it('別チームの人の件や、自分の件は聞けない', () => {
    const { s, mates, other } = start();
    E.submit(s, 'hero', { t: 'saw', who: other, with: mates[0], kind: 'door' });
    expect((E.view(s, 'hero') as CinView).grillTopics).toEqual([]);
    E.submit(s, mates[0], { t: 'saw', who: 'hero', with: other, kind: 'desk' });
    expect(grillTopics(s, mates[0]).map((x) => x.who)).toEqual(['hero']);
    expect(grillTopics(s, 'hero')).toEqual([]);
  });

  it('受け取った答えを認めると、その中身がチャットに出る', () => {
    const { s, mates, other } = start();
    const b = mates[0];
    s.tips.push({ q: s.qi, stage: s.stage, from: other, to: b, text: 'かすてら' });
    E.submit(s, 'hero', { t: 'saw', who: b, with: other, kind: 'door' });
    const topic = grillTopics(s, 'hero')[0];
    const g = cinGuilt(s, topic);
    expect(g).toMatchObject({ guilty: true, what: 'tip', text: 'かすてら', other });
    // 素直で信頼している相手に強く聞けば、認める
    expect(grillReply({ ...base, guilt: g, tone: 'hard', honesty: 90, trust: 80, like: 40, scheming: 10, roll: 0.3 })).toBe('admit');
    E.submit(s, 'hero', { t: 'grill', sid: topic.id, tone: 'hard', reply: 'admit', react: 'thanks', info: 'tip', text: 'かすてら', other });
    const re = s.log.find((x) => x.kind === 'grillRe')!;
    expect(re).toMatchObject({ who: b, reason: 'admit', info: 'tip', text: 'かすてら', with: other });
  });

  it('報告したヒントが次の段階で違うと分かると、チーム全員が気づく', () => {
    const { s, mates } = start();
    const liar = mates[0];
    const real = cinQuestion(s.lang, s.qs[s.qi]).stages[1].hint;
    s.reports.push({ q: s.qi, stage: 1, who: liar, team: s.team[liar] as 'A', text: `${real}ではない何か`, truth: null });
    // 段階を進める（全員棄権で投票）
    for (let g = 0; g < 600 && s.stage === 1 && s.phase === 'answer'; g++) {
      const p = E.pending(s)[0];
      if (!p) break;
      E.submit(s, p, E.defaultMove(s, p));
    }
    for (let g = 0; g < 50 && s.phase === 'verdict'; g++) for (const p of P) if (E.validate(s, p, { t: 'ready' })) E.submit(s, p, { t: 'ready' });
    expect(s.stage).toBe(2);
    const x = (s.sights ?? []).find((y) => y.kind === 'hint' && y.who === liar);
    expect(x).toBeTruthy();
    expect(grillTopics(s, 'hero').some((y) => y.who === liar && y.kind === 'hint')).toBe(true);
    expect(cinGuilt(s, x!).what).toBe('lie');
  });

  it('やましくない人を強く問い詰めると、気を悪くすることがある', () => {
    expect(grillReply({ ...base, tone: 'soft', roll: 0 })).toBe('explain');
    expect(grillReply({ ...base, tone: 'hard', roll: 0.01, dominance: 80, trust: 20 })).toBe('offended');
    expect(grillReply({ ...base, tone: 'hard', roll: 0.99 })).toBe('explain');
    expect(grillReact('offended', { guilty: false, what: 'none' }, 50, 0.5)).toBe('sorry');
  });

  it('腹黒い人はやましくても認めにくく、聞いた人にも怪しい所があれば問い返す', () => {
    const g = { guilty: true, what: 'deal' as const, other: 'npc_x' as CharId };
    expect(grillReply({ ...base, guilt: g, scheming: 95, honesty: 5, trust: 30, roll: 0.5, roll2: 0.3, counter: true })).toBe('deflect');
    expect(grillReply({ ...base, guilt: g, scheming: 95, honesty: 5, trust: 30, roll: 0.5, roll2: 0.9 })).toBe('deny');
  });

  it('主人公が聞かれた時：本当のことを話すと、やましければ認める・なければ説明になる', () => {
    const { state, s, mates, other } = start();
    const a = mates[0];
    E.submit(s, a, { t: 'saw', who: 'hero', with: other, kind: 'door' });
    const x = grillTopics(s, a)[0];
    expect(heroAnswer(state, s, a, x, 'truth').reply).toBe('explain');
    s.deals.push({ a: 'hero', b: other, kind: 'share', q: s.qi });
    const o = heroAnswer(state, s, a, x, 'truth');
    expect(o).toMatchObject({ reply: 'admit', info: 'deal', other });
    expect(E.validate(s, a, { t: 'grill', sid: x.id, tone: 'soft', reply: o.reply, react: o.react, info: o.info, other })).toBe(true);
  });

  it('関係の動き：気を悪くさせると好意が下がり、疑いが残ると警戒が上がる', () => {
    const { state, mates } = start();
    const [b] = mates;
    const like0 = rel(state, b, 'hero').like;
    applyGrill(state, ['hero', ...mates], 'hero', b, 'hard', { reply: 'offended', react: 'sorry', guilt: { guilty: false, what: 'none' } });
    expect(rel(state, b, 'hero').like).toBeLessThan(like0);
    const wary0 = rel(state, 'hero', b).wary;
    applyGrill(state, ['hero', ...mates], 'hero', b, 'soft', { reply: 'deny', react: 'doubt', guilt: { guilty: true, what: 'deal' } });
    expect(rel(state, 'hero', b).wary).toBeGreaterThan(wary0);
  });
});
