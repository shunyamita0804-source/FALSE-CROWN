/** クラウン・ホールデム（pk）の練習 2 回の筋書き：配る札・NPC の手・案内の順番。画面は ui/games/pkpractice.ts */
import type { CharId } from '../data/characters';
import { Rng } from '../core/rng';
import { PK, openAsk, type PkMove, type PkState, type PkView } from './pk';
import { RANK_TEXT, SUIT_TEXT, type PkCard } from './pk_cards';

const card = (x: string): PkCard => RANK_TEXT.indexOf(x.slice(0, -1)) * 4 + SUIT_TEXT.indexOf(x.slice(-1));
const cards = (s: string) => s.split(' ').map(card);
/** 席は 0 主人公・1 左・2 奥・3 右。親は主人公なので、左 → 奥 → 右 → 主人公の順に動く（左と奥が先にチップを出す） */
interface Lesson { hands: string[]; board: string; npc(s: PkState, seat: number): PkMove; guide(v: PkView): { key: string; allow: string } | null }
const act = (a: 'fold' | 'check' | 'call', tell?: 'uneasy' | 'calm'): PkMove => (a === 'call' ? { t: 'act', a, tell } : { t: 'act', a });
const say = (k: string, allow: string) => ({ key: `pks.tut.${k}`, allow });

export const PK_LESSONS: Lesson[] = [
  {
    hands: ['K♠ 9♥', '8♣ 5♦', 'Q♠ 6♦', 'J♣ 3♠'], board: 'K♦ 7♣ 4♠ 2♥ 10♣',
    npc: (s, seat) => { const need = s.toMatch > s.bet[s.players[seat]]; return !need ? act('check') : s.street === 0 ? act('call', 'calm') : seat === 2 ? act('call', 'uneasy') : act('fold'); },
    guide: (v) => (v.street === 0 ? say('call', 'call') : v.street === 1 ? say('check', 'check') : v.street === 2 ? say('bet', 'raise') : say('last', 'check')),
  },
  {
    hands: ['8♠ 3♦', '9♣ 7♦', 'J♠ 4♣', '10♦ 2♠'], board: 'A♣ Q♦ 6♥ 5♠ K♥',
    npc: (s, seat) => {
      const need = s.toMatch > s.bet[s.players[seat]];
      if (openAsk(s)) return { t: 'reply', tell: 'uneasy' };
      if (s.street === 1 && seat === 1 && !s.raisers.length) return { t: 'act', a: 'raise', to: 8, tell: 'uneasy' };
      return !need ? act('check') : s.street === 0 ? act('call', 'calm') : act('fold');
    },
    guide: (v) => (v.street === 0 ? say('call2', 'call') : v.toMatch === 0 ? say('check', 'check') : v.raisers.includes(v.me!) ? null : (v.asks ?? []).length ? say('bluff', 'raise') : say('ask', 'ask')),
  },
];

/** 練習の 1 回分の始まりの状態。席の並び（players）は [主人公, 左, 奥, 右] */
export function pkLessonState(players: CharId[], lesson: Lesson): PkState {
  const s = PK.init(players, Rng.from(9), {});
  s.players = [...players]; s.button = players[3];
  for (const p of players) PK.submit(s, p, { t: 'exchange', n: 0 });
  // 山は後ろから配る：左・奥・右・主人公の順に 2 枚ずつ、その後に場の 5 枚
  const order = [1, 2, 3, 0], used = [...order.flatMap((i) => cards(lesson.hands[i])), ...cards(lesson.board)];
  s.rig = [...Array.from({ length: 52 }, (_, c) => c).filter((c) => !used.includes(c)), ...used.reverse()];
  s.live = true;
  for (const p of players) PK.submit(s, p, { t: 'ready' });
  return s;
}
