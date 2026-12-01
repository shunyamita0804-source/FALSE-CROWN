/**
 * クラウン・ハイスト（試作）の画面。文字より、盤面・顔・駒・盗品で判断できるようにする。
 * - 盤面：8 区域と通路の線。区域に人の顔（警備は青い縁、侵入は橙の縁）、運搬中の盗品、拘束・護送・保護の印。金庫は開錠の進みと残りの盗品。
 * - 行動（操作卓）：光っている区域を押すと移動、下のボタンで待機・開錠・取る・捜索（捕まえたい人を顔で選ぶ）。確定まで何度でも変えられる。
 * - 右：残り手数・搬出数、作戦記録（自分が知っている提案・返事・実行の確認）、分配の約束、自分の個人点（仮）。
 * - 結果：その手に起きたこと（移動・捕獲・開錠・取得・搬出）と、分配の約束の判断。
 * - 終了：チームの結果と、全員の個人点の内訳（共通点・開錠・搬出・回収・分配）。
 * 秘密（他人の次の行動、捕獲の対象、他人同士の相談）は view に無いので出せない。
 */
import { isCold } from '../../matches/talkcore';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { applyHeistSocial, hsLine, zoneName } from '../../core/heist_social';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { ADJ, HS_CONF, HS_TURNS, isExit, isVault, LOOT_TOTAL, canAct, hsReactions, legalActs, type HsAct, type HsMove, type HsOffer, type HsState, type HsTurnLog, type HsView, type Zone } from '../../matches/hs';
import { face } from '../art';
import { button, h, toast, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { heistTalk, offerText, replyLine } from './hstalk';

/** 盤面の区域の位置（盤の幅・高さに対する %） */
export const POS: Record<Zone, [number, number]> = {
  VW: [30, 19], VC: [50, 14], VE: [70, 19],
  W: [27, 66], C: [50, 57], E: [73, 66],
  XW: [9, 66], XE: [91, 66],
};

interface Local { mode?: 'search' | null; fxSeen?: number }

const nameOf = (ui: MatchUi, id: CharId) => (id === 'hero' ? t('hs.me') : ui.name(id));

export function actLabel(ui: MatchUi, a: HsAct | null | undefined): string {
  if (!a) return t('hs.none');
  switch (a.k) {
    case 'move': return t('hs.act.move', { zone: zoneName(a.to) });
    case 'search': return t('hs.act.search', { name: nameOf(ui, a.target) });
    default: return t(`hs.act.${a.k}`);
  }
}

/** 人の駒（顔と印） */
function token(v: HsView, ui: MatchUi, p: CharId, opts: { pick?: () => void; small?: boolean } = {}): HTMLElement {
  const badges: Child[] = [];
  if (v.carry[p]) badges.push(h('span', { class: 'hs-b carry', title: t('hs.badge.carry') }, '◆'));
  // 見えていない人：聞いた話（信じた物）か、公開の情報からの「運んでいそう」（残りが減った金庫に、その手にいた）
  else if (v.known?.[p]) badges.push(h('span', { class: 'hs-b carry heard', title: t('hs.badge.heard') }, '◇'));
  else if (v.suspect?.[p] && v.known?.[p] !== false) badges.push(h('span', { class: 'hs-b carry sus', title: t('hs.badge.suspect') }, '?'));
  if (v.detained[p] > 0) badges.push(h('span', { class: 'hs-b held', title: t('hs.badge.detained') }, '⛓'));
  if (v.escort[p] > 0) badges.push(h('span', { class: 'hs-b held', title: t('hs.badge.escort') }, '⛓'));
  if (v.protect[p]) badges.push(h('span', { class: 'hs-b prot', title: t('hs.badge.protect') }, '🛡'));
  // 駒の枠（UI 第7便）は顔の上に重ねる。自分の駒は金の二重の輪を後ろに敷く。捕まった・動けない人は封蝋の印を顔に重ねる
  const held = v.detained[p] > 0 || v.escort[p] > 0;
  const el = h(opts.pick ? 'button' : 'div', { class: `hs-tok ${v.side[p]}${p === v.self ? ' me' : ''}${opts.small ? ' sm' : ''}${held ? ' held' : ''}`, type: opts.pick ? 'button' : undefined, title: nameOf(ui, p) }, h('span', { class: 'hs-fw' }, h('i', { class: 'hs-halo' }), face(p), h('i', { class: 'hs-ring' }), held ? h('i', { class: 'hs-cap' }) : null), h('span', { class: 'nm' }, nameOf(ui, p)), badges);
  if (opts.pick) el.addEventListener('click', opts.pick);
  return el;
}

/** 盤面（模型）。select があれば、その区域を押せる */
export function heistBoard(v: HsView, ui: MatchUi, opts: { targets?: Zone[]; chosen?: Zone | null; onZone?: (z: Zone) => void; compact?: boolean } = {}): HTMLElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.classList.add('hs-lines');
  for (const [a, b] of HS_CONF.edges as [Zone, Zone][]) {
    const [x1, y1] = POS[a];
    const [x2, y2] = POS[b];
    // 西通路と東通路を直接つなぐ線は、中央の下を回る
    const d = (a === 'W' && b === 'E') || (a === 'E' && b === 'W') ? `M${x1},${y1} Q50,98 ${x2},${y2}` : `M${x1},${y1} L${x2},${y2}`;
    // 廊下らしく 3 重の線（暗い縁・金・明るい芯。UI 第7便 hs_link の色）
    for (const cls of ['u', '', 'hl']) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      if (cls) path.setAttribute('class', cls);
      svg.append(path);
    }
  }
  const zones = (Object.keys(POS) as Zone[]).map((z) => {
    const people = v.players.filter((p) => v.pos[p] === z);
    const tgt = opts.targets?.includes(z);
    const kids: Child[] = [h('div', { class: 'hs-zname' }, zoneName(z))];
    if (isVault(z)) {
      const st = v.vault[z];
      const left = v.loot.filter((l) => l.home === z && l.at === 'vault');
      kids.push(h('div', { class: 'hs-vstate' },
        st.open ? h('span', { class: 'hs-open' }, t('hs.vault.open')) : h('span', { class: 'hs-lock' }, Array.from({ length: HS_CONF.unlockWork }, (_, i) => h('i', { class: i < st.work ? 'on' : '' })), t('hs.vault.closed')),
        h('span', { class: 'hs-loot' }, v.loot.filter((l) => l.home === z).map((l) => h('i', { class: `l-${l.at}`, title: l.id }, l.at === 'vault' ? '◆' : '◇')), t('hs.loot.left', { n: left.length }))));
    }
    if (isExit(z)) kids.push(h('div', { class: 'hs-safe' }, t('hs.safe')));
    kids.push(h('div', { class: 'hs-people' }, people.map((p) => token(v, ui, p, { small: people.length > 4 }))));
    const el = h(opts.onZone && tgt ? 'button' : 'div', { class: `hs-zone${isVault(z) ? ` vault${v.vault[z].open ? ' open' : ''}` : isExit(z) ? ' exit' : ' corr'}${tgt ? ' target' : ''}${opts.chosen === z ? ' chosen' : ''}${z === v.pos[v.self as CharId] ? ' here' : ''}`, style: `left:${POS[z][0]}%;top:${POS[z][1]}%`, type: opts.onZone && tgt ? 'button' : undefined, 'data-zone': z }, kids);
    if (opts.onZone && tgt) el.addEventListener('click', () => opts.onZone!(z));
    return el;
  });
  // 印の説明と、聞いた話（信じた物）。印が出ている時だけ
  const marks: Child[] = [];
  const others = v.players.filter((p) => p !== v.self);
  if (others.some((p) => v.carry[p])) marks.push(h('span', null, h('b', { class: 'c' }, '◆'), t('hs.badge.carry')));
  if (others.some((p) => !v.carry[p] && v.known?.[p])) marks.push(h('span', null, h('b', { class: 'c' }, '◇'), t('hs.legend.heard')));
  if (others.some((p) => !v.carry[p] && !v.known?.[p] && v.suspect?.[p] && v.known?.[p] !== false)) marks.push(h('span', null, h('b', { class: 'c' }, '?'), t('hs.legend.suspect')));
  for (const [q, z] of Object.entries(v.plans ?? {})) marks.push(h('span', { class: 'pl' }, t('hs.legend.plan', { name: nameOf(ui, q as CharId), zone: zoneName(z) })));
  const legend = marks.length ? h('div', { class: 'hs-legend' }, marks) : null;
  const board = h('div', { class: `hs-board${opts.compact ? ' compact' : ''}` }, svg, zones, legend);
  // 人が多い区域は札が縦に伸びる。盤の上下からはみ出して上の帯や下の操作欄に重ならないよう、盤の中へ寄せる
  requestAnimationFrame(() => requestAnimationFrame(() => clampZones(board)));
  return board;
}

