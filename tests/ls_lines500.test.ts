/**
 * ラスト・サバイバルの台詞の出し分け（12-14、会話・イベント原案500本の仕分け）。
 * 札つきの鍵（ls.say.<元>.<札>）が、日本語・英語・口調の型でそろっているか。
 */
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/ls.json';
import en from '../src/locales/en/ls.json';
import { lsKey } from '../src/ui/games/lssay';

const J = ja as Record<string, string>;
const E = en as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const STYLES = ['polite', 'stern', 'lady', 'elder'];
/** 原案500で足した族（前からある鍵の英語の欠けは別の話なので、ここでは見ない） */
const NEW = ['died', 'greet.worry', 'greet.grudge', 'greet.owed', 'greet.fine.', 'ate.', 'wear.', 'warm.', 'whisper.', 'pactKept', 'short.', 'inherit', 'cook.cannot', 'cookSorry',
  'mealFail.', 'mealOk.', 'heater.', 'bed.yes.', 'bed.no.', 'bed.left.', 'bed.ask.', 'plan.info', 'plan.water.low', 'plan.food.low', 'plan.supply.low', 'mur.multi', 'last.plain.',
  'tobed', 'back', 'bedroom.', 'night.heater', 'night.blanket', 'ev.start.lock', 'ev.start.final', 'ev.start.slept', 'ev.start.left', 'ev.start.chilled', 'ev.start.two',
  'ev.start.loss.', 'ev.chime.final', 'ev.end.sick', 'ev.end.defied', 'ev.end.clean', 'ev.end.cooked', 'ev.end.thanks.', 'ev.end.grudge.', 'call.no.', 'call.yes.beg.part',
  'call.ask.beg.', 'call.ask.ally.', 'call.ask.info.', 'call.ask.gift.', 'call.ask.swap.', 'react.defied.', 'thanks.', 'giveNo.', 'sickSeen.'].map((x) => `ls.say.${x}`);
const isNew = (k: string) => NEW.some((x) => k.startsWith(x)) || /^ls\.say\.mur\.\w+\.danger/.test(k);

describe('ls 台詞の出し分け', () => {
  it('ls.say の鍵は英語にもある', () => {
    const miss = Object.keys(J).filter((k) => isNew(k) && !k.includes('@') && !(k in E));
    expect(miss).toEqual([]);
  });
  it('口調の型の文は元の鍵があり、差し込む値が元の文と同じ', () => {
    const bad: string[] = [];
    for (const [k, v] of Object.entries(J)) {
      if (!isNew(k) || !k.includes('@')) continue;
      const base = k.split('@')[0];
      if (!(base in J)) bad.push(`${k}：元の鍵なし`);
      // {I}（一人称）はいつも差し込まれる（npc/speech.ts の tn）。口調の型では「私」と書いてよい
      else if (vars(J[base]).split(',').filter((x) => x && x !== 'I').some((x) => !vars(v).includes(x)) ) bad.push(`${k}：${vars(J[base])} / ${vars(v)}`);
    }
    expect(bad).toEqual([]);
  });
  it('札つきの鍵（原案500で足した物）は4つの口調の型がそろう', () => {
    const tagged = ['ls.say.died', 'ls.say.greet.worry', 'ls.say.ev.start.lock', 'ls.say.ev.end.sick', 'ls.say.bed.ask.reason', 'ls.say.call.no.need', 'ls.say.tobed', 'ls.say.back', 'ls.say.inherit'];
    for (const k of tagged) for (const st of STYLES) expect(J[`${k}@${st}`], `${k}@${st}`).toBeTruthy();
  });
  it('lsKey は前から順に、ある札の鍵を選ぶ（無ければ元の鍵）', () => {
    expect(lsKey('died', 'nope', 'close', 'rival')).toBe('died.close');
    expect(lsKey('died', false, null, 'rival')).toBe('died.rival');
    expect(lsKey('died', 'nope')).toBe('died');
    expect(lsKey('ev.start.lock', 'many', 'water')).toBe('ev.start.lock.many');
  });
});
