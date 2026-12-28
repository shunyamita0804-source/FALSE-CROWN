/**
 * NPC が主人公に贈り物を渡す場面（2026-12-28 本人。決まりは core/npcGift.ts、台詞は data/npc_gift.json）。
 * 渡す言葉 → 受け取った時の一文 → お知らせ。生活の時間の会話の始めだけ（ui/talk.ts の talkTo）
 */
import { G } from './game';
import type { NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { shortName } from '../core/state';
import { clockMinutes } from '../core/clock';
import { lateReserved } from '../core/lateNights';
import { fillItem, itemName } from '../core/life';
import { feelOf, giftForHero, heroGiftLines, takeHeroGift } from '../core/npcGift';
import { toast } from '../ui/dom';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { fillLine } from './life';

/** 渡す品があれば渡して true。無ければ false（いつもの会話へ） */
export async function playNpcGift(npc: NpcId): Promise<boolean> {
  const s = G.state;
  if (!s) return false;
  const g = giftForHero(s, npc);
  const L = heroGiftLines(npc);
  if (!g || !L || lateReserved(s, clockMinutes(s))) return false;
  const [text, expr] = L[g.why];
  await G.ui.playStory([
    { speaker: npc, text: fillLine(fillItem(lineText(text), g.item, true)), expr },
    { speaker: 'narrator', text: fillLine(L[feelOf(g.item)]) },
  ]);
  if (G.state !== s) return true;
  takeHeroGift(s, npc);
  Sound.se('confirm');
  toast(t('gift.gotToast', { name: shortName(s, npc), item: itemName(g.item) }), 'good', 3200);
  // 初めて受け取った時だけ、持ち物が増えない事を知らせる
  if (!s.flags.giftNoBag) { s.flags.giftNoBag = true; toast(t('gift.noBag'), 'info', 3600); }
  G.save();
  return true;
}
