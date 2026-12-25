/**
 * 奈落棟の出来事（団結）の選び方と結果（core/wing.ts の続き。台詞は data/wing.json）。
 * 生活の出来事の部品（友好度・声）を使うので、core/state.ts から読まれる core/wing.ts とは分けてある（読み込みの輪を避ける）。
 */
import { type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { Rng } from './rng';
import { addRespect } from './friendship';
import { adjustRel } from './state';
import { prisonDone } from './aftermath';
import { lifeFriend } from './life';
import { voiceOf } from './lifeScenes';
import { NPC_BY_ID } from '../data/characters';
import { baseRivalry, DATA, nightGrumble, prisonNpcs, rivalryOf, WING_SCENES, wingSlot, type Line, type WingOption, type WingScene } from './wing';
import type { GameState } from './types';

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const pct = (v: number | undefined) => (v ?? 50);

export interface WingStaged { key: string; scene: WingScene; a: NpcId; b: NpcId; c: NpcId }

/**
 * いまの時間帯に起きる出来事（無ければ null）。奈落棟に NPC が 2 人以上いる時だけ。
 * 主人公が奈落棟にいる時は、まだ見ていない出来事から。生活棟にいる時は裏で起きる（同じ出来事でもよい）。
 */
export function wingPending(s: GameState): WingStaged | null {
  const w = s.wing;
  const when = wingSlot(s);
  if (!w || !when) return null;
  const key = `${w.day}:${when}`;
  if (w.slots.includes(key)) return null;
  const npcs = prisonNpcs(s);
  if (npcs.length < 2) return null;
  const heroIn = s.actors.hero.house === 'prison';
  // 午後の出来事は、配給（盆を囲む食事）が済んでから。献立の読み上げ（wing_menu）は配給の食事の続きなので、先に出ると食事が2回に見える（12-21 代理通し）
  if (heroIn && when === 'house' && !prisonDone(s, 'ration')) return null;
  const pool = WING_SCENES.filter((sc) => sc.when === when && (!heroIn || !w.seen.includes(sc.id)));
  if (!pool.length) return null;
  const rng = Rng.derive(s.seed, `wing:${key}`);
  const scene = rng.pick(pool);
  // a は対抗心のいちばん強い人（同じなら名前順）。b・c はほかの人から
  const byRival = [...npcs].sort((x, y) => rivalryOf(s, y) - rivalryOf(s, x) || x.localeCompare(y));
  const a = byRival[0];
  const rest = rng.shuffle(npcs.filter((n) => n !== a));
  return { key, scene, a, b: rest[0], c: rest[1] ?? rest[0] };
}

/** 出来事の結果を当てる。主人公がいなければ（生活棟）auto の結果で、友好度は動かさない */
export function resolveWing(s: GameState, st: WingStaged, pick: number | null): WingOption {
  const w = s.wing!;
  const heroIn = pick !== null;
  const opt = st.scene.options[pick ?? st.scene.auto] ?? st.scene.options[0];
  if (!w.slots.includes(st.key)) w.slots.push(st.key);
  if (heroIn && !w.seen.includes(st.scene.id)) w.seen.push(st.scene.id);
  w.log.push(`${st.key}:${st.scene.id}:${pick ?? st.scene.auto}:${heroIn ? 'hero' : 'auto'}`);
  w.unity = Math.round(clamp(w.unity + (opt.unity ?? 0)));
  for (const n of prisonNpcs(s)) {
    // 対抗心の動きは人柄で少し違う（負けず嫌いほど煽られやすい）
    const p = NPC_BY_ID[n]?.personality;
    const k = 0.7 + (pct(p?.ambition) + pct(p?.pride)) / 400;
    if (w.rivalry[n] === undefined) w.rivalry[n] = baseRivalry(n);
    w.rivalry[n] = Math.round(clamp(w.rivalry[n]! + (opt.rivalry ?? 0) * k));
  }
  // 奈落棟の仲間どうしの好意も少し（団結の出来事を共にした）
  if ((opt.unity ?? 0) > 0) {
    const ids = prisonNpcs(s);
    for (const x of ids) for (const y of ids) if (x !== y) adjustRel(s, x, y, { like: 1 });
  }
  if (heroIn) {
    const tag = `wing:${st.key}`;
    if (opt.fa) lifeFriend(s, st.a, opt.fa, `${tag}:a`);
    if (opt.fb) lifeFriend(s, st.b, opt.fb, `${tag}:b`);
    if (opt.friendAll) for (const n of prisonNpcs(s)) lifeFriend(s, n, opt.friendAll, `${tag}:${n}`);
    if (opt.respectA) addRespect(s, st.a, opt.respectA, `${tag}:r`);
  }
  return opt;
}

/** 台詞の置き換え：a・b・c を人に、@rally・@grumble は wing.json、@thanks・@agree・@laugh は生活の出来事の声 */
export function wingLines(lines: Line[], st: WingStaged, state?: GameState): Line[] {
  const who = (k: string) => (k === 'a' ? st.a : k === 'b' ? st.b : k === 'c' ? st.c : k);
  return lines.map((l) => {
    const s = who(l.s);
    let t = l.t;
    const m = /^@(rally|grumble|thanks|agree|laugh)$/.exec(t);
    if (m) {
      const k = m[1];
      // 15:27 に「今ごろベッドで寝てんだろうな」と言った（12-25 通し）。昼の出来事では、黙っている地の文に替える
      // 同じ人の同じ不満は大会で1回だけ（昼と夜の出来事で、同じ文を2回言っていた。12-25 通し）
      const key = `wingGrumble:${s}`;
      const again = k === 'grumble' && state?.flags[key] !== undefined && state.flags[key] !== st.key;
      if (k === 'grumble' && state && !again) state.flags[key] = st.key;
      if (again || (k === 'grumble' && st.scene.when === 'house' && nightGrumble(s as NpcId))) return { ...l, s: 'narrator', t: lineText(DATA.quiet).replace(/\{short:a\}/g, `{short:${s}}`) };
      t = k === 'rally' || k === 'grumble' ? DATA.voice[s as NpcId]?.[k] ?? '……。' : voiceOf(s as NpcId, k as 'thanks' | 'agree' | 'laugh') ?? '……。';
    }
    t = lineText(t).replace(/\{short:a\}/g, `{short:${st.a}}`).replace(/\{short:b\}/g, `{short:${st.b}}`).replace(/\{short:c\}/g, `{short:${st.c}}`);
    return { ...l, s, t };
  });
}

