import { describe, expect, it } from 'vitest';
import LINES from '../src/data/reversal_lines.json';
import { recordMainAftermath } from '../src/core/aftermath';
import { interviewFacts } from '../src/core/elimInterview';
import { applyRescue, autoRescue, boardTexts, forgoRescue, medals, provisional, resolveNpcRescue, startRescueDay } from '../src/core/rescue';
import { applyReversal, canChooseReversal, chooseReversal, closeReversal, grantReversal, reversalUsable, reversalVictim } from '../src/core/reversal';
import { reversalLine } from '../src/core/reversalLines';
import { aliveIds, nameOf, rel } from '../src/core/state';
import { applyMainResult, eliminate } from '../src/core/tournament';
import type { GameState } from '../src/core/types';
import { friendOf } from '../src/core/friendship';
import { NPC_IDS, POOL_IDS, type CharId, type NpcId } from '../src/data/characters';
import { scheduleFor } from '../src/data/config';
import { freshState } from './helpers';

/** 主人公が at 番目（0 から。負なら後ろから）の順位発表の直後 */
function ranked(day: number, at: number, key = true): GameState {
  const s = freshState(1);
  for (let d = 1; d < day; d++) { eliminate(s, aliveIds(s).filter((p) => p !== 'hero').at(-1)!); s.day = d + 1; }
  if (key) grantReversal(s, 'living');
  const rest = aliveIds(s).filter((p) => p !== 'hero');
  const i = at < 0 ? rest.length + 1 + at : at;
  applyMainResult(s, [...rest.slice(0, i), 'hero', ...rest.slice(i)], {});
  return s;
}
const first = (s: GameState) => s.today.mainRanking![0] as NpcId;
const love = (s: GameState, a: CharId, b: CharId) => Object.assign(rel(s, a, b), { like: 90, trust: 80 });
const prisonN = (s: GameState) => aliveIds(s).filter((p) => s.actors[p].house === 'prison').length;
const never = async () => { throw new Error('主人公に聞いてはいけない'); };
/** 画面（ui/rescue.ts）と同じ順で進める */
async function run(s: GameState, use: boolean, accept = true): Promise<CharId | null> {
  startRescueDay(s);
  if (canChooseReversal(s)) chooseReversal(s, use);
  if (first(s) !== ('hero' as CharId)) await resolveNpcRescue(s, first(s), async () => accept);
  if (canChooseReversal(s)) chooseReversal(s, use);
  const swapped = applyReversal(s);
  closeReversal(s);
  return swapped;
}

