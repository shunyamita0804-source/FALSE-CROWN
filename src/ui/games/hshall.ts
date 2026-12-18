/**
 * クラウン・ハイスト（試作）の「会場の時間」（ui/hall.ts の競技ごとの部品）。毎手、行動を決めるまでホールを歩ける。
 *
 * - 自動の時間切れは無い（本人承認の試作仕様）。主人公が「準備完了」を押すまで手は進まない。NPC も主人公の確定の前に手番を消費しない。
 * - ホールに模型卓と操作卓が競技の時だけ置かれる（data/match_furniture.json、建物担当の納品 heist_props_v1）。調べると盤面（行動の選択）が開く。
 *   帯の「操作卓（盤面）」からも開ける（毎手ホールを歩くことを強制しない）。
 * - 会話：同じ陣営の人に、区域・顔を押して短い提案（hstalk.ts）。会議室へ誘えば、部屋で何人かと順に話せる。
 * - NPC は方針（誰に何を持ちかけるか）を決めた後、相手の所へ歩いて話す。主人公への話は主人公の所へ来て話しかける（1 手に 2 回まで）。
 *   NPC 同士の話の中身は聞こえない（誰と誰が話したかは見える）。
 * - 主人公が準備完了を押すと、NPC は聞いた話・約束を材料に最終の行動を決め（主人公の入力は見ない）、全員そろって解決する。
 * - ホールのスクリーンには、競技名・手数・両陣営・搬出数・前の手の確定結果だけを映す（入力前の行動や密談は映さない）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { zoneName } from '../../core/heist_social';
import { buildCtx } from '../../core/runner';
import { rngOf, shortName } from '../../core/state';
import { consultScore, roomById, STRATEGY_ROOMS, type StrategyRoom } from '../../core/strategy';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { HS, HS_CONF, isExit, isVault, LOOT_TOTAL, type HsState, type HsView, type Zone } from '../../matches/hs';
import { say } from '../../npc/lines';
import { ROOMS } from '../../world/maps';
import { distToMeeting, isMeetingRoom, MEETING_CAPACITY, MEETING_MAPS, walkOutOfMeeting, walkToMeeting, settled as meetingSettled } from '../../world/meeting';
import { dirTo, enterDoor, moveActor, setPathTo, speedOf } from '../../world/sim';
import { bust, face } from '../art';
import { button, choose, clear, closeLayer, closeX, h, openLayer, talkCmdRow, toast, type Layer } from '../dom';
import { nearHero, type HallCommand, type HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import { setScreenProvider, setWorldPanel } from '../worldscreen';
import { actLabel, POS, turnLines } from './hs';
import { heistTalk } from './hstalk';

/** 1 手に NPC が主人公へ話しかけに来る回数の上限（ほかの話は、こちらから話しかければ「答える」で聞ける） */
const MAX_APPROACH = 2;

/** ホールのスクリーン：公開されている情報だけ */
function screenBoard(slot: MatchSlot, ui: MatchUi): HTMLElement {
  const v = HS.view(slot.state as HsState, 'spectator') as HsView;
  const L = v.log[v.log.length - 1];
  return h('div', { class: 'hs-screen' },
    h('div', { class: 'hs-screen-title' }, HS.name),
    h('div', { class: 'hs-screen-row' },
      h('b', null, t('hs.turnOf', { n: Math.min(v.turn + 1, v.turns), max: v.turns })),
      h('span', { class: 'guard' }, t('hs.side.guard'), ' ', String(v.players.filter((p) => v.side[p] === 'guard').length)),
      h('span', { class: 'intruder' }, t('hs.side.intruder'), ' ', String(v.players.filter((p) => v.side[p] === 'intruder').length)),
      h('b', { class: 'deliv' }, t('hs.delivered', { n: v.delivered, need: v.need, total: LOOT_TOTAL }))),
    L ? h('div', { class: 'hs-screen-log' }, h('small', null, t('hs.lastTurn', { n: L.turn + 1 })), turnLines(L, ui).slice(0, 4)) : h('div', { class: 'hs-screen-log dim' }, t('hs.screenStart')));
}

/**
 * 模型卓の上の模型（公開の情報だけ：駒の位置・金庫の開き具合・残りの盗品・搬出数）。誰が運んでいるかは出さない。
 * 主人公の駒だけ白く光らせる。顔の判別は操作卓（盤面）で。
 */
