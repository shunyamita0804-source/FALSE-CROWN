/**
 * 開発者メニュー「ARK 新しい会議の試作（1議題）」。本番の ARK にはまだつないでいない。
 * 役職と場面を選び、乱数の顔ぶれ・足取りで1議題を最後まで通す（状況→議題→根回し→投票→結果）。
 */
import { h, button, openLayer, closeLayer, closeX } from '../dom';
import { councilCreate, councilSkip, councilTick, type CRole, type CouncilState } from '../../matches/ark_council';
import { councilScenario, type CScene } from '../../matches/ark_council_scenario';
import { councilSig, councilSounds, renderCouncil, updateCouncilClock, type CouncilSoundMemo, type CouncilUi } from './arkcouncil';
import { Sound } from '../../audio/audio';

export function openArkCouncilPreview(): void {
  let role: CRole = 'citizen';
  let scene: CScene = 'heroAccused';
  let seed = (Date.now() % 100000) + 1;
  let timer = 0;
  let speed = 1;
  // 試作でも本番の ARK と同じ曲を鳴らす（会議＝ark_council、投票＝ark_vote）。閉じたら開く前の曲に戻す（2026-12-11）
  const prevBgm = Sound.bgmId;
  const host = h('div', { class: 'overlay solid akc-host' });
  const layer = openLayer(host, { name: 'arkCouncilPreview', pausesClock: true });
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = 0;
  };
  const quit = () => {
    stop();
    closeLayer(layer);
    Sound.bgm(prevBgm);
  };

  const setup = () => {
    stop();
    const opt = <T extends string>(label: string, list: [T, string][], cur: () => T, set: (v: T) => void) =>
      h('div', { class: 'akc-setup-row' }, h('b', null, label), list.map(([v, name]) => button(name, () => (set(v), setup()), { kind: cur() === v ? 'primary' : 'secondary', small: true })));
    host.replaceChildren(
      h(
        'section',
        { class: 'akc-setup', 'data-testid': 'ark-council-setup' },
        closeX('閉じる', quit),
        h('b', { class: 'akc-setup-title' }, 'PANDEMIC ARK　新しい会議の試作'),
        h('small', null, '1議題を最後まで通す試作です。顔ぶれ・足取り・関係は毎回の乱数。本番の ARK にはまだつないでいません。'),
        opt('あなたの役職', [['citizen', '市民'], ['inspector', '検査官'], ['spreader', '感染者'], ['insider', '内通者']] as [CRole, string][], () => role, (v) => (role = v)),
        opt('場面', [['heroAccused', '自分が議題になる'], ['coverAsk', '庇ってと頼まれる'], ['free', 'おまかせ']] as [CScene, string][], () => scene, (v) => (scene = v)),
        h('div', { class: 'akc-setup-row' }, h('b', null, '顔ぶれ'), h('span', null, `#${seed}`), button('変える', () => ((seed = (seed * 7919 + 13) % 100000 + 1), setup()), { small: true })),
        button('始める', start, { kind: 'primary' }),
      ),
    );
  };

  const start = () => {
    const s: CouncilState = councilCreate(councilScenario(seed, { heroRole: role, scene, heroName: 'アレックス', heroGender: 'm', maxTopics: 1 }));
    const ui: CouncilUi = {};
    const memo: CouncilSoundMemo = { topics: 0 };
    let sig = '';
    let root: HTMLElement | null = null;
    const extra = () =>
      h(
        'span',
        { class: 'akc-dev' },
        button(`×${speed}`, () => ((speed = speed === 1 ? 2 : speed === 2 ? 4 : 1), draw(true)), { small: true, kind: 'ghost' }),
        button('次へ', () => (councilSkip(s), draw(true)), { small: true, kind: 'ghost' }),
        button('最初から', setup, { small: true, kind: 'ghost' }),
        closeX('閉じる', quit),
      );
    const draw = (force = false) => {
      const now = councilSig(s, ui);
      if (!force && now === sig && root) {
        updateCouncilClock(root, s);
        return;
      }
      sig = now;
      root = renderCouncil(s, ui, () => draw(true), extra());
      host.replaceChildren(root);
    };
    let last = performance.now();
    timer = window.setInterval(() => {
      const t = performance.now();
      const dt = Math.min(1000, t - last) * speed;
      last = t;
      if (s.phase !== 'result') councilTick(s, dt);
      councilSounds(s, memo);
      draw();
    }, 250);
    councilSounds(s, memo);
    draw(true);
  };
  setup();
}
