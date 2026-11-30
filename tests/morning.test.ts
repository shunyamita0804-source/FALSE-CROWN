import { describe, expect, it } from 'vitest';
import { MORNING, alarmChoices, asleep, greetLine, knockWake, wakeAt } from '../src/core/morning';
import { CLOCK, clockMinutes, morningLeft } from '../src/core/clock';
import { startMorning } from '../src/core/tournament';
import { NPC_IDS } from '../src/data/characters';
import { freshState } from './helpers';

describe('朝（アラーム・起きる時刻・ノック・あいさつ）', () => {
  it('アラームは 6:00 から 30 分ごと。監獄棟は 7:00 から', () => {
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
