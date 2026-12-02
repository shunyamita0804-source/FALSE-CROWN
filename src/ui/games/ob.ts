/**
 * クラウン・アウトブレイク（試作）の画面。町の地図・顔・数と、本人だけの端末で分かるようにする。
 * - 町の地図：4 施設（遊園地・映画館・市場・駅）、診療所、安全な倉庫、支援、休み。公開では顔が各場所へ動く（ゲートと同じ動き）。
 * - 端末（ホールの「端末を開く」から）：開始役職・今の状態・確定点／仮得点・行動の登録（確認の後に決定、決定後は変えられない）。
 * - 公開：全員の行き先と増え方（確定と仮を合わせた数）、本人だけの結果（感染・防いだ・治った・支援）。
 * - 終了：仮得点の半分と開始時の感染者の補償を足した最終順位。全員の開始役職を明かす。
 * 絵の素材（UI の依頼 ZIP「アウトブレイクの町の地図と端末」）が届くまで、印は文字と記号で出す（色だけで区別しない）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { shortName } from '../../core/state';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { AREAS, OB_CONF, OB_ROUNDS, alarmAnswer, type Area, type Dest, type ObAct, type ObMove, type ObNote, type ObPrivate, type ObState, type ObView, type Role, type Status } from '../../matches/ob';
import { face, portraitUrl } from '../art';
import { assetUrl } from '../../assets/registry';
import { button, choose, clear, closeLayer, h, openLayer, toast, type Child, type Layer } from '../dom';
import { obLineup } from './oblineup';
import type { MatchUi } from '../matchui';

const PTS = OB_CONF.pts;
/** 場所の記号（絵が届くまで。文字と一緒に出す） */
export const DEST_MARK: Record<Dest, string> = { park: '🎡', cinema: '🎬', market: '🧺', station: '🚉', clinic: '🌿', safe: '📦', support: '🤝', rest: '💤' };
export const destName = (d: Dest) => t(`ob.dest.${d}`);
export const roleName = (r: Role) => t(`ob.role.${r}`);
export const statusName = (x: Status) => t(`ob.status.${x}`);

export function actLabel(a: ObAct | null, name: (id: CharId) => string): string {
  if (!a) return t('ob.notReg');
  if (a.k === 'area') return `${DEST_MARK[a.area]} ${destName(a.area)}`;
  if (a.k === 'support') return `${DEST_MARK.support} ${t('ob.act.supportTo', { name: name(a.to) })}`;
  if (a.k === 'treat') return `${DEST_MARK.clinic} ${t('ob.act.treatTo', { name: name(a.to) })}`;
  if (a.k === 'treated') return `${DEST_MARK.clinic} ${t('ob.act.treated')}`;
  if (a.k === 'safe') return `${DEST_MARK.safe} ${t('ob.act.safe')}`;
  return `${DEST_MARK.rest} ${t('ob.act.rest')}`;
}

/** 納品の部品（UI「アウトブレイクの町の地図と端末」v1、public/assets/ui/games/ob/）。無ければ記号と文字で出す */
const obUrl = (n: string) => assetUrl(`ui/games/ob/${n}`);
const obImg = (n: string, cls = '') => { const u = obUrl(n); return u ? h('img', { class: cls, src: u, alt: '', draggable: 'false' }) : null; };
const ICON: Partial<Record<Dest, string>> = { park: 'ob_icon_park', cinema: 'ob_icon_cinema', market: 'ob_icon_market', station: 'ob_icon_station', safe: 'ob_icon_safe', support: 'ob_icon_support', clinic: 'ob_icon_treated' };
/** 場所の印（絵の印、無ければ記号） */
export const destIcon = (d: Dest, cls = 'ob-ic') => (ICON[d] && obImg(ICON[d]!, cls)) || h('span', { class: 'ob-mark' }, DEST_MARK[d]);
/** 札（9-slice の絵の上に文字。左 48px に印が入っている） */
const tag = (art: string, cls: string, mark: string, text: string) => {
  const u = obUrl(art);
  return u ? h('span', { class: `ob-tag ${cls}`, style: `border-image-source:url("${u}")` }, text) : h('span', { class: `ob-badge ${cls}` }, mark, ' ', text);
};
export const roleBadge = (r: Role | null) => (r ? tag(`ob_role_${r === 'carrier' ? 'carrier' : r === 'healer' ? 'healer' : 'normal'}`, `role-${r}`, r === 'carrier' ? '◆' : r === 'healer' ? '✚' : '●', roleName(r)) : null);
export const statusBadge = (x: Status | null) => (x ? tag(x === 'infected' ? 'ob_tag_infected' : 'ob_tag_clean', `st-${x}`, x === 'infected' ? '✸' : '◯', statusName(x)) : null);

/** 本人の点（確定・仮） */
export const myPoints = (v: ObView) => h('span', { class: 'ob-pts' }, h('small', null, t('ob.banked')), h('b', null, String(v.banked)), h('small', null, t('ob.pending')), h('b', { class: 'pend' }, String(v.pending)));

