/**
 * 仲の良い人・同盟の仲間が、自分からメダルを渡しに来る場面（2026-12-06 本人案。決まりは core/pieceShare.ts）。
 * 生活の時間に相手から話しかけてきた時（ちょっといい？）だけ。競技中・作戦時間は呼ばない（ui/talk.ts の talkTo）。
 */
import { G } from './game';
import { fillNames, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { shortName } from '../core/state';
import { shareLines, spontaneousShare, takeSpontaneous } from '../core/pieceShare';
import { toast } from '../ui/dom';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';

/** 渡しに来たら台詞を流して受け取り、true。来なければ false（いつもの雑談へ） */
export async function playSpontaneousShare(npc: NpcId): Promise<boolean> {
  const s = G.state;
  if (!s) return false;
  const L = shareLines(npc);
  const n = L ? spontaneousShare(s, npc) : 0;
  if (!L || !n) return false;
  const [text, expr] = L.give;
  await G.ui.playStory([{ speaker: npc, text: fillNames(lineText(text)).replace(/\{n\}/g, String(n)).replace(/\{you\}/g, shortName(s, 'hero')), expr }]);
  if (G.state !== s) return true;
  const got = takeSpontaneous(s, npc, n);
  if (got) { Sound.se('confirm'); toast(t('share.gotToast', { name: shortName(s, npc), n: got }), 'good', 2800); }
  G.save();
  return true;
}
