/**
 * DAY3 クラウン・マッチの試作 2 本の図解の説明（3 枚＋練習。既存の段階説明と同じ形、ui/tutorial.ts）。
 * 図はコードで描く仮の物（伏せたマス・ヒントカード）。
 */
import { Sound } from '../audio/audio';
import { getLang, t } from '../i18n/i18n';
import { isCorrect, ciQuestion, CI_CONF } from '../matches/insight';
import { CS_CONF } from '../matches/signal';
import { button, h } from './dom';
import type { Guide } from './tutorial';

const tiles = (chars: (string | null)[]) => h('div', { class: 'ci-tiles' }, chars.map((c) => c === ' ' ? h('span', { class: 'ci-gap' }) : h('span', { class: `ci-tile${c ? ' open' : ''}` }, c ?? '')));
const cards = (xs: string[], on = true) => h('div', { class: 'cs-cards', style: 'justify-content:center' }, xs.map((x) => h('span', { class: `cs-card${on ? ' on' : ''}` }, x)));
const box = (...c: Parameters<typeof h>[2][]) => h('div', { class: 'tg-fig', style: 'display:flex;flex-direction:column;gap:10px;align-items:center;padding:12px' }, ...c);

function insightGuide(): Guide {
  const ja = getLang() !== 'en';
  const word = ja ? ['ゆ', 'き', 'だ', 'る', 'ま'] : ['S', 'N', 'O', 'W', 'M', 'A', 'N'];
  const open = (n: number) => word.map((c, i) => ([1, 3, 0, 4, 2, 5, 6].indexOf(i) < n ? c : null));
  return {
    name: t('eng.ci.name'),
    pages: [
      { title: t('tut.ci.t1'), text: t('tut.ci.p1'), figure: () => box(tiles(open(1)), h('small', { class: 'dim' }, t('tut.ci.f1a')), tiles(open(3)), h('small', { class: 'dim' }, t('tut.ci.f1b'))) },
      { title: t('tut.ci.t2'), text: t('tut.ci.p2', { pts: CI_CONF.stagePoints.join('／') }), figure: () => box(h('div', { class: 'cs-cards' }, CI_CONF.stagePoints.map((p, i) => h('span', { class: 'cs-card on' }, t('tut.ci.stagePts', { n: i + 1, p })))), h('small', { class: 'dim' }, t('tut.ci.f2'))) },
      { title: t('tut.ci.t3'), text: t('tut.ci.p3', { cost: CI_CONF.purchase.cost }), figure: () => box(h('div', { class: 'cb-box secret small' }, t('tut.ci.f3a')), h('div', { class: 'cb-box small' }, t('tut.ci.f3b'))) },
    ],
    practice: {
      text: t('tut.ci.practice'),
      build: (onDone) => {
        const q = ciQuestion(ja ? 'ja' : 'en', 'snowman');
        const input = h('input', { type: 'text', class: 'text-input ci-input', placeholder: t('ci.answerPh') }) as HTMLInputElement;
        const msg = h('div', { class: 'small' });
        const go = button(t('ci.submit'), () => {
          if (isCorrect(q, input.value)) { Sound.se('confirm'); msg.textContent = t('tut.ci.ok'); onDone(); }
          else { Sound.se('error'); msg.textContent = t('tut.ci.ng'); }
        }, { kind: 'primary' });
        return box(tiles(open(3)), h('div', { class: 'small' }, `${t('ci.hints')}：${q.hints.slice(0, 3).join(' ／ ')}`), input, go, msg);
      },
    },
  };
}

function signalGuide(): Guide {
  const ja = getLang() !== 'en';
  const shown = ja ? ['時間', 'ガラス', '昔'] : ['time', 'glass', 'old days'];
  const opts = ja ? ['砂時計', '時計', '鏡', '傘', '鍵', 'ろうそく'] : ['Hourglass', 'Clock', 'Mirror', 'Umbrella', 'Key', 'Candle'];
  return {
    name: t('eng.cs.name'),
    pages: [
      { title: t('tut.cs.t1'), text: t('tut.cs.p1', { pick: CS_CONF.hintsToPick }), figure: () => box(h('div', { class: 'cs-topic' }, opts[0]), cards(ja ? ['道具', '家にある', '時間', 'ガラス', '反転', '昔', '小さい', '砂', '落ちる'] : ['tool', 'at home', 'time', 'glass', 'flip', 'old days', 'small', 'sand', 'falling'], false), h('small', { class: 'dim' }, t('tut.cs.f1'))) },
      { title: t('tut.cs.t2'), text: t('tut.cs.p2', { a: CS_CONF.answerPoints }), figure: () => box(cards(shown), cards(opts, false)) },
      { title: t('tut.cs.t3'), text: t('tut.cs.p3'), figure: () => box(h('div', { class: 'cs-cards' }, CS_CONF.setterPoints.slice(0, 10).map((p, i) => h('span', { class: `cs-card${p >= 6 ? ' on' : ''}` }, t('tut.cs.cell', { n: i, p }))))) },
    ],
    practice: {
      text: t('tut.cs.practice'),
      build: (onDone) => {
        const msg = h('div', { class: 'small' });
        return box(cards(shown), h('div', { class: 'cs-cards' }, opts.map((o, i) => button(o, () => {
          // 時間・ガラス・昔：砂時計は 3 つとも当てはまる。時計（時間・ガラス）とろうそく（時間・昔）は 2 つ
          if (i === 0) { Sound.se('confirm'); msg.textContent = t('tut.cs.ok'); onDone(); } else { Sound.se('error'); msg.textContent = t('tut.cs.ng'); }
        }))), msg);
      },
    },
  };
}

export const DAY3_GUIDES: Record<string, () => Guide> = { crown_insight: insightGuide, crown_signal: signalGuide };