/** 町の地図の上の置き場所（納品の layout_sample.json、地図 2200×920 の座標）。faces は顔を並べる前庭 */
const MAP_W = 2200;
const MAP_H = 920;
const SPOTS: Record<'park' | 'cinema' | 'market' | 'station' | 'clinic' | 'safe', { x: number; y: number; w: number; h: number; faces: [number, number, number, number] }> = {
  park: { x: 320, y: 75, w: 400, h: 300, faces: [320, 262, 400, 120] },
  cinema: { x: 1340, y: 75, w: 400, h: 300, faces: [1340, 262, 400, 120] },
  market: { x: 320, y: 505, w: 400, h: 300, faces: [320, 692, 400, 120] },
  station: { x: 1340, y: 505, w: 400, h: 300, faces: [1340, 692, 400, 120] },
  clinic: { x: 900, y: 316, w: 280, h: 220, faces: [880, 500, 320, 90] },
  safe: { x: 1860, y: 680, w: 280, h: 220, faces: [1700, 770, 480, 120] },
};
const pc = (v: number, of: number) => `${(v / of) * 100}%`;

/** 町の地図：場所ごとの箱。中に顔を入れる。counts は施設の人数（公開後）。
 *  pick があれば、施設・診療所・安全な倉庫を押して選べる（端末。押すと枠が光り、右下の「決定」で登録。本人の指摘 2026-12-02） */
export function townMap(opts: { slots?: Partial<Record<Dest, HTMLElement>>; counts?: Partial<Record<Area, number>>; mine?: Dest | null; small?: boolean; pick?: (d: Dest) => void; sel?: Dest | null; noStrip?: boolean } = {}): { el: HTMLElement; slots: Record<Dest, HTMLElement> } {
  const slots = {} as Record<Dest, HTMLElement>;
  const label = (d: Dest) => {
    const area = AREAS.includes(d as Area);
    const n = area ? opts.counts?.[d as Area] : undefined;
    return h('div', { class: 'ob-place-head' }, h('b', null, destName(d)),
      area ? h('small', null, t('ob.placePts', { solo: PTS.solo, shared: PTS.shared })) : d === 'safe' ? h('small', null, t('ob.placeSafe', { n: PTS.safe })) : d === 'clinic' && opts.pick ? h('small', null, t('ob.act.treated')) : null,
      n !== undefined ? h('span', { class: 'ob-count' }, t('ob.countN', { n })) : null);
  };
  const facesOf = (d: Dest) => (slots[d] = opts.slots?.[d] ?? h('div', { class: 'ob-faces' }));
  const bg = obUrl('ob_town_map');
  const pickable = (d: Dest) => !!opts.pick && (AREAS.includes(d as Area) || d === 'safe' || d === 'clinic');
  const cls = (d: Dest) => `${opts.mine === d ? ' mine' : ''}${opts.sel === d ? ' sel' : ''}${pickable(d) ? ' pickable' : ''}`;
  const onPick = (d: Dest) => (pickable(d) ? { onclick: () => { Sound.se('select'); opts.pick!(d); }, role: 'button', 'aria-label': destName(d), 'aria-pressed': String(opts.sel === d), 'data-pick': d } : {});
  // 支援・休みは地図の外の帯（町のどこにも行かない）。端末では下のバーに出すので、帯は出さない
  const strip = opts.pick || opts.noStrip ? null : h('div', { class: 'ob-strip' }, (['support', 'rest'] as Dest[]).map((d) => h('div', { class: `ob-place p-${d}${opts.mine === d ? ' mine' : ''}`, 'data-dest': d }, h('div', { class: 'ob-place-head' }, destIcon(d), h('b', null, destName(d))), facesOf(d))));
  if (!bg) {
    const order: Dest[] = ['park', 'cinema', 'safe', 'clinic', 'market', 'station'];
    const cells = order.map((d) => h('div', { class: `ob-place p-${d}${AREAS.includes(d as Area) ? ' facility' : ''}${cls(d)}`, 'data-dest': d, ...onPick(d) }, h('div', { class: 'row', style: 'gap:4px' }, destIcon(d), label(d)), facesOf(d)));
    return { el: h('div', { class: `ob-mapwrap${opts.small ? ' small' : ''}${opts.pick ? ' picking' : ''}` }, h('div', { class: 'ob-map grid' }, cells), strip), slots };
  }
  const layer = (Object.keys(SPOTS) as (keyof typeof SPOTS)[]).map((d) => {
    const sp = SPOTS[d];
    const art = obImg(d === 'clinic' ? 'ob_spot_clinic' : d === 'safe' ? 'ob_spot_safe' : `ob_facility_${d}`, 'ob-fac-img');
    const [fx, fy, fw, fh] = sp.faces;
    return h('div', { class: `ob-spot p-${d}${cls(d)}`, 'data-dest': d },
      h('div', { class: 'ob-fac', style: `left:${pc(sp.x, MAP_W)};top:${pc(sp.y, MAP_H)};width:${pc(sp.w, MAP_W)};height:${pc(sp.h, MAP_H)}`, ...onPick(d) }, art),
      h('div', { class: 'ob-spot-label', style: `left:${pc(sp.x + sp.w / 2, MAP_W)};top:${pc(Math.max(0, sp.y - 30), MAP_H)}`, ...onPick(d) }, label(d)),
      h('div', { class: 'ob-faces-at', style: `left:${pc(fx, MAP_W)};top:${pc(fy, MAP_H)};width:${pc(fw, MAP_W)};min-height:${pc(fh, MAP_H)}` }, facesOf(d)));
  });
  return { el: h('div', { class: `ob-mapwrap${opts.small ? ' small' : ''}${opts.pick ? ' picking' : ''}` }, h('div', { class: 'ob-map art', style: `background-image:url("${bg}")` }, layer), strip), slots };
}

