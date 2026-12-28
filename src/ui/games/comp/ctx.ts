/**
 * クラウン・カンパニー（comp、docs/comp.md）の画面の部品が共有する物。
 * 画面は1試合に1つだけ。開くたびに comp.ts が空にして、各ファイルの init… が中身を入れ直す。
 * 見本（素の JS）から移した画面なので、部品どうしの受け渡しは型なしの入れ物で行う。会社の決まりと保存の側（matches/comp*.ts）は型つき。
 */
import { Sound, type SeName } from '../../../audio/audio';
import type { BgmId } from '../../../audio/audio';
import { assetUrl, charFolder } from '../../../assets/registry';
import type { CharId } from '../../../data/characters';
import { t } from '../../../i18n/i18n';
import BOSS_JA from '../../../locales/ja/comp_boss_lines.json';
import LINES_JA from '../../../locales/ja/comp_lines.json';
import { slip, type CompPerson, type CompRole } from '../../../matches/comp_rule';
import { splitSentences } from '../../../core/sentences';
import { heroAlt } from '../../../npc/heroAlt';
import { lineText } from '../../../i18n/data';
import { callS } from '../../../npc/lineCtx';
import { faceUrl, portraitUrl } from '../../art';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Bag = Record<string, any>;
/** U 共通／WD 歩く場面／GN 仕事の問題／JOB 仕事の盤／BO 新聞と投資／FR 自由時間／OF 社内の出来事／TB 会議の卓／M8 定例会と役員会議／E8 出来事／FX そのほかの関数 */
export const U: Bag = {}, WD: Bag = {}, GN: Bag = {}, JOB: Bag = {}, BO: Bag = {}, FR: Bag = {}, OF: Bag = {}, TB: Bag = {}, M8: Bag = {}, E8: Bag = {}, FX: Bag = {};
const ALL = [U, WD, GN, JOB, BO, FR, OF, TB, M8, E8, FX];

