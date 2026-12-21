/**
 * ワード・ファントム（docs/wp.md）の画面：出題の順・答え合わせ・最終順位（会場の外の段）、受付の出題カードの画面、
 * ホールの大型スクリーン、得点の一覧。演台・カードの正式の絵はまだ無いので CSS の仮（docs/wp.md「要る絵」）。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { WP_CONF, WP_RANKS, wpAllHints, wpIssuerPoints, wpSolverPoints, type WpHintId, type WpRank, type WpRoundView, type WpView } from '../../matches/wp';
import { face, portraitUrl } from '../art';
import { button, choose, clear, closeLayer, closeX, confirmDialog, h, openLayer, toast, typeText, type Layer } from '../dom';
import type { MatchUi } from '../matchui';
import './wp.css';

const A = WP_CONF.approved, P = WP_CONF.provisional;

const hintEl = (text: string, rank: WpRank | null, cls = '') => h('div', { class: `wp-hint${rank ? ` r-${rank}` : ''}${cls ? ` ${cls}` : ''}` }, rank ? h('i', null, rank) : null, h('b', null, text));
const nameOf = (v: WpView, id: CharId, nm: (id: CharId) => string) => (id === v.me ? `${nm(id)}${t('wp.r.you')}` : nm(id));

/** 合計点の並び（同点は優先順位＝アセンブルパズルの順位） */
function standings(v: WpView): CharId[] {
  const pr = (p: CharId) => { const i = v.priority.indexOf(p); return i < 0 ? 999 : i; };
  return [...v.players].sort((a, b) => (v.score[b] ?? 0) - (v.score[a] ?? 0) || pr(a) - pr(b));
}
function scoreList(v: WpView, nm: (id: CharId) => string): HTMLElement {
  return h('div', { class: 'wp-score' }, standings(v).map((p, i) => h('div', { class: `wp-score-row${p === v.me ? ' me' : ''}` },
    h('span', { class: 'wp-rank' }, String(i + 1)), face(p, 'sm'), h('span', { class: 'wp-name' }, nm(p)), h('b', null, t('wp.r.pt', { n: v.score[p] ?? 0 })))));
}

/** 1 問の答え合わせ（正解・2 枚・各人の答えと点） */
function roundResult(v: WpView, r: WpRoundView, nm: (id: CharId) => string): HTMLElement {
  const hs = r.hints.map((x) => ({ rank: x.rank ?? 'B' }));
  const n = r.correct?.length ?? 0;
  return h('div', { class: 'wp-result' },
    h('div', { class: 'wp-result-head' }, h('small', null, t('wp.r.answer')), h('b', { class: 'wp-answer' }, r.answer ?? ''),
      h('div', { class: 'wp-result-hints' }, ...r.hints.map((x) => hintEl(x.text, x.rank)))),
    h('div', { class: `wp-verdict${n ? ' hit' : ' miss'}` }, n ? t('wp.r.someone', { n, p: wpSolverPoints(hs) }) : t('wp.r.nobody', { n: wpIssuerPoints(hs) })),
    h('div', { class: 'wp-rows' }, v.players.map((p) => {
      const isIssuer = p === r.issuer;
      const ans = r.answers?.[p];
      const ok = r.correct?.includes(p);
      const d = r.delta?.[p] ?? 0;
      return h('div', { class: `wp-row${isIssuer ? ' issuer' : ok ? ' ok' : ' ng'}${p === v.me ? ' me' : ''}` },
        face(p, 'sm'), h('span', { class: 'wp-name' }, nm(p)),
        h('span', { class: 'wp-texts' }, isIssuer ? t('wp.r.issuer') : ans?.texts.length ? ans.texts.join('／') : t('wp.r.blank')),
        h('span', { class: 'wp-mark' }, isIssuer ? '' : ok ? '◯' : '×'),
        h('b', { class: 'wp-delta' }, d ? `+${d}` : '0'));
    })));
}

