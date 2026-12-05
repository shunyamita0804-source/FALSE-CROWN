import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * 人物のアップ絵の黒い四角（2026-12-03・12-05 本人の実機の指摘）の見張り。
 * 影（filter: drop-shadow）とぼかし（mask-image）を同じ絵に付けると、ぼかしが影ごと箱の形に切り、人物の後ろに四角い影が出る。
 * 同じ規則の中で両方を付けていないか、クラスの組み合わせで両方が当たらないかを見る。
 * オブザーバーの画面越しの姿（.feed）は、画面の光として箱の形を見せているので外す。
 */
const css = readFileSync('src/style.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const hasMask = (b: string) => /(?:^|;|\s)(?:-webkit-)?mask-image\s*:\s*(?!none)/.test(b);
const hasShadow = (b: string) => /filter\s*:[^;]*drop-shadow/.test(b);
const last = (sel: string) => sel.split(',').map((x) => x.trim().split(/\s+/).pop() ?? '');
const classes = (s: string) => new Set([...s.matchAll(/\.([\w-]+)/g)].map((m) => m[1]));

describe('アップ絵に黒い四角が出ない', () => {
  it('影とぼかしを同じ規則に付けない', () => {
    const bad = rules.filter((r) => hasMask(r.body) && hasShadow(r.body) && !r.sel.includes('.feed')).map((r) => r.sel);
    expect(bad).toEqual([]);
  });
  it('ぼかしのある絵に、別の規則の影が残っていない（後の規則で filter: none にしていればよい）', () => {
    // 規則の最後の部分（.a.b など）だけで当たり方を見る。疑似クラスは :not(.feed) だけ許す（それ以外の状態付きの規則は数えない）
    const compound = (t: string) => { const u = t.replace(':not(.feed)', ''); return u.includes(':') ? null : classes(u); };
    const bad: string[] = [];
    for (const m of rules) {
      if (!hasMask(m.body)) continue;
      for (const target of last(m.sel)) {
        const tc = compound(target);
        if (!tc?.size || tc.has('feed') || tc.has('cin-pic-img')) continue;
        let shadow = false;
        for (const r of rules) for (const t of last(r.sel)) {
          const rc = compound(t);
          if (!rc?.size || [...rc].some((c) => !tc.has(c))) continue;
          if (hasShadow(r.body)) shadow = true;
          else if (/filter\s*:\s*none/.test(r.body)) shadow = false;
        }
        if (shadow) bad.push(target);
      }
    }
    expect(bad).toEqual([]);
  });
});
