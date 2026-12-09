/**
 * インサイトは DAY1（館に集まった日）のクラウン・マッチ。まだ館で夜を越していないので、
 * 個別チャット・相談の台詞に「昨日の夜ごはん」「ここのベッド」のような、館で過ごした前の日を前提にした話を入れない
 * （2026-12-04 本人の実機：初日なのにエミリーが「昨日の夜ごはんのこと覚えてる？」と言った）。
 * 前の夜に眠れなかった、のような大会の前の話は構わない。
 */
import { describe, expect, it } from 'vitest';
import chat from '../src/locales/ja/chat.json';
import ui from '../src/locales/ja/ui.json';
import lines from '../src/locales/ja/npc_lines.json';

const BAD = /昨日の(夜|夕|晩|昼|朝)?(ごはん|ご飯|食事|夕食)|ゆうべの(ごはん|食事)|ここのベッド|この部屋のベッド|昨日は(奈落|.{0,6}位)|前の試合|前回の(試合|競技|マッチ)|昨日(一緒|リビング|食堂|シャワー)|昨夜(一緒|リビング|食堂)/;

function strings(x: unknown, key = '', out: [string, string][] = []): [string, string][] {
  if (typeof x === 'string') out.push([key, x]);
  else if (Array.isArray(x)) x.forEach((v, i) => strings(v, `${key}[${i}]`, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) strings(v, key ? `${key}.${k}` : k, out);
  return out;
}

describe('インサイト（DAY1）の台詞に、館で過ごした前の日の話が無い', () => {
  it('個別チャット・相談・競技中の台詞', () => {
    const all = [...strings(chat), ...strings(ui), ...strings(lines)].filter(([k]) => /(^|\.)cin\./.test(k) || k.startsWith('cin'));
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter(([, v]) => BAD.test(v))).toEqual([]);
  });
});