/** いま開いている画面。閉じると signal が切れ、待っている処理は先へ進まない */
export const LIVE = { root: null as HTMLElement | null, off: null as AbortController | null, gender: 'm' as 'm' | 'f', stopped: () => false, fast: 1 };
export function openCtx(root: HTMLElement, gender: 'm' | 'f', stopped: () => boolean): void {
  for (const o of ALL) for (const k of Object.keys(o)) delete o[k];
  LIVE.off?.abort(); LIVE.root = root; LIVE.gender = gender; LIVE.fast = 1; LIVE.off = new AbortController(); LIVE.stopped = stopped;
}
export function closeCtx(): void {
  LIVE.off?.abort(); LIVE.off = null; LIVE.root = null; ART.clear();
  for (const o of ALL) for (const k of Object.keys(o)) delete o[k];
}
export const alive = () => !!LIVE.off && !LIVE.off.signal.aborted;
/** 時計の速さ：開発・確認用の早回し（__cbkRate）と、2回目からの早送り（stage.ts の U.skip） */
export const rate = () => ((window as unknown as { __cbkRate?: number }).__cbkRate ?? 1) * LIVE.fast;
/** 画面の外（window）の出来事を聞く。閉じる時に外れる */
export const listen = (type: string, f: (e: any) => void, o: AddEventListenerOptions = {}): void => addEventListener(type, f, { ...o, signal: LIVE.off!.signal });
export const unlisten = (type: string, f: (e: any) => void): void => removeEventListener(type, f);
/** 次のコマで呼ぶ。閉じた後は呼ばない */
export const raf = (f: (now: number) => void): number => requestAnimationFrame((n) => { if (alive()) f(n); });
/** 時間がたったら呼ぶ。閉じた後は呼ばない。上に別の窓が開いている間は待つ */
export function later(f: () => void, ms: number): () => void {
  let left = ms, last = performance.now(), on = true;
  const go = (now: number) => {
    if (!on || !alive()) return;
    if (!document.hidden && !LIVE.stopped()) left -= Math.min(250, now - last) * rate();
    last = now;
    if (left <= 0) { on = false; f(); } else requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
  return () => { on = false; };
}
/** 台詞を、押すまで残す。早回しの間だけは、10秒ぶんで自分から進む */
export function hold(f: () => void): () => void {
  let off = () => {};
  const arm = () => { off = later(() => (rate() > 1 ? f() : arm()), 10000); };
  arm();
  return () => off();
}
/** 画面の中の部品を探す。#名前 は、本編のほかの部品とぶつからないよう cp_ を付けて探す */
const q = (s: string) => s.replace(/#(\w)/g, '#cp_$1');
export const $ = (s: string): any => LIVE.root?.querySelector(q(s)) ?? null;
export const $$ = (s: string): any[] => [...(LIVE.root?.querySelectorAll(q(s)) ?? [])];

// ---------- 名前と言葉 ----------
export const roleName = (r: CompRole | null | undefined): string => (r ? t(`comp.role.${r}`) : t('comp.role.out'));
export const depName = (d: string): string => t(`comp.dep.${d}`);
/** 名札の短い役職 */
export const short = (p: CompPerson): string => roleName(p.role);
/** 台詞の枠の役職（社員は「営業部の社員」） */
export const label = (p: CompPerson): string => (p.role && ['sales', 'dev', 'pr'].includes(p.role) ? t('comp.role.staffOf', { dep: depName(p.role) }) : roleName(p.role));
/** 人ごとの台詞（鍵は docs/comp.md の「台詞の鍵」） */
export const LINES = LINES_JA as unknown as Record<string, Record<string, string>>;
/** 出した台詞の1文目 → 台詞の鍵（主人公が社長の時は後ろに ^）。声を選ぶ時に、どの場面の台詞かを引く（voice.ts） */
const KEY_OF = new Map<string, string>();
const note = (k: string, text: string): string => {
  if (KEY_OF.size > 300) KEY_OF.clear();
  if (text) KEY_OF.set(splitSentences(text)[0] ?? text, U.g?.people[0].role === 'pres' ? `${k}^` : k);
  return text;
};
export const keyOf = (sentence: string): string => KEY_OF.get(sentence) ?? '';
/** 相手の呼び方も数も入らない台詞を、そのまま出す時（今の言葉で返す） */
export const plain = (id: string, k: string): string => note(k, lineText(LINES[id]?.[k] ?? ''));

/** 主人公が社長の時の、社員の台詞（docs/comp.md「社長への口調」）。印なし＝へりくだった文、~＝とげのある文、!＝敬語が崩れた文 */
const BOSS = BOSS_JA as unknown as Record<string, Record<string, string>>;
/** 同じ月・同じ人・同じ鍵なら、開き直しても同じ数（0〜1） */
const fate = (s: string): number => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** 人ごとの台詞（差し込み前）。主人公が社長なら、へりくだった文。不満がたまった人ほど、敬語が崩れる */
export function raw(p: CompPerson, k: string): string {
  const own = p.me ? '' : LINES[p.id]?.[k] ?? '', b = BOSS[p.id], g = U.g;
  if (!own || !g || g.people[0].role !== 'pres' || !b || !(b[k] ?? b[`${k}!`])) return own;
  const s = slip(g, p), low = b[k] ?? own;
  if (fate(`${g.k}:${p.id}:${k}`) < (s < 0.2 ? 0 : s < 0.5 ? 0.34 : s < 0.8 ? 0.67 : 1)) return b[`${k}!`] ?? (k === '8fl' ? b['8fl~'] ?? own : own); // ほめ言葉は、崩れても素直にはほめない
  return s < 0.2 ? low : b[`${k}~`] ?? low;
}

/** 話す人から見た、相手の呼び方（台詞の {x}。主人公も名前で呼ぶ） */
export const called = (by: CompPerson, x: CompPerson | null | undefined): string => (x ? callS(by.who, x.name, '') : '');
/** 人ごとの台詞を、相手の呼び方と数を入れて返す。主人公に台詞は無い */
export const line = (p: CompPerson, k: string, x?: CompPerson | null, n?: number): string => note(k, heroAlt(raw(p, k).replaceAll('{x}', called(p, x)).replaceAll('{n}', String(n ?? ''))));

// ---------- 絵 ----------
/** 競技の絵（public/assets/comp）の場所 */
export const art = (n: string): string => assetUrl(n === 'r_rules' ? 'backgrounds/tut_bg_comp' : n === 'm_recep' ? 'cbank/r_recep' : n === 'm_out' ? 'comp/r_out' : `comp/${n}`) ?? '';
export const face = (who: CharId): string => assetUrl(`characters/${charFolder(who, LIVE.gender)}/face_icon`) ?? faceUrl(who);
export const portrait = (who: CharId, ex = 'normal'): string => portraitUrl(who, ex);
const ART = new Map<string, any>();
const image = (src: string) => Object.assign(new Image(), { src });
/** canvas に描く絵。w_<人> は、歩く絵4方向と立ち絵を1枚（144×192 が 4列×5段）にまとめた物 */
export function img(n: string): any {
  const hit = ART.get(n); if (hit) return hit;
  if (!n.startsWith('w_')) { const i = image(art(n)); ART.set(n, i); return i; }
  const c: any = document.createElement('canvas'), f = n === 'w_clerk' ? 'reception_clerk' : charFolder(n.slice(2), LIVE.gender); c.width = 576; c.height = 960; c.complete = false; ART.set(n, c);
  const x = c.getContext('2d')!, w = image(assetUrl(`characters/${f}/walk@2x`) ?? ''), s = image(assetUrl(`characters/${f}/stand@2x`) ?? '');
  void Promise.all([w, s].map((i) => i.decode().catch(() => undefined))).then(() => { if (w.width) x.drawImage(w, 0, 0, 576, 768); if (s.width) x.drawImage(s, 0, 768, 576, 192); c.complete = true; });
  return c;
}

// ---------- 音 ----------
const SE: Record<string, SeName> = { step: 'step', door: 'doorOpen', shut: 'lsHeavyDoor', coin: 'coins', coin2: 'pkxGain', tick: 'tick', click: 'click', latch: 'latch', safe: 'finVault', paper: 'page', pen: 'lsTermKey', bell: 'deskBell', warn: 'arkcWarn', vote: 'akcBallot', sel: 'select', ok: 'confirm', ng: 'error', win: 'fhxWin', flip: 'page', over: 'akcExile', jingle: 'jingle', chip: 'chip' };
const BGM: Record<string, BgmId> = { walk: 'corridor', work: 'match_main', main: 'match_main', vote: 'ark_vote', watch: 'ev_tense', inv: 'ev_secret', hand: 'hidden', win: 'result_win', lose: 'result_lose' } as Record<string, BgmId>;
export const AU = {
  se: (n: string, volume = 0.7): void => Sound.se(SE[n] ?? SE[n.replace(/\d+$/, '')] ?? 'tick', { volume }),
  bgm: (n: string, _g?: number): void => Sound.bgm(BGM[n] ?? 'match_main', 900),
  tone: (f0: number, f1: number, dur: number, volume: number, type: OscillatorType = 'sine'): void => Sound.beep(f0, { dur, volume: volume * 1.6, type, slideTo: f1 }),
  /** 始業のチャイム（4つの音）。朝のお辞儀が終わり、仕事が始まる合図 */
  chime: (): void => [659, 523, 587, 392].forEach((f, i) => { Sound.beep(f, { dur: 0.62, volume: 0.42, type: 'sine', at: i * 0.27 }); Sound.beep(f * 2, { dur: 0.34, volume: 0.13, type: 'sine', at: i * 0.27 }); }),
  /** 心臓の音 */
  beat: (): void => { Sound.beep(130, { dur: 0.16, volume: 2.4, slideTo: 55 }); Sound.beep(112, { dur: 0.2, volume: 2, slideTo: 48, at: 0.23 }); },
};