function modelBoard(slot: MatchSlot): HTMLElement {
  const v = HS.view(slot.state as HsState, 'spectator') as HsView;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  for (const [a, b] of HS_CONF.edges as [Zone, Zone][]) {
    const [x1, y1] = POS[a];
    const [x2, y2] = POS[b];
    for (const cls of ['u', '']) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', (a === 'W' && b === 'E') || (a === 'E' && b === 'W') ? `M${x1},${y1} Q50,98 ${x2},${y2}` : `M${x1},${y1} L${x2},${y2}`);
      if (cls) path.setAttribute('class', cls);
      svg.append(path);
    }
  }
  const zones = (Object.keys(POS) as Zone[]).map((z) => {
    const ppl = v.players.filter((p) => v.pos[p] === z);
    const kids: HTMLElement[] = [];
    if (isVault(z)) kids.push(h('div', { class: 'hsm-loot' }, v.loot.filter((l) => l.home === z).map((l) => h('i', { class: l.at === 'vault' ? '' : 'gone' }, '◆'))));
    kids.push(h('div', { class: 'hsm-ppl' }, ppl.map((p) => h('i', { class: `hsm-p ${v.side[p]}${p === 'hero' ? ' me' : ''}${v.detained[p] > 0 || v.escort[p] > 0 ? ' held' : ''}` }))));
    return h('div', { class: `hsm-z${isVault(z) ? ' vault' : isExit(z) ? ' exit' : ' corr'}${isVault(z) && v.vault[z].open ? ' open' : ''}`, style: `left:${POS[z][0]}%;top:${POS[z][1]}%` }, kids);
  });
  return h('div', { class: 'hsm' }, svg, zones, h('b', { class: 'hsm-out' }, h('i', null, '◆'), ` ${v.delivered}/${v.need}`));
}

/** 模型卓（data/match_furniture.json の hs_model、建物担当 heist_props_v1）の天板の位置（ワールド座標）。納品の overlay_top_rect を絵で測り直した */
// 2026-12-01 本人「運ばれてくる机をもっと大きく、存在感がない」で模型卓を元絵の原寸（240×180 → 480×360）にしたので、天板も同じ割合で広げた
const MODEL_TOP = { x: 933, y: 604, w: 424, h: 132 };
/** 模型卓のまわりの立ち位置（マス）。手前の列 7・奥の列 5。用の済んだ NPC はここに集まる */
const TABLE_RING = [14, 15, 16, 17, 18, 19, 20].map((x) => ({ x, y: 13 })).concat([15, 16, 17, 18, 19].map((x) => ({ x, y: 8 })));
const TABLE_CENTER = { x: 18, y: 11 };

