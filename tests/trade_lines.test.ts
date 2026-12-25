import { describe, expect, it, afterEach } from 'vitest';
import { NPCS, POOL_NPCS } from '../src/data/characters';
import { setLang } from '../src/i18n/i18n';
import { say, type LineKey } from '../src/npc/lines';
import { categoryForLine } from '../src/audio/voicemap';

// 情報を売った・タダで渡した・買値の対案・買わない・メダルを貸す・遅れた返済：全員が自分の口調の台詞を持つ（2026-11-30 本人の指摘）
const KEYS: LineKey[] = ['info_bought', 'info_free', 'info_counter', 'info_pass', 'loan_ok', 'repay_late', 'callout'];

describe('取引の場面ごとの台詞', () => {
  afterEach(() => setLang('ja'));
  it('全員が日本語・英語の専用の台詞を持ち、汎用の受諾の台詞（約束ですよ 等）を使わない', async () => {
    for (const n of POOL_NPCS) {
      for (const k of KEYS) {
        await setLang('ja');
        const ja = say(null, n.id, k, { x: '2メダル' });
        expect(ja, `${n.id} ${k}`).not.toMatch(/約束ですよ|任せて/);
        expect(ja).not.toBe(say(null, 'npc_02_kanzaki' === n.id ? 'npc_03_kurose' : 'npc_02_kanzaki', k, { x: '2メダル' }));
        if (k === 'info_counter') expect(ja).toContain('2メダル');
        await setLang('en');
        expect(say(null, n.id, k, { x: '2 medals' }), `${n.id} ${k} en`).toMatch(/^[\x20-\x7e…]+$/);
      }
    }
  });
  it('情報を買ってもらった時の声は「なるほど」系（「任せてください」は鳴らさない）', () => {
    expect(categoryForLine('info_bought')).toBe('understand');
    expect(categoryForLine('info_free')).toBe('thanks');
    expect(categoryForLine('repay_late')).toBeNull();
  });
});
