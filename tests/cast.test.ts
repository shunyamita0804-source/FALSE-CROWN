/**
 * 参加者の抽選（2026-12-01 本人：ゲームを始めるたびに候補から 12 人が決まる）。
 * - 抽選はシードで決まり、主人公＋11 人。候補の誰が抜けても大会が最後まで進む
 * - 保存・再開で顔ぶれが変わらない
 */
import { afterEach, describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { adoptCast, aliveIds, newGame } from '../src/core/state';
import { ALL_IDS, ALWAYS_IDS, CAST_SIZE, DEFAULT_CAST, NPC_BY_ID, NPC_IDS, POOL_IDS, drawCast, setCast, type NpcId } from '../src/data/characters';
import { CONFIG } from '../src/data/config';
import { loadGame, saveGame, setStorage } from '../src/save/save';
import { homeOf } from '../src/world/rooms';

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });
const LAST = CONFIG.schedule[CONFIG.schedule.length - 1].day;

afterEach(() => { setCast(DEFAULT_CAST); });

describe('参加者の抽選', () => {
  it('マルタ・ノーラは削除（2026-12-06）、ヘレナが候補に入る（2026-12-02）。抽選は主人公＋11 人・シードで決まり、オープニングの 3 人以外は誰もが抜けることがある', () => {
    expect(POOL_IDS).not.toContain('npc_13_marta');
    expect(POOL_IDS).not.toContain('npc_14_nora');
    expect(POOL_IDS).not.toContain('npc_02_julius');
    expect(NPC_BY_ID['npc_13_marta' as NpcId]).toBeUndefined();
    expect(NPC_BY_ID['npc_14_nora' as NpcId]).toBeUndefined();
    expect(POOL_IDS).toContain('npc_15_helena');
    const seen = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const c = drawCast(seed);
      expect(c.length).toBe(CAST_SIZE);
      expect(new Set(c).size).toBe(c.length);
      expect(drawCast(seed)).toEqual(c);
      for (const id of c) expect(POOL_IDS).toContain(id);
      for (const id of POOL_IDS) if (!c.includes(id)) seen.add(id);
    }
    // 2026-12-06 本人：オープニングの 3 人の固定はやめた。候補の誰もが抜けることがある
    expect(ALWAYS_IDS.length).toBe(0);
    expect([...seen].sort()).toEqual([...POOL_IDS].sort());
  });

  it('削除した人（マルタ）がいる古いセーブは読み込まず、はじめからを案内する', () => {
    const keep = [...DEFAULT_CAST.slice(0, 10), 'npc_13_marta'];
    expect(setCast(keep)).not.toContain('npc_13_marta');
    setCast(DEFAULT_CAST);
    const s = newGame({ gender: 'f', name: 'テスト', seed: 5 });
    s.actors['npc_13_marta' as NpcId] = { ...s.actors[DEFAULT_CAST[0]] };
    expect(saveGame(s)).toBe(true);
    expect(loadGame()).toBeNull();
  });

  it('新しいゲーム（抽選あり）は、その顔ぶれで人物・部屋・関係を作り、保存・再開しても同じ', () => {
    const s = newGame({ gender: 'f', name: 'テスト', seed: 77, castMode: 'random' });
    expect(s.cast).toEqual(drawCast(77));
    expect(Object.keys(s.actors).sort()).toEqual(['hero', ...s.cast!].sort());
    expect(ALL_IDS).toEqual(['hero', ...s.cast!]);
    const rooms = new Set(ALL_IDS.map((id) => homeOf(s, id)));
    expect(rooms.size).toBe(12);
    for (const id of ALL_IDS) expect(s.actors[id].pos.room).toBe(homeOf(s, id));
    expect(saveGame(s)).toBe(true);
    setCast(DEFAULT_CAST);
    const r = loadGame()!;
    adoptCast(r.state);
    expect(NPC_IDS).toEqual(s.cast);
  });

  it('古いセーブ（cast が無い）は actors にいる人で顔ぶれを作る', () => {
    const s = newGame({ gender: 'm', name: 'テスト', seed: 5 });
    delete s.cast;
    setCast(drawCast(1234));
    adoptCast(s);
    expect(NPC_IDS).toEqual(DEFAULT_CAST);
  });

  it('別の顔ぶれのセーブがある時に保存しても、いまの顔ぶれが入れ替わらない（開発者メニューの途中開始で止まった件）', () => {
    // 前のセーブ：顔ぶれ A（ふつうの「はじめから」）
    let seed = 1;
    while (drawCast(seed).join() === DEFAULT_CAST.join()) seed++;
    const old = newGame({ gender: 'm', name: 'テスト', seed, castMode: 'random' });
    expect(saveGame(old)).toBe(true);
    // いま遊ぶゲーム：決まった顔ぶれ B（開発者メニュー）。自動保存で前のセーブを点検しても B のまま
    const now = newGame({ gender: 'm', name: 'テスト', seed: 7 });
    expect(saveGame(now)).toBe(true);
    expect(NPC_IDS).toEqual(DEFAULT_CAST);
    expect(() => aliveIds(now)).not.toThrow();
    expect(aliveIds(now).length).toBe(12);
  });

  // 候補の誰が抜けても（新しい 5 人がそろう回も含めて）、自由時間の NPC 行動を入れた大会が最後まで進む。
  // 候補は 15 人（2026-12-09 ヴィクター・アルバートを外し、5 人を足した）なので毎回 4 人が抜ける。
  // 候補の並びを回して、out とその前の 3 人が抜ける顔ぶれを作る（誰もが 4 回抜け、11 回入る）
  POOL_IDS.forEach((out, i) => {
    it(`${out} が抜けた顔ぶれで、大会が最後まで進む`, async () => {
      const n = POOL_IDS.length;
      const cast = Array.from({ length: CAST_SIZE }, (_, k) => POOL_IDS[(i + 1 + k) % n]);
      expect(cast).not.toContain(out);
      expect(new Set(cast).size).toBe(CAST_SIZE);
      for (const seed of [11, 29]) {
        let s = newGame({ gender: 'm', name: 'テスト', seed, cast });
        s.phase = 'morning';
        for (let d = 1; d <= LAST; d++) {
          if (d === 3) { expect(saveGame(s)).toBe(true); setCast(DEFAULT_CAST); s = loadGame()!.state; adoptCast(s); }
          const ok = await autoAdvance(s, d + 1, 'morning', { free: true });
          if (!ok) break;
          expect(aliveIds(s).every((id) => id === 'hero' || cast.includes(id as never))).toBe(true);
        }
        expect(s.actors[out as never]).toBeUndefined();
      }
    }, 120_000);
  });
});
