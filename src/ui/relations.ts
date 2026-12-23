/**
 * 手帳「関係一覧」タブ。主人公と各参加者の関係を一覧にし、人を選ぶと人物と約束の詳細を開く。
 * 表示だけを担当する（中身は core/relationview.ts。状態を書き換えず、一覧を開くだけで新しい情報は得ない）。
 */
import { bothMeters } from './friendui';
import { ALLY_COLORS, knownAlliances, type KnownAlliance, mapEdges, heroStatus, otherRelations, profileLine, relationRows, rescueWith, dealsWith, type OtherRelation, type PromiseView, type RelationRow, type RelFilter, type RelSort } from '../core/relationview';
import { shortName } from '../core/state';
import { factionView } from '../core/talkEvents';
import type { Deal, GameState } from '../core/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { describeDeal } from '../npc/negotiation';
import { Sound } from '../audio/audio';
import { day12, face } from './art';
import { abilityBlock } from './abilitychart';
import { closablePanel, closeLayer, h, openLayer, type Child, type Layer } from './dom';

/** 手帳を開いている間の並べ替えと絞り込み（閉じても次に開いた時に同じ） */
const view: { sort: RelSort; filter: RelFilter; side: 'mine' | 'others' | 'map' } = { sort: 'name', filter: {}, side: 'mine' };

/** 親密度〈推定〉のゲージ（0 = 未確認） */
export function stepGauge(step: number, cls = ''): HTMLElement {
  return h('div', { class: `rl-step ${cls}` },
    step === 0 ? h('span', { class: 'dim small' }, t('rel.unconfirmed'))
      : [h('span', { class: `rel-steps s${step}` }, [1, 2, 3, 4, 5].map((n) => h('i', { class: n <= step ? 'on' : '' }))), h('small', { class: 'dim' }, t(`people.step${step}`))]);
}

function houseTag(r: { alive: boolean; outDay?: number; house: 'living' | 'prison' | null }): HTMLElement {
  if (!r.alive) return h('span', { class: 'tag out' }, t('people.out', { day: r.outDay ?? 0 }));
  if (!r.house) return h('span', { class: 'dim small' }, t('rel.houseNone'));
  return h('span', { class: `tag ${r.house}` }, t(r.house === 'prison' ? 'house.prison' : 'house.living'));
}

const pvList = (list: PromiseView[]): Child => (list.length ? list.map((p) => h('div', { class: 'rl-pv' }, p.short)) : h('span', { class: 'dim small' }, t('rel.none')));

export type RelSide = 'mine' | 'others' | 'map' | 'allies' | 'faction';

/**
 * 関係一覧。手帳の小さな切り替え（関係一覧・同盟・関係図・他の人どうし）ごとに 1 画面ずつ出す。
 * 並べ替えと絞り込みは、表の見出しを押して切り替える（ボタンの段を減らし、一覧を広く見せる。本人の要望 2026-11-30）。
 */
export function renderRelations(s: GameState, rerender: () => void, side: RelSide = 'mine'): Child[] {
  view.side = side === 'allies' || side === 'faction' ? view.side : side;
  if (side === 'others') return renderOthers(s);
  if (side === 'map') return renderMap(s);
  if (side === 'allies') return renderAllies(s);
  if (side === 'faction') return renderFaction(s);
  const rows = relationRows(s, view.sort, view.filter);
  const hb = (label: string, on: boolean, fn: () => void, mark: string) => h('button', { class: `rl-hbtn${on ? ' on' : ''}`, type: 'button', 'aria-pressed': String(on), onclick: () => { Sound.se('page'); fn(); rerender(); } }, label, h('i', null, mark === '▼' ? (day12('sort_desc', 'rl-sort', '▼') ?? mark) : mark));
  const head = h('div', { class: 'rl-row rl-head', role: 'row' },
    hb(t('rel.col.person'), view.sort === 'name', () => (view.sort = 'name'), view.sort === 'name' ? '▼' : ''),
    hb(t('rel.col.step'), view.sort === 'step', () => (view.sort = 'step'), view.sort === 'step' ? '▼' : ''),
    hb(t('rel.col.coop'), !!view.filter.coop, () => (view.filter.coop = !view.filter.coop), view.filter.coop ? t('rel.hOnly') : ''),
    hb(t('rel.col.promise'), !!view.filter.promise, () => (view.filter.promise = !view.filter.promise), view.filter.promise ? t('rel.hOnly') : ''),
    h('span', null, t('rel.col.house')));
  const list = rows.map((r) => h('button', { class: `rl-row${r.alive ? '' : ' rl-out'}`, type: 'button', onclick: () => { Sound.se('page'); openRelationDetail(s, r.id); } },
    h('span', { class: 'rl-who' }, face(r.id), h('b', null, r.name)),
    h('div', { class: 'rl-step' }, bothMeters(s, r.id, true)),
    h('span', { class: 'rl-cell' }, pvList(r.coop)),
    h('span', { class: 'rl-cell' }, pvList(r.promises)),
    h('span', { class: 'rl-cell' }, houseTag(r))));
  return [
    h('div', { class: 'dim small nb-note' }, t('rel.note'), ' ', t('rel.headNote')),
    h('div', { class: 'rl-table', role: 'table' }, head, ...(list.length ? list : [h('div', { class: 'dim rl-empty' }, t('rel.empty'))])),
  ];
}

