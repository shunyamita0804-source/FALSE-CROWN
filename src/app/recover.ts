/**
 * 止まっても必ず戻れるようにする所（2026-12-22 本人「アプリ落として立ち上げたら確実に復帰できるように」）。
 * - 「この場面の始めから」：タイトル（つづきからの下）・手帳の設定・下の 3 つから。戻れる場面の決まりは core/redo.ts
 * - 開けない時：同じ場面を続けて 3 回開き直していたら、始める前に戻るか聞く
 * - 止まった時：step が例外で終わったら案内を出す。画面が動かず押せる物も無い時は、右下に札を出す。競技中に会場の外にいたら会場へ戻す
 * - 自由時間は、アプリを離れる時と 20 秒ごとに保存する
 * 戻る時は主セーブを控えに置き換えてから読み込み直す（途中の画面や時計を残さない）。読み込み直した後はタイトルを挟まず続きから開く。
 */
import './../ui/recover.css';
import { t } from '../i18n/i18n';
import { matchDecided, redoCount, redoKey, redoTarget, reroll, sameSpan } from '../core/redo';
import { returnToMainVenue, outsideMainVenue } from '../core/tournament';
import { stopsAfter } from '../config/playLimit';
import { checkpoints, loadGame, readBoot, restoreCheckpoint, writeBoot, type Checkpoint } from '../save/save';
import type { GameState } from '../core/types';
import { anyModal, choose, confirmDialog, fade, toast, topLayer } from '../ui/dom';
import { portraitHold } from '../display/viewport';
import { freezeSave, G, phaseName, save } from './game';

const RESUME_KEY = 'fc_resume';
const atText = (c: Checkpoint): string => t('rec.at', { day: c.day, phase: phaseName(c.phase) });

// ---------------- この場面の始めから ----------------

/** 今の大会で戻れる場面。無ければ null */
export function redoOf(s: GameState, trouble = false): Checkpoint | null {
  if (s.flags.practiceSandbox || (s.phase === 'curfew' && s.flags.playLimitReached === s.day && stopsAfter(s.day))) return null;
  return redoTarget(s, checkpoints(s), trouble);
}

/** 読み込み直して、タイトルを挟まずに続きから開く */
export function reloadAndResume(note = ''): void {
  leaving = true;
  freezeSave();
  try { sessionStorage.setItem(RESUME_KEY, note || '1'); } catch { /* 覚えられない時はタイトルから */ }
  location.reload();
}

/** 戻す。戻せたら読み込み直すので、この関数の後の処理は続けない */
function goBack(s: GameState, c: Checkpoint, trouble: boolean): boolean {
  const n = redoCount(s, c) + 1;
  // これまでに戻した印は、控えの方には無いので写す（同じ場面で何度も使えないように）
  const past = Object.entries(s.flags).filter(([k]) => k.startsWith('redo:'));
  if (!restoreCheckpoint(c, (x) => { Object.assign(x.flags, Object.fromEntries(past)); x.flags[redoKey(c)] = n; reroll(x, Object.entries(x.flags).reduce((a, [k, v]) => a + (k.startsWith('redo:') ? Number(v) : 0), 0)); })) { toast(t('rec.none'), 'bad'); return false; }
  if (!trouble) writeBoot(null);
  reloadAndResume(t('rec.done', { at: atText(c) }));
  return true;
}

/** 確かめてから戻す */
export async function askRedo(s: GameState, trouble = false): Promise<boolean> {
  const c = redoOf(s, trouble);
  if (!c) { toast(t('rec.none'), 'info'); return false; }
  if (!(await confirmDialog(t('rec.redoTitle'), t(trouble ? 'rec.redoTextFree' : 'rec.redoText', { at: atText(c) }), { ok: t('rec.redo'), cancel: t('common.cancel'), danger: true }))) return false;
  return goBack(s, c, trouble);
}

/** タイトルのボタン用：保存してある大会 */
export const savedRedo = (): GameState | null => { const s = loadGame()?.state; return s && redoOf(s) ? s : null; };

// ---------------- 開く時 ----------------

