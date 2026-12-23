/**
 * 図鑑（タイトルの「図鑑」。2026-12-06 本人の案、並べ方と細かい配置は Claude に任せる）。
 * - 一覧（2026-12-08 本人で作り直し）：1 ページ目に 1 周目の 15 人（今の 10 人＋新しい 5 人、五十音順）と「2 周目へ」の札で 8 列 2 段。
 *   ▶ で 2 ページ目：2 周目から出る 4 人（黒いシルエットに「？」）と、その下に解放条件。
 *   カードの右上に、その人の出来事を見た数。全部見た人は金の縁と王冠
 * - 人を押すと：左に大きな立ち絵、真ん中に名前・「表情」・服（いつもの服／部屋着 A〜D）・プロフィール、右に出来事の一覧。
 *   「表情」を押すたびに、今の服の表情が替わる（立ち絵を押しても同じ）。服の札を押すとその服に着替える（2026-12-06 本人）。
 *   部屋着は夜にその服の姿を見るまで黒いシルエットに「？」（印は wear:<人>:<服>。専用イベントの服＝ココ・ロザリーの D も同じ）
 *   見た出来事だけ種類と題名が出て、まだの物は黒い札に「？」「？？？」（2026-12-07 本人：種類の札もネタバレになるので伏せる）
 * 出来事の表と印は core/zukan.ts、印を付けるのは app/zukan.ts
 */
import { G } from '../app/game';
import { isCastLocked } from '../app/castUnlock';
import { Sound } from '../audio/audio';
import { assetUrl } from '../assets/registry';
import { inlineUrlsIn, isLoaded, loadImages } from './loading';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { ZUKAN_ENDINGS, ZUKAN_NEW, ZUKAN_SECOND, ZUKAN_SHOWN, zukanEntries, type ZukanNew, type ZukanEntry, type ZukanKind } from '../core/zukan';
import { jobText, lineText } from '../i18n/data';
import { getLang, t } from '../i18n/i18n';
import { face, portraitUrl, zukanLooks } from './art';
import { zukanAbility } from './abilitychart';
import { button, clear, closablePanel, closeLayer, h, openLayer, toast, type Layer } from './dom';

const KIND_ORDER: readonly ZukanKind[] = ['trouble', 'pair', 'talk', 'night', 'request', 'letter', 'lover'];

const seenSet = (): Set<string> => new Set(G.meta.zukan ?? []);
const newArt = (x: ZukanNew): string => assetUrl(`ui/zukan/new_${x.id}`) ?? '';
const L = (o: { ja: string; en: string }): string => (getLang() === 'ja' ? o.ja : o.en);

