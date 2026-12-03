import { afterEach, describe, expect, it } from 'vitest';
import { furnitureOf, NO_RECEPTION_COUNTER, setReceptionCounter } from '../src/world/furniture';
import { inspectsOf, ROOMS } from '../src/world/maps';
import { findPath } from '../src/world/path';
import { receptionOpen, RECEPTION, setDeskSession } from '../src/world/reception';
import { collisionOf } from '../src/world/sim';
import { freshState } from './helpers';

/** 受付室の受付台を競技によって片付ける（本人の指示 2026-12-03。world/furniture.ts の setReceptionCounter） */
describe('受付台の出し入れ', () => {
  afterEach(() => { setReceptionCounter(true); setDeskSession(false); });

  it('ふだんは受付台・くじ箱・ヒントの札・受付係があり、台の前で調べられる。新インサイトは受付を使うので片付けない', () => {
    const f = furnitureOf(RECEPTION)!;
    expect(f.props.map((p) => p.id)).toEqual(expect.arrayContaining(['service_counter', 'cn_lottery_box', 'cn_hint_stack']));
    expect(f.staff?.length).toBe(1);
    expect(inspectsOf(ROOMS[RECEPTION], {}).map((i) => i.id)).toContain('reception_desk');
    expect(NO_RECEPTION_COUNTER).not.toContain('cin');
  });

  it('片付けると、台と小物と受付係が消え、台のあった床を通って奥の壁まで歩ける。窓口は閉じる。戻すと元どおり', () => {
    const s = freshState(1);
    s.phase = 'main';
    const entrance = ROOMS[RECEPTION].doors[0].tiles[0];
    const back = { x: 10, y: 2 };
    const before = collisionOf(s, RECEPTION);
    expect(findPath(before, entrance, back)).not.toBeNull();
    const pathBefore = findPath(before, entrance, back)!;
    setReceptionCounter(false);
    setDeskSession(true);
    const f = furnitureOf(RECEPTION)!;
    expect(f.props.some((p) => p.id === 'service_counter' || p.id.startsWith('cn_'))).toBe(false);
    expect(f.colliders.some((c) => c.id.startsWith('service_counter'))).toBe(false);
    expect(f.staff ?? []).toEqual([]);
    expect(receptionOpen(s)).toBe(false);
    s.flags.rcpNoCounter = true;
    expect(inspectsOf(ROOMS[RECEPTION], s.flags).map((i) => i.id)).not.toContain('reception_desk');
    const after = collisionOf(s, RECEPTION);
    // 台のあった所（縦 4 の中央）が歩けるようになり、入口から奥の壁の中央へまっすぐ近くなる
    expect(after[4][10]).toBe(false);
    const pathAfter = findPath(after, entrance, back)!;
    expect(pathAfter.length).toBeLessThan(pathBefore.length);
    setReceptionCounter(true);
    expect(furnitureOf(RECEPTION)!.props.some((p) => p.id === 'service_counter')).toBe(true);
    expect(collisionOf(s, RECEPTION)[4][10]).toBe(true);
  });
});
