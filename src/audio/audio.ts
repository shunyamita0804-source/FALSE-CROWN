import bgmTable from '../data/bgm.json';
/**
 * 音声の再生（仕様 v07）。BGM と効果音は別系統のゲインで音量を個別に設定する。
 * - 初回のユーザー操作後に再生を開始する（ブラウザの自動再生制限）
 * - 場面に応じた BGM 切り替えはフェードアウト→フェードイン。同じ曲の重複再生はしない
 * - アプリが非アクティブになったら停止し、復帰時に再開する
 * - 音量は WebAudio の GainNode で制御する（iOS は audio 要素の volume を変更できないため）
 * 素材の割当は BGM / SE の表だけで管理し、ロジック側は論理名で呼ぶ。
 */
const BASE = import.meta.env.BASE_URL;

export type BgmId = 'title' | 'opening' | 'introduction' | 'corridor' | 'room' | 'living' | 'living_room' | 'common' | 'lounge' | 'prison' | 'hidden' | 'match_main' | 'match_prison' | 'elimination'
  /** 談話室・玄関ホール（2026-12-05、遊戯室・書斎と同じ曲だったのを分けた） */
  | 'talk_room' | 'entrance_hall'
  /** 書斎（2026-12-19、ルール説明と同じ Sparkle だったのを分けた） */
  | 'study'
  | 'gather' | 'rules' | 'match_cg' | 'match_hs' | 'match_ob' | 'result' | 'morning' | 'morning2' | 'night'
  /** イベント用（個別ではなくカテゴリで使い回す。BGM 一覧 14〜19） */
  | 'ev_comic' | 'ev_warm' | 'ev_warm2' | 'ev_warm3' | 'ev_sad' | 'ev_tense' | 'ev_secret' | 'ev_resolve'
  /** 個室の会話（友好度が深い・さらに親密・秘密の取引）と、結果発表の勝ち負け、奈落への移送 */
  | 'room_warm' | 'room_deep' | 'room_secret' | 'result_win' | 'result_lose' | 'to_prison'
  /** リアリティ番組（朝の番組・告白部屋・合コン。app/tvshow.ts が始まりと終わりで切り替える）、奈落棟の夜、夜のリビング（2026-12-11 新曲） */
  | 'tv_show' | 'tv_confession' | 'tv_goukon' | 'prison_night' | 'night_living'
  /** PANDEMIC ARK の探索（match_ark）・会議・匿名投票 */
  | 'match_ark' | 'ark_council' | 'ark_vote'
  /** ラスト・サバイバル極寒（12-14）：共用部屋と卓・小部屋の探索・変電室・寝室の夜 */
  | 'ls_common' | 'ls_search' | 'ls_substation' | 'ls_night'
  /** DAY9 ポーカー・DAY10 砦（mainBgm が競技の id で自動で選ぶ）と、決勝の3競技（競技が替わる時に画面側が呼ぶ） */
  | 'match_pk' | 'match_fort' | 'match_fin_hb' | 'match_fin_mon' | 'match_fin_rush'
  /** 結末の場面：授賞・館を出る朝・5年後（真同盟の相方も続けて）・恋人との5年後・負けた帰りの車・ビター・バッド */
  | 'end_award' | 'end_leave' | 'end_future' | 'end_lover' | 'end_loss' | 'end_bitter' | 'end_bad';
export interface BgmDef { label: string; file: string; title: string; loop: boolean; xfade?: boolean; resume?: boolean; by: string; /** 曲ごとの音量の倍率（曲の大きさを揃えるため。scripts/level-bgm.py で測って書く） */ gain?: number }
/** 場面 → 音源の対応は src/data/bgm.json で管理する（差し替え手順は docs/bgm.md） */
export const BGM = (bgmTable as unknown as { scenes: Record<BgmId, BgmDef> }).scenes;
export const BGM_CREDITS = (bgmTable as unknown as { credits: Record<string, { name: string; url: string; license: string; perTitle?: string; /** 曲ごとの出典ページ（曲名 → URL） */ pages?: Record<string, string> }> }).credits;

