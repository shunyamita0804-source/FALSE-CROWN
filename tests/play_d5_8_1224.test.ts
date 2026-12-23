/** DAY5〜8 の通しで見つけた崩れが戻らないように（2026-12-24） */
import { beforeAll, describe, expect, it } from 'vitest';
import { NPC_IDS } from '../src/data/characters';
import { setLang } from '../src/i18n/i18n';
import { tn } from '../src/npc/speech';
import { moveToHouses, noteFell } from '../src/core/tournament';
import { newGame } from '../src/core/state';
import { fillTalk } from '../src/core/talkEvents';
import type { CharId } from '../src/data/characters';

beforeAll(() => setLang('ja'));

describe('相手の性別で分けた鍵', () => {
  it('専用の文が無い時は、分ける前の文を出す（鍵の文字を画面に出さない）', () => {
    for (const npc of NPC_IDS) for (const k of ['tb.key.doubt', 'tb.key.known', 'tb.key.missed', 'tb.key.trust', 'tb.after.fooled', 'tb.after.knew', 'tb.call.warnSide']) for (const g of ['M', 'F']) {
      const s = tn(`${k}#subj${g}`, npc, { name: 'マイク', n: 1, card: 1, bomb: 'なし', kind: '宝石' });
      expect(s, `${npc} ${k}`).not.toMatch(/tb\.|#subj|\{/);
    }
  });
});

describe('クラウン・バンクで落ちた人', () => {
  it('棟分けの後、ゲームホールに戻らず奈落棟にいる。落ちずに奈落棟行きになった人は歩いて行く', () => {
    const s = newGame({ gender: 'm', name: 'テスト', seed: 9 });
    const [fell, low, saved] = Object.keys(s.actors).filter((p) => p !== 'hero') as CharId[];
    s.actors[fell].house = 'prison'; s.actors[low].house = 'prison'; s.actors[saved].house = 'living';
    noteFell(s, [fell, saved]);
    const walkers = moveToHouses(s, true);
    expect(s.actors[fell].pos.room).not.toBe('main_arena');
    expect(walkers).not.toContain(fell);
    expect(walkers).toContain(low);
    // 落ちた後に救いの鍵で助かった人は、ホールから生活棟へ歩く
    expect(walkers).toContain(saved);
    // 次の日には残らない
    s.day += 1;
    expect(moveToHouses(s, true)).toContain(fell);
  });
});

describe('会話イベントの「明日」', () => {
  it('朝は「今日」（昼に競技がある）。夜はそのまま。貸し借りと「明日も」は変えない', () => {
    const s = newGame({ gender: 'm', name: 'テスト', seed: 9 });
    const f = (t: string) => fillTalk(s, t, {});
    s.phase = 'morning';
    expect(f('やった、決まりです！ 明日はよろしくお願いします')).toBe('やった、決まりです！ 今日はよろしくお願いします');
    expect(f('じゃあ明日の朝、もう一回だけ聞くね')).toBe('じゃあ後で、もう一回だけ聞くね');
    expect(f('明日の朝にもう一度だけ聞きます')).toBe('後でもう一度だけ聞きます');
    expect(f('明日、利子つけて返す')).toBe('明日、利子つけて返す');
    expect(f('明日も明日もって来るの')).toContain('明日も');
    s.phase = 'house';
    expect(f('明日はよろしくね')).toBe('明日はよろしくね');
  });
});
