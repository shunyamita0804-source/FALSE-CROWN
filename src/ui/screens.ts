/**
 * 画面（DOM）。タイトル、物語の再生、HUD、手帳、結果、終局。
 * ここは表示と入力だけを担当し、勝敗や関係の計算はしない。
 * 手帳には「プレイヤーが知っていること」だけを表示する（NPC の内部値や未発見の情報は出さない）。
 */
import { leakActive } from '../core/leakNight';
import { setActLabel } from './actlabel';
import { reflScene, setRefl } from './btnrefl';
import { ESC_ITEM_ORDER, escItemArt, escItemName } from '../story/escape';
import { assetUrl } from '../assets/registry';
import { setPowerSaver } from '../display/viewport';
import { announceUnlocks, bothMeters } from './friendui';
import { PRIO_INSIDE, usesTiePriority } from '../core/day1proto';
import { CORE01, EVIDENCE, LETTERS } from '../story/hiddendata';
import { isPrivateRoom, knockable, roomTitle } from '../world/rooms';
import { knockWhoAt } from '../core/wcKnock';
import { CHANNEL, fullUnlocked, Purchase, shopOpen } from '../app/entitlement';
import { shownLangs, STORE_LINKS } from '../config/storeRelease';
import { shopScreen } from './register';
import { zukanScreen } from './zukan';
import { medalIssued } from '../core/rescue';
import { ENDINGS, freezeSave, G, phaseName, type RankingView, type StoryLine } from '../app/game';
import { BGM, BGM_CREDITS, Sound } from '../audio/audio';
import { clockMinutes, fmtClock, nextSchedule, skipTargets } from '../core/clock';
import { activeDeals, nameOf, shortName } from '../core/state';
import { isFinalDay } from '../core/tournament';
import { dueText, requestLabel, requests } from '../core/bonds';
import { noticeButton, updateNoticeBadge } from './notices';
import { boardTexts } from '../core/rescue';
import { dayResults } from '../core/selfrecord';
import { isRankingLine, logByDay, logRows, logText } from '../core/logview';
import { renderFloorPlan, resetFloorPlan } from './floorplan';
import type { GameState } from '../core/types';
import { heroMarks, NPC_BY_ID, NPC_IDS, twinOf, type CharId, type NpcId } from '../data/characters';
import { scheduleFor } from '../data/config';
import { mainOf, prisonOf } from '../core/lineup';
import guideJson from '../data/match_guide.json';
import { getLang, LANGS, setLang, t, type Lang } from '../i18n/i18n';
import { jobText } from '../i18n/data';
import { CATALOG, isImplemented, MATCHES } from '../matches/registry';
import { TIEBREAK } from '../matches/tiebreak';
import { hasGuide, reviewVoiced, tutorialScreen } from './tutorial';
import { sceneFor } from './scene';
import { VOICED } from './voiceguides';
import { announce } from '../audio/announce';
import { hostClip } from '../audio/hostVoice';
import { describeDeal } from '../npc/negotiation';
import { askRedo, canRedoNow, savedRedo } from '../app/recover';
import { deleteSave, exportSave, hasSave, importSave, saveMeta, wipeAllData } from '../save/save';
import { ROOMS } from '../world/maps';
import { setScreenOverride } from './worldscreen';
import { fillVersionState, setOnTitle } from './updatePill';
import { ceremonyScreen } from './ceremony';
import { openRelationDetail, renderRelations } from './relations';
import { renderSelfRecord } from './abilitychart';
import { renderItems } from './items';
import { nbIcon, type NbIcon } from './nbicons';
import { hudMatchSub } from './hudsub';
import './notebook.css';
import { hasOddNotes, renderOddTab } from './backgames';
import { isLegacyLayout } from '../story/backgames';
import { answersPerson, answersPick, noteTurn, opensTalk } from '../audio/turn';
import { lineClip, noteSource, playFit, playVoice, resetVoiceHistory, setVoiceHero, sourceOf, voiceSource, voiceClip } from '../audio/voice';
import { hkTier } from '../npc/hitokotoTier';
import { fixCalls, heroHonor } from '../npc/lineCtx';
import { twinAlt } from '../npc/heroAlt';
import { readMs } from './voicetut';
import { partsVoice, type PartsVoice } from './voiceParts';
import { introLine } from '../core/introduction';
import openingJson from '../data/opening.json';
import { arrivalName } from '../app/arrival';
import { cheerColumn, cheerUpdate } from './cheer';

/** 参加者以外の話し手（オープニングの脇役など。data/opening.json の extras）。voiceOnly の人は絵を出さない */
const EXTRAS = (openingJson as { extras: Record<string, { name: string; en: string; voiceOnly?: boolean }> }).extras;
import { loadImage } from './loading';
import { bgUrl, day12, day12Url, emblem, emblemUrl, face, fieldArt, fxBanner, icon, logoUrl, portraitUrl, rankMark, setBust, setHeroGender } from './art';
import { alertDialog, anyModal, append, button, choose, clear, closablePanel, closeLayer, closeX, confirmDialog, h, openLayer, panel, toast, type Child, type Layer, setRichText, setText } from './dom';
import { oneLineParts } from './lineSeq';
import { isStoryEnding } from '../core/ending';
import { storyEnding } from './ending';
import { lieTag } from './lietag';

const GUIDE = Object.fromEntries((guideJson as { id: string; goal: string; practice: string; attention: string }[]).map((g) => [g.id.toLowerCase(), g]));

/** 音量を変えた時に試し聞きするキャラクター（音源が無ければ無音） */
const VOICE_SAMPLE = 'npc_02_kanzaki';

export const pieces = (n: number): HTMLElement => h('span', { class: 'piece' }, String(n));

// ---------------- タイトル ----------------

export type TitleChoice = 'new' | 'continue' | 'dev';

/**
 * 友達に遊んでもらう間のすっきりしたタイトル（2026-11-30 本人の指示）。
 * true：中央は「はじめから／つづきから」だけ、左上の歯車で設定（言語＋クレジット）、
 *       開発者メニューはロゴの長押しで開く（遊び方・完全版について・購入の復元はタイトルから外すだけで機能は残す）。
 * false にすると元の 9 ボタンのタイトルに戻る。
 */
export const FRIEND_TITLE = true;

/**
 * 公開版のタイトルを「現在メンテナンス中」にして、つづきから・はじめからを押せなくする（2026-12-09 本人：開発はまだ 3 割ほど。
 * 友達が先まで遊びすぎないように）。試遊は歯車 → 開発用 → 開発者メニューのいちばん下の「はじめから」。
 * 確認の台本（Playwright）はいつもどおり押せる。false で元に戻る
 */
export const MAINTENANCE = false; // 2026-12-11 夜 本人「タイトルのメンテナンスを解除して遊べるようにして」

