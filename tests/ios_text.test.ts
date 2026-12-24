import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** iPhone は横向きの時、横に長い段落の字を勝手に大きくする。手元のブラウザでは起きず、実機だけでボタンが画面の外へ出る（2026-12-24 パークのオークション） */
describe('iPhone の字の自動拡大', () => {
  const css = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css')).map((f) => [f, readFileSync(`src/${f}`, 'utf8')] as const);
  it('ページ全体で止めている', () => {
    const root = css.find(([f]) => f === 'style.css')![1].match(/html, body \{[\s\S]*?\n\}/)![0];
    expect(root).toMatch(/-webkit-text-size-adjust: 100%/);
  });
  it('どこかで元に戻していない', () => {
    expect(css.flatMap(([f, s]) => [...s.matchAll(/text-size-adjust:\s*([^;}]+)/g)].filter((m) => m[1].trim() !== '100%').map(() => f))).toEqual([]);
  });
});
