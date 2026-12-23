/**
 * 救いの鍵と逆転の鍵の画面（v11。2026-12-22 本人の決定：救いの鍵はもらったその日だけ、謎のごほうびの逆転の鍵で主人公が残れる）。
 * 獲得の演出 →（主人公が奈落棟へ行く予定で逆転の鍵を持っていれば）使うかを先に決める → 1 位が救いの鍵を使うかを決める
 * → 逆転の鍵の入れ替え → 確定配属の発表。決まりは core/rescue.ts と core/reversal.ts。
 * 文章は短くし、誰が誰と入れ替わるかを顔と矢印で示す。
 */
import { G } from '../app/game';
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { playVoice } from '../audio/voice';
import { announce } from '../audio/announce';
import type { CharId, NpcId } from '../data/characters';
import { aliveIds, nameOf, shortName } from '../core/state';
import { SWAPPED_FRIEND, applyRescue, currentHolder, declineRescue, forgoRescue, npcAcceptsRescue, rescueCandidates, resolveNpcRescue, startRescueDay, swapVictim, type RescueUse } from '../core/rescue';
import { REVERSAL_LAST_DAY, applyReversal, canChooseReversal, chooseReversal, closeReversal, reversalVictim } from '../core/reversal';
import { reversalLine } from '../core/reversalLines';
import { t } from '../i18n/i18n';
import { FRIEND, friendOf, isTrueAlly, respectOf } from '../core/friendship';
import { relationRows } from '../core/relationview';
import { NPC_IDS } from '../data/characters';
import { day12, face } from './art';
import { friendMeter, respectMeter } from './friendui';
import './keys.css';
import { redButton } from './redbtn';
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
  const uses = s.today.rescueDay?.uses ?? [];
  const rev = s.today.rescueDay?.reversal?.swapped;
  const mark = (id: CharId) => (uses.some((u) => u.target === id || u.swapped === id) || (rev && (id === rev || id === 'hero')) ? 'moved' : '');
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
    h('div', { class: 'rs-medal pop' }, img('ui/v11/common/key_rescue', 'rs-medal-img'), h('div', { class: 'rs-holder' }, face(holder))),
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

/** 今日すでに使われた救済の一覧（後の人が前の人の結果を見てから決められるように） */
function usesList(uses: RescueUse[], cls = '', extra: HTMLElement[] = []): HTMLElement | null {
  const s = G.state!;
  if (!uses.length && !extra.length) return null;
  return h('div', { class: `rs-uses ${cls}` }, h('small', null, t('rescue.usesTitle')), ...uses.map((u, i) =>
    h('div', { class: 'rs-use' }, h('span', { class: 'rs-use-n' }, String(i + 1)), face(u.holder), h('span', null, t('rescue.useLine', { holder: shortName(s, u.holder), target: shortName(s, u.target), swapped: shortName(s, u.swapped) })))), ...extra);
}

/** 逆転の鍵で起きたこと（確定配属の画面の一覧に足す行） */
function reversalRows(): HTMLElement[] {
  const s = G.state!;
  const r = s.today.rescueDay?.reversal;
  const row = (id: CharId, text: string) => h('div', { class: 'rs-use' }, img('ui/v11/common/key_reversal', 'rs-use-key'), face(id), h('span', null, text));
  return [
    r?.wastedBy ? row(r.wastedBy, t('reversal.wastedLine', { holder: shortName(s, r.wastedBy) })) : null,
    r?.swapped ? row('hero', t('reversal.useLine', { name: shortName(s, 'hero'), swapped: shortName(s, r.swapped) })) : null,
  ].filter((x) => x !== null);
}

/** 主人公の番：誰を救うかを選ぶ。戻り値は指名した相手（使わないなら null）。
 * 本人の指摘（2026-11-30）：誰に使うか決められるよう、候補ごとの友好度・尊敬・同盟・約束をこの画面で見せる */
