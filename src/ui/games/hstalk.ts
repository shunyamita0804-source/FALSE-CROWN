/**
 * クラウン・ハイスト（試作）の会話コマンド。会場の時間（ホール・会議室）でも、練習卓の右の欄からでも同じ物を使う。
 * - 区域・人物の顔・見返り（成功したら 1 点分ける）を押して短く提案する。長い入力は無い。
 * - 返事は承諾／条件（成功したら 1 点分けてくれるなら）／拒否。承諾しても行動は強制しない（真同盟は守る）。
 * - 同じ陣営の相手とだけ作戦の話ができる（相手の陣営には、作戦の話を持ちかけられない）。
 */
import { Sound } from '../../audio/audio';
import { hsLine, offerLine, zoneName } from '../../core/heist_social';
import { shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { canAct, canOffer, GUARD_KINDS, HS, HS_DEAL, INTRUDER_KINDS, offerZones, type HsMove, type HsOffer, type HsState, type HsView, type OfferKind, type Zone } from '../../matches/hs';
import { face } from '../art';
import { choose } from '../dom';
import type { HallCommand, HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';

const SHARE_KINDS: OfferKind[] = ['decoy', 'together', 'other', 'hold', 'target', 'open'];

/** 返事の台詞（言われた側 who の言い方） */
export function replyLine(o: HsOffer): string {
  if (o.reply === 'yes' && o.void === 'funds') return hsLine('pay_void');
  if (o.reply === 'yes') return hsLine(o.reason === 'owe' ? 'yes_owe' : o.pay ? 'yes_pay' : o.share ? 'yes_share' : 'yes', { n: o.pay ?? 0 });
  if (o.reply === 'cond') return o.condReply === 'yes' ? hsLine('cond_done') : o.condReply === 'no' ? hsLine('cond_dropped') : hsLine('cond');
  if (o.reply === 'no') return hsLine(o.reason === 'again' ? 'no_again' : o.reason === 'cant' ? 'no_cant' : o.reason === 'decoy' ? 'no_decoy' : o.reason === 'busy' ? 'no_busy' : 'no_cost');
  return hsLine('wait');
}

/** 記録・図で使う、提案の短い説明 */
export function offerText(o: Pick<HsOffer, 'kind' | 'zone' | 'target' | 'share' | 'pay'>, name: (id: CharId) => string): string {
  return t(`hs.kind.${o.kind}`, { zone: zoneName(o.zone), target: o.target ? name(o.target) : '' }) + (o.share ? t('hs.withShare') : '') + (o.pay ? t('hs.withPay', { n: o.pay }) : '');
}

export interface HeistTalk {
  commands(npc: NpcId): HallCommand[];
  answer(npc: NpcId, api: HallTalkApi): Promise<void>;
  /** その人から主人公への、答えていない話（届いた物） */
  inbox(npc: CharId): HsOffer[];
}

export function heistTalk(slot: MatchSlot, ui: MatchUi, hooks: { onOffer?: (o: HsOffer) => void; alive?: () => boolean } = {}): HeistTalk {
  const st = () => slot.state as HsState;
  const view = () => HS.view(st(), 'hero') as HsView;
  const turn = st().turn;
  const live = () => st().phase === 'act' && st().turn === turn && !st().ready.hero && (hooks.alive?.() ?? true);
  const nm = (id: CharId) => (id === 'hero' ? t('hs.me') : shortName(ui.state, id));
  const submit = (m: HsMove) => ui.submit(m);
  const inbox = (npc: CharId) => st().offers.filter((o) => o.turn === st().turn && o.from === npc && o.to === 'hero' && o.delivered && o.reply === 'pending');

  /** 相手の返事が条件つきだった：のむか */
  const settleCond = async (o: HsOffer, api: HallTalkApi) => {
    if (o.reply !== 'cond' || o.condReply !== 'pending') return;
    const yes = await choose(t('hs.condTitle', { name: nm(o.to) }), t('hs.condText'), [
      { label: t('hs.condYes'), value: true, kind: 'primary' },
      { label: t('hs.condNo'), value: false },
    ], { pauses: false, cancel: false });
    if (!live()) return;
    submit({ t: 'cond', offer: o.id, yes });
    api.say(hsLine(yes ? 'cond_done' : 'cond_dropped'));
    if (yes) Sound.se('confirm');
  };

  const propose = async (npc: NpcId, kind: OfferKind, api: HallTalkApi) => {
    const s = st();
    let zone: Zone | undefined;
    let target: CharId | undefined;
    const zs = offerZones(s, 'hero', npc, kind);
    if (zs) {
      if (!zs.length) { api.say(hsLine('no_cant')); return; }
      const z = await choose<Zone | null>(t(`hs.cmd.${kind}`), t(`hs.pickZone.${kind}`, { name: nm(npc) }), [...zs.map((x) => ({ label: zoneName(x), value: x as Zone | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
      if (!z) return;
      zone = z;
    }
    if (kind === 'target') {
      const v = view();
      const intr = v.players.filter((q) => v.side[q] === 'intruder');
      // 相手の警備の区域か、その隣にいる侵入者を先に並べる
      const near = (q: CharId) => (v.pos[q] === v.pos[npc] ? 0 : 1);
      const pick = await choose<CharId | null>(t('hs.cmd.target'), t('hs.pickTarget', { name: nm(npc) }), [...intr.sort((a, b) => near(a) - near(b)).map((q) => ({ label: `${nm(q)}（${zoneName(v.pos[q])}${v.carry[q] ? `・${t('hs.badge.carry')}` : ''}）`, value: q as CharId | null, icon: face(q) })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
      if (!pick) return;
      target = pick;
    }
    // 見返り：なし／成功したら 1 点分ける（競技点）／ピースを前払い（所持ピース。返ってこない）
    let share = false;
    let pay = 0;
    const purse = ui.state.actors.hero?.pieces ?? 0;
    const pays = Array.from({ length: Math.min(HS_DEAL.maxPay, purse) }, (_, i) => i + 1);
    if (SHARE_KINDS.includes(kind) || pays.length) {
      const r = await choose<string | null>(t('hs.shareTitle'), t('hs.rewardNote', { n: purse }), [
        { label: t('hs.sendPlain'), value: 'plain', kind: 'primary' },
        ...(SHARE_KINDS.includes(kind) ? [{ label: t('hs.sendShare'), value: 'share' }] : []),
        ...pays.map((n) => ({ label: t('hs.sendPay', { n }), value: `pay${n}` })),
        { label: t('common.cancel'), value: null },
      ], { pauses: false, cancel: null });
      if (!r) return;
      share = r === 'share';
      pay = r.startsWith('pay') ? Number(r.slice(3)) : 0;
    }
    if (!live()) return;
    const req = { kind, to: npc as CharId, zone, target, share: share || undefined, pay: pay || undefined };
    if (!canOffer(st(), 'hero', req)) { api.say(hsLine('again_same')); return; }
    const before = st().offers.length;
    submit({ t: 'offer', ...req });
    const o = st().offers[before];
    if (!o) return;
    hooks.onOffer?.(o);
    Sound.se(o.reply === 'yes' ? 'confirm' : 'chip');
    api.say(replyLine(o));
    await settleCond(o, api);
  };

  const commands = (npc: NpcId): HallCommand[] => {
    const s = st();
    if (!live()) return [];
    if (s.side[npc] !== s.side.hero) return [{ label: t('hs.cmd.enemy'), disabled: true, run: () => {} }];
    const out: HallCommand[] = [];
    if (inbox(npc).length) out.push({ label: t('hs.cmd.answer'), icon: 'contract', run: (api) => answer(npc, api) });
    if (!canAct(s, 'hero')) out.push({ label: t('hs.cmd.heldNote'), disabled: true, run: () => {} });
    const kinds = s.side.hero === 'intruder' ? INTRUDER_KINDS : GUARD_KINDS;
    for (const k of kinds) {
      const zs = offerZones(s, 'hero', npc, k);
      const used = s.offers.some((o) => o.turn === s.turn && o.from === 'hero' && o.to === npc && o.kind === k);
      out.push({ label: t(`hs.cmd.${k}`, { zone: '' }), icon: k === 'decoy' || k === 'target' ? 'alliance' : undefined, disabled: used || !canAct(s, 'hero') || (zs !== null && !zs.length), run: (api) => propose(npc, k, api) });
    }
    return out;
  };

  /** 届いた話に答える */
  const answer = async (npc: NpcId, api: HallTalkApi) => {
    for (const o of inbox(npc)) {
      if (!live()) return;
      api.say(offerLine(o.kind, { zone: o.zone, target: o.target ? nm(o.target) : undefined, share: o.share, pay: o.pay }));
      const v = view();
      const recent = v.myDecoy.some((x) => x >= v.turn - 2);
      const opts: { label: string; value: { r: 'yes' | 'cond' | 'no'; reason?: string }; kind?: 'primary' }[] = [
        { label: o.pay ? t('hs.reply.yesPay', { n: o.pay }) : t('hs.reply.yes'), value: { r: 'yes' }, kind: 'primary' },
      ];
      if (o.kind === 'decoy' && !o.pay) opts.push({ label: t('hs.reply.owe'), value: { r: 'yes', reason: 'owe' } });
      if (!o.share && !o.pay) opts.push({ label: t('hs.reply.cond'), value: { r: 'cond', reason: 'share' } });
      opts.push({ label: t('hs.reply.no'), value: { r: 'no', reason: 'cost' } });
      if (o.kind === 'decoy' && recent) opts.push({ label: t('hs.reply.noAgain'), value: { r: 'no', reason: 'again' } });
      const r = await choose(t('hs.answerTitle', { name: nm(npc) }), o.pay ? t('hs.answerPayNote', { n: o.pay }) : t('hs.answerNote'), opts, { pauses: false, cancel: { r: 'no' as const, reason: 'cost' } });
      if (!live()) return;
      submit({ t: 'reply', offer: o.id, r: r.r, reason: r.reason });
      const after = st().offers.find((x) => x.id === o.id)!;
      // 条件をつけた：相手（NPC）がその場でのむか答える
      if (after.reply === 'cond') api.say(after.condReply === 'yes' ? hsLine('cond_ok_npc') : after.condReply === 'no' ? hsLine('cond_ng_npc') : hsLine('wait'));
      else api.say(hsLine(r.r === 'yes' ? 'thanks' : 'heard'));
    }
  };

  return { commands, answer, inbox };
}
