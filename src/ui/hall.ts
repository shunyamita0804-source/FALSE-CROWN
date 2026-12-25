/**
 * 競技中の「会場の時間」（新しいクラウン・マッチの共通の作り。本人の方針 2026-11-29）。
 *
 * - 競技の段階が hall の間は、競技の画面を閉じて大会競技場（ホール）を歩く。NPC も会場を動き、近づいて話しかけてくる。
 * - 情報交換・協力の相談・取引は、その人との会話で行う（競技ごとのコマンドは HallHooks.talk）。相談室へ誘えば複数人で話せる。
 * - ホールのスクリーンを調べると、競技の操作画面（相場や盤面）が開く。閉じれば会場へ戻る。
 * - 制限時間は競技の段階の時間（matchui の計時）。準備完了で短縮できる。時間が来たら会話を切り上げ、操作に集中する段階へ進む。
 * - 練習卓（大会の写し）では使わない（競技の画面だけで遊ぶ）。
 */
import type { TalkHead } from './talkcard';
import { countdownSe } from '../audio/countdown';
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import type { MatchSlot } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { moveActor, speedOf } from '../world/sim';
import { clearMeetingRooms, isMeetingRoom } from '../world/meeting';
import { buriedStack, button, choose, clear, clockPaused, closeLayer, confirmDialog, fmtTime, h, openLayer, setText, topLayer, type Layer } from './dom';
import { face, icon } from './art';
import { screenRect } from './worldscreen';
import { shortName } from '../core/state';
import { clearReception, setDeskSession, tickReception } from '../world/reception';
import type { DeskHooks } from './desk';
import './hallside.css';
import { fitHudTitle } from './hudsub';

/** 会話の中で使える部品（talk.ts が渡す） */
export interface HallTalkApi {
  /** 相手の台詞として出す */
  say(text: string, expr?: string): void;
  /** 会話を閉じる */
  close(): void;
  /**
   * 今の台詞を読み終えて、画面を押すまで待つ（2026-12-16 本人「会って話した時にタップしてセリフが次に行くように。自動でしかも早く進むから何言ってるか分からない」）。
   * 会話が閉じられた時もそこで終わる。無い所（古い呼び出し元）は少し待つだけ
   */
  next?(): Promise<void>;
  /** 会話がもう閉じている（読むのを待つ間に段が替わった）。続きの窓を開く前に見る */
  closed?(): boolean;
}

/**
 * 会話の札。head があれば、全競技共通の 4 つの見出し（聞く／伝える／頼む・組む／約束）の下にまとめて出す（ui/talkcard.ts）。
 * head の無い物（「持ちかけられた話に答える」など）は、見出しの前にそのまま出す。hint は使えない理由
 */
export interface HallCommand { label: string; icon?: string; run: (api: HallTalkApi) => void | Promise<void>; disabled?: boolean; head?: TalkHead; hint?: string }

