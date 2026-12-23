/** DAY11 決勝の説明のスライド。【仮】ルールの文を 1 枚ずつ出すだけ。図つきのスライドができたら丸ごと差し替える（手本 ui/wpvoiced.ts） */
import { MATCHES } from '../matches/registry';
import { rulesAsSlides } from './lateslides';
import type { VoicedGuide } from './voicetut';

export const finVoiced = (): VoicedGuide => rulesAsSlides(MATCHES.fin, "FINAL MATCH");
