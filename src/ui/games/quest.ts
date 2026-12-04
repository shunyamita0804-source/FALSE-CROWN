/**
 * クラウン・クエストの画面（docs/quest.md）。
 *
 * - 端末（帯の「端末」で開く）：ホーム・お題・ログ・順位の 4 タブ。右上の丸い × で会場へ戻る。
 * - 装置（会場で調べると開く）：A の探索点の発見、A の金庫（8 枚の並べ替え）、C の天秤（両皿に置いて量る）、C のガラスの台（答えの組）。
 * 文字は少なく、絵と数字で見せる（絵は ui/games/questart.ts の仮の線画。正式素材は依頼中）。
 */
import './quest.css';
import { Sound } from '../../audio/audio';
import { t } from '../../i18n/i18n';
import { shortName } from '../../core/state';
import type { CharId } from '../../data/characters';
import { A_EVENTS, B_COLORS, C_IDS, type BRule } from '../../matches/quest_gen';
import { DURATION_MS, QC, REF_IDS, type QLog, type QuestState, type QuestView } from '../../matches/quest';
import { Q_KEYS, type QKey } from '../../matches/quest_places';
import { button, clear, closablePanel, closeLayer, closeX, confirmDialog, fmtTime, h, openLayer, toast, type Layer } from '../dom';
import { face } from '../art';
import type { MatchUi } from '../matchui';
import { B_HEX, clueView, colorChip, eventIcon, keyBadge, logView, orderView, ruleChip, weighView, weightChip } from './questart';

type Tab = 'home' | 'task' | 'log' | 'rank';
const TABS: { id: Tab; ic: string }[] = [{ id: 'home', ic: '⌂' }, { id: 'task', ic: '◇' }, { id: 'log', ic: '≡' }, { id: 'rank', ic: '♛' }];
const AP = QC.approved;

const viewOf = (ui: MatchUi) => ui.engine.view(ui.slot.state, 'hero') as QuestView;
const nm = (ui: MatchUi, id: CharId) => (id === 'hero' ? t('quest.you') : shortName(ui.state, id));

/** B の床の小さな地図（色・数字・入口と出口・自分の必須マス） */
export function bMiniMap(v: QuestView, opts: { big?: boolean } = {}): HTMLElement {
  const b = v.b;
  const grid = h('div', { class: `qb-map${opts.big ? ' big' : ''}`, style: `grid-template-columns:repeat(${b.cols},1fr)` });
  b.cells.forEach((c, i) => {
    const req = b.req.indexOf(i);
    grid.append(h('span', { class: `qb-cell${req >= 0 ? ' req' : ''}`, style: `--c:${B_HEX[c.c]}` }, colorChip(c.c, c.n, 'in-cell'), req >= 0 ? h('i', { class: 'qb-req' }, b.req.length > 1 ? String(req + 1) : '★') : null));
  });
  const foot = h('div', { class: 'qb-foot', style: `grid-template-columns:repeat(${b.cols},1fr)` }, Array.from({ length: b.cols }, (_, x) => h('span', null, x === b.startCol ? h('b', { class: 'qb-in' }, t('quest.b.in', { n: b.startNum })) : x === b.goalCol ? h('b', { class: 'qb-out' }, t('quest.b.out')) : '')));
  return h('div', { class: 'qb-mapwrap' }, grid, foot);
}

/** 端末の 4 タブ */
export function renderQuest(v: QuestView, ui: MatchUi): { main: HTMLElement } {
  const tab = (ui.local.tab as Tab) ?? 'home';
  const setTab = (x: Tab) => { ui.local.tab = x; Sound.se('select'); ui.rerender(); };
  const out = !v.mine || v.mine.done !== undefined || v.mine.gaveUp !== undefined;
  if (v.phase === 'done' || out) return { main: resultView(v, ui) };
  const nav = h('div', { class: 'qt-nav' }, TABS.map((x) => h('button', { class: `qt-tab${tab === x.id ? ' on' : ''}`, type: 'button', onclick: () => setTab(x.id) }, h('i', null, x.ic), h('span', null, t(`quest.tab.${x.id}`)))));
  const body = tab === 'home' ? homeTab(v, ui) : tab === 'task' ? taskTab(v, ui) : tab === 'log' ? logTab(v, ui) : rankTab(v, ui);
  const x = ui.hallBack ? closeX(t('common.close'), () => ui.hallBack?.(), 'qt-x') : null;
  return { main: h('div', { class: 'q-term' }, nav, h('div', { class: 'qt-body' }, body), x) };
}