export interface HallHooks {
  /** 上の帯の題（例：第 2 期　相談） */
  title(): string;
  /** 残り時間の書き方（無ければ 2:59 の形）。クラウン・ゲートは「開始まで 2分59秒」 */
  /** 会話の回数に上限がある会場：会話の間も帯に出す「会話 あと3回」（会場の上の帯は会話の間は隠れる） */
  talkLeft?(): string;
  timeText?(left: number): string;
  /** 制限時間の無い会場の時間。残り時間の帯と秒読みを出さず、つぶやきも止めない */
  noClock?: boolean;
  /** スクリーンのボタンの文字（無ければ共通の文字） */
  screenLabel?: string;
  /** スクリーンのボタンを主なボタンとして大きく出す（クラウン・ゲートの「門を選ぶ」） */
  screenPrimary?: boolean;
  /** 帯にスクリーン（盤面）のボタンを出さない。手は会場の机まで歩いて行って決める（クラウン・ハイスト、2026-12-01 本人「相談→机に行き実行」） */
  screenAtTable?: boolean;
  /** 帯に出す今の自分の選択（例：あなたの選択：赤）。cls は色の印 */
  pick?(): { label: string; cls: string } | null;
  /** 締切が近いのに手を決めていない時の催促（帯の一行目に出し、スクリーンのボタンを光らせる） */
  urge?(left: number): string | null;
  /** 準備完了の確認の文（無ければ共通の文） */
  readyText?: string;
  /**
   * 右下の操作を縦一列にそろえる（2026-12-12 本人：クラウン・ゲート「縦一列にして統一感」）。
   * 上から card（今のラウンドの条件など、いつも見せる札）→ 情報 → スクリーンのボタン（最終決定。いちばん目立つ）。
   * 準備完了は帯に出さず、スクリーンの中の「決定」で行う（readyInScreen）。screenLabelNow は今のボタンの文字（決定済みなど）
   */
  sideStack?: { card?: () => { key: string; build: () => HTMLElement } | null; screenLabelNow?: () => { label: string; done?: boolean }; actions?: { label: string; run: () => void; show: () => boolean; cls?: string }[];
    /** 並びを右下の行動ボタンの左に横に置く（2026-12-16 本人：ゲートは常時のコマンドを「情報」だけにして、行動ボタンの左の空いた床の上へ） */
    bottom?: boolean };
  /** ひとりごと（試作）：その人が今つぶやく台詞（無ければ null）。会場が、近くの 1 人ずつ、間をあけて頭の上に出す */
  murmur?(id: NpcId): string | null;
  /** NPC が話しかけに来るのを待つ時間（ミリ秒）。quietStart は段階の始め、quietGap は会話の後（無ければ 1.5 秒・4 秒） */
  quietStart?: number;
  quietGap?: number;
  /** スクリーン（競技の画面）を開いてよいか。開けない時は理由を出して false（インサイトは自分のチームの会議室の中だけ） */
  screenGuard?(): boolean;
  /** 準備完了の前の確認。'screen' はスクリーンを開く、'cancel' はやめる、'ok' はそのまま準備完了 */
  readyGuard?(): Promise<'ok' | 'screen' | 'cancel'>;
  /** 帯の下の短い案内（届いた誘いなど）。3 行まで。queued は「話したそう」と出している人（重ねて書かない） */
  notes(queued?: NpcId[]): string[];
  /** NPC を動かす（毎フレーム） */
  move(dt: number): void;
  /** 主人公の近くまで来て、話したがっている人（exclude はもう「話したそう」と出している人）。会話は自動では開かない */
  approach(exclude?: NpcId[]): NpcId | null;
  /** その人の話がまだ意味を持つか（届け終えた・場面が変わった呼びかけは消す）。無ければ消さない */
  wants?(npc: NpcId): boolean;
  /** 短い作戦の記録（主人公が実際に聞いた提案と返事だけ）。無い競技では出さない */
  record?(): { who: CharId; text: string; state: string }[];
  /** 「情報・約束」の一覧を開く（クラウン・ゲート。あると record の代わりに帯へ出す）。閉じても選択や会話の状態は変えない */
  info?(): Promise<void>;
  /** その NPC との会話のコマンド */
  talk(npc: NpcId): HallCommand[];
  /** 会話を開いた時のあいさつ（競技に合った一言と顔）。無ければ生活のあいさつ（ui/talk.ts） */
  greet?(npc: NpcId): { text: string; expr?: string } | null;
  /** NPC から話しかけてきた時、会話を開いた直後に出す話（申し出など） */
  opening?(npc: NpcId, api: HallTalkApi): Promise<void>;
  /** この人が、いま主人公に持ちかけている話があるか。あれば主人公から話しかけた時も、あいさつの後すぐに opening を始める */
  hasOpening?(npc: NpcId): boolean;
  /**
   * 会議室（相談室 A/B/C）に入った（扉を通った）・卓の席に座った。これが無い競技では、会議室の扉は通れない。
   * via は入り方（'door'＝扉から入った、'seat'＝席に座った・卓の行動ボタン）。省くと前と同じ（扉でも開く）
   */
  room?(roomId: string, via?: 'door' | 'seat'): Promise<void>;
  /** 会議室の扉を通ってよいか（入れない時は理由を出して false） */
  canEnterRoom?(roomId: string): boolean;
  /** 主人公が会議室から出た */
  leaveRoom?(roomId: string): void;
  /** 会議室にいる時に、相談メニューを開き直す（帯の「相談メニュー」） */
  reopenRoom?(): void;
  /** 管理人の窓口（受付室）を開く競技は、売るものを渡す（ui/desk.ts）。あると、ホールと受付室の間の扉を通れる */
  desk?: DeskHooks;
  /**
   * 受付台（受付係）に話しかけた時に、窓口の列に並ばず、すぐこれを開く（クラウン・ゲートの門を選ぶ大画面。2026-12-16 本人
   * 「門を選ぶのは受付室に固定。受付嬢に話すと大画面に今の門の情報、その下に赤・青・白のボタン」）。締切の前に並んで間に合わない、を作らない
   */
  reception?(): Promise<void>;
  /** 準備完了（この段階の自分の操作を終える） */
  ready(): void;
  /** 準備完了にしているか（締切の前なら取り消して続けられる） */
  isReady?(): boolean;
  /** 準備完了を取り消す */
  unready?(): void;
  /** まだ準備完了でない、ほかの人の数 */
  waitingFor?(): number;
  /** 準備完了の後の「ほかの◯人を待っています」の文を差し替える（ゲートは「登録」。2026-12-16） */
  waitingText?(n: number): string;
  /** 帯に「準備完了」を出さない（クラウン・クエスト：実時間の競技で、終わりは鍵 3 つかギブアップ） */
  noReady?: boolean;
  /** 会議室の卓の行動ボタンの文字（無ければ「作戦」「卓で作戦を話す」）。インサイトは「相談」「相談の画面を開く」 */
  tableAct?: { act: string; prompt: string };
  /** 歩く場所の今の行動（右下の丸い行動ボタンに出す。ラスト・サバイバルの小部屋の「調べる」「横になる」。2026-12-14 本人） */
  fieldAct?(): { act: string; prompt: string; run: () => void; /** 札の左の絵（無ければ「調べる」の絵） */ icon?: string } | null;
  /** 席に着く行動。fieldAct と違い、話せる相手がいればそちら（「話す」）が先（サバイバルの卓のまわり。2026-12-24） */
  seatAct?(): { act: string; prompt: string; run: () => void } | null;
  /** 主人公が離れていても、今すぐ話しかけてくる人か（サバイバル：同じ卓に座っている。2026-12-24） */
  talkNow?(id: NpcId): boolean;
  /** 今は「準備完了」を隠す（インサイト：相談の間は画面の中で進むので、帯の準備完了は意味が無い） */
  hideReady?(): boolean;
  /** スクリーンのボタンを隠す時（インサイト：問題の合間は順位をホールの大型スクリーンに映すだけ。2026-12-03 本人） */
  screenHidden?(): boolean;
  /** 競技の決着はついたが、会場でまだ見せる物がある（ラスト・サバイバルの最後の夜の一言）。true の間は会場を片付けない */
  holding?(): boolean;
  /** 会場の時間が終わった時（段階が会場でなくなった・競技が終わった） */
  dispose?(): void;
  /** 話がある NPC が主人公の隣まで来たら、自分から会話を始める（主人公が止まっていて、何も開いていない時だけ。インサイト。2026-12-04 本人「話したそう、で待つだけでなく話しかけてきてほしい」） */
  autoTalk?: boolean;
  /** 歩いている時に、いつも出しておく小さなボタン（インサイトの「全体順位」「チーム」。2026-12-04 本人）。show が false の間は隠す */
  extras?: { label: string; run: () => Promise<void>; show?: () => boolean; cls?: string; icon?: string }[];
  /** 会場の物を調べた（data の inspects の event が quest_ で始まる物。app/game.ts の inspect） */
  inspect?(event: string): Promise<void>;
  /** 会場の中の扉を通ってよいか（クラウン・クエストの広場と A・B・C 室の間） */
  door?(from: string, to: string): boolean;
  /** 会場の時間が終わった（開いている装置の画面を閉じる、床の絵を消す） */
  finish?(): void;
  /**
   * 待つだけの時間（自分の番は終わり、ほかを待つだけ）。返す間は、左上の小さな札で 10 秒数えてから go を呼ぶ
   * （2026-12-11 本人「答えきったら／死んだら、自然に 10 秒からカウントダウンして次へ」）。
   * 会話・画面・個別チャットを開いている間は止め、閉じたら残り 5 秒以上から続ける。「待つ」で、その待ちの間は数えない（「早送り」でいつでも進める）。
   * key が変わると数え直す。what は「答え合わせ」など行き先（「あと 10 秒で{what}へ」）、how は進め方の添え書き（「ほかのチームは早送り」）
   */
  /** silent：帯を出さずに、数え終わったら黙って進める（ラスト・サバイバル。12-14 本人「すぐ進む・待つはいらない」） */
  idleSkip?(): { key: string; what: string; how?: string; go: () => void; silent?: boolean } | null;
  /** 主人公の歩く速さ（無ければいつもの速さ）。PANDEMIC ARK 新の追いかけっこは全員同じ速さ（2026-12-12） */
  heroSpeed?(): number;
}

