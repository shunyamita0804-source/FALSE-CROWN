/**
 * 参加者登録（2026-12-04 本人：見た目と職業をここで選ぶ。難易度は横並び）とショップ。
 * - 1 画面目「見た目と職業」：男女の切り替え、12 職業の顔のカード、選んだ人の大きな立ち絵と、その職業で変わること
 * - 2 画面目「名前と難易度」
 * - 鍵：2 周目の職業は黒いシルエットに「？」で名前も伏せ、結末まで遊ぶと開く（買えない）。特別な職業は薄暗くして金の錠（顔は見せる）、ショップで手に入る
 * - ショップ：完成パック（広告なし＋特別な職業 4 つ）と、特別な職業を 1 つずつ。決済は未実装で、価格も出さない
 * 職業ごとの顔は、合格した通常の立ち絵（public/assets/ui/hero_jobs/{m,f}_{職業}）。会社員は今の主人公の絵。
 * 2 周目の 3 職業（会社役員・有名大学生・カリスマ美容師）も 12-04 に届いた。絵が無い職業は元の職業の顔で仮置きする。
 * 選んだ後のゲーム中の主人公の絵（立ち絵・顔・フィールド）は characters/hero_<性別>_<職業>/（assets/registry.ts の charFolder）。
 */
import { G } from '../app/game';
import { CHANNEL, PRODUCTS, Purchase, SPECIAL_JOBS, devLocks, jobOpen, owns, type ProductId } from '../app/entitlement';
import { Sound } from '../audio/audio';
import { assetUrl } from '../assets/registry';
import { HERO_JOBS, jobText, type JobDef } from '../core/heroJob';
import { DEFAULT_HERO_NAMES } from '../data/characters';
import { CONFIG, type Difficulty } from '../data/config';
import { t } from '../i18n/i18n';
import { saveMeta } from '../save/save';
import { portraitUrl } from './art';
import { button, clear, closeLayer, h, openLayer, panel, toast, type Layer } from './dom';

type G2 = 'm' | 'f';

/** 職業の顔の絵（無ければ元の職業 → 今の主人公）。仮置きかどうかも返す */
export function jobArt(g: G2, job: string): { url: string; stand: boolean } {
  const d = HERO_JOBS.find((x) => x.id === job);
  for (const [id, stand] of [[job, false], [d?.base ?? '', true]] as const) {
    if (!id || id === 'sales') continue;
    const u = assetUrl(`ui/hero_jobs/${g}_${id}`);
    if (u) return { url: u, stand };
  }
  return { url: portraitUrl(`hero_${g}`, 'normal'), stand: job !== 'sales' };
}

const LOCK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="4.5" y="10" width="15" height="11" rx="2.2" fill="currentColor"/></svg>';
const lockIcon = (): HTMLElement => { const s = h('span', { class: 'rg-lock' }); s.innerHTML = LOCK_SVG; return s; };