export function hsHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as HsState;
  const view = () => HS.view(st(), 'hero') as HsView;
  const turn = st().turn;
  const live = () => st().phase === 'act' && st().turn === turn;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  /** 模型卓・操作卓を調べられるようにする（競技の間だけ）。スクリーンに公開の情報を映す */
  s.flags.hsLive = true;
  setScreenProvider('main_arena', () => (G.hall?.slot === slot ? { key: `hs:${st().turn}:${st().phase}:${st().log.length}`, build: () => screenBoard(slot, ui) } : null));
  // 模型卓の上に、本物の模型のように駒を並べる（競技の間だけ）
  setWorldPanel('hs_model', { room: 'main_arena', rect: MODEL_TOP, base: { w: 600, h: 230 }, tilt: 28, get: () => (G.hall?.slot === slot || (slot.state as HsState).phase !== 'done' && s.flags.hsLive ? { key: `hsm:${st().turn}:${st().phase}:${st().log.length}`, build: () => modelBoard(slot) } : null) });
  let came = 0;
  const talk = heistTalk(slot, ui, { alive: live });
  /** NPC から主人公への、まだ届けていない話 */
  const toHero = (npc: CharId) => st().offers.filter((o) => o.turn === turn && o.from === npc && o.to === 'hero' && !o.delivered && o.reply === 'pending');
  const toNpc = (npc: CharId) => st().offers.filter((o) => o.turn === turn && o.from === npc && o.to !== 'hero');
  const visited = new Set<number>();
  const goals = new Map<NpcId, { x: number; y: number }>();
  const chat = new Map<NpcId, NpcId | null>();
  const hashOf = (id: string) => { let x = turn + 17; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  let room: { id: string; members: NpcId[] } | null = null;

  const move = (dt: number) => {
    if (!live()) return;
    const hero = s.actors.hero.pos;
    for (const id of npcs) {
      const a = s.actors[id];
      if (room?.members.includes(id)) { if ((a.busyUntil ?? 0) <= s.simTime) walkToMeeting(s, a, room.id, dt); continue; }
      if (isMeetingRoom(a.pos.room)) { walkOutOfMeeting(s, a, dt); continue; }
      if (a.pos.room !== 'main_arena') continue;
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      let goal: { x: number; y: number } | null = null;
      let faceTo: { x: number; y: number } | null = null;
      if (toHero(id).length && came < MAX_APPROACH && s.actors.hero.pos.room === 'main_arena') {
        faceTo = hero;
        const hh = s.actors.hero;
        const d = Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y);
        // 主人公が歩いている間は、近くで追い回さない（道をふさがない）
        if ((hh.step || hh.moving) && d <= 4) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y); } moveActor(s, a, dt, speedOf(id)); continue; }
        goal = { x: hero.x + (a.pos.x <= hero.x ? -1 : 1), y: hero.y };
      } else {
        const o = toNpc(id).find((x) => !visited.has(x.id) && s.actors[x.to]?.pos.room === a.pos.room);
        if (o) {
          const b = s.actors[o.to].pos;
          goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
          faceTo = b;
          if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
            visited.add(o.id);
            a.busyUntil = s.simTime + 2500;
            s.actors[o.to].busyUntil = Math.max(s.actors[o.to].busyUntil ?? 0, s.simTime + 2500);
            a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
            continue;
          }
        } else if (!chat.has(id)) {
          // 用の無い人も、同じ陣営の誰かの所へ様子を見に行く（1 手に 1 回）
          const mates = npcs.filter((x) => x !== id && st().side[x] === st().side[id]);
          chat.set(id, mates.length && hashOf(id) % 3 !== 0 ? mates[hashOf(id) % mates.length] : null);
        } else if (chat.get(id) === null) {
          // 用が済んだら模型卓のまわりに集まって、手を決める（2026-12-01 本人「みんなで机を囲む」）
          const ring = TABLE_RING[npcs.indexOf(id) % TABLE_RING.length];
          goal = ring;
          faceTo = TABLE_CENTER;
          if (a.pos.x === ring.x && a.pos.y === ring.y) { if (!a.step) a.pos.dir = ring.y < TABLE_CENTER.y ? 'down' : 'up'; moveActor(s, a, dt, speedOf(id)); continue; }
        } else {
          const to = chat.get(id);
          if (to && s.actors[to].pos.room === a.pos.room) {
            const b = s.actors[to].pos;
            goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
            faceTo = b;
            if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) { chat.set(id, null); a.busyUntil = s.simTime + 2000; a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y); continue; }
          }
        }
      }
      if (goal) {
        const prev = goals.get(id);
        const at = a.pos.x === goal.x && a.pos.y === goal.y;
        if (!at && !a.step && (!a.path.length || !prev || Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) > 1)) {
          if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
          else if (faceTo) setPathTo(s, a, faceTo.x, faceTo.y + (a.pos.y <= faceTo.y ? -1 : 1));
        }
        if (at && !a.step && faceTo) a.pos.dir = dirTo(a.pos.x, a.pos.y, faceTo.x, faceTo.y);
      }
      moveActor(s, a, dt, speedOf(id));
    }
  };

  const approach = (): NpcId | null => {
    if (!live() || came >= MAX_APPROACH) return null;
    for (const id of npcs) {
      if (!toHero(id).length || (s.actors[id].busyUntil ?? 0) > s.simTime || !nearHero(id, 2)) continue;
      for (const o of toHero(id)) HS.submit(st(), id, { t: 'deliver', offer: o.id });
      came++;
      return id;
    }
    return null;
  };

  /** 誘う部屋：もう使っている部屋があればそこ。無ければ、2 人の歩く距離が短い部屋 */
  const roomFor = (npc: NpcId): StrategyRoom | null => {
    if (room) return room.members.length >= MEETING_CAPACITY - 1 ? null : roomById(room.id) ?? null;
    const d = (id: CharId, r: StrategyRoom) => distToMeeting(s, id, r.id);
    return [...STRATEGY_ROOMS].sort((a, b) => d('hero', a) + d(npc, a) - d('hero', b) - d(npc, b))[0] ?? null;
  };

  const commands = (npc: NpcId): HallCommand[] => {
    // 会話を開いた時、届けていない話があれば先に届ける（こちらから話しかけた時も「答える」で聞ける）
    for (const o of toHero(npc)) HS.submit(st(), npc, { t: 'deliver', offer: o.id });
    const out = talk.commands(npc);
    if (st().side[npc] === st().side.hero && live()) out.push({
      label: t('hs.cmd.room'), icon: 'contract', disabled: !!room?.members.includes(npc),
      run: (api) => {
        const r = roomFor(npc);
        if (!r) { api.say(t('strat.full')); return; }
        if (consultScore(s, slot, npc, 'hero') + rngOf(s).gauss(0, 4) < 2) { api.say(say(s, npc, 'consult_no')); return; }
        room ??= { id: r.id, members: [] };
        room.members.push(npc);
        api.say(`${say(s, npc, 'consult_yes')}\n${t('strat.walkThere', { room: r.name, where: t(`strat.where.${r.id}`) })}`);
      },
    });
    return out;
  };

  let menuClose: (() => void) | null = null;
  let reopen: (() => void) | null = null;
  const exitRoom = () => {
    const hero = s.actors.hero;
    const door = ROOMS[hero.pos.room]?.doors.find((d) => d.to === 'main_arena');
    if (!door) return;
    Sound.se('doorOpen');
    enterDoor(s, hero, door);
    reopen = null;
  };
  /** 会議室：誘った人が着いたら、順に話す・盤面を見ながら相談する */
  const openRoom = async (roomId: string) => {
    const r = roomById(roomId);
    if (!r || !room || room.id !== roomId) { toast(t('hs.roomEmpty', { room: r?.name ?? '' }), 'info', 2600); return; }
    const arrived = () => room!.members.filter((m) => s.actors[m].pos.room === MEETING_MAPS[roomId]);
    await new Promise<void>((resolve) => {
      let layer: Layer;
      let closed = false;
      const people = h('div', { class: 'strat-room-people' });
      let speaking: string | null = null;
      const menu = h('div', { class: 'talk-menu strat-room-menu' });
      const text = h('div', { class: 'dlg-text strat-room-text' });
      const close = () => { if (closed) return; closed = true; clearInterval(iv); closeLayer(layer); if (menuClose === close) menuClose = null; G.heroBusy = false; resolve(); };
      menuClose = close;
      reopen = () => { if (!menuClose && s.actors.hero.pos.room === MEETING_MAPS[roomId]) void openRoom(roomId); };
      // 顔ぶれ・着席・相手の位置が変わった時だけ作り直す（1.5 秒ごとに作り直すと、押した瞬間にボタンが差し替わって押せないことがあった）
      let lastKey = '';
      const build = (force = true) => {
        const here = arrived();
        const key = [live(), speaking, ...room!.members.map((m) => `${m}:${here.includes(m)}:${meetingSettled(s, m, roomId)}:${st().pos[m]}`)].join('|');
        if (!force && key === lastKey) return;
        lastKey = key;
        clear(people); clear(menu);
        for (const id of here) people.append(h('div', { class: `strat-person${speaking === id ? ' speaking' : ''}`, 'data-id': id }, bust(id, 'normal', 'strat-bust'), h('b', null, shortName(s, id)), h('small', { class: 'dim' }, zoneName(st().pos[id]))));
        const coming = room!.members.filter((m) => !here.includes(m));
        if (coming.length) people.append(h('div', { class: 'strat-coming dim' }, t('strat.coming', { names: coming.map((x) => shortName(s, x)).join(t('eng.listSep')) })));
        // みんなで相談：誘った人が全員着いて席に座ったら、同じ作戦を全員にまとめて持ちかけられる（2026-12-01 本人）
        if (here.length >= 2) {
          // 席が 4 つなので、5 人目からは立ち位置に着いたら揃ったことにする
          const seated = !coming.length && here.every((m) => meetingSettled(s, m, roomId));
          const g = button(t('hs.group.btn'), async () => {
            const said: string[] = [];
            await talk.groupPropose(here, (who, line) => {
              said.push(t('hs.group.said', { name: shortName(s, who), line }));
              // 箱には今話している人の 1 文だけ（2026-12-19 本人「2行出てるの嫌です」）
              text.textContent = said[said.length - 1];
              speaking = who;
              for (const el of people.querySelectorAll('.strat-person')) el.classList.toggle('speaking', el.getAttribute('data-id') === who);
            });
            speaking = null;
            if (!closed) build();
          }, { small: true, kind: seated ? 'primary' : undefined });
          g.disabled = !seated || !live();
          if (!seated) g.title = t('hs.group.wait');
          menu.append(g);
        }
        for (const id of here) menu.append(button(t('hall.mk.roomTalk', { name: shortName(s, id) }), async () => { await G.ui.talkTo(id, { match: slot }); if (!closed) build(); }, { small: true }));
        menu.append(button(t('strat.leaveRoom'), () => { close(); exitRoom(); }, { kind: 'ghost', small: true }));
      };
      const iv = setInterval(() => { if (!closed) build(false); }, 1500);
      const elRoom = h('div', { class: 'overlay strat-room dlg-screen' },
        h('div', { class: 'strat-room-title' }, h('b', null, r.name), h('span', { class: 'dim small' }, t('hs.roomNote'))),
        // 「閉じる（部屋に残る）」は並びではなく丸い ×。置き場所はコマンドの並びのすぐ右（2026-12-03 本人の指示）
        people, talkCmdRow(menu, closeX(t('strat.closeMenu'), close, 'talk-x')), h('div', { class: 'dlg-box strat-room-box' }, text));
      text.textContent = arrived().length ? t('strat.roomHello') : t('strat.roomWait');
      G.heroBusy = true;
      layer = openLayer(elRoom, { pausesClock: false, name: 'hallRoom', onCancel: close });
      build();
    });
  };

  /** 主人公の確定の後：NPC が聞いた話と約束を材料に最終の行動を決め、準備完了にする（主人公の入力は見ない） */
  const releaseAll = () => {
    for (const id of npcs) {
      if (!live()) return;
      const wait = new Set(HS.waiting?.(st()) ?? []);
      if (!wait.has(id)) continue;
      const mv = HS.ai(HS.view(st(), id), buildCtx(s, id, 'hs', rngOf(s)));
      if (mv.t === 'final' && HS.validate(st(), id, { t: 'act', a: mv.a })) HS.submit(st(), id, { t: 'act', a: mv.a });
      ui.release?.(id);
    }
  };

  return {
    title: () => HS.stage(st()).label,
    timeText: () => t('hs.turnsLeft', { n: HS_CONF.turns - turn }),
    screenLabel: t('hs.consoleBtn'),
    screenPrimary: true,
    screenAtTable: true,
    quietStart: 6000,
    quietGap: 8000,
    pick: () => {
      const a = view().myAct;
      return { label: `${t('hs.my')}：${actLabel(ui, a)}`, cls: a ? 'set' : 'none' };
    },
    readyText: t('hs.readyText'),
    readyGuard: async () => {
      if (view().myAct || !HS.view(st(), 'hero').players) return 'ok';
      // 手は机（模型卓・操作卓）まで行って決める。ここから盤面は開かない
      const r = await choose<'screen' | 'wait' | 'cancel'>(t('hs.noActTitle'), t('hs.noActTextTable'), [
        { label: t('hs.goTable'), value: 'cancel', kind: 'primary' },
        { label: t('hs.waitReady'), value: 'wait' },
        { label: t('common.cancel'), value: 'cancel' },
      ], { pauses: false, cancel: 'cancel' });
      if (r === 'wait') { ui.submit({ t: 'act', a: { k: 'wait' } }); return 'ok'; }
      return r;
    },
    notes: () => {
      const lines: string[] = [];
      const v = view();
      if (!v.myAct) lines.push(t('hs.noteLead'));
      if (came < MAX_APPROACH) for (const id of npcs) if (toHero(id).length) lines.push(t('hs.coming', { name: shortName(s, id) }));
      for (const id of npcs) if (talk.inbox(id).length) lines.push(t('hs.waitingAnswer', { name: shortName(s, id) }));
      // 相手の陣営と話した人は皆に見える（中身は見えない。密告の疑い）
      const met = Object.entries(v.contact ?? {}).filter(([q, n]) => n > 0 && q !== 'hero').map(([q]) => shortName(s, q as CharId));
      if (met.length) lines.push(t('hs.contact', { names: met.join(t('eng.listSep')) }));
      if (room) lines.push(t('strat.goRoom', { room: roomById(room.id)?.name ?? '', names: room.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }));
      return lines;
    },
    move,
    approach,
    talk: commands,
    opening: (npc, api) => talk.answer(npc, api),
    room: openRoom,
    leaveRoom: () => { menuClose?.(); reopen = null; },
    reopenRoom: () => reopen?.(),
    ready: () => {
      ui.submit({ t: 'ready' });
      releaseAll();
    },
    isReady: () => !!st().ready.hero && live(),
    waitingFor: () => npcs.filter((p) => !st().ready[p]).length,
  };
}

void face;