/** 同盟の図：主人公が知っている同盟ごとに、色の枠で顔を並べる（頭の上の握手の丸と同じ色。隠れた同盟は出さない） */
function renderAllies(s: GameState): Child[] {
  const groups = knownAlliances(s);
  const card = (g: KnownAlliance) => {
    const col = g.color >= 0 ? ALLY_COLORS[g.color] : '#8a8fa3';
    return h('div', { class: `al-card${g.mine ? ' mine' : ''}${g.sure ? '' : ' rumor'}`, style: `--al:${col}` },
      h('div', { class: 'al-head' }, (g.color >= 0 ? day12(`alliance_dot_${g.color + 1}`, 'al-dot-img') : null) ?? h('i', { class: 'al-dot' }), h('b', null, t(g.mine ? 'rel.al.mine' : g.sure ? 'rel.al.sure' : 'rel.al.rumor')), h('span', { class: 'dim small' }, t('rel.al.since', { day: g.day }))),
      h('div', { class: 'al-people' }, ...g.members.map((m) => h('button', { class: `al-p${s.actors[m]?.alive ? '' : ' out'}`, type: 'button', onclick: () => { if (m === 'hero') return; Sound.se('page'); openRelationDetail(s, m as NpcId); } }, face(m), h('span', null, m === 'hero' ? t('pf.you') : shortName(s, m))))));
  };
  return [
    h('div', { class: 'dim small nb-note' }, t('rel.al.note')),
    groups.length ? h('div', { class: 'al-grid' }, ...groups.map(card)) : h('div', { class: 'dim rl-empty' }, t('rel.al.none')),
  ];
}

/**
 * 派閥（2026-12-04 本人の案）：左＝自分の側、真ん中＝中立、右＝対立側（集まりごとに縦に分ける）。
 * 主人公が知っていることだけ。聞いただけの人は薄く「たぶん」を付ける
 */
function renderFaction(s: GameState): Child[] {
  const v = factionView(s);
  const person = (id: NpcId, tag?: string, heard = false) => h('button', { class: `fc-p${heard ? ' heard' : ''}`, type: 'button', onclick: () => { Sound.se('page'); openRelationDetail(s, id); } },
    face(id), h('span', null, shortName(s, id)), tag ? h('small', null, tag) : null);
  const col = (cls: string, title: string, body: Child[]) => h('div', { class: `fc-col ${cls}` }, h('h4', null, title), ...(body.length ? body : [h('div', { class: 'dim small' }, t('fc.empty'))]));
  return [
    h('div', { class: 'dim small nb-note' }, t('fc.note')),
    h('div', { class: 'fc-grid' },
      col('mine', t('fc.mine'), [h('div', { class: 'fc-box' }, h('button', { class: 'fc-p you', type: 'button' }, face('hero'), h('span', null, t('pf.you'))), ...v.mine.map((m) => person(m.id, t(`fc.why.${m.why}`))))]),
      col('neutral', t('fc.neutral'), v.neutral.length ? [h('div', { class: 'fc-box' }, ...v.neutral.map((id) => person(id)))] : []),
      col('foe', t('fc.foe'), v.foes.map((g) => h('div', { class: 'fc-box' }, ...g.map((f) => person(f.id, f.sure ? undefined : t('fc.heard'), !f.sure)))))),
  ];
}

