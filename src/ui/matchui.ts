/**
 * 競技画面の共通部分。ルールの処理は MatchEngine が行い、ここは
 * 「プレイヤーに見えてよい情報（engine.view('hero')）」を描画して入力を渡すだけ。
 * NPC の手は core/runner.ts が、本人の view だけを渡して決める。
 */
import { countdownSe } from '../audio/countdown';
import { G } from '../app/game';
import { sceneFor } from './scene';
import { announce } from '../audio/announce';
import { Sound } from '../audio/audio';
import { buildCtx, engineOf, stepNpcs } from '../core/runner';
import { rel, rngOf, shortName } from '../core/state';
import type { GameState, MatchSlot } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { stageText } from '../i18n/data';
import { t } from '../i18n/i18n';
import type { MatchEngine } from '../matches/types';
import { chooseProposal, type BrainEvent } from '../npc/brain';
import { commit, evaluate, type Proposal } from '../npc/negotiation';
import { emblem, face, fxPop, icon } from './art';
import { alertDialog, append, button, cancelLayers, clear, clockPaused, closeLayer, confirmDialog, fitMinWidth, fmtTime, h, openLayer, toast, type Child, type Layer } from './dom';
import { reviewVoiced } from './tutorial';
import { renderM01 } from './games/m01';
import { renderM02 } from './games/m02';
import { renderM03 } from './games/m03';
import { renderM04 } from './games/m04';
import { renderP01 } from './games/p01';
import { renderP02 } from './games/p02';
import { renderP04 } from './games/p04';
import { renderM05 } from './games/m05';
import { renderP05 } from './games/p05';
import { renderM07 } from './games/m07';
import { renderP07 } from './games/p07';
import { renderM08 } from './games/m08';
import { renderP08 } from './games/p08';
import { renderP09 } from './games/p09';
import { renderM10 } from './games/m10';
import { renderP10 } from './games/p10';
import { renderM11 } from './games/m11';
import { renderDuel } from './games/duel';
import { renderH01, renderH03, renderH04, renderH05, renderH07, renderH08 } from './games/hidden';
import { renderS01, renderS02, renderS03, renderS04, renderS05, renderS06, renderS07, renderS08 } from './games/subs';
import { renderM09 } from './games/m09';
import { renderM06 } from './games/m06';
import { renderP06 } from './games/p06';
import { renderP03 } from './games/p03';
import { renderTiebreak } from './games/tiebreak';
import { renderMk } from './games/mk';
import { mkHall } from './games/mkhall';
import { renderAsm } from './games/asm';
import { renderCg } from './games/cg';
import { cgHall } from './games/cghall';
import { renderHs } from './games/hs';
import { renderOb } from './games/ob';
import { renderCb } from './games/contraband';
import { renderCi } from './games/insight';
import { renderCs } from './games/signal';
import { ciHall, csHall } from './games/day3hall';
import { renderCin } from './games/cin';
import { renderArk } from './games/ark';
import { arkHall } from './games/arkhall';
import { ark2Hall } from './games/arkdeductionhall';
import { renderArk2 } from './games/arkdeduction';
import { isArk2 } from '../matches/ark_deduction';
import { isArkChase } from '../matches/ark_chase';
import { arkcHall } from './games/arkchasehall';
import { renderArkc } from './games/arkchase';
import { renderQuest } from './games/quest';
import { questHall } from './games/questhall';
import { cinHall } from './games/cinhall';
import { obHall } from './games/obhall';
import { renderCt } from './games/ct';
import { renderTb } from './games/tb';
import { tbHall } from './games/tbhall';
import { ctHall } from './games/cthall';
import { hsHall } from './games/hshall';
import { renderFh } from './games/fh';
import { fhHall } from './games/fhhall';
import { wpHall } from './games/wphall';
import { renderWp } from './games/wp';
import { parkHall } from './games/parkhall';
import { renderPark } from './games/park';
import { pkHall, renderPk } from './games/pk';
import { fortHall, renderFort } from './games/fort';
import { releaseFortArt } from './games/fortscene';
import { finHall, renderFin } from './games/fin';
import { renderCbank } from './games/cbank';
import { renderComp } from './games/comp/comp';
import { cqHall } from './games/cqhall';
import { renderCq } from './games/cq';
import { lsHall } from './games/lshall';
import { renderLs } from './games/ls';
import { ccHall } from './games/cchall';
import { renderCc } from './games/cc';
import { runHall, type HallHooks } from './hall';
import { talkTo } from './talk';
import { baseOf } from '../matches/q';

