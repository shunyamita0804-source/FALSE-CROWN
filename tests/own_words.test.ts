// 手帳の文を、その人が主人公に話す形へ（npc/ownWords.ts、2026-12-24 通しの確認）
import { expect, it } from 'vitest';
import { newGame, shortName } from '../src/core/state';
import { inOwnWords } from '../src/npc/ownWords';
import { twinOf, type NpcId } from '../src/data/characters';
import { tn } from '../src/npc/speech';

const CAST = ['npc_03_kurose', 'npc_21_noir', 'npc_22_niveal', 'npc_11_kisaragi', 'npc_23_sebastian', 'npc_17_allen', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_09_asahina', 'npc_16_yulia', 'npc_07_tachibana'] as NpcId[];
const game = (name = '三浦 薫') => newGame({ gender: 'm', name, seed: 3, castMode: 'random', cast: CAST });

it('自分を名前で呼ばず、主人公は二人称になる', () => {
  const s = game(), r = 'npc_11_kisaragi' as NpcId;
  const i = { text: `${shortName(s, 'npc_21_noir')}は、三浦 薫から聞いた話を${shortName(s, r)}に回していた。`, tags: [], about: ['npc_21_noir', 'hero'] as never[] };
  expect(inOwnWords(s, r, i)).toBe('ノワールは、あなたから聞いた話を私に回していた。');
  expect(inOwnWords(s, 'npc_17_allen', i)).toContain('ロザリーに回していた');
});
it('自分のいる同盟は「自分は○○と組んでいる」', () => {
  const s = game();
  const i = { text: 'セバスチャン・アレンは同盟を組んでいる。', tags: ['alliance'], about: ['npc_23_sebastian', 'npc_17_allen'] as never[] };
  expect(inOwnWords(s, 'npc_23_sebastian', i)).toMatch(/^俺は、アレンと組んでいる/);
  expect(inOwnWords(s, 'npc_11_kisaragi', i)).toBe(i.text);
});
it('短い主人公の名前で、ほかの人の名前を壊さない', () => {
  const s = game('ノワ');
  expect(inOwnWords(s, 'npc_17_allen', { text: 'ノワールが動いた。', tags: [], about: ['npc_21_noir', 'hero'] as never[] })).toBe('ノワールが動いた。');
});
it('双子は、姉妹のことを「よく知らない」と言わない', () => {
  for (const n of ['npc_21_noir', 'npc_22_niveal'] as NpcId[]) {
    const x = tn('pt.about.twin', n, { x: shortName(game(), twinOf(n)!) });
    expect(x).not.toMatch(/知らない/);
    expect(x).toMatch(/妹|お姉様/);
  }
});
