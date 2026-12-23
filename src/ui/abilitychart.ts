/**
 * 手帳の人物詳細：能力 6 項目の目安（レーダーチャート＋項目名と段階の文字）。
 * 内部の 1〜10 は出さず、5 段階だけを表示する。会っていない人物は「未確認」。
 * 信頼・警戒・恩義・裏切り確率・演技・性格の値は表示しない。主人公のページには出さない（腕前はプレイヤー本人）。
 */
import type { GameState } from '../core/types';
import type { NpcId } from '../data/characters';
import { abilityRows } from '../core/relationview';
import { NPC_BY_ID } from '../data/characters';
import { abilityStep, luckStep, SHOWN_ABILITIES } from '../data/abilities';
import { t } from '../i18n/i18n';
import { h } from './dom';
import { day12Url } from './art';
import { negoParts, selfRows, SELF_RULE } from '../core/selfrecord';
import type { Child } from './dom';
import { MATCHES } from '../matches/registry';

/**
 * レーダーチャート。step 0 は「未評価」（線を中心に寄せず、その軸を点線にして印をつけない）。
 * luckMode：'stat' は NPC の運〈能力値〉、'record' は自分の成績の引き〈記録〉（別の色と点線の軸で、能力と区別する）。
 */
function radarSvg(rowsIn: { key: string; step: number }[], luckMode: 'stat' | 'record' = 'stat'): string {
  // 運の軸は真下に置く（2026-12-01 本人の指示）。6 軸は上から時計回りなので真下は 4 番目。ほかの軸は元の順のまま詰める
  const luckRow = rowsIn.find((r) => r.key === 'luck');
  const others = rowsIn.filter((r) => r.key !== 'luck');
  const rows = luckRow && rowsIn.length % 2 === 0 ? [...others.slice(0, rowsIn.length / 2), luckRow, ...others.slice(rowsIn.length / 2)] : rowsIn;
  const W = 220;
  const cx = W / 2;
  const cy = 104;
  const R = 70;
  const pt = (r: number, i: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / rows.length;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const poly = (r: (i: number) => number) => rows.map((_, i) => pt(r(i), i).map((v) => v.toFixed(1)).join(',')).join(' ');
  // 目盛りの台座（UI 第4便 radar_base：6 軸・5 段、外周の半径は 360 px の画像で 160）。届いていれば目盛りと普通の軸は絵に任せる
  const base = rows.length === 6 ? day12Url('radar_base') : null;
  const k = R / 160;
  const grid = base
    ? `<image href="${base}" x="${(cx - 180 * k).toFixed(1)}" y="${(cy - 180 * k).toFixed(1)}" width="${(360 * k).toFixed(1)}" height="${(360 * k).toFixed(1)}" class="ab-base"/>`
    : [1, 2, 3, 4, 5].map((k) => `<polygon points="${poly(() => (R * k) / 5)}" class="ab-grid"/>`).join('');
  const axes = rows.map((r, i) => { const [x, y] = pt(R, i); const cls = r.step === 0 ? 'ab-grid ab-axis-none' : r.key === 'luck' && luckMode === 'record' ? 'ab-grid ab-axis-luck' : 'ab-grid'; if (base && cls === 'ab-grid') return ''; return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="${cls}"/>`; }).join('');
  // 形は評価のある軸だけで結ぶ（未評価の軸は中心を通さず飛ばす）。運〈記録〉は能力の形に入れず、別の印で示す
  const inShape = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.step > 0 && !(r.key === 'luck' && luckMode === 'record'));
  const shape = inShape.length >= 3 ? `<polygon points="${inShape.map(({ r, i }) => pt((R * r.step) / 5, i).map((v) => v.toFixed(1)).join(',')).join(' ')}" class="ab-shape"/>` : '';
  const dots = inShape.map(({ r, i }) => { const [x, y] = pt((R * r.step) / 5, i); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" class="ab-dot"/>`; }).join('');
  const luckDot = rows.map((r, i) => (r.key === 'luck' && luckMode === 'record' && r.step > 0 ? (() => { const [x, y] = pt((R * r.step) / 5, i); return `<rect x="${(x - 4).toFixed(1)}" y="${(y - 4).toFixed(1)}" width="8" height="8" class="ab-luckdot" transform="rotate(45 ${x.toFixed(1)} ${y.toFixed(1)})"/>`; })() : '')).join('');
  // 左右の名前が絵の外で切れないよう、いちばん長い名前に合わせて左右の余白を広げる（英語の Negotiation・Observation など）
  let pad = 40;
  const labels = rows.map((r, i) => {
    const [x, y] = pt(R + 16, i);
    const anchor = Math.abs(x - cx) < 4 ? 'middle' : x > cx ? 'start' : 'end';
    const name = r.key === 'luck' ? t(luckMode === 'record' ? 'self.luckShort' : 'ability.luck') : t(`ability.${r.key}`);
    const cls = r.key === 'luck' && luckMode === 'record' ? 'ab-label ab-label-luck' : r.step === 0 ? 'ab-label ab-label-none' : 'ab-label';
    const w = [...name].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e80 ? 15.5 : 9.2), 0);
    if (anchor === 'end') pad = Math.max(pad, w - x + 4);
    else if (anchor === 'start') pad = Math.max(pad, x + w - W + 4);
    return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${anchor}" class="${cls}">${name}</text>`;
  }).join('');
  return `<svg viewBox="${(-pad).toFixed(0)} 0 ${(W + pad * 2).toFixed(0)} 210" class="ab-radar" role="img" aria-label="${t('ability.title')}">${grid}${axes}${shape}${dots}${luckDot}${labels}</svg>`;
}

