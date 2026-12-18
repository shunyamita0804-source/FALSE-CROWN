/**
 * 市場予測の「会場の時間」（ui/hall.ts の競技ごとの部品）。毎期の相談の時間は、大会競技場を歩いて話す。
 *
 * - 見せ合う・聞く・伝える・約束の解消・相談室へ誘う、は、その人との会話で行う。
 * - NPC は、主人公に持ちかける話（その期の方針で決めた申し出）があれば、主人公の所へ歩いてきて話しかける。
 *   NPC 同士の見せ合いや質問も、相手の所へ歩いて行う（中身は聞こえない。誰と誰が話したかは見える）。
 * - 相談室：会話で誘った人と、部屋の中で何人かで話せる（全員に見せ合いを申し込む、一人ずつ話す、人を呼ぶ）。
 * - 時間が来たら会話は切り上げ、返事をしていない申し出は断った扱い（今までと同じ）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { mkLine } from '../../core/market_social';
import { rngOf, shortName } from '../../core/state';
import { consultScore, roomById, STRATEGY_ROOMS, type StrategyRoom } from '../../core/strategy';
import { ROOMS } from '../../world/maps';
import { enterDoor } from '../../world/sim';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { canOffer, GOODS, type MkMove, type MkState, type MkView, type Offer } from '../../matches/mk';
import { say } from '../../npc/lines';
import { dirTo, moveActor, setPathTo, speedOf } from '../../world/sim';
import { distToMeeting, isMeetingRoom, MEETING_CAPACITY, MEETING_MAPS, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { bust } from '../art';
import { lineSeq } from '../lineSeq';
import { button, choose, clear, closeLayer, closeX, h, openLayer, talkCmdRow, toast, type Layer } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';

const gname = (g: number) => t(`mk.good.${GOODS[g]}`);
const sgn = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '±0');

/** 申し出への返事の台詞（自分が出した申し出の結果） */
function replyText(o: Offer): string {
  const who = o.to;
  if (o.req.kind === 'swap') {
    const key = o.status === 'accepted' ? 'swap_yes' : o.status === 'countered' ? 'swap_counter' : 'swap_no';
    const got = o.got?.length ? `\n（${o.got.map((x) => `${gname(x.good)} ${sgn(x.value)}`).join('、')} を見せてもらった）` : '';
    return `${mkLine(who, key, {}, o.id)}${got}`;
  }
  if (o.req.kind === 'ask') {
    const a = o.answer;
    const good = gname(o.req.good);
    if (!a) return mkLine(who, 'ask_refuse', { good }, o.id);
    if (a.value !== undefined) return mkLine(who, 'ask_value', { good, value: sgn(a.value) }, o.id);
    return mkLine(who, 'ask_vague', { good, dir: (a.sign ?? 1) >= 0 ? t('mk.dirUp') : t('mk.dirDown') }, o.id);
  }
  return mkLine(who, 'told', {}, o.id);
}

