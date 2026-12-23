/**
 * サプライズの誕生日会（core/birthday.ts、2026-12-04 本人「採用で」）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { aliveNpcs } from '../src/core/state';
import { addFriend, friendOf } from '../src/core/friendship';
import { todaysTalk, talkOf } from '../src/core/talkEvents';
import { arrowSetup } from '../src/core/arrowNight';
import { BDAY, ORGANIZERS, birthdayOf, chooseRole, organizerIn, orgLines, partyTonight, reactLines, resolveMissed, resolveParty, saveBirthday } from '../src/core/birthday';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

function dayState(seed: number, day: number, wingSize: number, opts: { without?: NpcId[] } = {}): GameState {
  const s = freshState(seed);
  s.day = day;
  s.phase = 'house';
  const npcs = aliveNpcs(s).filter((x) => !(opts.without ?? []).includes(x));
  const here = npcs.slice(0, wingSize);
  for (const id of aliveNpcs(s)) s.actors[id].house = here.includes(id) ? 'living' : 'prison';
  s.actors.hero.house = 'living';
  saveBirthday(s, { day });
  return s;
}

describe('誕生日会', () => {
  it('決まった日に、言い出し役が会話イベントの枠で持ちかける。祝われる人は同じ棟の別の人', () => {
    const s = dayState(1, 2, 5);
    const p = todaysTalk(s)!;
    expect(p.id).toBe('birthday');
    const b = birthdayOf(s);
    expect(b.org).toBe(p.npc);
    expect(b.who).not.toBe(b.org);
    expect(s.actors[b.who!].house).toBe('living');
    expect(partyTonight(s)).toBeTruthy();
  });
  it('言い出し役は順番の人がいなくても誰かが代わる（1 人に縛らない）', () => {
    const s = dayState(2, 3, 4, { without: ORGANIZERS });
    const p = todaysTalk(s)!;
    expect(p.id).toBe('birthday');
    expect(ORGANIZERS).not.toContain(p.npc);
    expect(orgLines(p.npc).open.length).toBeGreaterThan(0);
    expect(organizerIn(['npc_12_kuze', 'npc_07_tachibana'] as NpcId[])).toBe('npc_07_tachibana');
  });
  it('持ちかける前に祝われる人が棟分けで別の棟へ移ったら、今いる顔ぶれで決め直す（12-21 DAY3 の不具合）', () => {
    const s = dayState(1, 3, 6);
    const p = todaysTalk(s)!;
    expect(p.id).toBe('birthday');
    const gone = birthdayOf(s).who!;
    s.actors[gone].house = 'prison';
    const q = todaysTalk(s)!;
    const b = birthdayOf(s);
    expect(q.id).toBe('birthday');
    expect(b.who).not.toBe(gone);
    expect(s.actors[b.who!].house).toBe('living');
    expect(s.actors[q.npc].house).toBe('living');
    expect(q.target).toBe(b.who);
  });
  it('持ちかけた後（手伝い方を決めた後）は決め直さない。夜に取りやめになる', () => {
    const s = dayState(2, 3, 6);
    todaysTalk(s);
    chooseRole(s, 'guest');
    const who = birthdayOf(s).who!;
    s.actors[who].house = 'prison';
    todaysTalk(s);
    expect(birthdayOf(s).who).toBe(who);
  });
  it('棟の人が少ない日は翌日にずれる', () => {
    const s = dayState(3, 2, 2);
    expect(todaysTalk(s)?.id).not.toBe('birthday');
    expect(birthdayOf(s).day).toBe(3);
  });
  it('誕生日会の夜はアロー・ナイトを起こさない', () => {
    const s = dayState(4, 2, 7);
    todaysTalk(s);
    expect(partyTonight(s)).toBeTruthy();
    expect(arrowSetup(s)).toBeNull();
  });
  it('手伝って来ると少し友好度が上がる（12-23）。手伝うと言って来ないと言い出し役が下がる', () => {
    const s = dayState(5, 2, 5);
    todaysTalk(s);
    const b0 = chooseRole(s, 'food');
    const who = b0.who!;
    const org = b0.org!;
    const f0 = friendOf(s, who);
    const o0 = friendOf(s, org);
    resolveParty(s, b0, 'plain');
    expect(friendOf(s, who)).toBeGreaterThan(f0);
    expect(friendOf(s, who)).toBeLessThanOrEqual(f0 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
    expect(friendOf(s, org)).toBeGreaterThanOrEqual(o0);
    expect(birthdayOf(s).done).toBe('party');
    const s2 = dayState(5, 2, 5);
    todaysTalk(s2);
    const b2 = chooseRole(s2, 'invite', aliveNpcs(s2).find((x) => s2.actors[x].house === 'living' && x !== birthdayOf(s2).who && x !== birthdayOf(s2).org));
    addFriend(s2, 'hero', b2.org!, 30);
    const o2 = friendOf(s2, b2.org!);
    resolveMissed(s2, b2);
    expect(friendOf(s2, b2.org!)).toBeLessThan(o2);
  });
  it('台詞：候補の全員に祝われた時の反応があり、言い出し役 4 人に持ちかけと会の台詞がある', () => {
    for (const id of Object.keys(NPC_BY_ID) as NpcId[]) {
      const r = reactLines(id);
      expect(r.surprise && r.knew && r.thanks).toBeTruthy();
    }
    for (const o of ORGANIZERS) expect(BDAY.organizers[o].open.length).toBe(3);
    expect(talkOf(freshState(1)).done).toBeDefined();
  });
});