describe('逆転の鍵', () => {
  it('DAY1〜9：主人公が残り、生活棟に残るはずだった最下位の人が代わりに奈落棟へ。人数も友好度も変わらない', async () => {
    for (let day = 1; day <= 9; day++) {
      const s = ranked(day, -1);
      startRescueDay(s);
      const lowest = provisional(s).lowestLiving!;
      const before = JSON.stringify(aliveIds(s).map((a) => s.actors[a].rel));
      const friends = aliveIds(s).filter((p) => p !== 'hero').map((p) => friendOf(s, p));
      expect(await run(s, true)).toBe(lowest);
      expect(s.actors.hero.house).toBe('living');
      expect(s.actors[lowest].house).toBe('prison');
      expect(prisonN(s)).toBe(scheduleFor(day).prison);
      expect(JSON.stringify(aliveIds(s).map((a) => s.actors[a].rel))).toBe(before);
      expect(aliveIds(s).filter((p) => p !== 'hero').map((p) => friendOf(s, p))).toEqual(friends);
      expect(s.reversal).toMatchObject({ status: 'used', usedDay: day, swapped: lowest });
      expect(s.board.some((b) => b.text.includes('逆転の鍵'))).toBe(true);
    }
  });

  it('使えるのは 1 回だけ。生活棟に残る時・持っていない時・使わないと決めた後は聞かない', async () => {
    const s = ranked(1, -1);
    await run(s, true);
    s.actors.hero.house = 'prison';
    delete s.today.rescueDay!.reversal;
    expect(canChooseReversal(s)).toBe(false);
    expect(applyReversal(s)).toBeNull();
    const living = ranked(1, 3); startRescueDay(living);
    expect(canChooseReversal(living)).toBe(false);
    const none = ranked(1, -1, false); startRescueDay(none);
    expect(canChooseReversal(none)).toBe(false);
    const kept = ranked(1, -1);
    expect(await run(kept, false)).toBeNull();
    expect(kept.actors.hero.house).toBe('prison');
    expect(kept.reversal!.status).toBe('held');
    expect(canChooseReversal(kept)).toBe(false);
  });

  it('同じ日に救いの鍵で別の人が救われると、入れ替わるのは 2 人', async () => {
    const s = ranked(1, -1);
    const { living, prison } = provisional(s);
    love(s, first(s), prison[0]);
    const swapped = await run(s, true);
    const u = s.today.rescueDay!.uses[0];
    expect(u).toMatchObject({ target: prison[0], swapped: living.at(-1) });
    expect(swapped).toBe(living.at(-2));
    expect(s.actors.hero.house).toBe('living');
    expect(s.actors[prison[0]].house).toBe('living');
    expect(prisonN(s)).toBe(4);
    // 掲示板の奈落棟の一覧も、最後の棟と合う
    const list = boardTexts(s).find((b) => b.text.includes('奈落棟：'))!.text;
    for (const id of aliveIds(s)) expect(list.split('奈落棟：')[1].split('、').includes(nameOf(s, id)), id).toBe(s.actors[id].house === 'prison');
  });

  it('使うと決めた主人公に救いの鍵が使われると、救いの鍵も消える（入れ替わりは 1 人、聞かれない、関係は動かない）', async () => {
    const s = ranked(1, -1);
    const holder = first(s);
    love(s, holder, 'hero');
    startRescueDay(s);
    const lowest = provisional(s).lowestLiving!;
    chooseReversal(s, true);
    const before = JSON.stringify(aliveIds(s).map((a) => s.actors[a].rel));
    expect(await resolveNpcRescue(s, holder, never)).toBeNull();
    expect(s.today.rescueDay).toMatchObject({ uses: [], done: true, reversal: { use: true, wastedBy: holder } });
    expect(medals(s).at(-1)).toMatchObject({ holder, status: 'used', target: 'hero' });
    expect(applyReversal(s)).toBe(lowest);
    expect(JSON.stringify(aliveIds(s).map((a) => s.actors[a].rel))).toBe(before);
    expect(prisonN(s)).toBe(4);
  });

  it('使わないと決めた後に救いの鍵で救われたら、逆転の鍵は残る', async () => {
    const s = ranked(1, -1);
    love(s, first(s), 'hero');
    await run(s, false);
    expect(s.actors.hero.house).toBe('living');
    expect(s.reversal!.status).toBe('held');
  });

  it('救いの鍵で生活棟から落とされた時も、その場で使える。落とされた出来事は残らない', async () => {
    const s = ranked(1, 7);
    const { prison } = provisional(s);
    love(s, first(s), prison[2]);
    startRescueDay(s);
    expect(canChooseReversal(s)).toBe(false);
    const swapped = await run(s, true);
    expect(s.today.rescueDay!.uses[0].swapped).toBe('hero');
    expect(s.actors.hero.house).toBe('living');
    expect(swapped).toBe(s.today.mainRanking![6]);
    expect(s.actors[prison[2]].house).toBe('living');
    const haps = recordMainAftermath(s);
    expect(haps.map((h) => h.kind)).toEqual(['rescued']);
  });

  it('1 位の人は入れ替わらない。DAY 9 で救われた人しか残っていない時は、その人が戻る', async () => {
    const s = ranked(9, 1);
    const [top, , a] = s.today.mainRanking!;
    love(s, top, a);
    expect(await run(s, true)).toBe(a);
    expect(s.actors[top].house).toBe('living');
    expect(s.actors.hero.house).toBe('living');
    expect(prisonN(s)).toBe(2);
    expect(recordMainAftermath(s)).toEqual([]);
    const list = boardTexts(s).find((b) => b.text.includes('奈落棟：'))!.text;
    expect(list).toContain(nameOf(s, a));
    expect(list.split('奈落棟：')[1]).not.toContain(nameOf(s, 'hero'));
  });

  it('1 大会に 1 本。DAY 9 の結果発表まで使え、使わなければ失効する', async () => {
    const s = ranked(9, 1);
    expect(grantReversal(s, 'prison')).toBe(false);
    s.actors.hero.house = 'living';
    startRescueDay(s);
    forgoRescue(s, first(s));
    closeReversal(s);
    expect(s.reversal!.status).toBe('expired');
    expect(reversalUsable(s)).toBe(false);
    const s8 = ranked(8, 1);
    autoRescue(s8);
    expect(s8.reversal!.status).toBe('held');
    const s9 = ranked(9, 1);
    autoRescue(s9);
    expect(s9.reversal!.status).toBe('expired');
    const s10 = freshState(2); s10.day = 10;
    expect(grantReversal(s10, 'living')).toBe(false);
  });

  it('いま入れ替わる人が決まらなければ聞かない（生活棟が 1 位だけ）', () => {
    const s = ranked(3, -1);
    startRescueDay(s);
    for (const id of s.today.mainRanking!.slice(1)) s.actors[id].house = 'prison';
    expect(reversalVictim(s)).toBeNull();
    expect(canChooseReversal(s)).toBe(false);
  });
});

describe('鍵で入れ替わった後の台詞', () => {
  it('全員に、代わりに落ちた時と救いの鍵が消えた時の一言がある。1 文だけ', () => {
    for (const id of [...POOL_IDS, 'npc_99_none' as NpcId]) for (const fam of ['swapped', 'wasted'] as const) {
      const line = reversalLine(fam, id);
      expect(line, `${id} ${fam}`).toBeTruthy();
      expect(line).not.toMatch(/[{}]/);
      expect(line.replace(/[。！？……]+$/, ''), `${id} ${fam}`).not.toMatch(/[。！]/);
    }
    for (const id of POOL_IDS) expect(id in LINES, id).toBe(true);
  });
  it('脱落のインタビュー：今の救いの鍵の記録からも、入れ替わった事を振り返る', () => {
    const s = ranked(1, 3, false);
    startRescueDay(s);
    const { prison } = provisional(s);
    const swapped = applyRescue(s, first(s), prison[0])!;
    expect(interviewFacts(s, swapped).swapped).toEqual({ holder: first(s), target: prison[0] });
    expect(interviewFacts(s, prison[1]).swapped).toBeUndefined();
  });
});