const SOURCE_CLS: Record<OtherRelation['source'], string> = { sight: 'fact', self: 'self', rumor: 'rumor', public: 'pub' };

function otherLine(s: GameState, o: OtherRelation): HTMLElement {
  const src = o.source === 'rumor' && o.teller ? t('rel.src.rumorFrom', { name: shortName(s, o.teller) }) : o.source === 'self' && o.teller ? t('rel.src.selfFrom', { name: shortName(s, o.teller) }) : t(`rel.src.${o.source}`);
  return h('div', { class: 'entry rl-other' },
    h('span', { class: 'rl-pair' }, face(o.pair[0], 'sm'), face(o.pair[1], 'sm')),
    h('div', { class: 'col grow', style: 'gap:2px' },
      h('div', null, h('span', { class: `tag ${SOURCE_CLS[o.source]}` }, src), h('span', { class: 'tag pub' }, t(`rel.sure.${o.sure}`)), h('span', { class: 'dim small' }, `DAY${o.day}`)),
      h('div', { class: 'small' }, o.info.text)));
}

function renderOthers(s: GameState): Child[] {
  const list = otherRelations(s);
  return [h('div', { class: 'dim small nb-note' }, t('rel.othersNote')), ...(list.length ? list.map((o) => otherLine(s, o)) : [h('div', { class: 'dim rl-empty' }, t('rel.othersNone'))])];
}

/** pledge（v0.29.0 の協力の約束）は、まだ describeDeal に無い版でも読める文にする */
function dealText(s: GameState, d: Deal): string {
  if ((d.kind as string) === 'pledge') return t('rel.pledgeText', { name: shortName(s, d.from === 'hero' ? d.to : d.from), day: d.untilDay });
  return describeDeal(s, d);
}

function detailBody(s: GameState, id: NpcId): HTMLElement {
  const r = relationRows(s).find((x) => x.id === id) as RelationRow;
  const def = NPC_BY_ID[id];
  const prof = profileLine(s, id);
  const deals = dealsWith(s, id);
  const dealRows = deals.map((d) => {
    const st = heroStatus(s, d);
    return h('div', { class: 'entry' }, h('span', { class: `tag ${st === 'active' ? 'fact' : ''}` }, t(`deal.status.${st}`)), h('span', { class: 'dim small' }, `DAY${d.day}　`), dealText(s, d), d.endReason ? h('span', { class: 'dim small' }, `（${d.endReason}）`) : null);
  });
  const rescue = rescueWith(s, id).map((p) => h('div', { class: 'entry' }, h('span', { class: 'tag fact' }, t('deal.status.active')), p.short));
  const others = otherRelations(s, id);
  return h('div', { class: 'col rl-detail', style: 'gap:10px' },
    h('div', { class: 'row', style: 'gap:16px;align-items:center' }, face(id, 'lg'),
      h('div', { class: 'col grow', style: 'gap:4px' },
        h('div', null, h('b', { class: 'gold', style: 'font-size:1.15em' }, r.name), '　', h('span', { class: 'dim small' }, prof ?? t('people.unmet')), '　', houseTag(r)),
        prof ? h('div', { class: 'small' }, def.profile) : null)),
    // 能力の目安は、人物を開いてすぐ目に入るように、名前のすぐ下に置く（本人の指摘 2026-11-29：チャートが見当たらない）
    abilityBlock(s, id),
    h('div', { class: 'note-box' }, h('div', { class: 'row', style: 'gap:12px;align-items:center' }, h('b', null, t('rel.col.step')), bothMeters(s, id)), h('div', { class: 'small dim', style: 'margin-top:4px' }, t('fr.note'))),
    h('h4', { class: 'gold' }, t('rel.detail.coop')),
    r.coop.length ? r.coop.map((p) => h('div', { class: 'entry' }, h('span', { class: 'tag fact' }, t('deal.status.active')), dealText(s, p.deal!))) : h('div', { class: 'dim small' }, t('rel.none')),
    h('h4', { class: 'gold' }, t('rel.detail.deals')),
    h('div', { class: 'small dim' }, t('rel.promiseNote')),
    ...(dealRows.length || rescue.length ? [...rescue, ...dealRows] : [h('div', { class: 'dim small' }, t('deals.none'))]),
    h('h4', { class: 'gold' }, t('rel.detail.others')),
    ...(others.length ? others.map((o) => otherLine(s, o)) : [h('div', { class: 'dim small' }, t('rel.othersNone'))]));
}