function keysRow(v: QuestView): HTMLElement {
  return h('div', { class: 'q-keys' }, Q_KEYS.map((k) => keyBadge(k, v.mine?.keys[k] !== undefined)));
}

function homeTab(v: QuestView, ui: MatchUi): HTMLElement {
  const me = v.mine!;
  const st = ui.slot.state as QuestState;
  const wait = (until: number) => (until > v.t ? h('b', { class: 'q-wait' }, `${Math.ceil((until - v.t) / 1000)}s`) : null);
  const pacts = st.pacts.filter((p) => p.a === 'hero' || p.b === 'hero');
  const rooms = h('div', { class: 'q-home-rooms' },
    h('div', { class: `q-home-room${me.keys.A !== undefined ? ' got' : ''}` }, h('b', null, 'A'), h('span', null, t('quest.home.a')), h('small', null, t('quest.home.seen', { n: me.inspected.length, max: st.puzzle.a.points.length })), wait(me.aWait)),
    h('div', { class: `q-home-room${me.keys.B !== undefined ? ' got' : ''}` }, h('b', null, 'B'), h('span', null, t('quest.home.b')), h('small', null, t('quest.home.req'))),
    h('div', { class: `q-home-room${me.keys.C !== undefined ? ' got' : ''}` }, h('b', null, 'C'), h('span', null, t('quest.home.c')), h('b', { class: 'q-target' }, `${v.cTarget ?? '?'}g`), wait(me.cWait)),
  );
  return h('div', { class: 'qt-home' },
    keysRow(v),
    rooms,
    h('div', { class: 'qt-sec' }, h('small', null, t('quest.home.myB')), bMiniMap(v)),
    pacts.length ? h('div', { class: 'qt-sec' }, h('small', null, t('quest.home.pacts')), pacts.map((p) => {
      const other = p.a === 'hero' ? p.b : p.a;
      const mine = p.a === 'hero' ? p.ra : p.rb;
      return h('div', { class: 'q-pact' }, face(other), h('span', null, t('quest.home.pact', { name: nm(ui, other), them: p.a === 'hero' ? p.rb : p.ra, me: mine })));
    })) : null,
    h('div', { class: 'qt-giveup' }, button(t('quest.giveup'), async () => {
      if (!(await confirmDialog(t('quest.giveupTitle'), t('quest.giveupText'), { ok: t('quest.giveupOk'), cancel: t('common.cancel'), danger: true, pauses: false }))) return;
      ui.submit({ t: 'giveup' });
    }, { kind: 'ghost', small: true })),
  );
}

function taskTab(v: QuestView, ui: MatchUi): HTMLElement {
  const room = (ui.local.room as QKey) ?? 'A';
  const chips = h('div', { class: 'qt-chips' }, Q_KEYS.map((k) => h('button', { class: `qt-chip${room === k ? ' on' : ''}${v.mine?.keys[k] !== undefined ? ' got' : ''}`, type: 'button', onclick: () => { ui.local.room = k; ui.rerender(); } }, k, h('small', null, t(`quest.room.${k}`)))));
  const body = room === 'A' ? taskA(v, ui) : room === 'B' ? taskB(v, ui) : taskC(v, ui);
  return h('div', { class: 'qt-task' }, chips, body);
}

