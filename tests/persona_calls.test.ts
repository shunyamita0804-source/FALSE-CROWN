import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { NPC_BY_ID, setHeroGenderSource, setHeroNameSource } from '../src/data/characters';
import { fixCalls, honorOf } from '../src/npc/lineCtx';
import { ME } from '../src/npc/speech';
import REMARKS from '../src/data/pair_remarks.json';

/** 人の呼び方（さん・ちゃん・くん・呼び捨て）が、どの場面でもその人のまま（2026-12-24 本人「この人らしくない。これがあると困ります」） */
const POLITE = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_05_shiraishi', 'npc_09_asahina', 'npc_20_marlene', 'npc_24_watt', 'npc_26_monica', 'npc_21_noir', 'npc_22_niveal', 'npc_02_julius'];

describe('人の呼び方', () => {
  afterEach(() => { setHeroGenderSource(() => undefined); setHeroNameSource(() => []); });

  it('マレーネとモニカは、相手で「ちゃん」「くん」「さん」を使い分ける', () => {
    expect(fixCalls('npc_20_marlene', 'レックスさん、ココちゃん、リチャードちゃん')).toBe('レックスくん、ココちゃん、リチャードさん');
    expect(fixCalls('npc_26_monica', 'ランスさん、エミリーさん、セリーヌちゃん')).toBe('ランスくん、エミリーちゃん、セリーヌさん');
    expect(fixCalls('npc_20_marlene', '{short:npc_25_rex}さんと{short:npc_10_kujo}さん')).toBe('{short:npc_25_rex}くんと{short:npc_10_kujo}さん');
    expect(fixCalls('npc_26_monica', 'ココさーん！')).toBe('ココちゃーん！');
  });

  it('主人公は性別で「ちゃん」「くん」。ほかの人の台詞は変えない', () => {
    setHeroNameSource(() => ['アキ']);
    setHeroGenderSource(() => 'f');
    expect(fixCalls('npc_20_marlene', 'アキさん、こっちよ')).toBe('アキちゃん、こっちよ');
    setHeroGenderSource(() => 'm');
    expect(fixCalls('npc_26_monica', 'アキさんっ')).toBe('アキくんっ');
    expect(fixCalls('npc_03_kurose', 'アキさん、レックスさん')).toBe('アキさん、レックスさん');
  });

  it('双子はお互いを「お姉様」・呼び捨てにする', () => {
    expect(fixCalls('npc_22_niveal', 'ノワールさん')).toBe('お姉様');
    expect(fixCalls('npc_21_noir', 'ニヴェールさん')).toBe('ニヴェール');
  });

  it('使い分けの表に、いない人が混ざっていない・モニカの一人称は名前', () => {
    for (const id of Object.keys(NPC_BY_ID)) expect(['さん', 'ちゃん', 'くん']).toContain(honorOf('npc_20_marlene', id));
    expect(ME('npc_26_monica')).toBe('モニカ');
  });

  it('「さん」を付ける人の台詞に、呼び方の無い名前の差し込みが無い', () => {
    const bare = /\{(name|x|t|a|b|target|about|other|gone)\}(?!さん|さーん|ちゃん|ちゃーん|くん|くーん|\{chan\})/;
    const bad: string[] = [];
    for (const f of readdirSync('src/data/persona')) {
      const id = f.replace('.json', '');
      if (!POLITE.includes(id)) continue;
      const d = JSON.parse(readFileSync(`src/data/persona/${f}`, 'utf8')) as { lines?: Record<string, string[]> };
      // 穴埋めの問題（cin.*）の x・a・b は言葉、パークの掛け声は呼び方つきで入る
      for (const [k, ls] of Object.entries(d.lines ?? {})) if (!/cin\.|park\.say/.test(k)) for (const l of [ls].flat()) if (bare.test(l)) bad.push(`${id} ${k} ${l}`);
    }
    expect(bad).toEqual([]);
  });

  it('二人で個室へ行くのを見た一言は、22 人とも自分の言い方を持つ', () => {
    const by = REMARKS.by as Record<string, Record<string, string[]>>;
    expect(Object.keys(by).length).toBe(22);
    const all = Object.values(by).flatMap((v) => Object.values(v).flat());
    for (const l of all) expect(l.length, l).toBeLessThanOrEqual(26);
  });
});
