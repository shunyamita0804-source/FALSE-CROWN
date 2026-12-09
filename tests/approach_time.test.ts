import { describe, expect, it } from 'vitest';
import { CLOCK, phaseDuration } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { placeIn } from '../src/world/sim';
import { CHAT_DATA, firstDayFits, pickTopic, type Topic } from '../src/core/approachChat';
import { addFriend } from '../src/core/friendship';
import type { CharId, NpcId } from '../src/data/characters';
import type { GameState, Phase } from '../src/core/types';
import { freshState } from './helpers';

/**
 * 話しかけ・雑談の話題を時刻と場面に合わせる（2026-12-06 本人の実機：DAY1 11:30 のゲームホール待機で、
 * クロエ（前はココも）が「おはようございます。朝ごはん……」と話しかけてきた）。
 * 朝の話は館で朝を迎えた日の 11:00 まで、館の暮らしの話は棟を見てから、部屋着の話は 21:30 から、
 * 「今夜の試合」は奈落マッチの前だけ。DAY1 の台詞に前日の話を入れない決まり（cin_day1_lines）も守る。
 */
const ALL = Object.keys(CHAT_DATA.npcs) as NpcId[];
/** 今の大会にいる人（台本はいない人の分もある） */
const NPCS = ALL.filter((n) => !!freshState(1).actors[n]);
const topics = (npc: NpcId): Topic[] => CHAT_DATA.npcs[npc].topics;
const text = (tp: Topic): string => [...tp.lines.map((l) => l[0]), ...tp.replies.flatMap((r) => [r.label ?? '', ...r.react.map((l) => l[0])])].join('\n');

/** 時刻を合わせる（phase の自由時間の中で、分 m） */
function at(s: GameState, phase: Phase, m: number): void {
  const w = { morning: [6 * 60, CLOCK.main], house: [CLOCK.houses, CLOCK.prison], watch: [CLOCK.prison, CLOCK.merge], night: [CLOCK.merge, CLOCK.curfew] }[phase as 'morning']!;
  s.phase = phase;
  s.phaseLeft = (w[1] - m) * (phaseDuration(phase) / (w[1] - w[0]));
}

/** その人が、その場面で選びうる話題をぜんぶ（印を付けながら、無くなるまで選ぶ） */
function allPicks(s: GameState, npc: NpcId): Topic[] {
  const out: Topic[] = [];
  for (let i = 0; i < 60; i++) {
    const p = pickTopic(s, npc);
    if (!p) break;
    out.push(p.topic);
  }
  return out;
}

function hallWait(seed: number, friend = 0): GameState {
  const s = freshState(seed);
  s.day = 1;
  at(s, 'morning', 11 * 60 + 30);
  s.flags.hallWait = 1;
  for (const id of aliveNpcs(s)) placeIn(s, id, 'main_arena');
  placeIn(s, 'hero', 'main_arena');
  if (friend) for (const id of NPCS) addFriend(s, 'hero', id, friend);
  return s;
}

function wings(s: GameState, prison: NpcId[], heroWing: 'living' | 'prison'): void {
  const npcs = aliveNpcs(s);
  for (const id of npcs) s.actors[id].house = prison.includes(id as NpcId) ? 'prison' : 'living';
  s.actors.hero.house = heroWing;
  const rk = [...npcs.filter((x) => !prison.includes(x as NpcId)), 'hero', ...prison] as CharId[];
  if (heroWing === 'prison') { rk.splice(rk.indexOf('hero'), 1); rk.push('hero'); }
  s.today.mainRanking = rk;
}