/** 8 枚の並べ替え（タップで次の空きへ、置いた札をタップで外す） */
function arranger(order: number[], onChange: (o: number[]) => void): HTMLElement {
  const slots = h('div', { class: 'qa-arr-slots' }, Array.from({ length: 8 }, (_, i) => {
    const e = order[i];
    return h('button', { class: `qa-arr-slot${e === undefined ? ' empty' : ''}`, type: 'button', onclick: () => { if (e === undefined) return; onChange(order.filter((x) => x !== e)); } }, h('small', null, String(i + 1)), e === undefined ? null : eventIcon(e));
  }));
  const pool = h('div', { class: 'qa-arr-pool' }, A_EVENTS.map((id, e) => h('button', { class: `qa-arr-card${order.includes(e) ? ' used' : ''}`, type: 'button', disabled: order.includes(e), onclick: () => { if (order.length < 8 && !order.includes(e)) onChange([...order, e]); } }, eventIcon(e), h('small', null, t(`quest.ev.${id}`)))));
  return h('div', { class: 'qa-arr' }, slots, pool);
}

function taskA(v: QuestView, ui: MatchUi): HTMLElement {
  const me = v.mine!;
  const draft = me.draft ?? [];
  return h('div', { class: 'qt-a' },
    h('div', { class: 'qt-lead' }, t('quest.a.lead')),
    arranger(draft, (o) => { ui.submit({ t: 'draft', order: o }); }),
    h('div', { class: 'qt-row' }, button(t('quest.a.clear'), () => ui.submit({ t: 'draft', order: [] }), { small: true, kind: 'ghost' }), h('small', { class: 'dim' }, t('quest.a.where'))),
  );
}

function taskB(v: QuestView, ui: MatchUi): HTMLElement {
  const me = v.mine!;
  const memo = (c: number) => me.memo[`b${c}`];
  const setMemo = (c: number) => {
    const cur = memo(c);
    const next = cur === undefined ? 0 : cur + 1 < v.b.cands.length ? cur + 1 : null;
    ui.submit({ t: 'memo', id: `b${c}`, g: next });
  };
  return h('div', { class: 'qt-b' },
    bMiniMap(v, { big: true }),
    h('div', { class: 'qt-side' },
      h('div', { class: 'qt-lead' }, t('quest.b.lead')),
      h('div', { class: 'qb-cands' }, v.b.cands.map((r: BRule) => ruleChip(r))),
      h('small', { class: 'dim' }, t('quest.b.memo')),
      h('div', { class: 'qb-memo' }, B_COLORS.map((_, c) => h('button', { class: 'qb-memo-row', type: 'button', onclick: () => setMemo(c) }, colorChip(c), h('i', null, '='), memo(c) === undefined ? h('span', { class: 'dim' }, '?') : ruleChip(v.b.cands[memo(c)!])))),
    ),
  );
}

function taskC(v: QuestView, ui: MatchUi): HTMLElement {
  const me = v.mine!;
  const sel = ui.local.cSel as number | undefined;
  const pick = sel === undefined ? null : h('div', { class: 'qc-pick' }, h('small', null, t('quest.c.memoFor', { id: C_IDS[sel] })), h('div', { class: 'qc-pick-nums' },
    Array.from({ length: QC.provisional.c.weightMax - QC.provisional.c.weightMin + 1 }, (_, k) => {
      const g = QC.provisional.c.weightMin + k;
      return button(String(g), () => { ui.submit({ t: 'memo', id: `c${sel}`, g }); ui.local.cSel = undefined; ui.rerender(); }, { small: true, kind: me.memo[`c${sel}`] === g ? 'primary' : 'secondary' });
    }),
    button('×', () => { ui.submit({ t: 'memo', id: `c${sel}`, g: null }); ui.local.cSel = undefined; ui.rerender(); }, { small: true, kind: 'ghost' })));
  return h('div', { class: 'qt-c' },
    h('div', { class: 'qc-target-row' }, h('small', null, t('quest.c.target')), h('b', { class: 'q-target big' }, `${v.cTarget ?? '?'}g`)),
    h('div', { class: 'qt-lead' }, t('quest.c.lead')),
    h('div', { class: 'qc-refs' }, h('small', null, t('quest.c.refs')), REF_IDS.map((x) => weightChip(x))),
    h('div', { class: 'qc-memos' }, C_IDS.map((id, i) => h('button', { class: `qc-memo${sel === i ? ' on' : ''}`, type: 'button', onclick: () => { ui.local.cSel = sel === i ? undefined : i; ui.rerender(); } }, weightChip(id), h('b', null, me.memo[`c${i}`] !== undefined ? `${me.memo[`c${i}`]}g` : '?')))),
    pick,
    h('small', { class: 'dim' }, t('quest.c.where')),
  );
}