/** 読み込み直した直後の印。戻した時は、その知らせの文 */
export function takeResume(): string | null {
  try {
    const v = sessionStorage.getItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
    return v;
  } catch { return null; }
}

/** 同じ場面を続けて開き直した回数がこれに届いたら、戻るか聞く */
const BOOT_ASK = 3;

/** 「つづきから」で始める直前。戻ると決めたら false（読み込み直すので始めない） */
export async function bootCheck(s: GameState): Promise<boolean> {
  if (s.phase === 'ending' || (s.phase === 'curfew' && s.flags.playLimitReached === s.day)) return true;
  const key = `${s.flags.runId ?? s.seed}:${s.day}:${s.phase}`;
  const last = readBoot();
  const n = last?.key === key ? last.n + 1 : 1;
  const played = last?.key === key && !!last.played;
  writeBoot({ key, n, played });
  const c = n >= BOOT_ASK ? redoOf(s, true) : null;
  // 開けてはいたのに何度も閉じただけなら、結果の決まった試合より前へは戻さない（負けた試合を何度でもやり直せてしまう）
  if (!c || (played && !sameSpan(s, c))) return true;
  const back = await choose(t('rec.bootTitle'), t('rec.bootText', { at: atText(c) }), [
    { label: t('rec.redo'), value: true, kind: 'primary' },
    { label: t('rec.bootGo'), value: false },
  ]);
  if (!back) return true;
  writeBoot({ key, n: 1 });
  return !goBack(s, c, true);
}

/** 場面の処理が例外で止まった時の案内（app/game.ts の runGame） */
export async function crashed(s: GameState, err: unknown): Promise<void> {
  console.error('[recover] 場面の処理が止まった', s.day, s.phase, err);
  void fade(false);
  const c = redoOf(s, true);
  const r = await choose(t('rec.errTitle'), t('rec.errText'), [
    { label: t('rec.reload'), value: 'reload' as const, kind: 'primary' },
    ...(c ? [{ label: t('rec.redo'), value: 'redo' as const }] : []),
    { label: t('rec.toTitle'), value: 'title' as const },
  ]);
  if (r === 'reload') reloadAndResume();
  else if (r === 'redo' && c && goBack(s, c, true)) { /* 読み込み直しを待つ */ }
  else { leaving = true; freezeSave(); location.reload(); }
  // 読み込み直しが始まるまでの間に、この画面がタイトルへ進まないように待つ
  await new Promise<never>(() => {});
}

// ---------------- 見張り ----------------

/** 画面も主人公も動かず、押せる物も無い時間がこれを超えたら札を出す（ミリ秒） */
const STUCK_MS = 40_000;
/** 何も起きないまま、これだけ押したら早めに出す */
const STUCK_TAPS = 10;
const STUCK_TAP_MS = 12_000;

let leaving = false;
let changedAt = 0;
let taps = 0;
let posKey = '';
let outSince = 0;
let darkSince = 0;
let savedAt = 0;
let playedAt = 0;
let pill: HTMLElement | null = null;

const fadeOn = (): boolean => !!document.getElementById('fade')?.classList.contains('on');
const visible = (e: Element): boolean => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight; };

/** 今の画面で、押せる物か歩ける主人公があるか */
function operable(): boolean {
  if (fadeOn()) return false;
  const top = topLayer();
  if (!top) return G.fieldVisible && (G.fieldActive || !!G.gather || !!G.hall || !!G.strategy || !!G.merge || G.arrival) && !G.heroBusy;
  return [...top.el.querySelectorAll('button:not([disabled]), [data-focus]:not([disabled]), input, select, textarea, canvas, [role="button"], .dlg-box, .dlg-screen')].some(visible);
}

function hidePill(): void { pill?.remove(); pill = null; }
function showPill(): void {
  if (pill || !G.state) return;
  const b = document.createElement('button');
  b.id = 'stuck-pill';
  b.type = 'button';
  b.textContent = t('rec.pill');
  b.addEventListener('click', () => { hidePill(); void stuckMenu(); });
  document.body.appendChild(b);
  pill = b;
}

