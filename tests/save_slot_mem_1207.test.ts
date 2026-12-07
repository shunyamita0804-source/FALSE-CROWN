/**
 * インサイトの途中で保存→「つづきから」で再開できなかった件（2026-12-07 本人の実機）。
 * 競技の枠に Map・Set を持たせていて、保存で {} になり、読み込んだ後に `reading is not iterable` で止まった。
 * ・Map・Set は保存に入れない ・前の版で壊れて保存された枠の覚え（_cinPm・_cinGathered）は読み込みで捨てる
 */
import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/state';
import { loadGame, saveGame, setStorage } from '../src/save/save';
import { slotMem } from '../src/core/slotMem';
import type { MatchSlot } from '../src/core/types';

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });

const slotOf = (): MatchSlot => ({ id: 'cin', day: 1, kind: 'main', players: ['hero'], state: { phase: 'answer' }, stageLeft: 1000 });

describe('競技の途中の保存', () => {
  it('Map・Set は保存に入らず、slotMem の覚えも保存されない', () => {
    const s = newGame({ gender: 'f', name: '試験 花子', seed: 4242 });
    const slot = slotOf();
    s.match = slot;
    slotMem(slot, 'cinPm', () => ({ reading: new Map([['hero', 1]]) }));
    (slot.state as Record<string, unknown>).seen = new Set([1, 2]);
    expect(saveGame(s)).toBe(true);
    const got = loadGame();
    expect(got).not.toBeNull();
    const m = got!.state.match as unknown as Record<string, unknown>;
    expect(m._cinPm).toBeUndefined();
    expect((m.state as Record<string, unknown>).seen).toBeUndefined();
    // 読み込んだ枠では空から作り直す
    const pm = slotMem(got!.state.match!, 'cinPm', () => ({ reading: new Map() }));
    expect(pm.reading).toBeInstanceOf(Map);
    expect(pm.reading.size).toBe(0);
  });

  it('前の版で壊れて保存された枠の覚え（{} になった Map・Set）は読み込みで捨てる', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4243 });
    const slot = slotOf() as MatchSlot & Record<string, unknown>;
    slot._cinPm = { notes: [], reading: {}, typing: {}, sent: {} };
    slot._cinGathered = {};
    slot._cinIntroFor = 0;
    s.match = slot;
    expect(saveGame(s)).toBe(true);
    const m = loadGame()!.state.match as unknown as Record<string, unknown>;
    expect(m._cinPm).toBeUndefined();
    expect(m._cinGathered).toBeUndefined();
    // JSON にできる覚えはそのまま
    expect(m._cinIntroFor).toBe(0);
  });
});
