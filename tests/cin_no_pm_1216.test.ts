/**
 * インサイト 2026-12-16 本人の決定：
 * - 個別チャット（端末）は使わない（cin.json options.privateChat=false）。主人公あての言葉は、会って話した時に届く
 * - 別チームの人を呼び出して教えた結果は、答え合わせで関係に残る：答え＝自分の案の当たり（同じ値・一番）＞1 文字＞ヒント＞外れた案（少し）＞0＞嘘（下がる）
 * - 最初の案が出るまで、仲間が「範囲広いよね」「ん〜〇〇かなあ」をつぶやく（core/cin_murmur.ts。NPC の手には関わらない）
 */
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/ui.json';
import enUi from '../src/locales/en/ui.json';
import enCall from '../src/locales/en/cin_call.json';
import { ALL_IDS, POOL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { rel } from '../src/core/state';
import { CIN_ENGINE as E, cinLaneQuestion, cinPrivateChat, cinView, clueFits, type CinState } from '../src/matches/cin';
import { applyCinHelp, CIN_HELP, cinHelpsOf, topHelp } from '../src/core/cin_help';
import { murmur, MURMUR_MAX } from '../src/core/cin_murmur';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

const en = { ...enUi, ...enCall };
const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed = 21) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); }
  expect(s.phase).toBe('answer');
  return { state, s };
}
const otherTeams = (s: CinState, p: CharId) => s.players.filter((x) => s.team[x] && s.team[x] !== s.team[p]);
const sum = (d: { trust?: number; like?: number }) => (d.trust ?? 0) + (d.like ?? 0);

describe('個別チャットをやめる', () => {
  it('端末のやり取り（pm・票の約束）はできない。別チームからの言葉は会った時に届く', () => {
    expect(cinPrivateChat()).toBe(false);
    const { s } = start();
    const mate = s.teams.find((x) => x.members.includes('hero'))!.members.find((m) => m !== 'hero')!;
    expect(E.validate(s, 'hero', { t: 'pm', to: mate, key: 'cin.pm.hi' })).toBe(false);
    expect(E.validate(s, mate, { t: 'pact', back: 'hero' })).toBe(false);
    const o = otherTeams(s, 'hero')[0];
    E.submit(s, o, { t: 'xhint', to: 'hero', text: 'まるい', lane: 1 });
    expect(cinView(s, 'hero', 1).xhintsIn.length).toBe(0);
    E.submit(s, 'hero', { t: 'meet', from: o });
    expect(cinView(s, 'hero', 1).xhintsIn.length).toBe(1);
    // 会って教える答えは、その答えの色に入る（前は NPC の分が赤に入っていた）
    E.submit(s, o, { t: 'xtell', to: 'hero', text: 'りんご', face: true, lane: 2 });
    expect(s.tips.find((x) => x.from === o)?.lane).toBe(2);
    expect(cinView(s, 'hero', 2).tipsIn.length).toBe(1);
  });
});

