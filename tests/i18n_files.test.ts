import { describe, expect, it } from 'vitest';

/** src/locales/<言語>/ の文章のファイルは置くだけで読み込まれる（i18n/i18n.ts）。順番に頼らないよう、同じキーを 2 つのファイルに書かない */
const files = import.meta.glob<Record<string, unknown>>(['../src/locales/*/*.json', '!../src/locales/*/*_lines.json', '!../src/locales/ja/ark_council.json'], { eager: true, import: 'default' });

describe('文章のファイル', () => {
  it('同じ言語の中で、キーが重ならない・値は文字だけ', () => {
    const seen = new Map<string, string>();
    const bad: string[] = [];
    for (const [path, dict] of Object.entries(files)) {
      const lang = path.split('/').at(-2)!;
      for (const [key, value] of Object.entries(dict)) {
        if (key === '_note') continue;
        if (typeof value !== 'string') bad.push(`${path} ${key}：文字でない`);
        const other = seen.get(`${lang}:${key}`);
        if (other) bad.push(`${key}：${other} と ${path}`);
        seen.set(`${lang}:${key}`, path);
      }
    }
    expect(bad).toEqual([]);
    expect(seen.size).toBeGreaterThan(5000);
  });
});
