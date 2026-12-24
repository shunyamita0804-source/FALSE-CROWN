/**
 * 出来事の参加者を、主人公が来るまで留めておく長さ（2026-12-24 仮の決め）。
 * 前は主人公が来るまで何時間でも留めていて、生活棟の大半が一晩じゅうリビングで固まることがあった
 * （恋人が誘いに来られない・だれも水回りへ行かない・話しかけても来ない）。
 * 館の時計で 1 時間待ったら一度ほどけ、45 分は好きに過ごし、また集まる。主人公がその部屋にいる間は数えない。
 */
export const SCENE_HOLD = { wait: 60_000, rest: 45_000 };

export interface HoldSpell { key: string; held: number; until: number; last: number }
export const newHoldSpell = (): HoldSpell => ({ key: '', held: 0, until: 0, last: 0 });

/** いま留めてよいか。毎コマ呼ぶ（now は館の時計の通算、here は主人公がその部屋にいるか） */
export function mayHold(h: HoldSpell, key: string, now: number, here: boolean): boolean {
  if (h.key !== key || now < h.last) { h.key = key; h.held = 0; h.until = 0; h.last = now; }
  const dt = Math.min(1000, now - h.last);
  h.last = now;
  if (here) { h.held = 0; h.until = 0; return true; }
  if (now < h.until) return false;
  h.held += dt;
  if (h.held < SCENE_HOLD.wait) return true;
  h.held = 0;
  h.until = now + SCENE_HOLD.rest;
  return false;
}

/**
 * 時刻の決まった出来事（誕生日会・アロー・ナイトなど）が、その人をそろうのを待っている印。
 * 印のある人は、主人公が近づくまで待つ話し込み・揉め事のために留めない。
 * 主人公が同じ部屋の離れた所にいる間は留める長さを数えないので、誕生日会の言い出し役がいつまでも離れられず、
 * 会が一度も始まらないまま 23:00 に「祝った」事になっていた（2026-12-24）
 */
const claims = new Map<string, number>();
const CLAIM = 1500;
export function claimCast(ids: readonly string[], now: number): void {
  for (const id of ids) claims.set(id, now + CLAIM);
}
export const claimed = (ids: readonly string[], now: number): boolean =>
  ids.some((id) => { const u = claims.get(id); return u !== undefined && now < u && u - now <= CLAIM; });

/**
 * 出来事が終わってから、次の出来事が勝手に始まるまでの間（館の時計で 12 分）。
 * 奈落棟に着いた直後、揉め事 → 話し込み → 配給 → 地の文の場面が 14:40〜14:42 に 4 つ続き、その間いちども動けなかった（12-25 の通し）
 */
export const SCENE_BREATH = 12_000;
let endedAt = -1e12;
export const noteSceneEnd = (s: { simTime: number }): void => { endedAt = s.simTime; };
export const sceneBreath = (s: { simTime: number }): boolean => s.simTime >= endedAt && s.simTime - endedAt < SCENE_BREATH;

/**
 * その人と主人公がついさっきまで話していたか（館の時計で 30 分）。
 * 部屋で2人で話していたエミリーの「ずっと座り込んでいるらしい」が、別れて5分で届いた（12-25 の通し）
 */
export const JUST_TALKED = 30_000;
const talkedAt = new Map<string, number>();
export const noteTalkedWith = (id: string, now: number): void => { talkedAt.set(id, now); };
export const justTalked = (id: string, now: number): boolean => { const at = talkedAt.get(id); return at !== undefined && now >= at && now - at < JUST_TALKED; };