async function stuckMenu(): Promise<void> {
  const s = G.state;
  if (!s) return;
  const c = redoOf(s, true);
  const r = await choose(t('rec.stuckTitle'), t('rec.stuckText'), [
    { label: t('rec.reload'), value: 'reload' as const, kind: 'primary' },
    ...(c ? [{ label: t('rec.redo'), value: 'redo' as const }] : []),
    { label: t('rec.stay'), value: 'stay' as const },
  ]);
  if (r === 'reload') reloadAndResume();
  else if (r === 'redo' && c) goBack(s, c, true);
  else { changedAt = performance.now(); taps = 0; }
}

/** 保存しても途中の出来事が欠けない時か（自由時間で、会話・演出・確認の画面の外） */
const calm = (s: GameState): boolean => G.fieldActive && !G.heroBusy && !G.cutscene && !anyModal() && !fadeOn() && s.phaseLeft > 0;

function autosave(): void {
  const s = G.state;
  if (leaving || !s || !calm(s)) return;
  savedAt = performance.now();
  save();
}

function watch(): void {
  const s = G.state;
  const now = performance.now();
  if (!s || document.hidden || leaving || portraitHold()) { changedAt = now; taps = 0; outSince = 0; if (!s) hidePill(); return; }
  // 主人公が動いた
  const p = s.actors.hero.pos;
  const key = `${s.day}:${s.phase}:${p.room}:${p.x},${p.y}`;
  if (key !== posKey) { posKey = key; changedAt = now; taps = 0; }
  // 競技の場面なのに、主人公が会場の外にいる（2026-12-22 本人の試遊）。扉を通る途中を拾わないよう、2 秒続いたら戻す
  const out = (s.phase === 'strategy' || s.phase === 'main') && (!!G.hall || !!G.strategy) && !anyModal() && !G.heroBusy && outsideMainVenue(p.room);
  if (!out) outSince = 0;
  else if (!outSince) outSince = now;
  else if (now - outSince > 2000) { outSince = 0; if (returnToMainVenue(s).length) save(); }
  // 歩ける時間なのに館内が映っていない（競技の後片付けが遅れて館内を消した等）。2 秒続いたら映し直す
  const dark = G.fieldActive && !G.fieldVisible && !anyModal();
  if (!dark) darkSince = 0;
  else if (!darkSince) darkSince = now;
  else if (now - darkSince > 2000) { darkSince = 0; G.fieldVisible = true; }
  // 止まっていないか
  const ok = operable();
  if (ok) { const b = readBoot(); if (b && !b.played) writeBoot({ ...b, played: true }); }
  const still = now - changedAt;
  if ((!ok && still > STUCK_MS) || (!ok && taps >= STUCK_TAPS && still > STUCK_TAP_MS)) showPill();
  else if (pill && still < 1500) hidePill();
  // 10 秒ふつうに遊べたら、開けなかった回数の印を消す
  if (ok && taps + (still < 1500 ? 1 : 0) > 0) { playedAt ||= now; if (now - playedAt > 10_000) { if (readBoot()) writeBoot(null); playedAt = now; } }
  if (now - savedAt > 20_000) autosave();
}

/** 起動時に 1 度だけ */
export function installWatch(): void {
  changedAt = performance.now();
  const ui = document.getElementById('ui');
  if (ui && typeof MutationObserver !== 'undefined') new MutationObserver(() => { changedAt = performance.now(); }).observe(ui, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'disabled', 'src'] });
  document.addEventListener('pointerdown', () => { taps++; }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(); });
  window.addEventListener('pagehide', autosave);
  setInterval(() => { try { watch(); } catch (e) { console.warn('[recover]', e); } }, 1000);
}

let toldAt = -Infinity;
/** 保存できなかった時の知らせ（5 分に 1 度まで） */
export function saveFailed(): void {
  const now = performance.now();
  if (now - toldAt < 300_000) return;
  toldAt = now;
  toast(t('rec.saveFail'), 'bad', 6000);
}

/** 設定に出すか（今の場面の始めに戻れるか） */
export const canRedoNow = (): boolean => !!G.state && !matchDecided(G.state) && !!redoOf(G.state);