function logTab(v: QuestView, ui: MatchUi): HTMLElement {
  const f = (ui.local.logF as QKey | 'all') ?? 'all';
  const chips = h('div', { class: 'qt-chips' }, (['all', ...Q_KEYS] as const).map((k) => h('button', { class: `qt-chip${f === k ? ' on' : ''}`, type: 'button', onclick: () => { ui.local.logF = k; ui.rerender(); } }, k === 'all' ? t('quest.log.all') : k)));
  const list = v.log.filter((e) => e.r !== 'K' && (f === 'all' || e.r === f)).slice(-80).reverse();
  return h('div', { class: 'qt-log' }, chips, list.length ? h('div', { class: 'qt-loglist' }, list.map((e) => logView(e))) : h('div', { class: 'dim qt-empty' }, t('quest.log.none')));
}

function rankTab(v: QuestView, ui: MatchUi): HTMLElement {
  const rows = v.finish.map((x, i) => h('div', { class: 'q-rank-row' }, h('b', { class: 'q-rank-n' }, String(i + 1)), face(x.id), h('span', null, nm(ui, x.id)), h('small', null, fmtTime(x.t))));
  const playing = v.players.filter((p) => !v.finish.some((x) => x.id === p) && !v.gaveUp.includes(p));
  return h('div', { class: 'qt-rank' },
    h('small', { class: 'dim' }, t('quest.rank.note')),
    rows.length ? h('div', { class: 'q-rank-list' }, rows) : h('div', { class: 'dim qt-empty' }, t('quest.rank.none')),
    h('div', { class: 'q-rank-faces' }, playing.map((p) => h('span', { class: 'q-rank-face' }, face(p), h('small', null, nm(ui, p))))),
    v.gaveUp.length ? h('div', { class: 'q-rank-faces out' }, h('small', null, t('quest.rank.gaveUp')), v.gaveUp.map((p) => face(p))) : null,
  );
}

function resultView(v: QuestView, ui: MatchUi): HTMLElement {
  const me = v.mine;
  const n = me ? Q_KEYS.filter((k) => me.keys[k] !== undefined).length : 0;
  const rank = v.ranking ? v.ranking.indexOf('hero') + 1 : v.finish.findIndex((x) => x.id === 'hero') + 1;
  return h('div', { class: 'q-result' },
    me ? keysRow(v) : null,
    h('div', { class: 'q-result-big' }, me?.done !== undefined ? t('quest.res.done', { time: fmtTime(me.done) }) : me?.gaveUp !== undefined ? t('quest.res.gaveUp') : t('quest.res.keys', { n })),
    rank > 0 ? h('div', { class: 'q-result-rank' }, t('quest.res.rank', { n: rank })) : h('div', { class: 'dim' }, t('quest.res.waiting')),
    rankTab(v, ui),
  );
}

// ---------------- 会場の装置 ----------------

let devLayer: Layer | null = null;
export const questPanelOpen = () => !!devLayer;
export function closeQuestPanel(): void {
  if (devLayer) closeLayer(devLayer);
  devLayer = null;
}

/** 装置の画面を開く（右上の ×。外を押しても閉じない：細かい操作の途中） */
function openDev(title: string, build: (rebuild: () => void, close: () => void) => HTMLElement, cls: string): Promise<void> {
  closeQuestPanel();
  return new Promise((resolve) => {
    const body = h('div', { class: 'q-dev-body' });
    const close = () => { closeQuestPanel(); resolve(); };
    const rebuild = () => { clear(body); body.append(build(rebuild, close)); };
    rebuild();
    const el = closablePanel(title, body, close, { cls: `q-dev ${cls}`, outside: false });
    devLayer = openLayer(el, { pausesClock: false, name: 'questDev', onCancel: close });
  });
}

