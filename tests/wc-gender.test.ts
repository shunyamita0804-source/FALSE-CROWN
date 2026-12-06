import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/state';
import { canEnter, heroMayTrespass } from '../src/world/access';
import { ROOMS } from '../src/world/maps';

// 2026-12-05 本人「女性を主人公で選んだ場合は男性のトイレ、シャワーに立入不可に。2 周目や課金キャラでも念のため」
describe('男女別のトイレ・シャワーは主人公の性別で入れる所が決まる', () => {
  const ids = Object.keys(ROOMS).filter((r) => /(toilet|shower)_(male|female)$/.test(r));
  it('男女別の部屋が 8 つ（生活棟・監獄棟 × トイレ・シャワー × 男女）ある', () => {
    expect(ids.length).toBe(8);
    for (const r of ids) expect(ROOMS[r].gender, r).toBe(r.endsWith('_female') ? 'f' : 'm');
  });
  for (const gender of ['m', 'f'] as const) {
    it(`主人公が${gender === 'f' ? '女性' : '男性'}`, () => {
      for (const job of [undefined, 'oilheir', 'host', 'actor']) {
        const s = newGame({ gender, name: '試験', seed: 3 });
        if (job) (s.hero as unknown as Record<string, unknown>).job = job;
        s.day = 2;
        for (const house of ['living', 'prison'] as const) {
          s.actors.hero.house = house;
          for (const r of ids) {
            const mine = r.endsWith(gender === 'f' ? '_female' : '_male');
            if (!mine) expect(canEnter(s, 'hero', r), `${gender} ${job} ${house} ${r}`).toBe(false);
            // 「それでも入る」を選んだ後（flags.trespass）：男性の主人公は女性用に入れる（扉ごしのノックの出来事）。女性の主人公は男性用に入れない（2026-12-06）
            if (!mine) {
              s.flags.trespass = r;
              expect(canEnter(s, 'hero', r), `trespass ${gender} ${job} ${house} ${r}`).toBe(gender === 'm');
              expect(heroMayTrespass(s, r)).toBe(gender === 'm');
              delete s.flags.trespass;
            }
          }
        }
      }
    });
  }
});