/**
 * その手の出来事の一瞬の効果（UI 第7便 hs_fx_capture・hs_fx_unlock・hs_fx_deliver）。区域の札の上に 0.6 秒だけ出す。
 * 結果の画面を開いた最初の 1 回だけ（描き直しのたびに出さない）。
 */
export function boardFx(board: HTMLElement, L: HsTurnLog, v: HsView): void {
  const at: [Zone, 'capture' | 'unlock' | 'deliver'][] = [
    ...L.captures.map((c) => [c.zone, 'capture'] as [Zone, 'capture']),
    ...L.opened.map((z) => [z, 'unlock'] as [Zone, 'unlock']),
    ...L.delivered.map((x) => [L.to[x.who] ?? v.pos[x.who], 'deliver'] as [Zone, 'deliver']).filter(([z]) => !!z && isExit(z)),
  ];
  const seen = new Set<string>();
  at.forEach(([z, k], i) => {
    if (seen.has(`${z}:${k}`)) return;
    seen.add(`${z}:${k}`);
    const fx = h('i', { class: `hs-fx ${k}`, style: `left:${POS[z][0]}%;top:${POS[z][1]}%;animation-delay:${i * 0.15}s` });
    board.append(fx);
    setTimeout(() => fx.remove(), 900 + i * 150);
  });
}

