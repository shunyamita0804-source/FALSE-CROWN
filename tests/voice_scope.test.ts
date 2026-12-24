import { beforeEach, describe, expect, it, vi } from 'vitest';

// 本物の音は鳴らさず、鳴らした音源だけ記録する
const played: string[] = [];
vi.mock('../src/audio/audio', () => ({ Sound: { voice: (url: string) => played.push(url), stopVoice: () => undefined } }));
vi.mock('../src/assets/registry', async () => {
  const { readdirSync } = await import('node:fs');
  const list = (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/'));
  // 一言集の録音（まだ無い）を、ココの 3 本だけ置いたことにする
  list.push('audio/voice/npc_03_kurose/hitokoto/emo_smile1.mp3', 'audio/voice/npc_03_kurose/hitokoto/emo_smile2.mp3', 'audio/voice/npc_03_kurose/hitokoto/emo_smile3.mp3');
  return { availableAssets: () => list };
});
vi.mock('../src/data/voice_lines.json', async (orig) => {
  const real = (await orig()) as { default: { characters: Record<string, Record<string, unknown>> } };
  const chars = structuredClone(real.default.characters);
  // 実データの録音は外し、ココの 3 本だけ録ってある形で確かめる
  for (const c of Object.values(chars)) delete c.hitokoto;
  chars.npc_03_kurose.hitokoto = {
    emo_smile1: { file: 'hitokoto/emo_smile1.mp3', gain: 1 },
    emo_smile2: { file: 'hitokoto/emo_smile2.mp3', gain: 1 },
    emo_smile3: { file: 'hitokoto/emo_smile3.mp3', gain: 1 },
  };
  return { default: { ...real.default, characters: chars } };
});

import hk from '../src/data/hitokoto.json';
import { POOL_IDS } from '../src/data/characters';
import { hitokotoCandidates, lineClip, pickHitokoto, playHitokoto, resetVoiceHistory } from '../src/audio/voice';
import { isFullVoice } from '../src/audio/voiceScope';
import { hkEmo } from '../src/npc/hitokotoTier';

const COCO = 'npc_03_kurose';
// 小さな出来事（NPC どうしの出来事）の録音済みの台詞
const SMALL = '見て、この髪！ 湿気で全然まとまんないの。窓も開かないし……もう泣きそう。';
// 個室の夜（フルボイス）の録音済みの台詞。名前が差し込まれた後の文でも引ける
const NIGHT_SHOWN = 'わっ、アレックスさん！ ……すっぴんだから、あんまり見ないでくださいね。';

const H = (hk as unknown as { characters: Record<string, Record<string, { t: string; g?: string }>> }).characters;

/** 2026-12-11 本人「小イベントは一言の言い回しで。フルボイスと一言ははっきり分ける」 */
describe('フルボイスと一言の鳴らし分け', () => {
  beforeEach(() => {
    played.length = 0;
    resetVoiceHistory();
  });

  it('小さな出来事の台詞は、録音があっても台詞の声を鳴らさない', () => {
    expect(isFullVoice(SMALL)).toBe(false);
    expect(lineClip(COCO, SMALL)).toBeNull();
  });

  it('会話の入口と出口（any）なら、範囲に関係なく録音を引く', () => {
    expect(lineClip(COCO, SMALL, true)).not.toBeNull();
  });

  it('個室の夜（フルボイス）は、名前の差し込み後の文でも鳴る', () => {
    expect(lineClip(COCO, NIGHT_SHOWN)).not.toBeNull();
  });

  it('一言集：録ってある物から、直前と違う物を選ぶ', () => {
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      const p = pickHitokoto(COCO, hkEmo('smile'));
      expect(p).not.toBeNull();
      if (seen.length) expect(p!.code).not.toBe(seen[seen.length - 1]);
      seen.push(p!.code);
    }
    expect(new Set(seen).size).toBe(3);
  });

  it('一言集：録っていない人・区分は鳴らない（今までの声に戻る）', () => {
    expect(pickHitokoto(COCO, ['greet_morning_n'])).toBeNull();
    expect(pickHitokoto('npc_06_kiryu', hkEmo('smile'))).toBeNull();
    expect(playHitokoto(COCO, hkEmo('smile'), 'm', 100000)).toMatch(/./);
    expect(played.length).toBe(1);
    expect(playHitokoto(COCO, ['greet_morning_n'], 'm', 200000)).toBeNull();
  });
});

describe('一言集のデータ', () => {
  const KEY = /^(greet_(morning|day|night|sleep)_[ncl]\d+|greet_wary\d+|open_[wncl]\d+|call_[ncl]\d+|start_[ncl]\d+|emo_(normal|smile|anger|sad|surprise|think|wary|smirk)\d+|ans_(accept|refuse|thanks|learn|glad|down)\d+|bye_[ncl]\d+|cue_(call|shy|cry|w)\d+|comp_(yes|no|boss|open|beg|ceo|out)|love_(amae|jealous|shy)\d+|crowd_(surprise|cheer|laugh|tease|sigh))$/;

  it('抽選の候補 15 人全員に一言集がある', () => {
    for (const id of POOL_IDS) expect(Object.keys(H[id] ?? {}).length, id).toBeGreaterThanOrEqual(80);
  });

  it('鍵の形と性別の出し分けが決まりどおり', () => {
    for (const [id, all] of Object.entries(H)) {
      for (const [k, e] of Object.entries(all)) {
        expect(k, `${id} ${k}`).toMatch(KEY);
        expect(e.t.length, `${id} ${k}`).toBeGreaterThan(0);
        if (e.g) expect(['m', 'f'], `${id} ${k}`).toContain(e.g);
      }
    }
  });

  it('よく鳴る区分（第一声・呼びかけ・気持ちの声）は、ふつうの段に 2 種以上ある', () => {
    for (const id of POOL_IDS) {
      for (const pre of ['open_n', 'call_n', 'emo_normal', 'emo_smile', 'emo_surprise']) {
        for (const g of ['m', 'f'] as const) expect(hitokotoCandidates(id, pre, g, false).length, `${id} ${pre} ${g}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('恋人の段は、恋人になれる人にだけある', () => {
    const lovers = Object.entries(H).filter(([, all]) => Object.keys(all).some((k) => /_l\d+$/.test(k))).map(([id]) => id).sort();
    expect(lovers).toEqual(['npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica'].sort());
  });
});