describe('DAY1 のゲームホール待機（11:30）', () => {
  it('雑談の話題に、朝・食事・前日・館の棟の話が出ない（友好度が高くても）', () => {
    for (const f of [0, 60, 90]) {
      for (const npc of NPCS) {
        const s = hallWait(3, f);
        for (const tp of allPicks(s, npc)) {
          expect(tp.kind, `${npc} ${tp.id}`).toBe('self');
          expect(text(tp), `${npc} ${tp.id}`).not.toMatch(/おはよう|朝ごはん|昨日|昨夜|毎朝|毎晩|毎日|何日|ここに来てから|リビング|遊戯室|談話室|書斎|冷蔵庫|部屋着|奈落棟/);
        }
      }
    }
  });

  it('クロエ・ココの「おはようございます。朝ごはん……」は選ばれない', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      for (const npc of ['npc_05_shiraishi', 'npc_03_kurose'] as NpcId[]) {
        expect(allPicks(hallWait(seed), npc).map((x) => x.id)).not.toContain('h_morning');
      }
    }
  });

  it('それでも、どの人にも話せる身の上の話が残っている（雑談が空にならない）', () => {
    for (const npc of NPCS) expect(allPicks(hallWait(7), npc).length, npc).toBeGreaterThan(0);
  });
});

describe('時間帯', () => {
  it('朝の話（おはよう）は、館で朝を迎えた日の 11:00 まで', () => {
    const s = freshState(5);
    s.day = 2;
    wings(s, [], 'living');
    delete s.today.mainRanking;
    for (const id of aliveNpcs(s)) placeIn(s, id, 'dining');
    placeIn(s, 'hero', 'dining');
    const morningIds = (m: number) => { at(s, 'morning', m); return NPCS.filter((n) => allPicks(structuredClone(s), n).some((x) => x.when?.time === 'morning')); };
    expect(morningIds(8 * 60 + 30).length).toBeGreaterThan(5);
    expect(morningIds(11 * 60 + 10)).toEqual([]);
  });

  it('部屋着の話は 21:30 から（夕食の時間には出ない）', () => {
    const s = freshState(6);
    s.day = 2;
    wings(s, [], 'living');
    addFriend(s, 'hero', 'npc_03_kurose', 40);
    const wear = (m: number) => { at(s, 'night', m); return NPCS.filter((n) => allPicks(structuredClone(s), n).some((x) => x.when?.time === 'wear')); };
    expect(wear(19 * 60 + 40)).toEqual([]);
    expect(wear(22 * 60).length).toBeGreaterThanOrEqual(4);
  });
});

describe('奈落棟', () => {
  const P = ['npc_06_kiryu', 'npc_07_tachibana', 'npc_03_kurose'] as NpcId[];

  it('奈落マッチの前は「今夜の試合」の話（bad）、越えた後の夜・翌朝は「越えた」の話（prison）', () => {
    const s = freshState(8);
    s.day = 2;
    wings(s, P, 'prison');
    at(s, 'house', 15 * 60);
    expect(allPicks(structuredClone(s), 'npc_06_kiryu').map((x) => x.id)).toContain('rc_bad');
    s.today.prisonRanking = [...P, 'hero'] as CharId[];
    at(s, 'night', 21 * 60);
    const after = allPicks(structuredClone(s), 'npc_06_kiryu').map((x) => x.id);
    expect(after).toContain('rc_prison');
    expect(after).not.toContain('rc_bad');
  });

  it('奈落マッチの後は「今夜の試合」の話題が出ない。棟で食事をする前に「ここのごはん」の話をしない', () => {
    const s = freshState(9);
    s.day = 2;
    wings(s, P, 'prison');
    at(s, 'house', 15 * 60);
    for (const n of P) {
      const ids = allPicks(structuredClone(s), n).map((x) => x.id);
      if (n === 'npc_03_kurose') expect(ids).not.toContain('h_pr1'); // ここのごはん、パンばっかり
    }
    s.today.prisonRanking = [...P, 'hero'] as CharId[];
    at(s, 'night', 21 * 60);
    for (const n of P) {
      const all = allPicks(structuredClone(s), n);
      for (const tp of all) expect(text(tp), `${n} ${tp.id}`).not.toMatch(/今夜の試合|昨日は奈落棟|戻ってこ/);
    }
  });
});