function clampZones(board: HTMLElement): void {
  if (!board.isConnected) return;
  const b = board.getBoundingClientRect();
  const k = b.height / (board.clientHeight || 1);
  if (!k) return;
  const pad = 4 * k;
  for (const el of board.querySelectorAll<HTMLElement>('.hs-zone')) {
    const r = el.getBoundingClientRect();
    let dy = 0;
    if (r.top < b.top + pad) dy = b.top + pad - r.top;
    else if (r.bottom > b.bottom - pad) dy = b.bottom - pad - r.bottom;
    if (dy) el.style.marginTop = `${dy / k}px`;
  }
}

/** 上の帯：手数・搬出数・陣営 */
function topBar(v: HsView, ui: MatchUi): HTMLElement {
  const me = v.self as CharId;
  return h('div', { class: 'hs-top' },
    h('b', { class: 'hs-turn' }, t('hs.turnOf', { n: Math.min(v.turn + 1, v.turns), max: v.turns })),
    h('span', { class: 'hs-left' }, t('hs.turnsLeft', { n: Math.max(0, v.turns - v.turn - (v.phase === 'act' ? 0 : 1)) })),
    h('span', { class: `hs-deliv${v.delivered >= v.need ? ' win' : ''}` }, t('hs.delivered', { n: v.delivered, need: v.need, total: LOOT_TOTAL })),
    v.self !== 'spectator' ? h('span', { class: `hs-myside ${v.side[me]}` }, face('hero'), t(`hs.side.${v.side[me]}`)) : null,
    h('span', { class: 'hs-teams' }, h('span', { class: 'guard' }, t('hs.side.guard'), ' ', String(v.players.filter((p) => v.side[p] === 'guard').length)), t('hs.vs'), h('span', { class: 'intruder' }, t('hs.side.intruder'), ' ', String(v.players.filter((p) => v.side[p] === 'intruder').length))),
    ui.hallMode ? null : null);
}

