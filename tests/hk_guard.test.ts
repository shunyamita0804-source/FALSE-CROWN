import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/audio/audio', () => ({ Sound: { voice: () => undefined, stopVoice: () => undefined, se: () => undefined, bgm: () => undefined } }));
vi.mock('../src/assets/registry', async () => {
  const list = (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/'));
  return { availableAssets: () => list };
});
import hk from '../src/data/hitokoto.json';
import voiceLines from '../src/data/voice_lines.json';
import { fitHitokoto } from '../src/audio/hkFit';
import { isTagHk } from '../src/audio/hkTag';
import { cbkVoiceKeys } from '../src/ui/games/cbanklines';
import type { CharId } from '../src/data/characters';
import { collectLines } from '../scripts/voice/fit_lines.mjs';

/**
 * 一言の声と台詞の食い違いの見張り（2026-12-24 本人の指摘が3度続いた：合コンの夜の「聞いてほしいことが」、
 * パンデミックの会場の「さっき聞いたよー」に「あのね、見ちゃったの」）。
 * 1. 声を鳴らす所を全部書き出しておき、知らない所が増えたら落ちる
 * 2. ゲームの全台詞に実際の選び方を当て、話の中身まで言う声が、合わない台詞に付いたら落ちる
 */
type Clip = { t: string; off?: boolean };
const H = (hk as unknown as { characters: Record<string, Record<string, Clip>> }).characters;
const VL = (voiceLines as unknown as { characters: Record<string, { hitokoto?: Record<string, unknown> }> }).characters;

/**
 * 声を鳴らす所の一覧（ファイル → 呼び出しの数と、台詞と合う理由）。
 * 増やす時は、次のどれかであることを確かめてから数を直す：
 *   照合＝playFit（台詞の文に合う声だけ。無ければ無音）／同じ文＝その台詞そのものの録音、または字幕を声の文にそろえる／台詞なし＝画面にその人の台詞が出ていない
 */
const SITES: Record<string, [number, string]> = {
  'src/app/approachChat.ts': [1, '同じ文：呼びかけの字幕を声の文にする'],
  'src/main.ts': [1, '台詞なし：裏切りに気づいた声。会話の画面が出ている間は鳴らさない'],
  'src/ui/arrownight.ts': [2, '同じ文：その台詞の録音'],
  'src/ui/ceremony.ts': [2, '同じ文：開会式の録音'],
  'src/ui/games/cbanklines.ts': [2, '照合：playFit。無い時は、中身の無い短い声だけ'],
  'src/ui/games/comp/voice.ts': [1, '照合：playFit。出だし・返事が合う声だけ。中身の無い短い声は voicekeys.ts の場面だけ'],
  'src/ui/introduction.ts': [5, '同じ文：自己紹介の録音／照合：録音の無い反応'],
  'src/ui/matchintro.ts': [1, '同じ文：競技の案内の録音'],
  'src/ui/rescue.ts': [2, '台詞なし：救いの鍵を断る・受ける'],
  'src/ui/screens.ts': [9, '照合：playStory／同じ文：録音・自己紹介の聞き直し／台詞なし：設定の見本・順位の1位と最下位'],
  'src/ui/talk.ts': [19, '照合：sayFit・openVoice／同じ文：録音、あいさつ・別れ際・呼びかけは字幕を声の文にする'],
  'src/ui/tutorial.ts': [1, '同じ文：説明の録音'],
  'src/ui/tvshow.ts': [2, '同じ文：スタジオの進行の台詞の録音'],
  'src/ui/voiceParts.ts': [3, '同じ文：録音を文ごとに鳴らす部品'],
  'src/ui/voicetut.ts': [2, '同じ文：説明の録音'],
};
const CALL = /\b(playHitokoto|playVoice|playFit|playLineVoice|voiceClip|lineClip|partsVoice|Sound\.voice)\(/g;

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.ts$/.test(e.name) ? [join(dir, e.name)] : []));