describe('呼び出して教えた結果', () => {
  it('段の大きさ：答え＝当たった案 ＞ 1 文字 ＞ ヒント ＞ 外れた案 ＞ 0 ＞ 嘘', () => {
    expect(CIN_HELP.answer).toEqual(CIN_HELP.thinkHit);
    expect(sum(CIN_HELP.answer)).toBeGreaterThan(sum(CIN_HELP.letter));
    expect(sum(CIN_HELP.letter)).toBeGreaterThan(sum(CIN_HELP.hint));
    expect(sum(CIN_HELP.hint)).toBeGreaterThan(sum(CIN_HELP.thinkMiss));
    expect(sum(CIN_HELP.thinkMiss)).toBeGreaterThan(0);
    expect(CIN_HELP.lie.trust!).toBeLessThan(0);
  });
  it('種類は記録から決まり、答え合わせで一度だけ関係に入る（受け取った人 → 渡した人）', () => {
    const { state, s } = start(33);
    const [a, b, c, d, e, f] = otherTeams(s, 'hero');
    const qq = cinLaneQuestion(s, 0, s.qi);
    const tags = qq.cands.find((x) => x.t === qq.answer)?.tags ?? [];
    const real = tags.find((tg) => clueFits(qq.answer, tags, tg))!;
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: a, text: qq.answer, sure: true });
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: b, text: qq.answer });
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: c, text: 'ぜったいちがう', sure: true });
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: d, text: 'ぜったいちがう' });
    (s.gifts ??= []).push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: e, idx: 0, ch: [...qq.answer][0] });
    (s.xhints ??= []).push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: f, text: real });
    const kinds = Object.fromEntries(cinHelpsOf(s, s.qi).map((x) => [x.to, x.kind]));
    expect(kinds).toEqual({ [a]: 'answer', [b]: 'thinkHit', [c]: 'lie', [d]: 'thinkMiss', [e]: 'letter', [f]: 'hint' });
    const before = Object.fromEntries([a, b, c, d, e, f].map((x) => [x, rel(state, x, 'hero').trust]));
    // お題の途中は入らない
    expect(applyCinHelp(state, s)).toEqual([]);
    s.phase = 'reveal';
    expect(applyCinHelp(state, s).length).toBe(6);
    expect(applyCinHelp(state, s)).toEqual([]);
    const gain = (x: CharId) => rel(state, x, 'hero').trust - before[x];
    expect(gain(a)).toBe(gain(b));
    expect(gain(a)).toBeGreaterThan(gain(e));
    expect(gain(e)).toBeGreaterThan(gain(f));
    expect(gain(f)).toBeGreaterThan(gain(d));
    expect(gain(d)).toBeGreaterThan(0);
    expect(gain(c)).toBeLessThan(0);
    expect(topHelp(cinHelpsOf(s, s.qi))?.kind).toBe('lie');
  });
  it('休憩のお礼・文句の文は全部の種類・全員ぶんある', () => {
    for (const k of Object.keys(CIN_HELP)) for (const id of POOL_IDS) {
      const text = tn(`cin.thx.${k}`, id, { text: 'たいやき', lane: '赤' });
      expect(text, `${k} ${id}`).not.toMatch(/\{\w+\}|^cin\./);
      expect((en as Record<string, string>)[`cin.thx.${k}`]).toBeTruthy();
    }
  });
});

describe('最初の案が出るまでのつぶやき', () => {
  it('お題の広さから始まり、言葉は強い人ほどヒントに合う。文は全部あり、差し込み漏れがない', () => {
    let hmm = 0;
    let fitStrong = 0;
    let strongWords = 0;
    for (let seed = 1; seed <= 8; seed++) for (let lane = 0; lane < 3; lane++) {
      const { s } = start(seed);
      const tm = s.teams.find((x) => x.members.includes('hero'))!;
      const npcs = tm.members.filter((m) => m !== 'hero');
      const v = cinView(s, npcs[0], lane);
      const n = [...v.mask].filter((c) => c !== ' ').length;
      const hints = v.hints.filter((x): x is string => !!x);
      const used: string[] = [];
      const kinds: string[] = [];
      const sp = [{ id: npcs[0], sharp: 0.2 }, { id: npcs[1], sharp: 0.55 }, { id: npcs[2], sharp: 0.9 }];
      for (let i = 0; i < MURMUR_MAX + 2; i++) {
        const lines = murmur({ n, hints, cands: v.cands0, stage: 1, topic: v.topic, fresh: 'lane', used, kinds, heroHere: true }, sp, i, `t${seed}:${lane}`);
        if (i >= MURMUR_MAX) { expect(lines).toEqual([]); continue; }
        if (i < 4) expect(lines.length, `${seed}:${lane}:${i}`).toBeGreaterThan(0);
        if (!lines.length) continue;
        if (i === 0 && v.topic) expect(lines[0].kind).toBe('scope');
        for (const l of lines) {
          kinds.push(l.kind);
          expect((ja as Record<string, string>)[l.key], l.key).toBeTruthy();
          expect((en as Record<string, string>)[l.key.replace(/\.\d+$/, '.0')] ?? (en as Record<string, string>)[l.key], l.key).toBeTruthy();
          const text = tn(l.key, l.who, l.vars);
          expect(text, `${l.key} ${text}`).not.toMatch(/\{\w+\}/);
          if (l.kind === 'hmm') {
            hmm++;
            const c = v.cands0.find((x) => x.t === l.vars.x)!;
            // 「ん〜〇〇かなあ」は今のヒントと文字数に合う言葉（外れは hmmNo・len で言い分ける）
            expect(hints.every((h) => clueFits(c.t, c.tags, h)) && [...c.t].length === n).toBe(true);
            if (l.who === npcs[2]) { strongWords++; fitStrong++; }
          }
        }
        // 同じ種類が続かない（返しの行を除く）
        const main = lines[0].kind;
        expect(['askRe', 'scopeRe', 'soonRe'].includes(main)).toBe(false);
      }
      // 同じ言葉を二度言わない
      expect(new Set(used).size).toBe(used.length);
    }
    expect(hmm).toBeGreaterThan(10);
    expect(fitStrong).toBe(strongWords);
  });
});
