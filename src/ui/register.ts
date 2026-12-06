/**
 * 参加者登録（2026-12-04 本人：見た目と職業をここで選ぶ。難易度は横並び）とショップ。
 * - 1 画面目「見た目と職業」：男女の切り替え、12 職業の顔のカード、選んだ人の大きな立ち絵と、その職業で変わること
 * - 2 画面目「名前と難易度」
 * - 鍵：2 周目の職業は黒いシルエットに「？」で名前も伏せ、結末まで遊ぶと開く（買えない）。特別な職業は顔を見せたまま胸の高さに鎖と金の錠（12-06 本人）、ショップで手に入る
 * - ショップ：完成パック（広告なし＋特別な職業 4 つ）と、特別な職業を 1 つずつ。決済は未実装で、価格も出さない
 * 職業ごとの顔は、合格した通常の立ち絵（public/assets/ui/hero_jobs/{m,f}_{職業}）。会社員は今の主人公の絵。
 * 2 周目の 3 職業（会社役員・有名大学生・カリスマ美容師）も 12-04 に届いた。絵が無い職業は元の職業の顔で仮置きする。
 * 選んだ後のゲーム中の主人公の絵（立ち絵・顔・フィールド）は characters/hero_<性別>_<職業>/（assets/registry.ts の charFolder）。
 */
import { G } from '../app/game';
import { CHANNEL, PRODUCTS, Purchase, SPECIAL_JOBS, devLocks, jobOpen, owns, type ProductId } from '../app/entitlement';
import { Sound } from '../audio/audio';
import { assetUrl } from '../assets/registry';
import { FAME_START, HERO_JOBS, jobText, type JobDef } from '../core/heroJob';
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

/**
 * 買っていない特別な職業の鎖（2026-12-06 本人「課金は鎖をしてて」。12-04 の金の錠から変えた）。
 * 顔は見せたいので、鎖は胸の高さで斜めに 2 本交差させ、交わる所に金の錠を下げる。名前の帯は鎖の上（2 行の名前も読める）。
 * 描いた鎖の絵（ui/hero_jobs/lock_chain、UI 担当に依頼中）が届いたらそれを重ね、無い間はここで描く鎖を使う
 */
