/**
 * フォールス・ハンド（docs/fh.md）の「会場の時間」（ui/hall.ts の競技ごとの部品）。各ラウンドの相談の時間は、ホールを歩いて話す。
 *
 * - 会話のコマンドは 2 つだけ（2026-12-11 本人）：「対戦する」（このラウンドの相手を申し込む）と「話す」
 *   （何を出す？／お互い同じ色を出そう／私は○を出す）。NPC から申し込まれた・持ちかけられた話は、会話を開いた時に答える。
 * - NPC は自分で相手を選び、その人の所へ歩いて申し込む。組めたら、相手の隣へ寄る（誰と誰が組んだかは見える。話の中身は聞こえない）。
 * - 札は相談では選ばない（2026-12-12 本人）。相談の締切の後、対戦画面（ui/games/fh.ts）で選ぶ。約束しても札は強制されない。
 * - 同じ相手とは FH_MAX_VS 回まで（2026-12-12 本人）。上限の相手には「対戦する」が押せず、理由が出る。
 * - 主人公が上がった（札が無い）ラウンドは、会場の時間を使わない（matches/fh.ts の held）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { tn } from '../../npc/speech';
import { acceptChallenge, acceptDeal, answerFull, canChallenge, canDeal, canMeet, FH, FH_COLORS, FH_MAX_VS, FH_ROUNDS, handTotal, partnerOf, timesMet, type FhColor, type FhMove, type FhState, type FhView } from '../../matches/fh';
import { dirTo, moveActor, setPathTo, speedOf } from '../../world/sim';
import { choose, h, toast } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { fhCard } from './fh';
import { fhRoundScene } from './fhscene';
import { saidHistory } from './fhsaid';

/** NPC が主人公へ話しかけに来るのは、1 ラウンドにこの人数まで（歩けなくならないように） */
const MAX_APPROACH = 3;

/** 組んだ2人が話す所（ゲームホールのマス。左の人の位置、右どなりも歩ける床）。人の絵が重ならない間をあける */
const PAIR_SPOTS = [{ x: 4, y: 8 }, { x: 9, y: 8 }, { x: 17, y: 8 }, { x: 6, y: 11 }, { x: 11, y: 12 }, { x: 13, y: 8 }];

