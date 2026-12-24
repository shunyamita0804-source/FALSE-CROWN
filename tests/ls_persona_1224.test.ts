/**
 * ラスト・サバイバルの台詞と、インサイトの休憩の立ち話の書き分け（2026-12-24）。
 * だれが話しても同じ文に戻らないための見張り。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const IDS = ['02_kanzaki', '03_kurose', '04_mido', '05_shiraishi', '06_kiryu', '07_tachibana', '09_asahina', '10_kujo', '11_kisaragi', '15_helena', '16_yulia', '17_allen', '18_lance', '19_celine', '20_marlene', '24_watt', '25_rex', '26_monica'].map((x) => `npc_${x}`);
const LINES: Record<string, Record<string, string[]>> = Object.fromEntries(IDS.map((id) => [id, JSON.parse(readFileSync(`src/data/persona/${id}.json`, 'utf8')).lines]));

/** 短い体の声・事務的な返事（重なってよい） */
const SHORT = /^ls\.say\.(mur\.|talk\.(danger|where)$|sick$|dup\.thanks$|call\.yes\.(info|beg|swap|ask\.\w+)$|ev\.chime\.grim$|night\.calm$)/;

const norm = (x: string) => x.replace(/[、。！？…・\s〜ー]|\{\w+\}/g, '');
const bigrams = (x: string) => new Set(Array.from({ length: Math.max(0, x.length - 1) }, (_, i) => x.slice(i, i + 2)));
const sim = (a: string, b: string) => {
  const A = bigrams(norm(a)), B = bigrams(norm(b));
  let c = 0;
  for (const x of A) if (B.has(x)) c++;
  return (2 * c) / (A.size + B.size || 1);
};
const alike = (key: string, id: string) => IDS.filter((o) => o !== id && LINES[id][key].some((a) => LINES[o][key].some((b) => sim(a, b) >= 0.5))).length;

describe('人ごとの書き分け', () => {
  it('サバイバルの台詞は、よく似た文を言う人が 2 人以上いる物を 1 割までに保つ（直す前は 95%）', () => {
    const keys = Object.keys(LINES[IDS[0]]).filter((k) => k.startsWith('ls.say.') && !SHORT.test(k));
    expect(keys.length).toBeGreaterThan(200);
    let bad = 0;
    for (const k of keys) for (const id of IDS) if (alike(k, id) >= 2) bad++;
    expect(bad / (keys.length * IDS.length)).toBeLessThan(0.1);
  });

  it('休憩の立ち話も、18 人が別々の文で話す', () => {
    for (const t of ['teamPlan', 'teamLast', 'teamOthers', 'otherHow', 'brkQuiz', 'brkTired', 'brkRank', 'brkNext']) for (const x of ['q', 'warm', 'cold']) {
      const all = IDS.flatMap((id) => LINES[id][`chat.${t}.${x}`]);
      expect(all.length, `${t}.${x}`).toBeGreaterThanOrEqual(IDS.length);
      // 「平気」「言わない」のような短い返事だけは重なってよい
      const long = all.filter((l) => norm(l).length > 8);
      expect(new Set(long.map(norm)).size, `${t}.${x}`).toBe(long.length);
    }
  });

  it('差し込みは、呼び出し側が渡す物だけを使う', () => {
    for (const id of IDS) for (const [k, ls] of Object.entries(LINES[id])) if (/^chat\.(team|other|brk)/.test(k)) for (const l of ls) {
      expect([...l.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((v) => v !== 'team'), `${id} ${k}`).toEqual([]);
    }
  });
});
