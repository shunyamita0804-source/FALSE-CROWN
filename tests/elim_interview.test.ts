import { describe, expect, it } from 'vitest';
import DATA from '../src/data/elim_interview.json';
import { heroLastWord, heroRecap, heroSendOff, HERO_WORDS, interviewFacts, npcInterview, INTERVIEW } from '../src/core/elimInterview';
import { aliveIds, rel } from '../src/core/state';
import { NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import { freshState } from './helpers';

const KEYS = Object.keys((DATA as { expr: Record<string, string> }).expr);
const people = (DATA as unknown as { people: Record<string, Record<string, unknown[]>> }).people;

/** 奈落マッチが終わった所の状態（4 人の奈落棟、最下位が脱落） */
function afterPrison(seed: number) {
  const s = freshState(seed);
  const ids = aliveIds(s);
  s.today.mainRanking = [...ids];
  const prison = ids.slice(-4);
  s.today.prisonRanking = [...prison].reverse();
  s.today.prisonScores = Object.fromEntries(s.today.prisonRanking.map((id, i) => [id, 100 - i * 10]));
  return { s, out: s.today.prisonRanking[3] };
}

describe('脱落者インタビュー', () => {
  it('台詞の表：人ごとの鍵は決まった物だけで、_default は全部の鍵を持つ', () => {
    for (const k of KEYS) expect(people._default[k]?.length, k).toBeGreaterThan(0);
    for (const [id, p] of Object.entries(people)) {
      if (id !== '_default') expect(NPC_BY_ID[id as NpcId], id).toBeTruthy();
      for (const k of Object.keys(p)) expect(KEYS, `${id}.${k}`).toContain(k);
    }
  });

  it('相手の名前は呼び方ごと差し込むので、台詞の側に「さん」を重ねない', () => {
    for (const [id, p] of Object.entries(people)) for (const [k, list] of Object.entries(p)) {
      expect(JSON.stringify(list), `${id}.${k}`).not.toMatch(/\{(w|target|holder|above|winner)\}(さん|ちゃん|くん)/);
    }
  });

  it('全員分：差し込みが残らず、振り返り（クラウン・マッチと奈落マッチ）と締めが入る', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { s, out } = afterPrison(seed);
      const lines = npcInterview(s, out, { main: 'クラウン・インサイト', prison: 'ナンバー・リレー（奈落版）' });
      const text = lines.map((l) => l.text).join('\n');
      expect(text.replace(/\{short:[a-z0-9_]+\}/g, ''), text).not.toMatch(/[{}]/);
      expect(text).not.toContain('（奈落版）');
      expect(text).not.toMatch(/さんさん|ちゃんさん|くんさん/);
      expect(text).toContain('クラウン・インサイト');
      expect(text).toContain('ナンバー・リレー');
      expect(lines.filter((l) => l.speaker === out).length).toBeGreaterThanOrEqual(4);
      expect(lines[lines.length - 1].speaker).toBe('narrator');
    }
  });

  it('点差：同点は決定戦、僅差は点差、大差は 1 位の話', () => {
    const { s, out } = afterPrison(3);
    const above = s.today.prisonRanking![2];
    s.today.prisonScores![out] = s.today.prisonScores![above];
    // 決定戦をせずに、細かい成績やパズルの順位で決まった同点は「決定戦」と言わない
    expect(interviewFacts(s, out).prison).toMatchObject({ tie: false, even: true });
    const said = npcInterview(s, out, { main: 'クラウン・インサイト', prison: 'ナンバー・リレー' }).map((l) => l.text).join('\n');
    expect(said).toContain('同点');
    expect(said).not.toMatch(/決定戦|強すぎ|完敗/);
    s.today.broke = [[above, out]];
    expect(interviewFacts(s, out).prison).toMatchObject({ tie: true });
    s.today.prisonScores![out] = s.today.prisonScores![above]! - 2;
    expect(interviewFacts(s, out).prison).toMatchObject({ tie: false, close: true, diff: 2 });
    s.today.prisonScores![out] = 10;
    expect(interviewFacts(s, out).prison).toMatchObject({ close: false });
  });

  it('応援：主人公は友好度が足りなければ出ない（補正なし）。仲のいい NPC と嫌いな NPC は好意で決まる', () => {
    const { s, out } = afterPrison(5);
    const npcs = aliveIds(s).filter((x) => x !== 'hero' && x !== out) as CharId[];
    for (const x of npcs) { rel(s, out, x).like = 0; rel(s, out, x).hostility = 0; }
    s.friend = { ...(s.friend ?? {}), [out as NpcId]: 0 };
    let f = interviewFacts(s, out);
    expect(f.cheers).toEqual([]);
    expect(f.jab).toBeUndefined();
    rel(s, out, npcs[0]).like = 60;
    rel(s, out, npcs[1]).like = -60;
    f = interviewFacts(s, out);
    expect(f.cheers).toEqual([{ to: npcs[0], kind: 'cheerFriend' }]);
    expect(f.jab).toBe(npcs[1]);
    s.friend = { ...(s.friend ?? {}), [out as NpcId]: INTERVIEW.heroFriend };
    expect(interviewFacts(s, out).cheers.map((c) => c.kind)).toEqual(['cheerHero', 'cheerFriend']);
  });

  it('救いの鍵で入れ替わった人は、そのことを話す', () => {
    const { s, out } = afterPrison(8);
    const ids = aliveIds(s).filter((x) => x !== out);
    s.today.rescue = { holder: ids[0], status: 'used', target: ids[1], swapped: out, declined: [] };
    const f = interviewFacts(s, out);
    expect(f.swapped).toEqual({ holder: ids[0], target: ids[1] });
  });

  it('主人公の退場：日ごとの振り返り・最後のひと言 3 つ・見送り（いなければ誰も来ない）', () => {
    const s = freshState(11);
    const ids = aliveIds(s);
    s.today.mainRanking = [...ids.filter((x) => x !== 'hero'), 'hero'];
    s.today.prisonRanking = [...ids.slice(-3).filter((x) => x !== 'hero'), 'hero'];
    const recap = heroRecap(s, (id) => id);
    expect(recap.some((l) => l.text.includes('DAY1'))).toBe(true);
    for (const w of HERO_WORDS) expect(heroLastWord(w).every((l) => l.text.length > 0)).toBe(true);
    const none = heroSendOff(s);
    expect(none.length).toBe(1);
  });

  it('奈落マッチの感想で褒めた相手には、続けて毒を吐かない', () => {
    const { s, out } = afterPrison(5);
    const winner = s.today.prisonRanking![0];
    for (const x of aliveIds(s)) if (x !== 'hero' && x !== out) { rel(s, out, x).like = 30; rel(s, out, x).hostility = 0; }
    if (winner !== 'hero') { rel(s, out, winner).like = -60; rel(s, out, winner).hostility = 60; }
    expect(interviewFacts(s, out).jab).toBeUndefined();
  });
});
