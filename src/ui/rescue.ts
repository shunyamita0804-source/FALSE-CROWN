/**
 * 救いのメダルの画面（v11）。獲得の演出、使う相手の選択、結果と確定配属の発表。
 * 文章は短くし、誰が誰と入れ替わるかを顔と矢印で示す。
 */
import { G } from '../app/game';
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { playVoice } from '../audio/voice';
import { announce } from '../audio/announce';
import type { CharId, NpcId } from '../data/characters';
import { aliveIds, nameOf, shortName } from '../core/state';
import { SWAPPED_FRIEND, applyRescue, declineRescue, forgoRescue, issueMedal, npcAcceptsRescue, provisional, rescueCandidates, resolveNpcRescue } from '../core/rescue';
import { t } from '../i18n/i18n';
import { FRIEND, friendOf, isTrueAlly, respectOf } from '../core/friendship';
import { relationRows } from '../core/relationview';
import { NPC_IDS } from '../data/characters';
import { day12, face } from './art';
import { friendMeter, respectMeter } from './friendui';
import { button, choose, closeLayer, h, openLayer, type Child, type Layer } from './dom';

const img = (path: string, cls: string): HTMLElement | null => {
  const url = assetUrl(path);
  return url ? h('img', { class: cls, src: url, alt: '', draggable: 'false' }) : null;
};

const person = (id: CharId, cls = ''): HTMLElement => h('div', { class: `rs-person ${cls}${id === 'hero' ? ' me' : ''}` }, face(id), h('span', null, shortName(G.state!, id)));

function wings(): HTMLElement {
  const s = G.state!;
  const ranking = s.today.mainRanking ?? aliveIds(s);
  const of = (house: 'living' | 'prison') => ranking.filter((id) => s.actors[id].house === house);
  const r = s.today.rescue;
  const mark = (id: CharId) => (r?.status === 'used' && (id === r.target || id === r.swapped) ? 'moved' : '');
  return h('div', { class: 'rs-wings' },
    h('div', { class: 'rs-wing living' }, h('b', null, t('house.living')), h('div', { class: 'rs-faces' }, of('living').map((id) => person(id, mark(id))))),
    h('div', { class: 'rs-wing prison' }, h('b', null, t('house.prison')), h('div', { class: 'rs-faces' }, of('prison').map((id) => person(id, mark(id))))));
}

function screen(build: (close: (v: unknown) => void) => Child, name: string): Promise<unknown> {
  return new Promise((resolve) => {
    let layer: Layer;
    const close = (v: unknown) => { closeLayer(layer); resolve(v); };
    layer = openLayer(h('div', { class: 'overlay solid result-bg' }, h('div', { class: 'rs' }, build(close))), { pausesClock: true, name });
  });
}

/** 獲得の演出 */
function awarded(holder: CharId): Promise<unknown> {
  Sound.se('result');
  return screen((close) => [
    h('div', { class: 'rs-medal pop' }, img('ui/v11/common/rescue_medal', 'rs-medal-img'), h('div', { class: 'rs-holder' }, face(holder))),
    h('div', { class: 'rs-title' }, t('rescue.awarded', { name: nameOf(G.state!, holder) })),
    h('div', { class: 'rs-text' }, t('rescue.what')),
    h('div', { class: 'rs-foot' }, button(t('common.next'), () => close(null), { kind: 'primary', autofocus: true })),
  ], 'rescue-awarded');
}

/** 主人公から見たその人との関係（友好度・尊敬・いま有効な同盟と約束）。主人公が知っていることだけ */
function ties(id: CharId): string[] {
  if (id === 'hero') return [];
  const r = relationRows(G.state!).find((x) => x.id === id);
  return r ? [...r.coop, ...r.promises].map((p) => p.short) : [];
}

/** 候補の札に添える関係の目安（友好度と尊敬の横棒と数字、同盟・約束の数） */
function meters(id: CharId): HTMLElement | null {
  if (id === 'hero') return null;
  const s = G.state!;
  const n = ties(id).length;
  return h('div', { class: 'rs-meters' }, friendMeter(s, id, true), respectMeter(s, id, true), n ? h('span', { class: 'rs-tie' }, t('rescue.tiesN', { n })) : null);
}