/** 効果音の論理名 → 素材（複数ある場合は順に使い分ける） */
export const SE = {
  click: ['click_001'],
  select: ['select_001'],
  confirm: ['confirmation_001'],
  back: ['back_001'],
  error: ['error_004'],
  open: ['open_001'],
  close: ['close_001'],
  tick: ['tick_001'],
  gong: ['bong_001'],
  notice: ['question_001'],
  toggle: ['toggle_001'],
  phase: ['maximize_003'],
  result: ['glass_001'],
  drop: ['drop_002'],
  // 足音。Kenney の足音は 1 つの中に「コツ・コツ」と 2 回入っていて歩数と合わないので、1 回だけを切り出した（tools/se/step_se.py、2026-12-26）
  step: ['step_hit1', 'step_hit2', 'step_hit3', 'step_hit4', 'step_hit5'],
  doorOpen: ['doorOpen_1', 'doorOpen_2'],
  doorClose: ['doorClose_1', 'doorClose_2'],
  locked: ['metalLatch'],
  latch: ['metalClick'],
  page: ['bookFlip1', 'bookFlip2', 'bookFlip3'],
  bookOpen: ['bookOpen'],
  bookClose: ['bookClose'],
  coins: ['handleCoins', 'handleCoins2'],
  creak: ['creak1'],
  // 椅子から立つ・座る（2027-01-01、tools/se/chair_se.py で作った自作の音、仮）。creak は扉のきしみなので、席には使わない
  chairUp: ['chair_up1', 'chair_up2'],
  chairSit: ['chair_sit1', 'chair_sit2'],
  card: ['card-place-1', 'card-place-2', 'card-place-3'],
  cardSlide: ['card-slide-1', 'card-slide-2'],
  shuffle: ['card-shuffle'],
  chip: ['chip-lay-1', 'chip-lay-2', 'chip-lay-3'],
  chips: ['chips-stack-1'],
  chipsHit: ['chips-collide-1'],
  // 持ち主の他作品（ミストラルモンスターズ バトルカード）から複写した音。拡張子つきの名前は、その形式のまま読み込む
  alarm: ['alarm_clock_ring.mp3'],
  // 管理人の窓口（core/desk.ts）：払った時の呼び鈴と、効き目が出た時の音。tools/se/desk_se.py で作った自作の音（2026-12-01）
  deskBell: ['desk_bell'],
  deskEffect: ['desk_effect'],
  // インサイトの端末で撮るプロフィール写真のシャッター。tools/se/shutter_se.py で作った自作の音（2026-12-04）
  shutter: ['shutter'],
  // 奈落マッチ会場へ入る時の、牢の鉄格子の扉が開く音。tools/se/cell_gate_se.sh で Kenney の CC0 素材を重ねて作った（2026-12-06）
  cellGate: ['cell_gate'],
  // 奈落棟の個室の、レールに吊った鉄の引き戸。tools/se/rail_door_se.sh で作った自作の音（2026-12-27）
  railDoor: ['rail_door'],
  // 番組の始まりの短いファンファーレ「バババンバン！」。tools/se/tv_jingle_se.py で作った自作の音（2026-12-11、仮）
  jingle: ['tv_jingle'],
  // 番組の人気ランキングで行が 1 つずつ出る時の「ジャン！」と、一位の「ジャジャーン！」。tools/se/tv_rank_se.py で作った自作の音（2026-12-11、仮）
  rank: ['tv_rank'],
  rankTop: ['tv_rank_top'],
  // PANDEMIC ARK の会議（2026-12-11、tools/se/ark_council_se.py で作った自作の音、仮）：投票の始まりの「ドーン」と鐘・投票先を選ぶ「トン」・追放・追放なし・約束破りに気づく
  akcBell: ['akc_bell'],
  akcBallot: ['akc_ballot'],
  akcExile: ['akc_exile'],
  akcSpared: ['akc_spared'],
  akcBetray: ['akc_betray'],
  akcClaim: ['akc_claim'],
  akcCounter: ['akc_counter'],
  // クラウン・ゲート（2026-12-11、tools/se/cg_reveal_se.py で作った自作の音、仮）：全画面の公開のロール・顔が門に入る・定員ちょうど・点が付く・定員超過、端末の受け取りとボタン
  cgxRoll: ['cgx_roll'],
  cgxLand: ['cgx_land1', 'cgx_land2', 'cgx_land3'],
  cgxFull: ['cgx_full'],
  cgxSafe: ['cgx_safe'],
  cgxOver: ['cgx_over'],
  cgxDevice: ['cgx_device'],
  cgxPress: ['cgx_press'],
  // PANDEMIC ARK の探索（2026-12-11、tools/se/ark_explore_se.py で作った自作の音、仮）：拾う・納品・手持ち満杯・スタンプ
  arkPick: ['ark_pick'],
  arkDeliver: ['ark_deliver'],
  arkFull: ['ark_full'],
  arkStamp: ['ark_stamp'],
  // フォールス・ハンドの対戦画面（2026-12-12、tools/se/fh_duel_se.py で作った自作の音、仮）：切り替わり・めくる前の溜め・めくる・勝ち・負け・同じ札
  fhxOpen: ['fhx_open'],
  fhxRoll: ['fhx_roll'],
  fhxFlip: ['fhx_flip'],
  fhxWin: ['fhx_win'],
  fhxLose: ['fhx_lose'],
  fhxSame: ['fhx_same'],
  // PANDEMIC ARK 新（追いかけっこ版、2026-12-12、tools/se/ark_chase_se.py で作った自作の音、仮）。本人「全てのアクションに SE」
  arkcAnnounce: ['arkc_announce'],
  arkcBell: ['arkc_bell'],
  arkcBody: ['arkc_body'],
  arkcCheer: ['arkc_cheer'],
  arkcHide: ['arkc_hide'],
  arkcInfect: ['arkc_infect'],
  arkcInfected: ['arkc_infected'],
  arkcKnow: ['arkc_know'],
  arkcLock: ['arkc_lock'],
  arkcLockEnd: ['arkc_lock_end'],
  arkcLockStart: ['arkc_lock_start'],
  arkcPassage: ['arkc_passage'],
  arkcPull: ['arkc_pull'],
  arkcReady: ['arkc_ready'],
  arkcRound: ['arkc_round'],
  arkcRustle: ['arkc_rustle'],
  arkcScream: ['arkc_scream'],
  arkcSeal: ['arkc_seal'],
  arkcShield: ['arkc_shield'],
  arkcShieldBreak: ['arkc_shield_break'],
  arkcUnlock: ['arkc_unlock'],
  arkcUnlockStart: ['arkc_unlock_start'],
  arkcWarn: ['arkc_warn'],
  arkcWinBlack: ['arkc_win_black'],
  arkcWinWhite: ['arkc_win_white'],
  // 決勝の3競技（2026-12-23、tools/se/fin_se.py で作った自作の音、仮。docs/fin.md）
  finDrop: ['fin_drop'],
  finDrop2: ['fin_drop2'],
  finLift: ['fin_lift'],
  finBolt: ['fin_bolt'],
  finDial: ['fin_dial'],
  finGear: ['fin_gear'],
  finVault: ['fin_vault'],
  finCloth: ['fin_cloth'],
  finRoar: ['fin_roar'],
  finClash: ['fin_clash'],
  finFall: ['fin_fall'],
  finCrown: ['fin_crown'],
  finMirror: ['fin_mirror'],
  finChain: ['fin_chain'],
  finGo: ['fin_go'],
  finBuzz: ['fin_buzz'],
  finBuzz2: ['fin_buzz2'],
  // アークの部屋の仕掛け・知らせる・狙う・役職の開示（2026-12-23、tools/se/ark_gadget_se.py で作った自作の音、仮）
  arkgStart: ['arkg_start'],
  arkgRadar: ['arkg_radar'],
  arkgImmune: ['arkg_immune'],
  arkgDrug: ['arkg_drug'],
  arkgCrystal: ['arkg_crystal'],
  arkgClean: ['arkg_clean'],
  arkgMist: ['arkg_mist'],
  arkgGather: ['arkg_gather'],
  arkgBlackout: ['arkg_blackout'],
  arkgPower: ['arkg_power'],
  arkgEmp: ['arkg_emp'],
  arkgTell: ['arkg_tell'],
  arkgYes: ['arkg_yes'],
  arkgNo: ['arkg_no'],
  arkgMark: ['arkg_mark'],
  arkgAim: ['arkg_aim'],
  arkgRoll: ['arkg_roll'],
  arkgFlip: ['arkg_flip'],
  arkgBlack: ['arkg_black'],
  // ラスト・サバイバル極寒（2026-12-14）。本人「すべてのアクションに SE」。ChatGPT が探した CC0 の音（BigSoundBank・OwlishMedia、
  // docs/audio/ls_cold_v1/）から使う所を切り出して音量をそろえた（/tmp の切り出しの手順は docs/ls.md の「音」）。
  // 見つからなかった3つ（空のタンクのゴボッ・木箱のふた・カイロ）は、木箱は前の仮の音、ゴボッは仮、カイロは袋を破る音と紙の音をつないで作った
  lsFaucet: ['ls_faucet'],
  lsFill: ['ls_fill'],
  lsSputter: ['drop_002'],
  lsCap: ['ls_cap'],
  lsBottle: ['ls_bottle'],
  lsRustle: ['ls_rustle_cloth', 'ls_rustle_paper'],
  lsMetal: ['ls_metal'],
  lsLocker: ['ls_locker'],
  lsCrate: ['creak1'],
  lsCase: ['ls_case'],
  lsTake: ['ls_take'],
  lsCoat: ['ls_coat'],
  lsKairo: ['ls_kairo'],
  lsBlanket: ['ls_blanket'],
  lsHeaterOn: ['ls_heater_on'],
  lsDrink: ['ls_drink'],
  lsEat: ['ls_eat'],
  lsCanOpen: ['ls_can_open'],
  lsIgnite: ['ls_ignite'],
  lsPot: ['ls_pot'],
  lsLid: ['ls_lid'],
  lsBurn: ['ls_burn'],
  lsDishes: ['ls_dishes'],
  lsFlush: ['ls_flush'],
  lsFuton: ['ls_futon'],
  lsHeavyDoor: ['ls_heavy_door'],
  lsCollapse: ['ls_collapse'],
  lsShiver: ['ls_shiver'],
  lsWind: ['ls_wind'],
  lsLeak: ['ls_leak'],
  lsTermBoot: ['ls_term_boot'],
  lsTermKey: ['ls_term_key1', 'ls_term_key2', 'ls_term_key3'],
  lsRing: ['ls_ring'],
  lsConnect: ['ls_connect'],
  lsPowerOff: ['ls_power_off'],
  lsBreaker: ['ls_breaker'],
  // 12-15 ステージの異変の警報（Claude が合成。施設の拡声器の2音）
  lsAlarm: ['ls_alarm'],
  // ゲージの上がり下がりの大画面（2026-12-23 本人「上昇と減少の SE を入れてほしい」、tools/se/ls_gauge_se.py で作った自作の音）
  lsUp: ['ls_up1', 'ls_up2', 'ls_up3'],
  lsDown: ['ls_down1', 'ls_down2', 'ls_down3'],
  lsLow: ['ls_low'],
  // トラップ・ボックス（2026-12-17、tools/se/tb_se.py で作った自作の音、仮）。本人「必要な SE をすべて」。
  // 札を選ぶ・配る・試合の勝ち負けは今ある音（cardSlide・shuffle・card・fhxWin・fhxLose）を使う
  tbxAsk: ['tbx_ask'],
  tbxSpeak: ['tbx_speak'],
  tbxClaims: ['tbx_claims'],
  tbxOpen: ['tbx_open'],
  tbxFlip: ['tbx_flip'],
  tbxGem: ['tbx_gem'],
  tbxEmpty: ['tbx_empty'],
  tbxFuse: ['tbx_fuse'],
  tbxBomb: ['tbx_bomb'],
  tbxKey: ['tbx_key'],
  tbxRoleE: ['tbx_role_e'],
  tbxRoleS: ['tbx_role_s'],
  tbxDeclare: ['tbx_declare'],
  tbxBusted: ['tbx_busted'],
  // クラウン・ホールデム（2026-12-24、tools/se/pk_se.py で作った自作の音、仮）
  pkxRound: ['pkx_round'],
  pkxKnock: ['pkx_knock'],
  pkxSlam: ['pkx_slam'],
  pkxAllin: ['pkx_allin'],
  pkxGain: ['pkx_gain'],
  pkxFlip: ['pkx_flip'],
  pkxHeart: ['pkx_heart'],
  pkxWin: ['pkx_win'],
  pkxPop: ['pkx_pop'],
  // 鍵の受け渡しの演出（2026-12-23）：鍵が真ん中で止まる・大事な受け渡しの溜め・受け取った顔が出る
  tbxHold: ['tbx_hold'],
  tbxHoldLong: ['tbx_hold_long'],
  tbxFace: ['tbx_face'],
  // 環境音（Sound.amb で繰り返し鳴らす）：建物の外の風・変電室のうなり
  lsAmbWind: ['ls_amb_wind'],
  lsAmbHum: ['ls_amb_hum'],
} as const;
export type SeName = keyof typeof SE;