export function titleScreen(): Promise<TitleChoice> {
  Sound.bgm('title');
  return new Promise((resolve) => {
    let layer: Layer;
    const done = (c: TitleChoice) => {
      setOnTitle(false);
      closeLayer(layer);
      resolve(c);
    };
    setOnTitle(true);
    const logo = logoUrl();
    const root = h('div', { class: `title-screen${logo ? ' has-logo' : ''}${FRIEND_TITLE ? ' title-simple' : ''}` });
    // 開発者メニューの隠し入口：ロゴ（王冠と題字）を 1.5 秒ほど長押し
    const hiddenDev = (el: HTMLElement): HTMLElement => {
      if (!FRIEND_TITLE || CHANNEL !== 'dev') return el;
      let timer = 0;
      const stop = () => { window.clearTimeout(timer); timer = 0; };
      el.addEventListener('pointerdown', () => { stop(); timer = window.setTimeout(() => { timer = 0; Sound.se('confirm'); done('dev'); }, 1500); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel'] as const) el.addEventListener(ev, stop);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.classList.add('title-hold');
      return el;
    };
    // 開発版ではタイトルに開発者メニューのボタンを出す（2026-12-01 本人「タイトルに開発メニューを入れて」。製品版には出ない）
    const devButton = CHANNEL === 'dev';
    const verState = h('span', { class: 'title-ver-state' });
    const render = () => {
      clear(root);
      const saved = hasSave();
      const maint = MAINTENANCE && !navigator.webdriver;
      const redo = saved && !maint ? savedRedo() : null;
      const startButtons = maint ? [
        h('div', { class: 'title-maint' }, h('div', { class: 'title-maint-head' }, t('title.maint')), h('div', { class: 'title-maint-sub' }, t('title.maintSub'))),
      ] : [
        saved ? button(t('title.continue'), () => done('continue'), { kind: 'primary', autofocus: true }) : null,
        button(t('title.new'), async () => {
          if (saved && !(await confirmDialog(t('title.newConfirmTitle'), t('title.newConfirm'), { ok: t('title.new'), cancel: t('common.cancel'), danger: true }))) return;
          done('new');
        }, { kind: saved ? 'secondary' : 'primary', autofocus: !saved }),
      ];
      root.append(
        ...(logo
          ? [hiddenDev(h('img', { class: 'title-logo-img', src: logo, alt: 'FALSE CROWN', draggable: false }))]
          : [hiddenDev(h('img', { class: 'title-emblem', src: emblemUrl(), alt: '', draggable: false })), h('div', { class: 'title-logo' }, 'FALSE CROWN')]),
        h('div', { class: 'title-sub' }, t('title.sub')),
        FRIEND_TITLE
          // 2026-12-06 本人：つづきからの下に図鑑、はじめからの下にショップ。開発者メニューは歯車の設定の中（発売時に消す）
          ? h('div', { class: 'title-menu-wrap' }, h('div', { class: 'title-menu' }, startButtons),
            h('div', { class: 'title-dev-row' }, button(t('title.zukan'), () => void zukanScreen(), { kind: 'ghost', cls: 'title-zukan' }), shopOpen() ? button(t('title.shop'), () => void shopScreen(), { kind: 'ghost', cls: 'title-shop' }) : null),
            // 進めなくなった時の逃げ道（app/recover.ts）。戻れる場面がある時だけ
            redo ? button(t('rec.redo'), () => void askRedo(redo), { kind: 'ghost', small: true, cls: 'title-redo' }) : null,
            // 確認の台本（Playwright）だけは、今までどおりタイトルの開発者メニューから入る（人には見えない）
            devButton && navigator.webdriver ? button(t('title.dev'), () => done('dev'), { kind: 'ghost', cls: 'title-dev-auto' }) : null)
          : h('div', { class: 'title-menu' }, [
          ...startButtons,
          button(t('title.settings'), () => void settingsScreen().then(render)),
          button(t('title.howto'), () => void howtoScreen()),
          button(t('title.credits'), () => void creditsScreen()),
          button(t('title.shop'), () => void shopScreen()),
          button(t('title.restore'), async () => {
            const ok = await Purchase.restore();
            toast(t(ok ? 'purchase.restored' : fullUnlocked() ? 'purchase.devUnlocked' : 'purchase.none'), ok ? 'good' : 'info', 4200);
          }),
          button(`${t('title.language')}：${LANGS.find((l) => l.id === getLang())?.name}`, () => {
            const i = LANGS.findIndex((l) => l.id === getLang());
            void applyLang(LANGS[(i + 1) % LANGS.length].id).then(render);
          }),
          devButton ? button(t('title.dev'), () => done('dev'), { kind: 'ghost' }) : null,
        ]),
        ...(FRIEND_TITLE ? [h('button', { class: 'title-gear', type: 'button', 'aria-label': t('title.settings'), title: t('title.settings'), onclick: () => { Sound.se('open'); void titleSettingsScreen().then((r) => (r === 'dev' ? done('dev') : render())); } }, icon('settings') ?? '⚙')] : []),
        h('div', { class: 'title-foot' }, `${t(CHANNEL === 'dev' ? 'title.devBuild' : 'title.productBuild')}　v${__APP_VERSION__}`, verState),
      );
      fillVersionState(verState);
    };
    render();
    layer = openLayer(root, { name: 'title' });
    noticeWiped();
    noticeGaveUp();
    // 開発者メニューの「セーブだけ消す」で読み込み直した時は、開発者メニューへそのまま戻る（devmenu.ts）
    if (CHANNEL === 'dev') { let back = false; try { back = sessionStorage.getItem('fc_dev_reopen') === '1'; sessionStorage.removeItem('fc_dev_reopen'); } catch { /* 無ければふつうのタイトル */ } if (back) done('dev'); }
  });
}

async function applyLang(l: Lang): Promise<void> {
  // 英語の文章は選んだ時に読み込む。電波が無くて読めない時は、今の言語のまま知らせる
  try { await setLang(l); } catch { toast(t('title.langFail')); return; }
  G.meta.settings.lang = l;
  saveMeta(G.meta);
}

// 参加者登録とショップは ui/register.ts（2026-12-04 本人：見た目と職業をここで選ぶ）
export { newGameScreen, shopScreen } from './register';

// ---------------- 物語・台詞 ----------------

/** 声の付いた台詞：声が終わってから自動で次へ進むまでの間（ミリ秒） */
const STORY_AFTER_VOICE_MS = 900;

function speakerName(s: GameState | null, sp: string): string {
  if (sp === 'narrator') return '';
  if (sp === 'host_observer' || sp === 'host') return t('name.host');
  if (sp === 'hero') return s?.hero.name ?? '';
  if (sp in NPC_BY_ID) return arrivalName(sp as NpcId) ?? NPC_BY_ID[sp as NpcId].name;
  if (EXTRAS[sp]) return getLang() === 'ja' ? EXTRAS[sp].name : EXTRAS[sp].en;
  return sp;
}

/**
 * 台詞を順に表示する。スキップは演出だけを飛ばす（フラグや結果には影響しない）。
 * 声の付いた台詞（line.voice）の決まり（2026-11-30 本人の指摘「タップしても声が流れ続けて止まる」。自己紹介と同じ）：
 * - 声はその台詞を出した時に鳴らし始め、次の台詞・スキップ・閉じる時に必ず止める（次の画面へ声を持ち越さない）。
 * - 声の途中でタップすると、声を止めて次へ進む。
 * - タップしなければ、声が終わって少し置いてから自動で次へ進む（鳴らせない時は字幕を読む長さだけ待つ）。
 */
/**
 * 一枚絵（イベント CG）を、会話の窓や選択肢の後ろに出し続ける（2026-12-02 個室の夜の一枚絵）。
 * 返す関数を呼ぶと消える。会話の窓は playStory の opts.cg で、立ち絵を出さずに重ねる。
 */
/** over＝絵の上（会話の窓の後ろ）に重ねて出しておく物 */
export function showCg(url: string, over?: HTMLElement): () => void {
  const el = h('div', { class: 'overlay solid story-bg cg-back', style: `background-image:url("${url}")` }, over ?? null);
  const layer = openLayer(el, { modal: false, name: 'cg' });
  return () => closeLayer(layer);
}

/** オブザーバーが話している間、姿を映す館内のスクリーン（ゲームホールの壇の後ろ、生活棟リビングの壁） */
const OBSERVER_SCREENS = ['main_arena', 'dining'];

/** 台詞の場面で、その人が最後に言った文（続けて会話の画面を開く時、枠に残す。ui/talk.ts） */
export const storyTail = new Map<string, { text: string; expr?: string; at: number }>();

export function playStory(lines: StoryLine[], opts: { bg?: string; expr?: string; cg?: boolean; noBust?: boolean; keepBust?: boolean | string; onSkip?: () => void; plainHk?: boolean; over?: boolean } = {}): Promise<void> {
  if (!lines.length) return Promise.resolve();
  // 名前の埋め忘れの最後の受け皿（2026-12-29 本人の写真：「{you}さんのせいですよ」がそのまま出ていた）
  lines = lines.map((l) => (/\{(?:player|you)\}/.test(l.text) ? { ...l, text: heroMarks(l.text, G.state?.hero.name ?? '') } : l));
  // 文に入った「〇〇さん」を、話す人の呼び方（双子どうしの「お姉様」・マレーネとモニカの「ちゃん」「くん」）に直して出す
  if (getLang() === 'ja') lines = lines.map((l) => {
    const src = sourceOf(l.text), hero = heroHonor(l.speaker, l.text, src);
    const all = fixCalls(l.speaker, twinOf(l.speaker) ? twinAlt(hero) : hero);
    // 録音がある文は、声と字幕がずれるので、声に入らない主人公の名前だけを直す
    const text = all !== hero && !twinOf(l.speaker) && lineClip(l.speaker, src ?? l.text) ? hero : all;
    if (text === l.text) return l;
    if (src) noteSource(text, src);
    return { ...l, text };
  });
  return new Promise((resolve) => {
    let layer: Layer;
    let i = 0;
    let closed = false;
    let timer = 0;
    let voiced = false;
    const s = G.state;
    // 人物の絵は会話の画面と同じ左（2026-12-06 本人がカードで決定「全部左にそろえる」。前は台詞の場面だけ右で、会話から話題に入ると絵が左右に飛んだ）
    const portrait = h('div', { class: 'bust dlg-portrait left' });
    // 下の画面（会話の画面・集合の声かけなど）に人物の絵が出ている時は、この台詞の間それを隠し、同じ側に出す。
    // 会話の画面から雑談の話題に入ると、左に会話の画面の絵・右に台詞の絵と、同じ人が 2 枚並んでいた（2026-12-06 本人の実機）
    const under = [...document.querySelectorAll<HTMLElement>('.layer .bust.dlg-portrait')].filter((p) => !p.classList.contains('under-story') && p.style.display !== 'none' && p.offsetParent !== null);
    if (under.length && under.every((p) => p.classList.contains('right'))) portrait.classList.replace('left', 'right');
    for (const p of under) p.classList.add('under-story');
    const name = h('div', { class: 'dlg-name' });
    const text = h('div', { class: 'dlg-text' });
    /** いまの台詞の声（文ごとに分けて出す台詞と合わせる。ui/voiceParts.ts） */
    let pv: PartsVoice | null = null;
    const hush = () => {
      clearTimeout(timer);
      pv?.end();
      pv = null;
      if (voiced) Sound.stopVoice();
      voiced = false;
    };
    // オブザーバーは謎の人物で、参加者は直接会えない。ゲームホールにいる時は、話している間ホールの大型スクリーンに映す（2026-12-03 本人）
    // 生活棟のリビングの壁のスクリーンにも映す（初めて生活棟に入った時の館内の案内。app/wingTour.ts）
    // 中継の部屋の背景（建物_1204_2。王冠の紋とモニターの部屋）
    const observerBg = () => { const u = bgUrl('observer_feed_bg'); return u ? `background:#05080f url("${u}") center 35% / cover no-repeat` : undefined; };
    const onAir = (on: boolean) => {
      const room = G.viewRoom ?? G.state?.actors.hero?.pos.room;
      for (const r of OBSERVER_SCREENS) {
        if (!on || !G.fieldVisible || room !== r) { setScreenOverride(r, null); continue; }
        setScreenOverride(r, () => ({ key: 'observer', build: () => h('div', { class: 'ws-observer', style: observerBg() }, h('img', { src: portraitUrl('host_observer'), alt: '' }), h('i', { class: 'ws-scan' })) }));
      }
    };
    const done = () => {
      if (closed) return;
      closed = true;
      // 最後の台詞を読み終えた時を、その人の番の終わりにする（続けて別の会話の返事が来る時のため）
      const lastLine = lines[Math.min(i, lines.length - 1)];
      if (lastLine) noteTurn(lastLine.speaker);
      if (s) for (const l of lines) if (l.speaker in NPC_BY_ID) storyTail.set(l.speaker, { text: l.text, expr: l.expr, at: s.simTime });
      onAir(false);
      hush();
      for (const p of under) p.classList.remove('under-story');
      closeLayer(layer);
      resolve();
    };
    /** この場面で直前に話した人（地の文は数えない）。まだ誰も話していなければ null */
    let prevWho: string | null = null;
    let reply = false;
    let opening = false;
    /** 主人公が選んだ事の続きの場面。長い地の文をゆっくり読んだ後でも、切り出し（あのさ・聞いてほしいことが）の声にしない */
    const afterPick = answersPick();
    /** ほかの NPC もいる場面か（いれば、主人公に向けた言い方「相棒」「お前にだけ」の声は使わない） */
    const crowd = new Set(lines.map((l) => l.speaker).filter((x) => x in NPC_BY_ID)).size > 1;
    if (s) setVoiceHero(s.hero.gender);
    /**
     * 声の無い台詞（小さな出来事。フルボイスの範囲外は録音があっても鳴らさない：audio/voiceScope.ts）の頭に、一言集の短い声を鳴らす（2026-12-11 本人）。
     * 台詞の文に合う声だけ（2026-12-24 本人「ボイスの一言とセリフの感じが合わない箇所を適切なものに」。選び方は audio/hkFit.ts）。
     * plainHk：競技の卓の会話や、いま起きた事への一言（合コンの結果・鉢合わせ・扉のノックなど。間が空いても話し始めではない）は、
     * 切り出し（ねえ・ここだけの話・聞いてほしいことが）の声を使わない。鳴らしたら true
     */
    const hitokoto = (l0: StoryLine): boolean => {
      if (!s || !(l0.speaker in NPC_BY_ID)) return false;
      const who = l0.speaker as NpcId;
      return !!playFit(who, { text: l0.text, expr: l0.expr ?? opts.expr, first: opening && !opts.plainHk, reply, toHero: !crowd, tier: hkTier(s, who) });
    };
    const speak = (l0: StoryLine) => {
      // 台詞ごとの声（イベント）。無ければ、表情に合わせた短い声を頭に鳴らすだけ（自動では進めない）
      const own = l0.voice ? null : l0.speaker in NPC_BY_ID ? lineClip(l0.speaker, voiceSource(l0.text) ?? l0.text) : l0.speaker === 'host_observer' ? hostClip(l0.text) : null;
      const l = own ? { ...l0, voice: own } : l0;
      if (!l.voice) {
        if (hitokoto(l0)) voiced = true;
        return;
      }
      const mine = i;
      const hold = (ms: number) => { timer = window.setTimeout(() => { if (!closed && i === mine) next(true); }, ms); };
      let started = false;
      voiced = true;
      // 見張り：読み込みが遅い、端末の音が途中で止まった時も、台詞のまま止まらないようにする
      hold(readMs(l.text) + 5000);
      pv = partsVoice(l.voice, { parts: () => parts, index: () => pi, show: showPart }, {
        onStart: (sec) => { started = true; clearTimeout(timer); hold(sec * 1000 + STORY_AFTER_VOICE_MS + 1500); },
        onEnd: () => {
          if (closed || i !== mine) return;
          voiced = false;
          clearTimeout(timer);
          hold(started ? STORY_AFTER_VOICE_MS : readMs(l.text));
        },
      });
      pv.start();
    };
    // 台詞に出てくるアップ絵を先に全部読み始める（話し手が替わった時に絵が後から出ないように）
    if (!opts.cg && !opts.noBust) for (const l of lines) if (l.speaker !== 'narrator' && (l.speaker === 'hero' || l.speaker === 'host_observer' || l.speaker in NPC_BY_ID)) void loadImage(portraitUrl(l.speaker, l.expr ?? opts.expr ?? 'normal'));
    const show = () => {
      hush();
      const l = lines[i];
      const who = speakerName(s, l.speaker);
      const hasPortrait = !opts.cg && !opts.noBust && l.speaker !== 'narrator' && (l.speaker === 'host_observer' || l.speaker === 'hero' || l.speaker in NPC_BY_ID || (!!EXTRAS[l.speaker] && !EXTRAS[l.speaker].voiceOnly));
      // keepBust：絵の無い話し手（番組スタッフの問いなど）の間も、前の人の絵を出したままにする（脱落者インタビュー。2026-12-11 本人「アップ絵も出す」）
      // 文字列なら、最初からその人の絵を出しておく（話し始める前の地の文・問いの間も）
      if (typeof opts.keepBust === 'string' && !portrait.dataset.who) setBust(portrait, opts.keepBust, 'normal');
      const keep = !hasPortrait && !!opts.keepBust && !!portrait.dataset.who;
      portrait.style.display = hasPortrait || keep ? '' : 'none';
      // オブザーバーの胸像は、画面越しの姿に見せる（走査線と青い光）
      portrait.classList.toggle('feed', l.speaker === 'host_observer');
      onAir(l.speaker === 'host_observer');
      if (hasPortrait) setBust(portrait, l.speaker, l.expr ?? opts.expr ?? 'normal');
      name.style.display = who ? '' : 'none';
      name.textContent = who;
      text.className = `dlg-text${l.speaker === 'narrator' ? ' narration' : ''}${l.letter ? ' letter' : ''}`;
      if (l.letter) {
        // 手紙：宛名は左上、本文はまん中、差出人は右下（2026-12-18 本人）
        const f = l.letter.from;
        clear(text);
        const body = h('div', { class: 'letter-body' });
        setRichText(body, l.text);
        text.append(
          h('div', { class: 'letter-to' }, l.letter.to),
          body,
          h('div', { class: 'letter-from' }, f.ruby ? h('ruby', null, f.name, h('rt', null, f.ruby)) : f.name, f.rest ? ` ${f.rest}` : ''));
      } else setRichText(text, l.text);
      // 1 行に収まらない台詞は、文の区切りで分けて押すたびに次の文へ（2026-12-19 本人「2行出てるの嫌です」）。声も押した文の所から鳴らし直す（2026-12-22 本人）
      parts = [l.text];
      pi = 0;
      if (!l.letter) {
        const mine = i;
        requestAnimationFrame(() => { if (!closed && i === mine && pi === 0) parts = oneLineParts(l.text, text, setRichText); });
      }
      // 返事か・話し始めかは、この台詞を出す前の番で決める。同じ場面の中では時間で数えない（ゆっくり読むと、返事が話し始めに化けていた）
      reply = prevWho ? prevWho !== l.speaker : answersPerson(l.speaker);
      opening = !prevWho && !afterPick && opensTalk();
      speak(l);
      if (l.speaker !== 'narrator') prevWho = l.speaker;
      noteTurn(l.speaker);
    };
    let parts: string[] = [];
    let pi = 0;
    const showPart = (k: number) => { pi = k; setRichText(text, parts[pi]); };
    const next = (auto = false) => {
      if (closed) return;
      if (!auto) Sound.se('click');
      if (pi < parts.length - 1) {
        showPart(pi + 1);
        // 押して進めた時は、前の文の声を止める。声のある台詞は、その文の声から鳴らす（2026-12-22 本人「ボイスはそのまま喋る。違和感」）
        if (!auto && voiced) { if (pv) pv.jump(); else hush(); }
        // 声が終わって自動で進む時は、残りの文も読める間を置いてから進む
        if (auto) { clearTimeout(timer); const mine = i; timer = window.setTimeout(() => { if (!closed && i === mine) next(true); }, readMs(parts[pi])); }
        return;
      }
      i += 1;
      if (i >= lines.length) done();
      else show();
    };
    const box = h('div', { class: 'dlg-box', 'data-focus': '', tabIndex: 0 }, name, text, h('div', { class: 'dlg-next' }, '▼'));
    const bg = opts.bg ? bgUrl(opts.bg) : null;
    // 台詞送りは画面のどこを押してもよい（2026-12-06 本人の実機「会話のウィンドウを押すしかなく左手で押さないといけないのがストレス」）。
    // スキップのボタンだけは送りに数えない
    const el = h('div', { class: `overlay ${bg ? 'solid story-bg' : G.fieldVisible || opts.cg || opts.over ? 'clear' : 'solid'}${opts.cg ? ' on-cg' : ''} dlg-screen tap-next`, style: bg ? `background-image:url("${bg}")` : '', onclick: (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.dlg-skip')) next(); } }, portrait, box, lines.length > 1 || opts.onSkip ? h('div', { class: 'dlg-skip' }, button(t('common.skip'), () => { opts.onSkip?.(); done(); }, { small: true, kind: 'ghost' })) : null);
    show();
    layer = openLayer(el, { pausesClock: true, name: 'story', onCancel: () => next(), onKey: (k) => (k === 'a' ? (next(), true) : false) });
  });
}

export function showInspect(text: string): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    const done = () => {
      closeLayer(layer);
      resolve();
    };
    // 調べた時・食事の結果などの文も、1 つの箱に 1 行ずつ。押すと次の行（2026-12-21 通しの確認：「〜には断られた。」と「一人で食事をとった。〜」が上下 2 行で出ていた）
    const textEl = h('div', { class: 'dlg-text narration' }, text);
    const box = h('div', { class: 'dlg-box' }, textEl, h('div', { class: 'dlg-next' }, '▼'));
    let parts = [text];
    let pi = 0;
    const next = () => {
      Sound.se('click');
      if (pi + 1 < parts.length) { pi++; textEl.textContent = parts[pi]; return; }
      done();
    };
    layer = openLayer(h('div', { class: 'overlay clear dlg-screen tap-next', onclick: next }, box), { pausesClock: !G.hall && !G.strategy, name: 'inspect', onCancel: done, onKey: (k) => (k === 'a' ? (next(), true) : false) });
    requestAnimationFrame(() => { parts = oneLineParts(text, textEl); pi = 0; });
  });
}

// ---------------- HUD ----------------

let hudLayer: Layer | null = null;
let hudEls: { day: HTMLElement; phase: HTMLElement; timer: HTMLElement; room: HTMLElement; pieces: HTMLElement; prompt: HTMLElement; log: HTMLElement; skip: HTMLElement; act: HTMLElement; cheer: HTMLElement } | null = null;
let lastTick = -1;
/** 競技の会場の時間に、上の帯の 2 つ目の欄（次の予定）に入れる競技の時計（ui/hall.ts。null で元へ） */
let hudMatchEl: HTMLElement | null = null;

/**
 * 競技中は、上の帯の「次の予定」の欄を競技の時計（段階と残り時間）に差し替える（2026-12-03 本人：上のコマンドで画面が見えない）。
 * 帯を 2 段に重ねず、画面の上は 1 本の帯だけにする。
 */
export function hudMatch(el: HTMLElement | null): void {
  hudMatchEl = el;
  const cell = hudEls?.phase.parentElement;
  if (!cell) return;
  cell.querySelector(':scope > .hud-match')?.remove();
  hudEls!.phase.style.display = el ? 'none' : '';
  cell.classList.toggle('has-match', !!el);
  if (el) cell.append(el);
  if (!el) hudMatchSub(cell.parentElement, null);
}

export function hudShow(v: boolean): void {
  if (!v) {
    if (hudLayer) closeLayer(hudLayer);
    hudLayer = null;
    hudEls = null;
    return;
  }
  if (hudLayer) return;
  const day = h('span', { class: 'hud-day' });
  const phase = h('span', { class: 'hud-phase' });
  const timer = h('span', { class: 'hud-timer' });
  const room = h('span', { class: 'hud-room' });
  // メダルは時計と区切って、独立した札にする（2026-12-06 本人：メダルは優勝を助ける大事な物なのに存在感が無い）
  const pc = h('span', { class: 'piece' });
  const pcBox = h('span', { class: 'hud-pieces', role: 'img' }, pc);
  lastPieces = null;
  const prompt = h('div', { class: 'prompt', style: 'display:none' });
  const logBox = h('div', { class: 'hud-log' });
  const skip = button(h('span', { class: 'hud-skip-l' }, t('hud.skipBtn')), async () => {
    // 行き先を大きな区切りから選ぶ（夕食まで・入浴まで・部屋着の時間まで・消灯まで など。core/clock.ts の skipTargets）
    const s = G.state;
    // 出来事が始まりかけ（人を集めている途中など）の間は開かない。開くと、選んでいる間に出来事の場面が上に重なる（2026-12-21 奈落棟の点呼）
    if (G.eventBusy() || anyModal()) return;
    const list = s ? skipTargets(s) : [];
    if (list.length <= 1) {
      if (await confirmDialog(t('hud.skipTitle'), t('hud.skipText'), { ok: t('hud.skipOk'), cancel: t('common.cancel') })) G.skipFree();
      return;
    }
    const pick = await choose<number | null>(t('hud.skipTitle'), t('hud.skipPick'), [
      ...list.map((x, i) => ({ label: t('hud.skipUntil', { time: fmtClock(x.at), what: t(`sched.${x.key}`) }), value: x.end ? -1 : x.at, kind: i === 0 ? 'primary' as const : 'secondary' as const })),
      { label: t('common.cancel'), value: null, kind: 'secondary' as const },
    ], { cancel: null, cls: 'skip-dlg' });
    if (pick === null || G.state !== s || G.eventBusy()) return;
    if (pick === -1) G.skipFree();
    else G.skipTo(pick);
  }, { small: true, kind: 'ghost', cls: 'hud-skip' });
  skip.setAttribute('aria-label', t('hud.skip'));
  // 移動は画面左下の固定式アナログスティック（倒した方向へ歩く。中央の小さな範囲は反応しない）
  const pad = h('div', { class: 'touch-stick', 'data-stick': '1', 'aria-label': t('hud.stick') }, h('div', { class: 'stick-base' }, h('div', { class: 'stick-knob' })));
  const actBtn = h('button', { type: 'button', 'data-key': 'a' }, h('span', { class: 'act-label' }, ''));
  const act = h('div', { class: 'touch-act' }, actBtn);
  // 奈落マッチ速報の応援の列（リビングで速報が映っている間だけ。ui/cheer.ts）
  const cheer = cheerColumn();
  const el = h('div', null,
    h('div', { class: 'hud' },
      h('div', { class: 'hud-band' },
        h('div', { class: 'hud-cell' }, day, icon('timer'), timer, pcBox),
        h('div', { class: 'hud-cell' }, phase),
        h('div', { class: 'hud-cell' }, icon('map'), room),
        h('div', { class: 'hud-cell fill hud-menu' }, skip, noticeButton(), button([icon('notebook'), t('hud.menu')], () => G.openMenu(), { small: true, cls: 'hud-book' })),
      ),
    ),
    logBox, prompt, pad, act, cheer,
  );
  hudLayer = openLayer(el, { modal: false, name: 'hud' });
  hudEls = { day, phase, timer, room, pieces: pc, prompt, log: logBox, skip, act: actBtn, cheer };
  if (hudMatchEl) hudMatch(hudMatchEl);
  hudUpdate();
}

/** 上の帯のピースの数。増えた・減った時は、数を一度弾ませて、横に +2 / −1 を少しだけ浮かべる（一度きりの動き） */
let lastPieces: number | null = null;
function hudPieces(el: HTMLElement, n: number): void {
  const box = el.parentElement;
  const label = t('status.pieces') + ' ' + n;
  if (box && box.getAttribute('aria-label') !== label) box.setAttribute('aria-label', label);
  if (lastPieces === n && el.textContent === String(n)) return;
  const prev = lastPieces;
  lastPieces = n;
  el.textContent = String(n);
  if (prev === null || !box || prev === n) return;
  const d = n - prev;
  box.classList.remove('up', 'down');
  void box.offsetWidth;
  box.classList.add(d > 0 ? 'up' : 'down');
  box.querySelector(':scope > .hud-pieces-d')?.remove();
  const tag = h('span', { class: 'hud-pieces-d', 'aria-hidden': 'true' }, d > 0 ? `+${d}` : `−${-d}`);
  box.append(tag);
  window.setTimeout(() => { tag.remove(); box.classList.remove('up', 'down'); }, 1600);
}

export function hudUpdate(): void {
  const s = G.state;
  if (!s || !hudEls) return;
  const e = hudEls;
  setRefl(reflScene(s));
  updateNoticeBadge();
  announceUnlocks();
  setText(e.day, `DAY ${s.day}`);
  const free = G.inFreePhase();
  const curfew = s.phase === 'curfew';
  // ゲーム内時刻と、次の予定までの時間（v10）
  setText(e.timer, fmtClock(clockMinutes(s)));
  const next = curfew ? null : nextSchedule(s);
  // 集合移動中：時計は止まっている。次の予定の代わりに集合中と出す
  setText(e.phase, G.gather ? t('gather.hud') : curfew ? t(leakActive(G.state) ? 'leak.hud' : 'sched.sleepHint') : next ? t('hud.next', { what: t(`sched.${next.item.key}`), at: fmtClock(next.item.at), n: next.inMin }) : '');
  const low = free && !curfew && !!next?.item.hard && next.inMin <= 10;
  e.timer.classList.toggle('low', low);
  e.phase.classList.toggle('low', low);
  const sec = next?.inMin ?? -1;
  if (low && sec !== lastTick && sec <= 5 && sec > 0) Sound.se('tick');
  lastTick = sec;
  setText(e.room, `${ROOMS[s.actors.hero.pos.room].floor}　${roomTitle(s, s.actors.hero.pos.room)}`);
  hudPieces(e.pieces, s.actors.hero.pieces);
  e.skip.style.display = free && !curfew ? '' : 'none';
  cheerUpdate(e.cheer);
  const tg = G.fieldActive ? G.field?.target : null;
  // 行動ボタンの文字は、いまできることを 1 語だけ出す（何もなければ空）
  const seatAct = tg?.kind === 'hallAct' && !G.hall?.hooks.fieldAct?.() ? G.hall?.hooks.seatAct?.() ?? null : null;
  const tableAct = tg?.kind === 'table' ? G.hall?.hooks.tableAct : tg?.kind === 'hallAct' ? G.hall?.hooks.fieldAct?.() ?? seatAct ?? { act: '', prompt: '', icon: undefined } : undefined;
  // 異性用の部屋の使用中の個室：「ノック」（core/wcKnock.ts の knockWhoAt。2026-12-06 本人）
  const cubicleKnock = tg?.kind === 'inspect' && /^(toilet|shower)_cubicle_/.test(tg.ins.event ?? '') && !!knockWhoAt(s, s.actors.hero.pos.room, tg.ins.event!.slice(tg.ins.event!.indexOf('_') + 1));
  const actLabel = !tg ? '' : tableAct ? tableAct.act : tg.kind === 'npc' ? t('act.talk') : tg.kind === 'door' ? t(knockable(s, tg.door.to) ? 'act.knock' : 'act.enter') : cubicleKnock ? t('act.knock') : tg.kind === 'inspect' ? t('act.inspect') : t(`act.${tg.kind}`);
  setActLabel(e.act.firstElementChild as HTMLElement, actLabel);
  e.act.classList.toggle('idle', !tg || (!!tableAct && !tableAct.act));
  // 文の無い時は帯ごと出さない（布団に横になった後、虫眼鏡だけの空の帯が残っていた。2026-12-24 本人）
  if (tg && !(tableAct && !tableAct.prompt)) {
    const label = tableAct ? tableAct.prompt : tg.kind === 'npc' ? t('prompt.talk', { name: shortName(s, tg.id) }) : tg.kind === 'door' ? t('prompt.door', { name: isPrivateRoom(tg.door.to) ? roomTitle(s, tg.door.to) : tg.door.label }) : cubicleKnock ? t('prompt.knockCubicle') : tg.kind === 'inspect' ? t('prompt.inspect') : t(`prompt.${tg.kind}`);
    if (e.prompt.dataset.label !== label) {
      e.prompt.dataset.label = label;
      clear(e.prompt);
      // UI 第5便：行動の札の左の丸に、行動のアイコン（話す・ノック・調べる・座る・立つ・出る）。無い物は前の小さなアイコン
      const fic = cubicleKnock ? 'cmd_knock' : tableAct && 'icon' in tableAct && tableAct.icon ? tableAct.icon : ({ npc: 'cmd_chat', door: 'cmd_knock', inspect: 'cmd_inspect', sit: 'cmd_sit', bed: 'cmd_sit', stand: 'cmd_stand', table: 'cmd_chat', hallAct: seatAct ? 'cmd_sit' : 'cmd_inspect', leave: 'cmd_back' } as Record<string, string>)[tg.kind];
      const art = fic && document.documentElement.dataset.uiAssets?.includes('v11/field/action_caption') ? fieldArt(fic, 'fld-ic') : null;
      append(e.prompt, [art ?? icon(tg.kind === 'npc' ? 'rumor' : tg.kind === 'door' || tg.kind === 'leave' ? 'unlock' : 'search'), label]);
    }
    // 文が無い時（横になっている間・部屋に入った直後）は、絵だけの札を出さない
    e.prompt.style.display = label ? '' : 'none';
  } else e.prompt.style.display = 'none';
}

export function hudLog(text: string): void {
  if (!hudEls) return;
  const d = h('div', null, text);
  hudEls.log.appendChild(d);
  while (hudEls.log.children.length > 4) hudEls.log.firstChild?.remove();
  setTimeout(() => d.remove(), 6000);
}

// ---------------- 手帳（メニュー） ----------------

type Tab = 'status' | 'record' | 'items' | 'relations' | 'allies' | 'faction' | 'relmap' | 'others' | 'people' | 'deals' | 'info' | 'odd' | 'files' | 'history' | 'rules' | 'map' | 'system';


/**
 * 手帳は 4 つの欄＋設定の歯車にまとめる（本人の指示 2026-11-30：情報量・文字を減らす。設計案 docs/talk_notebook.md の 4 タブ）。
 * 欄の中で、さらに小さな切り替え（2〜4 個）で中身を選ぶ。
 */
type Group = 'match' | 'people' | 'promise' | 'map' | 'system';
const GROUP_ICONS: Record<Group, string> = { match: 'rank', people: 'alliance', promise: 'contract', map: 'map', system: 'settings' };
const groupOf = (tab: Tab): Group => (['status', 'record', 'history', 'rules'].includes(tab) ? 'match' : ['relations', 'allies', 'faction', 'relmap', 'others', 'people', 'info'].includes(tab) ? 'people' : ['deals', 'items', 'odd', 'files'].includes(tab) ? 'promise' : tab === 'map' ? 'map' : 'system');
/** 欄ごとに最後に開いていた中身（閉じても次に同じ所を開く） */
const lastSub: Partial<Record<Group, Tab>> = {};
/** 大会の記録で見ている日（未選択なら今日） */
let historyDay: number | null = null;

export function openMenu(initial: Tab = 'status'): void {
  const s = G.state;
  if (!s) return;
  Sound.se('bookOpen');
  historyDay = null;
  resetFloorPlan();
  let tab: Tab = initial;
  let layer: Layer;
  const body = h('div', { class: 'scroll grow' });
  const tabs = h('div', { class: 'tabs' });
  const subs = h('div', { class: 'nb-subs' });
  const close = () => {
    Sound.se('bookClose');
    closeLayer(layer);
  };
  const subTabs = (g: Group): Tab[] => {
    // 「資料」の欄は、裏ルートで何か手に入れてから出す（序盤から匂わせない）
    const hasFiles = isLegacyLayout(s) && Object.values(s.actors.hero.items).some((n) => n > 0);
    // 「気になること」の欄は、裏ゲームの手掛かりか錠に気づいてから出す
    const hasOdd = !isLegacyLayout(s) && hasOddNotes(s);
    switch (g) {
      case 'match': return ['status', 'record', 'history', 'rules'];
      case 'people': return ['relations', 'allies', 'faction', 'relmap', 'others', 'people', 'info'];
      case 'promise': return ['deals', 'items', ...(hasOdd ? ['odd' as Tab] : []), ...(hasFiles ? ['files' as Tab] : [])];
      case 'map': return ['map'];
      case 'system': return ['system'];
    }
  };
  const render = () => {
    clear(tabs);
    clear(subs);
    const cur = groupOf(tab);
    lastSub[cur] = tab;
    for (const g of ['match', 'people', 'promise', 'map'] as Group[]) {
      tabs.append(h('button', { class: `tab${cur === g ? ' on' : ''}`, type: 'button', onclick: () => { tab = lastSub[g] ?? subTabs(g)[0]; Sound.se('page'); render(); } }, icon(GROUP_ICONS[g]), h('span', null, t(`nb.g.${g}`))));
    }
    tabs.append(h('div', { class: 'spacer' }), h('button', { class: `tab tab-gear${cur === 'system' ? ' on' : ''}`, type: 'button', 'aria-label': t('menu.system'), title: t('menu.system'), onclick: () => { tab = 'system'; Sound.se('page'); render(); } }, icon(GROUP_ICONS.system)));
    const list = subTabs(cur);
    if (list.length > 1) for (const k of list) subs.append(h('button', { class: `nb-sub${tab === k ? ' on' : ''}`, type: 'button', 'aria-pressed': String(tab === k), onclick: () => { tab = k; Sound.se('page'); render(); } }, nbIcon(k as NbIcon), h('span', null, t(`menu.${k}`))));
    clear(body);
    body.dataset.tab = tab;
    append(body, renderTab(s, tab, close, render));
    // 説明文は「？」を押した時だけ出す（一覧を広く見せる。本人の要望 2026-11-30）
    const notes = [...body.querySelectorAll<HTMLElement>('.nb-note')];
    for (const n of notes) n.classList.toggle('open', helpOpen);
    if (notes.length) subs.append(h('div', { class: 'spacer' }), h('button', { class: `nb-sub nb-help${helpOpen ? ' on' : ''}`, type: 'button', 'aria-pressed': String(helpOpen), 'aria-label': t('nb.help'), onclick: () => { helpOpen = !helpOpen; Sound.se('page'); render(); } }, day12('help_button', 'nb-help-ic') ?? '？'));
    subs.style.display = list.length > 1 || notes.length ? '' : 'none';
  };
  let helpOpen = false;
  render();
  // 上の段は 1 段（手帳の印・4 つの欄・歯車・閉じる）。題名の段をなくして一覧を広くする
  // 閉じるは右上の丸い ×（2026-12-03 本人の指示。ほかの画面とそろえる）
  const closeBtn = closeX(t('common.close'), close, 'nb-close');
  const el = h('div', { class: 'overlay' }, h('div', { class: 'panel book nb-compact' }, h('div', { class: 'panel-body col', style: 'gap:6px' }, h('div', { class: 'nb-top' }, h('span', { class: 'nb-mark', 'aria-hidden': 'true' }, icon('notebook')), tabs, closeBtn), subs, body)));
  layer = openLayer(el, { pausesClock: true, onCancel: close, name: 'menu' });
}

function renderTab(s: GameState, tab: Tab, close: () => void, rerender: () => void): Child[] {
  const hero = s.actors.hero;
  switch (tab) {
    case 'status': {
      const sch = scheduleFor(s.day);
      const alive = Object.values(s.actors).filter((a) => a.alive);
      const main = CATALOG.find((c) => c.id === mainOf(s, s.day));
      // 数字の札（DAY1〜2 UI 第2便 status_number_plaque）：所持メダル・生存人数・所属の棟
      const plaque = (ic: Child, label: string, value: Child) => h('div', { class: 'st-plaque' }, h('span', { class: 'st-pic' }, ic), h('div', { class: 'st-ptext' }, h('small', null, label), h('b', null, value)));
      const mainId = mainOf(s, s.day);
      const rows = logByDay(logRows(s.log, 24));
      return [
        h('div', { class: 'st-plaques' },
          plaque(icon('piece_gold'), t('status.pieces'), String(hero.pieces)),
          plaque(icon('alive'), t('status.aliveLabel'), String(alive.length)),
          plaque(icon(hero.house === 'prison' ? 'prison' : 'key_old'), t('status.house'), t(hero.house === 'prison' ? 'house.prison' : hero.house === 'living' ? 'house.living' : 'house.none'))),
        h('div', { class: 'st-me' },
          face('hero', 'lg'),
          h('div', { class: 'col grow', style: 'gap:4px' },
            h('div', { class: 'st-name' }, h('b', { class: 'gold' }, s.hero.name), h('span', null, `DAY ${s.day}　${phaseName(s.phase)}`)),
            h('div', { class: 'st-today' }, emblem(mainId, 'st-emblem'), h('small', { class: 'dim' }, t('status.todayLabel')), h('b', null, MATCHES[mainId]?.name || main?.name || ''), h('span', { class: 'tag' }, t('status.cutLabel', { n: sch.prison }))),
            h('div', { class: 'dim small' }, t('status.rule')),
          ),
        ),
        h('h4', { class: 'gold' }, t('status.log')),
        ...(rows.length ? rows.map((d) => h('div', { class: 'st-day' }, h('span', { class: 'st-dayno' }, `DAY ${d.day}`), h('div', { class: 'st-lines' }, ...d.lines.map((x) => h('div', { class: 'logline' }, x))))) : [h('div', { class: 'dim small' }, t('status.logEmpty'))]),
      ];
    }
    case 'record':
      return renderSelfRecord(s);
    case 'items':
      return renderItems(s);
    case 'relations':
      return renderRelations(s, rerender, 'mine');
    case 'allies':
      return renderRelations(s, rerender, 'allies');
    case 'faction':
      return renderRelations(s, rerender, 'faction');
    case 'relmap':
      return renderRelations(s, rerender, 'map');
    case 'others':
      return renderRelations(s, rerender, 'others');
    case 'people': {
      // 人物を選ぶと、能力の目安（チャート）と約束の詳細を開く（関係一覧の人物詳細と同じ画面）
      const abilityButton = (id: NpcId) => button([icon('rank'), t('people.ability')], () => { Sound.se('page'); openRelationDetail(s, id); }, { small: true, cls: 'pp-ability' });
      return [h('div', { class: 'dim small nb-note' }, t('people.note')), ...NPC_IDS.map((id) => {
        const a = s.actors[id];
        const def = NPC_BY_ID[id];
        const met = !!s.flags[`heroMet_${id}`];
        const deals = activeDeals(s, 'hero', id);
        if (!a.alive) {
          // 脱落者は状態だけを残す
          return h('div', { class: 'entry row rel-out', style: 'gap:12px;align-items:center' }, face(id), h('b', null, def.name), h('span', { class: 'tag' }, t('people.out', { day: a.eliminatedDay ?? 0 })), h('div', { class: 'spacer' }), abilityButton(id));
        }
        // 推定の好意：主人公が観測した会話と行動だけから動く（本当の値ではない）
        // 友好度（数字と横棒。真同盟は紋章）
        const gaugeEl = h('div', { class: 'rel-gauge' }, bothMeters(s, id));
        // この人物について知っていること：自分で確認した事実と、伝聞や推測を分ける
        const about = Object.entries(hero.knows).map(([k, kn]) => ({ info: s.infos[k], kn })).filter((x) => x.info && x.info.about.includes(id) && x.info.kind !== 'profile' && x.info.kind !== 'result' && x.info.kind !== 'clue');
        const facts = about.filter((x) => x.kn.from === 'self' && x.kn.conf >= 0.9 && !x.info.tags.includes('sighting'));
        const sights = about.filter((x) => x.info.tags.includes('sighting'));
        const rumors = about.filter((x) => !facts.includes(x) && !sights.includes(x));
        const lines = (list: typeof about, cls: string, label: string) => list.slice(-3).map((x) => h('div', { class: 'small rel-line' }, h('span', { class: `tag ${cls}` }, label), ' ', x.info.text, lieTag(s, x.info.id)));
        return h('div', { class: 'entry pp-row' }, h('div', { class: 'col', style: 'gap:6px;align-items:center' }, face(id), abilityButton(id)), gaugeEl,
          h('div', { class: 'col grow', style: 'gap:2px' },
            h('div', null, h('b', null, def.name), '　', h('span', { class: 'dim small' }, met ? `${def.age}${t('people.age')}・${jobText(def.id, def.job)}` : t('people.unmet')),
              a.alive ? (a.house ? h('span', { class: `tag ${a.house === 'living' ? 'living' : ''}` }, t(a.house === 'prison' ? 'house.prison' : 'house.living')) : null) : h('span', { class: 'tag' }, t('people.out', { day: a.eliminatedDay ?? 0 }))),
            met ? h('div', { class: 'small' }, def.profile) : null,
            s.flags[`introHeard_${id}`] ? introRow(id) : null,
            a.alive ? h('div', { class: 'small dim' }, t('people.pieces'), ' ', String(a.pieces)) : null,
            ...deals.map((d) => h('div', { class: 'small gold' }, describeDeal(s, d))),
            ...lines(facts, 'fact', t('people.fact')), ...lines(sights, '', t('people.sight')), ...lines(rumors, '', t('people.rumor')),
          ));
      })];
    }
    case 'deals': {
      // 約束カード：相手の顔・中身・期限・状況。貸し借りは返済の状況（延滞）まで。計略の依頼は「誰が何を引き受けたか」
      const mine = s.deals.filter((d) => d.from === 'hero' || d.to === 'hero');
      const reqs = requests(s).filter((q) => q.client === 'hero');
      if (!mine.length && !reqs.length) return [h('div', { class: 'nb-empty' }, nbIcon('deals', 'nb-empty-ic'), h('b', null, t('deals.none')), h('span', { class: 'dim small' }, t('deals.emptyHint')))];
      // 状態の印（DAY1〜2 UI 納品）：有効・引き受け中＝待ち、延滞、成功・履行、破棄・不成立・期限切れ＝失敗、取消・取りやめ
      const ST: Record<string, string> = { active: 'pending', pending: 'pending', overdue: 'overdue', fulfilled: 'success', success: 'success', broken: 'failed', failed: 'failed', expired: 'failed', refused: 'cancelled', cancelled: 'cancelled' };
      const stMark = (st: string) => { const k = ST[st] ?? 'pending'; const el = day12(`status_${k}`, 'pc-status'); if (el) el.dataset.st = k; return el; };
      const card = (who: CharId, tag: string, tagCls: string, lines: Child[], st: string) => h('div', { class: `pcard ${tagCls}` }, face(who, 'pcard-face'), h('div', { class: 'col grow', style: 'gap:3px' }, h('div', { class: 'pc-head' }, stMark(st), h('span', { class: `tag ${tagCls}` }, tag), h('b', null, shortName(s, who))), ...lines));
      const dealCards = mine.slice().reverse().map((d) => {
        const other = d.from === 'hero' ? d.to : d.from;
        const live = d.status === 'active' || d.status === 'overdue';
        const loan = d.kind === 'loan';
        const lines: Child[] = [h('div', { class: 'small' }, describeDeal(s, d)), h('div', { class: 'small dim' }, `DAY${d.day}`, loan && live ? `　${t('pf.dueLine', { due: dueText(d.untilDay) })}` : '', d.note ? `　${d.note}` : ''), ...(d.endReason ? [h('div', { class: 'small bad' }, d.endReason)] : [])];
        return card(other, t(`deal.status.${d.status}`), d.status === 'overdue' ? 'bad' : live ? 'fact' : '', lines, d.status);
      });
      const reqCards = reqs.slice().reverse().map((q) => card(q.agent, t(`req.status.${q.status}`), q.status === 'pending' ? 'fact' : q.status === 'success' ? 'good' : '', [
        h('div', { class: 'small' }, t('req.pendingLine', { name: shortName(s, q.agent), target: shortName(s, q.target), what: requestLabel(q.kind) })),
        h('div', { class: 'small dim' }, `DAY${q.day}　${t(q.successFee ? (q.paid !== undefined ? 'req.paidLine' : 'req.feeLine') : 'req.payLine', { n: q.paid ?? q.pay })}`, q.result ? `　${q.result}` : ''),
      ], q.status));
      return [h('div', { class: 'dim small' }, t('deals.cardNote')), h('div', { class: 'pc-grid' }, ...reqCards, ...dealCards)];
    }
    case 'info': {
      const list = Object.entries(hero.knows).map(([id, k]) => ({ info: s.infos[id], k })).filter((x) => x.info && x.info.kind !== 'result').sort((a, b) => b.k.day - a.k.day);
      if (!list.length) return [h('div', { class: 'nb-empty' }, nbIcon('info', 'nb-empty-ic'), h('b', null, t('info.none')), h('span', { class: 'dim small' }, t('info.emptyHint')))];
      return [h('div', { class: 'dim small nb-note' }, t('info.note')), ...list.map(({ info, k }) => h('div', { class: 'entry nb-info' },
        h('span', { class: `tag ${k.from === 'self' || k.from === 'public' ? 'fact' : ''}` }, k.from === 'self' ? t('info.self') : k.from === 'public' ? t('info.public') : t('info.heard', { name: shortName(s, k.from) })),
        h('span', { class: 'dim small nb-day' }, `DAY ${k.day}`), h('span', { class: 'grow' }, info.text, lieTag(s, info.id))))];
    }
    case 'history': {
      // 大会の記録：日ごとに、出た競技の順位・報酬・その日の記録（本人の要望 2026-11-30：DAY1・DAY2 の成績やログを見たい）
      const days = dayResults(s);
      const pick = Math.min(Math.max(1, historyDay ?? s.day), s.day);
      const pills = h('div', { class: 'hs-days' }, ...days.map((d) => h('button', { class: `nb-sub${d.day === pick ? ' on' : ''}`, type: 'button', 'aria-pressed': String(d.day === pick), onclick: () => { historyDay = d.day; Sound.se('page'); rerender(); } }, `DAY ${d.day}`)));
      const d = days.find((x) => x.day === pick);
      if (!d) return [h('div', { class: 'dim' }, t('history.none'))];
      const nm = (id: string) => (id === 'hero' ? t('pf.you') : shortName(s, id as CharId));
      const games = d.games.map((g) => h('div', { class: `hs-game ${g.kind}` },
        h('div', { class: 'hs-ghead' }, h('span', { class: `tag hs-kind k-${g.kind}` }, g.kind === 'asm' ? day12('record_kind_puzzle', 'hs-kic') : g.kind === 'main' ? day12('record_kind_main', 'hs-kic') : null, t(`history.k.${g.kind}`)), h('b', null, MATCHES[g.id]?.name ?? g.id.toUpperCase()),
          h('span', { class: 'hs-rank' }, g.rank ? t('history.rank', { n: g.rank, of: g.of }) : t('history.notIn'))),
        h('div', { class: 'hs-list' }, ...g.ranking.map((id, i) => h('span', { class: `hs-p${id === 'hero' ? ' me' : ''}` }, h('i', null, String(i + 1)), face(id as CharId, 'sm'), nm(id), g.scores?.[id] !== undefined ? h('small', { class: 'dim' }, ` ${g.scores[id]}`) : null)))));
      const extra: Child[] = [];
      if (d.reward !== null) extra.push(h('div', { class: 'small' }, t('history.reward', { n: d.reward })));
      if (d.eliminated.length) extra.push(h('div', { class: 'small' }, t('history.out', { names: d.eliminated.map(nm).join(t('eng.listSep')) })));
      const board = boardTexts(s).filter((b) => b.day === pick);
      const lines = [...new Set([...board.map((b) => b.text), ...d.log.map((l) => l.text)].filter((x) => !games.length || !isRankingLine(x)).map(logText))].filter(Boolean);
      return [pills,
        ...(games.length ? games : [h('div', { class: 'dim small' }, t('history.noGames'))]),
        ...extra,
        h('h4', { class: 'gold' }, t('history.logTitle')),
        // 順位の行は、上の競技の札と同じ中身なので出さない。同じ文は 1 行にまとめる
        ...(lines.length ? lines.map((x) => h('div', { class: 'logline' }, x)) : [h('div', { class: 'dim small' }, t('history.noLog'))])];
    }
    case 'rules': {
      // 今日の競技を先に、そのあと前の日の競技（いつでも見直せるように）
      const list: { id: string; day: number; kind: 'crown' | 'abyss' }[] = [];
      for (let d = s.day; d >= 1; d--) for (const [kind, id] of [['crown', mainOf(s, d)], ['abyss', prisonOf(s, d)]] as const) {
        if (id && id !== 'hold' && isImplemented(id) && !list.some((x) => x.id === id)) list.push({ id, day: d, kind });
      }
      const ruleCard = (name: string, ruleLines: string[], o: { mark?: Child; tags?: Child[]; tut?: Child; open: boolean }) => {
        const bodyEl = h('div', { class: 'nbr-body' }, h('ul', null, ruleLines.map((x) => h('li', null, x))));
        const lbl = h('span', null, t(o.open ? 'rules.less' : 'rules.more'));
        const card = h('div', { class: `nbr-card${o.open ? ' open' : ''}` });
        const more = h('button', { class: 'nb-sub nbr-more', type: 'button', 'aria-expanded': String(o.open), onclick: () => { const on = card.classList.toggle('open'); more.setAttribute('aria-expanded', String(on)); lbl.textContent = t(on ? 'rules.less' : 'rules.more'); Sound.se('page'); } }, lbl);
        append(card, [h('div', { class: 'nbr-head' }, h('span', { class: 'nbr-mark' }, o.mark ?? icon('help')), h('div', { class: 'nbr-name' }, h('div', { class: 'nbr-tags' }, ...(o.tags ?? [])), h('b', { class: 'gold' }, name)), o.tut ?? null, more), bodyEl]);
        return card;
      };
      return [
        h('div', { class: 'nbr-core' }, h('div', { class: 'text' }, t('rules.core')), button([icon('help'), t('rules.ceremony')], () => void ceremonyScreen({ review: true }), { small: true })),
        ...list.map(({ id, day, kind }) => ruleCard(MATCHES[id].name, MATCHES[id].rules, {
          // 紋章の絵がまだ無い競技（砦・決勝）は、種別の印で代える
          mark: emblem(id, 'nbr-emblem') ?? (kind === 'crown' ? day12('record_kind_main', 'nbr-emblem') : null) ?? undefined,
          tags: [h('span', { class: 'tag' }, t('rules.day', { n: day })), h('span', { class: `tag nbr-${kind}` }, t(isFinalDay(day) ? 'rules.final' : `rules.${kind}`)), day === s.day ? h('span', { class: 'tag fact' }, t('rules.today')) : null],
          // いつでも説明を見直せる（音声付きの説明は声つき、それ以外は図と練習）
          tut: hasGuide(id) ? button([icon('help'), t('rules.replayTut')], () => void (reviewVoiced(id, sceneFor(id)) ?? tutorialScreen(id, { scene: sceneFor(id) })), { small: true, cls: 'nb-tut' }) : null,
          open: day === s.day && kind === (hero.house === 'prison' && s.phase !== 'main' && !isFinalDay(day) ? 'abyss' : 'crown'),
        })),
        ruleCard(TIEBREAK.name, TIEBREAK.rules, { open: false })];
    }
    case 'odd':
      return renderOddTab(s, rerender);
    case 'files': {
      // 裏ルートで手に入れた持ち物、手紙、資料。持っているものだけ、文を読み返せる
      const has = (id: string) => (hero.items[id] ?? 0) > 0;
      const sec = (title: string, rows: Child[]) => (rows.length ? h('div', { class: 'entry' }, h('b', { class: 'gold' }, title), ...rows) : null);
      const keys = ['KEY_MIRROR', 'KEY_SERVICE', 'RELEASE_AUTH', 'DOC_CROWN'].filter(has).map((id) => h('div', { class: 'small', style: 'margin-top:4px' }, `・${t(`item.${id}`)}`));
      // 奈落棟の脱獄の持ち物（針金・古い鍵・石鹸・自作の鍵など。story/escape.ts）
      for (const id of ESC_ITEM_ORDER.filter(has)) { const art = escItemArt(id); const url = art ? assetUrl(art) : null; keys.push(h('div', { class: 'small', style: 'margin-top:4px;display:flex;align-items:center;gap:8px' }, url ? h('img', { src: url, style: 'width:32px;height:32px;object-fit:contain' }) : '・', escItemName(id))); }
      const letters = LETTERS.filter((l) => has(l.id)).map((l) => h('div', { class: 'small', style: 'margin-top:6px' }, h('b', null, l.title), '　', l.text));
      const ev = EVIDENCE.filter((e) => has(e.id)).map((e) => h('div', { class: 'small', style: 'margin-top:6px' }, h('b', null, e.subject), '　', e.text));
      const docs = has('CORE01') ? [h('div', { class: 'small', style: 'margin-top:6px' }, h('b', null, t('item.CORE01')), '　', CORE01)] : [];
      const out = [sec(t('files.sec.keys'), keys), sec(t('files.sec.letters'), letters), sec(t('files.sec.evidence'), ev), sec(t('files.sec.docs'), docs)].filter(Boolean) as Child[];
      return out.length ? out : [h('div', { class: 'dim' }, t('files.empty'))];
    }
    case 'map':
      return renderFloorPlan(s, rerender);
    case 'system':
      return [settingsBody(rerender), h('div', { class: 'row', style: 'gap:10px;margin-top:14px;flex-wrap:wrap' },
        button(t('system.save'), () => { G.save(); toast(t('system.saved'), 'good'); }),
        button(t('system.toTitle'), async () => {
          if (await confirmDialog(t('system.toTitle'), t('system.toTitleText'), { ok: t('system.toTitle'), cancel: t('common.cancel') })) {
            G.save();
            close();
            location.reload();
          }
        }, { kind: 'danger' }),
      ),
      // 進めなくなった時の逃げ道（app/recover.ts）
      canRedoNow() ? h('div', { class: 'col', style: 'gap:4px;margin-top:14px' },
        h('div', null, button(t('rec.redo'), () => void askRedo(G.state!))),
        h('div', { class: 'small dim' }, t('rec.redoNote'))) : null,
      // この大会をあきらめる（2026-12-16 本人）：今の大会のセーブだけ消す。図鑑・解放した参加者・遊んだ記録は残る（全部消すのはタイトルの歯車の「すべてのデータを削除」）
      h('div', { class: 'col system-giveup', style: 'gap:4px;margin-top:14px' },
        h('div', null, button(t('system.giveUp'), () => void askGiveUp(close), { kind: 'danger', cls: 'system-giveup-btn' })),
        h('div', { class: 'small dim' }, t('system.giveUpNote'))),
      h('div', { class: 'dim small', style: 'margin-top:12px' }, t('system.perf', { v: __APP_VERSION__, fps: Math.round(G.perf.fps), slow: G.perf.slow, w: G.perf.w, h: G.perf.h, sw: Math.round(window.innerWidth), sh: Math.round(window.innerHeight) }))];
  }
}

// ---------------- 設定・遊び方・クレジット ----------------

function slider(label: string, value: number, onChange: (v: number) => void): HTMLElement[] {
  const out = h('b', null, `${Math.round(value * 100)}`);
  const input = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(value * 100)), class: 'slider' });
  input.addEventListener('input', () => {
    out.textContent = input.value;
    onChange(Number(input.value) / 100);
  });
  return [h('label', null, label), h('div', { class: 'row', style: 'gap:12px' }, input, out)];
}

