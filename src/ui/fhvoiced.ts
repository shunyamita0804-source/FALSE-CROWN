/**
 * フォールス・ハンド（docs/fh.md）のスライド式の説明。ゲートと同じ型（題 → 決まり → 例 → 練習）で、速く読める枚数に絞る。
 * 声はまだ無いので字幕だけで進む（tutorial_voice.json に fh を足せば声も付く）。字幕は locales の sl.fh.*。
 */
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { FH_BEATS, FH_COLORS, FH_MAX_VS, FH_PER_COLOR, FH_ROUNDS, FH_TOTAL, type FhColor } from '../matches/fh';
import { face } from './art';
import { h } from './dom';
import { fhCard, fhRing, fhRingArt } from './games/fh';
import { big, card, col, row, titleCard } from './slidekit';
import { sayPrompt } from './slidekit';
import type { TutCtx, VoicedGuide } from './voicetut';
import './games/fh.css';

const cn = (c: FhColor) => t(`fh.color.${c}`);

/** 2 人が札を出し合う例（左＝あなた、右＝相手） */
function bout(a: FhColor, b: FhColor, other: string, note: string): HTMLElement {
  return card('', undefined, h('div', { class: 'fh' }, h('div', { class: 'fh-bout', style: 'min-width:420px' },
    h('div', { class: `fh-side-p${a === b ? ' same' : FH_BEATS[a] === b ? ' win' : ' lose'}` }, face('hero'), h('span', { class: 'nm' }, t('fh.me')), fhCard(a), h('b', { class: 'fh-gain' }, a === b ? '−1' : FH_BEATS[a] === b ? '−2' : '±0')),
    h('div', { class: 'fh-bout-mid' }, h('b', null, note)),
    h('div', { class: `fh-side-p${a === b ? ' same' : FH_BEATS[b] === a ? ' win' : ' lose'}` }, face(other), h('span', { class: 'nm' }, '　'), fhCard(b), h('b', { class: 'fh-gain' }, a === b ? '−1' : FH_BEATS[b] === a ? '−2' : '±0')))));
}

export function fhVoiced(ctx: TutCtx = {}): VoicedGuide {
  const other = (ctx.players?.find((p) => p !== 'hero') as string | undefined) ?? 'npc_02_kanzaki';
  return {
    get name() { return t('eng.fh.name'); },
    plainHead: true,
    bg: 'fh',
    steps: [
      { id: 'title', title: t('sl.fh.title.t'), text: t('sl.fh.title.v'), build: () => ({ el: titleCard(t('eng.fh.name'), 'FALSE HAND', undefined, 'fh') }) },
      {
        id: 'hand', title: t('sl.fh.hand.t'), text: t('sl.fh.hand.v', { per: FH_PER_COLOR, total: FH_TOTAL }),
        build: () => ({ el: col('', h('div', { class: 'fh' }, h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, { big: true, n: FH_PER_COLOR })))), row('', big(FH_TOTAL, t('sl.fh.hand.goal')))) }),
      },
      { id: 'ring', title: t('sl.fh.ring.t'), text: t('sl.fh.ring.v'), build: () => ({ el: col('', h('div', { class: 'fh fh-ring-slide' }, fhRingArt()), h('div', { class: 'fh' }, fhRing())) }) },
      {
        id: 'bout', title: t('sl.fh.bout.t'), text: t('sl.fh.bout.v'),
        build: () => ({ el: col('', bout('red', 'red', other, t('fh.r.same')), bout('red', 'green', other, t('fh.r.win')), bout('blue', 'green', other, t('fh.r.lose'))) }),
      },
      { id: 'pair', title: t('sl.fh.pair.t'), text: t('sl.fh.pair.v', { max: FH_MAX_VS }), build: () => ({ el: row('', card('gold', undefined, h('b', null, t('fh.cmd.fight')), h('small', null, t('sl.fh.pair.c1'))), card('', undefined, h('b', null, t('fh.cmd.talk')), h('small', null, t('sl.fh.pair.c2')))) }) },
      { id: 'open', title: t('sl.fh.open.t'), text: t('sl.fh.open.v'), build: () => ({ el: row('', big('12', t('sl.fh.open.c1')), big('?', t('sl.fh.open.c2'))) }) },
      { id: 'end', title: t('sl.fh.end.t'), text: t('sl.fh.end.v', { rounds: FH_ROUNDS }), build: () => ({ el: row('', big('1', t('sl.fh.end.c1')), big(FH_ROUNDS, t('sl.fh.end.c2')), card('prison', undefined, h('b', null, t('sl.fh.end.c3')))) }) },
      {
        id: 'practice', title: t('sl.fh.practice.t'), text: t('sl.fh.practice.v'),
        build: () => {
          let done!: () => void;
          const task = new Promise<void>((r) => { done = r; });
          const theirs: FhColor = 'green';
          const out = h('div', { class: 'fh-note' });
          const hand = h('div', { class: 'fh-hand' });
          let finished = false;
          for (const c of FH_COLORS) hand.append(fhCard(c, { big: true, n: FH_PER_COLOR, onPick: () => {
            if (finished) return;
            if (FH_BEATS[c] === theirs) { finished = true; Sound.se('confirm'); out.textContent = t('sl.fh.practice.ok', { c: cn(c) }); setTimeout(done, 1400); }
            else { Sound.se('error'); out.textContent = t(c === theirs ? 'sl.fh.practice.same' : 'sl.fh.practice.ng', { c: cn(c) }); sayPrompt(hand, t('sl.fh.practice.retry')); }
          } }));
          const el = col('', row('', face(other), h('span', null, t('sl.fh.practice.they')), h('div', { class: 'fh' }, fhCard(theirs))), h('div', { class: 'fh fh-practice' }, hand), out);
          return { el, task, final: true, prompt: t('sl.fh.practice.do') };
        },
      },
    ],
  };
}
