/**
 * 頭の上の吹き出しの「反応」の一言（人ごとの個性つき。2026-12-10 本人「頭の上の吹き出しもいろいろみんな反応するようにしよう。吹き出しは個性に合わせてね」）。
 * - 文は src/locales/ja/react_lines.json（人 → 族 → 一言の配列）。人の束に無い族は `_common` の束へ落ちる。
 * - 族は「場面.反応」（例 tv.rankTop）。今は朝の番組（tv.*）だけ。ほかの場面（ゲームホールなど）でも、族を足せば同じ仕組みで使える。
 * - 選び方は 族・人・差し込む値・塩 から決まる（同じ朝に描き直しても変わらず、日が変わると別の一言になる）。
 * - 頭の上の吹き出しは 1 行。短く（全角 16 字まで。tests/react_lines.test.ts）。声は無し。
 */
import pools from '../locales/ja/react_lines.json';
import { lineText } from '../i18n/data';
import type { GameState } from '../core/types';
import type { CharId } from '../data/characters';

type Pools = Record<string, Record<string, string[]> | string>;
const P = pools as unknown as Pools;

const hash = (x: string): number => {
  let k = 2166136261;
  for (let i = 0; i < x.length; i++) k = Math.imul(k ^ x.charCodeAt(i), 16777619) >>> 0;
  return k >>> 0;
};

/** その人の束（無ければ共通）から一言。どこにも無ければ空 */
export function reactLine(family: string, npc: string, vars: Record<string, string> = {}, salt = ''): string {
  const own = P[npc];
  const common = P._common as Record<string, string[]> | undefined;
  const pool = (typeof own === 'object' ? own[family] : undefined) ?? common?.[family] ?? [];
  if (!pool.length) return '';
  const key = Object.keys(vars).sort().map((k) => `${k}=${vars[k]}`).join(',');
  let s = lineText(pool[(hash(`${family}|${npc}|${key}|${salt}`) >>> 3) % pool.length]);
  for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v);
  return s;
}

/** 頭の上に出す（at＝今から何 ms 後に出すか、ms＝出している長さ） */
export function popBubble(s: GameState, id: CharId, text: string, at = 0, ms = 2600): void {
  const a = s.actors[id];
  if (!a?.alive || !text) return;
  a.bubble = { text, from: s.simTime + at, until: s.simTime + at + ms };
}

/** 点検用 */
export const REACT_POOLS: Readonly<Pools> = P;