/** 設定の「画質」（高精細／省電力）。タイトルの歯車とゲーム中の設定の両方に出す */
function qualityRow(rerender: () => void): HTMLElement[] {
  const st = G.meta.settings;
  return [
    h('label', null, t('set.quality')),
    h('div', { class: 'col', style: 'gap:4px' },
      h('div', { class: 'row', style: 'gap:6px' }, (['high', 'saver'] as const).map((q) => button(t(`set.quality.${q}`), () => { st.quality = q; saveMeta(G.meta); setPowerSaver(q === 'saver'); rerender(); }, { small: true, cls: (st.quality ?? 'high') === q ? 'selected' : '' }))),
      h('div', { class: 'small dim' }, t('set.quality.note'))),
  ];
}

/** 言語の切り替え。選べる言語が 1 つだけの間（製品版で英語がそろう前）は出さない */
function langRow(rerender: () => void): HTMLElement[] {
  const langs = shownLangs();
  if (langs.length < 2) return [];
  return [h('label', null, t('title.language')),
    h('div', { class: 'row', style: 'gap:6px' }, langs.map((l) => button(l.name, () => void applyLang(l.id).then(rerender), { small: true, cls: getLang() === l.id ? 'selected' : '' })))];
}

/** プライバシーポリシーとサポートの入口（config/storeRelease.ts。URL が空の間は出さない）。外のブラウザで開く */
function linkRow(): HTMLElement[] {
  const links = (['privacy', 'support'] as const).filter((k) => STORE_LINKS[k]);
  if (!links.length) return [];
  return [h('label', null, t('set.links')),
    h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' }, links.map((k) => button(t(`set.links.${k}`), () => { window.open(STORE_LINKS[k], '_blank', 'noopener'); }, { small: true })))];
}

function settingsBody(rerender: () => void): HTMLElement {
  const st = G.meta.settings;
  const commit = () => {
    saveMeta(G.meta);
    Sound.setVolumes(st.bgm, st.se, st.voice);
    document.documentElement.style.setProperty('--text-scale', String(st.textScale));
  };
  return h('div', { class: 'form-grid' }, [
    ...slider(t('set.bgm'), st.bgm, (v) => { st.bgm = v; commit(); }),
    ...slider(t('set.se'), st.se, (v) => { st.se = v; commit(); Sound.se('confirm'); }),
    ...slider(t('set.voice'), st.voice, (v) => { st.voice = v; commit(); resetVoiceHistory(); playVoice(VOICE_SAMPLE, 'hello'); }),
    h('label', null, t('set.text')),
    h('div', { class: 'row', style: 'gap:6px' }, [0.9, 1, 1.15, 1.3].map((v) => button(t(`set.text.${v}`), () => { st.textScale = v; commit(); rerender(); }, { small: true, cls: st.textScale === v ? 'selected' : '' }))),
    ...qualityRow(rerender),
    ...langRow(rerender),
    // セーブの文字列の書き出しと読み込みは、開発版だけ（製品版では長い文字列を扱わせない。引き継ぎは別の仕組みで作る）
    ...(CHANNEL === 'dev' ? [h('label', null, t('set.data')),
    h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' }, [
      button(t('set.export'), async () => {
        const raw = exportSave();
        if (!raw) return toast(t('set.noSave'), 'info');
        try {
          await navigator.clipboard.writeText(raw);
          toast(t('set.exported'), 'good');
        } catch {
          await alertDialog(t('set.export'), h('textarea', { class: 'text-input', style: 'width:100%;height:160px', readOnly: true }, raw));
        }
      }, { small: true }),
      button(t('set.import'), async () => {
        const ta = h('textarea', { class: 'text-input', style: 'width:100%;height:160px', placeholder: t('set.importHint') });
        if (!(await confirmDialog(t('set.import'), ta, { ok: t('set.import'), cancel: t('common.cancel') }))) return;
        const r = importSave(ta.value.trim());
        toast(r.ok ? t('set.imported') : `${t('set.importFail')} ${r.error ?? ''}`, r.ok ? 'good' : 'bad');
      }, { small: true }),
    ])] : []),
  ]);
}

