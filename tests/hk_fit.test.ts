import { describe, expect, it, vi } from 'vitest';

// 本物の音は鳴らさない。素材の一覧は public/assets/ の実際のファイル
vi.mock('../src/audio/audio', () => ({ Sound: { voice: () => undefined, stopVoice: () => undefined, se: () => undefined, bgm: () => undefined } }));
vi.mock('../src/assets/registry', async (orig) => {
  const { readdirSync } = await import('node:fs');
  const list = (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/'));
  return { ...(await (orig as () => Promise<object>)().catch(() => ({}))), availableAssets: () => list };
});
import TV from '../src/data/tvshow.json';
import IMPRESS from '../src/data/match_impressions.json';
import { isTagHk } from '../src/audio/hkTag';
import CBK_LINES from '../src/locales/ja/cbank_lines.json';
import hk from '../src/data/hitokoto.json';
import voiceLines from '../src/data/voice_lines.json';
import { agrees, fitHitokoto, openingFallback, plainGreet, type HkAsk } from '../src/audio/hkFit';
import { fitClips, playFit, resetVoiceHistory } from '../src/audio/voice';
import { cbkVoiceKeys } from '../src/ui/games/cbanklines';
import { hkTimelyText, type HkNow } from '../src/npc/hkTimely';
import { hkTier } from '../src/npc/hitokotoTier';
import type { GameState } from '../src/core/types';
import type { CharId } from '../src/data/characters';

// 12-24 本人「ボイスの一言とセリフの感じが合わない箇所をすべて洗い出して適切なものに」
const H = (hk as unknown as { characters: Record<string, Record<string, { t: string; off?: boolean }>> }).characters;
const VL = (voiceLines as unknown as { characters: Record<string, { hitokoto?: Record<string, unknown> }> }).characters;
const heard = (id: string, ask: HkAsk): string[] => {
  const cs = Object.entries(H[id]).filter(([k, e]) => !e.off && VL[id]?.hitokoto?.[k]).map(([code, e]) => ({ code, text: e.t }));
  return (fitHitokoto(ask, cs)?.codes ?? []).map((c) => H[id][c].t);
};
const COCO = 'npc_03_kurose', MIKE = 'npc_06_kiryu', DANNY = 'npc_07_tachibana', EMILY = 'npc_09_asahina', YULIA = 'npc_16_yulia', KANZAKI = 'npc_02_kanzaki';

describe('台詞の文に合う一言だけを選ぶ', () => {
  it('出だしが同じ言葉なら、その声', () => {
    expect(heard(MIKE, { text: 'おう、またな。', reply: true })).toEqual(['おう。']);
    expect(heard(COCO, { text: 'えへへ、そうかも。', reply: true })).toEqual(['えへへ。']);
  });
  it('普通の話に「ここだけの話」「実は」を付けない。内緒の話には付ける', () => {
    for (const id of [COCO, MIKE, DANNY, EMILY, YULIA, KANZAKI]) for (const x of heard(id, { text: 'おなか、空いてきたな。朝から何も食べてないんだ。', first: true, toHero: true })) expect(x, id).not.toMatch(/ここだけ|実は|内緒|だけ/);
    expect(heard(COCO, { text: 'これ、内緒の話なんですけど。昨日、廊下で見たんです。', first: true, toHero: true, tier: 'c' }).length).toBeGreaterThan(0);
  });
  it('話の途中の台詞に、呼びかけの声を付けない', () => {
    expect(heard(MIKE, { text: '昨日の夜、全然眠れなかったんだよな。', reply: true })).toEqual([]);
  });
  it('泣き顔・照れ顔が「うん。」に落ちない', () => {
    for (const id of Object.keys(VL)) if (H[id]) for (const expr of ['cry', 'blush', 'sp_shy', 'resolve', 'laugh']) {
      expect(heard(id, { text: '最後まで、残りたかったな。', expr, reply: true }), `${id} ${expr}`).not.toContain('うん。');
    }
  });
  it('断る台詞に、引き受ける声を付けない。逆も', () => {
    for (const id of Object.keys(VL)) if (H[id]) {
      for (const x of heard(id, { text: 'やめておくよ。今は組めない。', reply: true })) expect(x, id).not.toMatch(/^(うん|いいよ|任せ|乗った|よし|おう|はい)/);
      for (const x of heard(id, { text: '乗った。明日は一緒に行こう。', reply: true })) expect(x, id).not.toMatch(/断|ごめん|無理|やめ|パス/);
    }
  });
  it('お礼・断りの台詞には、出だしの言葉が違う人でも、同じ返事の声が鳴る', () => {
    const none: string[] = [];
    // セリーヌの断りの声は「いらないってば」「や〜だ」だけで、ふつうの断りには強すぎるので鳴らさない
    for (const id of Object.keys(VL)) if (H[id] && Object.keys(VL[id].hitokoto ?? {}).length) for (const text of ['ありがとう、助かったよ。', 'やめておくよ。今は組めない。', 'ごめん、今回はパス。', 'いや、やめておく。']) {
      if (!heard(id, { text, reply: true }).length && !(id === 'npc_19_celine' && !/^ありがとう/.test(text))) none.push(`${id} ${text}`);
    }
    expect(none).toEqual([]);
  });
  it('「いいよ、別に」に「乗る」を付けない', () => {
    expect(heard(YULIA, { text: 'いいよ、別に。', reply: true }).join()).not.toContain('乗る');
  });
  it('静かに始まる台詞・問い返しに、叫び声を付けない', () => {
    expect(heard(DANNY, { text: 'え、直したの？ すごいじゃん。', reply: true })).not.toContain('ええーっ！');
    expect(heard(EMILY, { text: '……ありがとう。もう大丈夫。', reply: true }).join()).not.toMatch(/[！!]/);
  });
  it('主人公に向けた台詞と分からない時は「お前」「キミ」の声を使わない', () => {
    for (const id of Object.keys(VL)) if (H[id]) for (const x of heard(id, { text: '実は、昨日のうちに鍵を見つけていたんだ。', first: true, toHero: false, tier: 'l' })) expect(x, id).not.toMatch(/お前|キミ|君|あなた|相棒/);
  });
  it('動作の書き方・記号だけの行には鳴らさない', () => {
    expect(heard(COCO, { text: '（館の中を見回している。）', first: true })).toEqual([]);
    expect(heard(COCO, { text: '…………。', reply: true })).toEqual([]);
  });
  it('鳴らす時も、録ってある声だけから選ぶ', () => {
    resetVoiceHistory();
    const x = playFit(MIKE, { text: 'おう、またな。', reply: true }, { force: true }, 1e6);
    expect(x).toBe('おう。');
    expect(fitClips(MIKE).every((c) => !c.code.startsWith('cue_') || VL[MIKE].hitokoto?.[c.code])).toBe(true);
  });
});

describe('クラウン・バンクの声と台詞', () => {
  it('打ち消す台詞の頭に「うん」「ええ」を重ねない・同じ言葉を二度言わない', () => {
    expect(agrees('ええ。', '……いえ、何でもありません。')).toBe(false);
    expect(agrees('うん。', 'なんでみんな、モニカのこと見てるの？')).toBe(false);
    expect(agrees('……顔に書いてあるわよ。', '今の子、顔に書いてあったわよ。')).toBe(false);
    expect(agrees('うん。', 'その人は大丈夫だと思いますよ。')).toBe(true);
  });
  it('全部の台詞で、外した後に残る声が台詞の出だしと食い違わない', () => {
    const bad: string[] = [];
    for (const [id, sc] of Object.entries(CBK_LINES as unknown as Record<string, Record<string, string[]>>)) {
      if (id.startsWith('_') || !VL[id]) continue;
      for (const [k, ls] of Object.entries(sc)) for (const t of ls) for (const key of cbkVoiceKeys(id as CharId, k)) {
        const c = H[id][key]?.t ?? '';
        if (agrees(c, t) && /^[…「]*(いえ|いや、|別に|べつに)/.test(t) && /^(うん|ええ|ああ|おう|はい|あ、はい)/.test(c)) bad.push(`${id} ${k} ${c}＋${t}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('あいさつの声が、今の出来事に合う', () => {
  const now: HkNow = { day: 3, m: 20 * 60, played: true, heroLow: false, lost: false, others: false };
  it('初日・競技の前・奈落棟では、試合をほめない', () => {
    expect(hkTimelyText('今日もいい試合だったな。', now)).toBe(true);
    expect(hkTimelyText('今日もいい試合だったな。', { ...now, day: 1 })).toBe(false);
    expect(hkTimelyText('今日もいい試合だったな。', { ...now, played: false })).toBe(false);
    expect(hkTimelyText('今日もいい試合だったな。', { ...now, heroLow: true })).toBe(false);
  });
  it('大勢いる所で「ひとり？」と言わない・朝遅くに「早いですね」と言わない', () => {
    expect(hkTimelyText('あれ、ひとり？', { ...now, others: true })).toBe(false);
    expect(hkTimelyText('おはようございます。早いですね。', { ...now, m: 590 })).toBe(false);
    expect(hkTimelyText('おはようございます。早いですね。', { ...now, m: 420 })).toBe(true);
  });
  it('どんな時でも、全員にあいさつの声が1つは残る', () => {
    const cases: HkNow[] = [1, 3].flatMap((day) => [true, false].flatMap((played) => [true, false].flatMap((heroLow) => [true, false].map((others) => ({ day, m: 0, played, heroLow, lost: others, others })))));
    const miss: string[] = [];
    for (const [id, h] of Object.entries(H)) for (const [slot, m] of [['morning', 590], ['day', 900], ['night', 1300], ['sleep', 1370]] as const) for (const c of cases) {
      const keys = Object.entries(h).filter(([k, e]) => !e.off && (k.startsWith(`greet_${slot}_n`) || (slot === 'sleep' && k.startsWith('greet_night_n'))));
      if (!keys.some(([, e]) => hkTimelyText(e.t, { ...c, m }))) miss.push(`${id} ${slot} DAY${c.day} ${c.heroLow ? '奈落' : ''}`);
    }
    expect([...new Set(miss)]).toEqual([]);
  });
  it('大会に出ていない人が話しても止まらない（関係の値が無い）', () => {
    expect(hkTier({ actors: {}, flags: {}, friend: {} } as unknown as GameState, 'npc_19_celine')).toBe('n');
  });
});

describe('会話の最初の一言（試合の感想から始まる時）', () => {
  // 台詞に合う一言が無ければ、ただのあいさつか、表情に合う短い声。画面（ui/talk.ts の openVoice）と同じ選び方
  const open = (id: string, text: string, expr: string, slot = 'day', greeted = false): string[] => {
    const fit = heard(id, { text, expr, first: true, toHero: true });
    if (fit.length) return fit;
    const cs = Object.entries(H[id]).filter(([k, e]) => !e.off && VL[id]?.hitokoto?.[k]).map(([code, e]) => ({ code, text: e.t }));
    const emo = (e: string) => cs.filter((c) => c.code.replace(/\d+$/, '') === `emo_${e}` && isTagHk(c.text));
    const keys = openingFallback(text, expr, greeted, cs.filter((c) => c.code.startsWith(`greet_${slot}_n`)), emo(expr), emo('think'));
    return keys.map((k) => H[id][k].t);
  };
  const lines = Object.entries((IMPRESS as unknown as { npcs: Record<string, Record<string, unknown>> }).npcs).filter(([id]) => H[id] && VL[id]?.hitokoto).flatMap(([id, p]) => {
    const out: [string, string, string][] = [];
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) { if (Array.isArray(v[0]) && typeof v[0][0] === 'string' && typeof v[1] === 'string') out.push([id, v[0][0].replace(/\{\w+\}/g, 'ミドウ'), v[1]]); else v.forEach(walk); }
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk([p.main, p.abyss, p.hero, p.now]);
    return out;
  });
  it('その日初めて話す時は、どの感想でも必ず声が出る（台詞の方があいさつの時を除く）', () => {
    expect(lines.length).toBeGreaterThan(2000);
    const miss = lines.flatMap(([id, x, e]) => (['morning', 'day', 'night'] as const).filter((slot) => !open(id, x, e, slot).length).map((slot) => `${id} ${slot} ${e} ${x}`));
    expect(miss.filter((m) => !/おかえり|お帰り/.test(m))).toEqual([]);
  });
  it('負けた話・沈んだ話に、はしゃいだ声や、人の話を受ける声（「そっか。」「そりゃ残念だなあ。」）を付けない', () => {
    const bad = lines.filter(([, , e]) => e === 'sad').flatMap(([id, x, e]) => ['day', 'night'].flatMap((slot) => [false, true].flatMap((g) => open(id, x, e, slot, g)))
      .filter((c) => /♡|〜$|やっほ|えへ|へへ|ふふ/.test(c) || (/^…*(そっか|そうか|そりゃ|へえ)/.test(c) && !/ね[ぇえ]?[。…]|(の|ん)(か|だな|だね)[。…]/.test(x))).map((c) => `${id} 【${c}】${x}`));
    expect([...new Set(bad)]).toEqual([]);
  });
  it('声だけ先に鳴らすあいさつは、中身の無い物だけ', () => {
    for (const x of ['こんばんは。', 'お、どうも。', 'おう、お疲れ。', 'おはようございます！', 'やっほー。']) expect(plainGreet(x), x).toBe(true);
    for (const x of ['ちゃんと夜ごはん食べた？', '君か。', 'やっと会えた。', 'お疲れ、相棒！', '……何か用？', 'まだ起きてたの？']) expect(plainGreet(x), x).toBe(false);
  });
  it('「見た」「聞いた」「ここだけ」を含むだけの普通の文に、目撃や内緒の話の切り出しを付けない', () => {
    expect(heard('npc_24_watt', { text: '上から見た時の形にこだわったら、お客さんも来てくれたんです。', expr: 'smile', first: true, toHero: true }).join()).not.toMatch(/見ちゃった/);
    expect(heard('npc_24_watt', { text: '暗い所は好きなのに、ここだけは、だめです。', expr: 'normal', first: true, toHero: true }).join()).not.toMatch(/ここだけの話/);
    expect(heard('npc_25_rex', { text: 'ミドウに聞いた場所、嘘じゃねえか。', expr: 'think', first: true, toHero: true }).join()).not.toMatch(/さっき見た/);
    expect(heard(EMILY, { text: 'ミドウが帰ってきたら、いっぱいお話しするんだ。', expr: 'think', first: true, toHero: true }).join()).not.toMatch(/聞いてもいい/);
  });
  // 12-24 本人（合コンの夜のココ「……え、両思い……？」で「聞いてほしいことがあって」が鳴った）
  it('いま起きた事への一言には、話の切り出し（ねえ・聞いてほしいことが・おい）を付けない', () => {
    const start = (id: string) => new Set(Object.entries(H[id]).filter(([k]) => /^(start|call|tag|cue_call)/.test(k)).map(([, e]) => e.t));
    const G = (TV as unknown as { goukon: { matchHeroLines: Record<string, { s: string; t: string; e?: string }[]>; seatTalk: Record<string, { s: string; t: string; e?: string }[]> } }).goukon;
    const lines = [...Object.values(G.matchHeroLines), ...Object.values(G.seatTalk)].map((ls) => ls.find((l) => H[l.s] && VL[l.s]?.hitokoto)).filter((l) => !!l);
    expect(lines.length).toBeGreaterThan(15);
    const bad = lines.flatMap((l) => heard(l.s, { text: l.t, expr: l.e, first: false, toHero: true }).filter((c) => start(l.s).has(c)).map((c) => `${l.s}【${c}】${l.t}`));
    expect(bad).toEqual([]);
    for (const [id, text, expr] of [[COCO, '……え、両思い……？ ど、どうしよう、顔あつい……！', 'sp_shy'], ['npc_05_shiraishi', '隣、来てくれたんだ。……今、私、どんな顔してる？', 'sp_shy'], ['npc_25_rex', 'また来たのかよ。……まあ、座れ。', 'normal'], ['npc_18_lance', '朝の番組見たよ〜。俺のこと信用してるって？', 'smirk']] as const) {
      expect(heard(id, { text, expr, first: true, toHero: true }).filter((c) => start(id).has(c)), text).toEqual([]);
    }
  });
  // 12-24 台詞の総点検（PR #619）の後の見直し
  it('自分から話す台詞・悲鳴・意気込みに「は？」「はあ？」を付けない。言い返しには付けてよい', () => {
    const huh = (id: string, text: string, reply: boolean, expr = 'anger') => heard(id, { text, expr, first: !reply, reply, toHero: true }).some((c) => /^…*は[あぁ]?？/.test(c));
    expect(huh('npc_15_helena', '評価のAとCを、成果と照らし合わせたの。……半分も合っていなかったわ。', false)).toBe(false);
    expect(huh('npc_26_monica', '――きゃああああっ！ やめてっ、来ないで！！', true, 'sp_rage')).toBe(false);
    expect(huh('npc_06_kiryu', 'もう一回！ 今のはたまたまだ！', true)).toBe(false);
    expect(huh('npc_15_helena', '……うるさいわね。', true)).toBe(true);
  });
  it('問い詰める・謝る・見たままを言う台詞に、内緒話や噂話の切り出しを付けない', () => {
    const first = (id: string, text: string) => heard(id, { text, expr: 'normal', first: true, toHero: true }).join();
    expect(first('npc_19_celine', '{nameS}、{with}と組んでるよね。わたしに内緒で')).not.toMatch(/ここだけ|あなたにだけ/);
    expect(first('npc_26_monica', 'ねえ{nameS}、{with}さんと組んでるって聞いたんだけど。ほんと？')).not.toMatch(/見ちゃった|聞いた？/);
    expect(first('npc_24_watt', 'そ、それ、暖かそうですね。似合ってます、たぶん')).not.toMatch(/見ちゃった/);
    expect(first('npc_17_allen', '悪かった。もっと早く、お前の味方って言えばよかった。')).toBe('悪かった。');      // 2027-01-02 に同じ言葉の声を録った
    expect(first('npc_26_monica', '……ねえ。{target}さんと付き合ってるって、ほんと？')).not.toMatch(/ねえねえ/);
  });
});
