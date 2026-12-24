/**
 * 個室で出した話題の結果（2026-12-23）。どの出し方で何が起きるかをここで決め、画面（ui/pairTopics.ts）は返ってきた台詞・数字・知らせを順に出すだけ。
 * 話題の一覧と「本当にあった事」・答えの決まり方は core/topics.ts。
 */
import { noteAfter } from '../core/afterline';
import { FRIEND, addFriend, friendOf } from '../core/friendship';
import { markConfronted } from '../core/lies';
import { MARRIED } from '../core/lover';
import { adjustRel, markTell, shortName } from '../core/state';
import {
  TOPIC, accountOf, admits, arrowOf, bestInfo, compareAccounts, decideAccount, learnTruth, leakSeen, loosen, markUsed, noteAccounts, openness, otherOf,
  setAccount, spendUse, tiedTo, tradeBack, truthOf, type Account, type SeenEvent, type Topic, type WayId,
} from '../core/topics';
import type { GameState, Info } from '../core/types';
import { gossipParts, tellGossip } from '../core/gossip';
import { HIDDEN, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { absorb } from './negotiation';
import { tn } from './speech';
import { inOwnWords } from './ownWords';

/** 台詞の 1 つ。text の改行は「押して次の文」 */
export interface Said { text: string; expr: string }
export interface Outcome {
  said: Said[];
  /** 友好度の動き（出した瞬間に大きく出す） */
  friend: { n: number; why: string } | null;
  /** 数字の出ない知らせ（はぐらかした・食い違い・話しやすくなった・新しい話題） */
  notes: string[];
  /** 手に入れた話（まとめに出す） */
  got: string[];
  /** 気まずくなった（しつこく聞いた・突きつけて認めなかった） */
  sour?: boolean;
}

/** その出来事の話を手帳に書く時の文（2 人の話を並べ、食い違いを添える） */
export function accountText(s: GameState, e: SeenEvent): string {
  const how = t(`tp.nb.how.${e.how}`);
  const tr = truthOf(s, e);
  const said = (a: Account) => (a.st === 'T' ? t(`tp.nb.T.${tr.k}`) : a.st === 'L' ? t(`tp.nb.L${a.cover ?? 0}`) : t(`tp.nb.${a.st}`));
  const rows = [e.a, e.b].flatMap((x) => { const a = accountOf(s, e.id, x); return a ? [t('tp.nb.line', { name: shortName(s, x), x: said(a) })] : []; });
  const v = compareAccounts(s, e.id);
  return [t('tp.nb.head', { day: e.day, a: shortName(s, e.a), b: shortName(s, e.b), how }), ...rows, v === 'gap' || v === 'match' || v === 'unknown' ? t(`tp.nb.${v}`) : ''].filter(Boolean).join('\n');
}

/** 主人公に、情報を直接渡す（友好度は動かさない。代わりに話しやすくなる） */
function tellFree(s: GameState, npc: NpcId, info: Info): void {
  absorb(s, npc, info.id, 'hero', 0.5 + (s.actors[npc].rel.hero?.trust ?? 40) / 200);
  markTell(s, 'hero', npc, info.id, {});
  adjustRel(s, npc, 'hero', { like: 1, trust: 3, wary: -2 });
}

export function playTopic(s: GameState, npc: NpcId, tp: Topic, way: WayId): Outcome {
  const out: Outcome = { said: [], friend: null, notes: [], got: [] };
  const me = shortName(s, npc);
  const nm = (x: string) => shortName(s, x as NpcId);
  const say = (key: string, expr: string, vars: Record<string, string> = {}) => { out.said.push({ text: tn(key, npc, vars), expr }); };
  const friend = (n: number, why: string, key: string) => { const d = addFriend(s, 'hero', npc, n, `topic:${key}`); if (d) out.friend = { n: d, why }; };
  const loose = (n = 1) => { loosen(s, npc, n); out.notes.push(t('tp.r.loose', { name: me })); };
  spendUse(s, npc);

  const e = tp.ev;
  const o = e ? otherOf(e, npc) : null;
  /** 本当の話をする */
  const truth = (ev: SeenEvent, partner: NpcId) => {
    const tr = truthOf(s, ev);
    const about = tr.info ? s.infos[tr.info]?.about.find((x) => x !== 'hero' && x !== npc) ?? s.infos[tr.info]?.about[0] : undefined;
    say(`pt.t.${tr.k}`, tr.k === 'hero' ? 'sad' : tr.k === 'chat' ? 'normal' : 'think', { name: nm(partner), x: about ? nm(about) : '' });
    setAccount(s, ev.id, npc, { st: 'T', day: s.day });
    const i = learnTruth(s, ev, npc);
    if (i) { out.got.push(i.text); out.notes.push(t('tp.r.newInfo')); }
  };
  const record = (ev: SeenEvent) => { noteAccounts(s, ev, accountText(s, ev)); };
  /** 2 人の話を比べた結果の知らせ */
  const verdict = (ev: SeenEvent, partner: NpcId) => {
    const v = compareAccounts(s, ev.id);
    if (v === 'gap') out.notes.unshift(t('tp.r.gapTwo', { o: nm(partner) }));
    else if (v === 'match') out.notes.unshift(t('tp.r.match', { o: nm(partner) }));
  };
  /** もう片方へ「見られていた」と伝わる（次に話しかけた時の最初の一言になる） */
  const leak = (ev: SeenEvent, partner: NpcId) => {
    if (leakSeen(s, ev, npc)) noteAfter(s, partner, { id: `warned:${ev.id}`, tone: 'light', lines: [[tn('pt.warned', partner, { name: me }), 'wary']] });
  };
  const answer = (ev: SeenEvent, partner: NpcId, a: Account) => {
    setAccount(s, ev.id, npc, a);
    if (a.st === 'D') { say('pt.d', 'wary', { name: nm(partner) }); out.notes.push(t('tp.r.dodged', { name: me })); }
    else if (a.st === 'L') say(`pt.l.${a.cover ?? 0}`, 'normal', { name: nm(partner) });
    else if (a.st === 'N') {
      say('pt.n', 'normal', { name: nm(partner) });
      // 前の日に見たことを聞いた時は「昨日は話していない」
      if (ev.day < s.day) { const x = out.said[out.said.length - 1]; x.text = x.text.replace('今日', '昨日'); }
      out.notes.push(t('tp.r.gap')); }
  };

  switch (way) {
    case 'ask': case 'probe': {
      if (!e || !o) break;
      if (way === 'ask') say('pt.saw', 'surprise', { name: nm(o) });
      const a = decideAccount(s, e, npc, way);
      if (a.st === 'T') { if (way === 'probe') say('pt.t.probe', 'normal', { name: nm(o) }); truth(e, o); }
      else answer(e, o, a);
      if (a.st !== 'N') verdict(e, o);
      record(e);
      if (way === 'ask') leak(e, o);
      break;
    }
    case 'again': {
      if (!e || !o) break;
      const need = TOPIC.need[truthOf(s, e).k];
      if (openness(s, npc) >= need) { say('pt.again', 'think'); truth(e, o); verdict(e, o); }
      else { say('pt.persist', 'wary'); friend(TOPIC.persist, 'persist', `persist:${e.id}:${s.day}`); out.sour = true; }
      record(e);
      break;
    }
    case 'cross': {
      if (!e || !o) break;
      const his = accountOf(s, e.id, o);
      const a = decideAccount(s, e, npc, 'ask');
      if (his?.st === 'T' && admits(s, e, npc)) { say('pt.cross.ok', 'think', { name: nm(o) }); setAccount(s, e.id, npc, { st: 'T', day: s.day }); }
      else if (his?.st === 'T') { say('pt.cross.no', 'wary', { name: nm(o) }); answer(e, o, { st: 'D', day: s.day }); }
      else if (a.st === 'T') { say('pt.cross.no', 'surprise', { name: nm(o) }); truth(e, o); }
      else if (a.st === 'L' && his?.st === 'L' && a.cover === his.cover) answer(e, o, a);
      else { say('pt.cross.no', 'surprise', { name: nm(o) }); answer(e, o, a); }
      verdict(e, o);
      record(e);
      for (const id of [`saw:${e.id}`, `evade:${e.id}`]) markUsed(s, npc, id);
      leak(e, o);
      break;
    }
    case 'hit': {
      if (!e || !o) break;
      friend(TOPIC.hit, 'hit', `hit:${e.id}`);
      if (admits(s, e, npc)) { say('pt.hit', 'sad'); truth(e, o); verdict(e, o); }
      else { say('pt.stone', 'wary'); out.notes.push(t('tp.r.stone', { name: me })); out.sour = true; }
      record(e);
      break;
    }
    case 'hold': {
      friend(TOPIC.hold, 'hold', `hold:${s.day}`);
      if (Number(HIDDEN[npc]?.promise ?? 5) >= 6) { say('pt.hold', 'think'); loose(); }
      else say('pt.hold.no', 'wary');
      break;
    }
    case 'tellAlly': {
      if (!e) break;
      const tie = tiedTo(s, npc, e);
      if (!tie) break;
      for (const i of e.infos) absorb(s, npc, i.id, 'hero', 0.8);
      markTell(s, 'hero', npc, bestInfo(e).id, {});
      adjustRel(s, npc, tie, { trust: TOPIC.tellAlly.trust, wary: TOPIC.tellAlly.wary });
      adjustRel(s, npc, 'hero', { trust: 3 });
      say('pt.ally.tell', 'surprise', { name: nm(tie) });
      loose();
      break;
    }
    case 'knowAlly': {
      if (!e) break;
      const tie = tiedTo(s, npc, e);
      if (!tie) break;
      const tr = truthOf(s, e);
      // 仲間から聞いていて、主人公に話す気もある時だけ
      const heard = (tr.k === 'pact' || tr.k === 'info') && friendOf(s, npc) >= FRIEND.tier.known && openness(s, npc) >= TOPIC.need.info;
      const i = heard ? learnTruth(s, e, npc) : null;
      if (i) { say('pt.ally.know', 'think', { name: nm(tie) }); out.said.push({ text: inOwnWords(s, npc, i), expr: 'think' }); out.got.push(i.text); out.notes.push(t('tp.r.newInfo')); }
      else say('pt.ally.none', 'think', { name: nm(tie) });
      break;
    }
    case 'tell': case 'trade': {
      const i = tp.info ? s.infos[tp.info] : undefined;
      if (!i) break;
      const back = way === 'trade' ? tradeBack(s, npc) : null;
      tellFree(s, npc, i);
      if (way === 'tell') { say('pt.told', 'smile'); loose(); break; }
      if (!back) { say('pt.trade.no', 'normal'); loose(); break; }
      absorb(s, 'hero', back.id, npc, Math.min(0.85, (s.actors[npc].knows[back.id]?.conf ?? 0.6) * 0.9));
      markTell(s, npc, 'hero', back.id, { paid: true });
      say('pt.trade', 'think');
      out.said.push({ text: back.text, expr: 'think' });
      out.got.push(back.text);
      out.notes.push(t('tp.r.newInfo'));
      break;
    }
    case 'lie': {
      friend(TOPIC.hit, 'hit', `lie:${tp.info ?? tp.id}`);
      if (tp.info) markConfronted(s, tp.info);
      say('pt.lie', 'sad');
      break;
    }
    case 'name': case 'hint': {
      const i = tp.info ? s.infos[tp.info] : undefined;
      if (!i) break;
      const r = tellGossip(s, i, way === 'name', (x) => tn('pt.gossip.found', x, { name: me }));
      say(`pt.gossip.${way}`, way === 'name' ? 'sad' : 'think', { name: nm(gossipParts(i).a) });
      if (r.friend) out.friend = { n: r.friend, why: 'gossip' };
      break;
    }
    case 'arrow': {
      const ar = arrowOf(s, npc);
      const who = ar?.picked.find((x) => x !== 'hero');
      if (who) say('pt.arrow.o', 'think', { name: nm(who) });
      else say('pt.arrow.me', MARRIED.has(npc) ? 'think' : 'blush');
      break;
    }
    case 'arrowTease': {
      const kind = friendOf(s, npc) >= FRIEND.tier.known;
      say('pt.arrow.tease', kind ? (MARRIED.has(npc) ? 'smile' : 'blush') : 'wary');
      friend(kind ? 1 : -1, 'arrow', `arrow:${tp.id}`);
      break;
    }
    case 'do': break;
  }
  markUsed(s, npc, tp.id);
  return out;
}
