/**
 * 参加者登録（2026-12-04 本人：見た目と職業をここで選ぶ。難易度は横並び）とショップ。
 * - 1 画面目「見た目と職業」：男女の切り替え、職業の顔のカード、選んだ人の大きな立ち絵と、その職業で変わること。
 *   並び（2026-12-08 本人）：上の区画に 1 周目 3 つ（会社員・大学生・フリーター。12-17 にオタクから替えた）と 2 周目 3 つ（会社役員・有名大学の学生・廃人）を 3 列 × 2 段、
 *   下の区画に課金の 4 つを横 1 列で金の枠に入れて分ける（列数が違うのは特別枠の目印）。美容師・ニートなど hidden の職業は出さない
 * - 2 画面目「名前と難易度」
 * - 鍵：2 周目の職業は黒いシルエットに「？」で名前も伏せ、結末まで遊ぶと開く（買えない）。特別な職業は顔を見せたまま胸の高さに鎖と金の錠（12-06 本人）、ショップで手に入る
 * - ショップ：完成パック（広告なし＋特別な職業 4 つ）と、特別な職業を 1 つずつ。決済は未実装で、価格も出さない
 * 職業ごとの顔は、合格した通常の立ち絵（public/assets/ui/hero_jobs/{m,f}_{職業}）。会社員は今の主人公の絵。
 * 2 周目の 3 職業（会社役員・有名大学生・カリスマ美容師）も 12-04 に届いた。絵が無い職業は元の職業の顔で仮置きする。
 * 選んだ後のゲーム中の主人公の絵（立ち絵・顔・フィールド）は characters/hero_<性別>_<職業>/（assets/registry.ts の charFolder）。
 */
import { G } from '../app/game';
import { isCastLocked } from '../app/castUnlock';
import { CHANNEL, PRODUCTS, Purchase, SPECIAL_JOBS, castCustomOpen, devLocks, jobOpen, owns, shopOpen, type ProductId } from '../app/entitlement';
import { Sound } from '../audio/audio';
import { assetUrl } from '../assets/registry';
import { FAME_START, HERO_JOBS, PICKABLE_JOBS, jobText, type JobDef } from '../core/heroJob';
import { CAST_SIZE, DEFAULT_HERO_NAMES, NPC_BY_ID, POOL_IDS, isSecondCast, twinOf, type NpcId } from '../data/characters';
import { ZUKAN_SECOND } from '../core/zukan';
import { CONFIG, type Difficulty } from '../data/config';
import { t } from '../i18n/i18n';
import { saveMeta } from '../save/save';
import { face, portraitUrl } from './art';
import { button, clear, closeLayer, h, openLayer, panel, toast, type Layer } from './dom';

type G2 = 'm' | 'f';