/** 一瞬の効果（顔の上に 0.6 秒。motion.md の推奨どおり） */
export function fxOn(el: HTMLElement, kind: 'infected' | 'cured' | 'guarded'): void {
  const img = obImg(`ob_fx_${kind}`, `ob-fx fx-${kind}`);
  if (!img) return;
  el.append(img);
  setTimeout(() => img.remove(), 700);
}

/** 暫定の順位（確定と仮の合計。未確定を含むことを明記） */
function standings(v: ObView, ui: MatchUi, gains?: Record<string, number>): HTMLElement {
  const me = v.self as CharId;
  const fin = v.phase === 'done';
  return h('div', { class: 'cg-rank ob-rank' },
    h('div', { class: 'dim small' }, fin ? t('ob.finalRank') : t('ob.provRank')),
    v.rows.map((r) => h('div', { class: `cg-rankrow${r.id === me ? ' me' : ''}` },
      h('span', { class: 'no' }, String(r.rank)), face(r.id), h('span', { class: 'nm' }, ui.name(r.id)),
      gains ? h('span', { class: `cg-gain${gains[r.id] ? '' : ' zero'}` }, `+${gains[r.id] ?? 0}`) : null,
      h('b', null, String(r.total)))));
}

/** 本人だけに届いた結果の文 */
export function privLines(x: ObPrivate | undefined, v: ObView, name: (id: CharId) => string): string[] {
  if (!x) return [];
  const out: string[] = [];
  const L = v.log[x.round];
  const me = v.self as CharId;
  if (x.infected) out.push(t('ob.priv.infected'));
  if (x.guarded) out.push(t('ob.priv.guarded'));
  if (x.cured) out.push(t('ob.priv.cured'));
  if (x.treatOk === true) out.push(t('ob.priv.treatOk', { n: PTS.treat }));
  if (x.treatOk === false) out.push(t('ob.priv.treatClean'));
  if (x.treatNone) out.push(t('ob.priv.treatNone'));
  if (x.supportIn) out.push(t('ob.priv.supportIn', { n: x.supportIn }));
  if (x.supportLanded && L) out.push(t('ob.priv.supportLanded', { name: name(L.supportTo[me]) }));
  if (x.supportFizzle && L) out.push(t('ob.priv.supportFizzle', { name: name(L.supportTo[me]) }));
  if (x.banked || x.pending) out.push(t('ob.priv.gain', { b: x.banked, p: x.pending }));
  if (L?.auto.includes(me)) out.push(t('ob.priv.auto'));
  return out;
}

interface Local { reveal?: HTMLElement; revealRound?: number; gotDevice?: boolean; sel?: Sel }