/** 救った時に動く友好度（いまの値から上限までの分だけ。真同盟は 100 のまま） */
const saveGain = (id: CharId) => (id === 'hero' || isTrueAlly(G.state!, id) ? 0 : Math.min(FRIEND.max, friendOf(G.state!, id) + FRIEND.gain.rescue) - friendOf(G.state!, id));
const swapLoss = (id: CharId) => (id === 'hero' || isTrueAlly(G.state!, id) ? 0 : Math.max(0, friendOf(G.state!, id) + SWAPPED_FRIEND) - friendOf(G.state!, id));

/** 主人公が 1 位：誰を救うかを選ぶ。戻り値は指名した相手（使わないなら null）。
 * 本人の指摘（2026-11-30）：誰に使うか決められるよう、候補ごとの友好度・尊敬・同盟・約束をこの画面で見せる */
function pick(note: string): Promise<CharId | null> {
  const s = G.state!;
  const { lowestLiving } = provisional(s);
  const cands = rescueCandidates(s);
  return screen((close) => {
    let sel: CharId | null = null;
    const row = h('div', { class: 'rs-swap' });
    const info = h('div', { class: 'rs-info' });
    const use = button(t('rescue.use'), () => close(sel), { kind: 'primary', disabled: true });
    const drawInfo = () => {
      if (!sel) { info.replaceChildren(h('div', { class: 'rs-info-hint' }, note || t('rescue.pickText'))); info.classList.toggle('warn', !!note); return; }
      info.classList.remove('warn');
      const list = ties(sel);
      const gain = saveGain(sel);
      const loss = lowestLiving ? swapLoss(lowestLiving) : 0;
      info.replaceChildren(
        h('div', { class: 'rs-info-who' }, face(sel), h('b', null, shortName(s, sel))),
        h('div', { class: 'rs-info-body' },
          h('div', { class: 'rs-info-ties' }, h('small', null, t('rescue.ties')), list.length ? list.map((x) => h('span', { class: 'rs-tie' }, x)) : h('span', { class: 'dim' }, t('rescue.noTies'))),
          h('div', { class: 'rs-info-if' },
            sel !== 'hero' ? h('span', { class: 'rs-up' }, t('rescue.ifSave', { n: gain })) : null,
            lowestLiving && lowestLiving !== 'hero' ? h('span', { class: 'rs-down' }, t('rescue.ifSwap', { name: shortName(s, lowestLiving), n: Math.abs(loss) })) : null)),
      );
    };
    const draw = () => {
      row.replaceChildren(
        h('div', { class: 'rs-col' }, h('small', null, t('rescue.toPrison')), h('div', { class: 'rs-faces' }, cands.map((id) =>
          h('button', { class: `rs-pick${sel === id ? ' on' : ''}${id === 'hero' ? ' me' : ''}`, type: 'button', 'aria-pressed': String(sel === id), onclick: () => { sel = id; Sound.se('select'); (use as HTMLButtonElement).disabled = false; draw(); } }, face(id), h('span', null, shortName(s, id)), meters(id))))),
        h('div', { class: 'rs-arrow' }, sel ? (day12('swap_arrow', 'rs-swap', '⇄') ?? '⇄') : '？'),
        h('div', { class: 'rs-col swap' }, h('small', null, t('rescue.swapWith')), h('div', { class: 'rs-faces' }, lowestLiving ? h('div', { class: 'rs-person fixed' }, face(lowestLiving), h('span', null, shortName(s, lowestLiving)), meters(lowestLiving)) : null)),
      );
      drawInfo();
    };
    draw();
    return [
      h('div', { class: 'rs-head' }, img('ui/v11/common/rescue_medal_icon', 'rs-ic'), h('b', null, t('rescue.pickTitle'))),
      row,
      info,
      h('div', { class: 'rs-foot' }, button(t('rescue.forgo'), () => close(null), {}), use),
    ];
  }, 'rescue-pick') as Promise<CharId | null>;
}


/** メダルを使う前後の、主人公への友好度・尊敬（変化を結果の画面で見せる） */
type Snap = Record<string, { f: number; r: number }>;
const snap = (): Snap => Object.fromEntries(NPC_IDS.filter((id) => G.state!.actors[id]?.alive).map((id) => [id, { f: friendOf(G.state!, id), r: respectOf(G.state!, id) }]));