describe('台本の条件の付け忘れ（tools/approach_talk/*.txt）', () => {
  const each = (f: (npc: NpcId, tp: Topic, t: string) => void) => { for (const npc of ALL) for (const tp of topics(npc)) f(npc, tp, text(tp)); };

  it('「おはよう」「朝ごはん」の話は朝の話題だけ', () => {
    each((npc, tp, t) => { if (/おはよう|朝ごはん/.test(tp.lines.map((l) => l[0]).join())) expect(tp.when?.time, `${npc} ${tp.id}`).toBe('morning'); });
  });

  it('部屋着の話は部屋着の時間（wear）だけ', () => {
    each((npc, tp) => { if (/部屋着/.test(tp.lines.map((l) => l[0]).join())) expect(tp.when?.time, `${npc} ${tp.id}`).toBe('wear'); });
  });

  it('「毎日」「毎朝」「毎晩」「何日も」の館の暮らしは DAY3 から、「昨夜」は DAY2 から', () => {
    each((npc, tp, t) => {
      if (tp.kind !== 'self' && tp.kind !== 'house') return;
      const lead = tp.lines.map((l) => l[0]).join();
      if (/毎朝|毎晩|何日も|ここ来てから、もう/.test(lead) || /昨日と|毎日(見て|少しずつ)|銘柄が毎朝/.test(t)) expect(tp.when?.minDay ?? 0, `${npc} ${tp.id}`).toBeGreaterThanOrEqual(3);
      if (/昨夜|ここに来てから/.test(lead)) expect(tp.when?.minDay ?? 0, `${npc} ${tp.id}`).toBeGreaterThanOrEqual(2);
    });
  });

  it('冷蔵庫・遊戯室の誘いは生活棟だけ。館の部屋の話は棟を見てから', () => {
    each((npc, tp, t) => {
      const lead = tp.lines.map((l) => l[0]).join();
      if (/冷蔵庫|遊戯室の|遊戯室で/.test(lead) && tp.kind !== 'house') expect(tp.when?.wing, `${npc} ${tp.id}`).toBe('living');
      if (tp.kind === 'self' && /リビング|遊戯室|談話室|書斎|冷蔵庫/.test(t)) expect(!!(tp.when?.house || tp.when?.wing === 'living' || tp.when?.minDay), `${npc} ${tp.id}`).toBe(true);
    });
  });

  it('「今夜の試合」は奈落マッチの前（pm）の話題か、奈落マッチ前に限られる bad の振り返りだけ', () => {
    each((npc, tp, t) => { if (/今夜の試合|今夜の卓/.test(t) && !(tp.kind === 'recap' && tp.when?.res === 'bad')) expect(tp.when?.pm, `${npc} ${tp.id}`).toBe(true); });
  });

  it('奈落マッチを越えた話（rc_prison）は、まだ奈落棟にいる相手への言い方（戻った・おかえり・昨日は奈落棟 は無い）', () => {
    each((npc, tp, t) => { if (tp.kind === 'recap' && tp.when?.res === 'prison') expect(t, `${npc}`).not.toMatch(/昨日は奈落棟|戻ってこ|戻った|おかえり|行きたくない|行かん/); });
  });

  it('DAY1 のクラウン・マッチ前に出せる身の上の話が、どの人にもある', () => {
    for (const npc of ALL) expect(topics(npc).filter((tp) => tp.kind === 'self' && !tp.tier && !tp.when && firstDayFits(tp)).length, npc).toBeGreaterThanOrEqual(1);
  });
});

describe('ふだんの雑談の一言（npc/lines.ts の say）', () => {
  it('館の食事の話は DAY1 の夕食の後から、「毎日ずれていく」「昨日と」は DAY2 から', async () => {
    const { stayFits, timeFits } = await import('../src/npc/lines');
    const s = freshState(1);
    s.day = 1;
    at(s, 'house', 15 * 60);
    expect(stayFits('ここの飯、うまいなあ。楽屋弁当とは大違いだ。', s)).toBe(false);
    expect(stayFits('協力と裏切りの釣り合う点が、毎日ずれていく。', s)).toBe(false);
    at(s, 'night', 21 * 60);
    expect(stayFits('ここの飯、うまいなあ。楽屋弁当とは大違いだ。', s)).toBe(true);
    s.day = 2;
    expect(stayFits('リビングのごはん、昨日と一品だけ違うんだよ。気づいた？', s)).toBe(true);
    expect(timeFits('朝の書斎は静かでいいですね。考えごとに向いています。', 22)).toBe(false);
    expect(timeFits('眠い時の判断は、酔っている時とほとんど変わらないの。早く寝なさい。', 9)).toBe(false);
  });
});
