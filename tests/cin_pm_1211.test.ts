/**
 * インサイト 12-11 本人の通しプレイの指摘（スレッド「インサイトの個別チャットと見た目の指摘を直す」）。
 * - 向こうから「教え合わない？」と誘われて主人公が断った時、向こうが断ったような文（dealNo）で返さない。
 * - 教えるのは同じ相手に 1 ラウンド 1 回まで。答えを教えた答えは、もうヒントも答えも出さない。自分のチームが当てた答えはヒントではなく答えの話。
 * - 「答え分かったんでしょ」は、相手のチームが当てたと分かっている時だけ・まだ聞いていない／もらっていない時だけ。
 * - 案の文字数（仮名だけの言葉）と 1 文字違いの判定。
 * - お題の言い換えのヒント（お題「虫」に「虫」）が問題に残っていない。
 */
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/chat.json';
import pm from '../src/locales/ja/pm_lines.json';
import BANK from '../src/data/cin_questions.json';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, lenFits, nearSame, type CinState } from '../src/matches/cin';
import { heroOptions, npcReply, personaOf, type PmOption, type PmScene, type PmWho } from '../src/core/cin_pm';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed = 31) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const mine = s.teams.find((x) => x.members.includes('hero'))!;
  const other = s.teams.find((x) => x !== mine)!.members[0];
  return { s, other };
}
function scene(s: CinState, over: Partial<PmScene> = {}): PmScene {
  return {
    me: 'hero', heroGender: 'm', team: (id) => s.team[id] as never, solving: true, stage: s.stage, qi: s.qi, phase: s.phase,
    candOf: () => 'りんご', myClue: '赤い', fakeClue: '青い', myAnswer: null, solvedTeam: () => false, dealt: () => false,
    gaveClue: () => false, gotClue: () => false, pactTo: () => false, pactFrom: () => false, dinner: null, secretFrom: null,
    leaked: false, canAskBuy: () => true, meeting: null, ...over,
  };
}
const who = (over: Partial<PmWho> = {}): PmWho => ({
  r: { like: 30, trust: 60, wary: 0, hostility: 0, threat: 0 } as never, hr: { like: 30, trust: 60, wary: 0 } as never, p: personaOf('npc_04_mido' as CharId),
  bond: 50, knows: [], clue: '甘い', fake: '苦い', answer: null, cand: 'みかん', ...over,
});
const ids = (o: PmOption[]) => o.map((x) => x.id);