/** 使った後の関係の変化（友好度・尊敬が動いた人だけ） */
function deltas(before: Snap): HTMLElement | null {
  const s = G.state!;
  const after = snap();
  const sign = (d: number) => (d > 0 ? `+${d}` : `${d}`);
  const rows = Object.keys(before).flatMap((id) => {
    const a = before[id], b = after[id];
    if (!b || (a.f === b.f && a.r === b.r)) return [];
    const df = b.f - a.f, dr = b.r - a.r;
    return [h('div', { class: `rs-delta-row ${df + dr >= 0 ? 'up' : 'down'}` }, face(id as CharId), h('b', null, shortName(s, id as CharId)),
      df ? h('span', { class: `rs-d ${df > 0 ? 'up' : 'down'}` }, day12(df > 0 ? 'delta_up' : 'delta_down', 'rs-dic'), t('rescue.dFriend', { from: a.f, to: b.f, d: sign(df) })) : null,
      dr ? h('span', { class: `rs-d ${dr > 0 ? 'up' : 'down'}` }, day12(dr > 0 ? 'delta_up' : 'delta_down', 'rs-dic'), t('rescue.dRespect', { from: a.r, to: b.r, d: sign(dr) })) : null)];
  });
  return rows.length ? h('div', { class: 'rs-delta pop' }, h('small', null, t('rescue.deltaTitle')), ...rows) : null;
}

/** 結果と確定配属 */
function result(before: Snap): Promise<unknown> {
  const s = G.state!;
  const r = s.today.rescue!;
  const used = r.status === 'used';
  if (used) Sound.se('result');
  return screen((close) => [
    used
      // 入れ替えの演出の右に、関係の変化を並べる（横画面で縦に積むと下の「次へ」が画面の外に出る）
      ? h('div', { class: 'rs-top' }, h('div', { class: 'rs-effect pop' }, img('ui/v11/common/rescue_effect', 'rs-effect-img'), h('div', { class: 'rs-effect-in' }, person(r.swapped!, 'down'), h('span', { class: 'rs-arrow' }, day12('swap_arrow', 'rs-swap', '⇄') ?? '⇄'), person(r.target!, 'up'))), deltas(before))
      : h('div', { class: 'rs-head' }, img('ui/v11/common/rescue_medal_icon', 'rs-ic dim'), h('b', null, t('rescue.forgone', { name: shortName(s, r.holder) }))),
    used ? h('div', { class: 'rs-title' }, t('rescue.used', { holder: shortName(s, r.holder), target: shortName(s, r.target!), swapped: shortName(s, r.swapped!) })) : null,
    h('div', { class: 'rs-sub' }, t('rescue.final')),
    wings(),
    h('div', { class: 'rs-foot' }, button(t('common.next'), () => close(null), { kind: 'primary', autofocus: true })),
  ], 'rescue-result');
}

/** 順位発表の後に呼ぶ。メダルの発行から確定配属の発表までを進める。途中で保存して再開しても二重に使われない */
export async function rescueFlow(): Promise<void> {
  const s = G.state!;
  const r = issueMedal(s);
  if (!r) return;
  const before = snap();
  if (r.status === 'pending') {
    await awarded(r.holder);
    if (r.holder === 'hero') {
      // 進行の声：メダルを使うかの問い（メダルは DAY 1〜9 だけ配られる）
      void announce('rescue_medal');
      let note = '';
      for (let guard = 0; guard < 6 && r.status === 'pending'; guard++) {
        if (!rescueCandidates(s).length) { forgoRescue(s, 'hero'); break; }
        const target = await pick(note);
        if (!target) { forgoRescue(s, 'hero'); break; }
        if (target !== 'hero' && !npcAcceptsRescue(s, target as NpcId, 'hero')) {
          declineRescue(s, target);
          playVoice(target, 'refuse');
          note = t('rescue.declined', { name: shortName(s, target) });
          Sound.se('error');
          continue;
        }
        applyRescue(s, 'hero', target);
        playVoice(target, 'thanks');
      }
      if (r.status === 'pending') forgoRescue(s, 'hero');
    } else {
      await resolveNpcRescue(s, (holder, swapped) => choose(t('rescue.askTitle'), t('rescue.askText', { holder: shortName(s, holder), swapped: shortName(s, swapped) }), [
        { label: t('rescue.accept'), value: true, kind: 'primary' },
        { label: t('rescue.decline'), value: false },
      ]));
    }
  }
  await result(before);
}