/** open を渡すと、その人の画面から開く（開発者メニューの確認用。戻るで一覧へ） */
export function zukanScreen(open?: NpcId): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    let who: NpcId | null = open ?? null;
    /** まだゲームのデータが無い新しい 5 人（立ち絵と紹介だけ） */
    let whoNew: ZukanNew | null = null;
    /** 一覧のページ：0 ＝ 1 周目の 15 人、1 ＝ 2 周目から出る 4 人と解放条件（2026-12-08 本人「右ボタンで 2 ページ目」） */
    let page = 0;
    let expr = 0;
    let wear = 0;
    /** 右の列：出来事の一覧か、能力の目安か（人を替えても選んだ方のまま） */
    let tab: 'events' | 'ability' = 'ability';
    const body = h('div', { class: 'zk' });
    const titleEl = h('span', null, t('zk.title'));
    const done = () => { closeLayer(layer); resolve(); };
    const back = button(t('zk.back'), () => { Sound.se('back'); who = null; whoNew = null; render(); }, { kind: 'ghost', cls: 'zk-back' });

    const turn = (p: number) => { Sound.se('page'); page = p; render(); };
    const listView = (): HTMLElement => {
      const seen = seenSet();
      let got = 0, all = 0;
      // 1 ページ目：今の NPC（ヴィクター・アルバートを除く）と新しい 5 人を、名前の五十音順（英語はアルファベット順）
      type Row = { name: string; el: HTMLElement };
      // 初回ロック中の人（app/castUnlock.ts、2026-12-16 本人）：黒いシルエットに「？」、名前も伏せ、下に「特定の条件をクリアしたら解放」だけ。
      // 名前の順に混ぜると位置で誰か分かるので、ほかの人の後ろ（「2 周目の参加者」の札の前）にまとめる
      const lockedCards: HTMLElement[] = [];
      const rows: Row[] = ZUKAN_SHOWN.filter((n) => {
        if (!isCastLocked(n)) return true;
        lockedCards.push(h('button', { type: 'button', class: 'zk-card secret zk-locked', 'data-locked': n, onclick: () => { Sound.se('back'); toast(t('zk.lockedCond').replace('\n', ''), 'info', 2800); } },
          h('span', { class: 'zk-art blk', style: `background-image:url("${portraitUrl(n, 'normal')}")` }),
          h('span', { class: 'zk-q' }, '？'),
          h('span', { class: 'zk-cond' }, t('zk.lockedCond')),
          h('span', { class: 'zk-name' }, t('new.secretName'))));
        return false;
      }).map((n) => {
        const es = zukanEntries(n);
        const c = es.filter((e) => seen.has(e.key)).length;
        got += c; all += es.length;
        const full = es.length > 0 && c === es.length;
        return { name: NPC_BY_ID[n].short, el: h('button', { type: 'button', class: `zk-card${full ? ' full' : ''}`, 'data-npc': n, onclick: () => { Sound.se('open'); who = n; expr = 0; wear = 0; render(); } },
          h('span', { class: 'zk-art', style: `background-image:url("${portraitUrl(n, 'normal')}")` }),
          h('span', { class: 'zk-count' }, full ? '♛ ' : '', `${c}/${es.length}`),
          h('span', { class: 'zk-name' }, NPC_BY_ID[n].short)) };
      });
      for (const x of ZUKAN_NEW) {
        rows.push({ name: L(x.name), el: h('button', { type: 'button', class: 'zk-card', 'data-new': x.id, onclick: () => { Sound.se('open'); whoNew = x; render(); } },
          h('span', { class: 'zk-art', style: `background-image:url("${newArt(x)}")` }),
          h('span', { class: 'zk-count' }, '0/？'),
          h('span', { class: 'zk-name' }, L(x.name))) });
      }
      const coll = new Intl.Collator(getLang() === 'ja' ? 'ja' : 'en');
      rows.sort((a, b) => coll.compare(a.name, b.name));
      const pct = all ? Math.floor((got / all) * 100) : 0;
      const total = h('div', { class: 'zk-total' }, h('span', null, t('zk.total', { got, all })), h('span', { class: 'zk-bar' }, h('i', { style: `width:${pct}%` })), h('b', null, `${pct}%`),
        h('span', { class: 'zk-pager' },
          // 左右のページ送りは行き先の名前つきの金のボタン（2026-12-16 本人「少し目立たせて、右に 2 周目の 4 人がいると分かるように」）
          button(`◀ ${t('zk.pageFirst')}`, () => turn(0), { small: true, kind: page === 1 ? 'primary' : 'ghost', cls: 'zk-prev', disabled: page === 0 }),
          h('span', { class: 'zk-pageno' }, `${page + 1} / 2`),
          button(`${t('zk.toSecond')} ▶`, () => turn(1), { small: true, kind: page === 0 ? 'primary' : 'ghost', cls: 'zk-next', disabled: page === 1 })));
      if (page === 0) {
        // 15 人の時は 8 列 2 段の最後の 1 枠を「2 周目の参加者へ」の札にしていた（空きを作らず、右へ進む入口にもなる）。
        // 2026-12-17 ワットが入って 16 人＝8×2 ちょうど → 札は段が割り切れない時だけ出す（3 段目に 1 枚はみ出さない）。右へは上の金のボタンで進める。
        // 同日レックス・モニカで 18 人 → 9 列×2 段（style.css の .zk-grid）。列の数を変えたらここの 9 も合わせる
        // 12-08 本人「顔の並びの中で見つけにくい」→ 金の札にして、金の丸い ▶ と人数の札、ゆっくり光が走る
        const go = h('button', { type: 'button', class: 'zk-card zk-go', onclick: () => turn(1) },
          h('span', { class: 'zk-go-sil' }, ZUKAN_SECOND.map((x) => { const u = assetUrl(`ui/zukan/sil_${x.sil}`); return h('i', { style: u ? `background-image:url("${u}")` : '' }); })),
          h('span', { class: 'zk-go-arrow' }, h('i', null, '▶')),
          h('span', { class: 'zk-go-badge' }, t('zk.secondCount', { n: ZUKAN_SECOND.length })),
          h('span', { class: 'zk-name' }, t('zk.toSecond')));
        const cards = [...rows.map((r) => r.el), ...lockedCards];
        return h('div', { class: 'zk-list' }, total, h('div', { class: 'zk-grid' }, cards.length % 9 ? [...cards, go] : cards));
      }
      const second = ZUKAN_SECOND.map((x) => {
        // 優勝して解放した人（2026-12-23）：1 ページ目の人と同じカード。押すとその人の画面
        if (!isCastLocked(x.npc)) {
          const es = zukanEntries(x.npc);
          const c = es.filter((e) => seen.has(e.key)).length;
          return h('div', { class: 'zk-sec' },
            h('button', { type: 'button', class: `zk-card${es.length > 0 && c === es.length ? ' full' : ''}`, 'data-npc': x.npc, onclick: () => { Sound.se('open'); who = x.npc; expr = 0; wear = 0; render(); } },
              h('span', { class: 'zk-art', style: `background-image:url("${portraitUrl(x.npc, 'normal')}")` }),
              h('span', { class: 'zk-count' }, es.length > 0 && c === es.length ? '♛ ' : '', `${c}/${es.length}`),
              h('span', { class: 'zk-name' }, NPC_BY_ID[x.npc].short)),
            h('div', { class: 'zk-unlock', 'data-unlock': x.unlock }, h('span', { class: 'zk-unlock-h' }, t('zk.unlockedHead')), t(`zk.unlock.${x.unlock}`)));
        }
        const sil = assetUrl(`ui/zukan/sil_${x.sil}`);
        return h('div', { class: 'zk-sec' },
          h('button', { type: 'button', class: 'zk-card secret', 'data-second': x.id, onclick: () => { Sound.se('back'); toast(t(`zk.unlock.${x.unlock}`).replace('\n', ''), 'info', 2800); } },
            h('span', { class: 'zk-art sil', style: sil ? `background-image:url("${sil}")` : '' }),
            h('span', { class: 'zk-q' }, '？'),
            h('span', { class: 'zk-mini' }, t('new.tier2')),
            h('span', { class: 'zk-name' }, t('new.secretName'))),
          h('div', { class: 'zk-unlock', 'data-unlock': x.unlock }, h('span', { class: 'zk-unlock-h' }, t('zk.unlockHead')), t(`zk.unlock.${x.unlock}`)));
      });
      return h('div', { class: 'zk-list' }, total, h('div', { class: 'zk-p2head' }, t('zk.secondHead')), h('div', { class: 'zk-grid2' }, second), endingRow());
    };

    /** 隠れた結末 2 つ（見るまで「？？？」）と、そこへ続く謎の印（解いた物だけ灯る） */
    const endingRow = (): HTMLElement => h('div', { class: 'zk-ends' },
      h('span', { class: 'zk-ends-h' }, lineText(ZUKAN_ENDINGS.head)),
      ZUKAN_ENDINGS.marks.map(([id, mark]) => h('i', { class: G.meta.secrets?.includes(id) ? 'on' : '', 'data-secret': id }, mark)),
      ZUKAN_ENDINGS.rows.map(([id, name, sub]) => {
        const open = G.meta.endings.includes(id);
        return h('div', { class: `zk-end${open ? ' open' : ''}`, 'data-ending': id }, open ? [h('b', null, lineText(name)), h('small', null, lineText(sub))] : h('b', null, '？？？'));
      }));

    /** 新しい 5 人：立ち絵・名前・職業・紹介文だけ。能力とイベントはまだ記録が無いので「？」 */
    const newView = (x: ZukanNew): HTMLElement => {
      const age = x.age != null ? t('intro.age', { n: x.age }) : x.ageText ? L(x.ageText) : t('zk.ageUnknown');
      return h('div', { class: 'zk-detail zk-newp', 'data-new': x.id },
        h('div', { class: 'zk-left' }, h('div', { class: 'zk-bust' }, h('span', { class: 'zk-bust-img', style: `background-image:url("${newArt(x)}")` }))),
        h('div', { class: 'zk-prof' },
          h('div', { class: 'zk-pname' }, h('b', null, L(x.name)), h('span', { class: 'dim small' }, `${age}　${L(x.job)}`)),
          h('p', { class: 'small' }, L(x.profile))),
        h('div', { class: 'zk-right' },
          h('div', { class: 'zk-tabs' }, button(t('zk.ability'), () => {}, { small: true, kind: 'ghost', cls: 'zk-tab', disabled: true }),
            button(t('zk.events', { got: 0, all: '？' }), () => {}, { small: true, kind: 'ghost', cls: 'zk-tab', disabled: true })),
          h('div', { class: 'zk-none' }, h('b', null, '？'), h('span', { class: 'small dim' }, t('zk.noRecord')))));
    };

    const tile = (e: ZukanEntry, open: boolean): HTMLElement =>
      h('div', { class: `zk-ev k-${e.kind}${open ? ' open' : ''}`, 'data-key': e.key },
        // 種類（恋人など）も見るまで伏せる（2026-12-07 本人：札の種類だけでネタバレになる）
        h('span', { class: 'zk-kind' }, open ? t(`zk.kind.${e.kind}`) : '？'),
        h('span', { class: 'zk-ev-title' }, open ? e.title : '？？？'),
        open && e.with?.length ? h('span', { class: 'zk-with' }, e.with.map((p) => face(p, 'zk-face'))) : null);

    const detailView = (n: NpcId): HTMLElement => {
      const def = NPC_BY_ID[n];
      const seen = seenSet();
      const es = zukanEntries(n).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
      const c = es.filter((e) => seen.has(e.key)).length;
      // 右の列の切り替え（能力値／出来事）。選んでいる方は金のボタン。2026-12-07 本人「能力値をデフォルトで」→ 能力値を左・はじめに出す
      const tabBtn = (k: typeof tab, label: string) => {
        const b = button(label, () => { if (tab === k) return; Sound.se('select'); tab = k; render(); },
          { small: true, kind: tab === k ? 'primary' : 'ghost', cls: `zk-tab${tab === k ? ' on' : ''}` });
        b.dataset.tab = k;
        return b;
      };
      const tabs = h('div', { class: 'zk-tabs' }, tabBtn('ability', t('zk.ability')), tabBtn('events', t('zk.events', { got: c, all: es.length })),
        h('span', { class: 'zk-bar' }, h('i', { style: `width:${es.length ? Math.floor((c / es.length) * 100) : 0}%` })));
      const looks = zukanLooks(n);
      // 部屋着は実際に見るまで黒いシルエットに「？」（2026-12-06 本人。印 wear:<人>:<服>、会話のアップ絵かフィールドの歩く絵で見た時に付く）
      const isOpen = (i: number) => looks[i].wear === 'day' || seen.has(`wear:${n}:${looks[i].wear}`);
      if (!looks[wear]) wear = 0;
      const cur = () => looks[wear].exprs[isOpen(wear) ? expr % looks[wear].exprs.length : 0];
      const img = h('span', { class: 'zk-bust-img' });
      const q = h('span', { class: 'zk-bust-q' }, '？');
      const bust = h('button', { type: 'button', class: 'zk-bust', 'aria-label': t('zk.face') }, img, q);
      const exprBtn = button('', () => nextExpr(), { small: true, cls: 'zk-exprbtn' });
      const wearLabel = (i: number) => (looks[i].wear === 'day' ? t('zk.wearDay') : t('zk.wearNight', { p: looks[i].wear.toUpperCase() }));
      // 服の札：普段着は 1 段まるごと、部屋着は「部屋着」の見出しの下に A・B・C・D を 1 段に並べる（細い列でも字が切れない）。
      // まだ見ていない部屋着も押せて、押すと黒いシルエットを見せる（どんな服かは分からない）
      const wears = looks.map((_, i) => {
        const open = isOpen(i);
        const day = looks[i].wear === 'day';
        const b = button(day ? t('zk.wearDay') : open ? looks[i].wear.toUpperCase() : '？', () => {
          if (i === wear) { if (open) nextExpr(); else { Sound.se('back'); toast(t('zk.wearLocked'), 'info', 2600); } return; }
          Sound.se(open ? 'select' : 'back'); wear = i; expr = 0; paint();
          if (!open) toast(t('zk.wearLocked'), 'info', 2600);
        }, { small: true, kind: 'ghost', cls: `zk-wear${day ? ' day' : ''}${open ? '' : ' locked'}` });
        b.dataset.wear = looks[i].wear;
        b.setAttribute('aria-label', open ? wearLabel(i) : t('zk.wearNight', { p: '？' }));
        return b;
      });
      const wearBox = h('div', { class: 'zk-wears' }, wears[0], looks.length > 1 ? h('span', { class: 'zk-wearhead small dim' }, t('zk.wearNightHead')) : null, wears.slice(1));
      // 表情・服を替えた時に絵が抜けないよう、その人の全部の絵を先に読み始め、替える時は読み終わってから差し替える（2026-12-10 本人の指摘：後からポンポン出る）
      void loadImages(looks.flatMap((l) => l.exprs.map((e) => e.url)));
      let paintSeq = 0;
      const paint = () => {
        const c = cur();
        const open = isOpen(wear);
        const seq = ++paintSeq;
        if (isLoaded(c.url) || !img.style.backgroundImage) img.style.backgroundImage = `url("${c.url}")`;
        else void loadImages([c.url]).then(() => { if (seq === paintSeq) img.style.backgroundImage = `url("${c.url}")`; });
        bust.classList.toggle('sil', !open);
        (exprBtn as HTMLButtonElement).disabled = !open;
        exprBtn.textContent = open ? t('zk.exprBtn', { name: t(`zk.expr.${c.expr}`) }) : t('zk.exprBtn', { name: '？' });
        exprBtn.dataset.expr = open ? c.expr : '';
        // 着ている服は金のボタン（ほかは枠の薄いボタン）
        wears.forEach((b, i) => { b.classList.toggle('on', i === wear); b.classList.toggle('btn-primary', i === wear); b.classList.toggle('btn-ghost', i !== wear); });
      };
      const nextExpr = () => { if (!isOpen(wear)) { Sound.se('back'); toast(t('zk.wearLocked'), 'info', 2600); return; } expr = (expr + 1) % looks[wear].exprs.length; Sound.se('page'); paint(); };
      bust.onclick = nextExpr;
      paint();
      return h('div', { class: 'zk-detail' },
        h('div', { class: 'zk-left' }, bust),
        h('div', { class: 'zk-prof' },
          h('div', { class: 'zk-pname' }, h('b', null, def.name), h('span', { class: 'dim small' }, `${t('intro.age', { n: def.age })}　${jobText(def.id, def.job)}`)),
          h('div', { class: 'zk-cmds' }, exprBtn, wearBox),
          h('p', { class: 'small' }, def.profile)),
        h('div', { class: 'zk-right' }, tabs,
          tab === 'events'
            ? h('div', { class: 'zk-evs' }, es.map((e) => tile(e, seen.has(e.key))))
            : zukanAbility(n)));
    };

    // 開いている図鑑の中身（ページ・人）を替える時は、新しい中身の絵を読み終えてから差し替える（顔や立ち絵が後から出ないように。2026-12-10）
    let renderSeq = 0;
    const render = () => {
      const seq = ++renderSeq;
      const next = who ? detailView(who) : whoNew ? newView(whoNew) : listView();
      const apply = () => {
        if (seq !== renderSeq) return;
        clear(body);
        titleEl.textContent = who ? `${t('zk.title')}　${NPC_BY_ID[who].short}` : whoNew ? `${t('zk.title')}　${L(whoNew.name)}` : t('zk.title');
        back.style.display = who || whoNew ? '' : 'none';
        body.append(next);
        body.parentElement?.scrollTo?.(0, 0);
      };
      const need = body.isConnected ? inlineUrlsIn(next).filter((u) => !isLoaded(u)) : [];
      if (!need.length) apply();
      else void loadImages(need).then(apply);
    };
    render();
    const root = closablePanel(titleEl, body, done, { wide: true, outside: false, cls: 'zk-panel', footer: back, overlayCls: 'solid zk-overlay' });
    layer = openLayer(root, { onCancel: () => (who || whoNew ? (who = null, whoNew = null, render()) : done()), name: 'zukan' });
  });
}