/** 作戦記録：主人公が知っている提案だけ（区域・担当・手番・返事・実行の確認） */
function planRecord(v: HsView, ui: MatchUi): HTMLElement | null {
  const list = v.offers.filter((o) => o.turn >= v.turn - 1).slice(-8);
  if (!list.length) return h('div', { class: 'hs-plans' }, h('h4', null, t('hs.plans')), h('div', { class: 'dim small' }, t('hs.plansNone')));
  const state = (o: HsOffer) => {
    if (o.kept === true) return ['kept', t('hs.st.kept')];
    if (o.kept === false) return ['broken', t('hs.st.broken')];
    if (o.reply === 'cond') return [o.condReply === 'yes' ? 'yes' : o.condReply === 'no' ? 'no' : 'pending', t(`hs.st.cond_${o.condReply ?? 'pending'}`)];
    return [o.reply, t(`hs.st.${o.reply}`)];
  };
  return h('div', { class: 'hs-plans' }, h('h4', null, t('hs.plans')), list.map((o) => {
    const [cls, label] = state(o);
    return h('div', { class: 'hs-plan' }, h('small', { class: 'dim' }, t('hs.turnShort', { n: o.turn + 1 })), face(o.from), h('span', { class: 'arr' }, '→'), face(o.to), h('span', { class: 'tx' }, offerText(o, (id) => nameOf(ui, id))), h('span', { class: `hs-st ${cls}` }, label));
  }));
}

/** 自分の個人点（仮）と分配の約束 */
function myPoints(v: HsView, ui: MatchUi): HTMLElement | null {
  if (v.self === 'spectator') return null;
  const b = v.breakdown[v.self];
  const shares = v.shares.filter((x) => x.state === 'open');
  return h('div', { class: 'hs-mine' }, h('h4', null, t('hs.myPts'), v.phase !== 'done' ? h('small', { class: 'dim' }, t('hs.provisional')) : null),
    h('div', { class: 'hs-pts' }, (v.side[v.self] === 'guard' ? (['team', 'recover', 'capture'] as const) : (['team', 'unlock', 'deliver'] as const)).map((k) => h('span', null, h('small', null, t(`hs.col.${k}`)), h('b', null, String(b[k])))), h('span', { class: 'tot' }, h('small', null, t('hs.col.total')), h('b', null, String(b.total)))),
    shares.length ? h('div', { class: 'hs-shares' }, shares.map((x) => h('div', { class: 'small' }, x.giver === v.self ? t('hs.shareOwe', { name: nameOf(ui, x.taker) }) : t('hs.shareGet', { name: nameOf(ui, x.giver) })))) : null);
}

/** その手の結果の文（顔と一緒に短く） */
export function turnLines(L: HsTurnLog, ui: MatchUi): HTMLElement[] {
  const nm = (id: CharId) => nameOf(ui, id);
  const out: HTMLElement[] = [];
  const row = (cls: string, who: CharId[], text: string) => out.push(h('div', { class: `hs-ev ${cls}` }, who.map((x) => face(x)), h('span', null, text)));
  for (const c of L.captures) row('cap', [c.guard, c.who], t(c.loot ? 'hs.ev.captureLoot' : 'hs.ev.capture', { g: nm(c.guard), who: nm(c.who), zone: zoneName(c.zone), loot: c.loot ?? '' }));
  for (const m of L.misses) row('miss', [m.guard], t(`hs.ev.miss_${m.why}`, { g: nm(m.guard), who: nm(m.target) }));
  for (const v of L.opened) row('open', [], t('hs.ev.opened', { vault: zoneName(v) }));
  const extra = L.work.filter((w) => !w.counted);
  for (const w of extra) row('miss', [w.who], t('hs.ev.extraWork', { who: nm(w.who) }));
  for (const x of L.took) row('took', [x.who], t('hs.ev.took', { who: nm(x.who), loot: x.loot }));
  for (const x of L.noTake) row('miss', [x], t('hs.ev.noTake', { who: nm(x) }));
  for (const x of L.delivered) row('out', [x.who], t('hs.ev.delivered', { who: nm(x.who), loot: x.loot }));
  if (!out.length) out.push(h('div', { class: 'hs-ev dim' }, t('hs.ev.quiet')));
  return out;
}