function chainSvg(): string {
  const W = 100, H = 88;
  /** p0→p1 の線に沿って輪を並べる。偶数は正面を向いた輪、奇数は横を向いた輪（細い棒に見える） */
  const chain = (x0: number, y0: number, x1: number, y1: number): string => {
    const len = Math.hypot(x1 - x0, y1 - y0), ang = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI, step = 6.2;
    const n = Math.floor(len / step);
    const edge: string[] = [], face: string[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (i * step) / len, x = (x0 + (x1 - x0) * t).toFixed(2), y = (y0 + (y1 - y0) * t).toFixed(2);
      const tr = `translate(${x} ${y}) rotate(${ang.toFixed(1)})`;
      if (i % 2) edge.push(`<g transform="${tr}"><rect x="-4.6" y="-1.15" width="9.2" height="2.3" rx="1.15" fill="url(#rgcE)" stroke="#15171d" stroke-width="0.45"/><rect x="-3.6" y="-0.85" width="7.2" height="0.6" rx="0.3" fill="#f4f5f8" opacity="0.7"/></g>`);
      else face.push(`<g transform="${tr}"><ellipse rx="4.4" ry="2.55" fill="none" stroke="#14161c" stroke-width="2.25"/><ellipse rx="4.4" ry="2.55" fill="none" stroke="url(#rgcF)" stroke-width="1.45"/><path d="M-3.2 -1.9 A4.4 2.55 0 0 1 2.2 -2.3" fill="none" stroke="#fbfbfd" stroke-width="0.5" opacity="0.85"/></g>`);
    }
    // 影を先に、横向きの輪 → 正面の輪の順（正面の輪が横向きの輪をくぐって見える）
    return `<g filter="url(#rgcS)">${edge.join('')}${face.join('')}</g>`;
  };
  const cx = 50, cy = 60;
  const lock = `<g transform="translate(${cx} ${cy}) scale(0.9)" filter="url(#rgcS)">
    <path d="M-5.2 -2 V-6.4 A5.2 5.2 0 0 1 5.2 -6.4 V-2" fill="none" stroke="#14161c" stroke-width="3.4"/>
    <path d="M-5.2 -2 V-6.4 A5.2 5.2 0 0 1 5.2 -6.4 V-2" fill="none" stroke="url(#rgcF)" stroke-width="2.2"/>
    <rect x="-8.2" y="-2.6" width="16.4" height="13" rx="2.4" fill="url(#rgcG)" stroke="#3a2a08" stroke-width="0.7"/>
    <rect x="-7" y="-1.6" width="14" height="1.3" rx="0.6" fill="#fff3c4" opacity="0.75"/>
    <circle cx="0" cy="3" r="1.7" fill="#2a1d05"/><path d="M-0.8 3.6 L-1.1 7.4 H1.1 L0.8 3.6 Z" fill="#2a1d05"/></g>`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>
    <linearGradient id="rgcF" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f3f7"/><stop offset="0.45" stop-color="#a3a8b5"/><stop offset="1" stop-color="#4a4f5c"/></linearGradient>
    <linearGradient id="rgcE" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9dce4"/><stop offset="1" stop-color="#555a66"/></linearGradient>
    <linearGradient id="rgcG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a6"/><stop offset="0.5" stop-color="#d8a53c"/><stop offset="1" stop-color="#7d5612"/></linearGradient>
    <filter id="rgcS" x="-10%" y="-10%" width="120%" height="140%"><feDropShadow dx="0" dy="1.1" stdDeviation="0.9" flood-color="#000" flood-opacity="0.75"/></filter>
  </defs>${chain(-14, 42, 114, 76)}${chain(-14, 76, 114, 42)}${lock}</svg>`;
}
let chainCache = '';
const chainOverlay = (): HTMLElement => {
  const art = assetUrl('ui/hero_jobs/lock_chain');
  if (art) return h('span', { class: 'rg-chain img', style: `background-image:url("${art}")` });
  const s = h('span', { class: 'rg-chain' });
  s.innerHTML = chainCache ||= chainSvg();
  return s;
};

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
      render();
    };
    /** 選んだ職業で変わること */
    const effects = (d: JobDef): string[] => {
      const out = [t(`new.fame${d.fame}`)];
      if (d.secret) out.push(t('new.fxSecret'));
      if (d.tier >= 2) out.push(t('new.fxReact'));
      if (d.fame >= 2) out.push(t('new.fx2', { f: FAME_START.friend, r: FAME_START.respect }));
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
        // 2 周目の職業は、開くまで黒いシルエットに「？」で名前も伏せる（クリアした時の楽しみ）。課金の職業は絵を見せて鎖（2026-12-06 本人）
        const secret = !ok && x.tier === 2;
        return h('button', { type: 'button', class: `rg-card t${x.tier}${x.id === job ? ' on' : ''}${ok ? '' : ' locked'}${secret ? ' secret' : ''}`, 'data-job': x.id, onclick: () => pickJob(x) },
          // カードは胸から上の絵（服と小物で職業の違いが見える。2026-12-05 本人「丸アイコンだと全員同じ顔に見える」）
          h('span', { class: `rg-art${secret ? ' sil' : ''}`, style: `background-image:url("${a.url}")` }),
          secret ? h('span', { class: 'rg-q' }, '？') : null,
          h('span', { class: 'rg-name' }, secret ? t('new.secretName') : jobText(x, 'label', gender)),
          x.tier > 1 ? h('span', { class: `rg-mini t${x.tier}` }, t(x.tier === 2 ? 'new.tier2' : 'new.tier3')) : null,
          ok || secret ? null : chainOverlay());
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
        ? [button(t('common.back'), () => done(false), { kind: 'ghost' }), button(t('new.next'), () => { step = 2; render(); }, { kind: 'primary', autofocus: true })]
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
              h('div', { class: 'dim small' }, id === 'complete' ? t('shop.completeDesc') : t('shop.jobDesc', { n: FAME_START.friend }))),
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
