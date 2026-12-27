import { describe, expect, it } from 'vitest';
import { BELONGING_SCALE, bindBedroomHeroJob, bedroomOwner, furnitureOf, heroBelongingsOwner, setBedroomHero } from '../src/world/furniture';
import table from '../src/data/belongings.json';

describe('個室の私物（2026-12-15）', () => {
  it('主人公の私物は職業の一式 → base の職業の一式 → 男女共通の順に選ぶ', () => {
    expect(heroBelongingsOwner('m', ['otaku'])).toBe('hero_m_otaku');
    expect(heroBelongingsOwner('f', ['haijin', 'otaku'])).toBe('hero_f_otaku');
    expect(heroBelongingsOwner('m', ['exec', 'sales'])).toBe('hero_m_exec');
    expect(heroBelongingsOwner('m', ['sales'])).toBe('hero_m');
    expect(heroBelongingsOwner('f', [])).toBe('hero_f');
  });
  it('主人公の部屋は、渡された職業の私物になる', () => {
    setBedroomHero('f');
    bindBedroomHeroJob(() => ['otaku']);
    expect(bedroomOwner('bedroom_hero')).toBe('hero_f_otaku');
    const ids = furnitureOf('bedroom_hero')!.props.map((p) => p.id);
    expect(ids).toContain('desk_altar_otaku_f');
    expect(ids).not.toContain('desk_notebook_emma');
    bindBedroomHeroJob(() => []);
    expect(bedroomOwner('bedroom_hero')).toBe('hero_f');
    setBedroomHero('m');
  });
  it('荷物と寝台の物は大きく見せ、机の上はそのまま。荷物の足元は動かさない', () => {
    bindBedroomHeroJob(() => []);
    const raw = (table as unknown as { owners: Record<string, { props: { id: string; x: number; y: number; w: number; h: number }[] }> }).owners.hero_m.props;
    const shown = furnitureOf('bedroom_hero')!.props;
    const bag = raw.find((p) => p.id === 'baggage_alex')!; const bagS = shown.find((p) => p.id === 'baggage_alex')!;
    expect(bagS.w).toBe(Math.round(bag.w * BELONGING_SCALE.baggage));
    expect(bagS.y + bagS.h).toBe(bag.y + bag.h);
    const desk = raw.find((p) => p.id === 'desk_watch_alex')!; const deskS = shown.find((p) => p.id === 'desk_watch_alex')!;
    expect([deskS.w, deskS.h, deskS.x, deskS.y]).toEqual([desk.w, desk.h, desk.x, desk.y]);
  });
});
