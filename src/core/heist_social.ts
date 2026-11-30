/**
 * クラウン・ハイスト（試作）の会話の後始末：台詞を選び、競技の中の出来事（約束を守った・破った、分配を守った・独占した、
 * 続けて囮を頼まれて断った）を関係に反映する。上がるのは同じ相手と同じ競技で 1 回だけ。下がる方は起きた分だけ。
 * 主人公も NPC も同じ決まり。分配は競技点（所持ピースや貸し借りとは別）。
 * 主人公が当事者の時は友好度も動く（守った：他の競技の約束と同じ kept を相手ごとに 1 回、破った：betrayal を起きた分）。
 */
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { type HsState, type OfferKind, type Zone } from '../matches/hs';
import { addFriend, FRIEND } from './friendship';
import { adjustRel } from './state';
import type { GameState } from './types';

export const zoneName = (z: Zone | undefined) => (z ? t(`hs.zone.${z}`) : '');

/** 人物の台詞（いまは共通の台詞。人ごとの言い回しは正式化の時に） */
export function hsLine(key: string, vars: Record<string, string | number> = {}): string {
  return t(`hs.line.${key}`, vars);
}

/** 提案の文（言い出した人の台詞として） */
export function offerLine(kind: OfferKind, vars: { zone?: Zone; target?: string; share?: boolean }): string {
  const base = hsLine(`q_${kind}`, { zone: zoneName(vars.zone), target: vars.target ?? '' });
  return vars.share ? `${base}${hsLine('q_share')}` : base;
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
        // b（頼んだ側）が、a（守った側）を少し信じる
        if (once(`kept|${e.b}|${e.a}`)) { adjustRel(state, e.b, e.a, { trust: 2, like: 1 }); addFriend(state, e.a, e.b, FRIEND.gain.kept, `hs:kept:${state.day}:${e.a}:${e.b}`); }
        break;
      case 'broken':
        adjustRel(state, e.b, e.a, { trust: -5, hostility: 2 });
        addFriend(state, e.a, e.b, FRIEND.gain.betrayal, `hs:broken:${state.day}:${i}`);
        break;
      case 'shareKept':
        if (once(`share|${e.b}|${e.a}`)) { adjustRel(state, e.b, e.a, { trust: 4, like: 2 }); addFriend(state, e.a, e.b, FRIEND.gain.kept, `hs:share:${state.day}:${e.a}:${e.b}`); }
        break;
      case 'shareBroken':
        adjustRel(state, e.b, e.a, { trust: -8, hostility: 4, wary: 3 });
        addFriend(state, e.a, e.b, FRIEND.gain.betrayal, `hs:shareBroken:${state.day}:${i}`);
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
