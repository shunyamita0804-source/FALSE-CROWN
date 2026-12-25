import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import hk from '../src/data/hitokoto.json';
import voiceLines from '../src/data/voice_lines.json';
import data from '../src/data/hk_picks.json';
import { applyPicks, type HkAsk, type HkPick } from '../src/audio/hkFit';
import { answersPick, noteAsked } from '../src/audio/turn';

/** 三田さんが耳で選んだ声と、「声をかけた側」の決まり（2026-12-25） */
const H = (hk as unknown as { characters: Record<string, Record<string, { t: string }>> }).characters;
const VL = (voiceLines as unknown as { characters: Record<string, { hitokoto?: Record<string, unknown> }> }).characters;
const picks = data.picks as HkPick[];
const clips = (who: string) => Object.entries(H[who]).map(([code, e]) => ({ code, text: e.t }));
const use = (who: string, why: 'feel' | 'start', from: string, ask: HkAsk) => applyPicks(who, ask, { why, codes: [from] }, clips(who), picks)?.codes;

describe('耳で選んだ声への差し替え', () => {
  it('差し替える前と後の声が、どちらも録ってある', () => {
    for (const p of picks) for (const c of [p.from, p.to]) if (c) expect(VL[p.who]?.hitokoto?.[c], `${p.who} ${c}`).toBeTruthy();
  });
  it('ユリアの「うん。」は、声をかけられて返す時だけ。問いかけの頭には付けない', () => {
    const text = '人、減ったね。あなたが残ってるの、なんとなく分かってた。';
    expect(use('npc_16_yulia', 'feel', 'emo_smile1', { text, expr: 'smile', asked: true })).toEqual(['emo_normal1']);
    expect(use('npc_16_yulia', 'feel', 'emo_smile1', { text, expr: 'smile', reply: true })).toEqual(['emo_normal1']);
    expect(use('npc_16_yulia', 'feel', 'emo_smile1', { text, expr: 'smile', first: true })).toEqual(['emo_smile1']);
    expect(use('npc_16_yulia', 'feel', 'emo_smile1', { text: 'おいしい？', expr: 'smile', reply: true })).toEqual(['emo_smile1']);
    expect(use('npc_16_yulia', 'feel', 'emo_smile1', { text: 'でしょ。', expr: 'smile', reply: true })).toEqual(['emo_smile1']);
  });
  it('モニカは静かな台詞だけ、ワットの笑顔は「へへ。」、マイクの呼びかけは「なあ、ちょっといい？」', () => {
    expect(use('npc_26_monica', 'feel', 'emo_smile1', { text: '……ここじゃ、だめな話。', expr: 'smile' })).toEqual(['emo_think1']);
    expect(use('npc_26_monica', 'feel', 'emo_smile1', { text: 'デザート事件の共犯さん、元気？', expr: 'smile' })).toEqual(['emo_smile1']);
    expect(use('npc_26_monica', 'feel', 'emo_smile1', { text: 'ユウくんも残ってくれた！', expr: 'smile' })).toEqual(['emo_smile1']);
    expect(use('npc_24_watt', 'feel', 'emo_smile2', { text: '……い、いい木目ですね。', expr: 'smile' })).toEqual(['emo_smile1']);
    expect(use('npc_24_watt', 'feel', 'emo_smile2', { text: '影が薄いので。', expr: 'smirk' })).toEqual(['emo_smile2']);
    expect(use('npc_06_kiryu', 'start', 'start_n3', { text: 'よう、共同クエストの相棒。', expr: 'smile', first: true })).toEqual(['call_n1']);
  });
});

describe('呼びかけの声（あのさ・なあなあ）は、相手から来た時だけ', () => {
  it('館で主人公から話しかけた会話は、呼びかけの声を既定で使わない', () => {
    const talk = readFileSync('src/ui/talk.ts', 'utf8');
    expect(talk).toMatch(/const openVoice = \([^)]*calls = !!opts\.event\)/);
    // 呼びかけを使ってよいと、場所ごとに書き足さない
    for (const m of talk.matchAll(/ openVoice\((.*)\);/g)) expect(m[1], m[0]).not.toMatch(/, (true|!\w+)$/);
    expect(talk).toMatch(/if \(!opts\.event\) noteAsked\(\);/);
  });
  it('主人公から声をかけてすぐ始まる場面は「話し始め」にしない。しばらく後の場面は元どおり', () => {
    noteAsked(1_000_000);
    expect(answersPick(1_001_000)).toBe(true);
    expect(answersPick(1_020_000)).toBe(false);
  });
});