/** 公開の演出：顔が町の地図の各場所へ動く */
function revealView(v: ObView, ui: MatchUi, L: Local): HTMLElement {
  const round = v.log.length - 1;
  if (L.reveal && L.revealRound === round) return L.reveal;
  const res = v.log[round];
  const me = v.self as CharId;
  const map = townMap({ mine: res.dest[me] });
  const pool = h('div', { class: 'cg-pool ob-pool' });
  const chips = new Map<CharId, HTMLElement>();
  for (const p of v.players) {
    const sup = res.dest[p] === 'support' ? res.supportTo[p] : null;
    const el = h('div', { class: `cg-chip ob-chip${p === me ? ' me' : ''}` }, face(p), h('span', { class: 'nm' }, ui.name(p)), sup ? h('small', { class: 'ob-to' }, `→${ui.name(sup)}`) : null, h('b', { class: 'cg-chip-gain' }));
    chips.set(p, el);
    pool.append(el);
  }
  const nextSlot = h('div', { class: 'cg-reveal-next' });
  const after = h('div', { class: 'cg-after' });
  const wrap = h('div', { class: 'cg-revealwrap ob-reveal' },
    h('div', { class: 'cg-reveal-head' }, h('div', { class: 'cg-big' }, t('ob.revealTitle', { n: round + 1 })), nextSlot),
    pool, map.el, after);
  L.reveal = wrap;
  L.revealRound = round;
  const order = [...v.players].sort((a, b) => Object.keys(DEST_MARK).indexOf(res.dest[a]) - Object.keys(DEST_MARK).indexOf(res.dest[b]));
  let i = 0;
  const step = () => {
    if (!wrap.isConnected && i > 0) return;
    const p = order[i++];
    if (!p) { done(); return; }
    const el = chips.get(p)!;
    const first = el.getBoundingClientRect();
    map.slots[res.dest[p]].append(el);
    const last = el.getBoundingClientRect();
    el.style.transform = `translate(${first.left - last.left}px, ${first.top - last.top}px)`;
    el.getBoundingClientRect();
    el.classList.add('moving');
    el.style.transform = '';
    Sound.se('chip');
    setTimeout(step, 140);
  };
  const done = () => {
    for (const a of AREAS) map.el.querySelector(`[data-dest="${a}"] .ob-place-head`)?.append(h('span', { class: 'ob-count' }, t('ob.countN', { n: res.counts[a] })));
    for (const p of v.players) {
      const el = chips.get(p)!;
      el.querySelector('.cg-chip-gain')!.textContent = `+${res.gain[p]}`;
      el.classList.toggle('zero', !res.gain[p]);
      if (res.auto.includes(p)) el.append(h('small', { class: 'cg-auto' }, t('ob.autoRest')));
    }
    const mine = v.priv.find((x) => x.round === round);
    const myChip = chips.get(me);
    if (myChip && mine) { if (mine.infected) fxOn(myChip, 'infected'); else if (mine.guarded) fxOn(myChip, 'guarded'); else if (mine.cured) fxOn(myChip, 'cured'); }
    const lines = privLines(mine, v, ui.name);
    Sound.se(mine?.infected ? 'error' : 'result');
    after.append(h('div', { class: 'cg-after-row' },
      h('div', { class: 'ob-privcard' }, h('h4', null, t('ob.privTitle')), h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' }, roleBadge(v.myRole), statusBadge(v.myStatus), myPoints(v)),
        lines.length ? lines.map((l) => h('div', { class: 'small' }, l)) : h('div', { class: 'dim small' }, t('ob.priv.none')),
        h('div', { class: 'dim small' }, t('ob.privNote'))),
      standings(v, ui, res.gain)));
    if (v.self !== 'spectator' && !v.ready) nextSlot.append(button(round >= OB_ROUNDS - 1 ? t('ob.toFinal') : t('ob.next', { n: round + 2 }), () => { nextSlot.replaceChildren(h('div', { class: 'dim small' }, t('ob.waitOthers'))); ui.submit({ t: 'ready' } satisfies ObMove); }, { kind: 'primary', autofocus: true }));
  };
  setTimeout(step, 450);
  map.el.addEventListener('dblclick', () => { while (i < order.length) { const p = order[i++]; map.slots[res.dest[p]].append(chips.get(p)!); } });
  return wrap;
}

/** 選んだ行動の注意（決定の前に、選んだ物の下へ出す。決定したら変えられない） */
function actWarnings(v: ObView, a: ObAct, name: (id: CharId) => string): string[] {
  const warn: string[] = [];
  const last = v.round >= v.rounds - 1;
  if ((a.k === 'area' || a.k === 'safe') && v.myStatus === 'infected') warn.push(t('ob.warn.pendingNow'));
  if (a.k === 'area' && v.myStatus === 'clean') warn.push(v.desk.some((d) => d.item === 'guard' && d.round === v.round && !d.void) ? t('ob.warn.guarded') : t('ob.warn.areaRisk'));
  if (a.k === 'support') warn.push(t('ob.warn.support', { cap: PTS.supportRoundCap, name: name(a.to) }));
  if (a.k === 'treated') warn.push(v.myStatus === 'clean' ? t('ob.warn.treatedClean') : t('ob.warn.treated'));
  if (a.k === 'treat') warn.push(t('ob.warn.treat', { name: name(a.to), n: PTS.treat }));
  if (last && (a.k === 'area' || a.k === 'safe') && v.myStatus === 'infected') warn.push(t('ob.warn.lastHalf'));
  return warn;
}

/** 役職の絵（本番の絵 ob_roleart_<役職> が届くまでは、仮の絵：役職の色の札に、役職の印と光の輪を重ねる） */
const ROLE_FX: Record<Role, string> = { normal: 'ob_fx_guarded', carrier: 'ob_fx_infected', healer: 'ob_fx_cured' };
export function roleArt(r: Role | null, size: 'lg' | 'sm' = 'lg'): HTMLElement | null {
  if (!r) return null;
  const real = obImg(`ob_roleart_${r}`, 'ob-roleart-img');
  if (real) return h('div', { class: `ob-roleart ${size} r-${r} real` }, real, h('b', { class: 'ob-roleart-name' }, roleName(r)));
  const badge = obUrl(`ob_role_${r}`);
  return h('div', { class: `ob-roleart ${size} r-${r} temp`, 'data-temp': '1' },
    obImg(ROLE_FX[r], 'ob-roleart-fx'),
    badge ? h('i', { class: 'ob-roleart-mark', style: `background-image:url("${badge}")` }) : h('i', { class: 'ob-roleart-mark txt' }, r === 'carrier' ? '◆' : r === 'healer' ? '✚' : '●'),
    h('b', { class: 'ob-roleart-name' }, roleName(r)));
}

