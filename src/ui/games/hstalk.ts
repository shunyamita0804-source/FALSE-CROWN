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
import { face, heistUrl } from '../art';
import { button, choose, closeLayer, h, openLayer, type Child, type Layer } from '../dom';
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
  /** 会議室で、座っている全員に同じ作戦をまとめて持ちかける（2026-12-01 本人「みんな座ったらまとめてグループ会話」）。返事は 1 人ずつ say に届く */
  groupPropose(members: NpcId[], say: (who: NpcId, line: string) => void): Promise<void>;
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
    const zs = offerZones(s, 'hero', npc, kind);
    if (zs && !zs.length) { api.say(hsLine('no_cant')); return; }
    let targets: CharId[] | null = null;
    if (kind === 'target') {
      const v = view();
      // 相手の警備の区域か、その隣にいる侵入者を先に並べる
      const near = (q: CharId) => (v.pos[q] === v.pos[npc] ? 0 : 1);
      targets = v.players.filter((q) => v.side[q] === 'intruder').sort((a, b) => near(a) - near(b));
    }
    // 見返り：なし／成功したら 1 点分ける（競技点）／ピースを前払い（所持ピース。返ってこない）
    const purse = ui.state.actors.hero?.pieces ?? 0;
    const pays = Array.from({ length: Math.min(HS_DEAL.maxPay, purse) }, (_, i) => i + 1);
    const picked = await offerCard({ npc, kind, zones: zs, targets, canShare: SHARE_KINDS.includes(kind), pays, purse, turn: s.turn, name: nm, view: view() });
    if (!picked) return;
    const { zone, target, share, pay } = picked;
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

  const groupPropose = async (members: NpcId[], say: (who: NpcId, line: string) => void) => {
    const s = st();
    if (!live() || !canAct(s, 'hero')) return;
    const mates = members.filter((m) => s.side[m] === s.side.hero);
    if (!mates.length) return;
    const kinds = s.side.hero === 'intruder' ? INTRUDER_KINDS : GUARD_KINDS;
    // 全員に言える作戦だけ（相手を一人に決める「囮」「反対側へ」は外す。1 人とは今までどおり個別に話す）
    // 区域を決める作戦は、誰か一人にでも言える区域がある時だけ
    const zonesFor = (k: OfferKind) => { const per = mates.map((m) => offerZones(st(), 'hero', m, k)); return per.every((z) => z === null) ? null : [...new Set(per.flatMap((z) => z ?? []))]; };
    const groupKinds = kinds.filter((k) => k !== 'decoy' && k !== 'other' && k !== 'swap' && (zonesFor(k)?.length ?? 1) > 0);
    if (!groupKinds.length) { await choose(t('hs.group.title'), t('hs.group.none'), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true }); return; }
    const kind = await choose<OfferKind | null>(t('hs.group.title'), t('hs.group.text', { names: mates.map(nm).join('・') }),
      [...groupKinds.map((k) => ({ label: t(`hs.cmd.${k}`, { zone: '' }), value: k as OfferKind | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (!kind || !live()) return;
    // 区域は、誰か一人にでも言える所を全部並べる（言えない人は「そこは無理」と答える）
    const zones = zonesFor(kind);
    let targets: CharId[] | null = null;
    if (kind === 'target') targets = view().players.filter((q) => view().side[q] === 'intruder');
    const picked = await offerCard({ npc: mates[0], group: mates, kind, zones, targets, canShare: SHARE_KINDS.includes(kind), pays: [], purse: 0, turn: st().turn, name: nm, view: view() });
    if (!picked || !live()) return;
    for (const m of mates) {
      if (!live()) return;
      const zs = offerZones(st(), 'hero', m, kind);
      const req = { kind, to: m as CharId, zone: zs ? picked.zone : undefined, target: picked.target, share: picked.share || undefined };
      if (zs && (!picked.zone || !zs.includes(picked.zone))) { say(m, hsLine('no_cant')); continue; }
      if (!canOffer(st(), 'hero', req)) { say(m, hsLine('again_same')); continue; }
      const before = st().offers.length;
      submit({ t: 'offer', ...req });
      const o = st().offers[before];
      if (!o) continue;
      hooks.onOffer?.(o);
      Sound.se(o.reply === 'yes' ? 'confirm' : 'chip');
      say(m, replyLine(o));
      await settleCond(o, { say: (line: string) => say(m, line), close: () => {} });
    }
  };

  return { commands, answer, inbox, groupPropose };
}

/**
 * 相談の提案カード（UI 第7便 hs_offer_frame・hs_offer_row）。場所・担当・タイミング・見返りの 4 欄を 1 枚で選んで送る
 * （前は 区域 → 相手 → 見返り と 3 回の選択肢の画面だった）。欄が要らない作戦は「—」を出す。
 */
function offerCard(o: { npc: NpcId; group?: NpcId[]; kind: OfferKind; zones: Zone[] | null; targets: CharId[] | null; canShare: boolean; pays: number[]; purse: number; turn: number; name: (id: CharId) => string; view: HsView }): Promise<{ zone?: Zone; target?: CharId; share: boolean; pay: number } | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    let zone: Zone | undefined = o.zones?.length === 1 ? o.zones[0] : undefined;
    let target: CharId | undefined;
    let reward = 'plain';
    const done = (v: Parameters<typeof resolve>[0]) => { closeLayer(layer); resolve(v); };
    const body = h('div', { class: 'hs-oc-rows' });
    const send = button(t('hs.oc.send'), () => done({ zone, target, share: reward === 'share', pay: reward.startsWith('pay') ? Number(reward.slice(3)) : 0 }), { kind: 'primary' });
    const icon = (n: string) => { const u = heistUrl(n); return u ? h('img', { class: 'hs-oc-ic', src: u, alt: '', draggable: 'false' }) : null; };
    const chip = (label: Child, on: boolean, pick: () => void) => {
      const b = button(label, () => { pick(); draw(); }, { small: true, cls: `hs-oc-chip${on ? ' on selected' : ''}` });
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      return b;
    };
    const row = (label: string, content: Child) => h('div', { class: 'hs-oc-row' }, h('span', { class: 'hs-oc-k' }, label), h('div', { class: 'hs-oc-v' }, content));
    const heroRole = o.kind === 'carry' || o.kind === 'mine';
    const draw = () => {
      body.replaceChildren(
        row(t('hs.oc.zone'), o.zones ? o.zones.map((z) => chip(zoneName(z), zone === z, () => { zone = z; })) : h('span', { class: 'dim' }, '—')),
        row(t('hs.oc.role'), o.targets
          ? o.targets.map((q) => chip([face(q), o.name(q), o.view.carry[q] ? h('small', { class: 'dim' }, `・${t('hs.badge.carry')}`) : null], target === q, () => { target = q; }))
          : h('span', { class: 'hs-oc-who' }, ...(heroRole ? ['hero' as CharId] : o.group ?? [o.npc]).map((q) => face(q)), heroRole ? t('hs.me') : o.group ? t('hs.group.all') : o.name(o.npc))),
        row(t('hs.oc.when'), h('span', null, t('hs.oc.thisTurn', { n: o.turn + 1 }))),
        row(t('hs.oc.reward'), [
          chip(t('hs.oc.none'), reward === 'plain', () => { reward = 'plain'; }),
          o.canShare ? chip([icon('hs_icon_share'), t('hs.oc.share')], reward === 'share', () => { reward = 'share'; }) : null,
          ...o.pays.map((n) => chip([icon('hs_icon_pay'), t('hs.oc.pay', { n })], reward === `pay${n}`, () => { reward = `pay${n}`; })),
        ]),
      );
      send.disabled = (!!o.zones && !zone) || (!!o.targets && !target);
    };
    draw();
    const card = h('div', { class: 'hs-offer' },
      h('div', { class: 'hs-oc-head' }, ...(o.group ?? [o.npc]).map((q) => face(q)), h('b', null, t(`hs.cmd.${o.kind}`, { zone: '' })), o.pays.length ? h('small', { class: 'dim' }, t('hs.oc.purse', { n: o.purse })) : null),
      body,
      h('div', { class: 'dim small hs-oc-note' }, t('hs.rewardNote', { n: o.purse })),
      h('div', { class: 'hs-oc-foot' }, button(t('common.cancel'), () => done(null)), send));
    layer = openLayer(h('div', { class: 'overlay' }, card), { onCancel: () => done(null), pausesClock: false, name: 'hsoffer' });
  });
}