export function settingsScreen(): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    const body = h('div');
    const render = () => {
      clear(body);
      body.append(settingsBody(render));
    };
    const done = () => {
      closeLayer(layer);
      resolve();
    };
    render();
    layer = openLayer(closablePanel(t('title.settings'), body, done, { wide: true, outside: false }), { onCancel: done, pausesClock: true, name: 'settings' });
  });
}

export function howtoScreen(): Promise<void> {
  const items = ['move', 'talk', 'deal', 'note', 'flow', 'time'];
  return alertDialog(t('title.howto'), h('div', { class: 'col', style: 'gap:8px' }, items.map((k) => h('div', { class: 'entry' }, h('b', { class: 'gold' }, t(`howto.${k}.h`)), h('div', { class: 'small' }, t(`howto.${k}`))))), t('common.close'));
}

/** 手帳：自己紹介で本人が話した言葉（公開の情報だけ）。声があれば聞き直せる */
function introRow(id: NpcId): HTMLElement {
  const l = introLine(G.state!, id, (who) => voiceClip(who, 'introduction'));
  const v = l.voice;
  return h('div', { class: 'small rel-line intro-note' }, h('span', { class: 'tag fact' }, t('people.intro')), ' ', `「${l.text}」`,
    v ? button(`♪ ${t('people.replay')}`, () => Sound.voice(v.url, v.gain, { duck: true }), { small: true, kind: 'ghost', cls: 'intro-replay' }) : null);
}