/** 端末で選んでいる物（まだ決定していない）。support・treat は相手を選ぶまで決定できない */
type Sel = { k: 'area'; area: Area } | { k: 'safe' } | { k: 'treated' } | { k: 'support'; to?: CharId } | { k: 'treat'; to?: CharId };
const selDest = (x: Sel | undefined): Dest | null => (!x ? null : x.k === 'area' ? x.area : x.k === 'safe' ? 'safe' : x.k === 'treated' ? 'clinic' : null);
const selAct = (x: Sel | undefined): ObAct | null => (!x ? null : x.k === 'support' || x.k === 'treat' ? (x.to ? ({ k: x.k, to: x.to } as ObAct) : null) : (x as ObAct));

/** 端末：本人だけの表示と行動の登録。町の地図を押して場所、下のバーでコマンドを選び（枠が光る）、右下の赤い「決定」で登録する */
export function deviceView(v: ObView, ui: MatchUi): HTMLElement {
  const name = (id: CharId) => ui.name(id);
  const L = ui.local as Local;
  const me = v.self as CharId;
  const open = !v.myReg && v.phase === 'talk';
  const sel = open ? L.sel : undefined;
  const choose_ = (x: Sel) => { L.sel = x; ui.rerender(); };
  const reg = () => {
    const a = selAct(L.sel);
    if (!a || !open) return;
    ui.submit({ t: 'reg', a } satisfies ObMove);
    const now = ui.engine.view(ui.slot.state, 'hero') as ObView;
    if (now.myReg) { Sound.se('confirm'); toast(t('ob.regToast', { act: actLabel(now.myReg, name) }), 'good', 2200); L.sel = undefined; }
    ui.rerender();
  };
  const pickDest = (d: Dest) => {
    if (!open) return;
    if (AREAS.includes(d as Area)) choose_({ k: 'area', area: d as Area });
    else if (d === 'safe') choose_({ k: 'safe' });
    else if (d === 'clinic') choose_({ k: 'treated' });
  };
  const mine = v.myReg ? (v.myReg.k === 'area' ? v.myReg.area : v.myReg.k === 'safe' ? 'safe' : v.myReg.k === 'treated' || v.myReg.k === 'treat' ? 'clinic' : v.myReg.k === 'support' ? 'support' : 'rest') : null;
  const map = townMap({ pick: open ? pickDest : undefined, sel: selDest(sel), mine: mine as Dest | null, noStrip: true });
  // 下のバーのコマンド（地図の外の行動）。押すと枠が光る
  const cmd = (k: Sel['k'], icon: Dest, label: string, sub: string, extra = '') => {
    const on = sel?.k === k;
    const b = h('button', { class: `ob-cmd${on ? ' sel' : ''}${extra}`, type: 'button', disabled: !open, 'aria-pressed': String(on), 'data-cmd': k },
      destIcon(icon), h('span', { class: 'ob-cmd-l' }, h('b', null, label), h('small', null, sub)));
    b.addEventListener('click', () => {
      Sound.se('select');
      if (k === 'support' || k === 'treat') choose_({ k, to: sel?.k === k ? sel.to : undefined });
      else choose_({ k } as Sel);
    });
    return b;
  };
  const cmds = [
    cmd('safe', 'safe', t('ob.act.safe'), t('ob.sub.safe', { n: PTS.safe })),
    cmd('treated', 'clinic', t('ob.act.treated'), t('ob.sub.treated')),
    cmd('support', 'support', t('ob.act.support'), t('ob.sub.support', { cap: PTS.supportRoundCap })),
    v.myRole === 'healer' ? cmd('treat', 'clinic', t('ob.act.treat'), t('ob.sub.treat', { n: PTS.treat }), ' healer') : null,
  ];
  const ready = !!selAct(sel);
  // 決定ボタンの絵（UI の依頼 1202_8 の B。届くまでは CSS の赤い丸）
  const dn = obUrl('ob_decide_normal');
  const decide = h('button', { class: `ob-decide${dn ? ' art' : ''}`, type: 'button', disabled: !ready, 'aria-label': t('ob.decide'), style: dn ? `--dn:url("${dn}");--dp:url("${obUrl('ob_decide_pressed') ?? dn}");--dd:url("${obUrl('ob_decide_disabled') ?? dn}")` : '' }, h('span', null, t('ob.decide')));
  decide.addEventListener('click', () => reg());
  // 支援・治療する：相手の顔を押して選ぶ（光る）
  const target = sel && (sel.k === 'support' || sel.k === 'treat')
    ? h('div', { class: 'ob-target' }, h('small', null, t('ob.pickPerson')),
      v.players.filter((q) => q !== me).map((q) => {
        const on = sel.to === q;
        const b = h('button', { class: `ob-target-face${on ? ' sel' : ''}`, type: 'button', 'aria-pressed': String(on), 'data-to': q }, face(q), h('span', null, name(q)));
        b.addEventListener('click', () => { Sound.se('select'); choose_({ k: sel.k, to: q } as Sel); });
        return b;
      }))
    : null;
  const act = selAct(sel);
  const selLine = open
    ? h('div', { class: `ob-selline${act ? ' on' : ''}` },
      act ? h('b', null, actLabel(act, name)) : h('span', null, sel ? t('ob.pickPersonFirst') : t('ob.regLead2')),
      act ? actWarnings(v, act, name).map((w) => h('small', { class: 'ob-warn' }, w)) : null)
    : v.myReg
      ? h('div', { class: 'ob-selline done' }, h('b', null, t('ob.regDone'), '：', actLabel(v.myReg, name)), h('small', null, t('ob.regLocked')))
      : null;
  const last = v.priv.find((x) => x.round === v.round - 1);
  const regs = v.players.filter((q) => v.registered[q]);
  const wide = obUrl('ob_device_frame_wide');
  const frame = wide ?? obUrl('ob_device_frame');
  // バーの札と、施設を選んだ時の光る枠（UI 納品 outbreak_v2）。CSS の変数で渡す
  const vars = [['--ob-cmd', obUrl('ob_cmd_plate')], ['--ob-cmd-sel', obUrl('ob_cmd_plate_selected')], ['--ob-glow', obUrl('ob_pick_glow')]].filter(([, u]) => u).map(([k, u]) => `${k}:url("${u}")`).join(';');
  const roleBtn = h('button', { class: 'ob-dev-role', type: 'button', 'aria-label': t('ob.startRole') }, roleArt(v.myRole, 'sm'));
  roleBtn.addEventListener('click', () => void showRole(v));
  return h('div', { class: `ob-device big${wide ? ' wide' : ''}${vars.includes('--ob-cmd:') ? ' plates' : ''}${vars.includes('--ob-glow') ? ' glowart' : ''}`, style: `${frame ? `border-image-source:url("${frame}");` : ''}${vars}` },
    h('div', { class: 'ob-dev-head' },
      roleBtn,
      h('div', { class: 'ob-dev-meta' },
        h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap;align-items:center' },
          h('b', { class: 'ob-dev-title' }, t('ob.device')), h('span', { class: 'dim small' }, t('ob.roundN', { n: v.round + 1, max: v.rounds })),
          h('span', { class: 'ob-dev-line' }, h('small', null, t('ob.startRole')), roleBadge(v.myRole)),
          h('span', { class: 'ob-dev-line' }, h('small', null, t('ob.nowStatus')), statusBadge(v.myStatus)),
          myPoints(v)),
        h('div', { class: 'ob-regs' }, h('small', { class: 'dim' }, t('ob.regsN', { n: regs.length, max: v.players.length })), v.players.map((q) => h('span', { class: `ob-reg-face${v.registered[q] ? ' on' : ''}` }, face(q), v.registered[q] ? h('i', null, '✓') : null))),
        last ? h('div', { class: 'ob-lastpriv small' }, h('small', { class: 'dim' }, t('ob.lastPriv', { n: v.round }), '　'), privLines(last, v, name).join('　')) : null),
      h('div', { class: 'ob-dev-tools' },
        button(t('ob.infoBtn'), () => void openObInfo(() => ui.engine.view(ui.slot.state, 'hero') as ObView, name), { small: true, kind: 'ghost' }),
        ui.hallMode ? button(t('mk.backToHall'), () => ui.hallBack?.(), { small: true }) : null)),
    h('div', { class: 'ob-dev-screen' }, map.el, target),
    selLine,
    h('div', { class: 'ob-dev-bar' }, h('div', { class: 'ob-cmds' }, cmds), decide));
}