/** A の探索点：見つけた物を見せる（同じ所は何度でも調べられ、なくならない） */
export function showFind(ui: MatchUi, pt: number): Promise<void> {
  ui.submit({ t: 'inspect', pt });
  const v = viewOf(ui);
  const e = [...v.log].reverse().find((x) => x.r === 'A' && x.src === 'seen' && x.pt === pt);
  Sound.se('page');
  return openDev(t(e?.clue ? 'quest.a.findTitle' : 'quest.a.searchTitle'), () => h('div', { class: 'qa-find' },
    e?.clue ? clueView(e.clue) : h('div', { class: 'qa-dud big' }, h('span', null, '—'), h('small', null, t('quest.dud'))),
    h('small', { class: 'dim' }, t('quest.a.findNote')),
  ), 'qa-find-dev');
}

/** A の金庫：8 枚を並べて答える（外れると 30 秒待つ。下書きは残る） */
export function openSafe(ui: MatchUi): Promise<void> {
  return openDev(t('quest.a.safeTitle'), (rebuild, close) => {
    const v = viewOf(ui);
    const me = v.mine!;
    if (me.keys.A !== undefined) return h('div', { class: 'q-dev-done' }, keyBadge('A', true), t('quest.gotKey', { k: 'A' }));
    const order = (ui.local.safe as number[] | undefined) ?? [...(me.draft ?? [])];
    const wait = me.aWait > v.t ? Math.ceil((me.aWait - v.t) / 1000) : 0;
    const go = button(wait ? t('quest.waitS', { n: wait }) : t('quest.a.answer'), () => {
      ui.submit({ t: 'draft', order });
      ui.submit({ t: 'aAnswer', order });
      const after = viewOf(ui).mine!;
      ui.local.safe = undefined;
      if (after.keys.A !== undefined) { Sound.se('result'); close(); }
      else { Sound.se('error'); toast(t('quest.a.wrong', { n: AP.a.retrySec }), 'bad', 2600); rebuild(); }
    }, { kind: 'primary', disabled: order.length !== 8 || wait > 0 });
    if (wait) setTimeout(() => { if (devLayer) rebuild(); }, 1000);
    return h('div', { class: 'qa-safe' },
      arranger(order, (o) => { ui.local.safe = o; rebuild(); }),
      h('div', { class: 'qt-row' }, button(t('quest.a.clear'), () => { ui.local.safe = []; rebuild(); }, { small: true, kind: 'ghost' }), go),
    );
  }, 'qa-safe-dev');
}

/** C の天秤：未知のおもりと基準のおもりを、左右の皿に置いて量る（数は出ず、傾きだけ） */
export function openScale(ui: MatchUi): Promise<void> {
  const pans = (ui.local.pans as Record<string, 'l' | 'r'> | undefined) ?? {};
  ui.local.pans = pans;
  let tilt: -1 | 0 | 1 | null = null;
  let busy = false;
  return openDev(t('quest.c.scaleTitle'), (rebuild) => {
    const v = viewOf(ui);
    const l = Object.keys(pans).filter((x) => pans[x] === 'l');
    const r = Object.keys(pans).filter((x) => pans[x] === 'r');
    const cycle = (id: string) => {
      if (busy) return;
      const cur = pans[id];
      if (!cur) pans[id] = 'l';
      else if (cur === 'l') pans[id] = 'r';
      else delete pans[id];
      tilt = null;
      Sound.se('chip');
      rebuild();
    };
    const item = (id: string) => h('button', { class: `qc-item${pans[id] ? ' on-' + pans[id] : ''}`, type: 'button', onclick: () => cycle(id) }, weightChip(id));
    const beam = h('div', { class: `qc-beam t${tilt ?? 0}${busy ? ' busy' : ''}` },
      h('div', { class: 'qc-arm' }, h('div', { class: 'qc-dish l' }, l.map((x) => weightChip(x))), h('div', { class: 'qc-dish r' }, r.map((x) => weightChip(x)))),
      h('div', { class: 'qc-post' }));
    const weighBtn = button(t('quest.c.weigh'), () => {
      if (!l.length && !r.length) return;
      busy = true;
      tilt = 0;
      rebuild();
      ui.submit({ t: 'weigh', l, r });
      const last = [...viewOf(ui).log].reverse().find((x) => x.w);
      Sound.se('creak');
      setTimeout(() => { busy = false; tilt = last?.w?.res ?? 0; Sound.se('drop'); if (devLayer) rebuild(); }, 900);
    }, { kind: 'primary', disabled: busy || (!l.length && !r.length) });
    const recent = v.log.filter((x) => x.r === 'C' && x.w && x.src === 'seen').slice(-4).reverse();
    return h('div', { class: 'qc-scale' },
      beam,
      h('div', { class: 'qc-tray' }, h('div', { class: 'qc-tray-row' }, C_IDS.map((id) => item(id))), h('div', { class: 'qc-tray-row refs' }, REF_IDS.map((id) => item(id)))),
      h('small', { class: 'dim' }, t('quest.c.scaleNote')),
      h('div', { class: 'qt-row' }, button(t('quest.c.empty'), () => { for (const k of Object.keys(pans)) delete pans[k]; tilt = null; rebuild(); }, { small: true, kind: 'ghost' }), weighBtn),
      recent.length ? h('div', { class: 'qc-recent' }, recent.map((x) => weighView(x.w!))) : null,
    );
  }, 'qc-scale-dev');
}