export function abilityBlock(s: GameState, id: NpcId): HTMLElement {
  const rows = abilityRows(s, id);
  if (!rows) return h('div', { class: 'note-box' }, h('b', null, t('ability.title')), h('div', { class: 'small dim', style: 'margin-top:4px' }, t('ability.unknown')));
  const chart = h('div', { class: 'ab-chart' });
  chart.innerHTML = radarSvg(rows);
  const table = h('div', { class: 'ab-table' }, ...rows.map((r) => h('div', { class: 'ab-row' },
    h('b', { class: 'ab-name' }, r.key === 'luck' ? t('ability.luckStat') : t(`ability.${r.key}`)),
    h('span', { class: 'ab-bar', 'aria-hidden': 'true' }, ...[1, 2, 3, 4, 5].map((n) => h('i', { class: n <= r.step ? 'on' : '' }))),
    h('span', { class: 'ab-step' }, t(`ability.step${r.step}`)),
    h('span', { class: 'ab-desc small dim' }, t(`ability.desc.${r.key}`)))));
  return h('div', { class: 'note-box ab-box' },
    h('b', null, t('ability.title')),
    h('div', { class: 'small dim', style: 'margin:2px 0 6px' }, t('ability.note')),
    h('div', { class: 'ab-wrap' }, chart, table));
}

/**
 * 手帳「自分の成績」（本人の依頼 2026-11-29）。同じ 6 項目で、競技の結果と実際の行動から評価する。
 * 表示だけで、操作・勝率・NPC の判断には使わない。記録の無い項目は「未評価」。運は能力値ではなく、引きの記録として別に示す。
 */