/** 役職の絵を大きく見せる（端末の左上の絵を押した時） */
async function showRole(v: ObView): Promise<void> {
  await choose(t('ob.startRole'), roleCard(v), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true });
}

/** 記録（手帳）：出所と時点を分けて並べる。本人の発言／端末で確認／伝聞／管理人の警報。約束 */
export async function openObInfo(view: () => ObView, name: (id: CharId) => string): Promise<void> {
  const v = view();
  const me = v.self as CharId;
  const src = (n: ObNote) => t(`ob.src.${n.src}`);
  const noteText = (n: ObNote) => {
    if (n.field === 'status' && n.src === 'heard') return t('ob.note.heardStatus', { st: statusName(n.value as Status), from: n.from ? name(n.from) : '' });
    if (n.field === 'status') return n.src === 'seen' ? t('ob.note.seenStatus', { st: statusName(n.value as Status) }) : t('ob.note.saidStatus', { st: statusName(n.value as Status) });
    if (n.field === 'role') return t('ob.note.saidRole', { role: roleName(n.value as Role) });
    if (n.field === 'healer') return t('ob.note.heardHealer', { from: name(n.from!) });
    if (n.field === 'dest') return t('ob.note.saidDest', { dest: destName(n.value as Dest) });
    return n.value;
  };
  const people = v.players.filter((q) => q !== me);
  const byPerson = people.map((q) => {
    const list = v.notes.filter((n) => n.about === q).sort((a, b) => a.round - b.round);
    const past = v.log.map((L) => `${L.round + 1}:${DEST_MARK[L.dest[q]]}`).join(' ');
    // 前に言った行き先と、公開された行き先が違った回数（全競技共通の「前に言った話と違った ×N」。設計メモ 2.4）
    const differ = v.notes.filter((n) => n.src === 'said' && n.field === 'dest' && n.about === q && n.from === q && v.log[n.round] && v.log[n.round].dest[q] !== n.value).length;
    return h('div', { class: 'ob-info-person' }, h('div', { class: 'row', style: 'gap:6px' }, face(q), h('b', null, name(q)), h('small', { class: 'dim' }, past), differ ? h('small', { class: 'ob-differ' }, t('ob.info.differ', { n: differ })) : null),
      list.length ? list.map((n) => h('div', { class: `ob-note src-${n.src}` }, h('span', { class: 'ob-src' }, t('ob.roundShort', { n: n.round + 1 }), ' ', src(n), n.from && n.src !== 'seen' && n.from !== q ? `（${name(n.from)}）` : ''), noteText(n))) : h('div', { class: 'dim small' }, t('ob.note.none')));
  });
  const alarms = v.desk.filter((d) => d.item === 'alarm' && !d.void && d.area && d.answer !== undefined).map((d) => h('div', { class: 'ob-note src-alarm' }, h('span', { class: 'ob-src' }, t('ob.roundShort', { n: d.round + 1 }), ' ', t('ob.src.alarm')), t(d.answer ? 'ob.note.alarmYes' : 'ob.note.alarmNo', { n: d.round, dest: destName(d.area!) })));
  const promises = v.offers.filter((o) => o.reply === 'yes' && ['together', 'askSupport', 'offerSupport', 'askTreat', 'rescueAsk', 'rescueOffer', 'isolate'].includes(o.kind)).map((o) => h('div', { class: 'ob-note' }, h('span', { class: 'ob-src' }, t('ob.roundShort', { n: o.round + 1 })), t(`ob.prom.${o.kind}`, { from: o.from === me ? t('ob.me') : name(o.from), to: o.to === me ? t('ob.me') : name(o.to), dest: o.area ? destName(o.area) : '', about: o.about ? (o.about === me ? t('ob.me') : name(o.about)) : '' })));
  await choose(t('ob.infoTitle'), h('div', { class: 'ob-info' },
    h('div', { class: 'dim small' }, t('ob.infoNote')),
    promises.length ? h('div', null, h('h4', null, t('ob.infoPromises')), promises) : null,
    alarms.length ? h('div', null, h('h4', null, t('ob.infoAlarms')), alarms) : null,
    h('h4', null, t('ob.infoPeople')), byPerson), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true });
}

