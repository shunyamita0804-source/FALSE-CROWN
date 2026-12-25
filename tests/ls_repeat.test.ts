import { describe, expect, it } from 'vitest';
import { POOL_IDS } from '../src/data/characters';
import { tn } from '../src/npc/speech';
import { LS_REPEAT_GAP, lsFresh, lsKeys, lsStale, lsTold } from '../src/ui/games/lssay';

type Told = { stage: number; told?: Record<string, number> };
const ids = POOL_IDS;

describe('サバイバル：同じ人が同じ文を続けて言わない', () => {
  it('寝る誘いは、当てはまる札が無い夜が続いても、同じ文が2晩続かない', () => {
    for (const id of ids) {
      const s: Told = { stage: 1 };
      let last = '';
      for (; s.stage <= 10; s.stage++) {
        const keys = lsKeys('bed.ask', false, 'reason');
        const key = lsFresh(s, id, keys) ?? lsStale(s, id, keys);
        lsTold(s, id, key);
        const text = tn(`ls.say.${key}`, id, { name: 'アレックス' });
        expect(text, `${id} ${s.stage}`).not.toBe(last);
        last = text;
      }
    }
  });
  it('当てはまる強い札を先に使い、言った後は次の言い方へ移る', () => {
    const s: Told = { stage: 3 };
    const keys = lsKeys('bed.ask', 'lover', 'few', 'reason');
    expect(keys).toEqual(['bed.ask.lover', 'bed.ask.few', 'bed.ask.reason', 'bed.ask']);
    const got = keys.map(() => { const k = lsFresh(s, 'npc_06_kiryu', keys)!; lsTold(s, 'npc_06_kiryu', k); s.stage++; return k; });
    expect(got).toEqual(keys);
  });
  it('お礼は、言い切ったら間が空くまで言わない（ほかの話になる）', () => {
    const s: Told = { stage: 2 };
    const id = 'npc_06_kiryu';
    const keys = lsKeys('ev.end.thanks');
    expect(lsFresh(s, id, keys)).toBe('ev.end.thanks');
    lsTold(s, id, 'ev.end.thanks');
    for (let i = 1; i < LS_REPEAT_GAP; i++) { s.stage++; expect(lsFresh(s, id, keys)).toBeNull(); }
    s.stage++;
    expect(lsFresh(s, id, keys)).toBe('ev.end.thanks');
    // ほかの人には関係しない
    expect(lsFresh({ ...s, stage: 3 }, 'npc_16_yulia', keys)).toBe('ev.end.thanks');
  });
});

describe('前にも一緒に寝た人の誘い', () => {
  it('22人とも自分の言葉で持ち、ほかの誘い方と同じ文にならない', () => {
    const texts = ids.map((id) => tn('ls.say.bed.ask.again', id, { name: 'アレックス' }));
    expect(new Set(texts).size).toBe(ids.length);
    ids.forEach((id, i) => expect(texts[i], id).toMatch(/今夜も/));
  });
});