function pick(note: string): Promise<CharId | null> {
  const s = G.state!;
  const victim = swapVictim(s);
  const cands = rescueCandidates(s, 'hero');
  return screen((close) => {
    let sel: CharId | null = null;
    const row = h('div', { class: 'rs-swap' });
    const info = h('div', { class: 'rs-info' });
    const use = button(t('rescue.use'), () => close(sel), { kind: 'primary', disabled: true });
    const drawInfo = () => {
      if (!sel) {
        info.replaceChildren(h('div', { class: 'rs-info-hint' }, note || (victim === 'hero' ? t('rescue.selfSwap') : t('rescue.pickText'))));
        info.classList.toggle('warn', !!note || victim === 'hero');
        return;
      }
      info.classList.toggle('warn', victim === 'hero');
      const list = ties(sel);
      const gain = saveGain(sel);
      const loss = victim ? swapLoss(victim) : 0;
      info.replaceChildren(
        h('div', { class: 'rs-info-who' }, face(sel), h('b', null, shortName(s, sel))),
        h('div', { class: 'rs-info-body' },
          h('div', { class: 'rs-info-ties' }, h('small', null, t('rescue.ties')), list.length ? list.map((x) => h('span', { class: 'rs-tie' }, x)) : h('span', { class: 'dim' }, t('rescue.noTies'))),
          h('div', { class: 'rs-info-if' },
            sel !== 'hero' ? h('span', { class: 'rs-up' }, t('rescue.ifSave', { n: gain })) : null,
            victim === 'hero' ? h('span', { class: 'rs-down' }, t('rescue.ifSelf')) : victim ? h('span', { class: 'rs-down' }, t('rescue.ifSwap', { name: shortName(s, victim), n: Math.abs(loss) })) : null)),
      );
    };
    const draw = () => {
      row.replaceChildren(
        h('div', { class: 'rs-col' }, h('small', null, t('rescue.toPrison')), h('div', { class: 'rs-faces' }, cands.map((id) =>
          h('button', { class: `rs-pick${sel === id ? ' on' : ''}${id === 'hero' ? ' me' : ''}`, type: 'button', 'aria-pressed': String(sel === id), onclick: () => { sel = id; Sound.se('select'); (use as HTMLButtonElement).disabled = false; draw(); } }, face(id), h('span', null, shortName(s, id)), meters(id))))),
        h('div', { class: 'rs-arrow' }, sel ? (day12('swap_arrow', 'rs-swap', '⇄') ?? '⇄') : '？'),
        h('div', { class: 'rs-col swap' }, h('small', null, t('rescue.swapWith')), h('div', { class: 'rs-faces' }, victim ? h('div', { class: `rs-person fixed${victim === 'hero' ? ' me' : ''}` }, face(victim), h('span', null, shortName(s, victim)), meters(victim)) : null)),
      );
      drawInfo();
    };
    draw();
    return [
      h('div', { class: 'rs-head' }, img('ui/v11/common/key_rescue', 'rs-ic'), h('b', null, t('rescue.pickTitle')), h('span', { class: 'rs-own' }, t('rescue.own'))),
      usesList(s.today.rescueDay?.uses ?? [], 'compact'),
      row,
      info,
      h('div', { class: 'rs-foot' }, button(t('rescue.forgo'), () => close(null), {}), use),
    ];
  }, 'rescue-pick') as Promise<CharId | null>;
}

/** 救いの鍵を使う前後の、主人公への友好度・尊敬（変化を結果の画面で見せる） */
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

/** 1 回使われるたびの進行役の発表（入れ替えの演出と関係の変化） */
function useScreen(u: RescueUse, before: Snap, n: number): Promise<unknown> {
  const s = G.state!;
  Sound.se('result');
  return screen((close) => [
    // 入れ替えの演出の右に、関係の変化を並べる（横画面で縦に積むと下の「次へ」が画面の外に出る）
    h('div', { class: 'rs-top' }, h('div', { class: 'rs-effect pop' }, img('ui/v11/common/rescue_effect', 'rs-effect-img'), h('div', { class: 'rs-effect-in' }, person(u.swapped, 'down'), h('span', { class: 'rs-arrow' }, day12('swap_arrow', 'rs-swap', '⇄') ?? '⇄'), person(u.target, 'up'))), deltas(before)),
    h('div', { class: 'rs-title' }, (n > 1 ? `${n}. ` : '') + t('rescue.used', { holder: shortName(s, u.holder), target: shortName(s, u.target), swapped: shortName(s, u.swapped) })),
    h('div', { class: 'rs-foot' }, button(t('common.next'), () => close(null), { kind: 'primary', autofocus: true })),
  ], 'rescue-use');
}