export function renderSelfRecord(s: GameState): Child[] {
  const rows = selfRows(s);
  const chart = h('div', { class: 'ab-chart' });
  chart.innerHTML = radarSvg(rows, 'record');
  const nego = negoParts(s);
  const basis = (r: (typeof rows)[number]): string => {
    if (r.key === 'luck') return t('self.basis.luck');
    if (r.key === 'negotiation') {
      if (nego.deal === null) return t('self.basis.negoNone', { n: nego.proposals, min: SELF_RULE.negoMinProposals });
      return t('self.basis.nego', { n: nego.proposals, k: nego.resolved });
    }
    return r.n ? t('self.basis.matches', { list: r.matches.map((id) => MATCHES[id.toLowerCase()]?.name ?? id).join(t('tr.listSep')) }) : t('self.basis.none');
  };
  const table = h('div', { class: 'ab-table' }, ...rows.map((r) => h('div', { class: `ab-row${r.key === 'luck' ? ' ab-row-luck' : ''}` },
    h('b', { class: 'ab-name' }, r.key === 'luck' ? t('self.luckAxis') : t(`ability.${r.key}`)),
    r.step ? h('span', { class: 'ab-bar', 'aria-hidden': 'true' }, ...[1, 2, 3, 4, 5].map((n) => h('i', { class: n <= r.step ? 'on' : '' }))) : h('span', { class: 'ab-bar ab-bar-none', 'aria-hidden': 'true' }),
    h('span', { class: 'ab-step' }, r.step ? t(`self.step${r.step}`) : t('self.unrated')),
    h('span', { class: 'ab-desc small dim' }, basis(r)))));
  return [
    h('div', { class: 'note-box ab-box' },
      h('b', null, t('self.title')),
      h('div', { class: 'small dim', style: 'margin:2px 0 6px' }, t('self.note')),
      h('div', { class: 'ab-wrap' }, chart, table)),
    h('h4', { class: 'gold' }, t('self.howTitle')),
    ...['logic', 'memory', 'observation', 'strategy', 'negotiation', 'luck', 'steps'].map((k) => h('div', { class: 'small self-how' }, h('b', null, t(`self.how.${k}.name`)), '　', t(`self.how.${k}`))),
  ];
}

/**
 * 自己紹介の台詞の右上に出す小さな能力チャート（本人の依頼 2026-11-30）。手帳と同じ 5 段階の目安で、数値は出さない。
 * 自己紹介は「大会資料の公開」なので、まだ会っていない人でも出す（手帳の「未確認」は話す前の状態）。
 */
export function introRadar(id: NpcId): HTMLElement {
  const st = NPC_BY_ID[id].stats;
  const rows = SHOWN_ABILITIES.map((k) => ({ key: k, step: k === 'luck' ? luckStep(st[k]) : abilityStep(st[k]) }));
  const chart = h('div', { class: 'ab-chart intro-radar-svg' });
  chart.innerHTML = radarSvg(rows);
  return h('div', { class: 'intro-radar' }, h('b', { class: 'intro-radar-title' }, t('ability.title')), chart);
}

/**
 * 図鑑の人物画面の「能力」（2026-12-06 本人「図鑑でも能力チャートを見られるように」）。
 * 自己紹介と同じ大会資料の 5 段階の目安（数値は出さない）。図鑑はタイトルから見るので、会ったかどうかに関係なく出す
 */
export function zukanAbility(id: NpcId): HTMLElement {
  const st = NPC_BY_ID[id].stats;
  const rows = SHOWN_ABILITIES.map((k) => ({ key: k, step: k === 'luck' ? luckStep(st[k]) : abilityStep(st[k]) }));
  const chart = h('div', { class: 'ab-chart zk-radar' });
  chart.innerHTML = radarSvg(rows);
  const table = h('div', { class: 'ab-table zk-abtable' }, ...rows.map((r) => h('div', { class: 'ab-row', 'data-ab': r.key },
    h('b', { class: 'ab-name' }, t(`ability.${r.key}`)),
    h('span', { class: 'ab-bar', 'aria-hidden': 'true' }, ...[1, 2, 3, 4, 5].map((n) => h('i', { class: n <= r.step ? 'on' : '' }))),
    h('span', { class: 'ab-step' }, t(`ability.step${r.step}`)))));
  return h('div', { class: 'zk-ability' }, h('div', { class: 'ab-wrap' }, chart, table), h('div', { class: 'small dim zk-abnote' }, t('ability.note')));
}