export interface MatchUi {
  slot: MatchSlot;
  state: GameState;
  engine: MatchEngine;
  /** 画面内の一時的な選択状態（段階が変わると消える） */
  local: Record<string, unknown>;
  submit(move: unknown): void;
  talk(npc: NpcId): void;
  rerender(): void;
  name(id: CharId): string;
  /** この段階で経過した時間（ミリ秒） */
  elapsed(): number;
  finished: boolean;
  /** 話しかけてきた NPC */
  inbox: BrainEvent[];
  /** 時間切れの時に提出する手（盤面を操作する競技で、その時点の配置を出すために使う） */
  timeoutMove?: () => unknown;
  /** 読むだけの画面（組み決めの結果など）を出している間：段の残り時間を進めない。描き直すたびに消える */
  reading?: boolean;
  /** 会場の時間を使うか（新しいクラウン・マッチ。練習卓では使わない） */
  hallMode: boolean;
  /** 会場の時間：会場を歩き終えた NPC を準備完了にする */
  release?: (p: CharId) => void;
  /** 会場の時間にスクリーンから開いた画面を閉じて、会場へ戻る（開いていない時は undefined） */
  hallBack?: () => void;
  /** 会場で起きた NPC の手を出して進める（インサイト：受付から戻った。出せない手なら false） */
  npc?: (p: CharId, move: unknown) => boolean;
}

/** 会場の時間の、競技ごとの部品（ui/hall.ts） */
const HALLS: Record<string, (slot: MatchSlot, ui: MatchUi) => HallHooks> = {
  mk: mkHall,
  cg: cgHall,
  hs: hsHall,
  ob: obHall,
  ct: ctHall,
  tb: tbHall,
  crown_insight: ciHall,
  crown_signal: csHall,
  cin: cinHall,
  quest: questHall,
  fh: fhHall,
  wp: wpHall,
  park: parkHall,
  pk: pkHall,
  ...(fortHall ? { fort: fortHall } : {}),
  ...(finHall ? { fin: finHall } : {}),
  cc: ccHall,
  cq: cqHall,
  ls: lsHall,
  ark: (slot, ui) => isArkChase(slot.state) ? arkcHall(slot, ui) : isArk2(slot.state) ? ark2Hall(slot, ui) : arkHall(slot, ui),
};

export type Renderer = (view: never, ui: MatchUi) => { main: Child; side?: Child };

/** 制限時間のある段で、手を出さなくても保存する間隔（ミリ秒） */
const KEEP_MS = 5000;
/** 段が替わってから、指の操作を受けるまでの時間 */
const TAP_GUARD_MS = 300;

