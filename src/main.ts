import { Input } from './input/InputState';
import { installMultiTap } from './input/multitap';
import { fillLine, prisonRequests } from './app/life';
import { runMerge } from './app/merge';
import { chooseAlarm } from './app/morning';
import { eveScene, farewellScene, missScene, sneakCallScene } from './app/lifeLate';
import { morningLeft } from './core/clock';
import { collisionOf, enterDoor, nearbyAction, placeHome, placeIn, setPathTo, setRouteTo } from './world/sim';
import { applyMainResult, eliminate, endDay, gatherAt, moveToHouses } from './core/tournament';
import { afterOf, noteCoop, recordMainAftermath, recordPrisonAftermath } from './core/aftermath';
import { mealAftermath, wingWalk } from './app/aftermath';
import { applyRescue, forgoRescue, issueMedal, provisional } from './core/rescue';
import { seatActor, standAll } from './world/seats';
import { bindBedroomHeroJob, furnitureOf } from './world/furniture';
import { assignCell } from './world/cells';
import { ROOMS, inspectBox, inspectMark, inspectsOf } from './world/maps';
import { settled as meetingSettled, walkToMeeting } from './world/meeting';
import { QUEUE_TILES, SERVICE_TILE, queueIndex, recState, reserveQueue } from './world/reception';
import Phaser from 'phaser';
import { registerSW } from 'virtual:pwa-register';
import { fitHudTitle } from './ui/hudsub';
import './style.css';
import './ui/titletext.css';
import './ui/parts.css';
import './ui/games/abyssui.css';
import { CHANNEL } from './app/entitlement';
import { applyUpdateIfAny, purgeOldCaches } from './app/update';
import { onServiceWorkerUpdated, watchUpdates } from './ui/updatePill';
import { rescueFlow } from './ui/rescue';
import { ceremonyScreen, handoutScreen } from './ui/ceremony';
import { openingScreen } from './ui/opening';
import { introductionEvent } from './ui/introduction';
import { G, onBrainEvent, runGame } from './app/game';
import { setHeroGenderSource, setHeroNameSource } from './data/characters';
import { setTwinGapSource } from './npc/heroAlt';
import { twinGap } from './core/twins';
import { applyUiAssets, availableAssets, bindHeroJob, hasHeroJobArt } from './assets/registry';
import { HERO_JOBS, jobArtId } from './core/heroJob';
import { Sound } from './audio/audio';
import { BACKGROUND_COLOR } from './config/display';
import { adoptCast, learn, newGame, shortName, transfer } from './core/state';
import { requestLeave } from './world/toilet';
import { useNewDay1 } from './core/day1proto';
import type { GameState } from './core/types';
import { installNativeResolution, portraitHold } from './display/viewport';
import { installRenderGate, renderStats } from './display/renderGate';
import { t } from './i18n/i18n';
import { watchText } from './i18n/data';
import { deleteSave, loadGame } from './save/save';
import { BootScene } from './scenes/BootScene';
import { FieldScene } from './scenes/FieldScene';
import { bust, face, headCrop, setBust, setHeroGender } from './ui/art';
import { alertDialog, anyModal, initStage, installErrorScreen, isCloseLabel, layerHolds, topLayer, uiKey, toast } from './ui/dom';
import { playMatch } from './ui/matchui';
import { playVoice, voiceClip } from './audio/voice';
import { drainBetrayals } from './npc/negotiation';
import * as screens from './ui/screens';
import { askNumber, talkTo } from './ui/talk';
import { openNotices } from './ui/notices';
import { allianceFx, pieceDialog, pieceFly } from './ui/pieceflow';
import { peopleFx } from './ui/peoplecard';
import { joinAlliance, notify } from './core/bonds';
import { canEnterStrategyRoom, heroLeftStrategyRoom, openStrategyRoom, reopenStrategyMenu, runStrategy } from './ui/strategy';
import { makerSplash } from './ui/splash';
import { bootCheck, installWatch, takeResume } from './app/recover';
import { crashNotice, installCrashLog } from './app/crashlog';
import { loadImages, pinImages, setFieldGate } from './ui/loading';
import { castLockedNow, syncSecondCast, takeCastDue, unlockCastBy } from './app/castUnlock';
import { loadLang } from './i18n/i18n';

if (window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) document.body.classList.add('touch');
document.body.dataset.channel = CHANNEL;

