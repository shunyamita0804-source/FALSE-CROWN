/**
 * 初回ロックの参加者の解放を端末の記録に残す（表と判定は core/castUnlock.ts、2026-12-16 本人決定）。
 * 条件を満たした時点で Meta.castUnlocked に足して保存する（脱落しても・クリアしなくても残る）。
 * ロックを見せている時（製品版・開発版の「製品版の鍵：見る」）だけ、加わったことをお知らせで伝える（誰がどの条件かは書かない）
 */
import { G } from './game';
import { castLocksOn } from './entitlement';
import { lockedCast, unlocksBy, type CastUnlockCond } from '../core/castUnlock';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { saveMeta } from '../save/save';
import { t } from '../i18n/i18n';
import { toast } from '../ui/dom';
import { Sound } from '../audio/audio';

/** 今の抽選・選択で外す人（ロックを見せていない時は誰も外さない） */
export function castLockedNow(): NpcId[] {
  return castLocksOn() ? lockedCast(G.meta.castUnlocked) : [];
}

/** その人がまだロック中か（図鑑・参加者を選ぶ画面の黒いシルエット） */
export const isCastLocked = (id: string): boolean => castLockedNow().includes(id as NpcId);

/** きっかけを満たした。新しく解放した人を返す（いなければ空） */
export function unlockCastBy(cond: CastUnlockCond): NpcId[] {
  const got = unlocksBy(cond, G.meta.castUnlocked);
  if (!got.length) return got;
  const shown = castLocksOn();
  G.meta.castUnlocked = [...(G.meta.castUnlocked ?? []), ...got];
  saveMeta(G.meta);
  if (shown) {
    Sound.se('notice', { volume: 0.7 });
    for (const id of got) toast(t('castUnlock.toast', { name: NPC_BY_ID[id].short }), 'good', 5200);
  }
  return got;
}