/** 途中まで組んだ答えが、時間切れでそのまま採点される競技（お知らせの文を変える） */
const KEEP_ON_TIMEOUT = new Set(['p02', 'p03', 'p04', 'p06', 'p08', 'p09', 'm01', 'm02', 'm03', 'asm']);
const RENDERERS: Record<string, Renderer> = {
  h01: renderH01 as Renderer,
  h02: renderDuel as Renderer,
  h03: renderH03 as Renderer,
  h04: renderH04 as Renderer,
  h05: renderH05 as Renderer,
  h06: renderP10 as Renderer,
  h07: renderH07 as Renderer,
  h08: renderH08 as Renderer,
  s01: renderS01 as Renderer,
  s02: renderS02 as Renderer,
  s03: renderS03 as Renderer,
  s04: renderS04 as Renderer,
  s05: renderS05 as Renderer,
  s06: renderS06 as Renderer,
  s07: renderS07 as Renderer,
  s08: renderS08 as Renderer,
  m07: renderM07 as Renderer,
  p07: renderP07 as Renderer,
  m08: renderM08 as Renderer,
  p08: renderP08 as Renderer,
  p09: renderP09 as Renderer,
  m10: renderM10 as Renderer,
  p10: renderP10 as Renderer,
  m11: renderM11 as Renderer,
  duel: renderDuel as Renderer,
  m09: renderM09 as Renderer,
  m01: renderM01 as Renderer,
  m02: renderM02 as Renderer,
  m03: renderM03 as Renderer,
  m04: renderM04 as Renderer,
  p01: renderP01 as Renderer,
  p02: renderP02 as Renderer,
  p04: renderP04 as Renderer,
  m05: renderM05 as Renderer,
  p05: renderP05 as Renderer,
  m06: renderM06 as Renderer,
  p06: renderP06 as Renderer,
  p03: renderP03 as Renderer,
  tiebreak: renderTiebreak as Renderer,
  mk: renderMk as Renderer,
  asm: renderAsm as Renderer,
  cg: renderCg as Renderer,
  hs: renderHs as Renderer,
  ob: renderOb as Renderer,
  ct: renderCt as Renderer,
  tb: renderTb as Renderer,

  crown_contraband: renderCb as Renderer,
  crown_insight: renderCi as Renderer,
  crown_signal: renderCs as Renderer,
  cin: renderCin as Renderer,
  quest: renderQuest as Renderer,
  fh: renderFh as Renderer,
  wp: renderWp as Renderer,
  park: renderPark as Renderer,
  pk: renderPk as Renderer,
  cbank: renderCbank as Renderer,
  comp: renderComp as Renderer,
  fort: renderFort as Renderer,
  fin: renderFin as Renderer,
  cc: renderCc as Renderer,
  cq: renderCq as Renderer,
  ls: renderLs as Renderer,
  ark: ((view: any, ui: MatchUi) => view.protocol === 3 ? renderArkc(view, ui) : view.protocol === 2 ? renderArk2(view, ui) : renderArk(view, ui)) as Renderer,
};

/** 交渉時間の開始時に、NPC 同士が取引を試みる（プレイヤーも相手候補の 1 人として同じ基準で選ばれる） */
function npcNegotiate(s: GameState, slot: MatchSlot, inbox: BrainEvent[]): void {
  const rng = rngOf(s);
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero');
  const engine = engineOf(slot.id);
  let toHero = 0;
  for (const a of rng.shuffle([...npcs])) {
    const cands = slot.players.filter((b) => b !== a).map((b) => ({ b, v: (engine.allyValue?.(slot.state, a, b) ?? 1) * 10 + rel(s, a, b).like * 0.3 + rel(s, a, b).trust * 0.2 - rel(s, a, b).hostility * 0.5 + rng.gauss(0, 4) }));
    cands.sort((x, y) => y.v - x.v);
    const b = cands[0]?.b;
    if (!b) continue;
    const p = chooseProposal(s, a, b, rng, 'match');
    if (!p || (p.kind !== 'alliance' && p.kind !== 'nonaggression')) continue;
    if (b === 'hero') {
      if (toHero++ < 1 && slot.players.includes('hero')) inbox.push({ type: 'approach', npc: a, other: 'hero', proposal: p });
      continue;
    }
    let cur: Proposal = p;
    let v = evaluate(s, cur);
    if (!v.accept && v.counter) {
      const next = { ...cur, ...v.counter };
      // 競技中は個人間のメダルのやり取り無し（2026-12-01）：メダルの動く対案は飲まない
      if (next.payNow === 0 && next.payOnSuccess === 0) {
        cur = next;
        v = evaluate(s, cur);
      }
    }
    if (v.accept) commit(s, cur, []);
  }
}