export function openRelationDetail(s: GameState, id: NpcId): void {
  let layer: Layer;
  const done = () => closeLayer(layer);
  const el = closablePanel(t('rel.detail.title'), h('div', { class: 'scroll rl-detail-scroll' }, detailBody(s, id)), done, { wide: true, cls: 'rl-dialog' });
  layer = openLayer(el, { onCancel: done, pausesClock: true, name: 'relation' });
}

/**
 * 関係図：参加者の顔を輪に並べ、主人公が知っている関係を線で結ぶ。確かめた同盟は実線、噂・推測は点線。
 * 顔の枠（自分は選択中の枠）と凡例の線は DAY1〜2 UI 納品。図の線は角度が自由なので SVG のまま、納品の線と同じ色・太さ・点線にそろえる。
 */
function renderMap(s: GameState): Child[] {
  const ids = (['hero', ...Object.keys(NPC_BY_ID)] as CharId[]).filter((id) => s.actors[id]);
  // 顔（約 72）と名前（約 30）を縦に積むので、上下の端で名前が枠の外へ出ないよう、楕円は縦に低め。左右は名前（約 120）がはみ出さない幅
  const W = 840, H = 560, cx = W / 2, cy = H / 2 - 12, rx = 338, ry = 226;
  const pos = new Map<CharId, { x: number; y: number }>();
  ids.forEach((id, i) => {
    const a = -Math.PI / 2 + (i / ids.length) * Math.PI * 2;
    pos.set(id, { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  });
  const edges = mapEdges(s);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'rm-svg');
  for (const e of edges) {
    const p = pos.get(e.a), q = pos.get(e.b);
    if (!p || !q) continue;
    const ln = document.createElementNS(NS, 'line');
    ln.setAttribute('x1', String(p.x)); ln.setAttribute('y1', String(p.y));
    ln.setAttribute('x2', String(q.x)); ln.setAttribute('y2', String(q.y));
    ln.setAttribute('class', `rm-line ${e.kind}`);
    const tt = document.createElementNS(NS, 'title');
    tt.textContent = `DAY${e.day}　${e.text}`;
    ln.append(tt);
    svg.append(ln);
  }
  const people = ids.map((id) => {
    const p = pos.get(id)!;
    const out = !s.actors[id].alive;
    return h('div', { class: `rm-p${out ? ' out' : ''}${id === 'hero' ? ' me' : ''}`, style: `left:${(p.x / W) * 100}%;top:${(p.y / H) * 100}%` }, h('div', { class: 'rm-fw' }, face(id, 'rm-face'), day12(id === 'hero' ? 'portrait_selected_ring' : 'portrait_socket_ring', 'rm-socket')), h('span', null, id === 'hero' ? t('pf.you') : shortName(s, id)));
  });
  const legend = h('div', { class: 'rm-legend small' }, h('span', null, day12('relation_confirmed', 'rm-keyimg') ?? h('i', { class: 'rm-key ally' }), t('rel.map.ally')), h('span', null, day12('relation_rumor', 'rm-keyimg') ?? h('i', { class: 'rm-key rumor' }), t('rel.map.rumor')));
  // 線は 2 人ずつなので、同じ同盟の文が人数分くり返される。同じ日の同じ文は 1 つにまとめる
  const notes = edges.sort((a, b) => b.day - a.day).filter((e, i, all) => all.findIndex((x) => x.day === e.day && x.kind === e.kind && x.text === e.text) === i);
  const list = notes.length
    ? notes.map((e) => h('div', { class: 'entry small' }, h('div', null, h('span', { class: `tag ${e.kind === 'ally' ? 'fact' : ''}` }, t(e.kind === 'ally' ? 'rel.map.ally' : 'rel.map.rumor')), h('span', { class: 'dim' }, `　DAY ${e.day}`)), e.text))
    : [h('div', { class: 'dim small' }, t('rel.map.none'))];
  return [h('div', { class: 'dim small nb-note' }, t('rel.map.note')), h('div', { class: 'rm-cols' }, h('div', { class: 'rm-wrap' }, svg, ...people), h('div', { class: 'rm-side' }, legend, ...list))];
}