/** 行動を選ぶ所（操作卓） */
function actionPanel(v: HsView, ui: MatchUi, L: Local): { board: HTMLElement; panel: HTMLElement } {
  const me = v.self as CharId;
  const s = ui.slot.state as HsState;
  const set = (a: HsAct) => {
    ui.submit({ t: 'act', a } satisfies HsMove);
    L.mode = null;
    Sound.se('chip');
    ui.rerender();
  };
  const acts = legalActs(s, me);
  const moves = acts.filter((a): a is { k: 'move'; to: Zone } => a.k === 'move').map((a) => a.to);
  const chosen = v.myAct?.k === 'move' ? v.myAct.to : null;
  const board = heistBoard(v, ui, { targets: v.ready ? [] : moves, chosen, onZone: v.ready ? undefined : (z) => set({ k: 'move', to: z }) });
  const panel = h('div', { class: 'hs-actions' });
  const held = !canAct(v, me);
  panel.append(h('div', { class: 'hs-mine-act' }, h('small', null, t('hs.my')), h('b', null, actLabel(ui, v.myAct ?? (held ? { k: 'wait' } : null))), v.myAct ? null : h('small', { class: 'dim' }, t('hs.noneNote')), ui.hallMode ? h('small', { class: 'dim hs-hallnote' }, t('hs.hallReadyNote')) : null));
  if (held) {
    panel.append(h('div', { class: 'hs-held' }, v.detained[me] > 0 ? t('hs.held.detained', { zone: zoneName(v.origin[me]) }) : t('hs.held.escort')));
  } else {
    if (v.protect[me]) panel.append(h('div', { class: 'hs-note prot' }, t('hs.protectNote')));
    const row = h('div', { class: 'hs-btns' });
    row.append(h('span', { class: 'dim small' }, t('hs.pickZone')));
    const btn = (a: HsAct, label: string, note?: string) => {
      const on = JSON.stringify(v.myAct) === JSON.stringify(a);
      row.append(button(h('span', null, label, note ? h('small', null, note) : null), () => set(a), { small: true, kind: on ? 'primary' : undefined, cls: `hs-actbtn${on ? ' on' : ''}`, disabled: v.ready }));
    };
    btn({ k: 'wait' }, t('hs.act.wait'));
    const here = v.pos[me];
    if (acts.some((a) => a.k === 'work')) btn({ k: 'work' }, t('hs.act.work'), t('hs.workNote', { n: v.vault[here as 'VW'].work, need: HS_CONF.unlockWork }));
    if (acts.some((a) => a.k === 'take')) btn({ k: 'take' }, t('hs.act.take'), isVault(here) && !v.vault[here].open ? t('hs.takeIfOpen') : undefined);
    if (v.side[me] === 'guard') {
      const on = v.myAct?.k === 'search' || L.mode === 'search';
      row.append(button(t('hs.act.searchBtn'), () => { L.mode = 'search'; ui.rerender(); }, { small: true, kind: on ? 'primary' : undefined, cls: 'hs-actbtn', disabled: v.ready }));
    }
    if (ui.hallMode) row.append(button(t('mk.backToHall'), () => ui.hallBack?.(), { kind: 'primary', cls: 'hs-back' }));
    panel.append(row);
    if (v.side[me] === 'guard' && (L.mode === 'search' || v.myAct?.k === 'search')) {
      // 捕まえたい侵入者を顔で選ぶ（今この区域にいる人、隣の区域の人の順）
      const here2 = v.pos[me];
      const near = v.players.filter((q) => v.side[q] === 'intruder' && (v.pos[q] === here2 || ADJ[here2].includes(v.pos[q])));
      const box = h('div', { class: 'hs-search' }, h('div', { class: 'small' }, t('hs.searchPick', { zone: zoneName(here2) })),
        h('div', { class: 'hs-faces' }, near.length ? near.map((q) => {
          const el = token(v, ui, q, { pick: v.ready ? undefined : () => set({ k: 'search', target: q }) });
          if (v.myAct?.k === 'search' && v.myAct.target === q) el.classList.add('on');
          el.append(h('small', { class: 'where' }, v.pos[q] === here2 ? t('hs.hereNow') : zoneName(v.pos[q])));
          return el;
        }) : h('span', { class: 'dim small' }, t('hs.noneNear'))),
        h('div', { class: 'dim small' }, t('hs.searchNote')),
        (v.myStreak ?? 0) >= 1 ? h('div', { class: 'small hs-warn' }, t('hs.repeatNote', { pct: Math.round(HS_CONF.repeatSearchCapture * 100) })) : null);
      panel.append(box);
    }
  }
  return { board, panel };
}

