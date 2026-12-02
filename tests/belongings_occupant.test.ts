// 個室の私物は、部屋の ID（昔の持ち主の名前）ではなく、今回その部屋で寝起きする人の物を出す（2026-12-02、ヘレナの私物の取り込み）
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CAST, POOL_IDS, setCast, slotRoomOf } from '../src/data/characters';
import { bedroomOwner, furnitureOf } from '../src/world/furniture';

afterEach(() => { setCast(DEFAULT_CAST); });

describe('個室の私物', () => {
  it('ヘレナが入った回は、ヘレナの部屋にヘレナの私物が出る', () => {
    const cast = [...POOL_IDS.filter((id) => id !== 'npc_12_kuze')];
    setCast(cast);
    const room = slotRoomOf('npc_15_helena');
    expect(bedroomOwner(room)).toBe('npc_15_helena');
    const imgs = furnitureOf(room)!.props.map((p) => p.img);
    expect(imgs).toContain('props/belongings/npc_15_helena/baggage_helena_closed');
    expect(imgs.some((k) => k.includes('/npc_12_kuze/'))).toBe(false);
  });
  it('いつもの顔ぶれでは、部屋の名前の人の私物のまま', () => {
    setCast(DEFAULT_CAST);
    expect(bedroomOwner('bedroom_npc_12_kuze')).toBe('npc_12_kuze');
    expect(furnitureOf('bedroom_npc_12_kuze')!.props.some((p) => p.img.includes('/npc_12_kuze/'))).toBe(true);
  });
});
