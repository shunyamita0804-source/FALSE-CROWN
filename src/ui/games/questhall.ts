/**
 * クラウン・クエストの「会場の時間」（ui/hall.ts の競技ごとの部品。docs/quest.md）。
 *
 * - 30 分、実時間。全員が中央広場から始め、A・B・C の 3 室を自分の足で回る（端末の中だけでは解けない）。
 * - A：書斎の家具 18 か所を調べて手がかりを集め、奥の金庫で 8 枚の絵を並べて答える。
 * - B：色と数字の床を実際に歩く。踏んだ 1 歩が法則に合わなければ、約 1 秒で入口へ戻る。必須 2 マスを通って出口から出れば鍵。
 *   床の上では人どうしがぶつからない（順番待ちなし。maps の ghost）。斜めには歩けない（grid4）。
 * - C：研究室の天秤の台（12 台、誰が使っても空いている）で量り、中央のガラスの台で答える。
 * - NPC は競技の CPU（matches/quest.ts）の行き先へ実際に歩き、着いてから調べる・量る・踏む。
 * - 会話は 4 つ：会話・聞く・教える・協力（手分け・答えを渡す）。本当のことも嘘も言える。
 * - 3 つの鍵を集めた人は退出する（ゲームホールへ歩いて戻る）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { isTrueAlly } from '../../core/friendship';
import { rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { DURATION_MS, QC, fullInfo, isOut, makeInfo, makePact, questTick, receiveInfo, wantsToLie, type QEnv, type QLog, type QuestState, type QuestView } from '../../matches/quest';
import { B_COLORS, C_IDS } from '../../matches/quest_gen';
import { B_CELL, B_COLS, B_ORIGIN, B_ROWS, B_START, Q_KEYS, Q_ROOM, bCellAt, isQuestRoom, keyOfRoom, type Loc, type QKey } from '../../matches/quest_places';
import { dirTo, moveActor, placeIn, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { canvasImage, setWorldCanvas } from '../worldcanvas';
import { assetUrl } from '../../assets/registry';
import { choose, h, toast } from '../dom';
import { closeTalkLayers, nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { closeQuestPanel, openCDevice, openSafe, openScale, showFind } from './quest';
import { B_HEX, drawShape, logView } from './questart';

const NP = QC.npc as unknown as Record<string, number | number[]>;
const md = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const pct = (v: number | undefined) => (v ?? 50) / 100;

export function questHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as QuestState;
  const view = () => ui.engine.view(slot.state, 'hero') as QuestView;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const nm = (id: CharId) => shortName(s, id);
  const hero = () => s.actors.hero;

  // ---------- 時間と CPU ----------
  /** 歩いて着いたか（行き先のマスに立った。人のいる所は 1 マス手前でよい。届けに行く時は相手の 2 マス以内） */
  const env: QEnv = {
    arrived(id, goal) {
      const a = s.actors[id];
      const br = st().brain[id];
      if (!a || !br) return true;
      const act = br.act;
      if (act?.k === 'deliver') {
        const to = s.actors[act.to];
        if (to && a.pos.room === to.pos.room && md(a.pos, to.pos) <= 2 && !a.step) { br.goal = { room: a.pos.room, x: a.pos.x, y: a.pos.y }; return true; }
      } else if (a.pos.room === goal.room && !a.step) {
        const d = md(a.pos, goal);
        const exact = act?.k === 'bStep' || act?.k === 'bEnter';
        if (d === 0 || (!exact && d <= 1 && !a.path.length && !a.route.length)) return true;
      }
      // 道に迷った（家具や人で行けない）：見積もりから 25 秒で、その場所へ移す
      if (st().t > br.arriveAt + 25_000) {
        placeIn(s, id, goal.room, goal);
        return true;
      }
      return false;
    },
  };
  /** 歩かせている行き先（同じ行き先の道を毎コマ作り直さない） */
  const going = new Map<NpcId, string>();
  const repathAt = new Map<NpcId, number>();
  const walkTo = (id: NpcId, goal: Loc, force = false) => {
    const a = s.actors[id];
    const key = `${goal.room}:${goal.x}:${goal.y}`;
    const idle = !a.step && !a.path.length && !a.route.length;
    const at = a.pos.room === goal.room && a.pos.x === goal.x && a.pos.y === goal.y;
    if (at) return;
    if (going.get(id) === key && !idle && !force) return;
    if (going.get(id) === key && idle && (repathAt.get(id) ?? 0) > st().t) return;
    going.set(id, key);
    repathAt.set(id, st().t + 1500);
    if (a.pos.room === goal.room) setPathTo(s, a, goal.x, goal.y);
    else setRouteTo(s, a, goal.room, { x: goal.x, y: goal.y });
  };

  /** 床で外れた人を、少し後に入口へ戻す（主人公は操作を止める） */
  const backAt = new Map<CharId, number>();
  let heroFailing = false;
  const handleFx = () => {
    const fx = st().fx;
    while (fxSeen < fx.length) {
      const e = fx[fxSeen++];
      if (e.k === 'bfail') {
        backAt.set(e.who, performance.now() + Number(QC.provisional.b.failMs));
        if (e.who === 'hero') { heroFailing = true; G.heroBusy = true; Sound.se('error'); }
      } else if (e.k === 'bok' && e.who === 'hero') Sound.se('tick');
      else if (e.k === 'key' && e.who === 'hero') {
        Sound.se('result');
        toast(t('quest.gotKey', { k: e.room ?? '' }), 'good', 3200);
      } else if (e.k === 'left' && e.who !== 'hero') {
        // 3 つの鍵を集めた人は、ゲームホールへ戻る
        toast(t('quest.note.finished', { name: nm(e.who) }), 'info', 3000);
      }
    }
    const now = performance.now();
    for (const [id, at] of backAt) {
      if (now < at) continue;
      backAt.delete(id);
      const a = s.actors[id];
      if (!a || a.pos.room !== Q_ROOM.B) { if (id === 'hero') { heroFailing = false; G.heroBusy = false; } continue; }
      placeIn(s, id, Q_ROOM.B, B_START);
      a.pos.dir = 'up';
      if (id === 'hero') { heroFailing = false; G.heroBusy = false; lastHeroKey = ''; }
      else { const br = st().brain[id]; if (br) br.at = { room: Q_ROOM.B, ...B_START }; going.delete(id as NpcId); }
    }
  };
  let fxSeen = st().fx.length;

  /** 主人公の足元：B の床を踏んだら 1 歩として判定する */
  let lastHeroKey = '';
  const heroStep = () => {
    const p = hero().pos;
    st().heroRoom = p.room;
    const hb = st().brain.hero;
    if (hb) hb.at = { room: p.room, x: p.x, y: p.y };
    const key = `${p.room}:${p.x}:${p.y}`;
    if (key === lastHeroKey || heroFailing || hero().step) return;
    lastHeroKey = key;
    if (p.room !== Q_ROOM.B || isOut(st(), 'hero')) return;
    const c = bCellAt(p.x, p.y);
    const run = st().p.hero.bRun;
    if (c === -1) { if (!run.on || run.at !== -1) ui.submit({ t: 'bStep', to: -1 }); }
    else if (c >= 0) ui.submit({ t: 'bStep', to: c });
    else if (c === -2) { if (run.on) ui.submit({ t: 'bStep', to: -2 }); }
    else if (run.on) ui.submit({ t: 'bStep', to: -9 });
  };

  // ---------- 手分けを持ちかけに来る人（始まりに、主人公を信頼している 2 人まで） ----------
  const proposers = new Set<NpcId>();
  let proposersPicked = false;
  const pickProposers = () => {
    proposersPicked = true;
    const r = rngOf(s);
    const cand = npcs
      .filter((id) => !st().brain[id]?.pact)
      .map((id) => ({ id, v: (isTrueAlly(s, id) ? 100 : st().brain[id].trust.hero ?? 50) + pct(NPC_BY_ID[id].personality.initiative) * 20 + r.next() * 10 }))
      .filter((x) => x.v >= 66)
      .sort((a, b) => b.v - a.v)
      .slice(0, 2);
    for (const c of cand) {
      proposers.add(c.id);
      // 主人公のところへ歩いて来る間は、競技の行動を始めない
      st().brain[c.id].busy = Math.max(st().brain[c.id].busy, 24_000);
    }
  };

  // ---------- 退出した人 ----------
  const exited = new Set<NpcId>();

  const move = (dt: number) => {
    // 競技の時計は帯の残り時間に合わせる（会話・装置の画面を開いていても実時間で進む）
    const target = Math.min(DURATION_MS, DURATION_MS - Math.max(0, slot.stageLeft));
    heroStep();
    if (target > st().t) questTick(st(), target - st().t, env);
    if (!proposersPicked && st().t > 0) pickProposers();
    handleFx();
    for (const id of npcs) {
      const a = s.actors[id];
      if (!a) continue;
      const br = st().brain[id];
      if (isOut(st(), id) || st().p[id].left) {
        if (!exited.has(id)) { exited.add(id); setRouteTo(s, a, 'main_arena', { x: 8 + (exited.size * 3) % 30, y: 12 }); }
        moveActor(s, a, dt, speedOf(id));
        continue;
      }
      if (backAt.has(id)) continue;
      if (proposers.has(id) && st().t < 24_000) {
        const hp = hero().pos;
        if (a.pos.room === hp.room && md(a.pos, hp) > 1) walkTo(id, { room: hp.room, x: hp.x + (a.pos.x <= hp.x ? -1 : 1), y: hp.y });
        else if (a.pos.room === hp.room) a.pos.dir = dirTo(a.pos.x, a.pos.y, hp.x, hp.y);
      } else if (proposers.has(id)) proposers.delete(id);
      else if (br?.act?.k === 'deliver') {
        const to = s.actors[br.act.to];
        if (to) walkTo(id, { room: to.pos.room, x: to.pos.x, y: to.pos.y + 1 }, (repathAt.get(id) ?? 0) <= st().t);
      } else if (br?.goal) walkTo(id, br.goal);
      moveActor(s, a, dt, speedOf(id));
    }
  };

  // ---------- B の床（色・数字・柵・入口と出口。自分の必須マスに印）。1 マス＝2×2 歩の大きいマス ----------
  const T = 64;
  const S = T * B_CELL;
  const FW = (B_COLS * B_CELL + 2) * T;
  const FH = (B_ROWS * B_CELL + 2) * T;
  setWorldCanvas('quest_b_floor', {
    room: Q_ROOM.B,
    rect: { x: (B_ORIGIN.x - 1) * T, y: (B_ORIGIN.y - 1) * T, w: FW, h: FH },
    base: { w: FW, h: FH },
    depth: 1.5,
    get: () => {
      if (G.hall?.slot !== slot) return null;
      const q = st();
      const b = q.puzzle.b;
      const run = q.p.hero?.bRun;
      const req = b.req.hero ?? [];
      const flashes = q.bLast.filter((x) => !x.ok && q.t - x.t < 1400);
      const key = `qb:${run?.on}:${run?.at}:${run?.mask}:${flashes.map((x) => `${x.cell}@${x.t}`).join(',')}`;
      return {
        key,
        draw: (g) => {
          const ox = T;
          const oy = T;
          // 柵と入口・出口の門柱は部屋の絵に描いてある（quest_b、2026-12-04）
          const at = (i: number) => ({ cx: ox + (i % B_COLS) * S, cy: oy + Math.floor(i / B_COLS) * S });
          // 正式の絵（UI 担当 quest_b_ui_v1、2026-12-04）。読み込み前は色の板を描く
          const im = (n: string) => canvasImage(assetUrl(`ui/v11/quest/${n}`));
          const cellIm = B_COLORS.map((c) => im(`qb_cell_${c}`));
          const needIm = im('qb_cell_need');
          const failIm = im('qb_cell_fail');
          // マス（大きい色の板。左上に色の形、真ん中に数字）
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          b.cells.forEach((cell, i) => {
            const { cx, cy } = at(i);
            const tile = cellIm[cell.c];
            if (tile) g.drawImage(tile, cx, cy, S, S);
            else {
              g.fillStyle = B_HEX[cell.c];
              g.globalAlpha = 0.8;
              g.fillRect(cx + 5, cy + 5, S - 10, S - 10);
              g.globalAlpha = 1;
              g.strokeStyle = 'rgba(20,16,10,0.6)';
              g.lineWidth = 3;
              g.strokeRect(cx + 5, cy + 5, S - 10, S - 10);
              g.fillStyle = 'rgba(255,255,255,0.92)';
              drawShape(g, cell.c, cx + 26, cy + 26, 12);
              g.fill();
            }
            g.font = 'bold 60px sans-serif';
            g.lineWidth = 8;
            g.strokeStyle = 'rgba(0,0,0,0.75)';
            g.strokeText(String(cell.n), cx + S / 2, cy + S / 2 + 4);
            g.fillStyle = '#fff';
            g.fillText(String(cell.n), cx + S / 2, cy + S / 2 + 4);
          });
          // 自分の必須マス（金の枠と旗。通ったら緑）
          req.forEach((c, k) => {
            const { cx, cy } = at(c);
            const done = run?.on && run.mask & (1 << k);
            // まだ通っていない時は正式の印（金の枠と星のメダル）。通ったら緑の枠と ✓
            if (!done && needIm && req.length === 1) { g.drawImage(needIm, cx, cy, S, S); return; }
            g.strokeStyle = done ? 'rgba(120,230,140,0.98)' : 'rgba(255,214,90,0.98)';
            g.lineWidth = 8;
            g.strokeRect(cx + 2, cy + 2, S - 4, S - 4);
            g.fillStyle = done ? 'rgba(120,230,140,0.98)' : 'rgba(255,214,90,0.98)';
            g.beginPath(); g.arc(cx + S - 22, cy + 22, 15, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#2a1f0a'; g.font = 'bold 20px sans-serif'; g.fillText(done ? '✓' : req.length > 1 ? String(k + 1) : '★', cx + S - 22, cy + 23);
          });
          // 今いるマス
          if (run?.on && run.at >= 0) {
            const { cx, cy } = at(run.at);
            g.strokeStyle = 'rgba(120,220,255,0.95)';
            g.lineWidth = 6;
            g.strokeRect(cx + 12, cy + 12, S - 24, S - 24);
          }
          // 外れた 1 歩（赤く光る）
          for (const f of flashes) {
            if (f.cell < 0) continue;
            const { cx, cy } = at(f.cell);
            if (failIm) { g.drawImage(failIm, cx, cy, S, S); continue; }
            g.fillStyle = 'rgba(255,40,40,0.55)';
            g.fillRect(cx, cy, S, S);
          }
          // 入口（開始の数字）と出口（柵の切れ目。1 マス分の幅、高さ 1 歩）
          const label = (col: number, text: string, sub: string, color: string) => {
            const cx = ox + col * S;
            const cy = oy + B_ROWS * S;
            g.fillStyle = color;
            g.fillRect(cx + 4, cy + 4, S - 8, T - 8);
            g.fillStyle = '#fff';
            g.font = 'bold 30px sans-serif';
            g.fillText(text, cx + S / 2 - 22, cy + T / 2);
            g.font = 'bold 16px sans-serif';
            g.fillText(sub, cx + S / 2 + 24, cy + T / 2);
          };
          label(b.startCol, String(b.startNum), t('quest.b.inShort'), 'rgba(40,90,150,0.85)');
          label(b.goalCol, '⇩', t('quest.b.outShort'), 'rgba(40,120,70,0.85)');
        },
      };
    },
  });

  // ---------- 調べる（A の家具・金庫、C の天秤・ガラスの台） ----------
  const inspect = async (event: string) => {
    if (isOut(st(), 'hero')) return;
    const [kind, arg] = event.split(':');
    if (kind === 'quest_a_pt') await showFind(ui, Number(arg));
    else if (kind === 'quest_a_dev') await openSafe(ui);
    else if (kind === 'quest_c_st') await openScale(ui);
    else if (kind === 'quest_c_dev') await openCDevice(ui);
  };

  // ---------- 会話（4 つ：会話・聞く・教える・協力） ----------
  const askCd = new Map<string, number>();
  const taught = new Map<NpcId, number>();
  const pickRoom = (title: string, lead: string) => choose<QKey | null>(title, lead, [
    ...Q_KEYS.map((k) => ({ label: `${k}　${t(`quest.room.${k}`)}`, value: k as QKey | null })),
    { label: t('common.cancel'), value: null },
  ], { pauses: false, cancel: null });
  /** 届いた話を絵で見せる（端末のログにも残る） */
  const showGot = (title: string, items: QLog[]) => {
    if (!items.length) return;
    void choose<boolean>(title, h('div', { class: 'q-got' }, items.map((e) => logView(e, { compact: true })), h('small', { class: 'dim' }, t('quest.talk.toLog'))), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true });
  };
  const newLogs = (before: number) => (st().log.hero ?? []).filter((e) => e.id > before);
  const lastLogId = () => { const l = st().log.hero ?? []; return l.length ? l[l.length - 1].id : 0; };

  /** NPC が主人公に部屋 r のことを話す（話すか・本当か嘘かは CPU の性格と信頼しだい） */
  const npcShares = (npc: NpcId, r: QKey, bonus = 0): QLog[] | null => {
    const br = st().brain[npc];
    const ps = NPC_BY_ID[npc].personality;
    const tr = br.trust.hero ?? 50;
    const ally = isTrueAlly(s, npc);
    const recip = (taught.get(npc) ?? -1e9) > st().t - 60_000 ? 0.25 : 0;
    const coop = ally ? 1 : Math.min(0.92, Number(NP.shareChance) * (0.6 + tr / 100) * (0.7 + pct(ps.followership) * 0.6) * (1.2 - pct(ps.independence) * 0.5) + recip + bonus);
    if (!rngOf(s).chance(coop)) return null;
    const lie = wantsToLie(st(), npc, 'hero', ally);
    const n = lie ? 1 : 1 + Math.round((tr / 100) * Number(NP.shareMax));
    const before = lastLogId();
    const sent = new Set<string>();
    for (let k = 0; k < n; k++) {
      const info = makeInfo(st(), npc, r, lie, 'hero');
      if (!info || sent.has(JSON.stringify(info))) continue;
      sent.add(JSON.stringify(info));
      receiveInfo(st(), npc, 'hero', info, lie);
    }
    return newLogs(before);
  };

  const chat = (npc: NpcId, api: HallTalkApi) => {
    const br = st().brain[npc];
    const pact = br.pact?.with === 'hero';
    if (pact) api.say(t('quest.chat.pact', { room: br.pact!.room }));
    else if (br.room) api.say(t(`quest.chat.room${br.room}`));
    else api.say(t('quest.chat.idle'));
  };
  const ask = async (npc: NpcId, api: HallTalkApi) => {
    const r = await pickRoom(t('quest.ask.title', { name: nm(npc) }), t('quest.ask.lead'));
    if (!r) return;
    const k = `${npc}:${r}`;
    if ((askCd.get(k) ?? 0) > st().t) { api.say(t('quest.ask.again')); return; }
    askCd.set(k, st().t + 40_000);
    const got = npcShares(npc, r);
    if (got === null) { api.say(t('quest.ask.refuse')); return; }
    if (!got.length) { api.say(t('quest.ask.nothing')); return; }
    api.say(t('quest.ask.tell'));
    showGot(t('quest.ask.gotTitle', { name: nm(npc) }), got);
  };
  /** 主人公が言える話（自分のログの、その部屋の話。B の法則と C の重さはメモからも言える） */
  const tellables = (r: QKey): Omit<QLog, 'id' | 't' | 'src'>[] => {
    const v = view();
    const out: Omit<QLog, 'id' | 't' | 'src'>[] = [];
    const seen = new Set<string>();
    const push = (x: Omit<QLog, 'id' | 't' | 'src'>) => { const k = JSON.stringify(x); if (!seen.has(k)) { seen.add(k); out.push(x); } };
    for (const e of [...v.log].reverse()) {
      if (e.r !== r) continue;
      if (e.clue) push({ r, clue: e.clue, sure: true });
      else if (e.order && (e.ok || e.src === 'heard')) push({ r, order: e.order, sure: true });
      else if (e.mv) push({ r, mv: { ...e.mv, who: 'hero' }, sure: true });
      else if (e.rule) push({ r, rule: e.rule, sure: true });
      else if (e.wt) push({ r, wt: e.wt, sure: true });
      else if (e.w) continue;
    }
    if (r === 'B') B_COLORS.forEach((_, c) => { const m = v.mine?.memo[`b${c}`]; if (m !== undefined) push({ r, rule: { c, r: v.b.cands[m] }, sure: false }); });
    if (r === 'C') C_IDS.forEach((_, i) => { const g = v.mine?.memo[`c${i}`]; if (g !== undefined) push({ r, wt: { i, g }, sure: false }); });
    return out.slice(0, 10);
  };
  const teach = async (npc: NpcId, api: HallTalkApi) => {
    const r = await pickRoom(t('quest.teach.title', { name: nm(npc) }), t('quest.teach.lead'));
    if (!r) return;
    const items = tellables(r);
    const pick = await choose<number>(t('quest.teach.which'), t('quest.teach.note'), [
      ...items.map((x, i) => ({ label: '', icon: logView({ ...x, id: 0, t: 0, src: 'seen' } as QLog, { compact: true }), value: i })),
      { label: t('quest.teach.lie'), value: -2, kind: 'danger' as const },
      { label: t('common.cancel'), value: -1 },
    ], { pauses: false, cancel: -1 });
    if (pick === -1) return;
    const lie = pick === -2;
    const info = lie ? makeInfo(st(), 'hero', r, true, npc) : items[pick];
    if (!info) { api.say(t('quest.ask.nothing')); return; }
    const caughtBefore = st().claims.filter((c) => c.caught).length;
    receiveInfo(st(), 'hero', npc, info, lie);
    taught.set(npc, st().t);
    const caught = st().claims.filter((c) => c.caught).length > caughtBefore;
    if (caught) { api.say(t('quest.teach.doubt')); return; }
    // お返しに、こちらの困っている部屋の話を 1 つ（信頼しだい）
    const need = Q_KEYS.filter((k) => view().mine?.keys[k] === undefined && k !== r);
    const back = need.length && rngOf(s).chance(0.5) ? npcShares(npc, rngOf(s).pick(need), 0.1) : null;
    if (back?.length) { api.say(t('quest.teach.thanksBack')); showGot(t('quest.ask.gotTitle', { name: nm(npc) }), back); }
    else api.say(t('quest.teach.thanks'));
  };
  const coop = async (npc: NpcId, api: HallTalkApi) => {
    const br = st().brain[npc];
    const mine = st().pacts.find((p) => (p.a === npc && p.b === 'hero') || (p.b === npc && p.a === 'hero'));
    const keys = Q_KEYS.filter((k) => view().mine?.keys[k] !== undefined);
    const pick = await choose<string | null>(t('quest.coop.title', { name: nm(npc) }), t('quest.coop.lead'), [
      ...(mine || br.pact ? [] : [{ label: t('quest.coop.split'), value: 'split', kind: 'primary' as const }]),
      ...keys.flatMap((k) => [{ label: t('quest.coop.give', { room: k }), value: `give:${k}` }, { label: t('quest.coop.giveFalse', { room: k }), value: `lie:${k}`, kind: 'danger' as const }]),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!pick) return;
    if (pick === 'split') {
      const ally = isTrueAlly(s, npc);
      const tr = br.trust.hero ?? 50;
      const yes = ally || (tr >= 48 && rngOf(s).chance(0.45 + (tr - 48) / 60 + pct(NPC_BY_ID[npc].personality.followership) * 0.25));
      if (!yes) { api.say(t('quest.coop.no')); return; }
      makePact(st(), npc, 'hero');
      const p = st().pacts[st().pacts.length - 1];
      if (!p || p.a !== npc) { api.say(t('quest.coop.no')); return; }
      Sound.se('confirm');
      api.say(t('quest.coop.yes', { them: p.ra, me: p.rb }));
      return;
    }
    const [how, room] = pick.split(':') as ['give' | 'lie', QKey];
    const lie = how === 'lie';
    const tr = br.trust.hero ?? 50;
    const ok = rngOf(s).chance(Math.min(0.95, Number(NP.believe) * (tr / 55)));
    for (const it of fullInfo(st(), 'hero', room, lie)) receiveInfo(st(), 'hero', npc, it, lie, ok);
    api.say(t(ok ? 'quest.coop.thanks' : 'quest.coop.doubt'));
  };

  const talk = (npc: NpcId): HallCommand[] => {
    const out = isOut(st(), npc) || st().p[npc]?.left;
    if (out) return [{ label: t('quest.cmd.chat'), icon: 'cmd_chat', run: (api) => api.say(t('quest.chat.done')) }];
    return [
      { label: t('quest.cmd.chat'), icon: 'cmd_chat', run: (api) => chat(npc, api) },
      { label: t('quest.cmd.ask'), icon: 'cmd_gate_ask', run: (api) => ask(npc, api) },
      { label: t('quest.cmd.teach'), icon: 'rumor', run: (api) => teach(npc, api) },
      { label: t('quest.cmd.coop'), icon: 'cmd_gate_coop', run: (api) => coop(npc, api) },
    ];
  };

  /** 話しかけてくる用：約束の答えを届けに来た、手分けを持ちかけに来た */
  const hasOffer = (npc: NpcId) => st().offers.some((o) => o.from === npc);
  const wants = (npc: NpcId) => !isOut(st(), 'hero') && (hasOffer(npc) || (proposers.has(npc) && st().t < 40_000));
  const opening = async (npc: NpcId, api: HallTalkApi) => {
    const offers = st().offers.filter((o) => o.from === npc);
    if (offers.length) {
      st().offers = st().offers.filter((o) => o.from !== npc);
      const before = lastLogId();
      for (const o of offers) for (const it of o.items) receiveInfo(st(), npc, 'hero', it, o.lie);
      api.say(t('quest.talk.deliver', { room: offers.map((o) => o.room).join('・') }));
      showGot(t('quest.ask.gotTitle', { name: nm(npc) }), newLogs(before));
      return;
    }
    if (proposers.has(npc)) {
      proposers.delete(npc);
      st().brain[npc].busy = Math.min(st().brain[npc].busy, st().t + 1500);
      api.say(t('quest.talk.pactAsk'));
      const yes = await choose<boolean>(t('quest.coop.title', { name: nm(npc) }), t('quest.coop.splitNote'), [
        { label: t('quest.coop.accept'), value: true, kind: 'primary' },
        { label: t('quest.coop.decline'), value: false },
      ], { pauses: false, cancel: false });
      if (!yes) { api.say(t('quest.talk.pactDeclined')); return; }
      makePact(st(), npc, 'hero');
      const p = st().pacts[st().pacts.length - 1];
      if (p?.a === npc) { Sound.se('confirm'); api.say(t('quest.coop.yes', { them: p.ra, me: p.rb })); }
    }
  };
  const approach = (exclude: NpcId[] = []): NpcId | null => {
    for (const id of npcs) if (!exclude.includes(id) && wants(id) && nearHero(id, 2)) return id;
    return null;
  };

  // ---------- 帯 ----------
  const roomNow = () => keyOfRoom(hero().pos.room);
  return {
    title: () => t('quest.title'),
    screenLabel: t('quest.screen'),
    noReady: true,
    quietStart: 2500,
    quietGap: 5000,
    pick: () => {
      const v = view();
      const keys = Q_KEYS.map((k) => (v.mine?.keys[k] !== undefined ? `${k}✓` : k)).join(' ');
      const r = roomNow();
      if (r === 'B') {
        const run = st().p.hero.bRun;
        const req = (v.b.req ?? []).map((_, k) => (run.on && run.mask & (1 << k) ? '●' : '○')).join('');
        return { label: run.on ? t('quest.bar.b', { n: run.at === -1 ? v.b.startNum : v.b.cells[run.at]?.n ?? v.b.startNum, req }) : t('quest.bar.bOff', { keys }), cls: 'q-bar' };
      }
      if (r === 'C') return { label: t('quest.bar.c', { g: v.cTarget ?? '?', keys }), cls: 'q-bar' };
      return { label: t('quest.bar.keys', { keys }), cls: 'q-bar' };
    },
    notes: (queued = []) => {
      const lines: string[] = [];
      const r = roomNow();
      if (!r && st().t < 60_000) lines.push(t('quest.note.start'));
      if (r === 'A' && !st().p.hero.inspected.length) lines.push(t('quest.note.a'));
      if (r === 'B' && !st().p.hero.bFails && !st().p.hero.bRun.on) lines.push(t('quest.note.b'));
      if (r === 'C' && !st().p.hero.weighs) lines.push(t('quest.note.c'));
      for (const id of npcs) if (wants(id) && !queued.includes(id) && nearHero(id, 6)) { lines.push(t('quest.note.coming', { name: nm(id) })); break; }
      return lines.slice(0, 3);
    },
    move,
    approach,
    wants,
    talk,
    opening,
    inspect,
    door: (from, to) => isQuestRoom(from) && isQuestRoom(to),
    ready: () => {},
    finish: () => {
      closeQuestPanel();
      closeTalkLayers();
      setWorldCanvas('quest_b_floor', null);
      G.heroBusy = false;
    },
  };
}