initStage();
watchText(document.body);
installMultiTap();
installErrorScreen(__APP_VERSION__);
installWatch();
applyUiAssets();
// 暗転を明ける前に、映す館内の部屋の絵がそろうのを待つ（ui/loading.ts、scenes/FieldScene.ts の viewReady）
setHeroGenderSource(() => G.state?.hero.gender);
setHeroNameSource(() => (G.state ? [...new Set([G.state.hero.name, shortName(G.state, 'hero')])] : []));
setTwinGapSource(() => (G.state ? twinGap(G.state) : null));
// 館内の上の帯・操作ボタン・アイコン・会話の札など、館内に重ねる小さな UI の絵（合わせて 2MB ほど）も、起動した時に読み始め、
// 読み終わるまで館内を明けない（2026-12-10 本人の指摘：後からポンポン出てくる。通信を遅くした点検 scripts/audit-popin.cjs で、
// 初めて館内に出た時に上の帯・アイコン・移動の操作・知らせの札が暗転の後に出ていた）。ふつうはタイトルの間に読み終わる
const FIELD_UI = /^ui\/(v11\/field|v11\/common|control|talk|button)\/|^ui\/panel\/(hud|nameplate|window|dialogue)\.|^ui\/icons\/(nb_bell|timer|map|notebook|piece_gold|piece|medal)\./;
let fieldUiReady = false;
const fieldUi = availableAssets().filter((f) => FIELD_UI.test(f)).map((f) => `${import.meta.env.BASE_URL}assets/${f}`);
pinImages(fieldUi);
void loadImages(fieldUi).then(() => { fieldUiReady = true; });
setFieldGate(() => !G.state || !G.fieldVisible || !G.field || (G.field.viewReady() && fieldUiReady));
// ロード画面の書体（「Loading…」の字だけの 2KB の版）を先に読んでおく。初めて出した時に別の書体で出ないように
void document.fonts?.load('italic 500 24px "FC Loading"', 'Loading.').catch(() => undefined);
// 題名の字も先に読む（読み終わる前に題名が出ると、途中で字の形が変わって見える）
for (const c of ['題', 'A']) void document.fonts?.load('600 24px "FC Title"', c).catch(() => undefined);
Sound.init(G.meta.settings.bgm, G.meta.settings.se, G.meta.settings.voice);
screens.initSettings();
// 追加ボイス：主人公に裏切られたことに本人が気づいた時だけ、その人の声を鳴らす
setInterval(() => {
  // 別の人の台詞が出ている間は鳴らさない（その人の声が、別の台詞に重なって聞こえる。2026-12-24）
  for (const b of drainBetrayals()) if (!document.querySelector('.dlg-screen') && b.traitor === 'hero' && b.aware && G.state?.actors[b.victim]?.alive) playVoice(b.victim, 'betrayal');
}, 500);

G.ui = {
  playStory: screens.playStory,
  showCg: screens.showCg,
  hudShow: screens.hudShow,
  hudUpdate: screens.hudUpdate,
  hudMatch: screens.hudMatch,
  hudLog: screens.hudLog,
  openMenu: () => screens.openMenu(),
  talkTo,
  playMatch,
  rulesScreen: screens.rulesScreen,
  rankingScreen: screens.rankingScreen,
  eliminationScreen: screens.eliminationScreen,
  endingScreen: screens.endingScreen,
  boardScreen: screens.boardScreen,
  dayCard: screens.dayCard,
  playLimitScreen: screens.playLimitScreen,
  showInspect: screens.showInspect,
  rescueFlow,
  ceremony: ceremonyScreen,
  opening: openingScreen,
  handout: handoutScreen,
  introduction: introductionEvent,
  strategy: runStrategy,
  strategyRoom: openStrategyRoom,
  canEnterStrategyRoom,
  heroLeftStrategyRoom,
  reopenStrategyMenu,
};

// UI の操作音（ボタンの種類で音を変える）
// ボタン自身が音を鳴らした時（職業のカード・次へ など）は、共通の音を重ねない（2026-12-05、二重に鳴っていた）
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement | null)?.closest?.('button');
  if (!b || (b as HTMLButtonElement).disabled || b.dataset.key) return;
  // 2026-12-05 本人の実機「はじめから・確認のはじめから で SE が鳴っていない」：ふつうのボタンと危険のボタンは 'click' だったが、
  // click の音は小さく短い（平均 -26dB、さらに 0.6 倍）ので、iPhone のスピーカーではほぼ聞こえなかった。
  // 決める（primary・danger）＝confirm、やめる・戻る・閉じる＝back、そのほか＝select（聞こえる大きさに上げる）
  const label = (b.textContent ?? '').trim();
  const cancel = isCloseLabel(label) || label === t('common.back') || label === '戻る' || label === 'いいえ';
  if (cancel) Sound.tapSe('back');
  else if (b.classList.contains('btn-primary') || b.classList.contains('btn-danger')) Sound.tapSe('confirm');
  else Sound.tapSe('select', 2.2);
}, true);
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && document.querySelector('.layer:not(.layer-passive)')) Sound.se('select');
});
void uiKey;