/** 端末に出る開始役職の札（受け取った時に本人だけに見せる） */
export const roleCard = (v: ObView) => h('div', { class: 'ob-role-card' }, roleArt(v.myRole, 'lg'), h('div', { class: 'col', style: 'gap:6px;align-items:flex-start;text-align:left' }, h('small', null, t('ob.startRole')), roleBadge(v.myRole), h('div', { class: 'small' }, t(`ob.roleText.${v.myRole}`, { bonus: PTS.carrierBonus, n: PTS.treat }))));

/** 大会の本番で、主人公が端末を受け取ったか（受付室の管理人から。ui/games/obhall.ts） */
export const OB_DEVICE_FLAG = (day: number) => `obDevice:${day}`;

/** 端末を受け取る（練習卓、または締切が近いのに受付へ来なかった時に管理人が届ける）。開始役職は本人だけに見せる */
export async function receiveDevice(v: ObView, lead = t('ob.receiveText')): Promise<void> {
  const clerk = h('img', { class: 'face lg desk-face', src: portraitUrl('reception_clerk'), alt: '' });
  await choose(t('ob.receiveTitle'), h('div', { class: 'col', style: 'gap:8px;align-items:center' },
    h('div', { class: 'desk-head' }, clerk, h('div', null, lead)), roleCard(v)), [{ label: t('ob.receiveOk'), value: true, kind: 'primary' }], { pauses: false, cancel: true });
}