export function creditsScreen(): Promise<void> {
  return alertDialog(t('title.credits'), creditsBody(), t('common.close'));
}

function creditsBody(): HTMLElement {
  return h('div', { class: 'col small', style: 'gap:8px' }, [
    h('div', null, h('b', { class: 'gold' }, t('credits.bgm')), ...Object.entries(BGM_CREDITS).map(([key, c]) => { const used = Object.values(BGM).filter((b) => b.file && b.by === key).map((b) => b.title); const titles = [...new Set([...used, ...Object.keys(c.pages ?? {})])]; if (!titles.length) return null;
      // 曲ごとの表記を求める配布元（Kevin MacLeod）は、曲名ごとに決まった形で並べる
      if (c.perTitle) return h('div', { style: 'margin-top:4px' }, ...titles.map((ti) => h('div', null, c.perTitle!.replace('{title}', ti))), ...c.license.split('\n').map((x) => h('div', { class: 'dim' }, x)));
      // 曲ごとの出典ページがある配布元（PeriTune）は、曲名と出典の URL を 1 行ずつ
      if (c.pages) return h('div', { style: 'margin-top:4px' }, h('div', null, `${t('credits.composer')}：${c.name}（${c.url}）`), ...titles.map((ti) => h('div', { class: 'dim credits-line' }, `${ti}　${c.pages?.[ti] ?? ''}`)), ...c.license.split('\n').map((x) => h('div', { class: 'dim credits-line' }, x)));
      return h('div', { style: 'margin-top:4px' }, h('div', null, `${c.name}（${c.url}）`), h('div', { class: 'dim' }, titles.join(' / ')), h('div', { class: 'dim' }, c.license)); })),
    h('div', null, h('b', { class: 'gold' }, t('credits.se')), h('div', null, 'Kenney（https://kenney.nl/）— Casino Audio / Interface Sounds / RPG Audio'), h('div', { class: 'dim' }, t('credits.seLicense'))),
    h('div', null, h('b', { class: 'gold' }, t('credits.voice')), h('div', null, t('credits.voiceBy')), h('div', { class: 'dim' }, t('credits.voiceNote'))),
    h('div', null, h('b', { class: 'gold' }, t('credits.engine')), h('div', null, 'Phaser 4 (MIT) / Vite / TypeScript')),
    h('div', { class: 'dim' }, t('credits.note')),
  ]);
}

