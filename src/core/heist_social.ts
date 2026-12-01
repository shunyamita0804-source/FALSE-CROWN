/**
 * クラウン・ハイスト（試作）の会話の後始末：台詞を選び、競技の中の出来事（約束を守った・破った、分配を守った・独占した、
 * 続けて囮を頼まれて断った）を関係に反映する。上がるのは同じ相手と同じ競技で 1 回だけ。下がる方は起きた分だけ。
 * 主人公も NPC も同じ決まり。分配は競技点（所持ピースや貸し借りとは別）。
 * 主人公が当事者の時は友好度も動く（守った：他の競技の約束と同じ kept を相手ごとに 1 回、破った：betrayal を起きた分）。
 */
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { HS_DEAL, HS_TALK, type HsState, type OfferKind, type Zone } from '../matches/hs';
import { noteCoop } from './aftermath';
import { addFriend, FRIEND } from './friendship';
import { adjustRel } from './state';
import type { GameState } from './types';

export const zoneName = (z: Zone | undefined) => (z ? t(`hs.zone.${z}`) : '');

/** 人物の台詞（いまは共通の台詞。人ごとの言い回しは正式化の時に） */
export function hsLine(key: string, vars: Record<string, string | number> = {}): string {
  return t(`hs.line.${key}`, vars);
}

/** 提案の文（言い出した人の台詞として） */
export function offerLine(kind: OfferKind, vars: { zone?: Zone; target?: string; share?: boolean; pay?: number; about?: string; seen?: 'carry' | 'empty' }): string {
  const key = kind === 'tellSeen' ? `q_tellSeen_${vars.seen ?? 'carry'}` : `q_${kind}`;
  const base = hsLine(key, { zone: zoneName(vars.zone), target: vars.target ?? '', about: vars.about ?? '' });
  return `${base}${vars.share ? hsLine('q_share') : ''}${vars.pay ? hsLine('q_pay', { n: vars.pay }) : ''}`;
}

/**
 * ハイストでの約束の結果を、主人公と話す NPC が覚える（後の生活の会話で一度だけ触れる。クラウン・ゲートの gatePromise と同じ作り）。
 * 重い方を残す：有料の約束を破った ＞ 破った ＞ 破られた ＞ 守った。
 */
function markHeist(state: GameState, npc: CharId, k: string): void {
  if (npc === 'hero') return;
  const weight = (x: string) => ({ paidBroke: 4, broke: 3, paidTheyBroke: 2, theyBroke: 1, kept: 0 } as Record<string, number>)[x] ?? -1;
  if (weight(k) >= weight(String(state.flags[`heistPromise:${npc}`] ?? ''))) state.flags[`heistPromise:${npc}`] = k;
}

/** 競技の出来事を関係へ反映する（何度呼んでも、同じ出来事は 1 回だけ） */
export function applyHeistSocial(state: GameState, s: HsState & { socialDone?: number; bonded?: string[] }): void {
  const from = s.socialDone ?? 0;
  const bonded = (s.bonded ??= []);
  const alive = (id: CharId) => !!state.actors[id];
  for (let i = from; i < s.events.length; i++) {
    const e = s.events[i];
    if (!alive(e.a) || !alive(e.b)) continue;
    const once = (k: string) => { if (bonded.includes(k)) return false; bonded.push(k); return true; };
    switch (e.kind) {
      case 'kept':
        // b（頼んだ側）が、a（守った側）を少し信じる。ピースを受け取った約束を守ると、もう少し上がる
        if (once(`kept|${e.b}|${e.a}`)) { adjustRel(state, e.b, e.a, { trust: e.paid ? 4 : 2, like: 1 }); addFriend(state, e.a, e.b, e.paid ? HS_DEAL.friendPaidKept : FRIEND.gain.kept, `hs:kept:${state.day}:${e.a}:${e.b}`); }
        if (e.a === 'hero') markHeist(state, e.b, 'kept');
        else if (e.b === 'hero') markHeist(state, e.a, 'kept');
        // 競技の後の生活につなげる記録（守り合ったのに別の棟になった、など。core/aftermath.ts）
        noteCoop(state, { key: `hs:${state.day}:${i}`, match: '', a: e.a, b: e.b, kind: 'kept', paid: e.paid ?? 0 });
        break;
      case 'broken':
        // ピースを受け取って破った：返さない。関係の傷は大きい
        adjustRel(state, e.b, e.a, e.paid ? HS_DEAL.relPaidBroke : { trust: -5, hostility: 2 });
        addFriend(state, e.a, e.b, e.paid ? HS_DEAL.friendPaidBroke : FRIEND.gain.betrayal, `hs:broken:${state.day}:${i}`);
        if (e.a === 'hero') markHeist(state, e.b, e.paid ? 'paidBroke' : 'broke');
        else if (e.b === 'hero') markHeist(state, e.a, e.paid ? 'paidTheyBroke' : 'theyBroke');
        // 破った記録は生活へ（次に会った時の「約束を破った」の場面。core/aftermath.ts）
        noteCoop(state, { key: `hs:${state.day}:${i}`, match: '', a: e.a, b: e.b, kind: 'broke', breaker: e.a, paid: e.paid ?? 0 });
        // 会議室で皆の前で決めた約束：証人からの信頼も、半分の重さで下がる（設計メモ 5.3）
        for (const w of e.wit ?? []) if (alive(w) && w !== e.a && w !== e.b) adjustRel(state, w, e.a, { trust: HS_TALK.witnessTrust });
        break;
      case 'lied':
        // 外れた密告：信じた警備（b）は、言った人（a）を信じにくくなる
        adjustRel(state, e.b, e.a, { trust: -4, wary: 3 });
        break;
      case 'shareKept':
        if (once(`share|${e.b}|${e.a}`)) { adjustRel(state, e.b, e.a, { trust: 4, like: 2 }); addFriend(state, e.a, e.b, FRIEND.gain.kept, `hs:share:${state.day}:${e.a}:${e.b}`); }
        break;
      case 'shareBroken':
        adjustRel(state, e.b, e.a, { trust: -8, hostility: 4, wary: 3 });
        addFriend(state, e.a, e.b, FRIEND.gain.betrayal, `hs:shareBroken:${state.day}:${i}`);
        noteCoop(state, { key: `hs:${state.day}:${i}`, match: '', a: e.a, b: e.b, kind: 'broke', breaker: e.a, paid: 0 });
        break;
      case 'refused':
        // 続けて囮を頼まれて断った：頼んだ側（b）への不満が少し出る
        adjustRel(state, e.a, e.b, { like: -1 });
        break;
      default:
        break;
    }
  }
  s.socialDone = s.events.length;
}