/** 名前つきの一言（字幕だけ） */
const say = (id: CharId, text: string): HTMLElement => h('div', { class: 'rs-say' }, face(id), h('div', null, h('small', null, shortName(G.state!, id)), h('span', null, text)));

/** 逆転の鍵を使うかを聞く。after：救いの鍵で生活棟から落とされた後（結果はもう出ている） */
function askReversal(after: boolean): Promise<boolean> {
  const s = G.state!;
  const victim = reversalVictim(s)!;
  Sound.se('result');
  return screen((close) => {
    const use = redButton(t('reversal.use'), { size: 148 });
    use.el.addEventListener('click', () => { Sound.se('confirm'); close(true); });
    return [
      h('div', { class: 'rs-head' }, h('b', null, t('reversal.askTitle'))),
      h('div', { class: 'rs-rev' },
        img('ui/v11/common/key_reversal', 'rs-rev-key'),
        h('div', { class: 'rs-rev-body' },
          h('div', { class: 'rs-text' }, t(after ? 'reversal.askTextSwapped' : 'reversal.askText')),
          h('div', { class: 'rs-rev-swap' }, person(victim, 'down'), h('span', { class: 'rs-arrow' }, day12('swap_arrow', 'rs-swap', '⇄') ?? '⇄'), person('hero', 'up')),
          h('div', { class: 'rs-text' }, t(after ? 'reversal.askSwapped' : 'reversal.askNow', { swapped: shortName(s, victim) })),
          h('div', { class: 'rs-sub' }, t(after ? 'reversal.askNoteAfter' : 'reversal.askNote')))),
      h('div', { class: 'rs-foot rs-rev-foot' }, button(t(s.day >= REVERSAL_LAST_DAY ? 'reversal.keepLast' : 'reversal.keep'), () => close(false), {}), use.el),
    ];
  }, 'reversal-ask') as Promise<boolean>;
}

/** 使うかを聞いて、答えを残す（選んだ後に閉じても聞き直さない） */
async function heroReversal(after = false): Promise<void> {
  const s = G.state!;
  if (!canChooseReversal(s)) return;
  chooseReversal(s, await askReversal(after));
  G.save();
}

/** 救いの鍵が、逆転の鍵とぶつかって消えた */
function wastedScreen(holder: CharId): Promise<unknown> {
  Sound.se('error');
  return screen((close) => [
    h('div', { class: 'rs-clash pop' }, img('ui/v11/common/key_rescue', 'rs-clash-key gone'), img('ui/v11/common/key_reversal', 'rs-clash-key')),
    h('div', { class: 'rs-title' }, t('reversal.wasted', { holder: shortName(G.state!, holder) })),
    h('div', { class: 'rs-text' }, t('reversal.wastedText')),
    say(holder, reversalLine('wasted', holder)),
    h('div', { class: 'rs-foot' }, button(t('common.next'), () => close(null), { kind: 'primary', autofocus: true })),
  ], 'reversal-wasted');
}

/** 逆転の鍵で入れ替わった */
function reversedScreen(swapped: CharId): Promise<unknown> {
  const s = G.state!;
  Sound.se('result');
  return screen((close) => [
    h('div', { class: 'rs-effect rev pop' }, img('ui/v11/common/rescue_effect', 'rs-effect-img'), h('div', { class: 'rs-effect-in' }, person(swapped, 'down'), img('ui/v11/common/key_reversal', 'rs-effect-key'), person('hero', 'up'))),
    h('div', { class: 'rs-title' }, t('reversal.used', { name: shortName(s, 'hero'), swapped: shortName(s, swapped) })),
    h('div', { class: 'rs-sub' }, t('reversal.usedSub')),
    say(swapped, reversalLine('swapped', swapped)),
    h('div', { class: 'rs-foot' }, button(t('common.next'), () => close(null), { kind: 'primary', autofocus: true })),
  ], 'reversal-use');
}