/**
 * データを削除する（確認は 2 回）。消したら読み込み直して、タイトルから初めて遊ぶ状態にする（覚えている状態を残さない）。
 * 読み込み直した後のタイトルで「削除しました」を出す
 */
async function askWipe(): Promise<void> {
  if (!(await confirmDialog(t('set.wipe.title'), t('set.wipe.confirm1'), { ok: t('set.wipe.next'), cancel: t('common.cancel'), danger: true }))) return;
  if (!(await confirmDialog(t('set.wipe.title2'), t('set.wipe.confirm2'), { ok: t('set.wipe.ok'), cancel: t('common.cancel'), danger: true }))) return;
  // 競技の途中で消しても、離れる時の保存で書き戻さない
  freezeSave();
  wipeAllData();
  try { sessionStorage.setItem(WIPED_KEY, '1'); } catch { /* 出せなくても消えている */ }
  location.reload();
}
const WIPED_KEY = 'fc_wiped';

/** この大会をあきらめる（確認は 2 回）。今の大会のセーブだけ消して、読み込み直してタイトルへ（Meta は消さない） */
async function askGiveUp(closeMenu: () => void): Promise<void> {
  if (!(await confirmDialog(t('system.giveUpTitle'), t('system.giveUpText'), { ok: t('set.wipe.next'), cancel: t('common.cancel'), danger: true }))) return;
  if (!(await confirmDialog(t('system.giveUpTitle2'), t('system.giveUpText2'), { ok: t('system.giveUpOk'), cancel: t('common.cancel'), danger: true }))) return;
  // 消した後に途中保存で書き戻さないよう、先に遊んでいる状態を手放す
  G.state = null;
  deleteSave();
  try { sessionStorage.setItem(GAVE_UP_KEY, '1'); } catch { /* 出せなくても消えている */ }
  closeMenu();
  location.reload();
}
const GAVE_UP_KEY = 'fc_gaveup';
/** データを消して読み込み直した直後なら、一度だけ知らせる */
function noticeWiped(): void {
  try {
    if (sessionStorage.getItem(WIPED_KEY) !== '1') return;
    sessionStorage.removeItem(WIPED_KEY);
  } catch { return; }
  toast(t('set.wipe.done'), 'good', 4200);
}
/** あきらめて読み込み直した直後なら、一度だけ知らせる */
function noticeGaveUp(): void {
  try {
    if (sessionStorage.getItem(GAVE_UP_KEY) !== '1') return;
    sessionStorage.removeItem(GAVE_UP_KEY);
  } catch { return; }
  toast(t('system.giveUpDone'), 'good', 4200);
}