/** 職業の顔の絵（無ければ元の職業 → 今の主人公）。仮置きかどうかも返す */
export function jobArt(g: G2, job: string): { url: string; stand: boolean } {
  const d = HERO_JOBS.find((x) => x.id === job);
  // 自分の絵 → 借りる先の職業の絵（オタク・廃人。2026-12-08）→ 元の職業 → 今の主人公
  for (const [id, stand] of [[job, false], [d?.art ?? '', true], [d?.base ?? '', true]] as const) {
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
/** 小さい金の錠（買っていない物の印） */
const lockMark = (): HTMLElement => {
  const sp = h('span', { class: 'rg-cast-lock', 'aria-hidden': 'true' });
  sp.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="4.5" y="10" width="15" height="11" rx="2.2" fill="currentColor"/></svg>';
  return sp;
};
const chainOverlay = (): HTMLElement => {
  const art = assetUrl('ui/hero_jobs/lock_chain');
  if (art) return h('span', { class: 'rg-chain img', style: `background-image:url("${art}")` });
  const s = h('span', { class: 'rg-chain' });
  s.innerHTML = chainCache ||= chainSvg();
  return s;
};

/** hideCast：参加者の行を出さない（開発者メニューの「メンバーを選んで はじめから」で先に選んだ時） */
export function newGameScreen(opts: { hideCast?: boolean } = {}): Promise<{ gender: G2; name: string; difficulty: Difficulty; job: string; cast?: string[] } | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    let gender: G2 = 'm';
    // はじめに選ばれている職業はフリーター（2026-12-18 本人。並びの左端と合わせる）
    let job = 'freeter';
    let step: 1 | 2 = 1;
    let difficulty: Difficulty = G.meta.settings.difficulty;
    // 参加者：おまかせ（毎回の抽選）か、自分で選んだ 11 人（2026-12-06 本人。完成パックか参加者のカスタマイズを持っている時だけ）
    // 初回ロック中の人（app/castUnlock.ts）は選んでいても外す（足りなければおまかせに戻る）
    const savedCast = (): string[] | null => { const c = G.meta.customCast?.filter((id) => POOL_IDS.includes(id as NpcId) && !isCastLocked(id)); return c && c.length === CAST_SIZE ? c : null; };
    let custom = castCustomOpen() && !!savedCast();
    const nameInput = h('input', { type: 'text', maxLength: 12, value: DEFAULT_HERO_NAMES.m, class: 'text-input' });
    const root = h('div', { class: 'overlay solid register' });
    const open = (d: JobDef) => jobOpen(d.id, d.tier, G.meta, d.afterPlay);
    const done = (ok: boolean) => {
      window.clearTimeout(hintTimer);
      closeLayer(layer);
      if (!ok) return resolve(null);
      G.meta.settings.difficulty = difficulty;
      saveMeta(G.meta);
      resolve({ gender, name: nameInput.value.trim() || DEFAULT_HERO_NAMES[gender], difficulty, job, cast: custom && castCustomOpen() ? savedCast() ?? undefined : undefined });
    };
    const pickGender = (g: G2) => {
      if (nameInput.value === DEFAULT_HERO_NAMES[gender]) nameInput.value = DEFAULT_HERO_NAMES[g];
      gender = g;
      render();
    };
    // 鍵の職業を押した時の案内は、右上のお知らせ（性別の札に重なっていた。2026-12-18 本人）ではなく、
    // 下の帯の左（戻る・次への左の空き）に出す。描き直しても消えないよう、要素は一つを使い回す
    const hint = h('div', { class: 'rg-hint', role: 'status', 'aria-live': 'polite' });
    let hintTimer = 0;
    const showHint = (text: string) => {
      hint.textContent = text;
      hint.classList.add('show');
      window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => hint.classList.remove('show'), 3200);
    };
    const pickJob = (d: JobDef) => {
      if (!open(d)) {
        Sound.se('back');
        if (d.tier === 3) void shopScreen(`job_${d.id}` as ProductId).then(render);
        else showHint(t('new.lock2'));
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
        h('div', { class: 'rg-info' }, (['m', 'f'] as const).flatMap((g) => PICKABLE_JOBS.map((x) => info(x, g)))));
      const gtab = h('div', { class: 'rg-gender' }, (['m', 'f'] as const).map((g) =>
        h('button', { type: 'button', class: `rg-g${gender === g ? ' on' : ''}`, onclick: () => pickGender(g) }, t(g === 'm' ? 'new.male' : 'new.female'))));
      const card = (x: JobDef): HTMLElement => {
        const ok = open(x);
        const a = jobArt(gender, x.id);
        // 2 周目の職業とオタクは、開くまで黒いシルエットに「？」で名前も伏せ、下に解放の条件を書く（クリアした時の楽しみ）。
        // 課金の職業は絵を見せて鎖（2026-12-06 本人）
        const secret = !ok && x.tier !== 3;
        return h('button', { type: 'button', class: `rg-card t${x.tier}${x.id === job ? ' on' : ''}${ok ? '' : ' locked'}${secret ? ' secret' : ''}`, 'data-job': x.id, onclick: () => pickJob(x) },
          // カードは胸から上の絵（服と小物で職業の違いが見える。2026-12-05 本人「丸アイコンだと全員同じ顔に見える」）
          h('span', { class: `rg-art${secret ? ' sil' : ''}`, style: `background-image:url("${a.url}")` }),
          secret ? h('span', { class: 'rg-q' }, '？') : null,
          h('span', { class: `rg-name${secret ? ' rg-cond' : ''}` }, secret ? t('new.unlockPlay') : jobText(x, 'label', gender)),
          x.tier > 1 ? h('span', { class: `rg-mini t${x.tier}` }, t(x.tier === 2 ? 'new.tier2' : 'new.tier3')) : null,
          ok || secret ? null : chainOverlay());
      };
      const grid = h('div', { class: `rg-grids${shopOpen() ? '' : ' no-special'}` },
        h('div', { class: 'rg-grid rg-main' }, PICKABLE_JOBS.filter((x) => x.tier === 1).concat(PICKABLE_JOBS.filter((x) => x.tier === 2)).map(card)),
        shopOpen() ? h('div', { class: 'rg-grid rg-special' }, PICKABLE_JOBS.filter((x) => x.tier === 3).map(card)) : null);
      return h('div', { class: 'rg-look' }, preview, h('div', { class: 'rg-side' }, gtab, grid));
    };
    const nameStep = (): HTMLElement => h('div', { class: 'rg-namestep' },
      h('div', { class: 'form-grid' },
        h('label', null, t('new.name')), nameInput,
        h('label', null, t('new.difficulty')),
        h('div', { class: 'rg-diff' }, (Object.keys(CONFIG.difficulty) as Difficulty[]).map((d) => button(t(`diff.${d}`), () => { difficulty = d; render(); }, { small: true, cls: difficulty === d ? 'selected' : '' })))),
      h('div', { class: 'note-box' }, t(`diff.${difficulty}.desc`)),
      opts.hideCast || !(shopOpen() || castCustomOpen()) ? null : castRow(),
      h('div', { class: 'note-box' }, t('new.notice')));
    /** 参加者の選び方の行。持っていない時の「自分で選ぶ」は鎖の錠を付け、押すとショップ（参加者のカスタマイズ） */
    const castRow = (): HTMLElement => {
      const open = castCustomOpen();
      const pickCustom = async () => {
        if (!open) { Sound.se('back'); await shopScreen('cast'); render(); return; }
        const got = await castPickScreen(savedCast() ?? undefined);
        if (got) { G.meta.customCast = got; saveMeta(G.meta); custom = true; }
        render();
      };
      const names = custom ? (savedCast() ?? []).map((id) => NPC_BY_ID[id as NpcId].short).join('・') : '';
      return h('div', { class: 'rg-cast' },
        h('div', { class: 'form-grid' },
          h('label', null, t('new.cast')),
          h('div', { class: 'rg-castsel' },
            button(t('new.castRandom'), () => { custom = false; render(); }, { small: true, cls: custom ? '' : 'selected' }),
            button(open ? t('new.castCustom') : [lockMark(), t('new.castCustom')], () => void pickCustom(), { small: true, cls: `${custom ? 'selected' : ''}${open ? '' : ' locked'}` }))),
        custom ? h('div', { class: 'note-box small rg-cast-names' }, t('new.castNames', { names }), ' ', button(t('new.castRedo'), () => void pickCustom(), { small: true, kind: 'ghost' })) : null);
    };
    const render = () => {
      clear(root);
      const footer = step === 1
        ? [hint, button(t('common.back'), () => done(false), { kind: 'ghost' }), button(t('new.next'), () => { step = 2; render(); }, { kind: 'primary', autofocus: true })]
        : [button(t('common.back'), () => { step = 1; render(); }, { kind: 'ghost' }), button(t('new.start'), () => done(true), { kind: 'primary', autofocus: true })];
      root.append(panel(`${t('new.title')}　${step}/2　${t(step === 1 ? 'new.stepLook' : 'new.stepName')}`, step === 1 ? lookStep() : nameStep(), { wide: true, cls: 'rg-panel', footer }));
    };
    render();
    layer = openLayer(root, { onCancel: () => (step === 2 ? (step = 1, render()) : done(false)), name: 'newgame' });
  });
}