export function newGameScreen(): Promise<{ gender: G2; name: string; difficulty: Difficulty; job: string } | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    let gender: G2 = 'm';
    let job = 'sales';
    let step: 1 | 2 = 1;
    let difficulty: Difficulty = G.meta.settings.difficulty;
    const nameInput = h('input', { type: 'text', maxLength: 12, value: DEFAULT_HERO_NAMES.m, class: 'text-input' });
    const root = h('div', { class: 'overlay solid register' });
    const open = (d: JobDef) => jobOpen(d.id, d.tier, G.meta);
    const done = (ok: boolean) => {
      closeLayer(layer);
      if (!ok) return resolve(null);
      G.meta.settings.difficulty = difficulty;
      saveMeta(G.meta);
      resolve({ gender, name: nameInput.value.trim() || DEFAULT_HERO_NAMES[gender], difficulty, job });
    };
    const pickGender = (g: G2) => {
      if (nameInput.value === DEFAULT_HERO_NAMES[gender]) nameInput.value = DEFAULT_HERO_NAMES[g];
      gender = g;
      Sound.se('select');
      render();
    };
    const pickJob = (d: JobDef) => {
      if (!open(d)) {
        Sound.se('back');
        if (d.tier === 3) void shopScreen(`job_${d.id}` as ProductId).then(render);
        else toast(t('new.lock2'), 'info', 3200);
        return;
      }
      job = d.id;
      Sound.se('select');
      render();
    };
    /** 選んだ職業で変わること */
    const effects = (d: JobDef): string[] => {
      const out = [t(`new.fame${d.fame}`)];
      if (d.secret) out.push(t('new.fxSecret'));
      if (d.tier >= 2) out.push(t('new.fxReact'));
      if (d.fame >= 2) out.push(t('new.fx2'));
      return out;
    };
    const lookStep = (): HTMLElement => {
      const art = jobArt(gender, job);
      // 説明と一言の欄は、全職業・両方の性別の分を同じ場所に重ねて置き、いちばん長い職業の高さに揃える（選んでいない分は見えない）。
      // 職業で欄の高さが変わると、画面の真ん中に置いた登録の枠ごと上下に動いていた（2026-12-05 本人「上下幅にばらつき」）
      const info = (x: JobDef, g: G2): HTMLElement => {
        const on = x.id === job && g === gender;
        const a = jobArt(g, x.id);
        return h('div', { class: `rg-info-one${on ? ' on' : ''}`, 'aria-hidden': on ? undefined : 'true' },
          h('div', { class: 'rg-job' }, jobText(x, 'label', g)),
          x.tier > 1 ? h('span', { class: `rg-tag t${x.tier}` }, t(x.tier === 2 ? 'new.tier2' : 'new.tier3')) : null,
          h('ul', { class: 'rg-fx' }, effects(x).map((y) => h('li', null, y))),
          h('p', { class: 'rg-line' }, `「${jobText(x, 'line', g).replace(/\{[^}]*\}/g, '')}」`),
          x.id !== 'sales' && a.stand ? h('p', { class: 'rg-note' }, t('new.artSoon')) : null);
      };
      const preview = h('div', { class: 'rg-preview' },
        h('div', { class: 'rg-bust', style: `background-image:url("${art.url}")` }),
        h('div', { class: 'rg-info' }, (['m', 'f'] as const).flatMap((g) => HERO_JOBS.map((x) => info(x, g)))));
      const gtab = h('div', { class: 'rg-gender' }, (['m', 'f'] as const).map((g) =>
        h('button', { type: 'button', class: `rg-g${gender === g ? ' on' : ''}`, onclick: () => pickGender(g) }, t(g === 'm' ? 'new.male' : 'new.female'))));
      const grid = h('div', { class: 'rg-grid' }, HERO_JOBS.map((x) => {
        const ok = open(x);
        const a = jobArt(gender, x.id);
        // 2 周目の職業は、開くまで黒いシルエットに「？」で名前も伏せる（クリアした時の楽しみ）。課金の職業は絵を見せて金の錠（2026-12-04 本人）
        const secret = !ok && x.tier === 2;
        return h('button', { type: 'button', class: `rg-card${x.id === job ? ' on' : ''}${ok ? '' : ' locked'}${secret ? ' secret' : ''}`, 'data-job': x.id, onclick: () => pickJob(x) },
          h('span', { class: `rg-face${secret ? ' sil' : ''}`, style: `background-image:url("${a.url}")` }, secret ? h('span', { class: 'rg-sil', style: `background-image:url("${a.url}")` }) : null, secret ? h('span', { class: 'rg-q' }, '？') : null),
          h('span', { class: 'rg-name' }, secret ? t('new.secretName') : jobText(x, 'label', gender)),
          x.tier > 1 ? h('span', { class: `rg-mini t${x.tier}` }, t(x.tier === 2 ? 'new.tier2' : 'new.tier3')) : null,
          ok || secret ? null : lockIcon());
      }));
      return h('div', { class: 'rg-look' }, preview, h('div', { class: 'rg-side' }, gtab, grid));
    };
    const nameStep = (): HTMLElement => h('div', { class: 'rg-namestep' },
      h('div', { class: 'form-grid' },
        h('label', null, t('new.name')), nameInput,
        h('label', null, t('new.difficulty')),
        h('div', { class: 'rg-diff' }, (Object.keys(CONFIG.difficulty) as Difficulty[]).map((d) => button(t(`diff.${d}`), () => { difficulty = d; render(); }, { small: true, cls: difficulty === d ? 'selected' : '' })))),
      h('div', { class: 'note-box' }, t(`diff.${difficulty}.desc`)),
      h('div', { class: 'note-box' }, t('new.notice')));
    const render = () => {
      clear(root);
      const footer = step === 1
        ? [button(t('common.back'), () => done(false), { kind: 'ghost' }), button(t('new.next'), () => { step = 2; Sound.se('page'); render(); }, { kind: 'primary', autofocus: true })]
        : [button(t('common.back'), () => { step = 1; render(); }, { kind: 'ghost' }), button(t('new.start'), () => done(true), { kind: 'primary', autofocus: true })];
      root.append(panel(`${t('new.title')}　${step}/2　${t(step === 1 ? 'new.stepLook' : 'new.stepName')}`, step === 1 ? lookStep() : nameStep(), { wide: true, cls: 'rg-panel', footer }));
    };
    render();
    layer = openLayer(root, { onCancel: () => (step === 2 ? (step = 1, render()) : done(false)), name: 'newgame' });
  });
}

