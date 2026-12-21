import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import lover from '../src/data/lover.json';
import { RETIRED_IDS } from '../src/data/characters';

/**
 * 恋人の特別な一着（d、2026-12-21 本人「恋人になったときの服装」）。恋人になれる人は全員、アップの絵 3 枚（通常・笑顔・悲しい顔）と
 * フィールドの立つ・座る小さい絵（night_d/ の stand・sit・sit_diag、歩く絵は無し）を持つ。日替わりには入れず、恋人の部屋の場面の間だけ着る。
 */
const DIR = 'public/assets/characters';
const MARRIED = new Set(['npc_07_tachibana', 'npc_12_kuze', 'npc_20_marlene']);
const CANDIDATES = Object.keys((lover as { people: Record<string, unknown> }).people).filter((id) => !MARRIED.has(id) && !(RETIRED_IDS as readonly string[]).includes(id));

function pngOrWebpSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  // WebP（VP8L・VP8X・VP8）
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8L') return { w: 1 + (b.readUInt16LE(21) & 0x3fff), h: 1 + (((b.readUInt32LE(21) >> 14) & 0x3fff)) };
  if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  throw new Error(`unknown webp ${path}`);
}

describe('恋人の特別な一着の絵', () => {
  it('恋人になれる人は 13 人（引退・既婚を除く）', () => {
    expect(CANDIDATES.length).toBe(13);
  });
  it('全員にアップの絵 3 枚（768×1024）がある', () => {
    for (const id of CANDIDATES) for (const suf of ['', '_smile', '_sad']) {
      const p = `${DIR}/${id}/portrait_night_d${suf}.webp`;
      expect(existsSync(p), p).toBe(true);
      expect(pngOrWebpSize(p), p).toEqual({ w: 768, h: 1024 });
    }
  });
  it('全員に立つ・座る・斜めに座る小さい絵（768×256、4 コマ）がある。歩く絵は無い', () => {
    for (const id of CANDIDATES) {
      for (const sh of ['stand', 'sit', 'sit_diag']) {
        const p = `${DIR}/${id}/night_d/${sh}@2x.webp`;
        expect(existsSync(p), p).toBe(true);
        expect(pngOrWebpSize(p), p).toEqual({ w: 768, h: 256 });
      }
      expect(existsSync(`${DIR}/${id}/night_d/walk@2x.webp`), id).toBe(false);
    }
  });
});

describe('特別な一着の出し方', () => {
  const art = readFileSync('src/ui/art.ts', 'utf8');
  const visit = readFileSync('src/app/nightCircle.ts', 'utf8');
  const field = readFileSync('src/scenes/FieldScene.ts', 'utf8');
  it('d はだれも日替わりに入れない（nightPatterns が nightReserved で外す）', () => {
    expect(art).toMatch(/nightReserved = \(folder: string, p: string\): boolean => p === SPECIAL_WEAR/);
    expect(art).toMatch(/NIGHT_PATTERNS\.filter\(\(p\) => !nightReserved\(folder, p\)/);
  });
  it('アップの絵と小さい絵は、特別な一着を着ている間は d を先に選ぶ', () => {
    expect(art).toMatch(/const p = specialWearOf\(id\) \?\? /);
    expect(art).toMatch(/const sp = specialWearOf\(id\);\n {2}if \(sp && assetUrl\(`characters\/\$\{charFolder\(id, heroGender\)\}\/night_\$\{sp\}\/stand@2x`\)\) return sp;/);
  });
  it('恋人の部屋の場面の始めに着せ、終わり（途中で抜けた時も）に脱がせる', () => {
    expect(visit).toMatch(/const special = isLover\(s, owner\);\n {2}if \(special\) setSpecialWear\(owner, true\);\n {2}try \{/);
    expect(visit).toMatch(/\} finally \{\n {4}if \(special\) setSpecialWear\(owner, false\);/);
  });
  it('歩く絵の無い服は、歩きの代わりに待機の絵（仮の絵を作らない）', () => {
    expect(field).toContain("const still = !this.textures.exists(walkKey) && this.textures.exists(standKey);");
    expect(field).toContain("if (this.textures.exists(`stand:${folder}`)) return `stand:${folder}`;");
  });
});