/** 市場予測の会場の時間の部品を作る（期ごとに作り直す） */
export function mkHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const eng = ui.engine;
  const st = () => slot.state as MkState;
  const view = () => eng.view(st(), 'hero') as MkView;
  const period = st().period;
  /** 主人公に話した申し出（id）。話しかけに来るのは、まだ話していない申し出がある人 */
  const spoken = new Set<number>();
  /** NPC 同士で話しに行った（着いて話し終えた）申し出 */
  const visited = new Set<number>();
  /** 相談室（主人公が誘った人） */
  let room: { id: string; members: NpcId[] } | null = null;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const offersNow = () => st().offers.filter((o) => o.period === period);
  /** 主人公あての、まだ話していない申し出（伝える話は受け取り済みでも、言いに来る） */
  const toHero = (npc: CharId) => offersNow().filter((o) => o.from === npc && o.to === 'hero' && !spoken.has(o.id) && (o.status === 'open' || o.req.kind === 'tell'));
  const submit = (m: MkMove) => ui.submit(m);

  const goals = new Map<NpcId, { x: number; y: number }>();
  /** 人ごとの数（期と名前から決まる。乱数の流れを変えない） */
  const hashOf = (id: string) => { let x = period + 7; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  /** 用の無い人が話しに行く相手（立ち話。中身は方針で決めた申し出の通り） */
  const chat = new Map<NpcId, NpcId | null>();
  /**
   * NPC が準備完了になる：会場で人ごとの時間（10〜22 秒）は過ごし、NPC 同士の申し出を話し終え、
   * 主人公に持ちかけた話を伝え終えたら。終わらないままなら、さらに 12 秒待ってから諦める（遅くとも 34 秒）。
   */
  const releaseDone = () => {
    if (!ui.release || st().phase !== 'talk') return;
    const el = ui.elapsed();
    const wait = new Set(eng.waiting?.(st()) ?? []);
    for (const id of npcs) {
      if (!wait.has(id) || (s.actors[id].busyUntil ?? 0) > s.simTime) continue;
      const min = 10_000 + (hashOf(id) % 13) * 1000;
      if (el < min) continue;
      // 相手の所へ着けない・主人公が話を聞かないままでも、12 秒待ったら諦める（会場の混み具合で終わらない人を出さない）
      if (el < min + 12_000 && offersNow().some((x) => x.from === id && x.to !== 'hero' && !visited.has(x.id))) continue;
      if (el < min + 12_000 && toHero(id).length) continue;
      ui.release(id);
      if (st().phase !== 'talk') return;
    }
  };
  const move = (dt: number) => {
    const hero = s.actors.hero.pos;
    releaseDone();
    for (const id of npcs) {
      const a = s.actors[id];
      // 相談室へ誘われた人：会議室へ歩いて入り、席（空いていなければ立ち位置）に着く
      if (room?.members.includes(id)) { if ((a.busyUntil ?? 0) <= s.simTime) walkToMeeting(s, a, room.id, dt); continue; }
      // 会議室に残っている人（誘いが終わった）はホールへ戻る
      if (isMeetingRoom(a.pos.room)) { walkOutOfMeeting(s, a, dt); continue; }
      if (a.pos.room !== 'main_arena') continue;
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      let goal: { x: number; y: number } | null = null;
      let face: { x: number; y: number } | null = null;
      if (toHero(id).length) {
        // 主人公が会議室にいる間は、ホールで待つ
        if (s.actors.hero.pos.room !== 'main_arena') { moveActor(s, a, dt, speedOf(id)); continue; }
        // 主人公の隣へ（主人公が動いたら追い直す）
        goal = { x: hero.x + (a.pos.x <= hero.x ? -1 : 1), y: hero.y };
        face = hero;
      } else {
        // NPC 同士の申し出：相手の隣へ歩いて話す（着いたら少し立ち止まる）
        const o = offersNow().find((x) => x.from === id && x.to !== 'hero' && !visited.has(x.id) && s.actors[x.to].pos.room === a.pos.room);
        if (o) {
          const b = s.actors[o.to].pos;
          goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
          face = b;
          if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
            visited.add(o.id);
            chat.set(id, null);
            a.busyUntil = s.simTime + 2500;
            s.actors[o.to].busyUntil = Math.max(s.actors[o.to].busyUntil ?? 0, s.simTime + 2500);
            a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
            continue;
          }
        } else if (!chat.has(id)) {
          // 用の無い人も、誰かの所へ様子を見に行く（1 期に 1 回。誰と話すかは見える）
          const others = npcs.filter((x) => x !== id);
          chat.set(id, others.length && hashOf(id) % 3 !== 0 ? others[hashOf(id) % others.length] : null);
        } else {
          const to = chat.get(id);
          if (to && s.actors[to].pos.room === a.pos.room) {
            const b = s.actors[to].pos;
            goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
            face = b;
            if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
              chat.set(id, null);
              a.busyUntil = s.simTime + 2000;
              a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
              continue;
            }
          }
        }
      }
      if (goal) {
        const prev = goals.get(id);
        const at = a.pos.x === goal.x && a.pos.y === goal.y;
        if (!at && !a.step && (!a.path.length || !prev || Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) > 1)) {
          if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
          else if (face) setPathTo(s, a, face.x, face.y + (a.pos.y <= face.y ? -1 : 1));
        }
        if (at && !a.step && face) a.pos.dir = dirTo(a.pos.x, a.pos.y, face.x, face.y);
      }
      moveActor(s, a, dt, speedOf(id));
    }
  };

  const approach = (exclude: NpcId[] = []): NpcId | null => {
    for (const id of npcs) {
      if (exclude.includes(id) || !toHero(id).length || (s.actors[id].busyUntil ?? 0) > s.simTime) continue;
      if (nearHero(id, 2)) return id;
    }
    return null;
  };

  /** その人からの申し出に答える（話しかけられた時と、会話の「申し出に答える」） */
  const answerOffers = async (npc: NpcId, api: HallTalkApi) => {
    for (const o of toHero(npc)) {
      spoken.add(o.id);
      if (o.req.kind === 'tell') {
        api.say(mkLine(npc, 'tell', { good: gname(o.req.good), value: sgn(o.req.value) }, o.id));
        await choose(t('hall.mk.heardTitle', { name: shortName(s, npc) }), t('hall.mk.heardText'), [{ label: t('common.next'), value: true }], { pauses: false, cancel: true });
        continue;
      }
      if (o.status !== 'open') continue;
      const v = view();
      if (o.req.kind === 'swap') {
        const n = o.req.give.length >= 2 ? 2 : 1;
        api.say(mkLine(npc, o.req.keep ? 'invite_keep' : 'invite_swap', {}, o.id));
        const pick = await choose<number | null>(t('hall.mk.swapInTitle', { name: shortName(s, npc) }), t(n >= 2 ? 'hall.mk.swapIn2' : 'hall.mk.swapIn'), [
          ...v.cards.map((c, i) => ({ label: t('hall.mk.showCard', { good: gname(c.good), v: sgn(c.value) }), value: i as number | null, kind: 'primary' as const })),
          { label: t('mk.refuse'), value: null },
        ], { pauses: false, cancel: null });
        if (st().phase !== 'talk' || st().period !== period) return;
        if (pick === null) { submit({ t: 'reply', offer: o.id, accept: false }); api.say(mkLine(npc, 'cancel', {}, o.id)); continue; }
        const give = n >= 2 ? [pick, (pick + 1) % Math.max(1, v.cards.length)] : [pick];
        submit({ t: 'reply', offer: o.id, accept: true, give });
        const got = st().offers.find((x) => x.id === o.id)?.got ?? [];
        Sound.se('confirm');
        api.say(`${mkLine(npc, 'swap_yes', {}, o.id)}\n${t('hall.mk.gotCards', { cards: got.map((x) => `${gname(x.good)} ${sgn(x.value)}`).join('、') || '—' })}`);
      } else if (o.req.kind === 'ask') {
        const good = o.req.good;
        api.say(mkLine(npc, 'invite_ask', { good: gname(good) }, o.id));
        const known = v.cards.filter((c) => c.good === good).map((c) => c.value).concat(v.shown.filter((x) => x.good === good).map((x) => x.value));
        const best = known.sort((a, b) => Math.abs(b) - Math.abs(a))[0];
        const ans = await choose<{ value?: number; sign?: 1 | -1 } | null>(t('hall.mk.askInTitle', { name: shortName(s, npc), good: gname(good) }), t('hall.mk.askInText'), [
          ...(best !== undefined ? [{ label: t('mk.ansTrue', { v: sgn(best) }), value: { value: best } as { value?: number; sign?: 1 | -1 } | null, kind: 'primary' as const }] : []),
          { label: t('mk.ansUp'), value: { sign: 1 } },
          { label: t('mk.ansDown'), value: { sign: -1 } },
          { label: t('mk.ansNo'), value: null },
        ], { pauses: false, cancel: null });
        if (st().phase !== 'talk' || st().period !== period) return;
        submit({ t: 'reply', offer: o.id, accept: ans !== null, answer: ans });
        api.say(mkLine(npc, ans ? 'told' : 'ask_refuse', { good: gname(good) }, o.id));
      }
    }
  };

  const swapCmd = (npc: NpcId, two: boolean): HallCommand => ({
    label: t(two ? 'mk.sendSwap2' : 'hall.mk.cmdSwap'),
    icon: 'alliance',
    disabled: !canOffer(st(), 'hero', { kind: 'swap', to: npc, give: two ? [0, 1] : [0] }),
    run: async (api) => {
      const v = view();
      const pick = await choose<number | null>(t('hall.mk.swapTitle', { name: shortName(s, npc) }), t(two ? 'mk.counterNote' : 'hall.mk.swapText'), [
        ...v.cards.map((c, i) => ({ label: t('hall.mk.showCard', { good: gname(c.good), v: sgn(c.value) }), value: i as number | null })),
        { label: t('common.cancel'), value: null },
      ], { pauses: false, cancel: null });
      if (pick === null || st().phase !== 'talk') return;
      const keep = !two && (await choose(t('hall.mk.keepTitle'), t('mk.keep'), [{ label: t('hall.mk.keepYes'), value: true }, { label: t('hall.mk.keepNo'), value: false, kind: 'primary' }], { pauses: false, cancel: false }));
      const give = two ? [pick, (pick + 1) % Math.max(1, v.cards.length)] : [pick];
      const before = st().offers.length;
      submit({ t: 'swap', to: npc, give, keep });
      const o = st().offers[before];
      if (o) api.say(replyText(o));
    },
  });

  const talk = (npc: NpcId): HallCommand[] => {
    const v = view();
    const out: HallCommand[] = [];
    if (toHero(npc).length) out.push({ label: t('hall.mk.cmdAnswer'), icon: 'contract', run: (api) => answerOffers(npc, api) });
    const countered = v.sent.some((o) => o.to === npc && o.req.kind === 'swap' && o.status === 'countered');
    out.push(swapCmd(npc, countered));
    out.push({
      label: t('hall.mk.cmdAsk'), icon: 'rumor',
      run: async (api) => {
        const good = await choose<number | null>(t('hall.mk.askTitle', { name: shortName(s, npc) }), t('hall.mk.askText'), [
          ...GOODS.map((_, g) => ({ label: gname(g), value: g as number | null, disabled: !canOffer(st(), 'hero', { kind: 'ask', to: npc, good: g }) })),
          { label: t('common.cancel'), value: null },
        ], { pauses: false, cancel: null });
        if (good === null || st().phase !== 'talk') return;
        const before = st().offers.length;
        submit({ t: 'ask', to: npc, good });
        const o = st().offers[before];
        api.say(o ? replyText(o) : mkLine(npc, 'ask_again'));
      },
    });
    out.push({
      label: t('hall.mk.cmdTell'),
      run: async (api) => {
        const good = await choose<number | null>(t('hall.mk.tellTitle', { name: shortName(s, npc) }), t('mk.tellNote'), [
          ...GOODS.map((_, g) => ({ label: gname(g), value: g as number | null })),
          { label: t('common.cancel'), value: null },
        ], { pauses: false, cancel: null });
        if (good === null) return;
        const val = await choose<number | null>(t('hall.mk.tellValue', { good: gname(good) }), t('mk.tellNote'), [...[2, 1, 0, -1, -2].map((x) => ({ label: sgn(x), value: x as number | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
        if (val === null || st().phase !== 'talk') return;
        if (!canOffer(st(), 'hero', { kind: 'tell', to: npc, good, value: val })) { api.say(mkLine(npc, 'ask_again')); return; }
        submit({ t: 'tell', to: npc, good, value: val });
        api.say(mkLine(npc, 'told'));
      },
    });
    if (v.partners.includes(npc)) out.push({ label: t('mk.doCancel'), run: (api) => { submit({ t: 'cancel', to: npc }); api.say(mkLine(npc, 'cancel')); } });
    out.push({
      label: t('hall.mk.cmdRoom'), icon: 'contract', disabled: !!room?.members.includes(npc),
      run: (api) => {
        const r = roomFor(npc);
        if (!r) { api.say(t('strat.full')); return; }
        if (consultScore(s, slot, npc, 'hero') + rngOf(s).gauss(0, 4) < 4) { api.say(say(s, npc, 'consult_no')); return; }
        room ??= { id: r.id, members: [] };
        room.members.push(npc);
        api.say(`${say(s, npc, 'consult_yes')}\n${t('strat.walkThere', { room: r.name, where: t(`strat.where.${r.id}`) })}`);
      },
    });
    return out;
  };

  /** 誘う部屋：もう使っている部屋があればそこ。無ければ、2 人の歩く距離が短い部屋 */
  const roomFor = (npc: NpcId): StrategyRoom | null => {
    if (room) return room.members.length >= MEETING_CAPACITY - 1 ? null : roomById(room.id) ?? null;
    const d = (id: CharId, r: StrategyRoom) => distToMeeting(s, id, r.id);
    return [...STRATEGY_ROOMS].sort((a, b) => d('hero', a) + d(npc, a) - d('hero', b) - d(npc, b))[0] ?? null;
  };

  /** 開いている相談メニューを閉じる／開き直す */
  let menuClose: (() => void) | null = null;
  let reopen: (() => void) | null = null;
  /** 「部屋を出る」：会議室の扉からホールへ */
  const exitRoom = () => {
    const hero = s.actors.hero;
    const door = ROOMS[hero.pos.room]?.doors.find((d) => d.to === 'main_arena');
    if (!door) return;
    Sound.se('doorOpen');
    enterDoor(s, hero, door);
    reopen = null;
  };
  const openRoom = async (roomId: string) => {
    const r = roomById(roomId);
    if (!r || !room || room.id !== roomId) {
      toast(t('hall.mk.roomEmpty', { room: r?.name ?? '' }), 'info', 2600);
      return;
    }
    const arrived = () => room!.members.filter((m) => s.actors[m].pos.room === MEETING_MAPS[roomId]);
    await new Promise<void>((resolve) => {
      let layer: Layer;
      let closed = false;
      const people = h('div', { class: 'strat-room-people' });
      const menu = h('div', { class: 'talk-menu strat-room-menu' });
      const text = h('div', { class: 'dlg-text strat-room-text' });
      const close = () => { if (closed) return; closed = true; clearInterval(iv); closeLayer(layer); if (menuClose === close) menuClose = null; G.heroBusy = false; resolve(); };
      menuClose = close;
      reopen = () => { if (!menuClose && s.actors.hero.pos.room === MEETING_MAPS[roomId]) void openRoom(roomId); };
      const build = () => {
        clear(people); clear(menu);
        const here = arrived();
        for (const id of here) people.append(h('div', { class: 'strat-person' }, bust(id, 'normal', 'strat-bust'), h('b', null, shortName(s, id))));
        const coming = room!.members.filter((m) => !here.includes(m));
        if (coming.length) people.append(h('div', { class: 'strat-coming dim' }, t('strat.coming', { names: coming.map((x) => shortName(s, x)).join(t('eng.listSep')) })));
        menu.append(button(t('hall.mk.roomSwapAll'), async () => {
          const v = view();
          const pick = await choose<number | null>(t('hall.mk.roomSwapAll'), t('hall.mk.swapText'), [...v.cards.map((c, i) => ({ label: t('hall.mk.showCard', { good: gname(c.good), v: sgn(c.value) }), value: i as number | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
          if (pick === null || closed || st().phase !== 'talk') return;
          const lines: string[] = [];
          for (const id of arrived()) {
            if (!canOffer(st(), 'hero', { kind: 'swap', to: id, give: [pick] })) { lines.push(`${shortName(s, id)}「${mkLine(id, 'ask_again')}」`); continue; }
            const before = st().offers.length;
            submit({ t: 'swap', to: id, give: [pick] });
            const o = st().offers[before];
            if (o) lines.push(`${shortName(s, id)}「${replyText(o)}」`);
          }
          // 何人かの返事は 1 人ずつ、押して次へ（2026-12-19 本人「全セリフ」）
          void lineSeq(text)(lines.length ? lines : [t('strat.nobody')]);
          build();
        }, { small: true, disabled: !here.length }));
        for (const id of here) menu.append(button(t('hall.mk.roomTalk', { name: shortName(s, id) }), async () => { await G.ui.talkTo(id, { match: slot }); if (!closed) build(); }, { small: true }));
        menu.append(button(t('strat.leaveRoom'), () => { close(); exitRoom(); }, { kind: 'ghost', small: true }));
      };
      const iv = setInterval(() => { if (!closed) build(); }, 1500);
      const elRoom = h('div', { class: 'overlay strat-room dlg-screen' },
        h('div', { class: 'strat-room-title' }, h('b', null, r.name), h('span', { class: 'dim small' }, t('strat.roomNote'))),
        // 「閉じる（部屋に残る）」は並びではなく丸い ×。置き場所はコマンドの並びのすぐ右（2026-12-03 本人の指示）
        people, talkCmdRow(menu, closeX(t('strat.closeMenu'), close, 'talk-x')), h('div', { class: 'dlg-box strat-room-box' }, text));
      text.textContent = arrived().length ? t('strat.roomHello') : t('strat.roomWait');
      G.heroBusy = true;
      layer = openLayer(elRoom, { pausesClock: false, name: 'hallRoom', onCancel: close });
      build();
    });
  };

  return {
    title: () => eng.stage(st()).label,
    notes: (queued = []) => {
      const v = view();
      const lines: string[] = [];
      for (const id of npcs) if (toHero(id).length && !queued.includes(id)) lines.push(t('hall.mk.coming', { name: shortName(s, id) }));
      if (room) lines.push(t('strat.goRoom', { room: roomById(room.id)?.name ?? '', names: room.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }));
      if (!lines.length) lines.push(t('hall.mk.lead', { n: v.cards.length }));
      return lines;
    },
    move,
    approach,
    wants: (npc) => toHero(npc).length > 0,
    talk,
    opening: (npc, api) => answerOffers(npc, api),
    room: openRoom,
    leaveRoom: () => { menuClose?.(); reopen = null; },
    reopenRoom: () => reopen?.(),
    ready: () => submit({ t: 'ready' }),
    isReady: () => !!st().ready.hero,
    unready: () => submit({ t: 'unready' }),
    waitingFor: () => st().players.filter((p) => p !== 'hero' && !st().ready[p]).length,
  };
}