export function fhHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as FhState;
  const view = (p: CharId = 'hero') => FH.view(st(), p) as FhView;
  const round = st().round;
  const live = () => st().phase === 'talk' && st().round === round;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const ctxOf = (p: CharId) => buildCtx(s, p, 'fh', rngOf(s));
  const hashOf = (id: string) => { let x = round * 7 + 3; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const total = () => FH.stage(st()).time ?? 60_000;
  const elapsed = () => ui.elapsed();
  const has = (p: CharId) => handTotal(st().hands[p]) > 0;
  const inHall = (p: CharId) => s.actors[p]?.pos.room === 'main_arena';
  const nm = (p: CharId) => shortName(s, p);
  const cn = (c: FhColor) => t(`fh.color.${c}`);

  /** NPC の予定：申し込みに行く相手、行動を始める時刻（このラウンドの経過ミリ秒） */
  const plan = new Map<NpcId, { at: number; target?: CharId; deal?: FhColor | null }>();
  for (const id of npcs) {
    const P = s.actors[id] ? buildCtx(s, id, 'fh', rngOf(s)).personality : null;
    // 主導性の高い人ほど早く動く（3〜16 秒）
    const at = 3000 + (hashOf(id) % 9) * 1000 + (P ? Math.max(0, 70 - P.initiative) * 60 : 2000);
    plan.set(id, { at });
  }
  let came = 0;
  /** 案内（新しく決まった組など）。帯の下に一度ずつ出す */
  const news: string[] = [];
  const pairsSeen = new Set<string>();
  let urged = false;
  const goals = new Map<NpcId, { x: number; y: number }>();
  // ラウンドの始まりを全画面で（会場に出てから）
  setTimeout(() => { if (live()) void fhRoundScene(view(), nm); }, 250);

  const npcMove = (p: NpcId, m: FhMove) => !!ui.npc?.(p, m);
  const think = (p: NpcId): FhMove => FH.ai(view(p), ctxOf(p));

  /** 申し込む：相手が NPC ならその場で答える。主人公なら、会話を開いた時に答える */
  const challenge = (from: NpcId, to: CharId) => {
    if (!canChallenge(st(), from, to) || !npcMove(from, { t: 'challenge', to })) return;
    const c = st().challenges[st().challenges.length - 1];
    if (to === 'hero') return;
    const yes = acceptChallenge(view(to), ctxOf(to), from);
    npcMove(to as NpcId, { t: 'answer', id: c.id, yes });
    s.actors[from].bubble = { text: tn(yes ? 'fh.say.fightAsk' : 'fh.say.fightAsk', from), until: s.simTime + 2200 };
    s.actors[to].bubble = { text: tn(yes ? 'fh.say.fightYes' : 'fh.say.fightNo', to), until: s.simTime + 2200 };
    s.actors[from].busyUntil = s.simTime + 2400;
    s.actors[to].busyUntil = s.simTime + 2400;
    if (!yes) { const p = plan.get(from)!; p.target = undefined; p.at = elapsed() + 2500 + (hashOf(from) % 3) * 1000; }
    else afterPair(from, to as NpcId);
  };
  /** NPC どうしが組んだ：同じ色を出し合う話をするか（その場で答える） */
  const afterPair = (a: NpcId, b: NpcId) => {
    for (const [x, y] of [[a, b], [b, a]] as [NpcId, NpcId][]) {
      const mv = think(x);
      if (mv.t !== 'deal' || mv.to !== y) continue;
      if (!npcMove(x, mv)) continue;
      const d = st().deals[st().deals.length - 1];
      npcMove(y, { t: 'dealAnswer', id: d.id, yes: acceptDeal(view(y), ctxOf(y), x, mv.color) });
      break;
    }
  };
  /** 札を決めて準備完了にする（相手が主人公で、主人公への話がまだ届いていない時は待つ） */
  const decide = (id: NpcId) => {
    const v = view(id);
    if (v.ready[id]) return;
    for (let k = 0; k < 4; k++) {
      const mv = think(id);
      // 相手（NPC）への話は、その場で答えてもらう
      if (mv.t === 'deal' && mv.to !== 'hero') {
        if (npcMove(id, mv)) { const d = st().deals[st().deals.length - 1]; npcMove(mv.to as NpcId, { t: 'dealAnswer', id: d.id, yes: acceptDeal(view(mv.to), ctxOf(mv.to), id, mv.color) }); }
        continue;
      }
      if (mv.t === 'deal' || mv.t === 'challenge') return;
      if (!npcMove(id, mv)) return;
      if (mv.t === 'ready') return;
    }
  };
  /** 主人公への話（申し込み・同じ色の話）がまだ答えを待っているか */
  const toHero = (id: CharId) => st().challenges.some((c) => c.round === round && c.from === id && c.to === 'hero' && c.reply === 'pending') || st().deals.some((d) => d.round === round && d.from === id && d.to === 'hero' && d.reply === 'pending');

  const walkTo = (id: NpcId, b: { x: number; y: number }, faceTo: { x: number; y: number } | null) => {
    const a = s.actors[id];
    const goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
    const prev = goals.get(id);
    const at = (a.pos.x === goal.x && a.pos.y === goal.y) || (!!prev && a.pos.x === prev.x && a.pos.y === prev.y && Math.abs(prev.x - b.x) <= 1 && Math.abs(prev.y - b.y) <= 1);
    if (!at && !a.step && (!a.path.length || !prev || Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) > 1)) {
      if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
      else if (faceTo) {
        // 横がふさがっている時：反対の横 → 斜め → 上 → 下の順（真下に立つと、人物の絵が相手に重なって相手が隠れる。12-21 通し）
        const sx = a.pos.x <= b.x ? -1 : 1;
        const alt = [{ x: b.x - sx, y: b.y }, { x: b.x + sx, y: b.y + 1 }, { x: b.x - sx, y: b.y + 1 }, { x: b.x + sx, y: b.y - 1 }, { x: b.x - sx, y: b.y - 1 }, { x: b.x, y: b.y - 1 }, { x: b.x, y: b.y + 1 }];
        for (const g of alt) if (setPathTo(s, a, g.x, g.y)) { goals.set(id, g); break; }
      }
    }
    if (at && !a.step && faceTo) a.pos.dir = dirTo(a.pos.x, a.pos.y, faceTo.x, faceTo.y);
  };

  /** 組んだ NPC 2人が話す所（左の人のマス。右どなりに相手）。ほかの組・主人公から離れた、いちばん近い所 */
  const meets = new Map<string, { x: number; y: number }>();
  const meetSpot = (a: CharId, b: CharId): { x: number; y: number } => {
    const k = `${a}|${b}`, had = meets.get(k);
    if (had) return had;
    const p = s.actors[a].pos, hb = s.actors.hero.pos, used = [...meets.values()];
    const cost = (q: { x: number; y: number }) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) + (Math.abs(q.x - hb.x) + Math.abs(q.y - hb.y) <= 3 ? 20 : 0) + (used.includes(q) ? 100 : 0);
    const best = [...PAIR_SPOTS].sort((x, y) => cost(x) - cost(y))[0];
    meets.set(k, best);
    return best;
  };

  const move = (dt: number) => {
    if (!live()) return;
    const el = elapsed();
    const left = total() - el;
    const heroReady = !!st().ready.hero;
    // 新しく決まった組を知らせる
    for (const p of st().pairs) {
      const k = `${p.a}|${p.b}`;
      if (pairsSeen.has(k)) continue;
      pairsSeen.add(k);
      if (p.a !== 'hero' && p.b !== 'hero') news.push(t('fh.note.paired', { a: nm(p.a), b: nm(p.b) }));
    }
    for (const id of npcs) {
      const a = s.actors[id];
      if (!a || !has(id)) { if (a) moveActor(s, a, dt, speedOf(id)); continue; }
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      const v = view(id);
      const pl = plan.get(id)!;
      const partner = partnerOf(st().pairs, id);
      if (!partner) {
        if (st().ready[id]) { moveActor(s, a, dt, speedOf(id)); continue; }
        if (pl.target && !canChallenge(st(), id, pl.target)) pl.target = undefined;
        if (!pl.target && el >= pl.at) {
          const mv = think(id);
          if (mv.t === 'challenge') {
            // 主人公へ申し込みに来るのは、1 ラウンドに何人かまで
            if (mv.to === 'hero' && (came >= MAX_APPROACH || !inHall('hero'))) pl.at = el + 4000;
            else pl.target = mv.to;
          } else if (mv.t === 'answer' || mv.t === 'dealAnswer') npcMove(id, mv);
          else if (mv.t === 'ready') npcMove(id, mv);
        }
        if (pl.target && inHall(pl.target) && inHall(id)) {
          const b = s.actors[pl.target].pos;
          const d = Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y);
          if (pl.target === 'hero') {
            // 主人公には、2 マスまで来て「話したそう」で待つ（申し込みはその時に届く）
            if (d <= 2) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y); } if (!toHero(id)) { challenge(id, 'hero'); came++; } }
            else walkTo(id, b, b);
          } else if (d <= 1) challenge(id, pl.target);
          else walkTo(id, b, b);
        }
      } else {
        // 組んだ：相手の隣へ寄る（主人公が相手なら、近くで待つ）
        const b = s.actors[partner]?.pos;
        if (b && inHall(partner) && inHall(id) && partner !== 'hero') {
          // NPC どうしの組は、空いている所へ2人で移って話す（決まった所で立ち止まると、ラウンドのたびに同じ所へ重なって固まっていた。12-24 通し）
          const p = st().pairs.find((x) => x.a === id || x.b === id)!;
          const m = meetSpot(p.a, p.b);
          const g = p.a === id ? m : { x: m.x + 1, y: m.y };
          // 左右が入れ替わって着いた時も、そのまま向き合う
          if (a.pos.y === m.y && (a.pos.x === m.x || a.pos.x === m.x + 1) && (a.pos.x !== b.x || a.pos.y !== b.y)) { if (!a.step && Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 2) a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y); }
          else if (!a.step && !a.path.length) setPathTo(s, a, g.x, g.y);
        }
        // 主人公が相手：同じ色を出し合う話を持ちかけに来ることがある（1 回まで）
        if (partner === 'hero' && pl.deal === undefined && !v.ready[id] && !st().deals.some((d) => d.round === round && d.from === id)) {
          const mv = think(id);
          if (mv.t === 'deal' && mv.to === 'hero' && came < MAX_APPROACH + 1) {
            const hb = s.actors.hero.pos;
            const d = Math.abs(a.pos.x - hb.x) + Math.abs(a.pos.y - hb.y);
            if (d <= 2 && canDeal(st(), id, 'hero')) { npcMove(id, mv); pl.deal = mv.color; came++; }
            else walkTo(id, hb, hb);
          } else pl.deal = null;
        }
        // 相談を終える：締切の少し前（人ごとに 6〜14 秒前）。主人公が準備完了なら早めに（札は対戦画面で選ぶ）
        const lateAt = 6000 + (hashOf(id) % 9) * 1000;
        if (!v.ready[id] && !toHero(id) && (left <= lateAt || (heroReady && el >= pl.at + 2000) || (partner !== 'hero' && !partnerOf(st().pairs, 'hero') && heroReady))) decide(id);
      }
      moveActor(s, a, dt, speedOf(id));
    }
  };

  const approach = (exclude: NpcId[] = []): NpcId | null => {
    if (!live()) return null;
    for (const id of npcs) if (!exclude.includes(id) && toHero(id) && nearHero(id, 3)) return id;
    return null;
  };

  /** 申し込みに答える（主人公） */
  const answerChallenge = async (npc: NpcId, api: HallTalkApi) => {
    const c = st().challenges.find((x) => x.round === round && x.from === npc && x.to === 'hero' && x.reply === 'pending');
    if (!c) return;
    api.say(tn('fh.say.fightAsk', npc));
    const busy = !!partnerOf(st().pairs, 'hero');
    const r = await choose<boolean>(t('fh.fightIn', { name: nm(npc) }), h('div', { class: 'dim small' }, t(busy ? 'fh.fightBusy' : 'fh.fightInNote', { n: view().left[npc] ?? 0, k: timesMet(st().log, 'hero', npc) + 1, max: FH_MAX_VS })), [
      { label: t('fh.accept'), value: true, kind: 'primary', disabled: busy },
      { label: t('fh.decline'), value: false },
    ], { pauses: false, cancel: false });
    if (!live() || !FH.validate(st(), 'hero', { t: 'answer', id: c.id, yes: r })) return;
    ui.submit({ t: 'answer', id: c.id, yes: r });
    const ok = st().challenges.find((x) => x.id === c.id)?.reply === 'yes';
    if (ok) { Sound.se('confirm'); api.say(tn('fh.say.paired', npc)); }
    else api.say(tn('fh.say.declined', npc));
  };
  /** 同じ色を出し合う話に答える（主人公） */
  const answerDeal = async (npc: NpcId, api: HallTalkApi) => {
    const d = st().deals.find((x) => x.round === round && x.from === npc && x.to === 'hero' && x.reply === 'pending');
    if (!d) return;
    api.say(tn('fh.say.dealAsk', npc, { c: cn(d.color) }));
    const mine = view().hand!;
    const r = await choose<boolean>(t('fh.dealIn', { name: nm(npc) }), h('div', null, h('div', { class: 'row', style: 'justify-content:center;gap:8px' }, fhCard(d.color, { n: mine[d.color] })), h('div', { class: 'dim small', style: 'margin-top:6px' }, t(mine[d.color] > 0 ? 'fh.notForced' : 'fh.dealNoCard', { c: cn(d.color) }))), [
      { label: t('fh.dealYes'), value: true, kind: 'primary', disabled: mine[d.color] <= 0 },
      { label: t('fh.dealNo'), value: false },
    ], { pauses: false, cancel: false });
    if (!live() || !FH.validate(st(), 'hero', { t: 'dealAnswer', id: d.id, yes: r })) return;
    ui.submit({ t: 'dealAnswer', id: d.id, yes: r });
    api.say(tn(r ? 'fh.say.dealOk' : 'fh.say.dealRefused', npc, { c: cn(d.color) }));
  };

  /** 色を選ぶ小さな画面（手札の枚数つき） */
  const pickColor = (title: string, note: string, only?: (c: FhColor) => boolean) => choose<FhColor | null>(title, h('div', { class: 'dim small' }, note),
    [...FH_COLORS.map((c) => ({ label: `${cn(c)}（${t('fh.haveN', { n: view().hand?.[c] ?? 0 })}）`, value: c as FhColor | null, disabled: only ? !only(c) : false })), { label: t('common.cancel'), value: null }],
    { pauses: false, cancel: null });

  /** 「話す」の中身 */
  const talkMenu = async (npc: NpcId, api: HallTalkApi) => {
    const partner = partnerOf(st().pairs, 'hero') === npc;
    const k = await choose<'ask' | 'deal' | 'tell' | null>(t('fh.cmd.talk'), h('div', { class: 'dim small' }, t('fh.talkNote')), [
      { label: t('fh.talk.ask'), value: 'ask' },
      { label: t('fh.talk.deal'), value: 'deal', disabled: !partner || !canDeal(st(), 'hero', npc), hint: !partner ? t('fh.talk.dealHint') : undefined },
      { label: t('fh.talk.tell'), value: 'tell' },
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!k || !live()) return;
    if (k === 'ask') {
      api.say(t('fh.line.ask'));
      const { color: ans, bluff } = answerFull(view(npc), ctxOf(npc), 'hero');
      npcMove(npc, { t: 'claim', to: 'hero', color: ans, asked: true, bluff });
      api.say(ans ? tn('fh.say.askSay', npc, { c: cn(ans) }) : tn('fh.say.askSecret', npc));
      return;
    }
    if (k === 'deal') {
      const c = await pickColor(t('fh.talk.deal'), t('fh.dealHow'), (x) => (view().hand?.[x] ?? 0) > 0);
      if (!c || !live() || !canDeal(st(), 'hero', npc)) return;
      ui.submit({ t: 'deal', to: npc, color: c });
      const d = st().deals[st().deals.length - 1];
      const yes = acceptDeal(view(npc), ctxOf(npc), 'hero', c);
      npcMove(npc, { t: 'dealAnswer', id: d.id, yes });
      Sound.se(yes ? 'confirm' : 'chip');
      api.say(tn(yes ? 'fh.say.dealOk' : 'fh.say.dealRefused', npc, { c: cn(c) }));
      return;
    }
    const c = await pickColor(t('fh.talk.tell'), t('fh.tellHow'));
    if (!c || !live()) return;
    ui.submit({ t: 'claim', to: npc, color: c });
    api.say(tn('fh.say.heard', npc, { c: cn(c) }));
  };

  const talk = (npc: NpcId): HallCommand[] => {
    const out: HallCommand[] = [];
    if (st().challenges.some((c) => c.round === round && c.from === npc && c.to === 'hero' && c.reply === 'pending')) out.push({ label: t('fh.cmd.answerFight'), icon: 'cmd_gate_coop', run: (api) => answerChallenge(npc, api) });
    if (st().deals.some((d) => d.round === round && d.from === npc && d.to === 'hero' && d.reply === 'pending')) out.push({ label: t('fh.cmd.answerDeal'), icon: 'cmd_promise_check', run: (api) => answerDeal(npc, api) });
    const can = canChallenge(st(), 'hero', npc);
    const why = !has('hero') ? t('fh.why.out') : !canMeet(st().log, 'hero', npc) ? t('fh.why.max', { name: nm(npc), max: FH_MAX_VS }) : partnerOf(st().pairs, 'hero') ? t('fh.why.paired') : !has(npc) ? t('fh.why.theyOut') : partnerOf(st().pairs, npc) ? t('fh.why.theyPaired', { name: nm(partnerOf(st().pairs, npc)!) }) : st().challenges.some((c) => c.round === round && c.from === 'hero' && c.to === npc) ? t('fh.why.tried') : '';
    out.push({
      label: t('fh.cmd.fight'), icon: 'cmd_gate_coop', disabled: !can, hint: why || t('fh.fightNth', { k: timesMet(st().log, 'hero', npc) + 1, max: FH_MAX_VS }),
      run: async (api) => {
        if (!canChallenge(st(), 'hero', npc)) { if (why) api.say(why); return; }
        api.say(t('fh.line.fight'));
        ui.submit({ t: 'challenge', to: npc });
        const c = st().challenges[st().challenges.length - 1];
        const yes = acceptChallenge(view(npc), ctxOf(npc), 'hero');
        npcMove(npc, { t: 'answer', id: c.id, yes });
        const ok = st().challenges.find((x) => x.id === c.id)?.reply === 'yes';
        Sound.se(ok ? 'confirm' : 'chip');
        api.say(tn(ok ? 'fh.say.fightYes' : 'fh.say.fightNo', npc));
        if (ok) toast(t('fh.note.heroPaired', { name: nm(npc) }), 'good', 3000);
      },
    });
    out.push({ label: t('fh.cmd.talk'), icon: 'cmd_chat', run: (api) => talkMenu(npc, api) });
    return out;
  };

  const opening = async (npc: NpcId, api: HallTalkApi) => {
    if (st().challenges.some((c) => c.round === round && c.from === npc && c.to === 'hero' && c.reply === 'pending')) await answerChallenge(npc, api);
    else if (st().deals.some((d) => d.round === round && d.from === npc && d.to === 'hero' && d.reply === 'pending')) await answerDeal(npc, api);
  };

  /** 会場での最初の一言。用があって来た人はその用件から、ほかの人は相手が決まったかの話（12-24：申し込みに来た人が「競技中だし、また後で」と言っていた） */
  const greet = (npc: NpcId): { text: string } => {
    const deal = st().deals.find((d) => d.round === round && d.from === npc && d.to === 'hero' && d.reply === 'pending');
    if (st().challenges.some((c) => c.round === round && c.from === npc && c.to === 'hero' && c.reply === 'pending')) return { text: tn('fh.say.fightAsk', npc) };
    if (deal) return { text: tn('fh.say.dealAsk', npc, { c: cn(deal.color) }) };
    const mine = partnerOf(st().pairs, 'hero');
    return { text: tn(!has(npc) ? 'fh.say.greetOut' : mine === npc ? 'fh.say.greetMate' : partnerOf(st().pairs, npc) ? 'fh.say.greetBusy' : mine ? 'fh.say.greetTaken' : 'fh.say.greet', npc) };
  };

  return {
    greet,
    title: () => t('eng.fh.stTalk', { n: t('fh.roundN', { n: round + 1, max: FH_ROUNDS }) }),
    screenLabel: t('fh.screenBtn'),
    screenPrimary: true,
    pick: () => {
      const v = view();
      if (!v.hand || !has('hero')) return null;
      if (!v.partner) return { label: t('fh.pick.none'), cls: '' };
      return { label: t('fh.pick.partner', { name: nm(v.partner), k: (v.met[v.partner] ?? 0) + 1, max: FH_MAX_VS }), cls: '' };
    },
    urge: (left) => {
      const v = view();
      if (!live() || !v.hand || !has('hero')) return null;
      if (!v.partner && left < 20_000 && v.players.some((q) => q !== 'hero' && canChallenge(st(), 'hero', q))) {
        if (!urged) { urged = true; Sound.se('notice'); }
        return t('fh.urgePair');
      }
      return null;
    },
    readyText: t('fh.readyText'),
    readyGuard: async () => {
      const v = view();
      // 相手がまだいないのに締める時だけ確かめる（このラウンドは札を減らせない）
      if (v.hand && has('hero') && !v.partner && v.players.some((q) => q !== 'hero' && canChallenge(st(), 'hero', q))) {
        const r = await choose<'ok' | 'cancel'>(t('fh.guardTitle'), t('fh.guardText'), [
          { label: t('fh.guardOk'), value: 'ok' }, { label: t('common.cancel'), value: 'cancel', kind: 'primary' },
        ], { pauses: false, cancel: 'cancel' });
        return r;
      }
      return 'ok';
    },
    notes: () => {
      const out: string[] = [];
      const v = view();
      if (round === 0 && !v.partner && elapsed() < 12_000) out.push(t('fh.note.first'));
      out.push(...news);
      return out.slice(-3);
    },
    move,
    approach,
    wants: (npc) => live() && toHero(npc),
    record: () => {
      const v = view();
      const out: { who: CharId; text: string; state: string }[] = [];
      for (const d of v.deals) {
        const other = d.from === 'hero' ? d.to : d.from;
        out.push({ who: other, text: t('fh.rec.deal', { c: cn(d.color) }), state: t(`fh.rec.${d.reply}`) });
      }
      for (const c of v.claims.filter((x) => x.round === round && x.to === 'hero')) out.push({ who: c.from, text: c.color ? t('fh.rec.said', { c: cn(c.color) }) : t('fh.rec.secret'), state: t('fh.rec.maybe') });
      return [...out, ...saidHistory(v)];
    },
    murmur: (id) => {
      const v = view(id);
      if (!has(id)) return tn('fh.mur.out', id);
      const left = v.left[id] ?? 0;
      if (left <= 3) return tn('fh.mur.close', id, { n: left });
      const r = v.rows.find((x) => x.id === id);
      if (r && r.rank >= v.rows.length - 1) return tn('fh.mur.behind', id);
      return null;
    },
    talk,
    opening,
    ready: () => ui.submit({ t: 'ready' }),
    isReady: () => !!st().ready.hero,
    unready: () => ui.submit({ t: 'unready' }),
    waitingFor: () => st().players.filter((p) => p !== 'hero' && !st().ready[p]).length,
    finish: () => { for (const id of npcs) { const a = s.actors[id]; if (a) a.bubble = undefined; } },
  };
}
