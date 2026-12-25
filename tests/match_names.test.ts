/** 全競技の名前と副題（2026-12-25 本人の決定、docs/decisions.md D-3254） */
import { afterAll, describe, expect, it } from 'vitest';
import { setLang, t } from '../src/i18n/i18n';
import lineup from '../src/data/lineup.json';
import { MATCHES } from '../src/matches/registry';

const daily = lineup.daily as unknown as Record<string, string[] | string>;
const MAIN = Array.from({ length: 11 }, (_, i) => (daily[String(i + 1)] as string[])[0]);
const SUBS = ['～言葉の解読～', '～見えない感染～', '～三つの門～', '～極寒の生存～', '～社長の犬～', '～疑惑の金庫～', '～偽りの鍵～', '～集客の遊園地～', '～虚勢の卓～', '～砦の争奪戦～', '～最後の王座～'];

afterAll(() => setLang('ja'));

describe('競技の名前と副題', () => {
  it('11 日ぶんの副題が決めた文で、そろっている', async () => {
    await setLang('ja');
    expect(MAIN.map((id) => t(`eng.${id}.sub`))).toEqual(SUBS);
    expect(t('zoom.finalOrder', { day: 11 })).toBe('DAY 11　決勝');
  });
  it('題名は全部カタカナで、古い名前が残っていない', async () => {
    await setLang('ja');
    for (const id of MAIN) expect(t(`eng.${id}.name`)).toMatch(/^[ァ-ヴー・]+$/);
    expect(t('eng.ark.name')).toBe('ロックダウン・アーク');
    expect(t('eng.fin.name')).toBe('ファイナル・クラウン');
    for (const m of Object.values(MATCHES)) expect(m.name).not.toMatch(/奈落版|パンデミック|PANDEMIC/);
  });
  it('英語にも副題がある', async () => {
    await setLang('en');
    for (const id of MAIN) expect(t(`eng.${id}.sub`)).toMatch(/^~ .+ ~$/);
  });
});