describe('インサイト 12-11：個別チャットの指摘', () => {
  it('誘いを主人公が断ると、向こうは引き下がる文で返す（向こうが断る文 dealNo は使わない）', () => {
    const { s } = start();
    const o: PmOption = { id: 'pitchNo', tag: 'no', key: 'cin.pm.r.pitchNo', act: 'r.pitchNo', re: 1 };
    const r = npcReply('npc_04_mido' as CharId, who(), scene(s), o, 'x');
    expect(r.lines[0].key).toBe('cin.pm.n.pitchDeclined');
    const m: PmOption = { id: 'meetNo', tag: 'no', key: 'cin.pm.r.meetNo', act: 'r.meetNo', re: 1 };
    expect(npcReply('npc_04_mido' as CharId, who(), scene(s), m, 'y').lines[0].key).toBe('cin.pm.n.meetDeclined');
    // 文は口調の型にも人ごとにもある（リチャードの「今回は断る。私に得がない」は使わない）
    for (const k of ['cin.pm.n.pitchDeclined', 'cin.pm.n.meetDeclined']) expect((ja as Record<string, string>)[k]).toBeTruthy();
    const per = pm as unknown as Record<string, Record<string, string[]>>;
    for (const id of ['npc_02_kanzaki', 'npc_04_mido', 'npc_16_yulia', 'npc_17_allen', 'npc_20_marlene']) {
      expect(per[id]['cin.pm.n.pitchDeclined']?.[0]).toBeTruthy();
      expect(per[id]['cin.pm.n.pitchDeclined'][0]).not.toMatch(/断る|得がない/);
    }
  });

  it('教えるのは同じ相手に 1 ラウンド 1 回まで・答えを教えた答えはヒントも答えも出さない', () => {
    const { s, other } = start();
    // まだ何も教えていない：ヒントを教えられる
    expect(ids(heroOptions(s, scene(s), other))).toContain('give');
    // このラウンドにもう教えた：ヒントも答えも出ない
    const after = heroOptions(s, scene(s, { gaveRound: () => true, myAnswer: 'りんご' }), other);
    expect(ids(after)).not.toContain('give');
    expect(ids(after)).not.toContain('tell');
    // 自分のチームが当てた答え：ヒントではなく答えの話（ヒントの「教える」は出ない）
    const solved = ids(heroOptions(s, scene(s, { myAnswer: 'りんご' }), other));
    expect(solved).toContain('tell');
    expect(solved).not.toContain('give');
    expect(solved).not.toContain('trade');
    // 答えをもう教えた：次のラウンドでも、その答えのヒント・答えは出ない
    const told = ids(heroOptions(s, scene(s, { myAnswer: 'りんご', toldAnswer: () => true }), other));
    expect(told).not.toContain('tell');
    expect(ids(heroOptions(s, scene(s, { toldAnswer: () => true }), other))).not.toContain('give');
  });

  it('「答え分かったんでしょ」は、当てたと分かっていて、まだ聞いていない・もらっていない時だけ', () => {
    const { s, other } = start();
    const base = { solvedTeam: () => true };
    expect(ids(heroOptions(s, scene(s, { ...base, seesSolved: () => true }), other))).toContain('askAnswer');
    expect(ids(heroOptions(s, scene(s, { ...base, seesSolved: () => false }), other))).not.toContain('askAnswer');
    expect(ids(heroOptions(s, scene(s, { ...base, seesSolved: () => true, askedAnswer: () => true }), other))).not.toContain('askAnswer');
    expect(ids(heroOptions(s, scene(s, { ...base, seesSolved: () => true, gotAnswer: () => true }), other))).not.toContain('askAnswer');
    // 自分のチームがもう当てた答えは聞かない
    expect(ids(heroOptions(s, scene(s, { ...base, seesSolved: () => true, myAnswer: 'りんご' }), other))).not.toContain('askAnswer');
    // 相手のチームがまだ：出ない
    expect(ids(heroOptions(s, scene(s, { seesSolved: () => true }), other))).not.toContain('askAnswer');
  });

  it('案の文字数と 1 文字違い', () => {
    const { s } = start();
    const lane = 0;
    const ans = (BANK as unknown as { ja: { answer: string; id: string }[] }).ja.find((q) => q.id === s.qs[s.qi * 3 + lane])?.answer ?? '';
    expect(ans).toBeTruthy();
    expect(lenFits(s, lane, ans)).toBe(true);
    expect(lenFits(s, lane, ans + 'ア')).toBe(false);
    expect(lenFits(s, lane, '漢字まじり')).toBe(true);
    expect(nearSame('ナナホシテントウ', 'ナナホシテンドウ')).toBe(true);
    expect(nearSame('ナナホシテントウ', 'ななほしてんとう')).toBe(false);
    expect(nearSame('カマキリ', 'ミツバチ')).toBe(false);
  });

  it('お題の言い換えのヒントが残っていない（お題「虫」に「虫」など）', () => {
    const B = BANK as unknown as { ja: { id: string; clues?: { h: string }[][] }[]; topics: { ja: { name: string; qs: string[] }[] } };
    const SAME: Record<string, string[]> = { 虫: ['虫'], スポーツ: ['スポーツ'], 乗り物: ['乗り物'], 動物園: ['動物園にいる'], 昔の日本: ['昔の日本'], 行事: ['行事', '日本の行事'], 町: ['町にある'], 甘いもの: ['甘い'], 夏のもの: ['夏'] };
    const bad: string[] = [];
    for (const tp of B.topics.ja) for (const id of tp.qs) {
      const q = B.ja.find((x) => x.id === id);
      if (!q?.clues || id.startsWith('sil_')) continue;
      for (const st of q.clues) for (const c of st) if (c.h === tp.name || (SAME[tp.name] ?? []).includes(c.h)) bad.push(`${tp.name}:${id}:${c.h}`);
    }
    expect(bad).toEqual([]);
  });
});
