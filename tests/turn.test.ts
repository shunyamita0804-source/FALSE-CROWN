import { describe, expect, it } from 'vitest';
import { answersPick, isReply, notePick, noteTurn, opensTalk, reactionFits } from '../src/audio/turn';

// 表情の短い汎用の声（「はい、そうですね！」など）は、返事の時だけ鳴らす（2026-12-03 本人の実機の指摘）
describe('汎用の声を鳴らす台詞', () => {
  it('話しかけられて自分から言い出す一言目には鳴らさない', () => {
    noteTurn('', 0);
    expect(isReply('npc_05_shiraishi', 100)).toBe(false);
    expect(reactionFits('……開会式は、まだですか。', 'normal', false)).toBe(false);
  });
  it('相手の言葉の直後は返事として鳴らす', () => {
    noteTurn('hero', 1000);
    expect(isReply('npc_05_shiraishi', 2000)).toBe(true);
    expect(reactionFits('いいですね、それ。', 'normal', true)).toBe(true);
    expect(reactionFits('もう、ひどい！', 'anger', true)).toBe(true);
  });
  it('間が空いたら返事とみなさない・同じ人の続きは返事ではない', () => {
    noteTurn('hero', 1000);
    expect(isReply('npc_05_shiraishi', 9000)).toBe(false);
    noteTurn('npc_05_shiraishi', 1000);
    expect(isReply('npc_05_shiraishi', 1500)).toBe(false);
  });
  it('動作の書き方と、「ふつう」の問いかけには鳴らさない', () => {
    expect(reactionFits('（館の中を、興味深そうに見回している。）', 'normal', true)).toBe(false);
    expect(reactionFits('……開会式は、まだですか。', 'normal', true)).toBe(false);
    expect(reactionFits('本当に？', undefined, true)).toBe(false);
    expect(reactionFits('本当に？', 'surprise', true)).toBe(true);
  });
  it('選んだ直後に始まる場面は、選んだ事の続き。時間がたって始まる場面は話し始め', () => {
    notePick(100000);
    expect(isReply('npc_05_shiraishi', 101000)).toBe(true);
    expect(answersPick(101000)).toBe(true);
    expect(answersPick(130000)).toBe(false);
    expect(opensTalk(130000)).toBe(true);
  });
});