/** C のガラスの台：指定重量になる未知のおもりの組を置いて答える（外れると 30 秒待つ） */
export function openCDevice(ui: MatchUi): Promise<void> {
  let set = (ui.local.cSet as number | undefined) ?? 0;
  return openDev(t('quest.c.devTitle'), (rebuild, close) => {
    const v = viewOf(ui);
    const me = v.mine!;
    if (me.keys.C !== undefined) return h('div', { class: 'q-dev-done' }, keyBadge('C', true), t('quest.gotKey', { k: 'C' }));
    const wait = me.cWait > v.t ? Math.ceil((me.cWait - v.t) / 1000) : 0;
    if (wait) setTimeout(() => { if (devLayer) rebuild(); }, 1000);
    const memoSum = C_IDS.reduce((a, _, i) => a + (set & (1 << i) ? me.memo[`c${i}`] ?? 0 : 0), 0);
    const allMemo = C_IDS.every((_, i) => !(set & (1 << i)) || me.memo[`c${i}`] !== undefined);
    return h('div', { class: 'qc-dev' },
      h('div', { class: 'qc-target-row' }, h('small', null, t('quest.c.target')), h('b', { class: 'q-target big' }, `${v.cTarget ?? '?'}g`)),
      h('div', { class: 'qc-tray-row' }, C_IDS.map((id, i) => h('button', { class: `qc-item${set & (1 << i) ? ' on-l' : ''}`, type: 'button', onclick: () => { set ^= 1 << i; ui.local.cSet = set; Sound.se('chip'); rebuild(); } }, weightChip(id), h('small', null, me.memo[`c${i}`] !== undefined ? `${me.memo[`c${i}`]}g` : '?')))),
      h('div', { class: 'qc-sum' }, set ? (allMemo ? t('quest.c.memoSum', { n: memoSum }) : t('quest.c.memoPart')) : ''),
      h('div', { class: 'qt-row' }, button(wait ? t('quest.waitS', { n: wait }) : t('quest.c.answer'), () => {
        ui.submit({ t: 'cAnswer', set });
        const after = viewOf(ui).mine!;
        if (after.keys.C !== undefined) { Sound.se('result'); ui.local.cSet = 0; close(); }
        else { Sound.se('error'); toast(t('quest.c.wrong', { n: AP.c.retrySec }), 'bad', 2600); rebuild(); }
      }, { kind: 'primary', disabled: !set || wait > 0 })),
    );
  }, 'qc-dev-dev');
}

/** 残り時間（帯の外で使う） */
export const questLeft = (st: QuestState) => Math.max(0, DURATION_MS - st.t);
export { logView, orderView };
export type { QLog };
