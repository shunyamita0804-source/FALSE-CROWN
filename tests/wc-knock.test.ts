import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/state';
import { POOL_IDS, NPC_IDS } from '../src/data/characters';
import { friendOf } from '../src/core/friendship';
import { KNOCK, doorDue, knockLines, knockable, resolveDoor, resolveKnock } from '../src/core/wcKnock';
import { ROMANCE } from '../src/core/washEvents';

const game = () => { const s = newGame({ gender: 'm', name: '試験', seed: 4, cast: POOL_IDS.slice(0, 11) }); s.day = 2; return s; };
const ORE = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo']);

describe('異性の前室の続き：扉ごしの声とノック（2026-12-05 本人）', () => {
  it('全員分の台詞がそろっていて、一人称が合っている', () => {
    for (const id of NPC_IDS) {
      const P = KNOCK.people[id];
      expect(P, id).toBeTruthy();
      const all = [P.door_t, P.door_s, ...Object.values(P.re), ...Object.values(P.knock1), ...Object.values(P.knock2)];
      for (const x of all) expect(x, id).toBeTruthy();
      if (ORE.has(id)) for (const x of all) expect(x, `${id} ${x}`).not.toMatch(/私(?!物)/);
      else for (const x of all) expect(x, `${id} ${x}`).not.toMatch(/俺/);
    }
  });
  it('男性の色恋の度合い：リチャードが一番、次がダニー、レオンとアルバートはなし（12-05 本人）', () => {
    expect(ROMANCE.npc_04_mido).toBe(3);
    expect(ROMANCE.npc_07_tachibana).toBe(2);
    for (const id of ['npc_10_kujo', 'npc_06_kiryu', 'npc_08_dojima']) expect(ROMANCE[id]).toBe(1);
    expect(ROMANCE.npc_02_kanzaki).toBe(0);
    expect(ROMANCE.npc_12_kuze).toBe(0);
  });
  it('扉ごしの声の後にだけノックでき、同じ日・同じ部屋・同じ人で 1 回', () => {
    const s = game();
    const n = 'npc_03_kurose';
    expect(doorDue(s, 'toilet_female', n)).toBe(true);
    expect(knockable(s, 'toilet_female', n)).toBe(false);
    resolveDoor(s, 'toilet_female', n, 'sorry');
    expect(doorDue(s, 'toilet_female', n)).toBe(false);
    expect(knockable(s, 'toilet_female', n)).toBe(true);
    expect(knockLines(s, n)).toBe(KNOCK.people[n].knock1);
    resolveKnock(s, 'toilet_female', n, 'talk');
    expect(knockable(s, 'toilet_female', n)).toBe(false);
    // 次の日は 2 回目の台詞
    s.day = 3;
    resolveDoor(s, 'toilet_female', n, 'sorry');
    expect(knockLines(s, n)).toBe(KNOCK.people[n].knock2);
  });
  it('ヘレナは軽口を嫌う、色恋の強い人は話す・軽口が効く', () => {
    const s = newGame({ gender: 'm', name: '試験', seed: 4, cast: POOL_IDS.filter((x) => x !== 'npc_08_dojima') });
    s.day = 2;
    const h = 'npc_15_helena';
    const b = friendOf(s, h);
    resolveKnock(s, 'toilet_female', h, 'joke');
    expect(friendOf(s, h)).toBeLessThan(b);
    const r = 'npc_11_kisaragi';
    const b2 = friendOf(s, r);
    resolveKnock(s, 'toilet_female', r, 'joke');
    expect(friendOf(s, r)).toBeGreaterThan(b2);
  });
});
