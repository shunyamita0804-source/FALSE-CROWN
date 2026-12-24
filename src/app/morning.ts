/**
 * 朝の流れ（本人の依頼 2026-11-30）。決まりは core/morning.ts、台詞は data/life_morning.json。
 * - 寝台で眠る時に、アラームの時刻を選ぶ（6:00 から 30 分ごと。奈落棟は 7:00 から）
 * - 眠っている人の扉を叩く（app/game.ts の knockAt から knockSleeper）
 * - 朝の独り言・立ち話（tick から morningTick）。会話の朝のあいさつは ui/talk.ts
 */
import { G } from './game';
import { fillLine } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, toast } from '../ui/dom';
import { fmtClock, clockMinutes } from '../core/clock';
import { shortName } from '../core/state';
import { MORNING, alarmChoices, asleep, chatLine, heroWake, knockWake, morningOf } from '../core/morning';
import { actorsIn } from '../world/sim';
import { inCubicle } from '../world/presence';
import { homeOf, isCell } from '../world/rooms';
import type { NpcId } from '../data/characters';

/** 寝台で眠る：アラームの時刻を選ぶ（選ばなければ眠らない）。選んだ時刻を覚えておき、次の晩の初めの選択にする */
export async function chooseAlarm(): Promise<boolean> {
  const s = G.state!;
  const prison = isCell(homeOf(s, 'hero'));
  const opts = alarmChoices(prison);
  const cur = heroWake(s);
  const pick = await choose<number | null>(t('alarm.title'), t(prison ? 'alarm.textPrison' : 'alarm.text'), [
    ...opts.map((m) => ({ label: fmtClock(m), value: m, kind: m === cur ? ('primary' as const) : undefined })),
    { label: t('common.cancel'), value: null },
  ], { cancel: null });
  if (pick === null) return false;
  s.flags.alarm = pick;
  return true;
}

/** 朝、眠っている人の扉を叩いた。起きてきたら一言（その日はもう眠らない）。返事がなければ短いお知らせ。眠っていなければ false */
export async function knockSleeper(owner: NpcId): Promise<boolean> {
  const s = G.state!;
  if (!asleep(s, owner)) return false;
  if (!knockWake(s, owner)) {
    toast(t('morning.noAnswer', { name: shortName(s, owner) }), 'info', 2800);
    return true;
  }
  const p = morningOf(owner);
  if (p) await G.ui.playStory([{ speaker: owner, text: fillLine(p.sleepy[0]), expr: p.sleepy[1] }], { plainHk: true });
  // 起きて、少ししてから部屋を出てくる
  s.actors[owner].busyUntil = s.simTime + 6000;
  G.save();
  return true;
}

let nextChat = 0;
let chatCount = 0;
/** 人ごとの、この朝に言った回数（同じ文をくり返さないため） */
const said = new Map<string, number>();

/** 朝の独り言・立ち話：朝食が終わるまで、主人公のいる部屋の起きている人の頭の上に、ときどき一言 */
export function morningTick(): void {
  const s = G.state;
  if (!s || s.phase !== 'morning' || s.day <= 1 || clockMinutes(s) >= MORNING.until) return;
  if (s.simTime < nextChat) return;
  nextChat = s.simTime + MORNING.chatEvery;
  const here = actorsIn(s, s.actors.hero.pos.room).filter((a) => a.id !== 'hero' && a.alive && !asleep(s, a.id) && !inCubicle(s, a.id) && !(a.bubble && a.bubble.until > s.simTime));
  if (!here.length) return;
  const a = here[chatCount++ % here.length];
  const k = `${s.seed}:${s.day}:${a.id}`;
  const n = said.get(k) ?? 0;
  said.set(k, n + 1);
  const text = chatLine(s, a.id as NpcId, n);
  if (text) a.bubble = { text: fillLine(text), until: s.simTime + MORNING.chatShow };
}

/** 朝のアラーム：起きた時刻を一言で（7:00 以外の時だけ） */
export function wakeToast(): void {
  const s = G.state!;
  const m = heroWake(s);
  if (s.day > 1 && m !== MORNING.standard) { Sound.se('tick'); toast(t('alarm.woke', { time: fmtClock(m) }), 'info', 2600); }
}
