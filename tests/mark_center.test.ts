/** 調べる印（▽）と出入口の矢印が、物の見た目の中央に出る（2026-12-27 本人「矢印は中央へ。少し右や左にズレている」） */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import boxes from '../src/data/mark_boxes.json';
import { ROOMS, inspectBox, inspectMark, isRetired, type RoomDef } from '../src/world/maps';
import { ark2Floor } from '../src/matches/ark_deduction_layout';
import { furnitureOf } from '../src/world/furniture';

const TABLE = boxes as Record<string, number[]>;
const file = (img: string) => `public/assets/${img}.webp`;
/** 前の競技の部屋（今の本編では入らない）は、機械の台を立つマスから調べる作りのまま */
const OLD_MATCH = /^(quest_|ark_)/;
/** main_arena の卓と操作卓は、外した競技（ハイスト・ディールの見本）の間だけ出る */
const OLD_IDS = new Set(['hs_model', 'hs_console', 'ct_table_a', 'ct_table_b']);
const rooms: RoomDef[] = Object.values(ROOMS).filter((r) => !isRetired(r.id) && !OLD_MATCH.test(r.id));
const marks = rooms.flatMap((room) => room.inspects.filter((i) => !i.glow && !OLD_IDS.has(i.id)).map((ins) => ({ room, ins, name: `${room.id} ${ins.id}` })));

describe('印の位置', () => {
  it('どの印も、重ねる物が決まっている（立つマスの上に浮かせない）', () => {
    expect(marks.length).toBeGreaterThan(80);
    // 出たら maps.ts のその行に on（家具の id か、絵に描かれた物の範囲）を足す
    expect(marks.filter((m) => !inspectBox(m.room, m.ins)).map((m) => m.name)).toEqual([]);
  });

  it('印は物の左右の中央にあり、縦も物から離れない', () => {
    const bad = marks.flatMap(({ room, ins, name }) => {
      const [x, y, w, h] = inspectBox(room, ins)!, [mx, my] = inspectMark(room, ins);
      return Math.abs(mx - (x + w / 2)) <= 1 && my >= y - 24 && my <= y + h + 28 ? [] : [`${name} 印 ${mx},${my} 物 ${[x, y, w, h].map(Math.round)}`];
    });
    expect(bad).toEqual([]);
  });

  it('アークの受付室への出口は、通路の中央', () => {
    const room = ROOMS.ark_exploration, d = room.doors[0], y = d.tiles[0].y, xs: number[] = [];
    for (let x = d.tiles[0].x - 3; x <= d.tiles[0].x + 5; x++) if (ark2Floor({ x, y })) xs.push(x);
    expect(d.markX).toBe(((Math.min(...xs) + Math.max(...xs) + 1) / 2) * 64);
  });

  it('生活棟の廊下は、花の台の中央', () => {
    const room = ROOMS.living_hallway, table = furnitureOf(room.id)!.props.find((p) => p.id === 'console_table')!;
    expect(inspectMark(room, room.inspects.find((i) => i.id === 'hall_plate')!)[0]).toBe(table.x + table.w / 2);
  });

  it('名前で指した物は、部屋にある', () => {
    const bad = marks.filter(({ room, ins }) => typeof ins.on === 'string'
      && ![...(furnitureOf(room.id)?.props ?? []).map((p) => p.id), ...(room.decals ?? []).map((d) => d.image.split('/').pop())].includes(ins.on));
    expect(bad.map((m) => m.name)).toEqual([]);
  });

  it('絵の見える範囲の表は、今の絵から測った物（絵を足す・差し替えたら python3 scripts/make-mark-boxes.py）', () => {
    const stale = Object.entries(TABLE).filter(([img, b]) => !existsSync(file(img)) || statSync(file(img)).size !== b[4]).map(([img]) => img);
    expect(stale).toEqual([]);
    // 扉の絵と、何も描いていない絵（esc_none）には印を重ねない
    const used = rooms.flatMap((r) => (furnitureOf(r.id)?.props ?? []).filter((p) => p.blend !== 'add' && !p.door).map((p) => p.img));
    const missing = [...new Set(used)].filter((img) => img.startsWith('props/') && !TABLE[img] && !/shadow|glow|light|lamp|esc_none/.test(img) && existsSync(file(img)));
    expect(missing).toEqual([]);
  });

  it('印の位置を、数字だけで書いた所が無い', () => {
    expect(readFileSync('src/world/maps.ts', 'utf8').match(/\bmark: ?\[/g)).toBeNull();
  });
});
