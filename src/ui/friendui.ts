/**
 * 友好度の見せ方（数字と横棒）と、コマンドが増えた時の短い知らせ。
 * 色だけで分けず、数字と状態の文字も出す（承認仕様 2026-11-30 §2）。
 */
import { canAskLover, loverOpen, loverTold } from '../core/lover';
import { G } from '../app/game';
import { bandOf, drainFriendGains, drainFriendMoods, drainFriendUnlocks, drainRespectGains, friendOf, isTrueAlly, respectOf } from '../core/friendship';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { day12, icon } from './art';
import { h, toast } from './dom';

/** 真同盟の紋章（UI 第4便の true_ally_badge。無ければ既存の同盟の印） */
export function trueAllyBadge(): HTMLElement {
  return h('span', { class: 'ta-badge', title: t('ta.name') }, day12('true_ally_badge', 'ta-crest') ?? icon('alliance', 'ta-crest'), t('ta.name'));
}

/** 友好度の表示。compact は会話の上の帯用（短く） */
export function friendMeter(s: GameState, id: CharId, compact = false): HTMLElement {
  if (isTrueAlly(s, id)) return h('span', { class: `fr-meter ta${compact ? ' compact' : ''}` }, trueAllyBadge());
  const v = friendOf(s, id);
  const band = bandOf(v);
  return h('span', { class: `fr-meter b${band}${compact ? ' compact' : ''}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(v), title: t(`fr.band${band}`) },
    day12('icon_friend', 'fr-ic'), h('small', null, t('fr.label')),
    h('span', { class: 'fr-bar' }, h('i', { style: `width:${v}%` })),
    h('b', null, compact ? String(v) : t('fr.value', { n: v })),
    compact ? null : h('small', { class: 'fr-band' }, t(`fr.band${band}`)));
}

/** 尊敬（腕を認めているか）の表示。友好度と同じ形の横棒と数字 */
export function respectMeter(s: GameState, id: CharId, compact = false): HTMLElement {
  const v = respectOf(s, id);
  const band = v >= 70 ? 2 : v >= 40 ? 1 : 0;
  return h('span', { class: `fr-meter rsp b${band}${compact ? ' compact' : ''}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(v), title: t(`rs.band${band}`) },
    day12('icon_respect', 'fr-ic'), h('small', null, t('rs.label')),
    h('span', { class: 'fr-bar' }, h('i', { style: `width:${v}%` })),
    h('b', null, compact ? String(v) : t('fr.value', { n: v })),
    compact ? null : h('small', { class: 'fr-band' }, t(`rs.band${band}`)));
}

/** 友好度と尊敬を縦に並べる（人物の欄） */
export function bothMeters(s: GameState, id: CharId, compact = false): HTMLElement {
  return h('span', { class: 'fr-both' }, friendMeter(s, id, compact), respectMeter(s, id, compact));
}

/** 「3人上がった・2人下がった」（どちらへ動いたのかが分からなかった。2026-12-25） */
const upDown = (up: number, down: number) => [up ? t('fr.nUp', { n: up }) : '', down ? t('fr.nDown', { n: down }) : ''].filter(Boolean).join('・');

/** 友好度でコマンドが増えた時、短く知らせる（1 回だけ。会話の終わりと HUD の更新で拾う）。skip＝数字を別の形で大きく出している相手 */
export function announceUnlocks(skip?: NpcId): void {
  const s = G.state;
  if (!s) return;
  // 友好度が動いた時：「ココの友好度 +4」。一度に 3 人以上動いた時（順位の結果など）は 1 行にまとめる
  const gs = drainFriendGains().filter((g) => g.delta !== 0 && g.npc !== skip && s.actors[g.npc]?.alive);
  const sign = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
  if (gs.length > 2) {
    const up = gs.filter((g) => g.delta > 0).length;
    toast(t('fr.gainMany', { d: upDown(up, gs.length - up) }), up >= gs.length / 2 ? 'good' : 'bad', 2600);
  } else for (const g of gs) toast(t('fr.gain', { name: shortName(s, g.npc), d: sign(g.delta) }), g.delta > 0 ? 'good' : 'bad', 2600);
  for (const c of drainFriendUnlocks()) {
    for (const u of c.unlocked) {
      // 80：先に気持ちを伝えて「まだ待って」と言われている相手だけ
      if (u === 'lover' && !(loverTold(s, c.npc) && canAskLover(s, c.npc) && loverOpen(s, c.npc))) continue;
      // 100：同じ会話の中でもう真同盟を結んだ相手には出さない
      if (u === 'trueAlly' && isTrueAlly(s, c.npc)) continue;
      toast(t(`fr.unlock.${u}`, { name: shortName(s, c.npc) }), 'good', 3600);
      if (u === 'consult' && !loverTold(s, c.npc) && canAskLover(s, c.npc)) toast(t('fr.unlock.confess', { name: shortName(s, c.npc) }), 'good', 3600);
    }
  }
  // その日の出来事で上がる分を使い切った時は、相手の様子を一言（1 人 1 日 1 回）
  for (const n of drainFriendMoods().slice(0, 2)) toast(t('fr.mood', { name: shortName(s, n) }), 'info', 2400);
  // 尊敬：競技の順位で全員が同じだけ動いた時は 1 行（「尊敬度 +25（全員）」）。人ごとに違えば、2 人までは名前つき
  const rs = drainRespectGains();
  if (rs.length) {
    const by = new Map<string, number>();
    for (const r of rs) by.set(r.npc, (by.get(r.npc) ?? 0) + r.delta);
    // 脱落した人の分は数えない（DAY5 の朝、残り 7 人なのに「11人の尊敬度が動いた」と出ていた。2026-12-21）
    const ds = [...by.entries()].filter(([id, d]) => d !== 0 && s.actors[id as CharId]?.alive);
    const same = ds.length > 2 && ds.every(([, d]) => d === ds[0][1]);
    if (same) toast(t('fr.respectAll', { d: sign(ds[0][1]) }), ds[0][1] > 0 ? 'good' : 'bad', 3000);
    else if (ds.length > 2) { const up = ds.filter(([, d]) => d > 0).length; toast(t('fr.respectMany', { d: upDown(up, ds.length - up) }), up >= ds.length / 2 ? 'good' : 'bad', 3000); }
    else for (const [id, d] of ds) toast(t('fr.respectOne', { name: shortName(s, id as CharId), d: sign(d) }), d > 0 ? 'good' : 'bad', 2600);
  }
}
