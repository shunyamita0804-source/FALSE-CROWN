import { t } from '../i18n/i18n';
import { button, h } from './dom';
import { titleCard } from './slidekit';
import type { VoicedGuide } from './voicetut';
export function cqVoiced(): VoicedGuide {
  return {
    name: t('eng.cq.name'),
    plainHead: true,
    steps: [{
      id: 'title',
      title: t('eng.cq.name'),
      text: t('cq.intro'),
      build: () => ({
        el: titleCard(t('eng.cq.name'), 'FOUR DOORS')
      })
    }, ...['team', 'question', 'hint', 'score'].map(id => ({
      id,
      title: t(`cq.slide.${id}.title`),
      text: t(`cq.slide.${id}.text`),
      build: () => ({
        el: h('div', {
          class: 'col'
        }, h('h2', null, t(`cq.slide.${id}.title`)), h('p', null, t(`cq.slide.${id}.text`)))
      })
    })), {
      id: 'practice',
      title: '扉の選び方',
      text: 'まず個人回答、次にチーム回答を確定。選んだ番号の扉だけが開きます。',
      build: () => {
        let finish!: () => void;
        const task = new Promise<void>(r => {
          finish = r;
        });
        const result = h('p');
        const el = h('div', {
          class: 'col'
        }, h('h3', null, 'チーム回答が②で確定しました。通れる扉は？'), ...['①', '②', '③', '④'].map((x, i) => button(x, () => {
          result.textContent = i === 1 ? '正解。選択しなかった扉は開きません。' : 'その扉は開きません。';
          if (i === 1) finish();
        })), result);
        return {
          el,
          task,
          final: true,
          prompt: '開く扉を選んでください。'
        };
      }
    }]
  };
}
