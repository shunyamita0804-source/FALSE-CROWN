import { describe, expect, it } from 'vitest';
import { MORNING, alarmChoices, asleep, chatLine, chatPool, morningOf, greetLine, knockWake, wakeAt } from '../src/core/morning';
import { CLOCK, clockMinutes, morningLeft } from '../src/core/clock';
import { startMorning } from '../src/core/tournament';
import { NPC_IDS } from '../src/data/characters';
import { freshState } from './helpers';

describe('朝（アラーム・起きる時刻・ノック・あいさつ）', () => {
  it('アラームは 6:00 から 30 分ごと。奈落棟は 7:00 から', () => {
    expect(alarmChoices(false)[0]).toBe(360);
    expect(alarmChoices(false).every((m, i, a) => i === 0 || m - a[i - 1] === 30)).toBe(true);
    expect(alarmChoices(true)[0]).toBe(420);
  });

  it('6:00 に起きると、朝の時計は 6:00 から始まる', () => {
    const s = freshState(1);
    s.phase = 'morning';
    s.phaseLeft = morningLeft(360);
    expect(clockMinutes(s)).toBe(360);
    s.phaseLeft = morningLeft();
    expect(clockMinutes(s)).toBe(CLOCK.wake);
  });

  it('NPC の起きる時刻は人ごとにばらける。起きる前は眠っていて、起きたら眠らない', () => {
    const s = freshState(4);
    s.day = 3;
    s.phase = 'morning';
    startMorning(s);
    const times = NPC_IDS.map((n) => wakeAt(s, n));
    expect(new Set(times).size).toBeGreaterThan(4);
    s.phaseLeft = morningLeft(360);
    expect(NPC_IDS.filter((n) => asleep(s, n)).length).toBeGreaterThan(8);
    s.phaseLeft = morningLeft(9 * 60);
    expect(NPC_IDS.filter((n) => asleep(s, n)).length).toBe(0);
    // 1 日目は全員 7:00
    s.day = 1;
    expect(wakeAt(s, 'npc_06_kiryu')).toBe(420);
  });

  it('眠りの浅い人はノックで起きる。深い人は起きないことが多い', () => {
    const s = freshState(5);
    s.day = 4;
    s.phase = 'morning';
    startMorning(s);
    s.phaseLeft = morningLeft(360);
    expect(knockWake(s, 'npc_12_kuze')).toBe(true);
    expect(asleep(s, 'npc_12_kuze')).toBe(false);
    let deep = 0;
    for (let d = 2; d < 30; d++) { s.day = d; if (!knockWake(s, 'npc_06_kiryu')) deep++; }
    expect(deep).toBeGreaterThan(10);
  });

  it('朝のあいさつは朝食が終わるまで、1 人 1 日 1 回', () => {
    const s = freshState(6);
    s.day = 2;
    s.phase = 'morning';
    s.phaseLeft = morningLeft(450);
    expect(greetLine(s, 'npc_03_kurose')).toBeTruthy();
    expect(greetLine(s, 'npc_03_kurose')).toBeNull();
    s.phaseLeft = morningLeft(MORNING.until + 10);
    expect(greetLine(s, 'npc_07_tachibana')).toBeNull();
  });
});

describe('朝の頭の上の独り言（2026-12-22 本人「セリフがおかしい」＝話題の名前だけが出ていた）', () => {
  const day3 = (seed = 1) => { const s = freshState(seed); s.day = 3; s.phase = 'morning'; s.phaseLeft = morningLeft(450); return s; };
  it('全員に、いつでも言える文が 3 つと、場面ごとの文がある。話題の名前だけ（助詞も文末も無い語）にしない', () => {
    for (const id of NPC_IDS) {
      const c = morningOf(id)!.chat;
      expect(c.any.length, id).toBeGreaterThanOrEqual(3);
      for (const k of ['food', 'prison', 'top', 'gone', 'gossip'] as const) expect(c[k].length, `${id} ${k}`).toBeGreaterThan(0);
      for (const x of Object.values(c).flat()) {
        expect(x.length, `${id} ${x}`).toBeGreaterThanOrEqual(5);
        expect(x.length, `${id} ${x}`).toBeLessThanOrEqual(20);
        expect(['前髪', 'ゆうべの噂', '朝ごはん', '筋トレ', '地元', '朝飯', '夜更かし', '推しの配信', 'お弁当', 'まつげ', '肌荒れ']).not.toContain(x);
      }
    }
  });
  it('当てはまらない話はしない：奈落棟・前の日の上位・脱落・夜の出来事・食べた後の朝食', () => {
    const s = day3();
    const id = NPC_IDS.find((n) => s.actors[n]?.alive)!;
    const c = morningOf(id)!.chat;
    s.actors[id].house = 'living';
    expect(chatPool(s, id)).toEqual([...c.any, ...c.food]);
    s.flags[`ate:3:breakfast:${id}`] = true;
    expect(chatPool(s, id)).toEqual(c.any);
    s.actors[id].house = 'prison';
    expect(chatPool(s, id)).toEqual([...c.any, ...c.prison]);
    s.flags['arrow:prison'] = 2;
    expect(chatPool(s, id)).toEqual([...c.any, ...c.prison, ...c.gossip]);
  });
  it('同じ朝に、候補を使い切るまで同じ文をくり返さない', () => {
    const s = day3(2);
    const id = NPC_IDS.find((n) => s.actors[n]?.alive)!;
    const n = chatPool(s, id).length;
    expect(new Set(Array.from({ length: n }, (_, i) => chatLine(s, id, i))).size).toBe(n);
  });
});
