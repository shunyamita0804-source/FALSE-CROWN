/**
 * 文と実際のつじつまの点検：DAY7 トラップ・ボックス。
 * 自動対戦の発言の記録を、その時の札・役・名乗りと照らす。申告・回答・名乗りの嘘はわざと（競技の決まり）なので見ない。
 */
import { describe, expect, it } from 'vitest';
import { NPC_IDS, type CharId } from '../src/data/characters';
import { type TbLine, type TbState } from '../src/matches/tb';
import { tbAfterNote, tbNoteTo, tbReactLine } from '../src/matches/tb_key';
import { simulate } from './helpers';

const six: CharId[] = ['hero', ...NPC_IDS.slice(0, 5)];

describe('トラップ・ボックス：文と実際のつじつま', () => {
  it('開けた札・注意の理由・「私も」・結果の文が、記録と合う（30試合＝180ゲーム）', () => {
    let warns = 0, reacts = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = simulate('tb', seed, six).slot.state as TbState, at = `seed ${seed}`;
      for (const l of s.lines) {
        const before = s.lines.filter((x) => x.game === l.game && x.id < l.id);
        if (l.type === 'open') {
          const o = s.openings.find((x) => x.game === l.game && x.round === l.round && x.owner === l.to && x.index === l.index)!;
          expect([o.kind, o.opener], at).toEqual([l.kind, l.who]);
        }
        // 「〇〇は妨害者だと名乗った。残りの人で回そう」は、名乗りがあった時だけ
        if (l.type === 'call' && l.call === 'warn' && l.why === 'side') { warns++; expect(before.filter((x) => x.type === 'declare' && x.who === l.to).at(-1)?.side, at).toBe('saboteur'); }
        // 「私も妨害者」は、妨害者だと名乗った人への返事の時だけ
        if (l.type === 'declare' && tbReactLine(l, s.lines).react !== undefined && l.side === 'saboteur') { reacts++; expect(s.lines[l.react!].side, at).toBe('saboteur'); }
      }
      for (const r of s.results) {
        const os = s.openings.filter((o) => o.game === r.game), gems = os.filter((o) => o.kind === 'gem').length;
        if (r.why === 'bomb') expect([os.at(-1)!.kind, r.winner], at).toEqual(['bomb', 'saboteur']);
        if (r.why === 'gems') expect([gems, r.winner], at).toEqual([six.length, 'explorer']);
        if (r.why === 'time') { expect(gems, at).toBeLessThan(six.length); expect(r.winner).toBe('saboteur'); }
      }
    }
    expect(warns).toBeGreaterThan(0);
    expect(reacts).toBeGreaterThan(0);
  }, 60000);
  it('「探索者だ」への返事で妨害者だと名乗る時は「私も」と言わない', () => {
    const line = (id: number, who: CharId, side: 'explorer' | 'saboteur', react?: number) => ({ id, game: 0, round: 0, who, type: 'declare', side, ...(react === undefined ? {} : { react }) }) as TbLine;
    const ex = line(0, 'npc_18_lance', 'explorer'), sab = line(1, 'npc_18_lance', 'saboteur');
    expect(tbReactLine(line(2, 'hero', 'saboteur', 0), [ex, sab]).react).toBeUndefined();
    expect(tbReactLine(line(2, 'hero', 'saboteur', 1), [ex, sab]).react).toBe(1);
  });
  it('「自分の箱は開けないのか」は、鍵を受け取った人ではなく、箱を選んだ人へ言う', () => {
    expect(tbNoteTo('missed', 'hero', 'npc_18_lance')).toBe('hero');
    for (const n of ['doubt', 'known', 'trust'] as const) expect(tbNoteTo(n, 'hero', 'npc_18_lance')).toBe('npc_18_lance');
  });
  it('信じていたとも疑っていたとも言えない人は、試合の後に「信じていた」「やっぱり」と言わない', () => {
    const say = (b: number) => tbAfterNote([{ id: 'npc_18_lance', suspicion: { npc_15_helena: b } }], ['npc_15_helena'])?.kind ?? null;
    expect([0.1, 0.4, 0.7].map(say)).toEqual(['fooled', null, 'knew']);
  });
});