/** タイトルの歯車から開く設定：言語と画質。開発版は開発者メニューの入口も（発売時に消す）。下へスクロールするとクレジット */
function titleSettingsScreen(): Promise<'dev' | void> {
  return new Promise((resolve) => {
    let layer: Layer;
    const body = h('div', { class: 'title-settings' });
    const render = () => {
      clear(body);
      body.append(
        h('div', { class: 'form-grid' }, [
          ...langRow(render),
          ...qualityRow(render),
          ...(CHANNEL === 'dev' ? [h('label', null, t('title.devShort')), h('div', null, button(t('title.dev'), () => { closeLayer(layer); resolve('dev'); }, { small: true, cls: 'title-settings-dev' }))] : []),
          // データの削除（2026-12-14 本人「本番環境でもデータ削除は行えるように」「赤色で、他の UI と差が出ないように」）。製品版にも出す
          h('label', null, t('set.wipe.head')),
          h('div', { class: 'col', style: 'gap:4px' },
            h('div', null, button(t('set.wipe'), () => void askWipe(), { small: true, kind: 'danger', cls: 'title-settings-wipe' })),
            h('div', { class: 'small dim' }, t('set.wipe.note'))),
          ...linkRow(),
        ]),
        h('div', { class: 'title-settings-credits' }, h('h4', { class: 'gold' }, t('title.credits')), creditsBody()),
      );
    };
    const done = () => {
      closeLayer(layer);
      resolve();
    };
    render();
    layer = openLayer(closablePanel(t('title.settings'), body, done, { wide: true, outside: false }), { onCancel: done, name: 'settings' });
  });
}

// ---------------- 競技説明・結果 ----------------

export function rulesScreen(matchId: string, opts: { prison: boolean }): Promise<void> {
  // v11 の競技は、図と練習で段階的に説明する
  // 音声付きの説明がある競技は、説明の声が最初に名前を言うので重ねない
  const rulesSaid = !(matchId in VOICED) ? announce('rules') : undefined;
  // アセンブルパズルの優先順位を同点に使う競技は、そのことを説明に出す（クラウン・ゲートは説明の本文に入っている）
  const prio = !!G.state && !PRIO_INSIDE.includes(matchId) && usesTiePriority(G.state, matchId, opts.prison ? 'prison' : 'main');
  // 優先順位を使わない競技（奈落マッチ・決勝など）は、そのことをルールの画面で伝える。同点は今までの決め方のまま
  const noPrio = !prio && !PRIO_INSIDE.includes(matchId) && matchId !== 'asm' && !!G.state?.tiePriority?.length;
  const cut = t(opts.prison ? 'rules.prisonCut' : 'rules.mainCut', { n: scheduleFor(G.state?.day ?? 1).prison });
  // 決勝は 2 人だけで、奈落棟へ行く人がいない（「下位 0 人」と出さない）
  if (hasGuide(matchId)) return tutorialScreen(matchId, { cutNote: matchId === 'fin' ? '' : matchId === 'asm' ? t('asm.prioNote') : prio ? `${cut}　${t('rules.tiePrio')}` : noPrio ? `${cut}　${t('rules.noTiePrio')}` : cut, scene: sceneFor(matchId), voiceAfter: rulesSaid });
  const eng = MATCHES[matchId];
  const g = GUIDE[matchId];
  return new Promise((resolve) => {
    let layer: Layer;
    const done = () => {
      closeLayer(layer);
      resolve();
    };
    const body = h('div', { class: 'col', style: 'gap:8px' }, [
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-start' }, h('img', { class: 'face lg', src: portraitUrl('host_observer'), alt: '', style: 'object-fit:cover;object-position:top' }),
        h('div', { class: 'col grow', style: 'gap:6px' }, h('div', { class: 'text' }, eng.summary), g ? h('div', { class: 'note-box' }, h('b', { class: 'gold' }, t('rules.goal')), '　', g.goal, h('br'), h('b', { class: 'gold' }, t('rules.attention')), '　', g.attention) : null)),
      ...eng.rules.map((r, i) => h('div', { class: 'entry' }, `${i + 1}. ${r}`)),
      h('div', { class: 'note-box' }, t(opts.prison ? 'rules.prisonCut' : 'rules.mainCut', { n: scheduleFor(G.state?.day ?? 1).prison })),
      h('div', { class: 'note-box' }, t(prio ? 'rules.tiePrio' : 'rules.tie'), noPrio ? [h('br'), t('rules.noTiePrio')] : null),
    ]);
    layer = openLayer(h('div', { class: `overlay ${G.fieldVisible ? '' : 'solid'}` }, panel(eng.name, body, { wide: true, footer: button(t('rules.ok'), done, { kind: 'primary', autofocus: true }) })), { onCancel: undefined, pausesClock: true, name: 'rules' });
  });
}

