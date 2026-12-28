import { afterEach, describe, expect, it, vi } from 'vitest';

// 素材の一覧は public/assets/ の実際のファイル（vite の virtual:asset-list の代わり）
vi.mock('virtual:asset-list', async () => {
  const { readdirSync } = await import('node:fs');
  return { default: (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/')) };
});
// 画面の部品は使わない（絵の選び方だけを見る）
vi.mock('../src/ui/dom', () => ({ button: () => null, h: () => null }));
vi.mock('../src/ui/loading', () => ({ isLoaded: () => true, loadImage: () => null }));
vi.mock('../src/world/furniture', () => ({ setBedroomHero: () => {} }));
import { POOL_IDS } from '../src/data/characters';
import { CONDITION_EXPRESSIONS, EXPRESSIONS } from '../src/assets/registry';
import {
  EVENT_EXPRESSIONS, EVENT_PORTRAITS, SPECIAL_EXPRESSIONS,
  nightPatterns, nightWearExpr, setInOwnRoomResolver, setSpecialWear, zukanLooks,
} from '../src/ui/art';

/** 部屋着の時間に、台詞の表情がどの絵になるか。全員 × 着る服ぜんぶ × 台詞の表情ぜんぶ（2026-12-27 本人「徹底して確認を」） */
const ALL = [...EXPRESSIONS, ...EVENT_EXPRESSIONS, ...SPECIAL_EXPRESSIONS, ...EVENT_PORTRAITS, ...CONDITION_EXPRESSIONS];
const files = (id: string) => new Map(zukanLooks(id).filter((l) => l.wear !== 'day').map((l) => [l.wear as string, new Set(l.exprs.map((e) => e.expr))]));
/** その人が着る場面：日替わり（1〜30日目）・自分の個室・恋人の場面 */
function* wears(id: string): Generator<{ p: string; day: number }> {
  const seen = new Set<string>();
  const now = (day: number) => nightWearExpr(id, 'normal', day)!.slice(6, 7);
  for (let day = 1; day <= 30; day++) if (!seen.has(now(day))) { seen.add(now(day)); yield { p: now(day), day }; }
  setInOwnRoomResolver(() => true);
  yield { p: now(1), day: 1 };
  setInOwnRoomResolver(() => false);
  setSpecialWear(id, true);
  yield { p: now(1), day: 1 };
  setSpecialWear(id, false);
}
afterEach(() => { setInOwnRoomResolver(() => false); for (const id of POOL_IDS) setSpecialWear(id, false); });

describe('部屋着の時間の表情', () => {
  it('どの服・どの表情でも、着ている服の絵が出る（昼の服や別の服に変わらない）', () => {
    for (const id of POOL_IDS) {
      const has = files(id);
      for (const { p, day } of wears(id)) for (const e of ALL) {
        const got = nightWearExpr(id, e, day)!;
        expect(got.slice(0, 7), `${id} ${e}`).toBe(`night_${p}`);
        expect(has.get(p)!.has(got.slice(8) || 'normal'), `${id} ${e} → ${got}`).toBe(true);
      }
    }
  });
  it('日替わりは、届いている服をぜんぶ着る', () => {
    for (const id of POOL_IDS) {
      const got = new Set(Array.from({ length: 60 }, (_, i) => nightWearExpr(id, 'normal', i + 1)!.slice(6, 7)));
      expect([...got].sort(), id).toEqual(nightPatterns(id));
    }
  });
  it('ふだんの絵が笑っている人は、怒る・驚く・警戒の台詞で笑顔を出さない', () => {
    for (const id of ['npc_03_kurose', 'npc_07_tachibana', 'npc_24_watt', 'npc_26_monica'] as const) {
      for (const { day } of wears(id)) for (const e of ['anger', 'surprise', 'wary', 'sp_rage', 'sp_dark', 'cry']) {
        expect(nightWearExpr(id, e, day), `${id} ${e}`).toMatch(/_(sad|cry|anger|sp_rage)$/);
      }
    }
  });
  it('描き足した表情を、その服で使う', () => {
    const on = (id: string, e: string) => [...wears(id)].map(({ day }) => nightWearExpr(id, e, day));
    expect(on('npc_03_kurose', 'cry').slice(0, 3).every((x) => x!.endsWith('_cry'))).toBe(true);
    for (const id of ['npc_24_watt', 'npc_26_monica']) for (const e of ['cry', 'sp_rage']) expect(on(id, e).slice(0, 2).every((x) => x!.endsWith(`_${e}`)), `${id} ${e}`).toBe(true);
    expect(on('npc_26_monica', 'sp_cling').slice(0, 2).every((x) => x!.endsWith('_cry'))).toBe(true);
    expect(on('npc_25_rex', 'anger').slice(0, 2).every((x) => x!.endsWith('_anger'))).toBe(true);
    setSpecialWear('npc_03_kurose', true);
    expect(nightWearExpr('npc_03_kurose', 'sp_crysmile', 1)).toBe('night_d_sp_crysmile');
  });
});