/** 音にしたまま持っておくボイスの本数 */
const VOICE_KEEP = 24;
const SE_GAIN: Partial<Record<SeName, number>> = { step: 0.35, click: 0.6, select: 0.45, tick: 0.5, page: 0.7 };

/**
 * 画面のボタンで鳴らす音。起動してすぐ中身を取り寄せ、最初に触った時に音にしておく（2026-12-05 本人「はじめからのボタンで SE 全部」）。
 * 前は初めて鳴らす時に取り寄せていたので、はじめから〜登録〜オープニングの最初の一押しが、実機の回線では遅れたり落ちたりしていた。
 */
const UI_SE: SeName[] = ['click', 'select', 'confirm', 'back', 'page', 'open', 'close', 'error', 'toggle', 'notice', 'tick', 'bookOpen', 'bookClose', 'cardSlide', 'phase', 'result', 'gong', 'step'];

/** 動きの瞬間に合わせて鳴らす音。圧縮の都合で頭に無音が付く端末があるので、音にした後に頭の無音を飛ばして鳴らす */
const ON_BEAT = new Set<SeName>(['step']);

class AudioManager {
  private ctx: AudioContext | null = null;
  private bgmGain: GainNode | null = null;
  private seGain: GainNode | null = null;
  private bgmVol = 0.6;
  private seVol = 0.8;
  private voiceVol = 0.8;
  private voiceGain: GainNode | null = null;
  private voiceSrc: AudioBufferSourceNode | null = null;
  private voiceSeq = 0;
  /** いま鳴っている声の頭（0 秒目）にあたる時刻（ctx.currentTime） */
  private voiceZero = 0;
  /** ボイスの間だけ BGM を下げる */
  private duckGain: GainNode | null = null;
  private voiceEnd: (() => void) | null = null;
  /** 音にしたボイス（最近使った順。VOICE_KEEP 本まで） */
  private voiceBuffers = new Map<string, Promise<AudioBuffer | null>>();
  private current: { id: BgmId; el: HTMLAudioElement; gain: GainNode } | null = null;
  private wanted: BgmId | null = null;
  /** 場面ごとの再生位置（秒）。resume 指定の場面は、戻った時に続きから鳴らす */
  private positions = new Map<BgmId, number>();
  private buffers = new Map<string, AudioBuffer | Promise<AudioBuffer | null> | null>();
  /** 先に取り寄せた音の中身（音にする前。AudioContext は触るまで作れないので、取り寄せだけ先に済ませる） */
  private bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private last = new Map<string, number>();
  private counter = 0;
  private ext = 'ogg';
  private suspended = false;
  unlocked = false;

