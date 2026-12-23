/**
 * クラウン・ホールデム（pk）の練習：本番と同じ卓で 2 回。配る札と NPC の手は決まっていて、オブザーバーが 1 手ずつ案内する。
 * 押せるのは光っているボタンだけ。チップは増えも減りもしない（練習用の別の状態で動かし、本番には持ち越さない）。
 * 1 回目：コール → チェック → ベットで、役を作って勝つ。2 回目：言い方から弱い札を見抜き、役なしのまま賭けて降ろす（ブラフ）。
 */
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { PK, openAsk } from '../../matches/pk';
import { PK_LESSONS, pkLessonState } from '../../matches/pk_lessons';
import { closeLayer, h, openLayer } from '../dom';
import { PkStage } from './pkstage';

/** 練習を 2 回。途中でやめる時も resolve する */
export function pkPractice(players: CharId[], name: (p: CharId) => string, gender: 'm' | 'f'): Promise<void> {
  return new Promise((resolve) => {
    const el = h('div', { class: 'match pk-practice' }), layer = openLayer(el, { pausesClock: false, name: 'match' });
    let no = 0, stage: PkStage | null = null, closed = false;
    const end = () => { if (closed) return; closed = true; stage?.destroy(); closeLayer(layer); resolve(); };
    const begin = () => {
      if (closed) return;
      const lesson = PK_LESSONS[no], s = pkLessonState(players, lesson), n = no + 1;
      stage?.destroy();
      const mine = new PkStage({
        state: () => s, name, gender, over: () => closed, resetClock: () => {},
        submit: (m) => { if (m.t === 'ready') { no++; if (no < PK_LESSONS.length) begin(); else end(); return; } PK.submit(s, 'hero', m); mine.update(PK.view(s, 'hero')); },
        npc: (p, m) => { PK.submit(s, p, m); mine.update(PK.view(s, 'hero')); },
        think: (p) => lesson.npc(s, players.indexOf(p)),
        corner: { label: t('pks.practiceSkip'), run: end },
        practice: { no: n, guide: (v) => { if (v.phase === 'show') return { title: t('pks.tut.title', { n }), text: t(n === 1 ? 'pks.tut.end1' : 'pks.tut.end2'), allow: 'next' }; const g = v.phase === 'bet' && v.turn === 'hero' && !openAsk(v) ? lesson.guide(v) : null; return g ? { title: t('pks.tut.title', { n }), text: t(g.key), allow: g.allow } : null; } },
      });
      stage = mine; mine.mount(el); mine.update(PK.view(s, 'hero'));
    };
    begin();
  });
}