export interface HallCtx {
  slot: MatchSlot;
  hooks: HallHooks;
  /** スクリーン（競技の操作画面）を開く。閉じるまで待つ */
  screen: () => Promise<void>;
}

let panelLayer: Layer | null = null;

const TALK_LAYERS = ['talk', 'strategyRoom', 'hallRoom', 'choose', 'confirm', 'hallScreen'];

export function closeTalkLayers(): void {
  for (let i = 0; i < 6; i++) {
    const top = topLayer();
    const shut = top?.onCancel ?? top?.onExpire;
    if (!top || !TALK_LAYERS.includes(top.name) || !shut) break;
    shut();
  }
  // 次の段階の画面（対戦の画面など）が先に上へ開いていると、会話と選ぶ窓がその下に残り、次のラウンドで前の相手の窓が出ていた（12-24 通し、DAY5）
  for (let i = 0; i < 6; i++) {
    const l = buriedStack(['talk', 'strategyRoom', 'hallRoom'], TALK_LAYERS)[0];
    const shut = l?.onCancel ?? l?.onExpire;
    if (!shut) break;
    shut();
  }
}

/**
 * 会場の時間を始める。over() が true になったら（時間切れ・準備完了・段階が変わった）会話を切り上げて終わる。
 * left() は残り時間（ミリ秒）、total は段階の時間。
 */