/**
 * 参加者を選ぶ（2026-12-06 本人「最初の 11 人をカスタマイズできるように。完成パックに入れよう」）。
 * 主人公の職業選びと同じカードの並び。誰でも外せる（12-06 本人：オープニングの 3 人の固定はやめた）。
 * 2 周目から出る人は黒いシルエットに「？」で並べるだけ（まだ選べない）。11 人ちょうどで決定できる
 */
export function castPickScreen(initial?: readonly string[]): Promise<string[] | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    const pick = new Set<string>((initial ?? POOL_IDS.filter((id) => !isCastLocked(id)).slice(0, CAST_SIZE)).filter((id) => !isCastLocked(id)));
    const body = h('div', { class: 'cp' });
    const done = (ok: boolean) => { closeLayer(layer); resolve(ok ? POOL_IDS.filter((id) => pick.has(id)) : null); };
    const ok = button(t('common.ok'), () => done(true), { kind: 'primary' });
    const render = () => {
      clear(body);
      const n = pick.size;
      body.append(
        h('div', { class: 'cp-head' }, h('span', null, t('cp.lead')), h('b', { class: n === CAST_SIZE ? 'gold' : 'cp-over' }, t('cp.count', { n, max: CAST_SIZE }))),
        h('div', { class: 'rg-grid cp-grid' },
          // 2 周目の人は、解放するまで下の黒いシルエットの枠に出す
          ...POOL_IDS.filter((id) => !(isSecondCast(id) && isCastLocked(id))).map((id) => {
            // 初回ロック中の人：黒いシルエットに「？」、名前を伏せて選べない（2026-12-16 本人）
            if (isCastLocked(id)) return h('button', { type: 'button', class: 'rg-card cp-card secret locked', 'data-locked': id, onclick: () => { Sound.se('back'); toast(t('zk.lockedCond').replace('\n', ''), 'info', 2600); } },
              h('span', { class: 'rg-art sil', style: `background-image:url("${portraitUrl(id, 'normal')}")` }),
              h('span', { class: 'rg-q' }, '？'),
              h('span', { class: 'rg-name rg-cond' }, t('zk.lockedCond')));
            const on = pick.has(id);
            return h('button', { type: 'button', class: `rg-card cp-card${on ? ' on' : ' off'}`, 'data-npc': id, onclick: () => {
              // 双子は 2 人で 1 組（片方を選ぶ・外すと、もう片方も一緒に動く。2026-12-23）
              const unit = [id, ...(twinOf(id) ? [twinOf(id)!] : [])];
              if (on) for (const n of unit) pick.delete(n);
              else if (pick.size + unit.length > CAST_SIZE) { Sound.se('back'); toast(t('cp.full', { max: CAST_SIZE }), 'info', 2600); return; } else for (const n of unit) pick.add(n);
              Sound.se('select'); render();
            } },
              h('span', { class: 'rg-art', style: `background-image:url("${portraitUrl(id, 'normal')}")` }),
              on ? h('span', { class: 'cp-check', 'aria-hidden': 'true' }, '✓') : null,
              h('span', { class: 'rg-name' }, NPC_BY_ID[id].short));
          }),
          ...ZUKAN_SECOND.filter((x) => isCastLocked(x.npc)).map((x) => {
            const sil = assetUrl(`ui/zukan/sil_${x.sil}`);
            return h('button', { type: 'button', class: 'rg-card cp-card secret locked', onclick: () => { Sound.se('back'); toast(t('zk.second'), 'info', 2600); } },
              h('span', { class: 'rg-art sil', style: sil ? `background-image:url("${sil}")` : '' }),
              h('span', { class: 'rg-q' }, '？'),
              h('span', { class: 'rg-mini' }, t('new.tier2')),
              h('span', { class: 'rg-name' }, t('new.secretName')));
          })));
      (ok as HTMLButtonElement).disabled = n !== CAST_SIZE;
    };
    render();
    layer = openLayer(h('div', { class: 'overlay solid' }, panel(t('cp.title'), body, { wide: true, cls: 'rg-panel cp-panel', footer: [button(t('common.back'), () => done(false), { kind: 'ghost' }), ok] })), { onCancel: () => done(false), name: 'castpick' });
  });
}

