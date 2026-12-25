/**
 * 主人公の職業（core/heroJob.ts、2026-12-04 本人）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { FAME_START, HERO_JOBS, JOB_AFF, applyJobStart, heroFame, heroFameLevel, jobAffinity, jobArtId, jobsFor } from '../src/core/heroJob';
import { friendOf, respectOf } from '../src/core/friendship';
import { NPC_IDS } from '../src/data/characters';
import { rel } from '../src/core/state';

describe('主人公の職業', () => {
  it('はじめは 3 つ（フリーターが一番左、2026-12-17 本人）。一度遊ぶと 2 周目の 3 つ、特別な職業 4 つが増える。格上げは元の職業を持つ', () => {
    expect(jobsFor({ second: false, special: false }).map((j) => j.id)).toEqual(['freeter', 'sales', 'student']);
    expect(jobsFor({ second: true, special: false }).map((j) => j.id)).toEqual(['freeter', 'sales', 'student', 'exec', 'elite', 'haijin']);
    expect(jobsFor({ second: true, special: true }).length).toBe(10);
    // オタク（参加者の NPC になる、12-17）・美容師・ニート・人気美容師・脱獄犯は選べないだけで、古いセーブのためにデータは残す
    for (const id of ['otaku', 'stylist', 'neet', 'stylist2', 'neet2']) expect(HERO_JOBS.find((x) => x.id === id)?.hidden, id).toBe(true);
    // 絵がまだ無いオタク・廃人は、ニートの絵を借りる（廃人は 12-25 本人が脱獄犯の絵から替えた）
    expect(jobArtId('otaku')).toBe('neet');
    expect(jobArtId('haijin')).toBe('neet');
    expect(jobArtId('sales')).toBe('sales');
    for (const j of HERO_JOBS.filter((x) => x.tier === 2)) expect(HERO_JOBS.some((b) => b.id === j.base && b.tier === 1), j.id).toBe(true);
  });

  it('有名度：はじめの職業 0、格上げ 1、特別 2。上乗せは特別な職業だけ、一度だけ', () => {
    const s = freshState(1);
    s.flags.heroJob = 'elite';
    // 好き嫌いの無い人で比べる（好き嫌いの分は下の別のテスト）
    const none = (job: string, x: string) => { const t = { ...s, flags: { ...s.flags, heroJob: job } }; return jobAffinity(t, x).v === 0; };
    const n = NPC_IDS.find((x) => s.actors[x]?.alive && none('elite', x) && none('artist', x))!;
    expect(heroFameLevel(s)).toBe(1);
    expect(heroFame(s)).toBe('known');
    const f0 = friendOf(s, n);
    applyJobStart(s);
    expect(friendOf(s, n)).toBe(f0);
    delete s.flags.jobStartDone;
    s.flags.heroJob = 'artist';
    expect(heroFame(s)).toBe('famous');
    const r0 = respectOf(s, n);
    applyJobStart(s);
    applyJobStart(s);
    expect(friendOf(s, n)).toBe(f0 + FAME_START.friend);
    expect(respectOf(s, n)).toBe(r0 + FAME_START.respect);
    expect(FAME_START.friend).toBe(10);
  });
});

describe('職業と NPC の好き嫌い（2026-12-04 本人OK）', () => {
  it('ニートはリチャードに嫌われ、ダニーに好かれる。友好度は 0 のまま、見えない好感に 段 × 3 が足される（2026-12-06）', () => {
    const s = freshState(1);
    s.flags.heroJob = 'neet';
    const R = 'npc_04_mido', D = 'npc_07_tachibana';
    expect(jobAffinity(s, R).v).toBe(-2);
    expect(jobAffinity(s, D).v).toBe(1);
    const r0 = rel(s, R, 'hero').like, d0 = rel(s, D, 'hero').like;
    applyJobStart(s);
    expect(friendOf(s, R)).toBe(0);
    expect(friendOf(s, D)).toBe(0);
    expect(rel(s, R, 'hero').like).toBe(r0 - 2 * JOB_AFF.friend);
    expect(rel(s, D, 'hero').like).toBe(d0 + JOB_AFF.friend);
  });

  it('主人公の性別で分かれる（ホストはロザリーに♥、キャバ嬢はリチャードに♥）。全部の職業に行があり、段は -2〜+2', () => {
    const s = freshState(1);
    s.flags.heroJob = 'host';
    s.hero.gender = 'm';
    expect(jobAffinity(s, 'npc_11_kisaragi')).toEqual({ v: 2, heart: true });
    expect(jobAffinity(s, 'npc_04_mido').v).toBe(0);
    s.hero.gender = 'f';
    expect(jobAffinity(s, 'npc_11_kisaragi').v).toBe(0);
    expect(jobAffinity(s, 'npc_04_mido')).toEqual({ v: 2, heart: true });
    for (const j of HERO_JOBS) {
      s.flags.heroJob = j.id;
      const vs = NPC_IDS.map((n) => jobAffinity(s, n).v);
      expect(vs.some((v) => v !== 0), j.id).toBe(true);
      expect(vs.every((v) => v >= -2 && v <= 2), j.id).toBe(true);
    }
  });
});

describe('主人公の性別で変わる職業名', () => {
  it('女性ならキャバ嬢・石油王の娘・女優。無い所は同じ', async () => {
    const { HERO_JOBS, jobText } = await import('../src/core/heroJob');
    const j = (id: string) => HERO_JOBS.find((x) => x.id === id)!;
    expect(jobText(j('host'), 'label', 'f')).toBe('伝説のキャバ嬢');
    expect(jobText(j('host'), 'label', 'm')).toBe('伝説のナンバーワンホスト');
    expect(jobText(j('oilheir'), 'label', 'f')).toBe('石油王の娘');
    expect(jobText(j('oilheir'), 'line', 'f')).toBe(jobText(j('oilheir'), 'line', 'm'));
    expect(jobText(j('actor'), 'short', 'f')).toBe('女優');
    expect(jobText(j('sales'), 'label', 'f')).toBe('会社員（営業）');
  });
});

describe('脱獄犯（2026-12-04 本人OK）', () => {
  it('奈落棟に落ちた最初の夜だけ独り言。続けて奈落棟にいる間は言わない。ほかの職業は言わない', async () => {
    const { prisonNightLine, HERO_JOBS } = await import('../src/core/heroJob');
    const s = freshState(2);
    s.flags.heroJob = 'neet2';
    s.actors.hero.house = 'prison';
    s.day = 2;
    expect(prisonNightLine(s)).toBe('……また、檻の中か。');
    s.day = 3;
    expect(prisonNightLine(s)).toBe(null);
    s.day = 5;
    expect(prisonNightLine(s)).not.toBe(null);
    s.flags.heroJob = 'sales';
    s.day = 8;
    expect(prisonNightLine(s)).toBe(null);
    expect(HERO_JOBS.find((j) => j.id === 'neet2')!.prisonLine).toBeTruthy();
  });
});

describe('職業で変わる反応（2026-12-04 本人OK）', () => {
  it('自己紹介：その場にいる人から 3 人まで、性別の合う物。脱獄犯はヴィクターの一言を足すだけ', async () => {
    const { jobIntroReactions } = await import('../src/core/heroJob');
    const s = freshState(3);
    s.hero.gender = 'f';
    s.flags.heroJob = 'host';
    const all = ['hero', ...NPC_IDS];
    const r = jobIntroReactions(s, all);
    expect(r.replace).toBe(true);
    expect(r.list.every((x) => !x.g || x.g === 'f')).toBe(true);
    expect(r.list.length).toBeGreaterThanOrEqual(2);
    expect(r.list.length).toBeLessThanOrEqual(3);
    s.flags.heroJob = 'neet2';
    const c = jobIntroReactions(s, all);
    expect(c.replace).toBe(false);
    expect(c.list.map((x) => x.by)).toEqual(['npc_08_dojima']);
    expect(jobIntroReactions(s, ['hero', 'npc_02_kanzaki']).list).toEqual([]);
  });

  it('初めて話した時の一言：自己紹介の後、1 人 1 回だけ。つながりのある人は専用、競技中は短い版、脱獄犯は無職として', async () => {
    const { jobFirstLine } = await import('../src/core/heroJob');
    const s = freshState(4);
    s.flags.heroJob = 'stylist';
    expect(jobFirstLine(s, 'npc_03_kurose', false)).toBe(null); // 自己紹介の前は出さない
    s.flags.introDone = true;
    expect(jobFirstLine(s, 'npc_03_kurose', false)!.text).toContain('前髪');
    expect(jobFirstLine(s, 'npc_03_kurose', false)).toBe(null);
    expect(jobFirstLine(s, 'npc_08_dojima', false)!.text).toContain('美容師');
    expect(jobFirstLine(s, 'npc_02_kanzaki', true)!.text).toContain('競技中');
    s.flags.heroJob = 'neet2';
    expect(jobFirstLine(s, 'npc_06_kiryu', false)!.text).toContain('ニート');
    s.flags.heroJob = 'actor';
    s.hero.gender = 'f';
    expect(jobFirstLine(s, 'npc_12_kuze', false)!.text).toContain('女優');
  });

  it('夜に訪ねてきた人の最初の一言：有名度のある職業だけ、その人と 1 回だけ。伏せている脱獄犯と、はじめの職業には無い', async () => {
    const { jobVisitLine } = await import('../src/core/heroJob');
    const s = freshState(4);
    s.flags.heroJob = 'oilheir';
    s.hero.gender = 'f';
    expect(jobVisitLine(s, 'npc_06_kiryu')).toContain('令嬢');
    expect(jobVisitLine(s, 'npc_06_kiryu')).toBe(null);
    for (const j of ['neet2', 'sales', 'student']) { s.flags.heroJob = j; expect(jobVisitLine(s, 'npc_04_mido'), j).toBe(null); }
    s.flags.heroJob = 'host';
    expect(jobVisitLine(s, 'npc_04_mido')).toContain('キャバ嬢');
  });

  it('鉢合わせの 1 回目の一言：特別な職業だけ、異性の全員分（男性の主人公→女性 5 人、女性の主人公→男性 7 人）', async () => {
    const { jobMishapLine } = await import('../src/core/heroJob');
    const { NPC_BY_ID } = await import('../src/data/characters');
    const s = freshState(4);
    const women = ['npc_09_asahina', 'npc_03_kurose', 'npc_05_shiraishi', 'npc_11_kisaragi', 'npc_15_helena'];
    const men = ['npc_02_kanzaki', 'npc_04_mido', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_12_kuze'];
    for (const id of [...women, ...men]) expect(NPC_BY_ID[id as 'npc_02_kanzaki'].gender).toBe(women.includes(id) ? 'f' : 'm');
    for (const j of ['artist', 'actor', 'host', 'oilheir']) {
      s.flags.heroJob = j;
      for (const id of [...women, ...men]) expect(jobMishapLine(s, id), `${j}:${id}`).toBeTruthy();
    }
    s.flags.heroJob = 'artist';
    expect(jobMishapLine(s, 'npc_03_kurose')).toContain(s.hero.name);
    for (const j of ['sales', 'exec', 'neet2']) { s.flags.heroJob = j; expect(jobMishapLine(s, 'npc_03_kurose'), j).toBe(null); }
  });
});