export function runHall(slot: MatchSlot, hooks: HallHooks, opts: { left: () => number; total: number | (() => number); over: () => boolean; screen: () => Promise<void> }): Promise<void> {
  const s = G.state!;
  return new Promise((resolve) => {
    const ctx: HallCtx = { slot, hooks, screen: () => (hooks.screenGuard && !hooks.screenGuard() ? Promise.resolve() : opts.screen()) };
    const titleEl = h('span', { class: 'strat-slot' });
    const timeEl = h('b', { class: 'strat-time' });
    const gauge = h('div', { class: 'strat-gauge' }, h('i'));
    const note = h('div', { class: 'strat-note' });
    let done = false;
    let busyScreen = false;
    const openScreen = async () => {
      if (busyScreen) return;
      if (hooks.screenGuard && !hooks.screenGuard()) return;
      busyScreen = true;
      try { await opts.screen(); } finally { busyScreen = false; render(); }
    };
    const screenBtn = button(hooks.screenLabel ?? t('hall.screen'), () => void openScreen(), { small: !hooks.screenPrimary, kind: hooks.screenPrimary ? 'primary' : undefined, cls: `hall-screen-btn${hooks.screenPrimary ? ' main' : ''}` });
    if (hooks.screenAtTable) screenBtn.style.display = 'none';
    const pickEl = hooks.pick ? h('span', { class: 'hall-pick' }) : null;
    const ready = button(t('hall.ready'), async () => {
      if (hooks.isReady?.()) { hooks.unready?.(); render(); return; }
      if (hooks.readyGuard) {
        const r = await hooks.readyGuard();
        if (r === 'screen') { void openScreen(); return; }
        if (r === 'cancel') return;
      }
      if (!(await confirmDialog(t('hall.readyTitle'), hooks.readyText ?? t('hall.readyText'), { ok: t('hall.readyOk'), cancel: t('common.cancel'), pauses: false }))) return;
      hooks.ready();
      render();
    }, { kind: hooks.screenPrimary ? undefined : 'primary', small: true, cls: 'hall-ready' });
    if (hooks.noReady) ready.style.display = 'none';
    const menuBtn = button(t('strat.menu'), () => hooks.reopenRoom?.(), { small: true, cls: 'strat-menu-btn' });
    let busyInfo = false;
    const openInfo = async () => {
      if (busyInfo) return;
      busyInfo = true;
      try { await hooks.info!(); } finally { busyInfo = false; render(); }
    };
    const recBtn = hooks.info
      ? button(t('hall.info'), () => void openInfo(), { small: true, kind: 'ghost', cls: 'hall-rec-btn hall-info-btn' })
      : hooks.record ? button(t('hall.rec'), () => void openRecord(), { small: true, kind: 'ghost', cls: 'hall-rec-btn' }) : null;
    /** 話したそうにしている人（会話を自動では開かない。押すか、自分で近づいて話す。本人承認の仕様 2026-11-30 §5） */
    const waiting: NpcId[] = [];
    const waitsEl = h('div', { class: 'hall-waits' });
    const talkWith = (npc: NpcId) => {
      if (topLayer() || G.heroBusy || busyScreen || done) return;
      const i = waiting.indexOf(npc);
      if (i >= 0) waiting.splice(i, 1);
      void G.ui.talkTo(npc, { match: slot, hallOpening: true } as never).then(() => { autoGap = 5000; render(); });
    };
    const openRecord = async () => {
      const list = hooks.record?.() ?? [];
      const body = list.length
        ? h('div', { class: 'hall-log-list' }, list.map((r) => h('div', { class: 'entry' }, face(r.who), h('div', { class: 'col', style: 'gap:2px' }, h('span', { class: 'small' }, r.text), h('b', { class: 'small gold' }, r.state)))))
        : h('div', { class: 'dim' }, t('hall.recNone'));
      await choose(t('hall.rec'), h('div', null, h('div', { class: 'dim small', style: 'margin-bottom:6px' }, t('hall.recNote')), body), [{ label: t('common.close'), value: true }], { pauses: false, cancel: true });
    };
    // 画面の上は、いつもの帯 1 本だけ（2026-12-03 本人：上に並んだ「端末を見る」「門を選ぶ」などで本当の画面が見えない）。
    // 競技の時計（段階と残り時間）は帯の「次の予定」の欄に入れ、操作のボタンは右下の行動ボタンの上に縦に並べる。
    // 案内・催促・「話したそう」は左上に小さく出す。届いた案内は数秒の通知にして消す（催促と「話したそう」は残す）
    const toastEl = h('div', { class: 'hall-toast' });
    const clock = h('div', { class: 'hud-match' }, titleEl, timeEl, gauge);
    let busyExtra = false;
    // 競技の補助の操作（インサイトの個別チャット・全体の順位・チーム）は、画面の右端に小さな札で縦に並べる
    // （12-04 本人の実機「コマンドが画面の真ん中を塞いで見にくい」。押せばすぐ開く。隠すと見つけにくいので畳まない）
    const extraBtns = (hooks.extras ?? []).map((x) => {
      const el = h('button', { class: `hall-quick-btn hall-extra-btn${x.cls ? ` ${x.cls}` : ''}`, type: 'button', onclick: () => {
        if (busyExtra || topLayer() || G.heroBusy) return;
        Sound.se('select');
        busyExtra = true;
        void x.run().finally(() => { busyExtra = false; render(); });
      } }, x.icon ? icon(x.icon, 'hall-quick-ic') : null, h('span', null, x.label));
      return { x, el };
    });
    const quick = h('div', { class: 'hall-quick' }, ...extraBtns.map((b) => b.el));
    const stack = hooks.sideStack;
    const cardEl = stack?.card ? h('div', { class: 'hall-side-card' }) : null;
    const subRow = stack ? h('div', { class: 'hall-side-sub' }, menuBtn) : h('div', { class: 'hall-side-sub' }, menuBtn, recBtn, ready);
    // 縦一列（ゲート）：札 → 情報 → 門を選ぶ。準備完了はスクリーンの中の「決定」
    // 札の下に、その時だけ出す操作（ゲートの「会議を開く」：組んだ仲間がいる間だけ）
    const actBtns = (stack?.actions ?? []).map((a) => ({ a, el: button(a.label, () => { if (topLayer() || G.heroBusy) return; Sound.se('select'); a.run(); render(); }, { small: true, cls: `hall-stack-act${a.cls ? ` ${a.cls}` : ''}` }) }));
    const side = stack ? h('div', { class: `hall-side stack${stack.bottom ? ' bottom' : ''}` }, cardEl, subRow, ...actBtns.map((b) => b.el), recBtn, screenBtn) : h('div', { class: 'hall-side' }, pickEl, subRow, screenBtn);
    // 待つだけの時間の 10 秒（idleSkip）。文字だけ書き換える（押している最中に作り直すと、押した指が外れる）
    const skipText = h('span', { class: 'hall-skip-text' });
    const skipGo = h('button', { class: 'hall-skip-btn go', type: 'button', onclick: () => { Sound.se('select'); skipFire(); } }, t('hall.skip.now'));
    const skipHold = h('button', { class: 'hall-skip-btn hold', type: 'button', onclick: () => { Sound.se('back'); skipHeld = true; render(); } }, t('hall.skip.hold'));
    const skipEl = h('div', { class: 'hall-skip' }, skipText, skipGo, skipHold);
    let skipKey = '';
    let skipLeft = 0;
    let skipHeld = false;
    let skipFired = '';
    let skipPaused = false;
    const skipFire = () => {
      const sk = hooks.idleSkip?.();
      if (!sk || skipFired === sk.key || done) return;
      skipFired = sk.key;
      sk.go();
      render();
    };
    const under = h('div', { class: 'hall-under' }, skipEl, note, toastEl, waitsEl);
    const el = h('div', { class: `hall-panel hall-v2${hooks.screenPrimary ? ' pick-first' : ''}` }, under, quick, side);
    /**
     * 左上の案内は、大型スクリーンに重なる間だけスクリーンの下へずらす（見出しの「第○ラウンド」に重なって読めなかった。2026-12-23 全競技の見切れの点検）。
     * 移動の操作（左下のスティック）にかかるほど案内が多い時は、いつもの位置のまま
     */
    const placeUnder = () => {
      const r = screenRect();
      const box = el.getBoundingClientRect();
      const k = box.height / (el.offsetHeight || 1);
      const u = under.getBoundingClientRect();
      const y = r && k ? (r.top + r.height - box.top) / k + 10 : 0;
      const hit = !!r && u.height > 0 && r.left < u.right && r.left + r.width > u.left;
      under.style.setProperty('--under-top', hit && y > 88 && y + u.height / k < 400 ? `${Math.round(y)}px` : '');
    };
    /** 一度出した案内（同じ文は二度通知しない） */
    const shown = new Set<string>();
    const toastQueue: string[] = [];
    let toastUntil = 0;

    /** 上の帯の競技の段階（「第1ラウンド／3　取る前の相談　あなた 0 点・4 位／7 人」など）が欄に入りきらない時は、後ろの分を右隣の欄に出して「…」で切らない（2026-12-23。ui/hudsub.ts） */
    let titleText = '';
    let titleFitted = false;
    let noteKey = '';
    const render = () => {
      const nextTitle = hooks.title();
      // 会議室へ入った直後など、欄の幅が後から変わって「…」になった時も詰め直す
      if (nextTitle !== titleText || !titleFitted || titleEl.scrollWidth > titleEl.clientWidth) {
        titleText = nextTitle;
        titleFitted = fitHudTitle(titleEl, nextTitle);
      }
      menuBtn.style.display = hooks.reopenRoom && isMeetingRoom(s.actors.hero.pos.room) && topLayer()?.name !== 'hallRoom' ? '' : 'none';
      const left = Math.max(0, opts.left());
      setText(timeEl, hooks.timeText ? hooks.timeText(left) : fmtTime(left));
      timeEl.classList.toggle('low', !hooks.noClock && left < 10_000);
      gauge.style.visibility = hooks.noClock ? 'hidden' : '';
      if (!hooks.noClock) countdownSe('hall', left);
      const total = typeof opts.total === 'function' ? opts.total() : opts.total;
      (gauge.firstChild as HTMLElement).style.transform = `scaleX(${total > 0 ? Math.max(0, Math.min(1, left / total)) : 0})`;
      // スクリーンのボタンの文字は段階で変わることがある（インサイト：休憩は順位、問題の間は相談の画面）
      if (!hooks.screenAtTable) screenBtn.style.display = hooks.screenHidden?.() ? 'none' : '';
      const lbl = stack?.screenLabelNow?.();
      const sl = lbl?.label ?? hooks.screenLabel ?? t('hall.screen');
      if (screenBtn.firstChild && screenBtn.firstChild.textContent !== sl) screenBtn.firstChild.textContent = sl;
      screenBtn.classList.toggle('decided', !!lbl?.done);
      for (const b of actBtns) b.el.style.display = b.a.show() ? '' : 'none';
      if (cardEl) {
        const c = stack!.card!();
        const k = c?.key ?? '';
        if (cardEl.dataset.key !== k) { cardEl.dataset.key = k; cardEl.replaceChildren(...(c ? [c.build()] : [])); }
        cardEl.style.display = c ? '' : 'none';
      }
      const isReady = !!hooks.isReady?.();
      if (!hooks.noReady) ready.style.display = hooks.hideReady?.() ? 'none' : '';
      setText(ready.firstChild as HTMLElement, t(isReady ? 'hall.unreadyBar' : 'hall.ready'));
      if (!hooks.screenPrimary) {
        ready.classList.toggle('btn-primary', !isReady);
        ready.classList.toggle('btn-secondary', isReady);
      }
      if (pickEl) {
        const p = hooks.pick!();
        setText(pickEl, p?.label ?? '');
        const cls = `hall-pick ${p?.cls ?? ''}`;
        if (pickEl.className !== cls) pickEl.className = cls;
      }
      const urge = hooks.urge?.(left) ?? null;
      screenBtn.classList.toggle('urge', !!urge);
      const n = isReady ? hooks.waitingFor?.() ?? 0 : 0;
      const wait = isReady ? (hooks.waitingText ? hooks.waitingText(n) : n > 0 ? t('hall.waiting', { n }) : t('hall.allSet')) : '';
      // 文が変わった時だけ作り直す（作り直すたびに、画面の並べ直しが走る）
      const noteNow = JSON.stringify([urge, wait]);
      if (noteNow !== noteKey) {
        noteKey = noteNow;
        clear(note);
        if (urge) note.append(h('div', { class: 'hall-urge' }, urge));
        if (isReady) note.append(h('div', { class: 'hall-wait' }, wait));
      }
      // 出したままの案内と同じ文は、下にもう1つ出さない（トラップ・ボックスの始まる前に、同じ文が2段に並んだ。12-25 通し）
      for (const l of hooks.notes(waiting)) if (!shown.has(l)) { shown.add(l); if (l !== urge) toastQueue.push(l); }
      const now = performance.now();
      if (now >= toastUntil) {
        const next = toastQueue.shift();
        toastEl.textContent = next ?? '';
        toastEl.classList.toggle('on', !!next);
        if (next) toastUntil = now + TOAST_MS;
      }
      // 意味を失った呼びかけは消す（届け終えた・脱落した）。同じ人は 1 つだけ
      for (let i = waiting.length - 1; i >= 0; i--) if (!s.actors[waiting[i]]?.alive || (hooks.wants && !hooks.wants(waiting[i]))) waiting.splice(i, 1);
      // 並びが変わった時だけ作り直す（押している最中に作り直すと、押した指が外れる）
      const key = waiting.slice(0, 3).join(',');
      if (waitsEl.dataset.key !== key) {
        waitsEl.dataset.key = key;
        clear(waitsEl);
        for (const id of waiting.slice(0, 3)) waitsEl.append(h('button', { class: 'hall-wait-chip', type: 'button', onclick: () => { Sound.se('select'); talkWith(id); } }, face(id), t('hall.wants', { name: shortName(s, id) })));
      }
      if (recBtn && !hooks.info) recBtn.style.display = (hooks.record?.().length ?? 0) ? '' : 'none';
      for (const b of extraBtns) b.el.style.display = b.x.show?.() === false || topLayer() ? 'none' : '';
      subRow.style.display = (stack ? [menuBtn] : [menuBtn, recBtn, ready]).some((b) => b && b.style.display !== 'none') ? '' : 'none';
      const sk = hooks.idleSkip?.() ?? null;
      const showSkip = !!sk && !sk.silent && sk.key === skipKey && skipFired !== sk.key && !skipPaused;
      skipEl.classList.toggle('on', showSkip);
      skipEl.classList.toggle('held', showSkip && skipHeld);
      if (showSkip) {
        const txt = (skipHeld ? t('hall.skip.held', { what: sk!.what }) : t('hall.skip.in', { n: Math.max(1, Math.ceil(skipLeft / 1000)), what: sk!.what })) + (sk!.how && !skipHeld ? t('hall.skip.how', { how: sk!.how }) : '');
        if (skipText.textContent !== txt) skipText.textContent = txt;
        const go = t(skipHeld ? 'hall.skip.ff' : 'hall.skip.now');
        if (skipGo.textContent !== go) skipGo.textContent = go;
      }
      placeUnder();
    };

    const finish = () => {
      if (done) return;
      done = true;
      hooks.finish?.();
      closeTalkLayers();
      for (const m of murmurs) { const a = s.actors[m.id]; if (a) a.bubble = undefined; }
      // 会議室に残っている人（主人公も）は、ホールの入口の前へ
      clearMeetingRooms(s);
      // 管理人の窓口を閉じ、受付室にいる人もホールへ
      if (hooks.desk) { setDeskSession(false); clearReception(s); }
      G.cutscene = null;
      G.hall = null;
      G.fieldActive = false;
      G.heroBusy = false;
      G.ui.hudMatch(null);
      G.ui.hudShow(false);
      if (panelLayer) closeLayer(panelLayer);
      panelLayer = null;
      hooks.dispose?.();
      resolve();
    };

    G.hall = ctx;
    if (hooks.desk) setDeskSession(true);
    G.fieldVisible = true;
    G.fieldActive = true;
    G.ui.hudShow(true);
    G.ui.hudMatch(clock);
    panelLayer = openLayer(h('div', null, el), { modal: false, name: 'hallPanel' });
    render();
    let acc = 0;
    /** 次に NPC が話しかけてよいまでの時間 */
    let quiet = hooks.quietStart ?? 1500;
    /** 自分から話しかけてくる（autoTalk）までの間。会話を閉じた後は 5 秒 */
    let autoGap = 0;
    // ひとりごと（試作）：主人公が会話や画面を開いていない時だけ、近くの 1 人が短くつぶやく。締切の前は出さない
    let murmurIn = 2500;
    const murmurs: { id: NpcId; left: number }[] = [];
    const murmured = new Map<NpcId, number>();
    const murmurTick = (dt: number, free: boolean) => {
      for (let i = murmurs.length - 1; i >= 0; i--) {
        murmurs[i].left -= dt;
        if (murmurs[i].left > 0) continue;
        const a = s.actors[murmurs[i].id];
        if (a) a.bubble = undefined;
        murmurs.splice(i, 1);
      }
      for (const [id, left] of murmured) { if (left - dt <= 0) murmured.delete(id); else murmured.set(id, left - dt); }
      murmurIn -= dt;
      if (murmurIn > 0) return;
      murmurIn = 5200 + Math.random() * 3600;
      if (!free || (!hooks.noClock && opts.left() < 20_000) || murmurs.length) return;
      const hero = s.actors.hero.pos;
      const near = (Object.keys(s.actors) as NpcId[])
        .filter((id) => (id as string) !== 'hero' && s.actors[id]?.alive && s.actors[id].pos.room === hero.room && !waiting.includes(id) && !murmured.has(id))
        .map((id) => ({ id, d: Math.abs(s.actors[id].pos.x - hero.x) + Math.abs(s.actors[id].pos.y - hero.y) }))
        .filter((x) => x.d <= 12)
        .sort((a, b) => a.d - b.d)
        .slice(0, 5);
      if (!near.length) return;
      const pick = near[Math.floor(Math.random() * near.length)].id;
      const text = hooks.murmur!(pick);
      murmured.set(pick, 30_000);
      if (!text) return;
      s.actors[pick].bubble = { text, until: s.simTime + 3600_000 };
      murmurs.push({ id: pick, left: 3400 });
    };
    G.cutscene = (dt: number) => {
      if (done) return;
      if (opts.over()) { finish(); return; }
      if (clockPaused()) { skipPaused = true; return; }
      const hero = s.actors.hero;
      moveActor(s, hero, dt, hooks.heroSpeed?.() ?? speedOf('hero'));
      // 管理人の窓口：受付室の待機列と受付の進行（中にいる NPC はここで歩く）
      if (hooks.desk) tickReception(s, dt);
      hooks.move(dt);
      // 話しかけに来た人：主人公が会話や画面を開いていない時だけ（開いている間は、近くで待つ）。
      // 会話を閉じた直後は 4 秒あける（続けて話しかけられて、歩けない・スクリーンを開けない、を防ぐ）
      // 話しかけに来た人は、会話を開かずに「話したそう」と出して待つ（会話中・画面を開いている間も、割り込まない）。
      // 次に誰と話すかは主人公が選ぶ。待っている会話を続けて自動で開くことはしない
      const free = !topLayer() && !G.heroBusy && !busyScreen;
      if (quiet > 0) quiet -= dt;
      else if (waiting.length < 3) {
        const npc = hooks.approach(waiting);
        if (npc && !waiting.includes(npc)) {
          waiting.push(npc);
          quiet = Math.min(hooks.quietGap ?? 4000, 6000);
          if (free) Sound.se('notice');
          render();
        }
      }
      // 隣まで来た人が自分から話しかける（会話を閉じた後は 5 秒あける）
      if (autoGap > 0) autoGap -= dt;
      else if (hooks.autoTalk && free && !hero.path.length && !hero.step && !hero.route.length) {
        const w = waiting.find((id) => nearHero(id, 2) || hooks.talkNow?.(id));
        if (w) { autoGap = 5000; Sound.se('notice'); talkWith(w); }
      }
      if (hooks.murmur) murmurTick(dt, free);
      if (hooks.idleSkip) {
        const sk = hooks.idleSkip();
        if (!sk) skipKey = '';
        else {
          if (sk.key !== skipKey) { skipKey = sk.key; skipLeft = SKIP_MS; skipHeld = false; skipPaused = false; }
          if (!free) skipPaused = true;
          else {
            if (skipPaused) { skipPaused = false; skipLeft = Math.max(skipLeft, SKIP_RESUME_MS); }
            if (!skipHeld && skipFired !== sk.key) {
              const before = skipLeft;
              skipLeft -= dt;
              if (Math.ceil(before / 1000) !== Math.ceil(skipLeft / 1000)) render();
              if (skipLeft <= 0) { skipFire(); if (done) return; }
            }
          }
        }
      }
      acc += dt;
      if (acc >= 200) { acc = 0; render(); G.ui.hudUpdate(); }
    };
  });
}

/** 帯の下の案内の通知を出しておく時間 */
const TOAST_MS = 4500;
/** 待つだけの時間の数え（idleSkip）：10 秒。会話などで止めた後は、残り 5 秒以上から続ける */
const SKIP_MS = 10_000;
const SKIP_RESUME_MS = 5000;

/** 主人公から n マス以内か */
export function nearHero(id: CharId, n = 1): boolean {
  const s = G.state!;
  const a = s.actors[id].pos;
  const b = s.actors.hero.pos;
  return a.room === b.room && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= n;
}

/** 段階の終わりの効果音 */
export function hallEndSound(): void {
  Sound.se('gong');
}