/** 確定配属（今日の使用を順に並べる） */
function result(): Promise<unknown> {
  const s = G.state!;
  const d = s.today.rescueDay!;
  const passed = d.acted.filter((id) => id !== d.reversal?.wastedBy && !d.uses.some((u) => u.holder === id));
  return screen((close) => [
    d.uses.length || d.reversal?.swapped ? usesList(d.uses, '', reversalRows()) : h('div', { class: 'rs-head' }, img('ui/v11/common/key_rescue', 'rs-ic dim'), h('b', null, t('rescue.noneUsed'))),
    passed.length ? h('div', { class: 'rs-sub' }, t('rescue.passed', { names: passed.map((id) => shortName(s, id)).join(t('tr.listSep')) })) : null,
    h('div', { class: 'rs-sub' }, t('rescue.final')),
    wings(),
    h('div', { class: 'rs-foot' }, button(t('common.next'), () => close(null), { kind: 'primary', autofocus: true })),
  ], 'rescue-result');
}

/** 主人公の番 */
async function heroTurn(): Promise<void> {
  const s = G.state!;
  // 進行の声：救いの鍵を使うかの問い（救いの鍵は DAY 1〜9 だけ使える）
  void announce('rescue_medal');
  let note = '';
  for (let guard = 0; guard < 8 && currentHolder(s) === 'hero'; guard++) {
    if (!rescueCandidates(s, 'hero').length) { forgoRescue(s, 'hero'); return; }
    const target = await pick(note);
    if (!target) { forgoRescue(s, 'hero'); return; }
    if (target !== 'hero' && !npcAcceptsRescue(s, target as NpcId, 'hero')) {
      declineRescue(s, target, 'hero');
      playVoice(target, 'refuse');
      note = t('rescue.declined', { name: shortName(s, target) });
      Sound.se('error');
      continue;
    }
    const before = snap();
    applyRescue(s, 'hero', target);
    playVoice(target, 'thanks');
    await useScreen(s.today.rescueDay!.uses.at(-1)!, before, s.today.rescueDay!.uses.length);
    return;
  }
  if (currentHolder(s) === 'hero') forgoRescue(s, 'hero');
}

/** 順位発表の後に呼ぶ。救いの鍵の発行・逆転の鍵・確定配属の発表までを進める。途中で保存して再開しても二重に使われず、順番も崩れない */
export async function rescueFlow(): Promise<void> {
  const s = G.state!;
  const d = startRescueDay(s);
  if (!d) return;
  const awardKey = `medalAward@${s.day}`;
  if (!s.seen.includes(awardKey)) {
    s.seen.push(awardKey);
    const ranking = s.today.mainRanking ?? [];
    if (ranking[0] && d.order.includes(ranking[0])) await awarded(ranking[0]);
  }
  // 逆転の鍵は、救いの鍵の結果を見る前に決める
  await heroReversal();
  for (let guard = 0; guard < 40; guard++) {
    const holder = currentHolder(s);
    if (!holder) break;
    if (holder === 'hero') { await heroTurn(); continue; }
    const before = snap();
    const u = await resolveNpcRescue(s, holder as NpcId, (h0, swapped) => choose(t('rescue.askTitle'), t('rescue.askText', { holder: shortName(s, h0), swapped: shortName(s, swapped) }), [
      { label: t('rescue.accept'), value: true, kind: 'primary' },
      { label: t('rescue.decline'), value: false },
    ]));
    if (u) await useScreen(u, before, d.uses.length);
    else if (d.reversal?.wastedBy === holder) await wastedScreen(holder);
  }
  // その日の救いの鍵で生活棟から落とされた時は、ここで決める
  await heroReversal(true);
  const swapped = applyReversal(s);
  closeReversal(s);
  if (swapped) { G.save(); await reversedScreen(swapped); }
  if (d.order.length) await result();
}
