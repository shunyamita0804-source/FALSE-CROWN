/**
 * 落ちた時の記録（2026-12-28 友達の iPhone「アークで4回くらい落ちた」：どの場面で、開いて何分で落ちたかが分からず、直す所を絞れなかった）。
 * iPhone の Safari は、メモリを使いすぎたページを何の知らせも無く閉じて読み直すので、落ちた瞬間には何も書けない。
 * そこで、画面が見えている間だけ 5 秒ごとに「いまの場面」を端末に書き、ふつうに閉じた・離れた時は消す。
 * 次に開いた時に残っていれば落ちたとみなし、タイトルで 1 回だけ知らせる（写真で送ってもらう）。試遊版だけ。どこにも送信しない。
 */
import { t } from '../i18n/i18n';
import { hasSave } from '../save/save';
import { alertDialog } from '../ui/dom';
import { CHANNEL } from './entitlement';
import { G, phaseName } from './game';

const KEY = 'fc.crash.live', LOG = 'fc.crash.log', BEAT_MS = 5000, KEEP = 10;
export interface CrashMark { /** いつ（ミリ秒） */ at: number; /** 開いてからの秒数 */ up: number; v: string; day?: number; phase?: string; match?: string; room?: string; /** 館内の絵の量（MB） */ tex?: number; /** 描画の土台が失われた回数 */ gl?: number }

const read = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const write = (k: string, v: unknown): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* 書けない端末では残さない */ } };
// 確認の台本は、わざと突然読み込み直す（scripts/check-resume.cjs）。知らせが台本の手を止めないように出さない（fc.crash.test で出す）
const enabled = (): boolean => { try { return CHANNEL === 'dev' && (!navigator.webdriver || !!localStorage.getItem('fc.crash.test')); } catch { return false; } };

let glLost = 0;
let found: CrashMark | null = null;

function textureMb(): number | undefined {
  const list = (G.field as unknown as { textures?: { list: Record<string, { source?: { width: number; height: number }[] }> } } | null)?.textures?.list;
  if (!list) return undefined;
  let px = 0;
  for (const x of Object.values(list)) for (const s of x.source ?? []) px += (s.width || 0) * (s.height || 0);
  return Math.round(px * 4 / 1048576);
}

function beat(): void {
  if (document.hidden) return;
  const s = G.state;
  const m: CrashMark = { at: Date.now(), up: Math.round(performance.now() / 1000), v: __APP_VERSION__, tex: textureMb(), gl: glLost };
  if (s) Object.assign(m, { day: s.day, phase: s.phase, match: s.match?.id, room: s.actors.hero.pos.room });
  write(KEY, m);
}

export function installCrashLog(canvas: () => HTMLCanvasElement | null): void {
  if (!enabled()) return;
  found = read<CrashMark>(KEY);
  if (found) write(LOG, [found, ...(read<CrashMark[]>(LOG) ?? [])].slice(0, KEEP));
  write(KEY, null);
  // 離れた（裏に回った・閉じた・読み込み直した）時は、落ちたのではない
  document.addEventListener('visibilitychange', () => (document.hidden ? write(KEY, null) : beat()));
  window.addEventListener('pagehide', () => write(KEY, null));
  canvas()?.addEventListener('webglcontextlost', () => { glLost++; beat(); });
  window.setInterval(beat, BEAT_MS);
}

/** 落ちた場面の書き方（例：DAY2　メインマッチ／ark／開いて 14 分） */
export function crashText(c: CrashMark): string {
  const min = Math.max(1, Math.round(c.up / 60));
  const at = new Date(c.at);
  const when = `${at.getMonth() + 1}/${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
  const where = c.day ? t('rec.at', { day: c.day, phase: phaseName(c.phase as never) }) : t('rec.crashTitleScreen');
  return [where, c.match ?? c.room, t('rec.crashUp', { min }), when, `v${c.v}`, c.tex !== undefined ? `${c.tex}MB` : '', c.gl ? `GL${c.gl}` : ''].filter(Boolean).join('　');
}

/** 前回落ちていたら、タイトルで 1 回だけ知らせる */
export async function crashNotice(): Promise<void> {
  if (!found) return;
  const c = found;
  found = null;
  const n = (read<CrashMark[]>(LOG) ?? []).length;
  await alertDialog(t('rec.crashTitle'), `${c.day && hasSave() ? `${t('rec.crashSave')}\n` : ''}${t('rec.crashText')}\n\n${crashText(c)}${n > 1 ? `\n${t('rec.crashCount', { n })}` : ''}`);
}