  init(bgm: number, se: number, voice = 0.8): void {
    this.bgmVol = bgm;
    this.seVol = se;
    this.voiceVol = voice;
    const probe = document.createElement('audio');
    // iPhone は ogg を「鳴らせる」と答えるのに、音にする所（decodeAudioData）で失敗し、ボタンなどの効果音が全部鳴らない
    // （2026-12-24 iOS 26 のシミュレーターで確認）。m4a を鳴らせる端末では m4a を使い、ogg は m4a の無いブラウザだけにする
    this.ext = probe.canPlayType('audio/mp4; codecs="mp4a.40.2"') ? 'm4a' : 'ogg';
    const unlock = () => this.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchend', 'click']) window.addEventListener(ev, unlock, { capture: true, passive: true });
    this.predecode(UI_SE.flatMap((n) => [...SE[n]]));
    document.addEventListener('visibilitychange', () => (document.hidden ? this.suspend() : this.resume()));
    window.addEventListener('pagehide', () => this.suspend());
    window.addEventListener('pageshow', () => this.resume());
    window.setInterval(() => this.kick(), 2000);
  }

  private unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
      this.bgmGain = this.ctx.createGain();
      this.seGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmVol;
      this.seGain.gain.value = this.seVol;
      this.duckGain = this.ctx.createGain();
      this.bgmGain.connect(this.duckGain).connect(this.ctx.destination);
      this.seGain.connect(this.ctx.destination);
      this.voiceGain = this.ctx.createGain();
      this.voiceGain.gain.value = this.voiceVol;
      // 声の大きさを揃える倍率で山が 0 dB を超える時の音割れ防止（ふだんの声には掛からない）
      const lim = this.ctx.createDynamicsCompressor();
      lim.threshold.value = -2;
      lim.knee.value = 0;
      lim.ratio.value = 20;
      lim.attack.value = 0.002;
      lim.release.value = 0.08;
      this.voiceGain.connect(lim).connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running' && !this.suspended) void this.ctx.resume().catch(() => undefined);
    // 鳴っているはずの曲が止まっていたら（iOS の割り込み・自動再生の拒否など）、触った時に鳴らし直す
    this.kick();
    if (!this.unlocked) {
      this.unlocked = true;
      this.preload(UI_SE);
      const w = this.wanted;
      if (w) {
        this.wanted = null;
        this.bgm(w);
      }
      if (this.ambWant.name) this.amb(this.ambWant.name, this.ambWant.volume);
    }
  }

  /**
   * 鳴っているはずの BGM が止まっていたら鳴らし直す（2026-11-30 本人の実機：リビングで曲が鳴っていなかった）。
   * iOS では、画面収録の開始・通知・電話などの割り込みで、ページが隠れないまま AudioContext が interrupted になったり、
   * 曲の要素が止まったりする。visibilitychange が来ないので戻らない。触った時と 2 秒ごとに見て、戻す
   */
  private kick(): void {
    if (!this.ctx || this.suspended || document.hidden) return;
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    const c = this.current;
    if (c && c.el.paused && !c.el.ended && c.el.src) void c.el.play().catch(() => undefined);
  }

  /** アプリ中断：BGM と効果音を止める */
  suspend(): void {
    this.suspended = true;
    this.stopVoice();
    this.current?.el.pause();
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend().catch(() => undefined);
  }

  resume(): void {
    if (document.hidden) return;
    this.suspended = false;
    if (!this.ctx) return;
    void this.ctx.resume().catch(() => undefined);
    const c = this.current;
    if (c && !c.el.ended) void c.el.play().catch(() => undefined);
  }

  setVolumes(bgm: number, se: number, voice = this.voiceVol): void {
    this.bgmVol = bgm;
    this.seVol = se;
    this.voiceVol = voice;
    if (this.ctx && this.voiceGain) this.voiceGain.gain.setTargetAtTime(voice, this.ctx.currentTime, 0.05);
    if (this.ctx) {
      this.bgmGain!.gain.setTargetAtTime(bgm, this.ctx.currentTime, 0.05);
      this.seGain!.gain.setTargetAtTime(se, this.ctx.currentTime, 0.05);
    }
  }

  get bgmId(): BgmId | null {
    return this.current?.id ?? this.wanted;
  }

  /** BGM を切り替える（null で停止）。同じ曲なら何もしない */
  bgm(id: BgmId | null, fadeMs = 900): void {
    if (!this.unlocked || !this.ctx) {
      this.wanted = id;
      return;
    }
    this.wanted = id;
    if (this.current?.id === id && !this.current.el.ended) {
      // 同じ曲のまま止まっていた時は、続きから鳴らし直す
      this.kick();
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const old = this.current;
    this.current = null;
    if (old) {
      if (BGM[old.id]?.resume && Number.isFinite(old.el.currentTime)) this.positions.set(old.id, old.el.currentTime);
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + fadeMs / 1000);
      setTimeout(() => {
        old.el.pause();
        old.el.removeAttribute('src');
        old.el.load();
        old.gain.disconnect();
      }, fadeMs + 60);
    }
    if (!id) return;
    const def = BGM[id];
    if (!def || !def.file) return;
    const el = new Audio();
    el.src = `${BASE}assets/audio/bgm/${def.file}`;
    el.loop = def.loop;
    el.preload = 'auto';
    (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(def.gain ?? 1, now + (old ? fadeMs * 1.4 : fadeMs) / 1000);
    try {
      ctx.createMediaElementSource(el).connect(gain);
      gain.connect(this.bgmGain!);
    } catch {
      return;
    }
    this.current = { id, el, gain };
    // 続きから鳴らす（曲の終わり際だった時は頭から）
    const at = def.resume ? this.positions.get(id) ?? 0 : 0;
    if (at > 1) {
      el.addEventListener('loadedmetadata', () => {
        try {
          if (Number.isFinite(el.duration) && at < el.duration - 12) el.currentTime = at;
        } catch { /* 位置を戻せない環境では頭から */ }
      }, { once: true });
    }
    if (!this.suspended) void el.play().catch(() => undefined);
    if (def.xfade) {
      el.loop = false;
      this.watchLoop(id, el, gain);
    }
  }

  /** 専用ループ版ではない曲：終わりの手前で同じ曲を頭から重ね、クロスフェードで繋ぐ */
  private watchLoop(id: BgmId, el: HTMLAudioElement, gain: GainNode): void {
    const FADE = 2.5;
    const iv = setInterval(() => {
      if (this.current?.el !== el) {
        clearInterval(iv);
        return;
      }
      const ctx = this.ctx;
      if (!ctx || this.suspended || !isFinite(el.duration) || el.duration < FADE * 3) return;
      if (el.currentTime < el.duration - FADE - 0.2) return;
      clearInterval(iv);
      const next = new Audio();
      next.src = el.src;
      next.preload = 'auto';
      const g2 = ctx.createGain();
      const now = ctx.currentTime;
      g2.gain.setValueAtTime(0, now);
      g2.gain.linearRampToValueAtTime(BGM[id]?.gain ?? 1, now + FADE);
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + FADE);
      try {
        ctx.createMediaElementSource(next).connect(g2);
        g2.connect(this.bgmGain!);
      } catch {
        return;
      }
      this.current = { id, el: next, gain: g2 };
      void next.play().catch(() => undefined);
      setTimeout(() => {
        el.pause();
        el.removeAttribute('src');
        el.load();
        gain.disconnect();
      }, FADE * 1000 + 200);
      this.watchLoop(id, next, g2);
    }, 250);
  }

  /**
   * 触る前に音にしておく。本番の AudioContext は触るまで作れないので、音にするだけの OfflineAudioContext を使う
   * （出来た AudioBuffer は本番でもそのまま鳴らせる）。できない環境では、触った時の preload に任せる
   */
  private predecode(files: string[]): void {
    const OAC = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    let dec: OfflineAudioContext | null = null;
    try { if (OAC) dec = new OAC(1, 1, 48000); } catch { dec = null; }
    for (const f of files) {
      if (!dec) { this.fetchBytes(f); continue; }
      const ctx = dec;
      const p = this.fetchBytes(f)
        .then((buf) => (buf ? new Promise<AudioBuffer>((res, rej) => ctx.decodeAudioData(buf, res, rej)) : Promise.reject(new Error('fetch'))))
        .then((b) => { this.buffers.set(f, b); this.bytes.delete(f); return b; })
        .catch(() => { this.buffers.delete(f); this.bytes.delete(f); return null; });
      this.buffers.set(f, p);
    }
  }

  private fetchBytes(file: string): Promise<ArrayBuffer | null> {
    let p = this.bytes.get(file);
    if (!p) {
      p = fetch(`${BASE}assets/audio/se/${file.includes('.') ? file : `${file}.${this.ext}`}`)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      this.bytes.set(file, p);
    }
    return p;
  }

  private load(file: string): Promise<AudioBuffer | null> | AudioBuffer | null {
    const hit = this.buffers.get(file);
    if (hit !== undefined) return hit;
    const ctx = this.ctx!;
    const p = this.fetchBytes(file)
      .then((buf) => {
        this.bytes.delete(file);
        return buf ? new Promise<AudioBuffer>((res, rej) => ctx.decodeAudioData(buf, res, rej)) : Promise.reject(new Error('fetch'));
      })
      .then((b) => {
        this.buffers.set(file, b);
        return b;
      })
      .catch(() => {
        this.buffers.set(file, null);
        return null;
      });
    this.buffers.set(file, p);
    return p;
  }

  private leads = new WeakMap<AudioBuffer, number>();
  /** 音の頭の無音の長さ（秒）。2ms 手前から鳴らす */
  private leadOf(b: AudioBuffer): number {
    let v = this.leads.get(b);
    if (v === undefined) {
      const d = b.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
      let i = 0;
      while (i < d.length && Math.abs(d[i]) < peak * 0.2) i++;
      v = i < d.length ? Math.max(0, i / b.sampleRate - 0.002) : 0;
      this.leads.set(b, v);
    }
    return v;
  }

  /** 扉を叩く音。素材は使わず、短く低い打音を 3 回、その場で合成する */
  knock(volume = 1): void {
    if (!this.unlocked || !this.ctx || this.suspended || this.seVol <= 0) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.02;
    [0, 0.17, 0.34].forEach((at, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(190 - i * 8, now + at);
      o.frequency.exponentialRampToValueAtTime(70, now + at + 0.09);
      g.gain.setValueAtTime(0.0001, now + at);
      g.gain.exponentialRampToValueAtTime(0.9 * volume, now + at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.13);
      o.connect(g).connect(this.seGain!);
      o.start(now + at);
      o.stop(now + at + 0.16);
      // 木の表面を叩いた時の、短い高い成分
      const len = Math.floor(ctx.sampleRate * 0.03);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / len) ** 2;
      const n = ctx.createBufferSource();
      n.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1400;
      const ng = ctx.createGain();
      ng.gain.value = 0.35 * volume;
      n.connect(f).connect(ng).connect(this.seGain!);
      n.start(now + at);
    });
  }

  /**
   * 残り 10 秒からのカウントダウンの音（本人の指示 2026-11-30）。素材は使わず、その場で合成する短い電子音。
   * 残り 4 秒以上は低めの短い音、残り 3・2・1 秒は高く少し長い音で、終わりが近いと分かるようにする。
   */
  countdown(sec: number): void {
    if (!this.unlocked || !this.ctx || this.suspended || this.seVol <= 0 || sec <= 0) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.01;
    const last = sec <= 3;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(last ? 1320 : 880, now);
    const len = last ? 0.16 : 0.07;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(last ? 0.5 : 0.32, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + len);
    o.connect(g).connect(this.seGain!);
    o.start(now);
    o.stop(now + len + 0.02);
  }

  /**
   * 館内放送の合図（ピン・ポン・パン・ポーン）。生活棟のリビングで奈落マッチが始まる時など、注目してほしい時に鳴らす。素材は使わず合成。
   */
  chime(volume = 1): void {
    if (!this.unlocked || !this.ctx || this.suspended || this.seVol <= 0) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.03;
    // 上がって下がる 4 音（C6 E6 G6 C7 → 少し間を置いて下降）
    const notes: [number, number][] = [[0, 1046.5], [0.32, 1318.5], [0.64, 1568], [0.96, 2093], [1.6, 2093], [1.92, 1568], [2.24, 1318.5], [2.56, 1046.5]];
    for (const [at, f] of notes) {
      for (const [mul, amp] of [[1, 0.42], [2, 0.08], [3, 0.03]] as const) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(f * mul, now + at);
        g.gain.setValueAtTime(0.0001, now + at);
        g.gain.exponentialRampToValueAtTime(amp * volume, now + at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.9);
        o.connect(g).connect(this.seGain!);
        o.start(now + at);
        o.stop(now + at + 0.95);
      }
    }
  }

  /** 短い電子音（アロー・ナイトの「ピ」など。正式の効果音が届くまでの仮） */
  beep(freq: number, opts: { dur?: number; volume?: number; type?: OscillatorType; at?: number; slideTo?: number } = {}): void {
    if (!this.unlocked || !this.ctx || this.suspended || this.seVol <= 0) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.01 + (opts.at ?? 0);
    const dur = opts.dur ?? 0.12;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = opts.type ?? 'square';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + dur);
    const v = 0.16 * (opts.volume ?? 1);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.006);
    g.gain.setValueAtTime(v, t0 + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.seGain!);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private ambNow: { name: SeName; src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private ambWant: { name: SeName | null; volume: number } = { name: null, volume: 1 };
  /**
   * 環境音を繰り返し鳴らす（同時に1つ。null で止める）。同じ音なら音量だけ変える。効果音の音量に従う（ラスト・サバイバル極寒の風・変電室のうなり）
   */
  amb(name: SeName | null, volume = 1, fadeMs = 1200): void {
    this.ambWant = { name, volume };
    if (!this.unlocked || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const cur = this.ambNow;
    if (cur && cur.name === name) { cur.gain.gain.cancelScheduledValues(t); cur.gain.gain.setTargetAtTime(volume, t, fadeMs / 3000); return; }
    if (cur) {
      cur.gain.gain.cancelScheduledValues(t);
      cur.gain.gain.setTargetAtTime(0, t, fadeMs / 3000);
      const old = cur.src;
      window.setTimeout(() => { try { old.stop(); } catch { /* 止まっている */ } }, fadeMs * 2);
      this.ambNow = null;
    }
    if (!name) return;
    const b = this.load(SE[name][0]);
    const start = (buf: AudioBuffer | null) => {
      if (!buf || !this.ctx || this.ambWant.name !== name || this.ambNow) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(this.ambWant.volume, this.ctx.currentTime, fadeMs / 3000);
      src.connect(g).connect(this.seGain!);
      src.start();
      this.ambNow = { name, src, gain: g };
    };
    if (b instanceof Promise) void b.then(start);
    else start(b);
  }

  /** 効果音。同じ音の連打は間引く（重複再生防止） */
  se(name: SeName, opts: { volume?: number; gap?: number } = {}): void {
    if (!this.unlocked || !this.ctx || this.suspended || this.seVol <= 0) return;
    const t = performance.now();
    if (t - (this.last.get(name) ?? -1e9) < (opts.gap ?? 60)) return;
    // ボタンの共通の音を鳴らした直後に、そのボタン自身が別の音を鳴らしたら、共通の音は取り消して重ねない
    if (this.tap) { this.tap.cancelled = true; try { this.tap.src?.stop(); } catch { /* まだ鳴っていない */ } this.tap = null; }
    this.play(name, opts);
  }

  /**
   * ボタンを押した時の共通の音（main.ts）。押した瞬間に鳴らす。同じ押し下げの中でボタン自身が se() を鳴らしたら取り消す
   * （2026-12-05。前は共通の音とボタン自身の音が二重に鳴っていた）
   */
  tapSe(name: SeName, volume = 1): void {
    if (!this.unlocked || !this.ctx || this.suspended || this.seVol <= 0) return;
    const t = performance.now();
    if (t - (this.last.get(name) ?? -1e9) < 60) return;
    const tok: { cancelled: boolean; src?: AudioBufferSourceNode } = { cancelled: false };
    this.tap = tok;
    window.setTimeout(() => { if (this.tap === tok) this.tap = null; }, 0);
    this.play(name, { volume }, tok);
  }

  private tap: { cancelled: boolean; src?: AudioBufferSourceNode } | null = null;

  private play(name: SeName, opts: { volume?: number }, tok?: { cancelled: boolean; src?: AudioBufferSourceNode }): void {
    this.last.set(name, performance.now());
    const files = SE[name];
    const file = files[this.counter++ % files.length];
    const play = (b: AudioBuffer | null) => {
      if (!b || !this.ctx || this.suspended || tok?.cancelled) return;
      const src = this.ctx.createBufferSource();
      src.buffer = b;
      const g = this.ctx.createGain();
      g.gain.value = (opts.volume ?? 1) * (SE_GAIN[name] ?? 1);
      src.connect(g).connect(this.seGain!);
      src.start(0, ON_BEAT.has(name) ? this.leadOf(b) : 0);
      if (tok) tok.src = src;
    };
    const b = this.load(file);
    if (b instanceof Promise) void b.then(play);
    else play(b);
  }


  /**
   * ボイスを 1 つ鳴らす（url は音源ファイル、gain は音量の補正倍率）。前のボイスは止める（同時再生しない）。
   * 音量が 0、未解錠、中断中は鳴らさない。読み込めなければ無音のまま。
   * from：声の途中（秒）から鳴らす（台詞を文ごとに送った時）。onStart にはそこから終わりまでの長さが渡る
   */
  voice(url: string, gain = 1, opts: { duck?: boolean; from?: number; onStart?: (sec: number) => void; onEnd?: () => void } = {}): void {
    this.stopVoice();
    this.lastVoice = url;
    if (!this.unlocked || !this.ctx || this.suspended || this.voiceVol <= 0) { opts.onEnd?.(); return; }
    const ctx = this.ctx;
    const seq = ++this.voiceSeq;
    let p = this.voiceBuffers.get(url);
    if (p) {
      // 最近使った順に並べ直す（古い物から手放す）
      this.voiceBuffers.delete(url);
      this.voiceBuffers.set(url, p);
    } else {
      p = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((buf) => new Promise<AudioBuffer>((res, rej) => ctx.decodeAudioData(buf, res, rej)))
        .catch(() => null);
      this.voiceBuffers.set(url, p);
      // 音にしたボイスは 1 本で数百 KB〜数 MB。全部持つと大会が長くなるほどメモリが増え続ける（2026-12-14 本人の実機「ARK で落ちる」の点検で見つけた）。
      // 聞き直しに使う分だけ残し、古い物は手放す（もう一度鳴らす時は保存済みのファイルから作り直す）
      while (this.voiceBuffers.size > VOICE_KEEP) this.voiceBuffers.delete(this.voiceBuffers.keys().next().value!);
    }
    void p.then((b) => {
      // 読み込みの間に次の会話や画面へ進んでいたら鳴らさない
      if (!b || seq !== this.voiceSeq || this.suspended || !this.voiceGain) { if (seq === this.voiceSeq) opts.onEnd?.(); return; }
      const src = ctx.createBufferSource();
      src.buffer = b;
      const g = ctx.createGain();
      const from = Math.max(0, Math.min(opts.from ?? 0, b.duration - 0.05));
      g.gain.value = gain;
      // 途中から鳴らす時は、頭がプツッと鳴らないようにごく短く立ち上げる
      if (from > 0) { g.gain.setValueAtTime(0, ctx.currentTime); g.gain.linearRampToValueAtTime(gain, ctx.currentTime + 0.02); }
      src.connect(g).connect(this.voiceGain);
      const end = () => {
        if (this.voiceEnd !== end) return;
        this.voiceEnd = null;
        if (opts.duck) this.unduck();
        opts.onEnd?.();
      };
      src.onended = () => { if (this.voiceSrc === src) this.voiceSrc = null; end(); };
      this.voiceSrc = src;
      this.voiceEnd = end;
      if (opts.duck && this.duckGain) this.duckGain.gain.setTargetAtTime(0.3, ctx.currentTime, 0.08);
      src.start(0, from);
      this.voiceZero = ctx.currentTime - from;
      opts.onStart?.(b.duration - from);
    });
  }

  /** その声がいま何秒目か。鳴っていない・別の声が鳴っている時は null */
  voicePos(url: string): number | null {
    return this.ctx && this.voiceSrc && this.lastVoice === url ? this.ctx.currentTime - this.voiceZero : null;
  }

  /** 再生中のボイスを止める（次の会話、画面の切り替え） */
  stopVoice(): void {
    this.voiceSeq++;
    const src = this.voiceSrc;
    this.voiceSrc = null;
    if (src) try { src.stop(); } catch { /* すでに止まっている */ }
    const end = this.voiceEnd;
    this.voiceEnd = null;
    if (end) { this.unduck(); }
  }

  private unduck(): void {
    if (this.ctx && this.duckGain) this.duckGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.25);
  }

  /** 最後に鳴らそうとした声（確認用） */
  lastVoice = '';

  get voicePlaying(): boolean {
    return !!this.voiceSrc;
  }

  /** よく使う音を先読みする */
  preload(names: SeName[]): void {
    if (!this.ctx) return;
    for (const n of names) for (const f of SE[n]) this.load(f);
  }
}

export const Sound = new AudioManager();