/** ショップ（完成パック・特別な職業を 1 つずつ）。決済は未実装なので、買えるようになるまでは案内だけ。focus の品を先頭に */
export function shopScreen(focus?: ProductId): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    const done = () => { closeLayer(layer); resolve(); };
    const body = h('div', { class: 'shop' });
    const g: G2 = G.state?.hero.gender ?? 'm';
    const status = (): string => (CHANNEL === 'dev' && !devLocks() ? t('shop.dev') : Purchase.available() ? '' : t('shop.soon'));
    const render = () => {
      clear(body);
      const items = [...PRODUCTS].sort((a, b) => Number(b === focus) - Number(a === focus));
      body.append(
        h('p', { class: 'text' }, t('shop.lead')),
        ...items.map((id) => {
          const job = id === 'complete' ? null : id.slice(4);
          const d = job ? HERO_JOBS.find((x) => x.id === job)! : null;
          const have = owns(id) && (CHANNEL === 'product' || devLocks());
          return h('div', { class: `shop-item${id === focus ? ' focus' : ''}${id === 'complete' ? ' pack' : ''}` },
            id === 'complete'
              ? h('div', { class: 'shop-faces' }, SPECIAL_JOBS.map((j) => h('span', { class: 'rg-face', style: `background-image:url("${jobArt(g, j).url}")` })))
              : h('span', { class: 'rg-face big', style: `background-image:url("${jobArt(g, job!).url}")` }),
            h('div', { class: 'shop-text' },
              h('b', null, id === 'complete' ? t('shop.complete') : t('shop.job', { job: jobText(d!, 'label', g) })),
              h('div', { class: 'dim small' }, t(id === 'complete' ? 'shop.completeDesc' : 'shop.jobDesc'))),
            have ? h('span', { class: 'gold small' }, t('shop.owned'))
              : button(t('shop.buy'), async () => {
                if (await Purchase.purchase(id)) { toast(t('purchase.thanks'), 'good'); render(); } else toast(t('shop.soon'), 'info');
              }, { kind: id === 'complete' ? 'primary' : 'secondary', small: true, disabled: !Purchase.available() }));
        }),
        h('div', { class: 'gold small' }, status()),
        h('div', { class: 'note-box small' }, t('shop.note')));
    };
    render();
    const restore = button(t('title.restore'), async () => {
      if (await Purchase.restore()) { toast(t('purchase.restored'), 'good'); render(); } else toast(t('purchase.none'), 'info');
    });
    layer = openLayer(h('div', { class: 'overlay solid' }, panel(t('shop.title'), body, { wide: true, cls: 'shop-panel', footer: [restore, button(t('common.close'), done, { kind: 'primary' })] })), { onCancel: done, pausesClock: true, name: 'shop' });
  });
}
