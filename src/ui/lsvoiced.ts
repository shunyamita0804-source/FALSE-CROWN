/** ラスト・サバイバルの説明スライド（ls.slide.*）と、一斉公開の練習 1 問。 */
import { t } from '../i18n/i18n';
import { button, h } from './dom';
import { titleCard } from './slidekit';
import type { VoicedGuide } from './voicetut';

export function lsVoiced(): VoicedGuide {
  return {
    name: t('eng.ls.name'),
    plainHead: true,
    steps: [
      { id: 'title', title: t('eng.ls.name'), text: t('ls.intro'), build: () => ({ el: titleCard(t('eng.ls.name'), 'LAST SURVIVAL', h('span', { class: 'sl-sub' }, t('eng.ls.sub'))) }) },
      ...['team', 'gauge', 'room', 'declare', 'share', 'cold', 'box'].map((id) => ({
        id,
        title: t(`ls.slide.${id}.title`),
        text: t(`ls.slide.${id}.text`),
        build: () => ({ el: h('div', { class: 'col' }, h('h2', null, t(`ls.slide.${id}.title`)), h('p', null, t(`ls.slide.${id}.text`))) })
      })),
      {
        id: 'practice',
        title: t('ls.practice.title'),
        text: t('ls.practice.text'),
        build: () => {
          let finish!: () => void;
          const task = new Promise<void>((r) => { finish = r; });
          const result = h('p');
          const opts: [string, boolean, string][] = [
            [t('ls.practice.a'), false, t('ls.practice.ra')],
            [t('ls.practice.b'), true, t('ls.practice.rb')],
            [t('ls.practice.c'), false, t('ls.practice.rc')]
          ];
          const el = h('div', { class: 'col' }, h('h3', null, t('ls.practice.q')), ...opts.map(([label, ok, why]) => button(label, () => { result.textContent = why; if (ok) finish(); })), result);
          return { el, task, final: true, prompt: t('ls.practice.prompt') };
        }
      }
    ]
  };
}