export function renderWp(v: WpView, ui: MatchUi): { main: HTMLElement; side?: HTMLElement } {
  const nm = ui.name;
  const ready = () => { Sound.se('select'); ui.submit({ t: 'ready' }); };
  const readyBtn = (label: string) => v.me && !(ui.engine.pending(ui.slot.state).includes(v.me))
    ? h('div', { class: 'dim small' }, t('wp.r.waiting'))
    : button(label, ready, { kind: 'primary' });
  const side = h('div', { class: 'wp-side-board' }, h('b', null, t('wp.r.total')), scoreList(v, nm), h('small', { class: 'dim' }, t('wp.r.tie')));
  if (v.phase === 'order') {
    return { main: h('div', { class: 'wp-screen' },
      h('h3', null, t('wp.r.order')),
      h('div', { class: 'wp-order' }, v.order.map((p, i) => h('div', { class: `wp-order-item${p === v.me ? ' me' : ''}` }, h('i', null, String(i + 1)), face(p), h('span', null, nameOf(v, p, nm))))),
      h('div', { class: 'dim small' }, t('wp.r.orderNote')),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' }, readyBtn(t('wp.r.ready')))), side };
  }
  if (v.phase === 'reveal' && v.cur) {
    return { main: h('div', { class: 'wp-screen' }, h('h3', null, t('wp.stage.reveal', { n: v.cur.no + 1 })), roundResult(v, v.cur, nm),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:8px' }, readyBtn(t('wp.r.ready')))), side };
  }
  if (v.phase === 'done') {
    return { main: h('div', { class: 'wp-screen' }, h('h3', null, t('wp.r.final')), scoreList(v, nm), h('small', { class: 'dim' }, t('wp.r.tie'))) };
  }
  // 会場で遊ばない時（練習卓など）の出題・回答
  const c = v.cur;
  const body = h('div', { class: 'wp-screen' }, h('h3', null, ui.engine.stage(ui.slot.state).label));
  if (c && v.phase === 'issue' && v.issuer === v.me) {
    body.append(button(t('wp.pick.title'), () => void wpIssuerScreen({ view: () => ui.engine.view(ui.slot.state, 'hero') as WpView, live: () => (ui.engine.view(ui.slot.state, 'hero') as WpView).phase === 'issue', left: () => ui.slot.stageLeft,
      card: (i) => { ui.submit({ t: 'card', index: i }); return true; }, hints: (ids) => { ui.submit({ t: 'hints', ids }); return true; } }), { kind: 'primary' }));
    if (v.secret?.hints) body.append(button(t('wp.act.present'), () => ui.submit({ t: 'present' }), { kind: 'primary' }));
  } else if (c && v.phase === 'answer') {
    body.append(h('div', { class: 'wp-result-hints' }, ...c.hints.map((x) => hintEl(x.text, x.rank))));
    if (v.issuer !== v.me && !v.mine) body.append(button(t('wp.act.answer'), async () => {
      const a = (await typeText({ title: t('wp.ans.title'), placeholder: t('wp.ans.ph'), maxLength: P.maxAnswerLen, ok: t('wp.ans.ok'), cancel: t('wp.ans.cancel') }))?.trim();
      if (a) ui.submit({ t: 'answer', texts: [a], medal: false });
    }, { kind: 'primary' }));
  }
  return { main: body, side };
}

/** 得点の一覧（会場の右の小さな札から） */
export async function wpBoard(v: WpView, nm: (id: CharId) => string): Promise<void> {
  const hist = v.rounds.length ? h('div', { class: 'wp-hist' }, h('b', null, t('wp.r.history')), ...v.rounds.map((r) => h('div', { class: 'wp-hist-row' },
    h('span', null, t('wp.r.qn', { n: r.no + 1 })), face(r.issuer, 'sm'), h('b', null, r.answer ?? ''), h('span', { class: 'dim small' }, (r.correct?.length ?? 0) ? `◯${r.correct!.length}` : t('wp.r.nobody', { n: r.delta?.[r.issuer] ?? 0 }))))) : null;
  await choose(t('wp.r.total'), h('div', { class: 'wp-board' }, scoreList(v, nm), h('small', { class: 'dim' }, t('wp.r.tie')), hist), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true, closeX: true });
}

/** ホールの大型スクリーン：今の問の出題者と、公開されたヒント */
export function wpWall(v: WpView, nm: (id: CharId) => string): HTMLElement {
  const c = v.cur;
  const el = h('div', { class: 'wp-wall' }, h('div', { class: 'wp-wall-head' }, h('span', null, 'WORD PHANTOM'), h('b', null, c ? t('wp.r.qn', { n: c.no + 1 }) : '')));
  if (!c) return el;
  if (!c.shown) el.append(h('div', { class: 'wp-wall-wait' }, face(c.issuer), h('span', null, t('wp.wall.issue', { name: nm(c.issuer) }))));
  else el.append(h('div', { class: 'wp-wall-hints' }, ...c.hints.map((x) => hintEl(x.text, x.rank, 'lg'))), h('div', { class: 'wp-wall-foot' }, t('wp.wall.answer', { n: c.locked.length, max: A.players - 1 })));
  return el;
}

/**
 * 受付の出題カード（主人公が出題者の時。受付係に話すと開く）：裏向きの 20 枚から 1 枚 → お題を見る → 18 枚から 2 枚。
 * 決めたら閉じる（公開は自分の演台で）。締切が来たら閉じる（残りは決まりの手）
 */
export function wpIssuerScreen(o: { view: () => WpView; live: () => boolean; left: () => number; card: (i: number) => boolean; hints: (ids: WpHintId[]) => boolean }): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    let closed = false;
    const picked: WpHintId[] = [];
    const body = h('div', { class: 'wp-pick' });
    const timeEl = h('b', { class: 'wp-pick-time' });
    let iv: ReturnType<typeof setInterval> | undefined;
    const close = () => { if (closed) return; closed = true; if (iv) clearInterval(iv); closeLayer(layer); resolve(); };
    const tick = () => { const sec = Math.max(0, Math.ceil(o.left() / 1000)); timeEl.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; timeEl.classList.toggle('low', sec <= 15); };
    const draw = () => {
      const v = o.view();
      const sec = v.secret;
      clear(body);
      body.append(h('div', { class: 'wp-pick-head' }, h('img', { class: 'face lg desk-face', src: portraitUrl('reception_clerk'), alt: '' }),
        h('span', null, !sec || sec.card === undefined ? t('wp.pick.hello') : sec.hints ? t('wp.pick.decided') : t('wp.pick.hintsHead')), timeEl));
      if (!sec) return;
      if (sec.card === undefined) {
        body.append(h('div', { class: 'wp-cards' }, Array.from({ length: sec.cards }, (_, i) => {
          const b = h('button', { class: 'wp-facedown', type: 'button', 'data-i': String(i) }, h('i'));
          b.addEventListener('click', () => { if (!o.live()) { close(); return; } if (o.card(i)) { Sound.se('card'); draw(); } });
          return b;
        })));
        return;
      }
      const q = sec.question!;
      body.append(h('div', { class: 'wp-topic' }, h('small', null, t('wp.pick.topic')), h('b', null, q.answer)));
      const chosen = sec.hints ?? picked;
      const all = wpAllHints(q);
      body.append(h('div', { class: 'wp-hint-cols' }, WP_RANKS.map((r) => h('div', { class: `wp-hint-col r-${r}` },
        h('div', { class: 'wp-col-head' }, h('i', null, r), h('span', null, t(`wp.rankName.${r}`)), h('small', null, t('wp.pick.colPts', { a: A.issuerPoints[r], b: A.solverPoints[r] }))),
        ...all.filter((x) => x.rank === r).map((x) => {
          const on = chosen.includes(x.id);
          const b = h('button', { class: `wp-hint-btn r-${r}${on ? ' on' : ''}`, type: 'button', 'data-id': x.id, disabled: !!sec.hints }, x.text) as HTMLButtonElement;
          b.addEventListener('click', () => {
            if (sec.hints) return;
            const k = picked.indexOf(x.id);
            if (k >= 0) picked.splice(k, 1);
            else { if (picked.length >= A.hintsToPick) picked.shift(); picked.push(x.id); }
            Sound.se('select');
            draw();
          });
          return b;
        })))));
      const ranks = chosen.map((id) => all.find((x) => x.id === id)!).filter(Boolean);
      const foot = h('div', { class: 'wp-pick-foot' },
        h('span', null, ranks.length === A.hintsToPick ? t('wp.pick.pts', { a: wpIssuerPoints(ranks), b: wpSolverPoints(ranks) }) : t('wp.pick.count', { n: ranks.length })));
      if (!sec.hints) foot.append(button(t('wp.pick.ok'), async () => {
        if (picked.length !== A.hintsToPick || !o.live()) return;
        const words = picked.map((id) => all.find((x) => x.id === id)!.text).join('／');
        if (!(await confirmDialog(t('wp.pick.ok'), words, { ok: t('wp.pick.ok'), cancel: t('common.cancel'), pauses: false })) || !o.live()) return;
        if (!o.hints([...picked])) { Sound.se('error'); return; }
        Sound.se('confirm');
        toast(t('wp.pick.done'), 'good', 3200);
        close();
      }, { kind: 'primary', disabled: picked.length !== A.hintsToPick, cls: 'wp-pick-ok' }));
      body.append(foot);
    };
    draw();
    tick();
    layer = openLayer(h('div', { class: 'overlay wp-overlay' }, h('div', { class: 'panel dialog wp-pick-panel has-x' }, closeX(t('common.close'), () => close(), 'panel-x'), h('h3', null, t('wp.pick.title')), body)), { pausesClock: false, name: 'hallScreen', onCancel: close });
    iv = setInterval(() => { if (!o.live()) { close(); return; } tick(); }, 400);
  });
}