/** 練習卓（会場の時間でない時）の会話：同じ陣営の人と、右の欄から話す */
function practiceTalk(v: HsView, ui: MatchUi): HTMLElement | null {
  if (ui.hallMode || v.self === 'spectator' || v.phase !== 'act' || v.ready) return null;
  const me = v.self as CharId;
  const talk = heistTalk(ui.slot, ui);
  const mates = v.players.filter((q) => q !== me && v.side[q] === v.side[me]) as NpcId[];
  const api = { say: (text: string) => toast(text, 'info', 3200), close: () => {} };
  const run = async (npc: NpcId) => {
    const cmds = talk.commands(npc).filter((c) => !c.disabled);
    const { choose } = await import('../dom');
    const c = await choose<number | null>(nameOf(ui, npc), t('hs.practiceTalk'), [...cmds.map((x, i) => ({ label: x.label, value: i as number | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (c === null) return;
    await cmds[c].run(api);
    ui.rerender();
  };
  return h('div', { class: 'hs-ptalk' }, h('h4', null, t('hs.talkMates')), h('div', { class: 'hs-faces' }, mates.map((q) => {
    const el = token(v, ui, q, { pick: () => void run(q) });
    if (talk.inbox(q).length) el.classList.add('call');
    return el;
  })));
}

/** 結果の段階：その手の出来事と、分配の判断 */
function resultView(v: HsView, ui: MatchUi): HTMLElement {
  const L = v.log[v.log.length - 1];
  const me = v.self as CharId;
  const wrap = h('div', { class: 'hs-result' });
  // 見出しの行に「次へ」を置く（横画面で結果が長くても、押すボタンが画面の外に出ないように）
  const head = h('div', { class: 'hs-result-head' }, h('div', { class: 'hs-big' }, t('hs.resultOf', { n: L.turn + 1 })));
  wrap.append(head);
  const evs = h('div', { class: 'hs-evs' }, turnLines(L, ui));
  // 結果の後の一言：自分が関わった話の結果を、関わった人が口にする（守った・破った・外れた・うまくいった）
  const reacts = hsReactions(v, L.turn, { max: 3, cold: (q) => isCold(NPC_BY_ID[q as NpcId]?.personality ?? { scheming: 0 }) });
  const said = reacts.length ? h('div', { class: 'hs-reacts' }, reacts.map((r) => h('div', { class: 'hs-react' }, face(r.who), h('span', null, `「${hsLine(r.key, { zone: r.zone ? zoneName(r.zone) : '', about: r.about ? nameOf(ui, r.about) : '' })}」`)))) : null;
  const mine = v.offers.filter((o) => o.turn === L.turn && o.kept !== undefined && (o.reply === 'yes' || o.condReply === 'yes'));
  const kept = mine.length ? (h('div', { class: 'hs-kept' }, mine.map((o) => h('div', { class: 'small' }, face(o.to), ' ', offerText(o, (id) => nameOf(ui, id)), ' — ', h('b', { class: o.kept ? 'ok' : o.kept === false ? 'ng' : 'dim' }, o.kept ? t('hs.st.kept') : o.kept === false ? t('hs.st.broken') : t('hs.st.unknown')))))) : null;
  for (const a of v.decide) {
    const sh = v.shares.find((x) => x.id === a.share);
    if (!sh) continue;
    wrap.append(h('div', { class: 'hs-decide' }, h('b', null, t('hs.decideTitle')), h('div', null, t(a.kind === 'deliver' ? 'hs.decideDeliver' : 'hs.decideRecover', { loot: a.loot, name: nameOf(ui, sh.taker) })),
      h('div', { class: 'dim small' }, t('hs.decideNote')),
      h('div', { class: 'row', style: 'gap:10px;justify-content:center' },
        button(t('hs.keep'), () => ui.submit({ t: 'share', ach: a.id, keep: true } satisfies HsMove), { kind: 'primary' }),
        button(t('hs.break'), () => ui.submit({ t: 'share', ach: a.id, keep: false } satisfies HsMove)))));
  }
  if (v.self !== 'spectator' && !v.decide.length) {
    const s = ui.slot.state as HsState;
    if (!s.seen[me]) head.append(button(v.turn >= HS_TURNS - 1 ? t('hs.toFinal') : t('hs.next', { n: v.turn + 2 }), () => ui.submit({ t: 'next' } satisfies HsMove), { kind: 'primary', autofocus: true }));
    else head.append(h('div', { class: 'dim' }, t('hs.waitOthers')));
  }
  if (said) wrap.append(said);
  wrap.append(evs);
  if (kept) wrap.append(kept);
  return wrap;
}

/** 終了：チームの結果と、全員の個人点の内訳 */
export function finalView(v: HsView, ui: MatchUi): HTMLElement {
  const win = v.delivered >= v.need ? 'intruder' : 'guard';
  const s = ui.slot.state as HsState;
  const order = ui.engine.ranking(s).flat();
  const cols = ['team', 'unlock', 'deliver', 'recover', 'capture', 'share', 'total'] as const;
  const totals = order.map((p) => v.breakdown[p].total);
  return h('div', { class: 'hs-final' },
    h('div', { class: `hs-big hs-win ${win}` }, t(`hs.win.${win}`, { n: v.delivered, m: LOOT_TOTAL - v.delivered })),
    h('table', { class: 'hs-table' },
      h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, ''), h('th', null, t('hs.col.side')), cols.map((c) => h('th', null, t(`hs.col.${c}`))), h('th', null, t('hs.col.caught')), h('th', null, t('hs.col.idle')))),
      h('tbody', null, order.map((p, i) => {
        const b = v.breakdown[p];
        const tie = totals.filter((x) => x === b.total).length > 1;
        return h('tr', { class: `${v.side[p]}${p === v.self ? ' me' : ''}` },
          h('td', null, String(i + 1), tie ? h('small', { class: 'hs-prio', title: t('hs.prioTip') }, t('hs.prio')) : null),
          h('td', { class: 'who' }, face(p), nameOf(ui, p)),
          h('td', null, t(`hs.side.${v.side[p]}`)),
          h('td', null, String(b.team)), h('td', null, String(b.unlock)), h('td', null, String(b.deliver)),
          h('td', null, String(b.recover), b.recoverVoid ? h('small', { class: 'dim', title: t('hs.voidTip') }, ` (${t('hs.void', { n: b.recoverVoid })})`) : null),
          h('td', null, String(b.capture ?? 0)),
          h('td', null, b.shareIn || b.shareOut ? `${b.shareIn ? `+${b.shareIn}` : ''}${b.shareOut ? ` −${b.shareOut}` : ''}` : '—'),
          h('td', { class: 'tot' }, String(b.total)),
          h('td', null, String(v.caught[p] ?? 0)), h('td', null, String(v.idle[p] ?? 0)));
      }))),
    h('div', { class: 'dim small' }, t('hs.finalNote')));
}

export function renderHs(v: HsView, ui: MatchUi): { main: Child; side: Child } {
  const L = ui.local as Local;
  // 練習卓（記録なし）では関係・友好度を動かさない
  if (G.state && !ui.slot.practice && !G.state.flags.practiceSandbox) applyHeistSocial(G.state, ui.slot.state as HsState);
  if (v.phase === 'done') {
    // 模型卓・操作卓を調べられるのは競技の間だけ
    if (G.state) delete G.state.flags.hsLive;
    return { main: finalView(v, ui), side: null };
  }
  const side = h('div', { class: 'hs-side' }, myPoints(v, ui), planRecord(v, ui), practiceTalk(v, ui),
    v.log.length && v.phase === 'act' ? h('div', { class: 'hs-last' }, h('h4', null, t('hs.lastTurn', { n: v.log.length })), turnLines(v.log[v.log.length - 1], ui)) : null);
  if (v.phase === 'result') {
    const board = heistBoard(v, ui, { compact: true });
    if (L.fxSeen !== v.log.length && v.log.length) { L.fxSeen = v.log.length; boardFx(board, v.log[v.log.length - 1], v); }
    return { main: h('div', { class: 'hs-wrap' }, topBar(v, ui), board, resultView(v, ui)), side };
  }
  const me = v.self as CharId;
  if (v.self === 'spectator') return { main: h('div', { class: 'hs-wrap' }, topBar(v, ui), heistBoard(v, ui)), side };
  const { board, panel } = actionPanel(v, ui, L);
  const held = !canAct(v, v.self as CharId);
  const inbox = !ui.hallMode ? v.offers.filter((o) => o.to === me && o.reply === 'pending' && o.turn === v.turn) : [];
  const foot = ui.hallMode
    ? (held ? h('div', { class: 'row', style: 'justify-content:center;gap:10px' }, button(t('mk.backToHall'), () => ui.hallBack?.(), { kind: 'primary', cls: 'hs-back' })) : null)
    : !v.ready ? h('div', { class: 'row', style: 'justify-content:center' }, button(t('hs.readyBtn'), () => ui.submit({ t: 'ready' } satisfies HsMove), { kind: 'primary' })) : h('div', { class: 'dim' }, t('hs.waitOthers'));
  return {
    main: h('div', { class: 'hs-wrap' }, topBar(v, ui), board, panel,
      inbox.length ? h('div', { class: 'hs-inbox' }, inbox.map((o) => h('div', { class: 'row', style: 'gap:8px' }, face(o.from), h('span', null, offerText(o, (id) => nameOf(ui, id))),
        button(t('hs.reply.yes'), () => ui.submit({ t: 'reply', offer: o.id, r: 'yes' } satisfies HsMove), { small: true }),
        o.share || !['open', 'together', 'carry', 'other', 'decoy', 'hold', 'target', 'mine', 'swap'].includes(o.kind) ? null : button(t('hs.reply.condShort'), () => ui.submit({ t: 'reply', offer: o.id, r: 'cond', reason: 'share' } satisfies HsMove), { small: true }),
        button(t('hs.reply.no'), () => ui.submit({ t: 'reply', offer: o.id, r: 'no', reason: 'cost' } satisfies HsMove), { small: true })))) : null,
      foot),
    side,
  };
}

export { replyLine };

