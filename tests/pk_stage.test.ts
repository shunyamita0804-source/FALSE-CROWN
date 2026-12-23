/** クラウン・ホールデム（pk、DAY9）の本編の部分：声をかける・練習 2 回の筋書き・卓の台詞・日英の文のそろい */
import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/data/characters';
import LINES from '../src/data/pk_lines.json';
import en from '../src/locales/en/pk.json';
import ja from '../src/locales/ja/pk.json';
import { PK, openAsk, type PkState } from '../src/matches/pk';
import { catOf, handValue, madeBy } from '../src/matches/pk_cards';
import { pkLine, pkSaid } from '../src/ui/games/pklines';
import { PK_LESSONS, pkLessonState } from '../src/matches/pk_lessons';

const P4 = ['hero', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido'] as CharId[];
const SCENES = ['open', 'habit', 'boast', 'bet', 'call', 'fold', 'check', 'allin', 'doubt', 'ask', 'cool', 'win', 'steal', 'lose', 'caught', 'see', 'bust', 'offer', 'yes', 'no', 'betray', 'betrayed', 'last'];
const table = LINES as unknown as Record<string, Record<string, string[]>>;

describe('練習 2 回', () => {
  // 案内どおりに押すと、止まらずに勝つ。2 回目は札を見せずに取る（ブラフ）
  for (const [i, lesson] of PK_LESSONS.entries()) it(`${i + 1} 回目は、案内どおりに押せば勝つ`, () => {
    const s = pkLessonState(P4, lesson), pressed: string[] = [];
    for (let k = 0; k < 60 && s.phase === 'bet'; k++) {
      const q = openAsk(s), who = q ? q.to : s.turn!;
      if (who !== 'hero') { const m = lesson.npc(s, s.players.indexOf(who)); expect(PK.validate(s, who, m), `${who} ${JSON.stringify(m)}`).toBe(true); PK.submit(s, who, m); continue; }
      const v = PK.view(s, 'hero'), g = lesson.guide(v)!;
      expect(g).toBeTruthy(); pressed.push(g.allow);
      const m = g.allow === 'ask' ? { t: 'ask' as const, to: v.raisers.at(-1)! } : g.allow === 'raise' ? { t: 'act' as const, a: 'raise' as const, to: Math.max(v.toMatch * 2, 8) } : { t: 'act' as const, a: g.allow as 'call' | 'check' };
      expect(PK.validate(s, 'hero', m), JSON.stringify(m)).toBe(true); PK.submit(s, 'hero', m);
    }
    expect(s.phase).toBe('show');
    expect(s.results[0].delta.hero).toBeGreaterThan(0);
    expect(pressed).toEqual(i ? ['call', 'ask', 'raise'] : ['call', 'check', 'raise', 'check']);
    if (i) expect(s.results[0].shown).toEqual({}); else expect(catOf(handValue([...s.hole.hero, ...s.board]))).toBe(1);
  });
});

describe('声をかける', () => {
  const bet = (): PkState => { const s = pkLessonState(P4, PK_LESSONS[1]); while (!s.raisers.length) { const p = s.turn!; PK.submit(s, p, p === 'hero' ? { t: 'act', a: s.toMatch > s.bet[p] ? 'call' : 'check' } : PK_LESSONS[1].npc(s, s.players.indexOf(p))); } while (s.turn !== 'hero') PK.submit(s, s.turn!, PK_LESSONS[1].npc(s, s.players.indexOf(s.turn!))); return s; };
  it('賭けた人にだけ、1 回の勝負で 1 度だけ。答えるまで次の手は打てない', () => {
    const s = bet(), to = s.raisers[0], other = s.players.find((p) => p !== 'hero' && p !== to)!;
    expect(PK.validate(s, 'hero', { t: 'ask', to: other })).toBe(false);
    PK.submit(s, 'hero', { t: 'ask', to });
    expect(PK.pending(s)).toEqual([to]);
    expect(PK.validate(s, 'hero', { t: 'act', a: 'fold' })).toBe(false);
    PK.submit(s, to, { t: 'reply', tell: 'uneasy' });
    expect(s.turn).toBe('hero');
    expect(PK.validate(s, 'hero', { t: 'ask', to })).toBe(false);
  });
});

describe('卓の台詞', () => {
  it('台詞の表に名前のある人は、全部の場面の台詞を持つ。癖の言い回しは、ほかの場面と同じ文にしない', () => {
    for (const who of Object.keys(table).filter((x) => x !== 'note')) {
      for (const k of SCENES) expect(table[who]?.[k]?.length, `${who} ${k}`).toBeGreaterThan(0);
      const rest = SCENES.filter((k) => k !== 'habit').flatMap((k) => table[who][k]);
      for (const x of table[who].habit) expect(rest, `${who} ${x}`).not.toContain(x);
    }
  });
  it('台詞の表にまだ無い人は、共通の台詞が出る', () => {
    expect(table.generic.habit).toContain(pkLine('npc_99_none' as CharId, 'habit', 'x'));
  });
  it('1 つの箱に 1 文。「脅威には見えない」「値踏み」は使わない', () => {
    for (const [who, by] of Object.entries(table)) if (who !== 'note') for (const list of Object.values(by)) for (const x of list) {
      expect(x.replace(/[。！？!?…]+$/, ''), `${who} ${x}`).not.toMatch(/[。]/);
      expect(x).not.toMatch(/脅威|値踏み/); expect(x.length, x).toBeLessThanOrEqual(30);
    }
  });
  it('弱い札の癖と強気は必ず口に出し、同じ手には同じ台詞が出る', () => {
    const log = { hand: 2, street: 1, who: P4[1], act: 'raise', amount: 8, tell: 'uneasy' } as never;
    expect(pkSaid(log)!.key).toBe('habit'); expect(pkSaid(log)).toEqual(pkSaid(log));
  });
});

it('役を作った札だけを光らせる：ワンペアは 2 枚', () => {
  const c = (x: string) => x.split(' ').map((w) => '23456789TJQKA'.indexOf(w[0]) * 4 + 'shdc'.indexOf(w[1]));
  expect(madeBy(c('Ks 9h Kd 7c 4s 2h Tc')).sort()).toEqual(c('Ks Kd').sort());
});
it('日本語と英語の文は、キーと差し込みがそろっている', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(ja).sort());
  for (const [k, x] of Object.entries(ja)) expect(((en as Record<string, string>)[k].match(/{\w+}/g) ?? []).sort(), k).toEqual((x.match(/{\w+}/g) ?? []).sort());
});