export function renderOb(v: ObView, ui: MatchUi): { main: Child; side: Child } {
  const L = ui.local as Local;
  const me = v.self as CharId;
  const player = v.self !== 'spectator';
  if (v.phase === 'brief') {
    const first = v.round === 0;
    const lineup = first && player && ui.hallMode && !!G.state && !G.state.flags[OB_DEVICE_FLAG(G.state.day)];
    const go = async () => {
      if (L.gotDevice) return;
      // 大会の本番：相談の前に、全員が受付室で一列に並び、順番に端末を受け取る（本人の指摘 2026-12-02）。練習卓はここで受け取る
      if (lineup) {
        L.gotDevice = true;
        await obLineup(ui.slot.players, async () => { G.state!.flags[OB_DEVICE_FLAG(G.state!.day)] = true; await receiveDevice(v); });
      } else if (first && player && !ui.hallMode) { L.gotDevice = true; await receiveDevice(v); }
      ui.submit({ t: 'ready' } satisfies ObMove);
    };
    return {
      main: h('div', { class: 'cg-brief ob-brief' },
        h('div', { class: 'cg-big' }, t('ob.roundN', { n: v.round + 1, max: v.rounds })),
        townMap({ small: true }).el,
        h('div', { class: 'dim small' }, t('ob.briefNote', { sec: OB_CONF.consultSec })),
        lineup ? h('div', { class: 'note-box small' }, t('ob.briefHall')) : null,
        player && v.round > 0 ? h('div', { class: 'row', style: 'gap:6px;justify-content:center' }, roleBadge(v.myRole), statusBadge(v.myStatus), myPoints(v)) : null,
        player && !v.ready ? button(lineup ? t('ob.toLineup') : first && !ui.hallMode ? t('ob.toDevice') : t('ob.toTalk', { sec: OB_CONF.consultSec }), () => void go(), { kind: 'primary', autofocus: true }) : h('div', { class: 'dim' }, t('ob.waitOthers'))),
      side: standings(v, ui),
    };
  }
  if (v.phase === 'reveal') return { main: revealView(v, ui, L), side: null };
  if (v.phase === 'done') {
    const fin = v.final!;
    return {
      main: h('div', { class: 'cg-final ob-final' }, h('div', { class: 'cg-big' }, t('ob.final')), h('div', { class: 'dim small' }, t('ob.finalNote', { bonus: PTS.carrierBonus })),
        h('table', { class: 'ob-final-table' },
          h('tr', null, h('th', null, ''), h('th', null, ''), h('th', null, t('ob.startRole')), h('th', null, t('ob.banked')), h('th', null, t('ob.halved')), h('th', null, t('ob.bonus')), h('th', null, t('ob.total'))),
          v.rows.map((r) => h('tr', { class: r.id === me ? 'me' : '' }, h('td', null, String(r.rank)), h('td', null, face(r.id), ' ', ui.name(r.id)), h('td', null, roleBadge(v.roles?.[r.id] ?? null)), h('td', null, String(fin[r.id].banked)), h('td', null, fin[r.id].halved ? `${fin[r.id].halved}（−${fin[r.id].lost}）` : '0'), h('td', null, fin[r.id].bonus ? `+${fin[r.id].bonus}` : ''), h('td', null, h('b', null, String(fin[r.id].total))))))),
      side: null,
    };
  }
  // 相談の間（ホールの「端末を開く」、または練習卓）：端末。本番でまだ受け取っていなければ、受付室へ案内する
  if (ui.hallMode && player && G.state && !G.state.flags[OB_DEVICE_FLAG(G.state.day)]) {
    return { main: h('div', { class: 'ob-talk col', style: 'gap:12px;align-items:center' }, h('div', { class: 'note-box' }, t('ob.noDevice')), button(t('mk.backToHall'), () => ui.hallBack?.(), { kind: 'primary' })), side: standings(v, ui) };
  }
  const main = h('div', { class: 'ob-talk' }, deviceView(v, ui),
    !ui.hallMode && player ? h('div', { class: 'ob-inbox' }, v.inbox.map((o) => h('div', { class: 'row', style: 'gap:8px' }, face(o.from), h('span', null, t(`ob.ask.${o.kind}`, { dest: o.area ? destName(o.area) : '', name: o.about ? ui.name(o.about) : '' })),
      button('✓', () => ui.submit({ t: 'reply', offer: o.id, reply: 'yes', answer: o.kind === 'askStatus' ? v.myStatus! : o.kind === 'askRole' ? v.myRole! : undefined } satisfies ObMove), { small: true }),
      button('✕', () => ui.submit({ t: 'reply', offer: o.id, reply: 'no', answer: 'secret' } satisfies ObMove), { small: true })))) : null,
    !ui.hallMode && player && !v.ready ? button(t('ob.readyRest'), () => ui.submit({ t: 'ready' } satisfies ObMove), { kind: 'ghost', small: true }) : null);
  return { main, side: standings(v, ui) };
}

/** ホールのスクリーン：公開されている物だけ（前のラウンドの行き先・登録の数）。登録の中身・感染は映さない */
export function screenBoard(s: ObState, name: (id: CharId) => string): HTMLElement {
  const L = s.log[s.log.length - 1];
  const slots: Partial<Record<Dest, HTMLElement>> = {};
  if (L) for (const p of s.players) (slots[L.dest[p]] ??= h('div', { class: 'ob-faces' })).append(h('span', { class: 'ob-mini' }, face(p), h('small', null, name(p))));
  const regs = s.players.filter((p) => !!s.reg[p]).length;
  return h('div', { class: 'hs-screen ob-screen' },
    h('div', { class: 'hs-screen-title' }, t('eng.ob.name')),
    h('div', { class: 'hs-screen-row' }, h('b', null, t('ob.roundN', { n: Math.min(s.round + 1, OB_ROUNDS), max: OB_ROUNDS })), h('span', null, t('ob.regsN', { n: regs, max: s.players.length })), L ? h('small', null, t('ob.screenLast', { n: L.round + 1 })) : h('small', null, t('ob.screenStart'))),
    townMap({ slots, counts: L?.counts, small: true }).el);
}

void alarmAnswer; void clear; void closeLayer; void openLayer; void G; void shortName;
export type { Layer };
