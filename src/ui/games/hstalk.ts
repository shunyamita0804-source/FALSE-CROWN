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
import { ABOUT_KINDS, ADJ, altCandidates, canAct, canOffer, dist, GUARD_KINDS, HS, HS_DEAL, INTRUDER_KINDS, kindsFor, offerZones, type HsMove, type HsOffer, type HsOfferReq, type HsState, type HsView, type OfferKind, type Seen, type Zone } from '../../matches/hs';
import { face, heistUrl } from '../art';
import { button, choose, closeLayer, h, openLayer, toast, type Child, type Layer } from '../dom';
import type { HallCommand, HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { composeCard, mannerRow, type TalkHead, type WhereOpt } from '../talkcard';
import type { Manner } from '../../core/talkjudge';

const SHARE_KINDS: OfferKind[] = ['decoy', 'together', 'other', 'hold', 'target', 'open'];
/** 条件（成功したら 1 点分けて）を付けて返せる話 */
const COND_KINDS: OfferKind[] = [...INTRUDER_KINDS, ...GUARD_KINDS];
/** 札の見出し（全競技共通の 4 つ。設計メモ 2026-12-01） */
const HEAD_OF: Partial<Record<OfferKind, TalkHead>> = { askPlan: 'ask', askSeen: 'ask', tellPlan: 'tell', tellSeen: 'tell', inform: 'tell' };

/** 対案の中身の短い説明（「中央金庫」「レオン」など） */
export function altText(o: Pick<HsOffer, 'alt'>, name: (id: CharId) => string): string {
  return o.alt?.zone ? zoneName(o.alt.zone) : o.alt?.target ? name(o.alt.target) : '';
}

/** 返事の台詞（言われた側 who の言い方） */
export function replyLine(o: HsOffer, name: (id: CharId) => string = (id) => id): string {
  if (o.reply === 'alt') return hsLine('alt', { alt: altText(o, name) });
  if (o.reply === 'yes' && o.altReply === 'yes') return hsLine('alt_yes');
  if (o.reply === 'no' && o.reason === 'altDropped') return hsLine('alt_dropped');
  switch (o.kind) {
    case 'askPlan': return o.reply === 'yes' ? hsLine('say_plan', { zone: zoneName(o.answer as Zone) }) : o.reply === 'no' ? hsLine('secret') : hsLine('wait');
    case 'askSeen': return o.reply === 'yes' ? hsLine(`seen_${o.answer ?? 'unknown'}`) : o.reply === 'no' ? hsLine('secret') : hsLine('wait');
    case 'tellPlan': case 'tellSeen': case 'inform': return o.reply === 'yes' ? hsLine('believe') : o.reply === 'no' ? hsLine('doubt') : hsLine('wait');
    case 'spare': return o.reply === 'yes' ? hsLine('spare_yes') : o.reply === 'no' ? hsLine('spare_no') : hsLine('wait');
    case 'decoyAbout': return o.reply === 'yes' ? hsLine('steer_yes') : o.reply === 'no' ? hsLine(o.reason === 'cant' ? 'no_cant' : 'no_steer') : hsLine('wait');
    default: break;
  }
  if (o.reply === 'yes' && o.void === 'funds') return hsLine('pay_void');
  if (o.reply === 'yes') return hsLine(o.reason === 'owe' ? 'yes_owe' : o.pay ? 'yes_pay' : o.share ? 'yes_share' : 'yes', { n: o.pay ?? 0 });
  if (o.reply === 'cond') return o.condReply === 'yes' ? hsLine('cond_done') : o.condReply === 'no' ? hsLine('cond_dropped') : hsLine('cond');
  if (o.reply === 'no') return hsLine(o.reason === 'again' ? 'no_again' : o.reason === 'cant' ? 'no_cant' : o.reason === 'decoy' ? 'no_decoy' : o.reason === 'busy' ? 'no_busy' : o.reason === 'push' ? 'no_push' : 'no_cost');
  return hsLine('wait');
}

/** 記録・図で使う、提案の短い説明 */
export function offerText(o: Pick<HsOffer, 'kind' | 'zone' | 'target' | 'share' | 'pay' | 'about'>, name: (id: CharId) => string): string {
  return t(`hs.kind.${o.kind}`, { zone: zoneName(o.zone), target: o.target ? name(o.target) : '', about: o.about ? name(o.about) : '' }) + (o.share ? t('hs.withShare') : '') + (o.pay ? t('hs.withPay', { n: o.pay }) : '');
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
  const zoneOpts = (zs: Zone[]): WhereOpt<Zone>[] => zs.map((z) => ({ value: z, label: zoneName(z), cls: 'tc-zone' }));
  /** 主人公が次の手で行く区域（決めていなければ null） */
  const myEnd = (): Zone | null => { const a = view().myAct; return a ? (a.k === 'move' ? a.to : view().pos.hero) : null; };
  /** 「誰」の穴に並べる侵入者（相手と自分は入れない。近い順） */
  const intrudersFor = (npc: CharId) => { const v = view(); return v.players.filter((q) => v.side[q] === 'intruder' && q !== npc && q !== 'hero').sort((a, b) => dist(v.pos[a], v.pos.hero) - dist(v.pos[b], v.pos.hero)); };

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

  /** 相手が対案を出した：乗る／元の案のまま押し返す（1 回だけ）／やめる。押し返すと、相手はその場で受けるか断る */
  const settleAlt = async (o: HsOffer, api: HallTalkApi) => {
    if (o.reply !== 'alt' || o.altReply !== 'pending') return;
    const orig = offerText(o, nm);
    const alt = offerText({ ...o, ...o.alt }, nm);
    const r = await choose<'yes' | 'push' | 'no'>(t('hs.alt.title', { name: nm(o.to) }), `${t('hs.alt.text', { orig, alt })}\n${t('hs.alt.pushNote')}`, [
      { label: t('hs.alt.yes'), value: 'yes', kind: 'primary' },
      ...(o.push ? [] : [{ label: t('hs.alt.push'), value: 'push' as const }]),
      { label: t('hs.alt.no'), value: 'no' },
    ], { pauses: false, cancel: 'no' });
    if (!live()) return;
    if (r === 'push') api.say(hsLine('push_q'));
    submit({ t: 'alt', offer: o.id, yes: r === 'yes', push: r === 'push' || undefined });
    const after = st().offers.find((x) => x.id === o.id)!;
    Sound.se(after.reply === 'yes' ? 'confirm' : 'chip');
    api.say(r === 'no' ? hsLine('alt_dropped') : replyLine(after, nm));
    await settleCond(after, api);
  };

  /** 札を送って、相手の返事を言わせる（条件・対案があれば続けて答える） */
  const send = async (req: HsOfferReq, api: HallTalkApi) => {
    if (!live()) return;
    if (!canOffer(st(), 'hero', req)) { api.say(hsLine('again_same')); return; }
    const before = st().offers.length;
    submit({ t: 'offer', ...req });
    const o = st().offers[before];
    if (!o) return;
    hooks.onOffer?.(o);
    Sound.se(o.reply === 'yes' ? 'confirm' : 'chip');
    api.say(replyLine(o, nm));
    await settleCond(o, api);
    await settleAlt(o, api);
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
    // 見返り：なし／成功したら 1 点分ける（競技点）／メダルを前払い（所持メダル。返ってこない）
    const purse = ui.state.actors.hero?.pieces ?? 0;
    const pays = Array.from({ length: Math.min(HS_DEAL.maxPay, purse) }, (_, i) => i + 1);
    const picked = await offerCard({ npc, kind, zones: zs, targets, canShare: SHARE_KINDS.includes(kind), pays, purse, turn: s.turn, name: nm, view: view() });
    if (!picked) return;
    const { zone, target, share, pay, manner } = picked;
    await send({ kind, to: npc as CharId, zone, target, share: share || undefined, pay: pay || undefined, manner }, api);
  };

  /** 聞く・伝える・第三者・相手の陣営の札（穴あきの文を組んで送る） */
  const card = async (npc: NpcId, kind: OfferKind, api: HallTalkApi) => {
    const s = st();
    if (kind === 'askPlan' || kind === 'spare') { await send({ kind, to: npc }, api); return; }
    if (kind === 'askSeen') {
      const r = await composeCard<'x'>({ title: t('hs.card.askSeen'), who: intrudersFor(npc), name: nm, send: t('hs.send.ask'),
        sentence: (who) => t('hs.s.askSeen', { who: who ? nm(who) : t('tc.someone') }) });
      if (r?.who) await send({ kind, to: npc, about: r.who }, api);
      return;
    }
    if (kind === 'tellPlan') {
      const zs = offerZones(s, 'hero', npc, 'tellPlan') ?? [];
      const r = await composeCard<Zone>({ title: t('hs.card.tellPlan'), where: zoneOpts(zs), whereLabel: t('hs.whereZone'), name: nm, send: t('hs.send.tell'), init: { where: myEnd() ?? undefined },
        sentence: (_w, where) => t('hs.s.tellPlan', { where: where ? zoneName(where) : t('tc.somewhere') }),
        note: (_w, where) => (!where ? null : !myEnd() ? t('hs.note.noAct') : where === myEnd() ? t('hs.note.truth') : t('hs.note.lie')) });
      if (r?.where) await send({ kind, to: npc, zone: r.where }, api);
      return;
    }
    if (kind === 'tellSeen') {
      const r = await composeCard<'carry' | 'empty'>({ title: t('hs.card.tellSeen'), who: intrudersFor(npc), name: nm, send: t('hs.send.tell'),
        where: [{ value: 'carry', label: t('hs.seen.carry'), cls: 'tc-zone' }, { value: 'empty', label: t('hs.seen.empty'), cls: 'tc-zone' }], whereLabel: t('hs.whereSeen'),
        sentence: (who, where) => t('hs.s.tellSeen', { who: who ? nm(who) : t('tc.someone'), where: where ? t(`hs.seen.${where}`) : t('tc.somewhere') }),
        note: (who, where) => {
          if (!who || !where) return null;
          const v = view();
          if (v.pos[who] !== v.pos.hero) return t('hs.note.seenUnknown');
          return (!!v.carry[who]) === (where === 'carry') ? t('hs.note.seenTrue') : t('hs.note.seenFalse');
        } });
      if (r?.who && r.where) await send({ kind, to: npc, about: r.who, seen: r.where }, api);
      return;
    }
    // decoyAbout・inform：「誰」が行ける区域だけを「どこ」に並べる
    const r = await composeCard<Zone>({ title: t(`hs.card.${kind}`), who: intrudersFor(npc), name: nm, send: t(kind === 'inform' ? 'hs.send.tell' : 'hs.send.deal'),
      where: (who) => (who ? zoneOpts(offerZones(st(), 'hero', npc, kind, who) ?? []) : []), whereLabel: t('hs.whereZone'),
      sentence: (who, where) => t(`hs.s.${kind}`, { who: who ? nm(who) : t('tc.someone'), where: where ? zoneName(where) : t('tc.somewhere') }),
      note: (who) => [t(kind === 'inform' ? 'hs.note.inform' : 'hs.note.decoyAbout'), ' ', who ? t('hs.note.informTrue', { who: nm(who), zone: zoneName(view().pos[who]) }) : t('hs.note.reach')].join('') });
    if (r?.who && r.where) await send({ kind, to: npc, about: r.who, zone: r.where }, api);
  };

  const commands = (npc: NpcId): HallCommand[] => {
    const s = st();
    if (!live()) return [];
    const out: HallCommand[] = [];
    if (inbox(npc).length) out.push({ label: t('hs.cmd.answer'), icon: 'contract', run: (api) => answer(npc, api) });
    const cross = s.side[npc] !== s.side.hero;
    const kinds = kindsFor(s.side.hero, cross);
    if (cross && !kinds.length) return [...out, { label: t('hs.cmd.enemy'), disabled: true, run: () => {} }];
    if (!canAct(s, 'hero')) out.push({ label: t('hs.cmd.heldNote'), disabled: true, run: () => {} });
    for (const k of kinds) {
      const used = s.offers.some((o) => o.turn === s.turn && o.from === 'hero' && o.to === npc && o.kind === k && !ABOUT_KINDS.includes(k));
      if (INTRUDER_KINDS.includes(k) || GUARD_KINDS.includes(k)) {
        const zs = offerZones(s, 'hero', npc, k);
        out.push({ head: 'deal', label: t(`hs.cmd.${k}`, { zone: '' }), hint: t(`hs.hint.${k}`), icon: k === 'decoy' || k === 'target' ? 'alliance' : undefined, disabled: used || !canAct(s, 'hero') || (zs !== null && !zs.length), run: (api) => propose(npc, k, api) });
      } else {
        out.push({ head: HEAD_OF[k] ?? 'deal', label: t(`hs.card.${k}`), hint: t(`hs.hint.${k}`), disabled: used || !canAct(s, 'hero'), run: (api) => card(npc, k, api) });
      }
    }
    return out;
  };

  /** 届いた話に答える */
  const answer = async (npc: NpcId, api: HallTalkApi) => {
    for (const o of inbox(npc)) {
      if (!live()) return;
      api.say(offerLine(o.kind, { zone: o.zone, target: o.target ? nm(o.target) : undefined, share: o.share, pay: o.pay, about: o.about ? nm(o.about) : undefined, seen: o.seen })
        + (o.backer ? `\n${hsLine('q_backer', { name: nm(o.backer) })}` : ''));
      const v = view();
      const title = t('hs.ans.title', { name: nm(npc) });
      // 聞く札：答える（本当でも嘘でも）か、言わない
      if (o.kind === 'askPlan' || o.kind === 'askSeen') {
        const opts = o.kind === 'askPlan'
          ? [v.pos.hero, ...ADJ[v.pos.hero]].map((z) => ({ label: zoneName(z) + (z === myEnd() ? `（${t('hs.note.truth').replace(/（.*$/, '')}）` : ''), value: z as Zone | Seen | null, kind: z === myEnd() ? 'primary' as const : undefined }))
          : (['carry', 'empty', 'unknown'] as Seen[]).map((x) => ({ label: t(`hs.seen.${x}`), value: x as Zone | Seen | null }));
        const a = await choose<Zone | Seen | null>(title, o.kind === 'askPlan' ? t('hs.ans.planText', { name: nm(npc) }) : t('hs.ans.seenText', { name: nm(npc), who: nm(o.about!) }),
          [...opts, { label: t('hs.ans.secret'), value: null }], { pauses: false, cancel: null });
        if (!live()) return;
        submit(a === null ? { t: 'reply', offer: o.id, r: 'no', reason: 'secret' } : { t: 'reply', offer: o.id, r: 'yes', answer: a });
        api.say(hsLine(a === null ? 'secret' : o.kind === 'askPlan' ? 'say_plan' : `seen_${a}`, { zone: zoneName(a as Zone) }));
        continue;
      }
      // 伝える札・密告：信じるか
      if (o.kind === 'tellPlan' || o.kind === 'tellSeen' || o.kind === 'inform') {
        const yes = await choose(title, t('hs.ans.tellText', { name: nm(npc) }), [{ label: t('hs.ans.believe'), value: true, kind: 'primary' }, { label: t('hs.ans.doubt'), value: false }], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, r: yes ? 'yes' : 'no', reason: yes ? undefined : 'doubt' });
        api.say(hsLine(yes ? 'believe' : 'doubt'));
        continue;
      }
      if (o.kind === 'spare' || o.kind === 'decoyAbout') {
        const spare = o.kind === 'spare';
        const yes = await choose(title, spare ? t('hs.ans.spareText', { name: nm(npc) }) : t('hs.ans.steerText', { name: nm(npc), who: nm(o.about!), zone: zoneName(o.zone) }),
          [{ label: spare ? t('hs.ans.spareYes') : t('hs.ans.steerYes'), value: true, kind: 'primary' }, { label: t('hs.reply.no'), value: false }], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, r: yes ? 'yes' : 'no', reason: yes ? undefined : spare ? 'spareNo' : 'steerNo' });
        api.say(hsLine(yes ? 'thanks' : 'heard'));
        if (yes && !spare) toast(t('hs.steerHint', { who: nm(o.about!), zone: zoneName(o.zone) }), 'info', 4200);
        continue;
      }
      const recent = v.myDecoy.some((x) => x >= v.turn - 2);
      const alts = !o.pay && !o.push ? altCandidates(st(), o) : [];
      const opts: { label: string; value: { r: 'yes' | 'cond' | 'no' | 'alt'; reason?: string }; kind?: 'primary' }[] = [
        { label: o.pay ? t('hs.reply.yesPay', { n: o.pay }) : t('hs.reply.yes'), value: { r: 'yes' }, kind: 'primary' },
      ];
      if (o.kind === 'decoy' && !o.pay) opts.push({ label: t('hs.reply.owe'), value: { r: 'yes', reason: 'owe' } });
      if (!o.share && !o.pay && COND_KINDS.includes(o.kind)) opts.push({ label: t('hs.reply.cond'), value: { r: 'cond', reason: 'share' } });
      if (alts.length) opts.push({ label: o.kind === 'target' ? t('hs.ans.altTarget') : t('hs.ans.alt'), value: { r: 'alt' } });
      opts.push({ label: t('hs.reply.no'), value: { r: 'no', reason: 'cost' } });
      if (o.kind === 'decoy' && recent) opts.push({ label: t('hs.reply.noAgain'), value: { r: 'no', reason: 'again' } });
      const r = await choose(title, o.pay ? t('hs.answerPayNote', { n: o.pay }) : t('hs.answerNote'), opts, { pauses: false, cancel: { r: 'no' as const, reason: 'cost' } });
      if (!live()) return;
      if (r.r === 'alt') {
        // 対案：場所か狙う人を 1 か所だけ変えて返す
        const pick = await choose<number>(t('hs.ans.altPick'), offerText(o, nm), [...alts.map((c, i) => ({ label: c.zone ? zoneName(c.zone) : nm(c.target!), value: i })), { label: t('common.cancel'), value: -1 }], { pauses: false, cancel: -1 });
        if (pick < 0 || !live()) { submit({ t: 'reply', offer: o.id, r: 'no', reason: 'cost' }); api.say(hsLine('heard')); continue; }
        submit({ t: 'reply', offer: o.id, r: 'alt', alt: alts[pick] });
        api.say(hsLine('alt', { alt: altText({ alt: alts[pick] }, nm) }));
        const after = st().offers.find((x) => x.id === o.id)!;
        // 相手（NPC）がその場で答える。押し返されたら、元の案を受けるか断る
        if (after.reply === 'pending' && after.push) {
          api.say(hsLine('push_q'));
          const again = await choose(title, offerText(after, nm), [{ label: t('hs.reply.yes'), value: true, kind: 'primary' }, { label: t('hs.reply.no'), value: false }], { pauses: false, cancel: false });
          if (!live()) return;
          submit({ t: 'reply', offer: o.id, r: again ? 'yes' : 'no', reason: again ? undefined : 'cost' });
          api.say(hsLine(again ? 'thanks' : 'heard'));
        } else api.say(after.reply === 'yes' ? hsLine('alt_yes') : after.reply === 'no' ? hsLine('alt_dropped') : hsLine('wait'));
        continue;
      }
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
    const kind = await choose<OfferKind | null>(t('hs.group.title'), t('hs.group.text', { names: mates.map(nm).join(t('eng.listSep')) }),
      [...groupKinds.map((k) => ({ label: t(`hs.cmd.${k}`, { zone: '' }), value: k as OfferKind | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (!kind || !live()) return;
    // 区域は、誰か一人にでも言える所を全部並べる（言えない人は「そこは無理」と答える）
    const zones = zonesFor(kind);
    let targets: CharId[] | null = null;
    if (kind === 'target') targets = view().players.filter((q) => view().side[q] === 'intruder');
    const picked = await offerCard({ npc: mates[0], group: mates, kind, zones, targets, canShare: SHARE_KINDS.includes(kind), pays: [], purse: 0, turn: st().turn, name: nm, view: view() });
    if (!picked || !live()) return;
    // 会議室の全員が証人（成り立った約束を破ると、証人からの信頼も下がる。設計メモ 5.3）
    const room: CharId[] = ['hero', ...members];
    for (const m of mates) {
      if (!live()) return;
      const zs = offerZones(st(), 'hero', m, kind);
      const req: HsOfferReq = { kind, to: m as CharId, zone: zs ? picked.zone : undefined, target: picked.target, share: picked.share || undefined, room, manner: picked.manner };
      if (zs && (!picked.zone || !zs.includes(picked.zone))) { say(m, hsLine('no_cant')); continue; }
      await send(req, { say: (line: string) => say(m, line), close: () => {} });
    }
  };

  return { commands, answer, inbox, groupPropose };
}

/**
 * 相談の提案カード（UI 第7便 hs_offer_frame・hs_offer_row）。場所・担当・タイミング・見返りの 4 欄を 1 枚で選んで送る
 * （前は 区域 → 相手 → 見返り と 3 回の選択肢の画面だった）。欄が要らない作戦は「—」を出す。
 */
function offerCard(o: { npc: NpcId; group?: NpcId[]; kind: OfferKind; zones: Zone[] | null; targets: CharId[] | null; canShare: boolean; pays: number[]; purse: number; turn: number; name: (id: CharId) => string; view: HsView }): Promise<{ zone?: Zone; target?: CharId; share: boolean; pay: number; manner?: Manner } | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    let zone: Zone | undefined = o.zones?.length === 1 ? o.zones[0] : undefined;
    let target: CharId | undefined;
    let reward = 'plain';
    const done = (v: Parameters<typeof resolve>[0]) => { closeLayer(layer); resolve(v); };
    const body = h('div', { class: 'hs-oc-rows' });
    const mb = { m: 'equal' as Manner };
    const send = button(t('hs.oc.send'), () => done({ zone, target, share: reward === 'share', pay: reward.startsWith('pay') ? Number(reward.slice(3)) : 0, ...(mb.m !== 'equal' ? { manner: mb.m } : {}) }), { kind: 'primary' });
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
      mannerRow(() => mb.m, (m) => { mb.m = m; }),
      h('div', { class: 'dim small hs-oc-note' }, t('hs.rewardNote', { n: o.purse })),
      h('div', { class: 'hs-oc-foot' }, button(t('common.cancel'), () => done(null)), send));
    layer = openLayer(h('div', { class: 'overlay' }, card), { onCancel: () => done(null), pausesClock: false, name: 'hsoffer' });
  });
}