// 主人公の見た目は選んだ職業で変わる（assets/registry.ts の charFolder。2026-12-04 本人）
// 自分の絵がまだ無い職業（オタク・廃人、2026-12-08）は、借りる先の職業の絵を使う
bindHeroJob(() => {
  const j = G.state?.flags.heroJob;
  if (typeof j !== 'string') return null;
  return hasHeroJobArt('m', j) || hasHeroJobArt('f', j) ? j : jobArtId(j);
});

// 主人公の個室の私物も職業で変わる（world/furniture.ts の bedroomOwner。2026-12-15）。一式の無い職業は base の職業、それも無ければ男女共通の物
bindBedroomHeroJob(() => {
  const j = G.state?.flags.heroJob;
  if (typeof j !== 'string') return [];
  const base = HERO_JOBS.find((x) => x.id === j)?.base;
  return base ? [j, base] : [j];
});

/** 確認用：?msaa=1 で、描画面の多重サンプリングと stencil を前の設定（有効）に戻す（見比べ用） */
const MSAA_CHECK = new URLSearchParams(location.search).get('msaa') === '1';
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: window.innerWidth,
  height: window.innerHeight,
  backgroundColor: BACKGROUND_COLOR,
  // 高精細描画: 端末の実解像度で描き、全画面のピクセル化や拡大フィルターは使わない
  antialias: true,
  // 描画面の多重サンプリング（MSAA）と型抜き用の面（stencil）は使わない（2026-12-06、iPhone ごと再起動した件）。
  // 絵は全部テクスチャで、端末の 3 倍の解像度で描いているので、MSAA を切っても見た目は変わらない（scripts/check-msaa.cjs で見比べ）。
  // 3 倍の画面（2796×1290）では、MSAA の 4 倍の面と stencil だけで GPU のメモリを 100MB 以上使い、毎コマの書き込みも増える。
  // stencil は Phaser 4 の Stencil 部品だけが使い、このゲームでは使っていない。確認用に ?msaa=1 で元の設定に戻せる
  render: { antialiasGL: MSAA_CHECK, stencil: MSAA_CHECK },
  pixelArt: false,
  roundPixels: false,
  scale: { mode: Phaser.Scale.NONE },
  // 画面上のボタンや HUD への操作を、フィールドへのタップとして拾わない
  input: { keyboard: false, windowEvents: false },
  audio: { noAudio: true },
  scene: [BootScene, FieldScene],
});
installNativeResolution(game);
installCrashLog(() => game.canvas);
// 見た目が変わらないコマは描き直さない（電池・発熱対策。display/renderGate.ts）
installRenderGate(game, {
  motionKey: () => (game.scene.getScene('Field') as FieldScene | null)?.motionKey?.() ?? 0,
  covered: () => {
    // 不透明な背景の画面（.overlay.solid）が開いている：フィールドは全く見えない
    // 競技の画面（.match）も全画面の不透明な画面（2026-12-06：アセンブルパズルの裏で館内を毎秒十数〜60 回描き続けていた）
    // 縦向きの「横向きに」の案内の間も館内は見えない（2026-12-07）
    if (portraitHold()) return 'opaque';
    // インサイトの全画面のチャットも館内を覆い切る（2026-12-07 本人の実機「全画面にしたら落ちる」）
    if (document.querySelector('#ui > .layer.open.overlay.solid, #ui > .layer-ghost, #ui > .layer.open.match, .cin-chat-full')) return 'opaque';
    return anyModal() ? 'dim' : 'none';
  },
});

