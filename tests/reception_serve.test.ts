import { describe, expect, it } from 'vitest';
import { placeIn } from '../src/world/sim';
import { HALL } from '../src/world/meeting';
import { RECEPTION, recState, reserveQueue, serveHeroNow, setDeskSession, QUEUE_TILES } from '../src/world/reception';
import type { NpcId } from '../src/data/characters';
import { freshState } from './helpers';

/** 本人の指摘 2026-12-02：受付に誰もいないのに「待機列の 1 番目でお待ちください」と言われた */
describe('受付：誰もいない時はすぐ受け付ける', () => {
  it('ホールから向かっている途中の人は、先に待っている人に数えない', () => {
    const s = freshState();
    setDeskSession(true);
    try {
      const npc = Object.keys(s.actors).find((id) => id !== 'hero') as NpcId;
      placeIn(s, npc, HALL);
      s.actors[npc].goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: s.simTime + 60_000 };
      expect(reserveQueue(s, npc)).toBe(0);
      placeIn(s, 'hero', RECEPTION, { x: 12, y: 7 });
      expect(serveHeroNow(s)).toBe(true);
      expect(recState(s).serving).toBe('hero');
    } finally { setDeskSession(false); }
  });
  it('受付室の中で先に並んでいる人がいれば、待つ', () => {
    const s = freshState();
    setDeskSession(true);
    try {
      const npc = Object.keys(s.actors).find((id) => id !== 'hero') as NpcId;
      placeIn(s, npc, RECEPTION, QUEUE_TILES[0]);
      s.actors[npc].goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: s.simTime + 60_000 };
      reserveQueue(s, npc);
      placeIn(s, 'hero', RECEPTION, { x: 12, y: 7 });
      expect(serveHeroNow(s)).toBe(false);
    } finally { setDeskSession(false); }
  });
});