export function rankingScreen(v: RankingView): Promise<void> {
  const s = G.state!;
  return new Promise((resolve) => {
    let layer: Layer;
    const done = () => {
      shown = false;
      closeLayer(layer);
      resolve();
    };
    const n = v.ranking.length;
    // クラウン・マッチの結果では、全員の獲得メダル（0 も）と獲得後の残高を出す
    const withPieces = !!v.balances && !v.prison && !v.final;
    const gain = (id: CharId) => v.rewards?.[id] ?? 0;
    const list = h('div', { class: `rank-list${withPieces ? ' with-pieces' : ''}${n >= 8 ? ' tight mini' : n >= 5 ? ' tight' : ''}${withPieces && v.unit ? ' with-unit' : ''}` }, withPieces ? h('div', { class: 'rank-head' }, h('span', null, t('rank.colRank')), h('span'), h('span', null, t('rank.colName')), h('span'), h('span', null, t('rank.colGain')), h('span', null, t('rank.colBalance')), h('span', null, t(v.unit ? 'rank.colRecord' : 'rank.colScore'))) : null, v.ranking.map((id, i) => {
      const cut = i >= n - v.cut;
      return h('div', { class: `rank${cut ? ' prison' : ''}${id === 'hero' ? ' me' : ''}`, 'data-id': id },
        h('span', { class: 'no' }, rankMark(i)), face(id), h('span', { class: 'grow' }, nameOf(s, id)),
        cut ? h('span', { class: 'st' }, icon(v.prison ? 'eliminated' : 'prison'), h('span', { class: 'tag' }, v.cutLabel)) : h('span', { class: 'st' }),
        withPieces
          ? [h('span', { class: `gain ${gain(id) > 0 ? 'good' : 'dim'}` }, `+${gain(id)}`), h('span', { class: 'bal' }, pieces(v.balances?.[id] ?? 0))]
          : v.rewards && v.rewards[id] ? h('span', { class: 'good' }, '+', pieces(v.rewards[id] ?? 0)) : h('span'),
        h('span', { class: 'pts' }, `${v.scores[id] ?? 0}${t(v.final ? 'fin.rankWins' : v.unit ?? 'rank.pts')}`));
    }));
    // 表に入りきらない人がいる時は、下に続きがあると分かるようにする（8人の日に、最下位の人だけ見えていなかった。12-25 通し）
    const more = h('span', { class: 'rank-more', 'aria-live': 'polite' });
    const mine = v.ranking.indexOf('hero');
    // 自分の行の要約：順位、獲得メダル、獲得後の残高（救いの鍵で棟が変わっても、報酬は変わらない）
    const mineBox = withPieces && mine >= 0
      ? h('div', { class: 'note-box rank-mine' }, t('rank.mine', { rank: mine + 1, gain: gain('hero'), balance: v.balances?.hero ?? 0 }), h('br'), h('span', { class: 'small dim' }, t(medalIssued(s.day) ? 'rank.rewardNote' : 'rank.rewardNoteLast')))
      : null;
    // 奈落マッチで脱落を免れた時は勝ち抜けの帯（1 位も含む）。本戦の 1 位は勝利の帯
    const fx = mine < 0 ? null : mine >= n - v.cut ? fxBanner('defeat', v.cutLabel, 'sm') : v.prison ? fxBanner('prison_survive', t('rank.survive'), 'sm') : mine === 0 ? fxBanner('victory', t('rank.first'), 'sm') : null;
    // 自分の要約がある時は、帯をその横に置く（縦に積むと、3〜4 人の順位表でも下の行が切れる）
    const top = fx && mineBox ? h('div', { class: `rank-top${(fx.textContent ?? '').length > 5 ? ' long' : ''}` }, mineBox, fx) : [fx, mineBox];
    const body = h('div', { class: 'col', style: 'gap:8px' }, top, list, ...v.notes.map((x) => h('div', { class: 'note-box' }, x)));
    // 追加ボイス：1 位の人の勝利の声。持っていなければ、最下位の人の敗北の声（奈落マッチの最下位は、脱落の画面で鳴らす）
    // 進行の声：結果の発表（主人公が 1 位なら勝利の祝い。決勝の優勝は、このあとの戴冠で祝う）。そのあとに参加者の声
    let shown = true;
    const said = announce(v.announce ?? (mine === 0 && !v.final ? 'victory' : 'results'));
    void said.then(() => { if (shown && !playVoice(v.ranking[0], 'victory') && !v.prison && n > 1) playVoice(v.ranking[n - 1], 'defeat'); });
    layer = openLayer(h('div', { class: `overlay solid ${v.prison ? 'prison-bg' : 'result-bg'}` }, panel(v.title, body, { wide: true, footer: [more, button(t('common.next'), done, { kind: 'primary', autofocus: true })] })), { pausesClock: true, name: 'ranking' });
    const box = list.closest<HTMLElement>('.panel-body');
    const below = () => {
      if (!box) return;
      const end = box.getBoundingClientRect().bottom;
      const left = [...list.querySelectorAll('.rank')].filter((e) => e.getBoundingClientRect().bottom > end + 4).length;
      more.textContent = left ? t('rank.more', { n: left }) : '';
    };
    box?.addEventListener('scroll', below, { passive: true });
    // 競技の終わりの帯が、結果の上に残らないようにする
    for (const e of document.querySelectorAll('#ui > .fx-pop')) e.remove();
    // 人数が多い日は表がはみ出す。自分の行が切れて見えない時だけ、見える所まで送る
    requestAnimationFrame(() => { list.querySelector('.rank.me')?.scrollIntoView({ block: 'nearest' }); below(); });
  });
}

export function eliminationScreen(id: CharId): Promise<void> {
  const s = G.state!;
  return new Promise((resolve) => {
    let layer: Layer;
    const done = () => {
      closeLayer(layer);
      resolve();
    };
    const line = id === 'hero' ? t('elim.hero') : t('elim.npc', { name: nameOf(s, id) });
    const el = h('div', { class: 'overlay solid elim-screen', onclick: done },
      fxBanner('elimination', t('elim.title')),
      h('div', { class: 'elim-name' }, nameOf(s, id)),
      h('div', { class: 'text center' }, line),
      button(t('common.next'), done, { kind: 'primary', autofocus: true }),
    );
    Sound.se('drop');
    // 主人公の脱落は進行役が告げる。NPC の脱落の声は鳴らさない（2026-12-11 本人「脱落のボイスが謎に流れる」。
    // 代わりにこのあと脱落者インタビュー（app/elimInterview.ts、声なし）で本人が話す）
    if (id === 'hero') void announce('elimination');
    layer = openLayer(el, { pausesClock: true, name: 'elim' });
  });
}

/** エンディングごとのストーリー背景（正式素材。未納品の組み合わせは背景なし） */
const ENDING_BG: Record<string, string> = {
  E_ESCAPE: 'ending_escape', E_RESCUE: 'isolation', E_REPORT: 'secret_lab',
};

export async function endingScreen(id: string): Promise<'title' | 'again'> {
  // 優勝・負けの結末は場面をつないだ画面（ui/ending.ts）。下は裏ルートの結末だけ
  if (isStoryEnding(id)) return storyEnding(id);
  const s = G.state;
  const e = ENDINGS.find((x) => x.id === id) ?? ENDINGS[0];
  await playStory(e.lines.map((text) => ({ speaker: 'narrator', text })), { bg: ENDING_BG[id] });
  const reached = s ? t('ending.reached', { day: s.day }) : '';
  await new Promise<void>((resolve) => {
    let layer: Layer;
    const done = () => {
      closeLayer(layer);
      resolve();
    };
    const hist = s ? boardTexts(s).map((b) => h('div', { class: 'small dim' }, b.text)) : [];
    layer = openLayer(h('div', { class: 'overlay solid' }, panel(`${t('ending.label')}　${e.title}`, h('div', { class: 'col', style: 'gap:8px' }, h('div', { class: 'text' }, reached), h('div', { class: 'note-box' }, t(id === 'E_BAD' ? 'ending.badNote' : 'ending.note')), ...hist), { footer: button(t('common.toTitle'), done, { kind: 'primary', autofocus: true }) })), { pausesClock: true, name: 'ending' });
  });
  return 'title';
}

export function boardScreen(): Promise<void> {
  const s = G.state!;
  const sch = scheduleFor(s.day);
  const main = CATALOG.find((c) => c.id === mainOf(s, s.day));
  return alertDialog(t('board.title'), h('div', { class: 'col', style: 'gap:6px' }, [
    h('div', { class: 'entry' }, t('board.today', { day: s.day, name: MATCHES[mainOf(s, s.day)]?.name || main?.name || '', n: sch.prison })),
    h('div', { class: 'entry' }, t('board.alive'), '：', Object.values(s.actors).filter((a) => a.alive).map((a) => shortName(s, a.id)).join('、')),
    ...boardTexts(s).reverse().map((b) => h('div', { class: 'entry small' }, b.text)),
  ]), t('common.close'), false);
}

/** 言語の文章を読み込み終わるまで待ってから、最初の画面を出す（main.ts の boot） */
export let langReady: Promise<void> = Promise.resolve();
export function initSettings(): void {
  const st = G.meta.settings;
  if (st.lang) langReady = setLang(st.lang).catch((e) => console.error('[lang] 読み込めない', e));
  setPowerSaver(st.quality === 'saver');
  document.documentElement.style.setProperty('--text-scale', String(st.textScale));
  if (G.state) setHeroGender(G.state.hero.gender);
}

export { deleteSave };

/**
 * 遊べる日の上限に着いた時の画面（config/playLimit.ts、2026-12-10 本人「3日目以降は現在は遊べません」）。
 * 朝の廊下を暗く敷き、紋章・「DAY n 終了」・お礼と続きの案内・「タイトルへ」。押すまで閉じない
 */
export function playLimitScreen(day: number): Promise<void> {
  return new Promise((resolve) => {
    const url = day12Url('morning_corridor');
    const btn = button(t('limit.toTitle'), () => {
      btn.disabled = true;
      el.classList.remove('on');
      setTimeout(() => { el.remove(); resolve(); }, 450);
    }, { kind: 'primary', cls: 'limit-btn' });
    const el = h('div', { class: 'limitcard', role: 'dialog', 'aria-modal': 'true' },
      url ? h('div', { class: 'limitcard-bg', style: `background-image:url("${url}")` }) : null,
      h('div', { class: 'limitcard-box' },
        h('img', { class: 'limitcard-emblem', src: emblemUrl(), alt: '', draggable: 'false' }),
        h('div', { class: 'limitcard-day' }, t('limit.day', { day })),
        h('div', { class: 'limitcard-title' }, t('limit.title')),
        h('p', { class: 'limitcard-text' }, t('limit.text', { day, next: day + 1 })),
        h('p', { class: 'limitcard-save' }, t('limit.save', { day })),
        btn));
    document.body.append(el);
    Sound.se('page');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  });
}

/** 翌日へ移る場面（DAY1〜2 UI 第2便の朝の廊下 1920×1080）。黒の暗転の上に重ね、約 2.4 秒、押すと飛ばせる。端末の「動きを減らす」では短いフェードだけ */
export function dayCard(day: number): Promise<void> {
  const url = day12Url('morning_corridor');
  if (!url) return Promise.resolve();
  return new Promise((resolve) => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const el = h('div', { class: 'daycard', role: 'status' }, h('div', { class: 'daycard-bg', style: `background-image:url("${url}")` }), h('div', { class: 'daycard-title' }, t('day.card', { day })));
    let done = false;
    const finish = () => { if (done) return; done = true; el.classList.remove('on'); setTimeout(() => { el.remove(); resolve(); }, reduce ? 150 : 450); };
    el.addEventListener('pointerdown', finish);
    document.body.append(el);
    Sound.se('page');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
    setTimeout(finish, reduce ? 1400 : 2400);
  });
}
