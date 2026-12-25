import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import LINES from '../src/locales/ja/comp_lines.json';
import FONT from '../src/data/button_font_chars.json';

const DIR = 'src/locales/ja';
const all: Record<string, string> = Object.assign({}, ...readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'))));
// 点検の台本と同じ鍵（fieldAct・tableAct に足したら、そこにも足す）
const KEYS = [...readFileSync('scripts/check-act-label.cjs', 'utf8').match(/const KEYS = \[([^\]]+)\]/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

describe('右下の丸いボタンと、顔のアップの帯の字', () => {
  it('ボタンの言葉の字が、全部ゲームの明朝に入っている（落ちたら scripts/make-button-font.py を流す）', () => {
    const have = new Set([...FONT.chars, '！', '？']);
    const words = Object.keys(all).filter((k) => /^act\.[a-z]+$/.test(k) || KEYS.includes(k) || (/^comp\.(court|flow|free|month)\./.test(k) && all[k].includes('\n') && all[k].length <= 9)).map((k) => all[k]);
    expect(words.length).toBeGreaterThan(30);
    // 顔のアップの帯：失敗した時の叫びと、決まった言葉
    words.push(...Object.values(LINES as unknown as Record<string, { bl?: string }>).flatMap((o) => o.bl ?? []), ...Object.keys(all).filter((k) => /^comp\.(vow\.(ok|ng)|weak\.(steal|bribe|pact)|coup\.(ask|yes|no|keep)|saw\.deny\.(ok|ng)|stage\.(cok|fired|saved|nom)|month\.4[345])$/.test(k)).map((k) => all[k]));
    const miss = words.flatMap((w) => [...w].filter((c) => !/[\n\x20-\x7e]/.test(c) && !have.has(c)).map((c) => `${c}（${w}）`));
    expect(miss).toEqual([]);
  });
});