export function playMatch(slot: MatchSlot): Promise<void> {
  const s = G.state!;
  const engine = engineOf(slot.id);
  const heroIn = slot.players.includes('hero');
  return new Promise((resolve) => {
    let layer: Layer;
    let stageKey = '';
    let stageTime = 0;
    let first = true;
    let closed = false;
    /** 進行の声：終わりの声は 1 回だけ。時間切れの声が鳴っていれば、その後に続ける */
    let endSaid = false;
    let voiceChain: Promise<unknown> = Promise.resolve();
    const title = h('div', { class: 'match-title' }, emblem(slot.id, 'match-emblem'), engine.name);
    const stageEl = h('div', { class: 'match-stage' });
    const timerEl = h('div', { class: 'match-timer' });
    const gaugeClip = h('div', { class: 'gauge-clip' }, h('div', { class: 'gauge-fill' }));
    const gaugeEl = h('div', { class: 'gauge match-gauge' }, gaugeClip);
    const main = h('div', { class: 'match-main' });
    const side = h('div', { class: 'match-side' });
    // 段が替わった直後の指は、前の段のボタンへの 2 度押しや、時間切れと重なったタップ。同じ場所に出た次の段のボタン（決定戦の次の問題の答えなど）を押さない
    let tapFrom = 0;
    main.addEventListener('click', (e) => { if (e.isTrusted && performance.now() < tapFrom) { e.stopPropagation(); e.preventDefault(); } }, true);
    const inboxEl = h('div', { class: 'row', style: 'gap:6px' });

    const finish = () => {
      if (closed) return;
      closed = true;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', keepOnHide);
      window.removeEventListener('pagehide', keepOnHide);
      closeLayer(layer);
      if (slot.id === 'fort') releaseFortArt();
      resolve();
    };

    // ---- 会場の時間（段階が hall の間は、競技の画面を閉じて会場を歩く。ui/hall.ts） ----
    let hallOn = false;
    const layerOpts = { pausesClock: false, name: 'match' } as const;
    /** スクリーンから競技の画面を開く（閉じると会場へ戻る） */
    const openScreen = () => new Promise<void>((res) => {
      if (!hallOn || closed) { res(); return; }
      const back = () => {
        if (!ui.hallBack) return;
        ui.hallBack = undefined;
        closeLayer(layer);
        res();
      };
      ui.hallBack = back;
      layer = openLayer(el, { pausesClock: false, name: 'hallScreen', onCancel: back });
      render();
    });
    const startHall = () => {
      hallOn = true;
      closeLayer(layer);
      const hooks = HALLS[baseOf(slot.id)](slot, ui);
      void runHall(slot, hooks, {
        left: () => slot.stageLeft,
        // 段階が続けて会場の時間の時（インサイトの回答→判定→分配）は、その段階の時間で測る
        total: () => stageTime,
        over: () => closed || (engine.done(slot.state) ? !hooks.holding?.() : !engine.stage(slot.state).hall || !heroActive()),
        screen: openScreen,
      }).then(() => {
        hallOn = false;
        if (ui.hallBack) { ui.hallBack(); }
        G.fieldVisible = false;
        if (closed) return;
        layer = openLayer(el, layerOpts);
        fitMinWidth(el, 1480);
        Sound.se('gong');
        render();
        // 会場の時間の後、すぐ次の会場の時間なら続けて始める
        maybeHall();
      });
    };
    const maybeHall = () => {
      if (hallOn || closed || !ui.hallMode || engine.done(slot.state)) return;
      if (engine.stage(slot.state).hall && heroActive()) startHall();
    };
    /** 主人公がまだ手を出せるか。会場の時間で遊ぶ競技は、準備完了の後も段階が変わるまで直せる */
    const heroActive = () => engine.pending(slot.state).includes('hero') || (ui.hallMode && !!engine.open?.(slot.state, 'hero'));
    /** 手を出し終えて考え中・会場を歩いている NPC が準備完了になる（会場の時間以外は、人ごとの考える時間の後） */
    const thinkMs = (p: string) => {
      let x = 0;
      for (const c of `${p}|${stageKey}`) x = (x * 31 + c.charCodeAt(0)) >>> 0;
      return 4000 + (x % 11) * 1000;
    };
    const releaseNpcs = (all: boolean) => {
      if (!ui.hallMode || !engine.waiting) return false;
      const st = engine.stage(slot.state);
      let any = false;
      for (const p of engine.waiting(slot.state)) {
        if (p === 'hero') continue;
        if (!all && (st.hall || stageTime - slot.stageLeft < thinkMs(p))) continue;
        if (engine.validate(slot.state, p, { t: 'ready' })) { engine.submit(slot.state, p, { t: 'ready' }); any = true; }
        if (engine.done(slot.state) || engine.stage(slot.state).label !== st.label) break;
      }
      return any;
    };

    const heroPiecesEl = h('span', { class: 'piece' }, String(s.actors.hero.pieces));
    const ui: MatchUi = {
      release: (p) => { if (!closed && engine.validate(slot.state, p, { t: 'ready' })) { engine.submit(slot.state, p, { t: 'ready' }); sync(); } },
      npc: (p, move) => {
        if (closed || engine.done(slot.state) || !engine.validate(slot.state, p, move)) return false;
        engine.submit(slot.state, p, move);
        engine.settle?.(s, slot.state);
        sync();
        return true;
      },
      slot, state: s, engine, local: {}, finished: false, inbox: [],
      hallMode: heroIn && !slot.practice && !!HALLS[baseOf(slot.id)] && !s.flags.practiceSandbox,
      name: (id) => shortName(s, id),
      elapsed: () => Math.max(0, stageTime - slot.stageLeft),
      rerender: () => render(),
      talk: (npc) => {
        void talkTo(npc, { match: slot }).then(render);
      },
      submit: (move) => {
        if (closed || engine.done(slot.state)) return;
        if (!heroActive()) return;
        if (!engine.validate(slot.state, 'hero', move)) {
          Sound.se('error');
          toast(t('match.illegal'), 'bad');
          return;
        }
        engine.submit(slot.state, 'hero', move);
        engine.settle?.(s, slot.state);
        sync();
      },
    };

    const render = () => {
      if (closed) return;
      // 所持メダル（競技の中の取引で動くことがある：クラウン・ゲートの門の依頼）
      heroPiecesEl.textContent = String(s.actors.hero.pieces);
      const done = engine.done(slot.state);
      const st = engine.stage(slot.state);
      stageEl.textContent = done ? t('match.done') : stageText(st.label);
      ui.reading = false;
      const r = RENDERERS[baseOf(slot.id)];
      const out = r(engine.view(slot.state, heroIn ? 'hero' : 'spectator') as never, ui);
      // 描き直しても、スクロールの位置はそのまま（2026-12-04 本人の実機：点の分け方の▲▼を押すたびに一番上へ飛んだ）
      const sm = scrollsOf(main), ss = scrollsOf(side);
      clear(main);
      append(main, out.main);
      clear(side);
      if (out.side) append(side, out.side);
      restoreScrolls(main, sm);
      restoreScrolls(side, ss);
      side.style.display = out.side ? '' : 'none';
      clear(inboxEl);
      for (const e of ui.inbox) {
        inboxEl.append(button(t('match.inbox', { name: shortName(s, e.npc) }), () => {
          ui.inbox = ui.inbox.filter((x) => x !== e);
          void talkTo(e.npc, { match: slot, event: e }).then(render);
        }, { small: true, kind: 'primary' }));
      }
      // 結果へ進むボタン：画面が置き場所（data-done-slot）を用意していればそこへ。無ければ下に（アセンブルパズルの最終順位で、表の最後の行に重なっていた。2026-12-21 通しの確認）
      if (done) {
        // アセンブルパズルはこの画面が最後の発表なので「次へ」（このあとは待機）
        const go = button(t(slot.id === 'asm' ? 'common.next' : 'match.toResult'), finish, { kind: 'primary', autofocus: true });
        const slotEl = main.querySelector<HTMLElement>('[data-done-slot]');
        if (slotEl) slotEl.append(go);
        else main.append(h('div', { class: 'row', style: 'justify-content:center;padding:8px' }, go));
      }
      if (quitBtn) quitBtn.style.display = done ? 'none' : '';
      fitAbyssPanel();
      updateTimer();
    };

    /** 奈落マッチの準備・休憩の板：話しかけられた行が増えて画面より高くなった時は、板ごと少し縮めて、下のボタンまで見せる（2 割まで。それより高ければ送る） */
    const fitAbyssPanel = () => {
      if (slot.kind !== 'prison') return;
      const p = main.querySelector<HTMLElement>(':scope > :is(.m02-pick, .m02-prep, .m02-break, .m05-pick, .m03-prep, .p01-break, .m01-break)');
      if (!p) return;
      let z = 1;
      for (let i = 0; i < 3 && main.clientHeight > 0 && main.scrollHeight > main.clientHeight + 1 && z > 0.8; i++) {
        z = Math.max(0.8, z * ((main.clientHeight - 4) / main.scrollHeight));
        p.style.zoom = String(z);
      }
    };

    const updateTimer = () => {
      const st = engine.stage(slot.state);
      const show = !engine.done(slot.state) && st.time && heroActive();
      timerEl.textContent = show ? fmtTime(slot.stageLeft) : '';
      timerEl.classList.toggle('low', !!show && slot.stageLeft < 10_000);
      gaugeEl.style.visibility = show && stageTime > 0 ? '' : 'hidden';
      gaugeEl.classList.toggle('low', !!show && slot.stageLeft < 10_000);
      gaugeClip.style.width = `${stageTime > 0 ? Math.max(0, Math.min(1, slot.stageLeft / stageTime)) * 100 : 0}%`;
    };

    /** NPC の手を進め、プレイヤーの番か終局まで進行する */
    const sync = () => {
      for (let guard = 0; guard < 500; guard++) {
        if (engine.done(slot.state)) break;
        const st = engine.stage(slot.state);
        const key = `${st.label}|${String((slot.state as { stage?: string }).stage ?? '')}`;
        if (key !== stageKey) {
          if (stageKey) tapFrom = performance.now() + TAP_GUARD_MS;
          stageKey = key;
          stageTime = st.time ?? 0;
          // 盤だけの競技：前の段で開いた「話す」などの窓は、段が替わったら閉じる（残ると新しい段の画面を隠し、選んでも「その手は選べません」になる）
          // 補助を買う確認の窓も同じ（残った窓で決めると、次の問題の分のメダルを払ってしまう）
          if (!first && !st.hall && !hallOn) cancelLayers('choose', 'confirm');
          // 制限時間のある解答（1 分以上）が始まる時だけ、開始の帯を短く出す（手番ごとの短い時間では出さない）
          // アセンブルパズルは盤面が出た瞬間から計るので、盤面を隠す帯は出さない（ラウンドは説明の画面で出している）
          // 並びを覚える競技（瞬間記憶・フラッグ・フラッシュ）も、覚える時間が減るので出さない
          if (!first && stageTime >= 60_000 && !['asm', 'fin', 'p02', 'q02', 'm02', 'fh'].includes(slot.id) && !(slot.id === 'ls' && (slot.state as { phase?: string }).phase === 'meet') && !(slot.id === 'cin' && (slot.state as { live?: boolean }).live) && !['face', 'room'].includes(String((slot.state as { phase?: string }).phase)) && !document.querySelector('.duo') && engine.pending(slot.state).includes('hero')) fxPop('round_start', stageText(st.label), 1400);
          if (!(first && slot.stageLeft > 0 && slot.stageLeft <= stageTime)) slot.stageLeft = stageTime;
          ui.local = {};
          ui.timeoutMove = undefined;
          ui.inbox = [];
          if (st.negotiation && !(first && slot.stageLeft < stageTime)) npcNegotiate(s, slot, ui.inbox);
        }
        first = false;
        const heroPending = engine.pending(slot.state).includes('hero');
        const progressed = stepNpcs(s, slot, { holdNegotiation: heroPending });
        if (heroPending || !progressed) break;
      }
      ui.finished = engine.done(slot.state);
      if (ui.finished) Sound.se('gong');
      if (ui.finished && !endSaid) { endSaid = true; voiceChain = voiceChain.then(() => announce('game_end')); }
      G.save();
      render();
      // render の中から閉じると、続く処理と順番がずれるので、次の機会に始める
      if (!hallOn && ui.hallMode) setTimeout(maybeHall, 0);
    };

    // 制限時間の途中でも保存する。手を出した時だけ保存していた頃は、落として開き直すと時計と会場が最後の手まで戻り、
    // 考える時間を何度でも取り戻せた（アークは感染した後でも、ラウンドの始めへ戻れた。2026-12-24）
    let keptAt = performance.now();
    const keep = () => { keptAt = performance.now(); G.save(); };
    const timed = () => !closed && !engine.done(slot.state) && heroActive() && !!engine.stage(slot.state).time;
    const keepOnHide = (e: Event) => { if ((e.type === 'pagehide' || document.hidden) && G.state === s && timed()) keep(); };
    document.addEventListener('visibilitychange', keepOnHide);
    window.addEventListener('pagehide', keepOnHide);

    const iv = setInterval(() => {
      if (closed || document.hidden || clockPaused() || engine.done(slot.state)) return;
      const st = engine.stage(slot.state);
      // 1 人ずつ見せる競技：待たせていた NPC の番が来たら進める（テリトリーの取る・置く）
      if (engine.pace?.(slot.state)) { sync(); return; }
      if (!st.time || !heroActive() || ui.reading) return;
      // 手の中で段が進んだのに描き直しがまだの時（インサイトの全チーム回答で次のラウンドへ等）：古い残り時間のまま締切にしない
      if (`${st.label}|${String((slot.state as { stage?: string }).stage ?? '')}` !== stageKey) { sync(); return; }
      // 会場の時間の競技：考え終えた NPC から準備完了にする（全員が整えば締切を待たずに次へ）
      if (releaseNpcs(false)) { sync(); return; }
      const before = slot.stageLeft;
      slot.stageLeft -= 200;
      if (Math.ceil(before / 1000) !== Math.ceil(slot.stageLeft / 1000)) countdownSe('stage', slot.stageLeft);
      if (slot.stageLeft <= 0) {
        // 時間切れ：事前に明示した既定の合法手になる
        // 会場の時間（相談）の終わりは「締切」。選んだ手はそのまま使うので「既定の手」とは言わない
        engine.unhold?.(slot.state);
        engine.timeUp?.(slot.state);
        // 進行の声：ステージの制限時間（1 分以上）が切れた時だけ。手番ごとの短い時間では鳴らさない
        // クラウン・ゲートの締切は、画面の公開と一緒に「締め切りました。一斉に公開します」（cg_close）を言うので鳴らさない
        if ((st.time ?? 0) >= 60_000 && baseOf(slot.id) !== 'cg') { voiceChain = announce('time_up'); /* fh は対戦の始まりの全画面、park はオークションや集客の画面、cin はラウンドの案内と開示がすぐ出るので、帯は重ねない */ if (slot.id !== 'fh' && slot.id !== 'park' && slot.id !== 'cin') fxPop('time_up', t(st.hall ? 'fx.deadline' : 'fx.timeUp'), 1800); }
        const own = ui.timeoutMove?.();
        const kept = own && engine.validate(slot.state, 'hero', own);
        // ナンバー・リレーは、目標に合った式ができていた時だけ、その式で採点する
        const scored = kept && (KEEP_ON_TIMEOUT.has(baseOf(slot.id)) || !!(own as { toks?: unknown[] }).toks?.length);
        if (!st.negotiation && !st.hall && !st.deadline) toast(t(scored ? 'match.timeoutKeep' : 'match.timeout'), 'bad');
        if (engine.pending(slot.state).includes('hero')) engine.submit(slot.state, 'hero', kept ? own : engine.defaultMove(slot.state, 'hero'));
        // 締切：まだ準備完了でない人（会場を歩いている NPC）もここで締める
        releaseNpcs(true);
        sync();
      } else {
        updateTimer();
        if (performance.now() - keptAt > KEEP_MS) keep();
      }
    }, 200);

    // 途中でやめる（2026-12-06 本人の実機「辞めたい時のボタンとかの救済措置がない」）。
    // 卓の遊び（遊戯室・奈落棟の食卓・腕立て）と練習卓だけ。負け扱いで、その日のごほうびは無い（呼び出し側の清算）。
    // 順位が大会に響く競技（メイン・奈落マッチ・裏の遊び・決定戦）には付けない
    const canQuit = heroIn && (slot.kind === 'sub' || !!slot.practice);
    const quitBtn = canQuit ? button(t('match.quit'), () => {
      if (closed || engine.done(slot.state)) return;
      Sound.se('select');
      void confirmDialog(t('match.quitTitle', { game: engine.name }), t(slot.practice ? 'match.quitPractice' : 'match.quitSub'), { ok: t('match.quitOk'), cancel: t('match.quitKeep'), danger: true }).then((ok) => {
        if (!ok || closed || engine.done(slot.state)) return;
        slot.quit = true;
        Sound.se('back');
        finish();
      });
    }, { small: true, kind: 'ghost', cls: 'mu-quit' }) : null;
    const rulesBtn = button(t('match.rules'), () => void (reviewVoiced(slot.id, sceneFor(slot.id, slot.players)) ?? alertDialog(engine.name, h('div', { class: 'col', style: 'gap:6px' }, engine.rules.map((r, i) => h('div', { class: 'entry small' }, `${i + 1}. ${r}`))), t('common.close'), true)), { small: true, kind: 'ghost', cls: 'mu-rules' });
    // 背景：奈落、裏ゲーム、サブゲーム、決勝（M11）で替える。素材が無ければ本戦と同じ
    const venue = slot.kind === 'prison' || slot.id === 's07' || slot.id === 's08' ? ' prison' : slot.kind === 'hidden' || /^h\d/.test(slot.id) ? ' venue-hidden' : slot.kind === 'sub' || /^s\d/.test(slot.id) ? ' venue-sub' : slot.id === 'm11' || slot.id === 'fin' || slot.kind === 'final' ? ' venue-final' : '';
    const el = h('div', { class: `match${venue}` },
      h('div', { class: 'match-head' }, title, stageEl, inboxEl, h('div', { class: 'spacer' }), heroIn ? h('span', { class: 'row', style: 'gap:6px' }, face('hero'), heroPiecesEl) : null, quitBtn, rulesBtn, icon('timer'), gaugeEl, timerEl),
      h('div', { class: 'match-body' }, main, side),
    );
    layer = openLayer(el, layerOpts);
    // ノッチのある iPhone など幅が足りない画面では、競技の画面全体を少し縮めて、端で切れないようにする
    fitMinWidth(el, 1480);
    // 開発版のみ：画面の自動確認から、進行中の競技を参照できるようにする
    if (import.meta.env.VITE_CHANNEL !== 'product') {
      const w = window as unknown as { __fcSlot?: MatchSlot; __fcAuto?: () => boolean; __fcHint?: () => unknown };
      // 開発版のみ：CPU と同じ考え方で選んだ主人公の手を返す（出さない）。画面の自動確認が、その手を指の操作で入力するために使う
      w.__fcHint = () => (closed || engine.done(slot.state) || !engine.pending(slot.state).includes('hero') ? null : engine.ai(engine.view(slot.state, 'hero'), buildCtx(s, 'hero', slot.id, rngOf(s))));
      w.__fcSlot = slot;
      // 開発版のみ：状態を直接いじった確認のあとで画面を描き直す
      (window as unknown as { __fcRender?: () => void }).__fcRender = () => render();
      // 開発版のみ：画面の自動確認から主人公の手を出す（会場の時間の受付など、指で歩かせにくい所の確認用）
      (window as unknown as { __fcSubmit?: (m: unknown) => void }).__fcSubmit = (m) => ui.submit(m);
      // 開発版のみ：NPC の手を出す（インサイトのラウンドの回答など、仲間の賛成がいる所の確認用）
      (window as unknown as { __fcNpc?: (p: CharId, m: unknown) => boolean }).__fcNpc = (p, m) => ui.npc!(p, m);
      // 開発版のみ：主人公の手を CPU と同じ考え方で 1 手進める（長い競技の自動確認用）
      w.__fcAuto = () => {
        if (closed || engine.done(slot.state) || !engine.pending(slot.state).includes('hero')) return false;
        let mv = engine.ai(engine.view(slot.state, 'hero'), buildCtx(s, 'hero', slot.id, rngOf(s)));
        if (!engine.validate(slot.state, 'hero', mv)) mv = engine.defaultMove(slot.state, 'hero');
        engine.submit(slot.state, 'hero', mv);
        sync();
        return true;
      };
    }
    // 進行の声：競技の始まり（もう終わっている競技を開き直した時は鳴らさない）
    if (!engine.done(slot.state)) void announce('game_start');
    // 会場の時間で遊ぶ競技：NPC は手を出した後、会場を歩いて（考えて）から準備完了にする
    if (ui.hallMode) engine.live?.(slot.state);
    sync();
  });
}

/** 描き直しの前のスクロール位置（要素のクラスの並びで覚える） */
function scrollSig(e: HTMLElement, root: HTMLElement): string {
  const xs: string[] = [];
  for (let x: HTMLElement | null = e; x && x !== root; x = x.parentElement) xs.push(x.className);
  return xs.join('<');
}
function scrollsOf(root: HTMLElement): Map<string, number> {
  const m = new Map<string, number>();
  if (root.scrollTop > 0) m.set('', root.scrollTop);
  root.querySelectorAll<HTMLElement>('*').forEach((e) => { if (e.scrollTop > 0) m.set(scrollSig(e, root), e.scrollTop); });
  return m;
}
function restoreScrolls(root: HTMLElement, m: Map<string, number>): void {
  if (!m.size) return;
  if (m.has('')) root.scrollTop = m.get('')!;
  root.querySelectorAll<HTMLElement>('*').forEach((e) => { const y = m.get(scrollSig(e, root)); if (y !== undefined) e.scrollTop = y; });
}