/**
 * ショップ。並びは固定（2026-12-06 本人：完成パック → 参加者のカスタマイズ → 広告なし → 特別な職業）。
 * 決済は未実装なので、買えるようになるまでは案内だけ。focus の品は並びを変えずに光らせ、見える所まで送る
 */
export function shopScreen(focus?: ProductId): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    const done = () => { closeLayer(layer); resolve(); };
    const body = h('div', { class: 'shop' });
    const g: G2 = G.state?.hero.gender ?? 'm';
    const status = (): string => (CHANNEL === 'dev' && !devLocks() ? t('shop.dev') : Purchase.available() ? '' : t('shop.soon'));
    /** 品の左の絵：完成パックは特別な職業の顔を重ね、カスタマイズは NPC の顔、広告なしは「AD」に斜線 */
    const pic = (id: ProductId): HTMLElement => {
      if (id === 'complete') return h('div', { class: 'shop-faces' }, SPECIAL_JOBS.map((j) => h('span', { class: 'rg-face', style: `background-image:url("${jobArt(g, j).url}")` })));
      if (id === 'cast') return h('div', { class: 'shop-faces cast' }, POOL_IDS.slice(0, 4).map((n) => face(n, 'shop-npc')));
      if (id === 'noads') return h('span', { class: 'shop-noads', 'aria-hidden': 'true' }, 'AD');
      return h('span', { class: 'rg-face big', style: `background-image:url("${jobArt(g, id.slice(4)).url}")` });
    };
    const title = (id: ProductId): string => {
      if (id === 'complete' || id === 'cast' || id === 'noads') return t(`shop.${id}`);
      return t('shop.job', { job: jobText(HERO_JOBS.find((x) => x.id === id.slice(4))!, 'label', g) });
    };
    const desc = (id: ProductId): string => (id === 'complete' || id === 'cast' || id === 'noads' ? t(`shop.${id}Desc`) : t('shop.jobDesc', { n: FAME_START.friend }));
    const render = () => {
      clear(body);
      body.append(
        h('p', { class: 'text' }, t('shop.lead')),
        ...PRODUCTS.map((id) => {
          const have = owns(id) && (CHANNEL === 'product' || devLocks());
          return h('div', { class: `shop-item${id === focus ? ' focus' : ''}${id === 'complete' ? ' pack' : ''}`, 'data-product': id },
            pic(id),
            h('div', { class: 'shop-text' }, h('b', null, title(id)), h('div', { class: 'dim small' }, desc(id))),
            have ? h('span', { class: 'gold small' }, t('shop.owned'))
              : button(t('shop.buy'), async () => {
                if (await Purchase.purchase(id)) { toast(t('purchase.thanks'), 'good'); render(); } else toast(t('shop.soon'), 'info');
              }, { kind: id === 'complete' ? 'primary' : 'secondary', small: true, disabled: !Purchase.available() }));
        }),
        h('div', { class: 'gold small' }, status()),
        h('div', { class: 'note-box small' }, t('shop.note')));
      if (focus) requestAnimationFrame(() => body.querySelector('.shop-item.focus')?.scrollIntoView({ block: 'center' }));
    };
    render();
    const restore = button(t('title.restore'), async () => {
      if (await Purchase.restore()) { toast(t('purchase.restored'), 'good'); render(); } else toast(t('purchase.none'), 'info');
    });
    layer = openLayer(h('div', { class: 'overlay solid' }, panel(t('shop.title'), body, { wide: true, cls: 'shop-panel', footer: [restore, button(t('common.close'), done, { kind: 'primary' })] })), { onCancel: done, pausesClock: true, name: 'shop' });
  });
}
