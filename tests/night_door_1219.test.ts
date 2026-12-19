/**
 * 消灯後の夜の訪問：扉の前のやり取り（pre の先頭 door 行）は廊下で、残りは部屋に入ってから流れる（app/life.ts nightKnock）。
 * 2026-12-19 本人の通しプレイ「個室の出来事の台詞の途中で『いいよ、入って』が出てきた」：ユリアの夜の話で「いいよ、入って。」が
 * 部屋に入った後の側に入っていた。招き入れる言葉は、必ず扉の前の側に置く
 */
import { describe, expect, it } from 'vitest';
import life from '../src/data/life.json';

type Line = { s: string; t: string };
type Story = { id: string; door?: number; pre: Line[] };

function stories(o: unknown, out: Story[] = []): Story[] {
  if (Array.isArray(o)) o.forEach((x) => stories(x, out));
  else if (o && typeof o === 'object') {
    const r = o as Record<string, unknown>;
    if (typeof r.id === 'string' && Array.isArray(r.pre) && r.id.startsWith('night_')) out.push(r as unknown as Story);
    Object.values(r).forEach((x) => stories(x, out));
  }
  return out;
}

const INVITE = /入って|入れよ|入れ。|入る？|入ります？|お入り|どうぞ。ちょうど/;
const DOOR_OPENS = /扉を開け|扉が(細く|勢いよく|少し)?開|ノックすると/;

describe('夜の訪問の扉の前と部屋の中の区切り（2026-12-19）', () => {
  const all = stories(life);
  it('夜の話がある', () => expect(all.length).toBeGreaterThan(40));
  for (const st of all) {
    it(st.id, () => {
      const door = Math.min(st.door ?? 0, st.pre.length);
      const inside = st.pre.slice(door);
      // 部屋に入った後で、招き入れる言葉・扉が開く描写が出ない
      for (const l of inside) {
        if (l.s !== 'narrator') expect(INVITE.test(l.t), `${st.id}「${l.t}」`).toBe(false);
        else expect(DOOR_OPENS.test(l.t), `${st.id}「${l.t}」`).toBe(false);
      }
    });
  }
});
