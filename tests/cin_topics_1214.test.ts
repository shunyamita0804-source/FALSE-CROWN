/**
 * クラウン・インサイトのお題を増やした件（2026-12-14 本人「友達から同じ問題が結構出ると言われた。文字のお題とカテゴリを増やして」）。
 * お題の数・形と、前の遊びで出たお題を後回しにする選び方（matches/cin.ts の pickTopics・nextCinPast）。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import '../src/core/runner';
import BANK from '../src/data/cin_questions.json';
import BANK_EN from '../src/data/cin_questions_en.json';
import { loadLang } from '../src/i18n/i18n';
import { cinQuestion, clueFits, nextCinPast, pickTopics, type CinTopic } from '../src/matches/cin';
import { Rng } from '../src/core/rng';

const topics = (BANK as unknown as { topics: { ja: CinTopic[] } }).topics.ja;

describe('インサイトのお題（12-14 追加）', () => {
  it('お題は 50 以上、どれも 4・6・8 文字の答え 3 つ', () => {
    expect(topics.length).toBeGreaterThanOrEqual(50);
    for (const tp of topics) {
      expect(tp.qs.length).toBe(3);
      tp.qs.forEach((id, i) => expect(cinQuestion('ja', id).answer.length, `${tp.name} ${id}`).toBe([4, 6, 8][i]));
    }
  });

  it('同じ答えは 2 回出てこない・お題の名前も重ならない', () => {
    const ans = topics.flatMap((tp) => tp.qs.map((id) => cinQuestion('ja', id).answer));
    expect(new Set(ans).size).toBe(ans.length);
    expect(new Set(topics.map((x) => x.name)).size).toBe(topics.length);
  });

  it('シルエット（画像の問題）は増やしていない（2 つのお題だけ）', () => {
    expect(topics.filter((tp) => tp.qs.some((id) => id.startsWith('sil_'))).length).toBeLessThanOrEqual(2);
  });

  it('どの問題も、3 ラウンド × 3 チームのヒントがそろい、候補に答えが入っている', () => {
    for (const tp of topics) for (const id of tp.qs) {
      const q = cinQuestion('ja', id);
      expect(q.clues?.length).toBe(3);
      for (const st of q.clues ?? []) expect(st.length).toBe(3);
      expect(q.cands.some((c) => c.t === q.answer)).toBe(true);
      expect(q.cands.length, `${id} の候補`).toBeGreaterThanOrEqual(4);
      // ヒントにお題の名前そのものを使わない（お題は全員に見えているので何も絞れない、12-11 の「虫」の件）
      // （シルエットの 1 ラウンド目の分類は全チーム同じで、絵が本題なので除く）
      if (q.genre !== 'silhouette') for (const st of q.clues ?? []) for (const c of st) expect(c.h, `${tp.name} ${id}`).not.toBe(tp.name);
    }
  });

  it('前の遊びで出たお題は後回し：全部配り切るまで同じお題は出ない', () => {
    let past: string[] = [];
    const seen: string[] = [];
    const plays = Math.floor(topics.length / 3);
    for (let g = 0; g < plays; g++) {
      const pick = pickTopics('ja', Rng.from(`play${g}`), 3, past).map((x) => x.id);
      expect(pick.length).toBe(3);
      for (const id of pick) expect(seen).not.toContain(id);
      seen.push(...pick);
      past = nextCinPast(past, pick);
    }
    // 一回りしたら、いちばん前に出たお題から戻ってくる
    const again = pickTopics('ja', Rng.from('again'), 3, past).map((x) => x.id);
    const left = topics.map((x) => x.id).filter((id) => !seen.includes(id));
    for (const id of again) expect(left.includes(id) || seen.slice(0, 3 + left.length).includes(id)).toBe(true);
  });

  it('記録が無い時は今まで通りの抽選（お題どうしで重ならない）', () => {
    const pick = pickTopics('ja', Rng.from(1), 3);
    expect(new Set(pick.map((x) => x.id)).size).toBe(3);
  });

  it('記録はお題の数までしか伸びない', () => {
    let past: string[] = [];
    for (let g = 0; g < 60; g++) past = nextCinPast(past, pickTopics('ja', Rng.from(g), 3, past).map((x) => x.id));
    expect(past.length).toBeLessThanOrEqual(topics.length);
  });
});

/** 英語の問題（2026-12-25。訳ではなく英単語から作り直した。scripts/cin_topics_en.txt・gen-cin-en.py） */
describe('インサイトの英語のお題', () => {
  const en = BANK_EN.topics as CinTopic[];
  beforeAll(async () => { await loadLang('en'); });
  it('お題は 40 以上、4・6・8 文字の答え 3 つで、同じ答えは無い', () => {
    expect(en.length).toBeGreaterThanOrEqual(40);
    for (const tp of en) expect(tp.qs.map((id) => cinQuestion('en', id).answer.length), tp.name).toEqual([4, 6, 8]);
    const ans = en.flatMap((tp) => tp.qs.map((id) => cinQuestion('en', id).answer));
    expect(new Set(ans).size).toBe(ans.length);
  });
  it('ヒントは 3 ラウンド × 3 チームで全部ちがい、どれも答えに当てはまる。日本語は残っていない', () => {
    for (const tp of en) for (const id of tp.qs) {
      const q = cinQuestion('en', id), a = q.cands.find((c) => c.t === q.answer)!;
      const hs = (q.clues ?? []).flat().map((c) => c.h);
      expect(new Set(hs).size, id).toBe(9);
      for (const h of hs) expect(clueFits(a.t, a.tags, h), `${id} ${h}`).toBe(true);
      expect(JSON.stringify([q.answer, q.aliases, hs, q.cands]), id).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
    }
  });
});
