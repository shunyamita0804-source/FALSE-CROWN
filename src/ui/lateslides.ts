/** 図つきのスライドがまだ無い競技の説明：題の札 → ルールの文を 1 枚ずつ（DAY9〜決勝の仮の説明） */
import type { MatchEngine } from '../matches/types';
import { big, card, col, titleCard } from './slidekit';
import type { VoicedGuide } from './voicetut';

export function rulesAsSlides(e: MatchEngine, en: string): VoicedGuide {
  const n = e.rules.length;
  return {
    name: e.name, plainHead: true,
    steps: [
      { id: 'title', title: e.name, text: e.summary, build: () => ({ el: titleCard(e.name, en, undefined, e.id) }) },
      ...e.rules.map((text, i) => ({ id: `rule${i}`, title: e.name, text, build: () => ({ el: col('', big(String(i + 1), `/ ${n}`), card('gold', 'rule', text)) }) })),
    ],
  };
}