async function boot(): Promise<void> {
  await screens.langReady;
  for (;;) {
    // タイトルへ戻るたびに新しい版を確認し、あれば入れ替える（プレイ中には読み込み直さない）
    if (!isNative && (await applyUpdateIfAny())) return;
    // 「この場面の始めから」などで読み込み直した直後は、タイトルを挟まずに続きから開く（app/recover.ts）
    const resume = takeResume();
    if (!resume) await makerSplash();
    // 優勝した難易度の 2 周目の人を解放して知らせる（大会が終わると読み込み直してここへ来る。前の版で優勝していた・結末の画面で閉じた時も）
    syncSecondCast();
    const title = resume ? null : screens.titleScreen();
    // 前回落ちていたら、どの場面だったかを知らせる（試遊版だけ。app/crashlog.ts）
    if (title) void crashNotice();
    const choice = title ? await title : 'continue';
    let state: GameState | null = null;
    if (choice === 'continue') {
      const loaded = loadGame();
      if (!loaded) {
        await alertDialog(t('title.loadFailTitle'), t('title.loadFail'));
        continue;
      }
      if (loaded.fromBackup) await alertDialog(t('title.backupTitle'), t('title.backup'));
      state = loaded.state;
      // 英語で始めたインサイトの途中で日本語に替えて閉じていた時：問題の一式が英語なので、先に読み込む
      if ((state.match?.state as { lang?: string } | undefined)?.lang === 'en') await loadLang('en').catch((e) => console.error('[lang] 読み込めない', e));
      // 朝の番組などの「見終わるまで留める」長い保留（ゲーム内で何十時間も先）は、場面の途中で閉じると解けないまま残る。
      // 読み込んだ時は解く（2026-12-21 通しの確認：番組の後の反応の間に閉じて続きから始めると、スクリーンの前の 4 人が昼まで立ったままだった）
      for (const a of Object.values(state.actors)) if (a.id !== 'hero' && (a.busyUntil ?? 0) > state.simTime + 600_000) a.busyUntil = state.simTime;
      if (resume && resume !== '1') toast(resume, 'good', 4200);
      if (!(await bootCheck(state))) return;
    } else if (choice === 'new') {
      const opt = await screens.newGameScreen();
      if (!opt) continue;
      deleteSave();
      // DAY1 は新しい流れ（自己紹介 → アセンブルパズル → 交流 → クラウン・ゲート）
      // 初回ロックの参加者（まだ解放していない人）は抽選に入れない（app/castUnlock.ts、2026-12-16）
      state = useNewDay1(newGame({ gender: opt.gender, name: opt.name, difficulty: opt.difficulty, castMode: 'random', cast: opt.cast, locked: castLockedNow(), must: opt.cast ? [] : takeCastDue() }));
      // 職業は参加者登録で選ぶ（2026-12-04 本人）。オープニングでは一言だけ言う
      state.flags.heroJob = opt.job;
    } else if (import.meta.env.VITE_CHANNEL !== 'product') {
      // 製品版ビルドではこの分岐ごと取り除かれ、開発者メニューのコードは含まれない
      const { devMenu } = await import('./dev/devmenu');
      state = await devMenu();
      if (!state) continue;
    }
    if (!state) continue;
    adoptCast(state);
    setHeroGender(state.hero.gender);
    G.state = state;
    await runGame();
    // 大会が終わってタイトルへ戻る時も、手帳の「タイトルへ戻る」と同じく読み込み直す。
    // 続けて次の大会を始めると、前の大会の時計で覚えた物（さっき見た人・次に独り言を言う時刻・付きまとう時刻など）が残り、
    // 2 周目の館で立ち話や出来事がほとんど起きなくなっていた（2026-12-24）
    location.reload();
    return;
  }
}
// オフライン用 Service Worker（Capacitor アプリ内では不要なので登録しない）
const isNative = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
if (!isNative) {
  void purgeOldCaches();
  watchUpdates();
}
if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __fc?: unknown }).__fc = { G, renderStats, field: () => game.scene.getScene('Field'), Input, Sound, layer: () => ({ top: topLayer()?.name ?? null, modal: anyModal(), all: layerHolds() }), sim: { placeIn, placeHome, setPathTo, setRouteTo, gatherAt, seatActor, assignCell, standAll, furnitureOf, nearbyAction, enterDoor, collisionOf }, rooms: ROOMS, marks: { inspectBox, inspectMark, inspectsOf }, art: { headCrop, bust, setBust, face, setHeroGender }, voice: { clip: voiceClip, play: playVoice }, meeting: { walkToMeeting, settled: meetingSettled }, reception: { recState, reserveQueue, queueIndex, QUEUE_TILES, SERVICE_TILE }, core: { applyMainResult, endDay, issueMedal, applyRescue, forgoRescue, provisional, transfer, notify, brainEvent: onBrainEvent }, bonds: { joinAlliance }, learn, after: { afterOf, noteCoop, recordMainAftermath, recordPrisonAftermath, moveToHouses, wingWalk, mealAftermath }, toilet: { requestLeave }, fillLine, life: { prisonRequests, runMerge, chooseAlarm, eveScene, farewellScene, missScene, sneakCallScene, morningLeft, eliminate }, talk: talkTo, castUnlock: { unlockCastBy, castLockedNow, syncSecondCast, takeCastDue }, ui: { openNotices, hudTitle: fitHudTitle, openMenu: screens.openMenu, pieceFly, pieceDialog, askNumber, allianceFx, dayCard: screens.dayCard, peopleFx }, audit: () => import('./dev/auditHooks') };
void boot();

if (!isNative && 'serviceWorker' in navigator) registerSW({ immediate: true, onNeedReload: onServiceWorkerUpdated });
