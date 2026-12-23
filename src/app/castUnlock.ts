/**
 * 初回ロックの参加者の解放を端末の記録に残す（表と判定は core/castUnlock.ts、2026-12-16 本人決定）。
 * 条件を満たした時点で Meta.castUnlocked に足して保存する（脱落しても・クリアしなくても残る）。
 * ロックを見せている時（製品版・開発版の「製品版の鍵：見る」）だけ、加わったことをお知らせで伝える（誰がどの条件かは書かない）
 */
import { G } from './game';
import { castLocksOn } from './entitlement';
import { lockedCast, lockedSecond, secondUnlocksBy, unlocksBy, type CastUnlockCond } from '../core/castUnlock';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { saveMeta } from '../save/save';
import { t } from '../i18n/i18n';
import { toast } from '../ui/dom';
import { Sound } from '../audio/audio';

/** 今の抽選・選択で外す人（ロックを見せていない時は、1 周目の人は誰も外さない。2 周目の人は優勝するまでいつも外す） */
export function castLockedNow(): NpcId[] {
  return [...(castLocksOn() ? lockedCast(G.meta.castUnlocked) : []), ...lockedSecond(G.meta.castUnlocked)];
}

/**
 * 優勝の記録から 2 周目の人を解放する（結末の記録の後と、起動した時に呼ぶ。前の版で優勝していた人もここで届く）。
 * 解放した人は次の抽選で必ず出る（Meta.castDue。takeCastDue で使ったら消す）
 */
export function syncSecondCast(): NpcId[] {
  const got = secondUnlocksBy(G.meta.wins, G.meta.castUnlocked);
  if (!got.length) return got;
  G.meta.castUnlocked = [...(G.meta.castUnlocked ?? []), ...got];
  G.meta.castDue = [...new Set([...(G.meta.castDue ?? []), ...got])];
  saveMeta(G.meta);
  Sound.se('notice', { volume: 0.7 });
  for (const id of got) toast(t('castUnlock.toast', { name: NPC_BY_ID[id].short }), 'good', 5200);
  return got;
}

/** 次の抽選に必ず入れる人。新しい大会を始める時に 1 回だけ使う（自分で参加者を選んだ大会では使わず、残しておく） */
export function takeCastDue(): string[] {
  const due = G.meta.castDue ?? [];
  if (due.length) { G.meta.castDue = []; saveMeta(G.meta); }
  return due;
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