describe('声を鳴らす所', () => {
  it('一覧に無い所から、NPC の声を鳴らしていない', () => {
    const found: Record<string, number> = {};
    for (const f of files('src')) {
      if (f.startsWith(join('src', 'audio'))) continue; // 鳴らす仕組みそのもの
      const n = readFileSync(f, 'utf8').match(CALL)?.length ?? 0;
      if (n) found[f.replace(/\\/g, '/')] = n;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(SITES).map(([f, [n]]) => [f, n])));
  });
  it('鍵を直に指定して一言を鳴らすのは、字幕を声の文にそろえる所だけ', () => {
    const talk = readFileSync('src/ui/talk.ts', 'utf8');
    // 会話の画面で、警戒のあいさつなどを台詞と照らさずに重ねていた（職業の一言）
    expect(talk).not.toMatch(/playHitokoto\([^)]*'greet_wary'/);
    for (const m of talk.matchAll(/^(.*)playHitokoto\(/gm)) expect(m[1], m[0]).toMatch(/const hk = |if \(keys\.length\)/);
  });
  it('クラウン・バンクで場面から選ぶ声は、中身の無い短い声が残っている', () => {
    const ids = Object.keys(H).filter((id) => VL[id]?.hitokoto);
    for (const id of ids) expect(['missing', 'slow', 'fall'].some((k) => cbkVoiceKeys(id as CharId, k).some((c) => H[id][c] && isTagHk(H[id][c].t))), id).toBe(true);
  });
});

describe('ゲームの全台詞と一言の声', () => {
  // 声だけ聞いて、何の話かまで分かる言い方
  const TOPIC = /見ちゃった|見たんだ|聞いた[？?]|知って(る|た|ます|ました)|気になる(こと|事)|聞いてほしい|聞いてくれ|聞いてよ|聞けよ|聞いて聞いて|聞いても(いい|よ)|面白い(話|こと|もの)/;
  const SECRET = /ここだけの話|内緒|ないしょ|にだけ|実は/, ASK = /(ちょっと|少し|今)、?(だけ、?)?(いい|時間|お時間|付き合|よろしい)|時間(ある|もら|をくれ|をもら)/;
  const clips = Object.fromEntries(Object.entries(H).filter(([id]) => VL[id]?.hitokoto)
    .map(([id, h]) => [id, Object.entries(h).filter(([, e]) => !e.off).map(([code, e]) => ({ code, text: e.t }))]));
  const said = (id: string, text: string, expr: string | null, mode: 'first' | 'reply' | 'plain') => {
    const fit = fitHitokoto({ text, expr: expr ?? undefined, first: mode === 'first', reply: mode === 'reply', toHero: true, tier: 'c' }, clips[id] ?? []);
    return fit ? { why: fit.why, texts: fit.codes.map((c) => H[id][c].t) } : null;
  };

  it('話の中身まで言う切り出しは、どの台詞にも付かない。内緒話・頼みの切り出しは、その言葉がある台詞だけ', () => {
    const lines = [...(collectLines() as Map<string, { who: string; text: string; expr: string | null }>).values()].filter((l) => clips[l.who]);
    expect(lines.length).toBeGreaterThan(50_000);
    const bad: string[] = [];
    for (const { who, text, expr } of lines) {
      const f = said(who, text, expr, 'first');
      if (f?.why !== 'start') continue;
      for (const c of f.texts) {
        const ok = TOPIC.test(c) ? false : SECRET.test(c) ? /内緒|ここだけの話|にだけ|実は/.test(text) : ASK.test(c) ? /組|相談|話が|頼み|お願い|提案|聞きたい/.test(text) : true;
        if (!ok) bad.push(`${who}【${c}】${text}`);
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  }, 120_000);

  it('会場で2回目に話しかけた時の「さっき聞いた」に、噂話や呼びかけの声が付かない', () => {
    const G = JSON.parse(readFileSync('src/data/gather_talk.json', 'utf8')) as Record<string, { again?: string[]; here?: { again?: string[] } }>;
    let n = 0;
    for (const [id, g] of Object.entries(G)) for (const text of [...(g.here?.again ?? []), ...(g.again ?? [])]) {
      n++;
      for (const mode of ['first', 'plain'] as const) expect(said(id, text, 'normal', mode)?.texts.filter((c) => TOPIC.test(c)) ?? [], `${id} ${text}`).toEqual([]);
      expect(said(id, text, 'normal', 'plain')?.why, `${id} ${text}`).not.toBe('start');
    }
    expect(n).toBeGreaterThan(20);
    expect(said('npc_26_monica', 'さっき聞いたよー。始まるまで待とっか？', 'normal', 'first')).toBeNull();
  });
});

describe('台詞の文', () => {
  it('「待と？」「勝と。」のように、字が抜けて見える誘いの形が無い（録音してあるランスの3つは、文を固定してあるので残す）', () => {
    const RECORDED = ['それさっき聞いた。始まるまで待と。', '今日はみんなで勝と。下向いてる子、いないよね？', '明日はみんなで勝と。下の方が団結力あるって、見せつけよ。'];
    const bad = [...(collectLines() as Map<string, { who: string; text: string }>).values()].map((l) => l.text)
      .filter((t) => /(待|持|勝|打|撮|保|育)と[。？！…〜]/.test(t) && !RECORDED.includes(t));
    expect(bad).toEqual([]);
  });
});
