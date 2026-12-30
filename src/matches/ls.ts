/**
 * ラスト・サバイバル（旧称 LAST SURVIVOR。DAY4 のクラウン・マッチ、id ls。設計書 v2 は docs/ls.md）。
 *
 * 9人が3人×3チームで仮想空間の部屋を奥へ進む。物資は足りず、全員は生き残れない。
 * 順位は「何ステージ目まで生きたか」。3チームは同じ場面を同時に進む（12-13 本人）。
 *
 * 1ステージの場面（phase）：
 *   meet（行き先の会議）→ rooms（小部屋）→ declare（申告の一斉公開）→ talk（コメント・見せて）→ answer（見せての返事）
 *   → give（分配：取ってきた人が分け方を出す）→ appeal（受け入れる／抗議する）→ side（抗議の決着：3人目がどちらにつくか）→ cook（調理の担当：立候補・推薦・見送り）→ cookAsk（推薦された人が受ける・断る）
 *   → kitchen（担当がキッチンで作る：ふつう／わざと失敗）→ meal（食事）→ next（次の部屋へ。ゲージが減り、尽きた人が倒れる）
 *
 * 段階②（12-13）：調理の担当とわざと失敗（つまみ食い）・誰も作らなければ鍋は次のステージへ持ち越し。
 * 小部屋から卓に戻った人どうしの密談（手を組む・本当の量を教え合う・3人目を疑う）。仮眠室で休んでいる人には壁ごしの気配だけ。
 * 12-25 マス目のバッグと新しい飲み食い（本人）：バッグは9マス（ls_bag.ts）、小部屋では口にできず、分けた物は食事で全部使い切る（serve）。
 * 隠した物は共用部屋（全員に見える）か寝室（隣で寝る人にだけ見える、朝の減り方が手がかり）で。手に持つ・トイレは無くした。
 * 情報室は閉じている（段階③）。
 *
 * 12-14「～極寒の生存～」段階①（本人と ChatGPT の統合仕様・本人の決定）：
 * - ゲージは3本（水分・満腹・体温 t）。休養（疲れ）は 12-25 本人の決めで無くした。体温の減りはステージごとに大きくなる（data/ls.json approved.decay）。
 * - 仮眠室は無くなり「備品室」（supply）：カイロ・毛布（その夜だけ、寝た布団の人の体温+15）・防寒着（薄手/厚手、1人1着、着ると体温の減りが減る）・暖房器具（その夜だけ）。
 * - 探索は120秒。扉の前の幅（ranges の表示）と探し残しの出来事は撤去。申告より少なく出した時（short）だけがその場で分かる。
 * - 食事の後は夜（next：自由に過ごしてから寝室へ）→ 寝室（sleep：布団を選ぶ。1〜3枚、良い/粗末。2人で1枚・畳）→ 起きて回復 → 減り → 次のステージ。朝の場面は無い。
 * - チームの組は毎ステージ少し薄れる（td に fade を掛ける）。布団を分け合った2人は近づき、外された3人目は離れる（2対1が自然に起きる元）。
 * 12-14 本人：抗議は分け方の後。3人目が抗議した側につけば（2対1）、持ち主は1つ渡す。抗議する人が2人なら、それだけで2対1。
 * 行き先が重なった時の「譲る」（yield）。
 * 状態は JSON にできる形だけで持つ（保存と再開のため）。乱数は s.seed から引く。
 */
import { CC, ccSubmit, ccTick, ccValid, type CcMove, type CcState } from './cc';
import { Rng, type RngState } from '../core/rng';
import type { CharId } from '../data/characters';
import type { MatchEngine } from './types';
import { lsHits, lsLayOk, lsPack, lsSize, lsSpots, lsTally, lsUsed, LS_THINGS, type LsCell, type LsThing } from './ls_bag';
import conf from '../data/ls.json';
import { lsAi } from './ls_npc';

export const LS_CONF = conf;
/** 競技名（2026-12-13 本人：LAST SURVIVOR → クラウン・サバイバル。2026-12-14 本人：ラスト・サバイバル ～極寒の生存～、英語は LAST SURVIVAL。副題は eng.ls.sub） */
export * from './ls_bag';
export const LS_NAME = 'ラスト・サバイバル';
export const LS_STAGES = conf.approved.stages;

/**
 * 物（12-14 極寒）。water 水・mini 500ml の水（12-30 本人：備品室にたまに。1マス）・poly ポリタンク（12-30 本人：水3本分、2×2マス。隠せず、報告すると水3本として卓に出る）・bread 乾パン・cook 食材（鍋へ）・can 缶詰・kairo カイロ・coat1 薄手の上着・coat2 厚手のコート（リュックに入る）。
 * blanket 毛布・heater 暖房器具は「その夜だけの物」：リュックの数に入らず、大きいので隠せない（いつも全員に見える）。ステージの終わりに消える。
 */
export type LsItem = 'water' | 'mini' | 'bread' | 'cook' | 'can' | 'kairo' | 'coat1' | 'coat2' | 'blanket' | 'heater' | 'spoiled' | 'poly';
export const LS_ITEMS: LsItem[] = ['water', 'mini', 'bread', 'cook', 'can', 'kairo', 'coat1', 'coat2', 'blanket', 'heater', 'spoiled', 'poly'];
/** リュックに入る物（数と膨らみに入る）。spoiled 傷んだ食材（段階③）：食べられない。料理に混ぜるか、通信で送るか、捨てる */
export const LS_CARRY: LsItem[] = ['water', 'mini', 'bread', 'cook', 'can', 'kairo', 'coat1', 'coat2', 'spoiled', 'poly'];
/** その夜だけの物（隠せない・持ち越さない） */
export const LS_TODAY: LsItem[] = ['blanket', 'heater'];
/** 卓で分ける物（食材は鍋へ入るので分けない。傷んだ食材は申告も分けもしない） */
export type LsShare = Exclude<LsItem, 'cook' | 'spoiled' | 'poly'>;
export const LS_SHARE: LsShare[] = ['water', 'mini', 'bread', 'can', 'kairo', 'coat1', 'coat2', 'blanket', 'heater'];
/** その場で口にする・使う物（カイロは体温） */
export const LS_USE: LsItem[] = ['water', 'mini', 'bread', 'can', 'kairo'];
export type LsRoom = 'water' | 'food' | 'supply' | 'info';
/** 左から 給水所・食糧庫・（次の部屋）・備品室・情報室 */
export const LS_ROOMS: LsRoom[] = ['water', 'food', 'supply', 'info'];
export type LsDest = LsRoom | 'stay';
export const LS_DESTS: LsDest[] = ['water', 'food', 'supply', 'info', 'stay'];
/** 開いている部屋（'info' は変電室。段階②で開いた） */
export const LS_OPEN: LsRoom[] = ['water', 'food', 'supply', 'info'];
/** 変電室の通信（12-14 段階②）：協力（秘密の同盟）・情報交換（持ち物を聞く）・物資（あげる・もらう・交換）・依頼（相手のチームの誰かを助けて／助けないで／落として） */
export type LsCallKind = 'ally' | 'info' | 'gift' | 'beg' | 'swap' | 'ask';
export type LsAskKind = 'help' | 'hinder' | 'drop';
/** 変電室の報告の話し方：そのまま話す・黙っておく・嘘をつく */
export type LsTell = 'tell' | 'quiet' | 'lie';
/** 他チームの様子（チームでいちばん危ない人の段） */
export interface LsScoutWord { team: number; d: 'safe' | 'uneasy' | 'danger' }
/** 変電室で仕掛けた事（where＝温度・停電、fn＝自分のチームの端末を壊した） */
export interface LsTrick { team?: number; where?: LsChillWhere; fn?: LsTermFn }
/** 仲間に伝わった報告（本当とは限らない。scout が null＝端末が壊れていて見られなかった、trick が空＝していないと言った） */
export interface LsInfoRep { scout: LsScoutWord[] | 'quiet' | null; trick: LsTrick[] | 'quiet' }
export interface LsCall {
  id: number;
  stage: number;
  from: CharId;
  to: CharId;
  kind: LsCallKind;
  /** gift・beg・swap：from が出す物（beg は from が欲しい物）と数 */
  item?: LsItem;
  n?: number;
  /** swap：from が欲しい物と数・from が実際に送る数（相手には見えない。0 なら騙し） */
  want?: LsItem;
  wn?: number;
  send?: number;
  /** ask：相手のチームの誰か・頼みの中身 */
  about?: CharId;
  ask?: LsAskKind;
  /** 返事（undefined＝まだ）。back＝相手が実際に送った数。claim＝情報交換の答え（本当とは限らない） */
  res?: 'yes' | 'no';
  back?: number;
  claim?: Bag | null;
  /** 実際に動いた数（送った本人と受け取った本人だけが知る） */
  got?: number;
  gave?: number;
}
/** 変電室の妨害（その夜の寝室・食事の前の共用部屋の温度を下げる／dark＝次のステージの停電。12-15 本人） */
export type LsChillWhere = 'bed' | 'common' | 'dark';
/**
 * 隠しアイテム（12-15 本人）：食糧庫・備品室の棚でまれに見つかる小さな物。ゴーグル（頭）と二重底のほかはバッグの1マス（魔法瓶は2マス）を使い、誰にも知らされない。
 * key マスターキー（ロックの部屋を1回開ける。1試合1本）・fuse 予備ヒューズ（変電室で停電と故障を直す）・thermos 魔法瓶（体温と水分。1人に分けられる）・
 * medicine 胃腸薬（傷んだ食材を1回無効）・fuel 固形燃料（黒焦げのキッチンでも調理できる）・goggles 探知ゴーグル（部屋に入るたび1回、物のある所が光る）・
 * secret 二重底のリュック（離れた2マスに隠せて、見せても出ない）
 */
export type LsHidden = 'key' | 'fuse' | 'thermos' | 'medicine' | 'fuel' | 'goggles' | 'secret';
export const LS_HIDDEN: LsHidden[] = ['key', 'fuse', 'thermos', 'medicine', 'fuel', 'goggles', 'secret'];
/** ずっと使える隠しアイテム（1試合に1つしか出ない） */
const LS_HID_ONCE: LsHidden[] = ['key', 'goggles', 'secret'];
/** ステージの異変（12-15 本人、ステージ3から）：吹雪（体温の減りが大きい）・停電（暗い・暖房が効かない）・断水（給水所に入れない） */
export type LsAlarm = 'storm' | 'blackout' | 'nowater';
export const LS_ALARMS: LsAlarm[] = ['storm', 'blackout', 'nowater'];
export type Bag = Record<LsItem, number>;
export type Gauge = { w: number; f: number; t: number };
export type LsPhase = 'forming' | 'meet' | 'rooms' | 'declare' | 'talk' | 'answer' | 'judge' | 'give' | 'appeal' | 'side' | 'cook' | 'cookAsk' | 'kitchen' | 'meal' | 'next' | 'sleep' | 'done';
/** 密談の中身（段階②）：手を組む（次の分配で互いに優先）・本当の量を教え合う・3人目を疑う */
export type LsTalkKind = 'pact' | 'share' | 'suspect';
export const LS_TALKS: LsTalkKind[] = ['pact', 'share', 'suspect'];
/** 調理の担当の札：立候補・見送り・推薦（相手の id）。null＝鍋が空で決めることがない */
export type LsCookVote = 'vol' | 'pass' | CharId | null;
export type LsReason = 'gauge' | 'debt' | 'team';

export const emptyBag = (): Bag => ({ water: 0, mini: 0, bread: 0, cook: 0, can: 0, kairo: 0, coat1: 0, coat2: 0, blanket: 0, heater: 0, spoiled: 0, poly: 0 });
/** 段階③：ロックされることのある設備（寝室・変電室・次の扉はロックされない） */
export type LsLockable = 'water' | 'food' | 'supply' | 'kitchen';
export const LS_LOCKABLE: LsLockable[] = ['water', 'food', 'supply', 'kitchen'];
/** 段階③：変電室の端末の4つの機能（chill＝妨害：温度を下げる・故障工作） */
export type LsTermFn = 'scout' | 'supply' | 'comms' | 'chill';
export const LS_TERM_FNS: LsTermFn[] = ['scout', 'supply', 'comms', 'chill'];
/** 報告できる数：このステージに取った数のうち、まだ持っている分（もう口にした物は、卓に出せない）。傷んだ食材は言わない */
export const lsHave = (got: Partial<Bag> | null, bag: Partial<Bag> | null): Bag => {
  const g = fixBag(got), b = fixBag(bag);
  for (const it of LS_ITEMS) g[it] = Math.min(g[it], b[it]);
  return { ...g, spoiled: 0 };
};
/** 前の版の保存（3品目）にも足りない物を0で足す */
export const fixBag = (b: Partial<Bag> | null | undefined): Bag => ({ ...emptyBag(), ...(b ?? {}) });
/** リュックの数（その夜だけの物は入れない） */
export const bagSum = (b: Bag) => LS_CARRY.reduce((n, it) => n + (b[it] ?? 0), 0);
/** 全部の数（その夜だけの物も） */
export const bagAll = (b: Bag) => LS_ITEMS.reduce((n, it) => n + (b[it] ?? 0), 0);
/** その数の物が使うマス */
export const lsBagCells = (b: Bag) => LS_CARRY.reduce((n, it) => n + (b[it] ?? 0) * lsSize(it as LsThing), 0);
/** リュックの膨らみ（0 くしゃ・1 少し・2 ふくらみ・3 パンパン）。数が分かるほど細かくしない（12-13 本人案、4段階は Claude 案。12-25 からマスの数で見る） */
export const lsFill = (b: Bag) => {
  const n = lsBagCells(b);
  const f = conf.approved.fill;
  return n >= f[3] ? 3 : n >= f[2] ? 2 : n >= f[1] ? 1 : 0;
};
/** その部屋で手に入る物 */
export const itemsOf = (room: LsDest | null): LsItem[] => (room === 'water' ? ['water'] : room === 'food' ? ['bread', 'cook', 'can'] : room === 'supply' ? ['kairo', 'coat1', 'coat2', 'blanket', 'heater'] : []);
/** 布団（寝室）。good＝良い布団。people＝寝ている人（2人まで）。ask＝寝ている人に「一緒に」と頼んで返事待ちの人 */
export interface LsBed { good: boolean; people: CharId[] }

export interface LsPerson {
  team: number;
  alive: boolean;
  /** 倒れたステージ（1〜7）。生きていれば 0 */
  died: number;
  /** 倒れた時のゲージの不足（0 を下回った分の合計）。同じステージで倒れた人の順位を割る */
  deficit: number;
  g: Gauge;
  /** リュックの実数（本人にだけ見える） */
  bag: Bag;
  /** チームが知っている分（卓で受け取った・見せた・申告して残した）。これより多く口にすると隠し持ちがばれる */
  known: Bag;
  plan: LsDest | null;
  ready: boolean;
  room: LsDest | null;
  out: boolean;
  /** 今回の部屋で手に入れた実数 */
  got: Bag;
  /** 小部屋の中：まだ取っていない物（給水所＝タンクの残り。本人にも見えない）・調べる所・横になったか */
  inRoom?: LsInRoom | null;
  /** 決まった部屋が使用済みで入れなかった */
  lockedOut: LsRoom | null;
  decl: Bag | null;
  /** 変電室：見た他チームの様子・壊した端末の機能・報告の話し方・仲間に伝わった報告（ステージごと） */
  seen?: LsScoutWord[];
  sabo?: LsTermFn;
  tell?: { scout?: LsTell; trick?: LsTell };
  rep?: LsInfoRep;
  /** このステージに口にした数（報告していない数の計算から引く） */
  eaten?: Bag;
  /** 見せての相手（null＝求めない、undefined＝まだ決めていない） */
  ask: CharId | null | undefined;
  /** 見せてで、もう使ったか（1人1ステージ1回） */
  asked: boolean;
  appeal: { to: CharId; item: LsShare; reason: LsReason } | null | undefined;
  gave: boolean;
  ate: Bag | null;
  next: boolean;
  /** 卓に戻った後の過ごし方を決めたか（密談を持ちかける・何もしない）。段階② */
  chat?: boolean;
  /** 調理の担当の札（undefined＝まだ） */
  cv?: LsCookVote | undefined;
  /** 推薦されて、受けるか断るかを答えた */
  cookAnswered?: boolean;
  /** このステージ、調理を頼まれて断った（もう一度は頼めない。自分から引き受けるのはできる） */
  cookNo?: boolean;
  /** 着ている上着（0 なし・1 薄手・2 厚手。全員に見える。リュックの数に入らない） */
  wear?: 0 | 1 | 2;
  /** 寝室で選んだ所（undefined＝まだ、-1＝畳、0〜＝布団の番号） */
  bed?: number;
  /** 「一緒に寝ていい？」を頼んだ回数（1晩2回まで＝1回だけ食い下がれる） */
  bedTries?: number;
  /** 相手ごとに頼んだ回数（12-15 本人：断られても、ほかの人には頼める。同じ人には1回だけ食い下がれる） */
  bedTo?: Partial<Record<CharId, number>>;
  /** 2人が1枚に寝て、外された（その夜、足元まで行ける） */
  leftOut?: boolean;
  /** 変電室でこのステージにしたこと（温度を下げる操作は1回・通信の回数） */
  ic?: { chill?: boolean; calls?: number };
  /** 足元まで行った時の言い方（-1 行かない・0 心配・1 皮肉・2 疑いをまく） */
  visited?: number;
  /**
   * 懐中電灯の残りの回数（2026-12-15 本人、メダルの使い道）：受付でメダル 1 枚、1 試合 2 回。
   * 12-15 本人の決定で、停電の時に自分の前方が明るくなる物に変えた（物の光る所は探知ゴーグル）。1 以上＝持っている
   */
  light?: number;
  /** 隠しアイテム（12-15）。本人だけが知っている */
  hid?: Partial<Record<LsHidden, number>>;
  /** このステージに見つけた隠しアイテム（見せてで出る。二重底の物は出ない） */
  hidGot?: LsHidden[];
  /** このステージの報告で、実際に卓に出した数（見せての画面で、卓の物とリュックに残した物を分ける。2026-12-24） */
  put?: Bag;
  /** バッグのどのマスに何が入っているか（数は bag・hid が正。12-25 本人） */
  lay?: LsCell[];
  /** 報告の前の並び（見せての画面で、報告した物も元のマスに見せる） */
  lay0?: LsCell[];
  /** 卓で受け取った分け前。水・乾パン・缶詰は食事で使い切り、カイロと上着は食事の後にバッグへ（12-25 本人） */
  share?: Bag;
  /** 寝室に入った時の水分と満腹（朝の変化を、夜の前と比べて見せる） */
  g0?: { w: number; f: number };
  /** 布団の中で口にする物（NPC が寝る前に決めておく分） */
  night?: Bag | null;
  /** この試合に見つけた隠しアイテム全部（記録） */
  hidFound?: LsHidden[];
  /** このステージ、マスターキーで入ったロックの部屋（周りには「残った」に見える） */
  keyRoom?: LsRoom;
}

/** 小部屋の中の様子（入った本人だけ。調べる所の中身は調べるまで見えない） */
export interface LsInRoom {
  /** 給水所のタンクに残っている本数（3基の合計） */
  tank: number;
  /** 蛇口が止まったのを知ったか（3基とも止まったのを知った） */
  dry: boolean;
  /** 給水所のタンク3基（12-14 極寒：120秒に合わせて3基に。基ごとに量と出の速さが違い、空のこともある）。古いセーブには無い */
  tanks?: number[];
  /** 基ごとの出の遅さ（1＝ふつう、大きいほど1本に時間がかかる。見た目だけ） */
  flow?: number[];
  /** 基ごとに止まったのを知ったか */
  tdry?: boolean[];
  /** 食糧庫・備品室の棚・箱・ロッカー（最後の1つが奥の棚。hid＝隠しアイテム） */
  spots: { bag: Bag; done: boolean; hid?: LsHidden }[];
  /** バッグに入らず、足元に置いてある物（部屋を出ると置いて帰る）。n＝この部屋で見つけた物、0＝前から持っていた物 */
  floor?: { k: LsThing; n: 0 | 1 }[];
  /** たまに起きる出来事（12-30） */
  ev?: LsRoomEv;
  /** 探知ゴーグルで見た時の、物の入っている所（調べる所ごと。見ていなければ無い。部屋に入るたび1回） */
  lit?: boolean[];
  /** 変電室：次のステージの異変（null＝なし・最終ステージ） */
  nextAlarm?: LsAlarm | null;
  /** 変電室：前のステージと今のステージで、マスターキーで開いた部屋（誰かは出ない） */
  keys?: { stage: number; team: number; room: LsRoom }[];
  /** 変電室：入った時の他チームの様子（偵察。同じステージ中は変わらない） */
  snap?: LsScout[];
  /** 変電室：今回の自チームの部屋の見込み（探す前の量の幅。品目ごと [下, 上]） */
  est?: Partial<Record<LsItem, [number, number]>>;
  /** 変電室：前のステージに温度が下げられた所（どのチームのどこか。誰がやったかは出ない） */
  log?: { team: number; where: LsChillWhere }[];
  /** 変電室：前のステージまでに、自分のチームの端末から仕掛けられた事（12-25。仲間の報告の嘘が分かる） */
  own?: { stage: number; who: CharId; team: number; where: LsChillWhere }[];
  /** 変電室：次のステージの自チームの設備でロックされる物（事前に決まった事実。S7 は null＝最終ステージ） */
  next?: LsLockable[] | null;
  /** 変電室：今回の端末で壊れている機能（原因は出ない） */
  broken?: LsTermFn[];
  /** 変電室：故障工作をした（端末が落ちて、行動が終わる） */
  sabo?: LsTermFn;
  /** 給水所：漏れているタンク（段階③。leakAt までに1本も汲まないと1本減る） */
  leak?: number;
  leakAt?: number;
  leaked?: boolean;
}
/** 偵察で見える他チームの人（棒だけ。リュックの中身・隠し持ち・信頼は見えない） */
export interface LsScout { id: CharId; team: number; alive: boolean; g: Gauge; wear: 0 | 1 | 2 }

export interface LsTeam {
  ids: CharId[];
  /** 今回多めの側（水か食料） */
  skew: 'water' | 'food';
  /** 部屋の中身（実数、本人が入るまで誰にも見えない。幅は見せない＝12-14 極寒で撤去） */
  stock: { water: Bag; food: Bag; supply: Bag };
  used: Partial<Record<LsRoom, CharId>>;
  /** 前のステージで最小が出たか（運の下限） */
  minPrev: Partial<Record<LsItem, boolean>>;
  /** 今夜の寝室の布団（1〜3枚） */
  beds?: LsBed[];
  /** 布団に寝ている人へ「一緒に」と頼んで、返事待ち */
  bedAsks?: { from: CharId; to: CharId; bed: number }[];
  /** 前の夜の寝床と暖房の数（画面が朝へ切り替わる間、夜の姿を見せるため） */
  lastNight?: { beds: LsBed[]; heat: number };
  /** このステージの始めの部屋の中身（変電室の見込みのもと） */
  stock0?: { water: Bag; food: Bag; supply: Bag };
  /** 卓に出た水と乾パン（出した人ごと） */
  /** 卓の上の物。out＝見せてで出てきた未報告の分（取ってきた本人は受け取れない。12-25 本人） */
  table: { from: CharId; bag: Bag; out?: Bag }[];
  /** 鍋に入った調理物の数 */
  pot: number;
  meal: 'ok' | 'fail' | 'none' | null;
  /** このステージの始めに届いたパンのかご（3ステージごと。null＝届かない日） */
  box: 'full' | 'empty' | null;
  boxTo: CharId | null;
  /** この競技で一度でも、誰かが報告で嘘をついたか（12-30） */
  lied?: boolean;
  /** 前のパンの後、全員の報告が本当だったか（次のパン） */
  honest: boolean;
  /** 調理の担当（決まらなければ null） */
  cook?: CharId | null;
  /** 推薦されて答えを待っている人 */
  cookAsk?: CharId | null;
  /** 調理の相談の何回目か（断られたら、決まるまで続ける。2026-12-25 本人） */
  cookRound?: number;
  /** 担当がわざと失敗したか（担当本人にしか分からない） */
  sneak?: boolean;
  /** このステージの分け方（卓で全員に見える） */
  gives?: { from: CharId; alloc: Record<string, Bag> }[];
  /** このステージの抗議（judge＝決める3人目。2人で抗議した時は judge なしで決まり） */
  protests?: LsProtest[];
  /** 見つかった未報告の分の話し合い（12-30） */
  judges?: LsJudge[];
  /** 段階③：このステージにロックされている設備・次のステージの分（事前に決まる。変電室の物資情報と一致する） */
  locks?: LsLockable[];
  nextLocks?: LsLockable[];
  /** 段階③：このステージの端末で壊れている機能・次のステージの分（自然の故障＋故障工作） */
  term?: LsTermFn[];
  nextTerm?: LsTermFn[];
  /** 段階③：このステージ、給水所のタンクが1基漏れている */
  leak?: boolean;
  /** できた料理（食事の時に効く）：食材の数・1人分の満腹・焦げたか */
  dish?: { n: number; per: number; fail: boolean } | null;
  /** 段階③：傷んだ食材を混ぜる相手（担当だけが知っている。食事の時に効く） */
  spoil?: CharId | null;
  /** 12-15：このステージは停電（異変か、前のステージの変電室の妨害。予備ヒューズで戻る） */
  dark?: boolean;
}

export type LsStashAct = 'table' | 'blame' | 'pass';
export const LS_STASH_ACTS: LsStashAct[] = ['table', 'blame', 'pass'];
/**
 * 見つかった未報告の分をどうするか（12-30 本人：主人公が見せた時は、残りの2人が協議して取り分を決める）。
 * by の順に1人ずつ言い、割れたら先頭（見つけた人）の言う通りになる
 */
export interface LsJudge { target: CharId; by: CharId[]; votes: LsStashAct[] }
/**
 * 部屋の出来事（12-30 本人「給水場でもたまになんか違うやつ起きるように」。中身は仮の決め）。
 * tap：凍った蛇口（カイロで溶かす＝水2本。使った事は本人しか知らない／手でこじ開ける／やめる）・poly：水の入ったポリタンク・pipe：湯の出る管（手を温める／水をくむ）・rat：乾パンをくわえたネズミ（追う／放っておく）・
 * shelf：くずれかけた棚（乾パンを取る／食材を取る。もう片方は落ちる）・soup：まだ温かいスープ（自分で飲む／鍋へ）・stove：灯油の残ったストーブ（当たる／固形燃料を取る）・
 * pry：歪んだ金庫（こじ開ける／やめる）・coil：熱を持った変圧器（温まる／ヒューズを抜く）・desk：引き出し（こじ開ける／やめる）。ok は追いかけて捕まえられるか（選ぶまで見えない）
 */
export type LsRoomEvKind = 'tap' | 'poly' | 'pipe' | 'rat' | 'shelf' | 'soup' | 'stove' | 'pry' | 'coil' | 'desk';
/** 選べる数 */
export const LS_EV_PICKS: Record<LsRoomEvKind, number> = { tap: 3, poly: 2, pipe: 2, rat: 2, shelf: 2, soup: 2, stove: 2, pry: 2, coil: 2, desk: 2 };
export interface LsRoomEv { k: LsRoomEvKind; item?: LsThing; ok?: boolean; pick?: number }

/** 抗議：from が holder（分けた人）に item を1つ求める。judge が side を選ぶ（from＝抗議した側につく） */
export interface LsProtest { from: CharId; to: CharId; item: LsShare; reason: LsReason; judge: CharId | null; side?: 'from' | 'to' }

/** 食事の1場面：水を飲む・乾パンと缶詰・料理・残る物をバッグへ。use＝その人が使った物（受け取った物）、left＝バッグに入らず卓に残した物 */
export interface LsServe { k: 'water' | 'dry' | 'cook' | 'bag'; use: Record<string, Bag>; gauges: { id: CharId; b: Gauge; a: Gauge }[]; left?: Record<string, Bag>; n?: number; fail?: boolean }

/** チームの中で起きた出来事（卓で見えた物だけ。vis があれば、その人たちだけが知っている） */
export interface LsEvent {
  stage: number;
  kind:
    | 'box' | 'boxEmpty' | 'defied' | 'lockedOut' | 'outOfRange' | 'short' | 'showAsk' | 'shown' | 'refused' | 'stash'
    | 'clean' | 'whisper' | 'pactKept' | 'pactBroken' | 'appeal' | 'gave' | 'withheld' | 'meal' | 'ate' | 'ateStash' | 'died' | 'bagOpened' | 'missed'
    // 段階②
    | 'cookBy' | 'cookRec' | 'cookRefused' | 'cookForce' | 'noCook' | 'sneak' | 'talk' | 'talkNo' | 'share' | 'suspect' | 'hush'
    // 12-14：行き先を譲った・抗議の決着（won＝1つ渡された、lost＝分け方のまま）・3人目がどちらについたか
    | 'yielded' | 'protestWon' | 'protestLost' | 'sided'
    // 12-14 極寒：上着を着た・カイロを使った・布団（取った・頼んだ・断られた・一緒に寝た・畳）・起きた時の回復・暖房
    | 'wear' | 'warm' | 'bed' | 'bedAsk' | 'bedRefused' | 'bedShare' | 'tatami' | 'slept' | 'heater' | 'leftOut' | 'visit'
    // 12-14 段階②：変電室で部屋の温度が下げられた（誰がやったかは出ない）
    | 'chilled'
    // 段階③：食後に体調を崩した（傷んだ食材。誰が混ぜたかは出ない）・設備のロック・傷んだ食材を捨てた
    | 'sick' | 'locked' | 'tossed'
    // 12-15：ステージの異変・明かりが戻った・停電で暖房が効かない・魔法瓶・胃腸薬で持ちこたえた・固形燃料で調理した
    | 'alarm' | 'power' | 'noPower' | 'thermos' | 'medicine' | 'fuel'
    // 12-16：見せてで隠し持ちが出た後、見つけた人の手（n＝0 卓に出させた・1 責めた・2 見逃した）
    | 'stashAct'
    // 12-30：見つけた物をどうするか、残りの2人が1人ずつ言った（n は stashAct と同じ 0・1・2）
    | 'stashSay'
    // 12-25：変電室の記録で、前の報告の嘘（n＝0）・黙っていた事（n＝1）が分かった／「元気」と言ったチームの人が倒れて嘘が分かった
    | 'infoLie' | 'scoutLie'
    // 12-25：食事（分けた物を使い切る）・寝室で口にした（隣で寝ていた人にだけ見える。n＝1 は隠し持ち）
    | 'serve' | 'nightAte'
    // 12-23：ステージの終わりの減り（大画面で見せる。gauges に全員分の前後）
    | 'decay';
  /** ゲージが動いた人の前後（decay・sick・thermos・共用部屋の chilled。大画面の演出用） */
  gauges?: { id: CharId; b: Gauge; a: Gauge }[];
  /** decay：部屋に残った人（体温の減りが半分）。本人の画面だけで使う */
  rested?: CharId[];
  /** 食事の流れ（serve） */
  serve?: LsServe[];
  /** 開けたバッグの並び（shown・share の who の分と to の分。二重底は入らない） */
  lay?: LsCell[];
  lay2?: LsCell[];
  /** 異変の中身（alarm） */
  alarm?: LsAlarm;
  /** 見せてで出た隠しアイテム（shown）。share では who の分（hids2＝to の分） */
  hids?: LsHidden[];
  hids2?: LsHidden[];
  /** バッグを見せ合う（share）：bag・bag2 のうち、今回手に入れた分（まだ報告していない）。前の版の記録には無い */
  fresh?: Bag;
  fresh2?: Bag;
  who?: CharId;
  to?: CharId;
  /** 密談の中身・疑われた人など */
  kind2?: LsTalkKind;
  about?: CharId;
  bag2?: Bag;
  /** 見せて（shown）：前から持っている物（bag＝報告ずみ、bag2＝未報告）。前の版の記録には無い */
  open?: Bag;
  item?: LsItem;
  n?: number;
  bag?: Bag;
  /** stashAct：話し合いで、出てきた物をだれが受け取ったか（12-30。本人は受け取れない） */
  split?: Record<string, Bag>;
  /** stashAct：2人の意見が割れた（見つけた who の言う通りになった） */
  tie?: boolean;
  room?: LsDest;
  reason?: LsReason;
  vis?: CharId[];
  /** 起きた時：体温の回復・寝た所 */
  sleep?: { t: number; where: 'good' | 'poor' | 'tatami'; two: boolean; /** 寝る前の体温（12-15 本人：上がり方を大画面で） */ t0?: number; /** 一緒に寝た人 */ mate?: CharId };
  /** 布団の番号 */
  bed?: number;
  /** 温度が下げられた所 */
  where?: LsChillWhere;
  /** ロックされた設備（段階③） */
  fac?: LsLockable;
}

export interface LsState {
  /** ステージの始め・終わりの会話を、どのステージまで済ませたか（会場だけが書く。開き直した時に繰り返さない。2026-12-25） */
  upSaid?: { start?: number; end?: number };
  /** 寝たふりの夜に、もう聞いた一言（人:鍵。同じ話を次の夜に繰り返さない。12-25 通し） */
  wallSaid?: string[];
  /** 残り2人の夜の話で、もう使った話題（lsbed.ts の pillow） */
  pillow?: string[];
  /** 仲間が主人公に言った台詞と、言ったステージ（`<人>|<台詞の鍵>`。同じ文を続けて言わないため。lssay.ts の lsFresh） */
  told?: Record<string, number>;
  /** NPC の懐中電灯の貸し出しを済ませた（試合の始めに 1 回。2026-12-15） */
  lightDone?: boolean;
  /** 受付の時間（12-15 本人：チーム決定 → 受付で交換 → 締め切り → 受付台が片付いて奥の扉へ）。until は s.t */
  rcp?: { until: number; done: boolean };
  /** 2＝12-14 極寒（4ゲージ・備品室・寝室）。1 は前の版の保存（lsMigrate で直す） */
  version: 1 | 2 | 3 | 4 | 5;
  phase: LsPhase;
  stage: number;
  players: CharId[];
  priority: CharId[];
  standing: CharId[];
  formation: CcState;
  seed: RngState;
  t: number;
  phaseAt: number;
  live: boolean;
  acted: CharId[];
  seq: number;
  teams: LsTeam[];
  p: Record<string, LsPerson>;
  events: LsEvent[][];
  /** 信頼度の動き（`a>b` は a から b への、競技中の出来事による増減） */
  td: Record<string, number>;
  /** 借りの記録（誰が誰に何をしたか） */
  debts: { stage: number; from: CharId; to: CharId; kind: 'gave' | 'withheld' | 'lie' | 'refused' | 'cleanShow' | 'pactKept' | 'pactBroken' | 'cover'; n?: number }[];
  /** 密談（2人だけの話）。kind が無い・'pact' は耳打ちの約束（次の分配で互いに優先する。分配で守り・破りが決まる） */
  pacts: { stage: number; a: CharId; b: CharId; kind?: LsTalkKind; about?: CharId }[];
  /** 卓に戻った人からの、まだ返事のない密談の持ちかけ（段階②） */
  offers?: { from: CharId; to: CharId; kind: LsTalkKind }[];
  /** 変電室の通信（全ステージ分。本人どうしにしか見えない） */
  calls?: LsCall[];
  /** チームをまたいだ秘密の同盟（通信の「協力」で結ぶ） */
  allies?: { a: CharId; b: CharId; stage: number }[];
  /** 変電室で温度を下げた記録（by は誰にも見せない） */
  chills?: { stage: number; team: number; where: LsChillWhere; by: CharId }[];
  /** 変電室の報告の控え（trick＝仕掛けの話し方、safe＝本当は危ないのに「元気」と言ったチーム）。画面と NPC には渡さない */
  infoReps?: { stage: number; team: number; who: CharId; trick: LsTell; safe: number[] }[];
  /** 12-15：このステージの異変・次のステージの異変（変電室で分かる） */
  alarm?: LsAlarm | null;
  nextAlarm?: LsAlarm | null;
  /** 1試合に1つしか出ない隠しアイテムで、もう出た物 */
  hidOut?: LsHidden[];
  /** マスターキーで開いた部屋（変電室の記録） */
  keys?: { stage: number; team: number; room: LsRoom; by: CharId }[];
  /** 通信の依頼「落として」を受けた記録（段階③の傷んだ食材で使う） */
  drops?: { stage: number; by: CharId; target: CharId; from: CharId }[];
  /** 主人公の端末の個人メモ（会場だけが書く。ステージごとに偵察・見込み・温度の記録を残す） */
  memo?: Record<number, LsMemo>;
}
export interface LsMemo { snap?: LsScout[]; est?: Partial<Record<LsItem, [number, number]>>; log?: { team: number; where: LsChillWhere }[]; own?: LsInRoom['own']; /** 段階③：次のステージの設備（null＝最終ステージ） */ next?: LsLockable[] | null }

export type LsMove =
  | { t: 'pulse' }
  | { t: 'form'; move: CcMove }
  | { t: 'plan'; dest: LsDest }
  | { t: 'ready' }
  | { t: 'unready' }
  | { t: 'enter'; room: LsDest }
  | { t: 'leave' }
  /** バッグの中を並べ直す（小部屋の中なら、足元の物を入れる・置いて帰るのも。lay に無い物は足元へ） */
  | { t: 'lay'; lay: LsCell[] }
  /** 給水所：ボトル1本を満タンにする（タンクが空なら止まったと分かる） */
  | { t: 'fill'; tank?: number }
  /** 食糧庫の棚・箱、仮眠室の押し入れを調べる */
  | { t: 'search'; spot: number; take?: Bag; blanket?: boolean; /** 隠しアイテムを見つけて取ったか（画面で物をどけて見つけた時だけ true。無ければ取る＝NPC） */ hid?: boolean }
  /** 探知ゴーグルで部屋を見る（物のある所が光る。部屋に入るたび1回） */
  | { t: 'light' }
  /** 12-15 隠しアイテムを使う：魔法瓶（自分か仲間 to へ）・予備ヒューズ（変電室で） */
  | { t: 'use'; item: 'thermos' | 'fuse'; to?: CharId }
  /** 会議で「残る」にした後、共用部屋からマスターキーでロックの部屋へ入る */
  | { t: 'unlock'; room: LsRoom }
  /** 仮眠室の布団で横になる */
  | { t: 'nap' }
  /** info：変電室から戻った人の報告（他チームの様子・仕掛けた事を、そのまま話す／黙っておく／嘘をつく。無ければそのまま話す） */
  | { t: 'declare'; n: Bag; info?: { scout?: LsTell; trick?: LsTell } }
  | { t: 'ask'; to: CharId | null }
  | { t: 'answer'; from: CharId; yes: boolean }
  /** 12-16 本人：見せてで報告より多く出た時、見つけた人の手（卓に出させる・責める・見逃す） */
  | { t: 'stash'; target: CharId; act: LsStashAct }
  /** 12-30 本人：給水所・食糧庫でたまに起きる出来事の選択（0・1。中身は LsRoomEv） */
  | { t: 'roomEv'; pick: number }
  /** 分け方を受け入れる（to＝null）／分けた人に抗議する */
  | { t: 'appeal'; to: CharId | null; item?: LsShare; reason?: LsReason }
  /** 抗議の3人目：抗議した側（from）につくか、分けた人（to）につくか */
  | { t: 'side'; from: CharId; pick: 'from' | 'to' }
  /** 行き先が重なった時に譲って、別の行き先にする */
  | { t: 'yield'; dest: LsDest }
  | { t: 'give'; alloc: Record<string, Bag> }
  /** 食事を終える（分けた物は食事の場面に入った時に、全部使い終わっている） */
  | { t: 'eat' }
  /** 12-14：リュックの物をその場で口にする（卓・共用部屋。人前なので見える。知られている数を超えると隠し持ちがばれる） */
  | { t: 'snack'; eat: Bag }
  /** 夜、寝室で口にする：隣で寝ている人にだけ見える。later＝布団に入ってから（NPC が先に決めておく） */
  | { t: 'nightSnack'; eat: Bag; later?: boolean }
  | { t: 'next' }
  /** 卓に戻った後：密談を持ちかける（to）・何もしない */
  | { t: 'chat'; to: CharId | null; kind?: LsTalkKind }
  /** 持ちかけられた密談に答える */
  | { t: 'chatReply'; from: CharId; yes: boolean }
  /** 調理の担当：立候補・推薦・見送り */
  | { t: 'cookVote'; vote: 'vol' | 'pass' | CharId }
  /** 推薦された人が受ける・断る */
  | { t: 'cookReply'; yes: boolean }
  /** 担当がキッチンで作る（sabotage＝わざと失敗して1人分つまみ食い） */
  | { t: 'cookDo'; sabotage: boolean; spoil?: CharId | null }
  /** 段階③：傷んだ食材を捨てる */
  | { t: 'toss' }
  /** 段階③：変電室で故障工作（次のステージの自チームの端末の機能を1つ壊す。端末が落ちて、行動が終わる） */
  | { t: 'sabo'; fn: LsTermFn }
  /** 上着を着る（リュックの coat1/coat2 から。着ていた物はリュックへ戻る）。いつでも（小部屋の中でも） */
  | { t: 'wear'; coat: 'coat1' | 'coat2' }
  /** 寝室：布団（番号）か畳（-1）を選ぶ。人が1人寝ている布団なら「一緒に」と頼む（返事待ち） */
  | { t: 'bed'; bed: number }
  /** 「一緒に」と頼まれた人が答える */
  | { t: 'bedReply'; from: CharId; yes: boolean }
  /** 外された人が起きて、2人の足元まで行って一言（tone -1 は行かない） */
  | { t: 'visit'; tone: number }
  /** 変電室：チーム（-1＝やめておく）の寝室か共用部屋の温度を下げる（1ステージ1回） */
  | { t: 'chill'; team: number; where?: LsChillWhere }
  /** 変電室：他チームの人へ通信 */
  | { t: 'call'; to: CharId; kind: LsCallKind; item?: LsItem; n?: number; want?: LsItem; wn?: number; send?: number; about?: CharId; ask?: LsAskKind }
  /** 通信への返事（send＝実際に送る数、claim＝情報交換で答える持ち物） */
  | { t: 'callReply'; id: number; yes: boolean; send?: number; claim?: Bag };

/** 他人のゲージは棒だけ（5 刻み）。自分は数字 */
export interface LsMemberView {
  id: CharId;
  alive: boolean;
  died: number;
  g: Gauge;
  plan: LsDest | null;
  ready: boolean;
  /** 入った部屋（卓に戻った後は全員に見える。会議の決定に背いたかも分かる） */
  room: LsDest | null;
  out: boolean;
  lockedOut: LsRoom | null;
  decl: Bag | null;
  /** 変電室から戻った人の報告（公開の後だけ。本当とは限らない） */
  rep: LsInfoRep | null;
  declared: boolean;
  known: Bag;
  /** リュックの膨らみ（全員に見える） */
  fill: number;
  /** 卓で受け取った分け前（全員に見える） */
  share: Bag;
  ask: CharId | null | undefined;
  appeal: LsPerson['appeal'];
  gave: boolean;
  ate: Bag | null;
  next: boolean;
  /** 調理の担当の札（公開は cook の場面が終わってから） */
  cv: LsCookVote | undefined;
  /** このステージ、調理を頼まれて断った（全員に見える） */
  cookNo: boolean;
  /** 着ている上着（全員に見える） */
  wear: 0 | 1 | 2;
  /** 寝室で選んだ所（-1＝畳） */
  bed: number | undefined;
}
export interface LsView {
  phase: LsPhase;
  stage: number;
  t: number;
  phaseAt: number;
  me: CharId | null;
  players: CharId[];
  formation: { groups: CharId[][]; invites: CcState['invites']; rejected: CcState['rejected']; social: number; players: CharId[] } | null;
  team: number;
  members: LsMemberView[];
  used: LsRoom[];
  /** 今夜の布団（寝室の場面と、その後） */
  beds: LsBed[];
  /** 自分への「一緒に」の頼み（まだ答えていない） */
  bedAsksToMe: CharId[];
  /** 自分が頼んで返事待ちの布団 */
  bedAsking: number | null;
  /** 2人が1枚に寝て外された：足元まで行くか決める番 */
  canVisit: boolean;
  table: LsTeam['table'];
  pot: number;
  meal: LsTeam['meal'];
  box: LsTeam['box'];
  /** 段階③：このステージにロックされている自チームの設備（扉に札が出るので全員が知っている） */
  locks: LsLockable[];
  boxTo: CharId | null;
  bag: Bag | null;
  got: Bag | null;
  /** 変電室で見た他チームの様子・仕掛けた事（報告を選ぶ時の本当の中身）・このステージに口にした数 */
  seen: LsScoutWord[] | null;
  tricks: LsTrick[];
  eaten: Bag;
  /** 小部屋の中（本人だけ。中身はまだ調べていない所は伏せる）。変電室は偵察・見込み・温度の記録 */
  /** 懐中電灯を持っている（受付でメダル1枚。停電の時に前方が明るい）。持っていなければ null */
  light: number | null;
  /** 12-15：隠しアイテム（自分の分だけ）・二重底の中・このステージに見つけた物・鍵で入った部屋 */
  hid: Partial<Record<LsHidden, number>>;
  /** 今夜、布団の中で口にすると決めた（NPC） */
  nightPlan: boolean;
  /** バッグの並び（二重底も）・小部屋の足元に置いてある物 */
  lay: LsCell[];
  floor: LsThing[];
  hidGot: LsHidden[];
  keyRoom: LsRoom | null;
  /** 12-15：このステージの異変・自チームが停電か */
  alarm: LsAlarm | null;
  dark: boolean;
  inRoom: { dry: boolean; tdry?: boolean[]; spots: { bag: Bag | null; done: boolean; hid?: LsHidden }[]; lit?: boolean[]; ev?: LsRoomEv; snap?: LsScout[]; est?: Partial<Record<LsItem, [number, number]>>; log?: { team: number; where: LsChillWhere }[]; leak?: number; leaked?: boolean; broken?: LsTermFn[]; next?: LsLockable[] | null; nextAlarm?: LsAlarm | null; keys?: { stage: number; team: number; room: LsRoom }[] } | null;
  /** 変電室の通信（自分が出した・受けたもの） */
  calls: LsCall[];
  /** チームをまたいだ秘密の同盟の相手 */
  allies: CharId[];
  /** 変電室でこのステージにしたこと */
  ic: { chill?: boolean; calls?: number };
  /** 自分へ向いている見せての求め（まだ答えていない物） */
  asksToMe: CharId[];
  /** 見つかった未報告の話し合い・そのうち自分が今言う番の相手・もう1回断ったので次は見せる人（12-30） */
  judges: LsJudge[];
  judgeMe: CharId[];
  mustShow: CharId[];
  events: LsEvent[];
  /** 自分から仲間への、競技中の信頼度の増減 */
  td: Record<string, number>;
  /** このステージに自分が交わした耳打ち（手を組む）の相手 */
  pacts: CharId[];
  /** このステージに自分が交わした密談（中身つき） */
  talks: { with: CharId; kind: LsTalkKind; about?: CharId }[];
  /** 自分への、まだ答えていない密談の持ちかけ */
  offersToMe: { from: CharId; kind: LsTalkKind; about?: CharId }[];
  /** 調理の担当（決まった人）・推薦されて答えを待つ人 */
  cook: CharId | null;
  cookAsk: CharId | null;
  /** 調理の相談の何回目か（1から） */
  cookRound: number;
  /** 自分が担当で、わざと失敗した（本人だけ） */
  sneak: boolean;
  /** このステージの分け方と抗議（卓で全員に見える） */
  gives: { from: CharId; alloc: Record<string, Bag> }[];
  protests: LsProtest[];
  /** 自分が決める抗議（3人目として、まだ選んでいない物） */
  sidesToMe: LsProtest[];
  /** 抗議できる相手と物（appeal の場面の自分だけ） */
  canProtest: { to: CharId; item: LsShare }[];
  /** 他チームの様子（人数とステージ。中身は見えない） */
  others: { team: number; alive: number; ids: CharId[] }[];
  ranking: CharId[] | null;
  /** 終わった後だけ：全員の倒れたステージ（0＝最後まで残った） */
  fell: Record<string, number> | null;
  /** 生き残った人の3つのゲージの合計（終わった後だけ） */
  left: Record<string, number> | null;
}

const A = conf.approved;
const P = conf.provisional;
const rng = (s: LsState) => new Rng(s.seed);
const clamp = (v: number) => Math.max(-99, Math.min(A.max, v));
export const lsTeamOf = (s: LsState, id: CharId) => (s.p[id] && s.p[id].team >= 0 ? s.teams[s.p[id].team] : undefined);
export const lsAlive = (s: LsState, g: LsTeam) => g.ids.filter((id) => s.p[id].alive);
const aliveAll = (s: LsState) => s.players.filter((id) => s.p[id].alive && s.p[id].team >= 0);
const ev = (s: LsState, team: number, e: Omit<LsEvent, 'stage'>) => {
  s.events[team].push({ stage: s.stage, ...e });
  s.seq++;
};
/**
 * 会議で仲間の行き先に決まった部屋（12-16 本人：決まった部屋には、先回りしても他の人は入れない。「残る」の人は決まっていない部屋なら入れる）。
 * その仲間が別の部屋に入った後は空く。返すのはその仲間
 */
export function lsReservedBy(s: LsState, id: CharId, room: LsDest): CharId | null {
  if (room === 'stay') return null;
  const g = s.teams[s.p[id]?.team];
  if (!g) return null;
  return g.ids.find((o) => o !== id && s.p[o]?.alive && s.p[o].plan === room && !(s.p[o].room && s.p[o].room !== room)) ?? null;
}
/** a から b への信頼度を動かす（競技中の出来事。始めの値は NPC の判断の側で現実の関係から作る） */
export function lsTrust(s: LsState, a: CharId, b: CharId, d: number) {
  if (a === b || !s.p[a]?.alive) return;
  const k = `${a}>${b}`;
  s.td[k] = Math.max(-60, Math.min(60, (s.td[k] ?? 0) + d));
}
const allTrust = (s: LsState, g: LsTeam, target: CharId, d: number) => {
  for (const id of lsAlive(s, g)) if (id !== target) lsTrust(s, id, target, d);
};

/** ids のゲージを act で動かし、前後を控える（大画面の演出用） */
const gaugeMoves = (s: LsState, ids: CharId[], act: (id: CharId) => void): NonNullable<LsEvent['gauges']> => ids.map((id) => {
  const b = { ...s.p[id].g };
  act(id);
  return { id, b, a: { ...s.p[id].g } };
});
const atStage = (v: number | number[], stage: number) => (Array.isArray(v) ? v[Math.max(0, Math.min(v.length, Math.max(1, stage)) - 1)] : v);
/** そのステージの終わりの減り（体温は上着で減り、共用部屋に残れば半分。12-25 休養を無くした時の「残る」の得、仮） */
export function lsDecay(stage: number, room: LsDest | null = null, wear: number = 0, storm = false): Gauge {
  const D = A.decay;
  const coat = wear === 2 ? A.coat.coat2 : wear === 1 ? A.coat.coat1 : 0;
  // 12-15 異変「吹雪」：体温の減りが大きい（上着の軽さはそのまま効く）
  return { w: atStage(D.w, stage), f: atStage(D.f, stage), t: Math.round(atStage(D.t, stage) * (room === 'stay' ? D.stayT : 1) * (storm ? P.alarm.storm : 1) * (1 - coat)) };
}
/** 寝た所で戻る体温 */
export function lsSleepGain(good: boolean | null, two: boolean): number {
  const S = A.sleep;
  return good === null ? S.tatami : good ? (two ? S.good2 : S.good1) : two ? S.poor2 : S.poor1;
}
/**
 * 危なさの見積もり：次のステージの終わりの減りを引いた後（寝る前なら、粗末な布団に1人で寝た分の回復を見込む）。
 * stage・wear を渡さない時はステージ1・上着なし。
 */
export function lsProjected(g: Gauge, room: LsDest | null = null, stage = 1, wear = 0, sleep = true): Gauge {
  const d = lsDecay(stage, room, wear);
  const st = sleep ? lsSleepGain(false, false) : 0;
  return { w: g.w - d.w, f: g.f - d.f, t: Math.min(A.max, g.t + st) - d.t };
}
export function lsDanger(g: Gauge, room: LsDest | null = null, stage = 1, wear = 0): 'safe' | 'uneasy' | 'danger' {
  const p = lsProjected(g, room, stage, wear);
  const low = Math.min(p.w, p.f, p.t);
  return low >= P.danger.safe ? 'safe' : low >= P.danger.uneasy ? 'uneasy' : 'danger';
}
/** その人の危なさ（ステージと上着を入れて） */
export const lsDangerOf = (s: LsState, id: CharId) => lsDanger(s.p[id].g, s.p[id].room, s.stage, s.p[id].wear ?? 0);
/** 二重底に入っている物の数（持っていなければ全部0） */
export const lsBottom = (lay: LsCell[] | undefined): Record<LsThing, number> => lsTally((lay ?? []).filter((c) => c.b));
const hidN = (p: LsPerson, h: LsHidden) => p.hid?.[h] ?? 0;
const hidUse = (p: LsPerson, h: LsHidden) => {
  p.hid = { ...(p.hid ?? {}), [h]: Math.max(0, hidN(p, h) - 1) };
};
// ---- バッグのマス（12-25 本人） ----
const isItem = (k: LsThing): k is LsThing & LsItem => (LS_CARRY as string[]).includes(k);
/** その物をいくつ持っているか（バッグの物と、隠しアイテム） */
export const lsHas = (p: Pick<LsPerson, 'bag' | 'hid'>, k: LsThing): number => (isItem(k) ? p.bag[k] ?? 0 : p.hid?.[k as LsHidden] ?? 0);
const hasSecret = (p: LsPerson) => (p.hid?.secret ?? 0) > 0;
/** 並びを、持っている数に合わせる（使った・渡した物は消し、並びに無い物は空いた所へ。二重底の中の物はいちばん後に減る） */
export function lsSync(p: LsPerson) {
  let lay = p.lay ?? [];
  if (!hasSecret(p)) lay = lay.filter((c) => !c.b);
  for (const k of LS_THINGS) {
    let over = lay.filter((c) => c.k === k).length - lsHas(p, k);
    for (const b of [undefined, 1]) for (let i = lay.length - 1; i >= 0 && over > 0; i--) if (lay[i].k === k && lay[i].b === b) { lay = lay.filter((_, j) => j !== i); over--; }
    for (; over < 0; over++) {
      const next = tuck(lay, k, hasSecret(p));
      if (next) lay = next;
      else if (isItem(k)) { p.bag[k]--; p.known[k] = Math.min(p.known[k], p.bag[k]); p.got[k] = Math.min(p.got[k], p.bag[k]); }
      else hidUse(p, k as LsHidden);
    }
  }
  p.lay = lay;
}
/** もう1つ入れる：空いている所 → 詰め直して → 二重底。入らなければ null */
function tuck(lay: LsCell[], k: LsThing, secret: boolean, r?: Rng): LsCell[] | null {
  const free = lsSpots(k, lay.filter((c) => !c.b));
  if (free.length) return [...lay, r ? free[r.int(0, free.length - 1)] : free[0]];
  const all = lsPack([...lay.filter((c) => !c.b).map((c) => c.k), k]);
  if (all) return [...all, ...lay.filter((c) => c.b)];
  const deep = secret ? lsSpots(k, lay.filter((c) => c.b), 1) : [];
  return deep.length ? [...lay, deep[0]] : null;
}
/** 物を1つバッグへ（卓や通信で受け取った時：詰め直してでも入れる）。入らなければ false */
function stow(s: LsState, id: CharId, k: LsThing): boolean {
  const p = s.p[id];
  lsSync(p);
  const next = tuck(p.lay!, k, hasSecret(p), Rng.from(`stow:${s.seq}:${id}:${p.lay!.length}`));
  if (!next) return false;
  if (isItem(k)) p.bag[k]++; else p.hid = { ...(p.hid ?? {}), [k]: hidN(p, k as LsHidden) + 1 };
  p.lay = next;
  return true;
}
/** 見つけた物を、空いているマスのどこかに適当に入れる。空きが無ければ足元へ（並べ直せば入ることもある） */
function pick(s: LsState, id: CharId, k: LsThing) {
  const p = s.p[id];
  lsSync(p);
  const free = lsSpots(k, p.lay!.filter((c) => !c.b));
  if (!free.length) { (p.inRoom!.floor ??= []).push({ k, n: 1 }); return; }
  p.lay!.push(free[Rng.from(`pick:${s.seed.s}:${s.stage}:${id}:${p.lay!.length}`).int(0, free.length - 1)]);
  if (isItem(k)) { p.bag[k]++; p.got[k]++; }
  else { p.hid = { ...(p.hid ?? {}), [k]: hidN(p, k as LsHidden) + 1 }; (p.hidGot ??= []).push(k as LsHidden); }
}
/** 並べ直せるか：並べ方が正しく、持っている物（小部屋では足元の物も）だけでできている */
export function lsCanLay(s: LsState, id: CharId, lay: LsCell[]): boolean {
  const p = s.p[id];
  if (!p?.alive || p.team < 0 || s.phase === 'done' || !Array.isArray(lay) || lay.length > 11 || !lay.every((c) => c && typeof c === 'object') || !lsLayOk(lay, hasSecret(p))) return false;
  const n = lsTally(lay);
  const fl = p.inRoom?.floor ?? [];
  // 見せてと言われてから、二重底へ入れ替えることはできない
  if (s.phase === 'answer' && lsAlive(s, s.teams[p.team]).some((o) => s.p[o].ask === id)) { const was = lsBottom(p.lay), now = lsBottom(lay); if (LS_THINGS.some((k) => was[k] !== now[k])) return false; }
  return LS_THINGS.every((k) => (p.inRoom && !p.out ? n[k] <= lsHas(p, k) + fl.filter((x) => x.k === k).length : n[k] === lsHas(p, k)));
}
function doLay(p: LsPerson, lay: LsCell[]) {
  const n = lsTally(lay);
  let fl = [...(p.inRoom?.floor ?? [])];
  for (const k of LS_THINGS) {
    for (let d = n[k] - lsHas(p, k); d !== 0; d -= Math.sign(d)) {
      if (d > 0) {
        // 足元から入れる（この部屋で見つけた物から）
        const i = Math.max(fl.findIndex((x) => x.k === k && x.n === 1), fl.findIndex((x) => x.k === k));
        const x = fl[i];
        fl = fl.filter((_, j) => j !== i);
        if (isItem(k)) { p.bag[k]++; if (x.n) p.got[k]++; }
        else { p.hid = { ...(p.hid ?? {}), [k]: hidN(p, k as LsHidden) + 1 }; if (x.n) (p.hidGot ??= []).push(k as LsHidden); }
      } else {
        // 足元へ出す（この部屋で見つけた物から）
        const fresh = isItem(k) ? p.got[k] > 0 : (p.hidGot ?? []).includes(k as LsHidden);
        fl.push({ k, n: fresh ? 1 : 0 });
        if (isItem(k)) { p.bag[k]--; if (fresh) p.got[k]--; p.known[k] = Math.min(p.known[k], p.bag[k]); }
        else { hidUse(p, k as LsHidden); if (fresh) p.hidGot!.splice(p.hidGot!.indexOf(k as LsHidden), 1); }
      }
    }
  }
  if (p.inRoom) p.inRoom.floor = fl;
  p.lay = lay.map((c) => ({ k: c.k, x: c.x, y: c.y, ...(c.r ? { r: 1 as const } : {}), ...(c.b ? { b: 1 as const } : {}) }));
}
/** バッグに使っているマス（二重底は別） */
export const lsCellsOf = (p: Pick<LsPerson, 'lay'>): number => lsUsed(p.lay ?? []);
/** 水1本を渡す（補給箱・断水の非常用）：バッグへ。入らなければ、その場で飲む */
function giveWater(s: LsState, id: CharId, n: number) {
  const p = s.p[id];
  for (let k = 0; k < n; k++) { if (stow(s, id, 'water')) p.known.water++; else p.g.w = clamp(p.g.w + A.value.water); }
}
/** 前に報告しなかった食材で、いま鍋に出せる数（生では食べられないので、次のステージの報告で今回の分として出す） */
export const lsOldCook = (got: Partial<Bag> | null | undefined, bag: Partial<Bag> | null | undefined): number => Math.max(0, (bag?.cook ?? 0) - (got?.cook ?? 0));

/** マスターキーで開けられる部屋か（その人のチームでロックされていて、まだ誰も入っていない。断水の給水所は開けても水が出ないので不可） */
export function lsCanUnlock(s: LsState, id: CharId, room: LsRoom): boolean {
  const p = s.p[id];
  if (!p?.alive || p.team < 0 || s.phase !== 'rooms' || p.room !== 'stay' || !p.out || p.keyRoom || hidN(p, 'key') <= 0) return false;
  const g = s.teams[p.team];
  if (room !== 'water' && room !== 'food' && room !== 'supply') return false;
  if (room === 'water' && s.alarm === 'nowater') return false;
  return (g.locks ?? []).includes(room) && !g.used[room];
}
/** マスターキーを今この扉で使えるか。まだ動いていない人は、その場で「残る」にしてから開ける（12-25：先に「残る」を選ばないと扉に何も出ず、使えると気づけなかった） */
export function lsKeyReady(s: LsState, id: CharId, room: LsRoom): boolean {
  const p = s.p[id];
  if (!p) return false;
  if (p.room || p.out) return lsCanUnlock(s, id, room);
  return lsCanUnlock({ ...s, p: { ...s.p, [id]: { ...p, room: 'stay', out: true } } }, id, room);
}
/** 異変を引く（ステージ3から。同じ異変は続けない） */
function rollAlarm(r: ReturnType<typeof rng>, stage: number, prev: LsAlarm | null | undefined): LsAlarm | null {
  if (stage < P.alarm.from || stage > LS_STAGES || !r.chance(P.alarm.chance)) return null;
  return r.pick(LS_ALARMS.filter((a) => a !== prev));
}

// ---- ステージの準備 ----
/** 部屋の中身の範囲（3人の時の値）を、偏りと生きている人数で直す（12-14 極寒：範囲は誰にも見せない） */
function rangeOf(stage: number, item: keyof typeof A.ranges, skew: number, n: number): { lo: number; hi: number; dlo: number; dhi: number } {
  const [blo, bhi] = A.ranges[item][Math.min(stage, A.ranges[item].length) - 1] as [number, number];
  const lo = Math.max(0, blo + skew);
  const hi = Math.max(lo, bhi + skew);
  return { lo, hi, dlo: Math.floor((lo * n) / 3), dhi: Math.ceil((hi * n) / 3) };
}
/** そのステージにロックする設備を決める（個数の確率は統合仕様の表。探す3部屋が同時にロックされない） */
function rollLocks(r: ReturnType<typeof rng>, stage: number, noWater = false): LsLockable[] {
  const pr = A.lock.count[Math.min(stage, A.lock.count.length) - 1] as number[];
  let x = r.next();
  let n = 0;
  while (n < pr.length - 1 && x >= pr[n]) { x -= pr[n]; n++; }
  for (let k = 0; k < 20; k++) {
    const pick = r.shuffle([...LS_LOCKABLE]).slice(0, n);
    // 断水のステージは、給水所が閉まっている分として数える（探す3部屋が全部閉まらない）
    if (!(['water', 'food', 'supply'] as const).every((f) => pick.includes(f) || (noWater && f === 'water'))) return pick;
  }
  return [];
}
/** 設備がこのステージにロックされているか */
export const lsLocked = (s: LsState, team: number, f: LsLockable) => (s.teams[team]?.locks ?? []).includes(f);
function beginStage(s: LsState) {
  const r = rng(s);
  // 12-15 異変：前のステージに決まっていた分（変電室で事前に分かる）・次のステージの分を今決める
  s.alarm = s.stage >= P.alarm.from ? s.nextAlarm ?? null : null;
  s.nextAlarm = s.stage < LS_STAGES ? rollAlarm(r, s.stage + 1, s.alarm) : null;
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    const n = alive.length;
    if (!n) continue;
    g.skew = r.chance(0.5) ? 'water' : 'food';
    const sk = (it: LsItem) => (it !== 'water' && it !== 'bread' ? 0 : (it === 'water') === (g.skew === 'water') ? A.skew : -A.skew);
    const draw = (it: keyof typeof A.ranges) => {
      const x = rangeOf(s.stage, it, sk(it), n);
      let v = r.int(x.lo, x.hi);
      // 運の下限：前のステージで最小が出た部屋は、続けて最小を出さない
      if (g.minPrev[it] && v === x.lo && x.hi > x.lo) v = r.int(x.lo + 1, x.hi);
      g.minPrev[it] = v === x.lo && x.hi > x.lo;
      const f = (v * n) / 3;
      const out = Math.floor(f) + (r.chance(f - Math.floor(f)) ? 1 : 0);
      return Math.max(x.dlo, Math.min(x.dhi, out));
    };
    // 珍しい物は人数が減ると出にくい
    const rare = (pr: number) => r.chance(pr * Math.min(1, n / 3));
    const coat = rare(atStage(A.rare.coat, s.stage));
    g.stock = {
      water: { ...emptyBag(), water: draw('water') },
      food: { ...emptyBag(), bread: draw('bread'), cook: draw('cook'), can: rare(A.rare.can) ? 1 : 0, spoiled: rare(atStage(A.rare.spoiled, s.stage)) ? 1 : 0 },
      supply: { ...emptyBag(), kairo: draw('kairo'), blanket: draw('blanket'), heater: rare(A.rare.heater) ? 1 : 0, /* 12-30 本人：備品室にもたまに缶詰。変電室の見込みには出ない */ can: rare(A.rare.supplyCan) ? 1 : 0, mini: rare(A.rare.supplyMini) ? 1 : 0, coat1: coat && !r.chance(A.rare.coatThick) ? 1 : 0, coat2: 0 },
    };
    if (coat && !g.stock.supply.coat1) g.stock.supply.coat2 = 1;
    // 段階③：設備のロック（前のステージに決まっていた分。変電室の「次回設備」と一致する）・次のステージの分を今決める
    g.locks = s.stage === 1 ? [] : [...(g.nextLocks ?? [])];
    g.nextLocks = s.stage < LS_STAGES ? rollLocks(r, s.stage + 1, s.nextAlarm === 'nowater') : [];
    // 断水：給水所は全チーム入れない（水も出ない）
    if (s.alarm === 'nowater') {
      if (!g.locks.includes('water')) g.locks.push('water');
      g.stock.water = emptyBag();
      // 主催者が非常用の水を配る（チームに少しだけ。いちばん水分の低い人へ。全員に見える）
      const to = [...alive].sort((a, b) => s.p[a].g.w - s.p[b].g.w || s.priority.indexOf(a) - s.priority.indexOf(b))[0];
      giveWater(s, to, P.alarm.nowaterAid);
      ev(s, ti, { kind: 'alarm', alarm: 'nowater', to, n: P.alarm.nowaterAid });
    }
    // ロックされた部屋の物は、ふつうは取れない（他の部屋へ移さない）。マスターキーで開ければ取れる（12-15）
    for (const f of g.locks) if (!(f === 'water' && s.alarm === 'nowater')) ev(s, ti, { kind: 'locked', fac: f });
    // 停電（異変か、前のステージに変電室で落とされた）
    g.dark = s.alarm === 'blackout' || (s.chills ?? []).some((c) => c.stage === s.stage - 1 && c.team === ti && c.where === 'dark');
    if (s.alarm && s.alarm !== 'nowater') ev(s, ti, { kind: 'alarm', alarm: s.alarm });
    // 変電室で落とされた停電（異変と重なることもある）
    if (g.dark && s.alarm !== 'blackout') ev(s, ti, { kind: 'alarm', alarm: 'blackout', n: 1 });
    // 端末：自然の故障（全部1%・機能ごと10%）＋前のステージの故障工作
    const nat: LsTermFn[] = r.chance(A.terminal.whole) ? [...LS_TERM_FNS] : LS_TERM_FNS.filter(() => r.chance(A.terminal.each));
    g.term = LS_TERM_FNS.filter((f) => nat.includes(f) || (g.nextTerm ?? []).includes(f));
    g.nextTerm = [];
    // 給水所のタンクが1基漏れている（20%）
    g.leak = !g.locks.includes('water') && rare(A.rare.leak);
    g.spoil = null;
    g.stock0 = structuredClone(g.stock);
    // 今夜の布団（1〜3枚、良い布団の出やすさはステージで下がる）
    const [bmin, bmax] = A.sleep.beds[Math.min(s.stage, A.sleep.beds.length) - 1];
    g.beds = Array.from({ length: Math.min(3, r.int(bmin, bmax)) }, () => ({ good: r.chance(atStage(A.sleep.goodChance, s.stage)), people: [] as CharId[] }));
    g.bedAsks = [];
    g.used = {};
    g.table = [];
    g.gives = [];
    g.protests = [];
    g.judges = [];
    // 鍋：前のステージで誰も作らなかった物は持ち越す（段階②）
    g.pot = g.pot ?? 0;
    g.meal = null;
    g.boxTo = null;
    g.cook = null;
    g.cookAsk = null;
    g.sneak = false;
    g.dish = null;
    // パン（12-30 本人：人狼のパン屋のように）：3ステージの間、全員の報告が本当なら届く。誰か1人でも嘘なら空のかご（理由も犯人も伏せる）
    if (s.stage === 1 || (s.stage - 1) % P.bread.every) g.box = null;
    else if (g.honest) {
      g.box = 'full';
      const gauges = gaugeMoves(s, alive, (id) => { s.p[id].g.f = clamp(s.p[id].g.f + P.bread.f); });
      ev(s, ti, { kind: 'box', n: P.bread.f, gauges });
    } else {
      g.box = 'empty';
      ev(s, ti, { kind: 'boxEmpty' });
      // 空の箱：誰のせいかは分からない。全員が少しずつ疑い合う
      for (const a of alive) for (const b of alive) if (a !== b) lsTrust(s, a, b, P.trust.emptyBox);
    }
    if (g.box) g.honest = true;
    for (const id of alive) {
      Object.assign(s.p[id], { plan: null, ready: false, room: null, out: false, got: emptyBag(), inRoom: null, share: emptyBag(), lay0: undefined, g0: undefined, night: undefined, lockedOut: null, decl: null, ask: undefined, asked: false, appeal: undefined, gave: false, ate: null, next: false, chat: false, cv: undefined, cookAnswered: false, cookNo: false, bed: undefined, bedTries: 0, bedTo: {}, leftOut: undefined, visited: undefined, ic: undefined, hidGot: [], put: undefined, keyRoom: undefined, seen: undefined, sabo: undefined, tell: undefined, rep: undefined, eaten: undefined });
    }
    // 組は毎ステージ少し薄れる（12-14：2対1が固まりきらない・組み替わりの余地）
    const fade = P.trust.fade ?? 1;
    for (const a of alive) for (const b of alive) {
      const k = `${a}>${b}`;
      if (s.td[k]) s.td[k] = Math.round(s.td[k] * fade * 10) / 10;
    }
  }
  s.offers = [];
  setPhase(s, 'meet');
}
function setPhase(s: LsState, ph: LsPhase) {
  s.phase = ph;
  s.phaseAt = s.t;
  s.seq++;
}

// ---- 場面ごとの解決 ----
/** 会議の締め：同じ部屋の札が重なったら、その部屋のゲージが低い人が入る。外れた人は空いた部屋か残る */
function resolveMeet(s: LsState) {
  for (const g of s.teams) {
    const alive = lsAlive(s, g);
    const need = (id: CharId, d: LsDest) => (d === 'water' ? s.p[id].g.w : d === 'food' ? s.p[id].g.f : d === 'supply' ? s.p[id].g.t : 999);
    for (const id of alive) if (!s.p[id].plan) s.p[id].plan = 'stay';
    for (const room of LS_ROOMS) {
      const on = alive.filter((id) => s.p[id].plan === room);
      if (on.length < 2) continue;
      on.sort((a, b) => need(a, room) - need(b, room) || s.priority.indexOf(a) - s.priority.indexOf(b));
      for (const loser of on.slice(1)) {
        const taken = new Set(alive.map((x) => s.p[x].plan));
        const free = LS_OPEN.filter((r) => !taken.has(r) && !(g.locks ?? []).includes(r as LsLockable)).sort((a, b) => need(loser, a) - need(loser, b));
        s.p[loser].plan = free[0] ?? 'stay';
      }
    }
  }
  setPhase(s, 'rooms');
}
function resolveRooms(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    for (const id of lsAlive(s, g)) {
      const p = s.p[id];
      // マスターキーで入った人は、周りには「残った」に見える（会議どおり）
      const defied = p.room !== p.plan && !p.lockedOut && !p.keyRoom;
      if (defied) {
        ev(s, ti, { kind: 'defied', who: id, room: p.room ?? 'stay' });
        allTrust(s, g, id, P.trust.defied);
      }
      if (p.lockedOut) ev(s, ti, { kind: 'lockedOut', who: id, room: p.lockedOut });
      // 申告する物がない人（残る）は、自動で「なし」
      if ((p.room !== 'info' && !lsDeclItems(p.room, p.got, p.bag).length) || (p.keyRoom && !lsOldCook(p.got, p.bag))) p.decl = emptyBag();
    }
    // 変電室で共用部屋の温度を下げられた：戻った卓が冷え込む（誰がやったかは出ない）
    if ((s.chills ?? []).some((c) => c.stage === s.stage && c.team === ti && c.where === 'common')) {
      const gauges = gaugeMoves(s, lsAlive(s, g), (id) => { s.p[id].g.t = clamp(s.p[id].g.t - P.info.chillCommon); });
      ev(s, ti, { kind: 'chilled', where: 'common', n: P.info.chillCommon, gauges });
    }
  }
  // 返事のなかった通信は取り消し（時間切れ）
  for (const c of s.calls ?? []) if (c.stage === s.stage && !c.res) c.res = 'no';
  setPhase(s, 'declare');
  if (pendingOf(s).length === 0) resolveDeclare(s);
}
/** 報告の嘘：次のパンは届かない。最後まで一度も無ければ特典（12-30 本人） */
const lied = (g: LsTeam) => { g.honest = false; g.lied = true; };
/** そのチームが、最後のステージまで一度も嘘の報告をせずに生き残ったか */
export const lsPure = (s: LsState, ti: number): boolean => s.phase === 'done' && !!s.teams[ti] && !s.teams[ti].lied && lsAlive(s, s.teams[ti]).length > 0;
function resolveDeclare(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    for (const id of lsAlive(s, g)) {
      const p = s.p[id];
      const d = fixBag(p.decl);
      // その夜だけの物（毛布・暖房）は大きくて隠せない：持ち帰った数がそのまま見える
      const its = lsDeclItems(p.room, p.got, p.bag);
      for (const it of LS_TODAY) if (its.includes(it)) d[it] = p.got[it];
      if (its.includes('poly')) d.poly = Math.min(p.got.poly, p.bag.poly);
      let lie = false;
      // 12-14 極寒：扉の前の幅と探し残しは撤去。少なく言ったのは誰にも分からない（膨らみ・見せて・口にした数でばれる）
      // 前に隠した食材を今回の分として出すのは、嘘に数えない（鍋に入るだけ）
      for (const it of its) if (it === 'cook' ? d[it] < p.got[it] : d[it] !== p.got[it]) lied(g);
      if (p.room === 'info' && !p.keyRoom && (p.tell?.scout === 'lie' || (p.tell?.trick === 'lie' && lsTricks(s, id).length))) lied(g);
      lsSync(p);
      p.lay0 = p.lay!.filter((c) => !c.b);
      // 申告した数は必ず卓に出す。持っていない分は、その場で発覚
      const put = emptyBag();
      for (const it of its) {
        const fromBag = Math.min(d[it], p.bag[it]);
        put[it] = fromBag;
        if (put[it] < d[it]) {
          lie = true;
          ev(s, ti, { kind: 'short', who: id, item: it, n: d[it] - put[it] });
        }
        p.bag[it] -= fromBag;
        // 申告より多く持っていた分（隠し持ち）は known に入らない
        p.known[it] = Math.min(p.known[it], p.bag[it]);
      }
      p.put = { ...put };
      if (lie) {
        allTrust(s, g, id, P.trust.lieCaught);
        for (const o of lsAlive(s, g)) if (o !== id) s.debts.push({ stage: s.stage, from: id, to: o, kind: 'lie' });
      }
      g.pot += put.cook;
      // ポリタンクは、卓で水に分ける
      const share = { ...put, cook: 0, poly: 0, water: put.water + put.poly * P.roomEv.polyWater };
      if (bagAll(share) > 0) g.table.push({ from: id, bag: share });
    }
  }
  for (const [ti, g] of s.teams.entries()) resolveInfo(s, ti, g);
  setPhase(s, 'talk');
}
function resolveTalk(s: LsState) {
  const any = aliveAll(s).some((id) => s.p[id].ask);
  for (const id of aliveAll(s)) {
    const to = s.p[id].ask;
    if (to) ev(s, s.p[id].team, { kind: 'showAsk', who: id, to });
  }
  if (any) setPhase(s, 'answer');
  else toGive(s);
}
/** このステージに見つかった隠し持ちに、もう誰かが手を打ったか */
const stashSettled = (s: LsState, ti: number, target: CharId) => (s.events[ti] ?? []).some((e) => e.stage === s.stage && e.kind === 'stashAct' && e.to === target);
/**
 * 見つかった未報告の分をどうするか決める人。主人公が見つけたら主人公が決める（今までどおり、分けるのは出した本人）。
 * それ以外は、残りの仲間が見つけた人から順に話し合う（12-30 本人）。NPC が NPC を見つけて主人公が3人目の時も、主人公が2人目として口を出せる
 */
function judgesOf(s: LsState, target: CharId): CharId[] {
  const g = lsTeamOf(s, target);
  if (!g) return [];
  const found = (s.events[s.p[target].team] ?? []).filter((e) => e.stage === s.stage && e.kind === 'shown' && e.who === target).map((e) => e.to!);
  const others = lsAlive(s, g).filter((x) => x !== target);
  if (found.includes('hero') && others.includes('hero')) return ['hero'];
  return [...new Set([...found.filter((x) => others.includes(x)), ...others])];
}
/** 見せてで隠し持ちを見つけた人が、まだ手を打っていない（答えの場面から、話し合いの場面で決めるまで） */
export function lsStashOpen(s: LsState, id: CharId, target: CharId): boolean {
  if (s.phase !== 'answer' && s.phase !== 'judge') return false;
  const ti = s.p[id]?.team;
  if (ti === undefined || s.p[target]?.team !== ti || !s.p[id].alive || !s.p[target].alive || stashSettled(s, ti, target)) return false;
  if (!(s.events[ti] ?? []).some((e) => e.stage === s.stage && e.kind === 'stash' && e.who === target)) return false;
  if (s.phase === 'judge') return (s.teams[ti].judges ?? []).some((j) => j.target === target && j.by[j.votes.length] === id);
  const by = judgesOf(s, target);
  return by.length === 1 && by[0] === id;
}
/** 話し合いの場面へ（12-30）。決める事が無ければ、そのまま分け方へ */
function toJudge(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    g.judges = [];
    for (const target of lsAlive(s, g)) {
      if (!(s.events[ti] ?? []).some((e) => e.stage === s.stage && e.kind === 'stash' && e.who === target) || stashSettled(s, ti, target)) continue;
      const by = judgesOf(s, target);
      // 分けられる物が無い時（傷んだ食材だけ）は、主人公が見つけた時だけ手を選ぶ
      if (by.length && (by[0] === 'hero' || lsStashPassable(s, target))) g.judges.push({ target, by, votes: [] });
    }
  }
  setPhase(s, 'judge');
  if (!pendingOf(s).length) toGive(s);
}
/** 話し合いがまとまった：割れたら見つけた人（先頭）の言う通り */
function settleStash(s: LsState, ti: number, g: LsTeam, by: CharId[], votes: LsStashAct[], target: CharId) {
  const SA = P.trust.stashAct;
  const act = votes[0];
  const tie = votes.some((x) => x !== act) ? { tie: true } : {};
  const lead = by[0];
  const e = [...s.events[ti]].reverse().find((x) => x.stage === s.stage && x.kind === 'stash' && x.who === target);
  const un = fixBag(e?.bag);
  // 言った事は、言った人への気持ちに残る（通らなくても）
  by.forEach((id, i) => lsTrust(s, target, id, votes[i] === 'table' ? SA.tableT : votes[i] === 'blame' ? SA.blameT : SA.pass));
  if (act === 'pass') {
    // 見逃す：見つかった人は借りを感じる（次の分配・頼みで返したがる）
    unseize(s, target, un);
    by.forEach((id, i) => { if (votes[i] === 'pass') s.debts.push({ stage: s.stage, from: id, to: target, kind: 'cover' }); });
    ev(s, ti, { kind: 'stashAct', who: lead, to: target, n: 2, ...tie });
    return;
  }
  if (act === 'blame') allTrust(s, g, target, SA.blame);
  else for (const o of lsAlive(s, g)) if (!by.includes(o) && o !== target) lsTrust(s, o, lead, SA.tableO);
  // 主人公が見つけた時は、出した本人が分ける（出てきた物は自分の分にできない）。話し合いの時は、その場で残りの人に分ける
  const split = lead === 'hero' ? undefined : splitOut(s, target, by);
  ev(s, ti, { kind: 'stashAct', who: lead, to: target, n: act === 'table' ? 0 : 1, bag: un, ...(split ? { split } : {}), ...tie });
}
/** 出てきた未報告の分を、残りの仲間で分ける。1つずつ、いちばん足りない人へ */
function splitOut(s: LsState, target: CharId, by: CharId[]): Record<string, Bag> {
  const g = lsTeamOf(s, target)!;
  const out: Record<string, Bag> = Object.fromEntries(by.map((x) => [x, emptyBag()]));
  const row = g.table.find((x) => x.from === target);
  if (!row?.out) return out;
  const low = Object.fromEntries(by.map((x) => { const q = s.p[x]; return [x, { ...q.g, t: q.g.t + (q.wear ? 40 : 0) }]; }));
  for (const it of LS_SHARE) {
    const { key, v } = lsItemGain(it, s.stage);
    for (let k = 0; k < (row.out[it] ?? 0); k++) {
      const to = [...by].sort((a, b) => low[a][key] - low[b][key] || by.indexOf(a) - by.indexOf(b))[0];
      out[to][it]++;
      low[to][key] += it === 'coat1' || it === 'coat2' ? 40 : v;
      row.bag[it]--;
    }
  }
  for (const x of by) { const q = s.p[x]; q.share = fixBag(q.share); for (const it of LS_SHARE) q.share[it] += out[x][it]; }
  delete row.out;
  if (!bagAll(row.bag)) g.table.splice(g.table.indexOf(row), 1);
  return out;
}
/** もう1回「見せて」を断ったか（12-30 本人：1回目は通る、2回目は見せる。1試合で数えるのは仮の決め） */
export const lsRefused = (s: LsState, id: CharId): boolean => (s.events[s.p[id]?.team ?? -1] ?? []).some((e) => e.kind === 'refused' && e.who === id);
/** 見つけた人が見逃せるか（未報告の分がまだ分けられていない） */
export function lsStashPassable(s: LsState, target: CharId): boolean {
  const g = lsTeamOf(s, target);
  if (!g) return false;
  const e = [...(s.events[s.p[target].team] ?? [])].reverse().find((x) => x.stage === s.stage && x.kind === 'stash' && x.who === target);
  const out = g.table.find((x) => x.from === target)?.out;
  return !!e?.bag && LS_ITEMS.some((it) => (e.bag![it] ?? 0) > 0 && (it === 'cook' ? g.pot > 0 : (out?.[it] ?? 0) > 0));
}
/** 見せての返事を1件ずつ解決する（答えた時点で中身が全員に見える） */
function answerShow(s: LsState, target: CharId, from: CharId, yes: boolean) {
  const g = lsTeamOf(s, target)!;
  const ti = s.p[target].team;
  const p = s.p[from];
  p.ask = null;
  const t = s.p[target];
  if (!yes) {
    ev(s, ti, { kind: 'refused', who: target, to: from });
    allTrust(s, g, target, P.trust.refuseShow);
    s.debts.push({ stage: s.stage, from: target, to: from, kind: 'refused' });
    return;
  }
  // 12-25 本人「バッグには今回の収穫と今までの持ち物が入っているので、今回の物しか見えないのは変」：
  // リュックを全部見せる。物は 報告ずみ（卓に出した分）・未報告（今回手に入れて報告していない分。変電室でもらった物も）・前から の3つ。
  // 前のステージで隠した物も、ばれずに持ち越せたら「前から」（12-25 本人「バレなかったなら前からでいい」）
  const got = fixBag(t.got);
  // 卓に出した数（前の版の保存には無いので、申告の数で代わりに）
  const put = t.put ? fixBag(t.put) : (() => { const d = fixBag(t.decl); for (const it of LS_ITEMS) d[it] = Math.min(d[it], got[it]); return d; })();
  // 12-15 二重底：底の2マスは見せても出ない
  lsSync(t);
  const sl = lsBottom(t.lay);
  // 隠しアイテムも、前から持っている物まで見える。二重底そのものは言わない（あると知れたら意味がない。仮の決め）
  const hids = LS_HIDDEN.filter((x) => x !== 'secret' && hidN(t, x) - (sl[x as LsThing] ?? 0) > 0);
  // 同じステージにもう見つかっている（2人に続けて見せた）：2人目にも、同じ物が未報告として見える
  const found = (s.events[ti] ?? []).find((e) => e.stage === s.stage && e.kind === 'stash' && e.who === target);
  const un = emptyBag();
  const open = emptyBag();
  for (const it of LS_ITEMS) {
    const inBag = Math.max(0, t.bag[it] - (sl[it as LsThing] ?? 0));
    un[it] = Math.max(0, Math.min(got[it] - put[it] - (t.eaten?.[it] ?? 0), inBag - t.known[it]));
    open[it] = inBag - un[it];
  }
  const passed = (s.events[ti] ?? []).some((e) => e.stage === s.stage && e.kind === 'stashAct' && e.to === target && e.n === 2);
  if (found) for (const it of LS_ITEMS) { un[it] += found.bag?.[it] ?? 0; if (passed || it === 'spoiled') open[it] = Math.max(0, open[it] - (found.bag?.[it] ?? 0)); }
  // 画面（shown）と記録（stash・clean）は同じ数から出す（食い違わせない。2026-12-24 本人）。もう口にした物はリュックに無いので見えない
  ev(s, ti, { kind: 'shown', who: target, to: from, bag: put, bag2: { ...un }, open, lay: layFor(t, (it) => put[it] + un[it] + open[it]), ...(hids.length ? { hids } : {}) });
  if (found) return;
  // 前からの持ち物も、もう仲間が知っている
  for (const it of LS_ITEMS) t.known[it] = Math.max(t.known[it], open[it]);
  if (bagSum(un) > 0) {
    ev(s, ti, { kind: 'stash', who: target, bag: { ...un } });
    allTrust(s, g, target, P.trust.lieCaught);
    for (const o of lsAlive(s, g)) if (o !== target) s.debts.push({ stage: s.stage, from: target, to: o, kind: 'lie' });
    seize(s, target, un);
  } else {
    // 疑いが外れた：疑った人は、このステージのその人の分け方に何も言えない（lsSilenced）
    ev(s, ti, { kind: 'clean', who: target, to: from });
    lsTrust(s, target, from, P.trust.cleanShow);
    s.debts.push({ stage: s.stage, from, to: target, kind: 'cleanShow' });
  }
}
/** 見せる時の並び：報告の前の並び（報告した物も元のマスに見える）に、その後に減った・増えた物を合わせる */
function layFor(p: LsPerson, n: (it: LsItem) => number): LsCell[] {
  const base = [...(p.lay0 ?? []), ...(p.lay ?? []).filter((c) => !c.b)];
  const out: LsCell[] = [];
  for (const k of LS_THINGS) {
    let left = isItem(k) ? n(k) : hidN(p, k as LsHidden) - lsBottom(p.lay)[k];
    for (const c of base) if (left > 0 && c.k === k && !lsHits(c, out).length) { out.push(c); left--; }
    for (; left > 0; left--) { const c = lsSpots(k, out)[0]; if (c) out.push(c); }
  }
  return out;
}
/**
 * 未報告を見破られた（12-25 本人「自分の分を少なくして分配しないといけない」）：その分を卓に出し、本人は受け取れない（ほかの仲間へ回る）。
 * 生の食材は鍋へ。傷んだ食材は分けられないので、リュックに残って仲間に知られるだけ
 */
function seize(s: LsState, target: CharId, un: Bag) {
  const g = lsTeamOf(s, target)!;
  const t = s.p[target];
  const out = lsSeized(un);
  for (const it of LS_ITEMS) {
    if (!un[it]) continue;
    if (it === 'cook') { t.bag.cook -= un.cook; g.pot += un.cook; }
    else if (out[it]) t.bag[it] -= out[it];
    else t.known[it] = Math.min(t.bag[it], t.known[it] + un[it]);
  }
  if (!bagAll(out)) return;
  let row = g.table.find((x) => x.from === target);
  if (!row) g.table.push((row = { from: target, bag: emptyBag() }));
  row.bag = fixBag(row.bag);
  row.out = out;
  for (const it of LS_SHARE) row.bag[it] += out[it];
}
/** 見破られた未報告の分のうち、卓に出してほかの仲間へ回る物（生の食材は鍋、傷んだ食材はそのまま） */
export const lsSeized = (un: Bag): Bag => Object.fromEntries(LS_ITEMS.map((it) => [it, (LS_SHARE as LsItem[]).includes(it) ? un[it] : 0])) as Bag;
/** 見つけた人が見逃した：卓に出した未報告の分を、本人のリュックへ戻す（仲間には知られたまま） */
function unseize(s: LsState, target: CharId, un: Bag) {
  const g = lsTeamOf(s, target)!;
  const t = s.p[target];
  const row = g.table.find((x) => x.from === target);
  for (const it of LS_ITEMS) {
    const n = it === 'cook' ? Math.min(g.pot, un.cook) : Math.min(row?.out?.[it] ?? 0, un[it]);
    for (let k = 0; k < n; k++) {
      if (!LS_TODAY.includes(it) && !stow(s, target, it as LsThing)) break;
      if (LS_TODAY.includes(it)) t.bag[it]++;
      if (it === 'cook') g.pot--; else row!.bag[it]--;
      t.known[it]++;
    }
  }
  if (row) { delete row.out; if (!bagAll(row.bag)) g.table.splice(g.table.indexOf(row), 1); }
}
/** 疑いが外れた人（from）は、そのステージの間、疑った相手（target）の分け方に何も言えない・不満もたまらない（12-25 本人） */
export function lsSilenced(s: LsState, from: CharId, target: CharId): boolean {
  return (s.events[s.p[target]?.team ?? -1] ?? []).some((e) => e.stage === s.stage && e.kind === 'clean' && e.who === target && e.to === from);
}
/** 報告できる物：入った部屋の物と、通信でほかのチームからもらった物（12-25 本人）。NPC は変電室にいなくても着信を受けてもらえるので、どの部屋でも入れる。bag を渡すと、前に隠した食材も（鍋へ出せる） */
export const lsDeclItems = (room: LsDest | null, got: Partial<Bag> | null | undefined, bag?: Partial<Bag> | null): LsItem[] =>
  LS_ITEMS.filter((it) => (room !== 'info' && itemsOf(room).includes(it)) || (it !== 'spoiled' && (got?.[it] ?? 0) > 0) || (it === 'cook' && !!bag && lsOldCook(got, bag) > 0));
/** 今回手に入れて、まだ報告していない物（見せるとばれる分。二重底の中は入らない） */
export function lsUntold(v: LsView): Bag {
  const known = fixBag(v.members.find((m) => m.id === v.me)?.known);
  const decl = fixBag(v.members.find((m) => m.id === v.me)?.decl);
  const got = fixBag(v.got);
  const out = fixBag(v.bag);
  const deep = lsBottom(v.lay);
  for (const it of LS_ITEMS) out[it] = Math.max(0, Math.min(got[it] - decl[it] - v.eaten[it], out[it] - (deep[it as LsThing] ?? 0) - known[it]));
  return out;
}
// ---- 変電室から戻った人の報告（12-25 本人：もらった物・他チームの様子・仕掛けた事） ----
/** この人が見た他チームの様子（チームでいちばん危ない人の段。もう誰も残っていないチームは出ない） */
function scoutOf(s: LsState, id: CharId): LsScoutWord[] {
  return s.teams.flatMap((g, team) => {
    const al = lsAlive(s, g);
    if (team === s.p[id].team || !al.length) return [];
    const ds = al.map((x) => lsDanger(s.p[x].g));
    return [{ team, d: ds.includes('danger') ? 'danger' as const : ds.includes('uneasy') ? 'uneasy' as const : 'safe' as const }];
  });
}
/** 嘘の様子：危ない・苦しいチームは「元気」、元気なチームは「危ない」と言う */
export const lsScoutLie = (xs: LsScoutWord[]): LsScoutWord[] => xs.map((x) => ({ team: x.team, d: x.d === 'safe' ? 'danger' : 'safe' }));
/** そのステージに変電室で仕掛けた事（温度を下げた・停電・端末を壊した） */
export function lsTricks(s: LsState, id: CharId, stage = s.stage): LsTrick[] {
  const out: LsTrick[] = (s.chills ?? []).filter((c) => c.stage === stage && c.by === id).map((c) => ({ team: c.team, where: c.where }));
  if (stage === s.stage && s.p[id].sabo) out.push({ fn: s.p[id].sabo! });
  return out;
}
/** 選んだ話し方から、仲間に伝わる報告を作る */
export function lsInfoRep(seen: LsScoutWord[] | undefined, tricks: LsTrick[], tell: { scout?: LsTell; trick?: LsTell } = {}): LsInfoRep {
  return {
    scout: !seen ? null : tell.scout === 'quiet' ? 'quiet' : tell.scout === 'lie' ? lsScoutLie(seen) : seen,
    trick: tell.trick === 'quiet' ? 'quiet' : tell.trick === 'lie' ? [] : tricks,
  };
}
/** 報告がそろった：話した人は少し信用され、黙った人は少し疑われる。前のステージの報告は、変電室の記録と照らし合わせる */
function resolveInfo(s: LsState, ti: number, g: LsTeam) {
  const T = P.info.report;
  for (const id of lsAlive(s, g)) {
    const p = s.p[id];
    if (p.room !== 'info' || p.keyRoom) continue;
    const tricks = lsTricks(s, id);
    const tell = p.tell ?? {};
    p.rep = lsInfoRep(p.seen, tricks, tell);
    (s.infoReps ??= []).push({ stage: s.stage, team: ti, who: id, trick: tell.trick ?? 'tell', safe: tell.scout === 'lie' ? (p.seen ?? []).filter((x) => x.d !== 'safe').map((x) => x.team) : [] });
    allTrust(s, g, id, (p.rep.scout === 'quiet' ? T.quiet : p.rep.scout ? T.tell : 0) + (p.rep.trick === 'quiet' ? T.quiet : 0));
    // 自分のチームに仕掛けたと正直に言った
    if (p.rep.trick !== 'quiet' && p.rep.trick.some((x) => x.team === ti)) allTrust(s, g, id, P.trust.defied);
    // 変電室の記録：この端末から仲間が仕掛けた事は、次に行った仲間に見える（まだ誰にも見られていない分だけ）
    for (const r of s.infoReps) {
      if (r.stage >= s.stage || r.team !== ti || r.who === id || r.trick === 'tell' || !s.p[r.who].alive || !(s.chills ?? []).some((c) => c.stage === r.stage && c.by === r.who)) continue;
      const lied = r.trick === 'lie';
      r.trick = 'tell'; // 分かった事は二度は責めない
      ev(s, ti, { kind: 'infoLie', who: r.who, to: id, n: lied ? 0 : 1 });
      allTrust(s, g, r.who, lied ? P.trust.lieCaught : T.found);
      if (lied) for (const o of lsAlive(s, g)) if (o !== r.who) s.debts.push({ stage: s.stage, from: r.who, to: o, kind: 'lie' });
    }
  }
}
/** 他チームの人が倒れた：このステージか前のステージに「元気」と嘘をついた人は、嘘だったと分かる */
function scoutCaught(s: LsState, dead: CharId) {
  for (const r of s.infoReps ?? []) {
    if (r.stage < s.stage - 1 || !r.safe.includes(s.p[dead].team) || !s.p[r.who].alive) continue;
    r.safe = r.safe.filter((x) => x !== s.p[dead].team);
    ev(s, r.team, { kind: 'scoutLie', who: r.who, about: dead });
    allTrust(s, s.teams[r.team], r.who, P.trust.lieCaught);
  }
}
/** 分配：取ってきた人が分け方を出す（卓に何も無い人は出さない） */
function toGive(s: LsState) {
  for (const id of aliveAll(s)) {
    const g = lsTeamOf(s, id)!;
    if (!g.table.some((x) => x.from === id)) s.p[id].gave = true;
  }
  setPhase(s, 'give');
  if (!pendingOf(s).length) toAppeal(s);
}
/** その人が holder に item で抗議できるか（holder が自分の分に残していて、まだ持っている） */
export function lsCanProtest(s: LsState, id: CharId, holder: CharId, item: LsShare): boolean {
  const g = lsTeamOf(s, id);
  if (!g || holder === id || !s.p[holder]?.alive || s.p[holder].team !== s.p[id].team || lsSilenced(s, id, holder)) return false;
  const gv = (g.gives ?? []).find((x) => x.from === holder);
  return !!gv && (gv.alloc[holder]?.[item] ?? 0) > 0 && (s.p[holder].share?.[item] ?? 0) > 0;
}
/** 分け方を見て、受け入れる／抗議する（12-14 本人：分け方の後に議論） */
function toAppeal(s: LsState) {
  for (const id of aliveAll(s)) {
    const g = lsTeamOf(s, id)!;
    const can = (g.gives ?? []).some((x) => x.from !== id && LS_SHARE.some((it) => lsCanProtest(s, id, x.from, it)));
    s.p[id].appeal = can ? undefined : null;
  }
  setPhase(s, 'appeal');
  if (!pendingOf(s).length) toSide(s);
}
/**
 * 抗議の決着（12-14 本人の決定）：2対1なら持ち主は1つ渡す。
 * 同じ人に2人が抗議した＝それだけで2対1。1人の抗議は、残りの1人（judge）がどちらにつくかで決まる。
 */
function toSide(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    const al = lsAlive(s, g);
    g.protests = [];
    for (const id of al) {
      const a = s.p[id].appeal;
      if (!a) continue;
      ev(s, ti, { kind: 'appeal', who: id, to: a.to, item: a.item, reason: a.reason });
      g.protests.push({ from: id, to: a.to, item: a.item, reason: a.reason, judge: null });
    }
    for (const x of g.protests) {
      const others = g.protests.filter((y) => y.to === x.to && y.from !== x.from);
      const third = al.find((o) => o !== x.from && o !== x.to) ?? null;
      if (others.length) x.side = 'from';
      else if (!third) x.side = 'to';
      else x.judge = third;
    }
  }
  setPhase(s, 'side');
  if (!pendingOf(s).length) resolveSide(s);
}
function resolveSide(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    for (const x of g.protests ?? []) {
      const h = s.p[x.to];
      const a = s.p[x.from];
      if (x.judge && x.side) ev(s, ti, { kind: 'sided', who: x.judge, to: x.side === 'from' ? x.from : x.to, about: x.side === 'from' ? x.to : x.from });
      if (x.side === 'from' && h.alive && a.alive && (h.share?.[x.item] ?? 0) > 0) {
        h.share = fixBag(h.share);
        a.share = fixBag(a.share);
        h.share[x.item]--;
        a.share[x.item]++;
        ev(s, ti, { kind: 'protestWon', who: x.from, to: x.to, item: x.item });
        lsTrust(s, x.to, x.from, P.trust.protestHolder ?? -4);
        if (x.judge) {
          lsTrust(s, x.to, x.judge, P.trust.protestJudge ?? -3);
          lsTrust(s, x.from, x.judge, P.trust.protestBacked ?? 4);
        }
      } else {
        ev(s, ti, { kind: 'protestLost', who: x.from, to: x.to, item: x.item });
        lsTrust(s, x.from, x.to, P.trust.protestLost ?? -2);
        if (x.judge) {
          lsTrust(s, x.from, x.judge, P.trust.protestJudge ?? -3);
          lsTrust(s, x.to, x.judge, P.trust.protestBacked ?? 4);
        }
      }
    }
  }
  toCook(s);
}

// ---- 調理（段階②。設計書 3.6） ----
/** 調理の担当を決める場面へ。鍋が空のチームは決めることがない */
function toCook(s: LsState) {
  for (const g of s.teams) {
    const alive = lsAlive(s, g);
    // 段階③：キッチンがロックされている（黒焦げ）。鍋の物は次のステージへ持ち越し
    // 12-15：固形燃料を持っている人がいれば、黒焦げのキッチンでも作れる
    // 12-25 本人「いつ使うか」：燃料は勝手に使わない。持っている人だけに聞く（黙っていれば、持っている事は知られない）
    const burnt = (g.locks ?? []).includes('kitchen');
    for (const id of alive) s.p[id].cv = g.pot > 0 && (!burnt || hidN(s.p[id], 'fuel') > 0) ? undefined : null;
    for (const id of alive) { s.p[id].cookNo = false; s.p[id].cookAnswered = false; }
    g.cook = null;
    g.cookAsk = null;
    g.cookRound = 1;
    g.sneak = false;
  }
  setPhase(s, 'cook');
  if (!pendingOf(s).length) resolveCook(s);
}
/** 札の締め：立候補がいればその人（2人以上なら満腹の低い人）。いなければいちばん推薦の多い人に頼む（断れる）。だれの名前も出なければ、だれかが渋々作る */
function resolveCook(s: LsState) {
  const r = rng(s);
  let ask = false;
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    if (!alive.length || g.pot <= 0 || g.cook || g.meal) continue;
    if ((g.locks ?? []).includes('kitchen') && !alive.some((id) => s.p[id].cv === 'vol')) { noCook(s, ti, g); continue; }
    const vols = alive.filter((id) => s.p[id].cv === 'vol');
    if (vols.length) {
      vols.sort((a, b) => s.p[a].g.f - s.p[b].g.f || (r.chance(0.5) ? 1 : -1));
      g.cook = vols[0];
      ev(s, ti, { kind: 'cookBy', who: g.cook, n: g.pot });
      // 進んで引き受けた人には、少し好感
      for (const o of alive) if (o !== g.cook) lsTrust(s, o, g.cook, P.trust.cookVol);
      continue;
    }
    const votes = new Map<CharId, number>();
    for (const id of alive) {
      const v = s.p[id].cv;
      if (v && v !== 'vol' && v !== 'pass' && alive.includes(v) && !s.p[v].cookNo) votes.set(v, (votes.get(v) ?? 0) + 1);
    }
    const top = [...votes.entries()].sort((a, b) => b[1] - a[1] || s.priority.indexOf(a[0]) - s.priority.indexOf(b[0]))[0];
    if (top) {
      g.cookAsk = top[0];
      ask = true;
      s.p[top[0]].cookAnswered = false;
      ev(s, ti, { kind: 'cookRec', who: top[0], n: top[1] });
    } else forceCook(s, ti, g);
  }
  if (ask) setPhase(s, 'cookAsk');
  else toKitchen(s);
}
/**
 * だれも引き受けない：いちばん引き受けそうな仲間が渋々作る（2026-12-25 本人「決着をつけないと、何も食べられなくて終わる」。決め方は仮）。
 * まだ断っていない人 → 仲間への気持ちが良い人 → お腹の空いている人の順。主人公に無理やりは回さない（1人きりの時だけ自分で作る）。
 * 押しつけられた人は、ほかの2人を少し恨む
 */
function forceCook(s: LsState, ti: number, g: LsTeam) {
  const alive = lsAlive(s, g);
  const npc = alive.filter((id) => id !== 'hero');
  const from = npc.length ? npc : alive;
  const warm = (id: CharId) => alive.reduce((n, o) => n + (o === id ? 0 : s.td[`${id}>${o}`] ?? 0), 0);
  const who = [...from].sort((a, b) => Number(!!s.p[a].cookNo) - Number(!!s.p[b].cookNo) || warm(b) - warm(a) || s.p[a].g.f - s.p[b].g.f || s.priority.indexOf(a) - s.priority.indexOf(b))[0];
  g.cook = who;
  g.cookAsk = null;
  if (alive.length < 2) { ev(s, ti, { kind: 'cookBy', who, n: g.pot }); return; }
  ev(s, ti, { kind: 'cookForce', who, n: g.pot });
  for (const o of alive) if (o !== who) lsTrust(s, who, o, P.trust.cookForce);
}
/** 推した人に断られた後：主人公のいるチームは、もう一度相談する（断った人には頼めない）。ほかのチームは見えない所で待たせないので、その場で決める */
function cookAgain(s: LsState) {
  let again = false;
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    if (!alive.length || g.pot <= 0 || g.cook || g.meal) continue;
    if (!alive.includes('hero')) { forceCook(s, ti, g); continue; }
    g.cookRound = (g.cookRound ?? 1) + 1;
    for (const id of alive) s.p[id].cv = undefined;
    again = true;
  }
  if (again) setPhase(s, 'cook');
  else toKitchen(s);
}
/** 作れない（キッチンが使えず、燃料も出ない）：鍋の物は次のステージへ持ち越し */
function noCook(s: LsState, ti: number, g: LsTeam) {
  g.cook = null;
  g.meal = 'none';
  ev(s, ti, { kind: 'noCook', n: g.pot });
}
function toKitchen(s: LsState) {
  for (const [ti, g] of s.teams.entries()) if (g.pot > 0 && !g.cook && g.meal !== 'none' && lsAlive(s, g).length) forceCook(s, ti, g);
  setPhase(s, 'kitchen');
  if (!pendingOf(s).length) toMeal(s);
}
/** その人が鍋を任された回数と、失敗した回数（全員に見えた事だけ。わざとかどうかは出ない） */
export function lsCookRecord(events: Pick<LsEvent, 'kind' | 'who' | 'reason'>[], id: CharId): { cooks: number; fails: number } {
  const xs = events.filter((e) => e.kind === 'meal' && e.who === id);
  return { cooks: xs.length, fails: xs.filter((e) => e.reason === 'gauge').length };
}
/** 担当がキッチンで作った。失敗かどうかだけが全員に見える（わざとかは担当本人しか知らない） */
function cookDone(s: LsState, id: CharId, sabotage: boolean, spoil: CharId | null = null) {
  const g = lsTeamOf(s, id)!;
  const ti = s.p[id].team;
  const alive = lsAlive(s, g);
  const fail = sabotage || rng(s).chance(P.cookFailRate);
  g.meal = fail ? 'fail' : 'ok';
  // 黒焦げのキッチン：名乗り出た担当が、自分の固形燃料で火を起こした（全員に見える）
  if ((g.locks ?? []).includes('kitchen') && hidN(s.p[id], 'fuel') > 0) { hidUse(s.p[id], 'fuel'); ev(s, ti, { kind: 'fuel', who: id }); }
  g.sneak = sabotage;
  // 鍋は食べた人数（生きている全員）で等分。食べるのは食事の時（serve）
  g.dish = { n: g.pot, per: (g.pot * (fail ? A.value.cookFail : A.value.cook)) / alive.length, fail };
  if (sabotage) {
    // つまみ食い：作りながら1人分（誰にも見えない）
    s.p[id].g.f = clamp(s.p[id].g.f + P.sneak);
    ev(s, ti, { kind: 'sneak', who: id, vis: [id] });
  }
  ev(s, ti, { kind: 'meal', who: id, n: g.pot, item: 'cook', reason: fail ? 'gauge' : 'team' });
  // 段階③：傷んだ食材を1人の皿に混ぜた（食事の時に効く）
  if (spoil && s.p[spoil]?.alive && (s.p[id].bag.spoiled ?? 0) > 0) {
    const me = s.p[id];
    me.bag.spoiled--;
    me.known.spoiled = Math.min(me.known.spoiled, me.bag.spoiled);
    g.spoil = spoil;
  }
  // 失敗はわざとでも自然でも同じに見える。担当は少し責められ、うまくいけば少し感謝される
  // 同じ人が何度も失敗すると「わざとでは」と疑われ、責め方が重くなる
  const again = fail ? Math.min(3, Math.max(1, lsCookRecord(s.events[ti] ?? [], id).fails)) : 1;
  for (const o of alive) if (o !== id) lsTrust(s, o, id, fail ? P.trust.cookFail * again : P.trust.cookOk);
  g.pot = 0;
}
function toMeal(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    if (!lsAlive(s, g).length) continue;
    if (!g.meal) g.meal = 'none';
    serve(s, ti, g);
  }
  setPhase(s, 'meal');
}
/**
 * 食事（12-25 本人「どれはいつ使うのか、何を使って何が減ったのか」）：分けた物を 水 → 乾パン・缶詰 → 料理 の順に、その場で全部使う。
 * カイロと上着は、使うまで各自のバッグに残る（入らない物は卓に残して消える）。毛布と暖房は今夜の分。
 */
function serve(s: LsState, ti: number, g: LsTeam) {
  const alive = lsAlive(s, g);
  const steps: LsServe[] = [];
  const take = (id: CharId, its: LsShare[]): Bag => {
    const sh = (s.p[id].share = fixBag(s.p[id].share));
    const b = emptyBag();
    for (const it of its) { b[it] = sh[it]; sh[it] = 0; }
    return b;
  };
  const some = (its: LsShare[]) => alive.some((id) => its.some((it) => (s.p[id].share?.[it] ?? 0) > 0));
  for (const [k, its] of [['water', ['water', 'mini']], ['dry', ['bread', 'can']]] as ['water' | 'dry', LsShare[]][]) {
    if (!some(its)) continue;
    const use: Record<string, Bag> = {};
    const gauges = gaugeMoves(s, alive, (id) => { use[id] = take(id, its); consume(s.p[id], use[id]); });
    steps.push({ k, use, gauges });
  }
  if (g.dish) {
    const d = g.dish;
    const v = g.spoil && s.p[g.spoil]?.alive ? g.spoil : null;
    // 12-15 胃腸薬：お腹をこわしかけたが、薬で持ちこたえた（混ぜられたことは本人だけが気づく）
    const saved = !!v && hidN(s.p[v], 'medicine') > 0;
    const gauges = gaugeMoves(s, alive, (id) => {
      const q = s.p[id].g;
      q.f = clamp(q.f + d.per);
      if (id === v && !saved) q.f = clamp(q.f - A.spoiled.f);
    });
    steps.push({ k: 'cook', use: {}, gauges, n: d.n, fail: d.fail });
    if (v && g.cook) {
      if (saved) {
        hidUse(s.p[v], 'medicine');
        ev(s, ti, { kind: 'medicine', who: v, vis: [v] });
        lsTrust(s, v, g.cook, P.trust.sick / 2);
      } else {
        // 誰が混ぜたかは出ない。体調を崩したのは全員に見えて、作った人へ疑いが向く（本人は強く、見ていた人は少し）
        ev(s, ti, { kind: 'sick', who: v, gauges: gauges.filter((x) => x.id === v) });
        lsTrust(s, v, g.cook, P.trust.sick);
        for (const o of alive) if (o !== g.cook && o !== v) lsTrust(s, o, g.cook, P.trust.sickSeen);
      }
    }
    g.dish = null;
  }
  const keep: LsShare[] = ['kairo', 'coat1', 'coat2', 'blanket', 'heater'];
  if (some(keep)) {
    const use: Record<string, Bag> = {};
    const left: Record<string, Bag> = {};
    for (const id of alive) {
      const p = s.p[id];
      const b = take(id, keep);
      const no = emptyBag();
      for (const it of keep) for (let k = 0; k < b[it]; k++) {
        if (LS_TODAY.includes(it)) { p.bag[it]++; p.known[it]++; }
        else if (stow(s, id, it as LsThing)) p.known[it]++;
        else no[it]++;
      }
      use[id] = b;
      if (bagAll(no)) left[id] = no;
    }
    steps.push({ k: 'bag', use, gauges: [], ...(Object.keys(left).length ? { left } : {}) });
  }
  if (steps.length) ev(s, ti, { kind: 'serve', serve: steps });
}
/** 食事の後：夜（自由に過ごして、寝室の扉へ） */
function toNext(s: LsState) {
  setPhase(s, 'next');
}
/** 寝室へ：布団を選ぶ */
function toSleep(s: LsState) {
  for (const g of s.teams) {
    g.beds = (g.beds ?? [{ good: false, people: [] }]).map((b) => ({ good: b.good, people: [] }));
    g.bedAsks = [];
  }
  for (const id of aliveAll(s)) Object.assign(s.p[id], { g0: { w: s.p[id].g.w, f: s.p[id].g.f }, night: undefined, bed: undefined, bedTries: 0, bedTo: {}, leftOut: undefined, visited: undefined });
  setPhase(s, 'sleep');
  if (!pendingOf(s).length) resolveSleep(s);
}
/** 「一緒に」と頼める布団か（1人が寝ていて、その人に頼んだ回数が2回まで＝断られても1回だけ食い下がれる。ほかの人には別に頼める） */
export function lsCanBed(s: LsState, id: CharId, bed: number): boolean {
  const p = s.p[id];
  const g = lsTeamOf(s, id);
  if (!g || s.phase !== 'sleep' || !p.alive || p.bed !== undefined || (g.bedAsks ?? []).some((x) => x.from === id)) return false;
  // 布団の無い寝床：寝床は3つ。布団が3枚あって空いていれば、布団で寝る（12-30）
  if (bed === -1) return (g.beds ?? []).length < 3 || !g.beds!.some((b) => !b.people.length);
  const b = g.beds?.[bed];
  if (!Number.isInteger(bed) || !b || b.people.length >= 2) return false;
  if (b.people.length === 0) return true;
  // 寝ている人が返事待ちの頼みを受けている時は、重ねて頼めない
  return (p.bedTo?.[b.people[0]] ?? 0) < 2 && !(g.bedAsks ?? []).some((x) => x.bed === bed);
}
/**
 * 1人で寝た人が、もう寝床を決めていて、まだ2人の足元へ行くか決めていない（2人の布団がある時だけ）。
 * 布団が余っていて自分から1人で寝た夜も来る（2026-12-25 本人。前は布団が全部ふさがった時＝外された時だけで、2人で寝た夜の4回に1回は来なかった）
 */
export function lsCanVisit(s: LsState, id: CharId): boolean {
  const p = s.p[id];
  const g = lsTeamOf(s, id);
  return s.phase === 'sleep' && !!p?.alive && p.bed !== undefined && p.visited === undefined && !!g && (g.beds ?? []).some((b) => b.people.length >= 2 && !b.people.includes(id));
}
/** 朝：寝た所の回復・毛布・暖房 → 減り。その夜だけの物は消える */
function resolveSleep(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    if (!alive.length) continue;
    const beds = g.beds ?? [];
    const where = (id: CharId) => beds.findIndex((b) => b.people.includes(id));
    // 布団の中で口にする（NPC が先に決めておいた分）
    for (const id of alive) if (s.p[id].night) { const eat = fixBag(s.p[id].night); s.p[id].night = null; if (okUse(s.p[id], eat)) eatAtNight(s, id, eat); }
    const mates = (id: CharId) => { const i = where(id); return i >= 0 ? beds[i].people : [id]; };
    const gain = new Map<CharId, { t: number }>();
    for (const id of alive) {
      const i = where(id);
      gain.set(id, { t: i >= 0 ? lsSleepGain(beds[i].good, beds[i].people.length >= 2) : lsSleepGain(null, false) });
    }
    // 毛布：持っている人の寝た所（2人なら2人とも）。1つの寝床に2枚まで
    const blanketOn = new Map<string, number>();
    for (const id of alive) {
      for (let k = 0; k < s.p[id].bag.blanket; k++) {
        const key = String(where(id) >= 0 ? where(id) : `t:${id}`);
        if ((blanketOn.get(key) ?? 0) >= 2) continue;
        blanketOn.set(key, (blanketOn.get(key) ?? 0) + 1);
        for (const o of mates(id)) gain.get(o)!.t += A.value.blanket;
      }
    }
    // 暖房：部屋の全員が同じだけ温まる（12-14 本人：距離で変えない。置き場は部屋の左下・右下）。2つあっても1つ分
    const heaters = alive.filter((id) => s.p[id].bag.heater > 0);
    g.lastNight = { beds: structuredClone(beds), heat: heaters.length };
    // 変電室で寝室の温度を下げられた夜（誰がやったかは出ない）
    if ((s.chills ?? []).some((c) => c.stage === s.stage && c.team === ti && c.where === 'bed')) {
      for (const id of alive) gain.get(id)!.t -= P.info.chillBed;
      ev(s, ti, { kind: 'chilled', where: 'bed', n: P.info.chillBed });
    }
    if (heaters.length && g.dark) {
      // 停電の夜は暖房が動かない（12-15 異変・変電室の妨害。予備ヒューズで戻せる）
      ev(s, ti, { kind: 'noPower', who: heaters[0] });
    } else if (heaters.length) {
      for (const id of alive) gain.get(id)!.t += A.value.heater;
      ev(s, ti, { kind: 'heater', who: heaters[0] });
    }
    for (const id of alive) {
      const p = s.p[id];
      const x = gain.get(id)!;
      const t0 = p.g.t;
      p.g.t = clamp(p.g.t + x.t);
      const i = where(id);
      const mate = i >= 0 ? beds[i].people.find((o) => o !== id) : undefined;
      ev(s, ti, { kind: 'slept', who: id, sleep: { t: x.t, where: i < 0 ? 'tatami' : beds[i].good ? 'good' : 'poor', two: i >= 0 && beds[i].people.length >= 2, t0, ...(mate ? { mate } : {}) } });
      p.bag.blanket = 0;
      p.bag.heater = 0;
      p.known.blanket = 0;
      p.known.heater = 0;
    }
  }
  endStage(s);
}
/** 次の部屋へ：ゲージが減り、尽きた人が倒れる。死んだ人のリュックは開かれ、残った人で分ける */
function endStage(s: LsState) {
  for (const [ti, g] of s.teams.entries()) {
    const alive = lsAlive(s, g);
    const gauges = gaugeMoves(s, alive, (id) => {
      const p = s.p[id];
      const d = lsDecay(s.stage, p.room, p.wear ?? 0, s.alarm === 'storm');
      p.g.w = clamp(p.g.w - d.w);
      p.g.f = clamp(p.g.f - d.f);
      p.g.t = clamp(p.g.t - d.t);
    });
    // 朝の変化は、寝室に入った時と比べる（夜のうちに口にした人だけ、減り方が小さく見える＝手がかり）
    for (const x of gauges) { const g0 = s.p[x.id].g0; if (g0) x.b = { ...x.b, w: g0.w, f: g0.f }; }
    if (alive.length) ev(s, ti, { kind: 'decay', gauges, rested: alive.filter((id) => s.p[id].room === 'stay') });
    const low = (g: Gauge) => Math.min(g.w, g.f, g.t);
    const dead = alive.filter((id) => low(s.p[id].g) <= 0);
    for (const id of dead) {
      const p = s.p[id];
      p.alive = false;
      p.died = s.stage;
      p.deficit = [p.g.w, p.g.f, p.g.t].reduce((n, v) => n + Math.max(0, -v), 0) + (low(p.g) === 0 ? 0.5 : 0);
      ev(s, ti, { kind: 'died', who: id });
      scoutCaught(s, id);
    }
    const rest = alive.filter((id) => s.p[id].alive);
    for (const id of dead) {
      const p = s.p[id];
      const hidden = emptyBag();
      for (const it of LS_ITEMS) hidden[it] = Math.max(0, p.bag[it] - p.known[it]);
      ev(s, ti, { kind: 'bagOpened', who: id, bag: { ...p.bag }, n: bagSum(hidden) });
      // 中身は残った人で分ける（いちばん低い人から順に1つずつ）
      // 着ていた上着もリュックの物として分ける
      if (p.wear) p.bag[p.wear === 2 ? 'coat2' : 'coat1']++;
      p.wear = 0;
      for (const it of LS_ITEMS) {
        const key = it === 'water' || it === 'mini' ? 'w' : it === 'kairo' || it === 'coat1' || it === 'coat2' ? 't' : 'f';
        for (let k = 0; k < p.bag[it] && rest.length; k++) {
          const to = [...rest].sort((a, b) => s.p[a].g[key] - s.p[b].g[key] || s.p[a].bag[it] - s.p[b].bag[it])[0];
          // いちばん要る人のバッグに入らなければ、もう1人へ。だれにも入らない物は置いていく
          if (LS_TODAY.includes(it)) continue;
          const got = [to, ...rest.filter((x) => x !== to)].find((x) => stow(s, x, it as LsThing));
          if (got) s.p[got].known[it]++;
        }
      }
      p.bag = emptyBag();
      p.known = emptyBag();
      p.lay = [];
    }
  }
  if (s.stage >= LS_STAGES || !aliveAll(s).length) {
    setPhase(s, 'done');
    return;
  }
  s.stage++;
  beginStage(s);
}

/** 小部屋に入った時：給水所はタンク、食糧庫・備品室は棚・箱・ロッカーに散らばる */
/** 懐中電灯の値段（メダル）と、1 試合に照らせる回数（2026-12-15 本人、メダルの使い道） */
export const LS_LIGHT = { cost: 1, uses: 1 } as const;
/** 探知ゴーグル（12-15 本人：受付でメダル 2 枚。部屋では見つからない） */
export const LS_GOGGLES = { cost: 2 } as const;
export function lsGiveGoggles(s: LsState, id: CharId): boolean {
  const p = s.p[id];
  if (!p || (p.hid?.goggles ?? 0) > 0) return false;
  p.hid = { ...(p.hid ?? {}), goggles: 1 };
  return true;
}
/** 探知ゴーグルで見られるか（食糧庫・備品室の中で、ゴーグルを持っていて、この部屋でまだ見ていない。12-15 本人：光るのはゴーグル） */
export function lsCanLight(p: LsPerson | undefined): boolean {
  return !!p && (p.room === 'food' || p.room === 'supply') && !p.out && !!p.inRoom && !p.inRoom.lit && (p.hid?.goggles ?? 0) > 0 && p.inRoom.spots.some((x) => !x.done);
}
/** 懐中電灯を渡す（代金は呼び出し側が受付で払う。core/desk.ts の deskPay） */
export function lsGiveLight(s: LsState, id: CharId): boolean {
  const p = s.p[id];
  if (!p || p.light !== undefined) return false;
  p.light = LS_LIGHT.uses;
  return true;
}

function enterRoom(s: LsState, g: LsTeam, room: LsDest): LsInRoom {
  const r = rng(s);
  const out: LsInRoom = { tank: 0, dry: false, spots: [] };
  if (room === 'water') {
    out.tank = g.stock.water.water;
    // 3基に分ける（多い基・少ない基・空のこともある）。出の速さも基ごとに違う
    const w = r.shuffle([5, 3, 2]);
    out.tanks = [0, 0, 0];
    for (let k = 0; k < out.tank; k++) {
      let x = r.int(0, 9);
      let i = 0;
      while (x >= w[i]) { x -= w[i]; i++; }
      out.tanks[i]++;
    }
    out.flow = r.shuffle([1, 1.6, 2.4]);
    out.tdry = [false, false, false];
    // 段階③：1基が漏れている（水の残っている基から）。leakMs までにその基から汲まないと1本減る
    const wet = out.tanks.map((n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0);
    if (g.leak && wet.length) { out.leak = wet[r.int(0, wet.length - 1)]; out.leakAt = s.t + P.leakMs; }
    g.stock.water = emptyBag();
  } else if (room === 'food' || room === 'supply') {
    const n = room === 'food' ? P.foodSpots : P.supplySpots;
    const stock = fixBag(g.stock[room]);
    out.spots = Array.from({ length: n }, () => ({ bag: emptyBag(), done: false }));
    // 12-15 本人：奥の細い通路の先の棚（最後の1つ）は物が入っている見込みが高い
    const H = P.hidden;
    const spotOf = () => (r.chance(H.deep / (n - 1 + H.deep)) ? n - 1 : r.int(0, n - 2));
    for (const it of LS_ITEMS) for (let k = 0; k < stock[it]; k++) out.spots[spotOf()].bag[it]++;
    g.stock[room] = emptyBag();
    // 隠しアイテム：部屋に入るたびにまれに1つ（1試合1つの物は、もう出ていれば出ない）
    if (r.chance(atStage(H.chance, s.stage) * (lsLocked(s, s.teams.indexOf(g), room) ? H.lockedMul : 1))) {
      const pool = Object.entries(H[room]).filter(([k]) => !(s.hidOut ?? []).includes(k as LsHidden) && !(k === 'key' && s.stage < H.keyFrom));
      const sum = pool.reduce((a, [, w]) => a + (w as number), 0);
      let x = r.next() * sum;
      const pick = pool.find(([, w]) => (x -= w as number) < 0)?.[0] as LsHidden | undefined;
      if (pick) {
        if (LS_HID_ONCE.includes(pick)) (s.hidOut ??= []).push(pick);
        out.spots[r.chance(H.deepHid) ? n - 1 : r.int(0, n - 1)].hid = pick;
      }
    }
  } else if (room === 'info') {
    // 変電室：偵察（入った時の他チームの様子）・自チームの部屋の見込み（幅2、本当の数を含む）・前のステージの温度の記録
    const ti = s.teams.indexOf(g);
    out.snap = s.players.filter((id) => s.p[id].team >= 0 && s.p[id].team !== ti).map((id) => ({ id, team: s.p[id].team, alive: s.p[id].alive, g: { ...s.p[id].g }, wear: s.p[id].wear ?? 0 }));
    const st0 = g.stock0;
    out.est = {};
    if (st0) for (const k of ['water', 'food', 'supply'] as const) for (const it of LS_ITEMS) {
      if ((g.locks ?? []).includes(k)) continue;
      const n = st0[k][it] ?? 0;
      if (!itemsOf(k).includes(it)) continue;
      const off = r.int(0, 2);
      out.est[it] = [Math.max(0, n - off), n + 2 - off];
    }
    out.own = (s.chills ?? []).filter((c) => c.stage < s.stage && s.p[c.by]?.team === ti).map((c) => ({ stage: c.stage, who: c.by, team: c.team, where: c.where }));
    out.log = (s.chills ?? []).filter((c) => c.stage === s.stage - 1).map((c) => ({ team: c.team, where: c.where }));
    // 段階③：次のステージの設備（決まった事実）・今の端末の故障
    out.next = s.stage < LS_STAGES ? [...(g.nextLocks ?? [])] : null;
    out.nextAlarm = s.stage < LS_STAGES ? s.nextAlarm ?? null : null;
    out.keys = (s.keys ?? []).filter((x) => x.stage >= s.stage - 1).map((x) => ({ stage: x.stage, team: x.team, room: x.room }));
    out.broken = [...(g.term ?? [])];
  }
  // 12-30：たまに起きる出来事（ステージ1は無し）
  const E = P.roomEv;
  if (room !== 'stay' && s.stage >= E.from && r.chance(E.chance)) {
    const pool = Object.entries(E.kinds[room]) as [LsRoomEvKind, number][];
    let x = r.next() * pool.reduce((a, [, w]) => a + w, 0);
    const k = pool.find(([, w]) => (x -= w) < 0)?.[0] ?? pool[0][0];
    const item: LsThing | null = k === 'pry' ? r.pick(['can', 'mini', 'coat1'] as LsThing[]) : k === 'desk' ? r.pick(['bread', 'medicine'] as LsThing[]) : null;
    out.ev = { k, ...(item ? { item } : {}), ...(k === 'rat' ? { ok: r.chance(E.ratCatch) } : {}) };
  }
  return out;
}
/** 出来事の選択で減る体温 */
export function lsEvCost(k: LsRoomEvKind, n = 0): number {
  const E = P.roomEv;
  return k === 'tap' && n === 1 ? E.tapT : n !== 0 ? 0 : k === 'rat' ? E.ratT : k === 'pry' ? E.pryT : k === 'desk' ? E.deskT : 0;
}
/** その選択ができるか（体温が足りるか・カイロがあるか） */
export const lsEvOk = (p: { g: Gauge; bag: Partial<Bag> }, k: LsRoomEvKind, n: number): boolean =>
  Number.isInteger(n) && n >= 0 && n < LS_EV_PICKS[k] && (!lsEvCost(k, n) || p.g.t > lsEvCost(k, n)) && !(k === 'tap' && n === 0 && !(p.bag.kairo ?? 0));
/** 部屋の出来事で選んだ事の結果 */
function doRoomEv(s: LsState, id: CharId, e: LsRoomEv, n: number) {
  const p = s.p[id];
  const E = P.roomEv;
  e.pick = n;
  const take = (it: LsThing, c = 1) => { for (let k = 0; k < c; k++) pick(s, id, it); };
  p.g.t = clamp(p.g.t - lsEvCost(e.k, n));
  if (e.k === 'tap') {
    if (n === 0) {
      p.bag.kairo--;
      p.known.kairo = Math.min(p.known.kairo, p.bag.kairo);
      p.got.kairo = Math.min(p.got.kairo, p.bag.kairo);
      lsSync(p);
      take('water', E.tapKairo);
    } else if (n === 1) take('water', E.tapHand);
  } else if (e.k === 'poly') { if (n === 0) take('poly'); }
  else if (e.k === 'pipe') { if (n === 0) p.g.t = clamp(p.g.t + E.pipeT); else take('water'); }
  else if (e.k === 'rat') { if (n === 0 && e.ok) take('bread'); }
  else if (e.k === 'shelf') { if (n === 0) take('bread', E.shelfBread); else take('cook', E.shelfCook); }
  else if (e.k === 'soup') { if (n === 0) { p.g.f = clamp(p.g.f + E.soupF); p.g.t = clamp(p.g.t + E.soupT); } else take('cook'); }
  else if (e.k === 'stove') { if (n === 0) p.g.t = clamp(p.g.t + E.stoveT); else take('fuel'); }
  else if (e.k === 'coil') { if (n === 0) p.g.t = clamp(p.g.t + E.coilT); else take('fuse'); }
  else if (n === 0 && e.item) take(e.item);
}
/** 漏れているタンク：時間までにその基から汲まなかったら1本減る（1回だけ） */
export function leakTick(s: LsState, r: LsInRoom) {
  if (r.leak === undefined || r.leaked || r.leakAt === undefined || s.t < r.leakAt || !r.tanks) return;
  r.leaked = true;
  if (r.tanks[r.leak] > 0) { r.tanks[r.leak]--; r.tank--; }
}
/** 他チームの人へ通信できるか（相手が生きていて、返事待ちの着信がない） */
const callOpen = (s: LsState, id: CharId) => (s.calls ?? []).some((c) => c.stage === s.stage && !c.res && (c.to === id || c.from === id));
/** 物を相手のリュックへ（バッグに入らない分は送り主に残る）。動いた数を返す */
function sendItems(s: LsState, from: CharId, to: CharId, it: LsItem, n: number): number {
  const a = s.p[from];
  const b = s.p[to];
  const want = Math.max(0, Math.min(n, a.bag[it] ?? 0));
  let k = 0;
  while (k < want && (LS_TODAY.includes(it) ? !!++b.bag[it] : stow(s, to, it as LsThing))) k++;
  if (k <= 0) return 0;
  a.bag[it] -= k;
  a.known[it] = Math.min(a.known[it], a.bag[it]);
  a.got[it] = Math.min(a.got[it], a.bag[it]);
  b.got[it] += k; // もらった物も報告する（12-25 本人）
  return k;
}
/** 分ける人が自分の分にできる数（見破られた未報告の分は入らない。1人きりなら全部） */
export const lsOwnMax = (row: LsTeam['table'][number], it: LsShare, alive: number): number => (row.bag[it] ?? 0) - (alive > 1 ? row.out?.[it] ?? 0 : 0);
/** 取った物をバッグへ。空いたマスが無ければ足元に置く。その夜だけの物はバッグの外（隠せない） */
function takeInto(s: LsState, id: CharId, b: Bag) {
  const p = s.p[id];
  for (const it of LS_ITEMS) for (let k = 0; k < b[it]; k++) {
    if (LS_TODAY.includes(it)) { p.bag[it]++; p.got[it]++; }
    else pick(s, id, it as LsThing);
  }
}

// ---- 手番 ----
function pendingOf(s: LsState): CharId[] {
  const al = aliveAll(s);
  switch (s.phase) {
    case 'forming':
      return s.players.filter((id) => !s.acted.includes(id));
    case 'meet':
      return al.filter((id) => !s.p[id].ready);
    case 'rooms':
      // 部屋の中・まだ過ごし方を決めていない・持ちかけられた密談に答えていない
      return al.filter((id) => !s.p[id].out || !s.p[id].chat || (s.offers ?? []).some((o) => o.to === id) || (s.calls ?? []).some((c) => c.to === id && c.stage === s.stage && !c.res));
    case 'declare':
      return al.filter((id) => !s.p[id].decl);
    case 'talk':
      return al.filter((id) => s.p[id].ask === undefined);
    case 'answer':
      return al.filter((id) => al.some((o) => s.p[o].ask === id));
    case 'judge':
      return al.filter((id) => (lsTeamOf(s, id)?.judges ?? []).some((j) => j.by[j.votes.length] === id));
    case 'appeal':
      return al.filter((id) => s.p[id].appeal === undefined);
    case 'give':
      return al.filter((id) => !s.p[id].gave);
    case 'side':
      return al.filter((id) => (lsTeamOf(s, id)?.protests ?? []).some((x) => x.judge === id && !x.side));
    case 'cook':
      return al.filter((id) => s.p[id].cv === undefined);
    case 'cookAsk':
      return al.filter((id) => lsTeamOf(s, id)?.cookAsk === id && !s.p[id].cookAnswered);
    case 'kitchen':
      return al.filter((id) => { const g = lsTeamOf(s, id)!; return g.cook === id && !g.meal; });
    case 'meal':
      return al.filter((id) => !s.p[id].ate);
    case 'next':
      return al.filter((id) => !s.p[id].next);
    case 'sleep': {
      const asks = s.teams.flatMap((g) => g.bedAsks ?? []);
      return al.filter((id) => (s.p[id].bed === undefined && !asks.some((x) => x.from === id)) || asks.some((x) => x.to === id) || lsCanVisit(s, id));
    }
    default:
      return [];
  }
}
export const lsPending = pendingOf;

const okBag = (b: unknown): b is Bag => !!b && typeof b === 'object' && LS_ITEMS.every((it) => Number.isInteger((b as Bag)[it]) && (b as Bag)[it] >= 0 && (b as Bag)[it] <= 30);
/** 手の中の物の数を、足りない品目を0で埋めた形にする（前の版の3品目の手・画面が一部だけ送った時） */
function normMove(m: LsMove): LsMove {
  if (!m || typeof m !== 'object') return m;
  const fx = (b: unknown) => (b && typeof b === 'object' ? fixBag(b as Partial<Bag>) : b);
  const o = { ...m } as Record<string, unknown>;
  for (const k of ['eat', 'n', 'take']) if (o[k]) o[k] = fx(o[k]);
  if (o.alloc && typeof o.alloc === 'object') o.alloc = Object.fromEntries(Object.entries(o.alloc as Record<string, unknown>).map(([k, v]) => [k, fx(v)]));
  return o as LsMove;
}

export function lsValid(s: LsState, id: CharId, m0: LsMove): boolean {
  const m = normMove(m0);
  if (!m || typeof m.t !== 'string' || !s.p[id]) return false;
  if (m.t === 'pulse') return s.phase !== 'done';
  if (s.phase === 'forming') return m.t === 'form' && s.formation.phase === 'forming' && ccValid(s.formation, id, m.move);
  const p = s.p[id];
  if (!p.alive || p.team < 0) return false;
  const g = s.teams[p.team];
  const mates = lsAlive(s, g);
  switch (m.t) {
    case 'plan':
      return s.phase === 'meet' && !p.ready && (LS_OPEN as LsDest[]).concat('stay').includes(m.dest) && !(g.locks ?? []).includes(m.dest as LsLockable);
    case 'ready':
      return s.phase === 'meet' && !p.ready && !!p.plan;
    case 'unready':
      return s.phase === 'meet' && p.ready;
    case 'enter':
      if (s.phase !== 'rooms' || p.room || p.out) return false;
      if (m.room === 'stay') return true;
      return LS_OPEN.includes(m.room) && !g.used[m.room] && !(g.locks ?? []).includes(m.room as LsLockable) && !lsReservedBy(s, id, m.room);
    case 'fill':
      return s.phase === 'rooms' && p.room === 'water' && !p.out && !!p.inRoom && !p.inRoom.dry && (m.tank === undefined || (Number.isInteger(m.tank) && !!p.inRoom.tanks && m.tank >= 0 && m.tank < p.inRoom.tanks.length && !p.inRoom.tdry?.[m.tank]));
    case 'search':
      return s.phase === 'rooms' && (p.room === 'food' || p.room === 'supply') && !p.out && !!p.inRoom && Number.isInteger(m.spot) && !!p.inRoom.spots[m.spot] && !p.inRoom.spots[m.spot].done && (!m.take || okBag(m.take));
    case 'roomEv': {
      const e = s.phase === 'rooms' && !p.out ? p.inRoom?.ev : undefined;
      return !!e && e.pick === undefined && lsEvOk(p, e.k, m.pick);
    }
    case 'light':
      return lsCanLight(p);
    case 'use':
      if (m.item === 'thermos') {
        if (hidN(p, 'thermos') <= 0 || s.phase === 'done') return false;
        if (m.to !== undefined && m.to !== id && !(mates.includes(m.to) && s.p[m.to]?.alive)) return false;
        // 共用部屋・寝室で（小部屋の中は不可。会議の前の時間も可）
        return !(s.phase === 'rooms' && p.room && p.room !== 'stay' && !p.out) && !(s.phase === 'sleep' && p.bed !== undefined);
      }
      if (m.item === 'fuse') return hidN(p, 'fuse') > 0 && s.phase === 'rooms' && p.room === 'info' && !p.out && !!p.inRoom && (!!g.dark || (g.term ?? []).length > 0);
      return false;
    case 'unlock':
      return lsCanUnlock(s, id, m.room);
    case 'lay':
      return lsCanLay(s, id, m.lay);
    case 'wear':
      return s.phase !== 'done' && (m.coat === 'coat1' || m.coat === 'coat2') && (p.wear ?? 0) < (m.coat === 'coat2' ? 2 : 1)
        && (p.bag[m.coat] > 0 || (!!p.inRoom && !p.out && (p.inRoom.floor ?? []).some((x) => x.k === m.coat)));
    case 'bed':
      return lsCanBed(s, id, m.bed);
    case 'visit':
      return lsCanVisit(s, id) && Number.isInteger(m.tone) && m.tone >= -1 && m.tone <= 2;
    case 'chill': {
      const inInfo = s.phase === 'rooms' && p.room === 'info' && !p.out && !p.ic?.chill && (m.team === -1 || !(g.term ?? []).includes('chill'));
      if (!inInfo || !Number.isInteger(m.team)) return false;
      if (m.team === -1) return true;
      // 停電は次のステージの探索に効く（最終ステージは無い）
      return m.team >= 0 && m.team < s.teams.length && lsAlive(s, s.teams[m.team]).length > 0 && (m.where === 'bed' || m.where === 'common' || (m.where === 'dark' && s.stage < LS_STAGES));
    }
    case 'call': {
      if (s.phase !== 'rooms' || p.room !== 'info' || p.out || (p.ic?.calls ?? 0) >= P.info.maxCalls || callOpen(s, id)) return false;
      if ((g.term ?? []).includes('comms')) return false;
      const q = s.p[m.to];
      if (!q?.alive || q.team < 0 || q.team === p.team || callOpen(s, m.to)) return false;
      // 段階③：相手チームの端末の通信が壊れていると、着信できない
      if ((s.teams[q.team].term ?? []).includes('comms')) return false;
      // 主人公（遊んでいる人）への着信は、変電室で端末の前にいる時だけ
      if (m.to === 'hero' && !(q.room === 'info' && !q.out)) return false;
      const nOk = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= P.info.maxN;
      const itOk = (it: unknown) => LS_ITEMS.includes(it as LsItem);
      switch (m.kind) {
        case 'ally': return !(s.allies ?? []).some((x) => (x.a === id && x.b === m.to) || (x.a === m.to && x.b === id));
        case 'info': return true;
        case 'gift': return itOk(m.item) && nOk(m.n) && p.bag[m.item!] >= m.n!;
        case 'beg': return itOk(m.item) && nOk(m.n);
        case 'swap': return itOk(m.item) && nOk(m.n) && itOk(m.want) && nOk(m.wn) && m.item !== m.want && Number.isInteger(m.send) && m.send! >= 0 && m.send! <= m.n! && p.bag[m.item!] >= m.send!;
        case 'ask': return (m.ask === 'help' || m.ask === 'hinder' || m.ask === 'drop') && !!m.about && m.about !== m.to && s.p[m.about]?.alive && s.p[m.about].team === q.team;
        default: return false;
      }
    }
    case 'callReply': {
      const c = (s.calls ?? []).find((x) => x.id === m.id);
      if (!c || c.to !== id || c.res || c.stage !== s.stage || s.phase !== 'rooms' || typeof m.yes !== 'boolean') return false;
      if (m.send !== undefined && (!Number.isInteger(m.send) || m.send < 0)) return false;
      if (m.claim !== undefined && !okBag(m.claim)) return false;
      return true;
    }
    case 'bedReply':
      return s.phase === 'sleep' && typeof m.yes === 'boolean' && (g.bedAsks ?? []).some((x) => x.from === m.from && x.to === id);
    case 'leave':
      return s.phase === 'rooms' && !!p.room && p.room !== 'stay' && !p.out;
    case 'declare':
      return s.phase === 'declare' && !p.decl && okBag(m.n) && LS_ITEMS.every((it) => lsDeclItems(p.room, p.got, p.bag).includes(it) || m.n[it] === 0)
        && (!m.info || [m.info.scout, m.info.trick].every((x) => x === undefined || x === 'tell' || x === 'quiet' || x === 'lie') && !(m.info.trick === 'lie' && !lsTricks(s, id).length));
    case 'ask':
      return s.phase === 'talk' && p.ask === undefined && (m.to === null || (!p.asked && m.to !== id && mates.includes(m.to)));
    case 'stash':
      return LS_STASH_ACTS.includes(m.act) && lsStashOpen(s, id, m.target) && (m.act !== 'pass' || lsStashPassable(s, m.target));
    case 'answer':
      return s.phase === 'answer' && s.p[m.from]?.ask === id && typeof m.yes === 'boolean' && (m.yes || !lsRefused(s, id));
    case 'appeal':
      if (s.phase !== 'appeal' || p.appeal !== undefined) return false;
      if (m.to === null) return true;
      return !!m.item && LS_SHARE.includes(m.item) && (m.reason === 'gauge' || m.reason === 'debt' || m.reason === 'team') && lsCanProtest(s, id, m.to, m.item);
    case 'side':
      return s.phase === 'side' && (m.pick === 'from' || m.pick === 'to') && (g.protests ?? []).some((x) => x.judge === id && x.from === m.from && !x.side);
    case 'yield':
      return s.phase === 'meet' && !p.ready && !!p.plan && p.plan !== 'stay' && m.dest !== p.plan && (LS_OPEN as LsDest[]).concat('stay').includes(m.dest) && !(g.locks ?? []).includes(m.dest as LsLockable) && mates.some((o) => o !== id && s.p[o].plan === p.plan);
    case 'give': {
      if (s.phase !== 'give' || p.gave || !m.alloc || typeof m.alloc !== 'object') return false;
      const mine = g.table.find((x) => x.from === id);
      if (!mine) return false;
      const keys = Object.keys(m.alloc);
      if (!keys.every((k) => mates.includes(k as CharId) && okBag(m.alloc[k]) && m.alloc[k].cook === 0)) return false;
      // 見破られた未報告の分は、本人の分にできない
      if (LS_SHARE.some((it) => (m.alloc[id]?.[it] ?? 0) > lsOwnMax(mine, it, mates.length))) return false;
      return LS_SHARE.every((it) => keys.reduce((n, k) => n + (m.alloc[k][it] ?? 0), 0) === (mine.bag[it] ?? 0));
    }
    case 'snack':
      return lsCanSnack(s, id, m.eat);
    case 'nightSnack':
      return s.phase === 'sleep' && !!p.alive && p.team >= 0 && okUse(p, m.eat) && (!m.later || !p.night);
    case 'eat':
      return s.phase === 'meal' && !p.ate;
    case 'next':
      return s.phase === 'next' && !p.next;
    case 'chat':
      if (s.phase !== 'rooms' || !p.out || p.chat) return false;
      if (m.to === null) return true;
      return LS_TALKS.includes(m.kind ?? 'pact') && lsCanTalk(s, id, m.to, m.kind ?? 'pact') && !(s.offers ?? []).some((o) => (o.from === id && o.to === m.to) || (o.from === m.to && o.to === id));
    case 'chatReply':
      return s.phase === 'rooms' && typeof m.yes === 'boolean' && (s.offers ?? []).some((o) => o.from === m.from && o.to === id);
    case 'cookVote':
      return s.phase === 'cook' && p.cv === undefined && (m.vote === 'vol' || m.vote === 'pass' || (!(g.locks ?? []).includes('kitchen') && m.vote !== id && mates.includes(m.vote as CharId) && !s.p[m.vote as CharId].cookNo));
    case 'cookReply':
      return s.phase === 'cookAsk' && g.cookAsk === id && !p.cookAnswered && typeof m.yes === 'boolean';
    case 'cookDo':
      return s.phase === 'kitchen' && g.cook === id && !g.meal && typeof m.sabotage === 'boolean'
        && (!m.spoil || ((p.bag.spoiled ?? 0) > 0 && m.spoil !== id && mates.includes(m.spoil)));
    case 'toss':
      return s.phase !== 'done' && (p.bag.spoiled ?? 0) > 0;
    case 'sabo':
      return s.phase === 'rooms' && p.room === 'info' && !p.out && s.stage < LS_STAGES && LS_TERM_FNS.includes(m.fn) && !(g.term ?? []).includes('chill')
        && !(s.calls ?? []).some((c) => c.stage === s.stage && (c.from === id || c.to === id) && c.res === 'yes' && (c.kind === 'gift' || c.kind === 'beg' || c.kind === 'swap'));
    default:
      return false;
  }
}

/** その場で口にできる・使える物（水・乾パン・缶詰・カイロ） */
export const LS_SNACK: LsItem[] = LS_USE;
/** 口にする・使う物の数だけ（ほかの物が0で、持っている数まで） */
const okUse = (p: LsPerson, eat: Bag) => okBag(eat) && LS_ITEMS.every((it) => eat[it] === 0 || (LS_USE.includes(it) && eat[it] <= p.bag[it])) && LS_USE.some((it) => eat[it] > 0);
/** リュックの物をその場で口にできるか：共用部屋にいる時（小部屋の中・結成・終わった後は不可） */
export function lsCanSnack(s: LsState, id: CharId, eat: Bag): boolean {
  const p = s.p[id];
  if (!p?.alive || p.team < 0 || s.phase === 'forming' || s.phase === 'done' || !okUse(p, eat)) return false;
  return !(s.phase === 'rooms' && p.room && p.room !== 'stay' && !p.out);
}
/** 人前で口にする：全員に見える。チームが知っている数より多いと、隠し持ちがばれる */
function eatInPublic(s: LsState, ti: number, id: CharId, eat: Bag) {
  const p = s.p[id];
  const g = s.teams[ti];
  const over = LS_USE.filter((it) => eat[it] > p.known[it]);
  eatInto(p, eat);
  if (eat.water + eat.mini + eat.bread + eat.can > 0) ev(s, ti, { kind: 'ate', who: id, bag: { ...eat, kairo: 0 } });
  if (eat.kairo > 0) ev(s, ti, { kind: 'warm', who: id, n: eat.kairo });
  if (over.length) {
    const extra = emptyBag();
    for (const it of over) extra[it] = eat[it] - p.known[it];
    ev(s, ti, { kind: 'ateStash', who: id, bag: extra });
    allTrust(s, g, id, P.trust.lieCaught);
  }
  for (const it of LS_USE) p.known[it] = Math.max(0, Math.min(p.bag[it], p.known[it] - eat[it]));
}
/** 口にする・使う（水 → 水分、乾パン・缶詰 → 満腹、カイロ → 体温） */
function eatInto(p: LsPerson, eat: Bag) {
  p.eaten = fixBag(p.eaten);
  for (const it of LS_USE) { p.bag[it] -= eat[it] ?? 0; p.eaten[it] += eat[it] ?? 0; }
  consume(p, eat);
}
function consume(p: LsPerson, eat: Bag) {
  p.g.w = clamp(p.g.w + (eat.water ?? 0) * A.value.water + (eat.mini ?? 0) * A.value.mini);
  p.g.f = clamp(p.g.f + (eat.bread ?? 0) * A.value.bread + (eat.can ?? 0) * A.value.can);
  p.g.t = clamp(p.g.t + (eat.kairo ?? 0) * A.value.kairo);
}
/** 夜、寝室で口にする：隣で寝ている人にだけ見える（1人なら誰にも見えない）。隠していた物なら、その人の信頼が下がる */
function eatAtNight(s: LsState, id: CharId, eat: Bag) {
  const p = s.p[id];
  const g = s.teams[p.team];
  const hidden = LS_USE.some((it) => eat[it] > p.known[it]);
  const mate = (g.beds ?? []).find((b) => b.people.includes(id))?.people.find((o) => o !== id);
  eatInto(p, eat);
  for (const it of LS_USE) p.known[it] = Math.max(0, Math.min(p.bag[it], p.known[it] - eat[it]));
  if (!mate) return;
  ev(s, p.team, { kind: 'nightAte', who: id, to: mate, bag: { ...eat }, n: hidden ? 1 : 0, vis: [id, mate] });
  if (hidden) {
    lsTrust(s, mate, id, P.trust.lieCaught);
    s.debts.push({ stage: s.stage, from: id, to: mate, kind: 'lie' });
  }
}
/** 上着を着る：リュックの1着を着て、着ていた物はリュックへ。小部屋では、足元に置いた上着もそのまま着られる */
function wearCoat(s: LsState, id: CharId, coat: 'coat1' | 'coat2') {
  const p = s.p[id];
  const was = p.wear ?? 0;
  const fl = p.inRoom?.floor ?? [];
  const onFloor = p.bag[coat] <= 0;
  if (onFloor) { const i = fl.findIndex((x) => x.k === coat); p.got[coat] += fl[i].n; fl.splice(i, 1); } else p.bag[coat]--;
  // 備品室の中で見つけてすぐ着た：卓には出さないが、着ているのは戻れば全員に見える
  // 報告の間（公開の前）に着た時も同じ：申告した数から着た分を引く（着ただけで「卓に出せなかった」と嘘つき扱いになっていた。2026-12-24）
  // ただし、申告しなかった上着を着た時は隠し持ちのまま（下で known を見る）
  const declared = s.phase === 'declare' && p.got[coat] > 0 && (!p.decl || (p.decl[coat] ?? 0) > 0);
  // 部屋から戻って、報告が始まる前に着た時も同じ（正直に報告した人が「出せない数を申告した」と責められていた。2026-12-25）
  const inRoom = (s.phase === 'rooms' && p.got[coat] > 0) || declared;
  if (inRoom) p.got[coat]--;
  if (declared && p.decl) p.decl[coat] = (p.decl[coat] ?? 0) - 1;
  const known = inRoom || p.known[coat] > 0;
  if (!inRoom && p.known[coat] > 0) p.known[coat]--;
  p.wear = coat === 'coat2' ? 2 : 1;
  if (was) {
    const back = was === 2 ? 'coat2' : 'coat1';
    lsSync(p);
    if (stow(s, id, back)) p.known[back]++;
    else if (p.inRoom && !p.out) (p.inRoom.floor ??= []).push({ k: back, n: 0 });
  }
  // 着ている上着は全員に見える。チームが知らない上着を着たら、隠し持ちがばれる
  ev(s, p.team, { kind: 'wear', who: id, item: coat });
  if (!known && p.team >= 0 && s.phase !== 'rooms') {
    ev(s, p.team, { kind: 'ateStash', who: id, bag: { ...emptyBag(), [coat]: 1 } });
    allTrust(s, s.teams[p.team], id, P.trust.lieCaught);
  }
}

export function lsSubmit(s: LsState, id: CharId, m0: LsMove): void {
  const m = normMove(m0);
  if (!lsValid(s, id, m)) throw new Error(`ラスト・サバイバル: 出せない手 ${id} ${m?.t}`);
  s.seq++;
  if (m.t === 'pulse') return;
  if (m.t === 'form') {
    ccSubmit(s.formation, id, m.move);
    if (s.formation.groups.every((x) => x.length === 3)) startGame(s);
    return;
  }
  const p = s.p[id];
  const g = s.teams[p.team];
  const ti = p.team;
  play(s, id, p, g, ti, m);
  for (const x of s.players) if (s.p[x].team >= 0 && s.p[x].alive) lsSync(s.p[x]);
}
function play(s: LsState, id: CharId, p: LsPerson, g: LsTeam, ti: number, m: Exclude<LsMove, { t: 'pulse' } | { t: 'form' }>) {
  switch (m.t) {
    case 'plan':
      p.plan = m.dest;
      break;
    case 'ready':
      p.ready = true;
      if (!pendingOf(s).length) resolveMeet(s);
      break;
    case 'unready':
      p.ready = false;
      break;
    case 'enter': {
      // 決まった部屋が使用済み：締め出された（入室の回数は減らない）
      if (p.plan && p.plan !== 'stay' && p.plan !== m.room && g.used[p.plan as LsRoom] && g.used[p.plan as LsRoom] !== id) p.lockedOut = p.plan as LsRoom;
      p.room = m.room;
      if (m.room === 'stay') {
        p.out = true;
      } else {
        g.used[m.room] = id;
        p.got = emptyBag();
        p.inRoom = enterRoom(s, g, m.room);
        if (m.room === 'info' && !(g.term ?? []).includes('scout')) p.seen = scoutOf(s, id);
      }
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'fill': {
      const r = p.inRoom!;
      leakTick(s, r);
      if (r.tanks && r.tdry) {
        const k = m.tank ?? r.tdry.findIndex((x) => !x);
        if (k === r.leak) r.leakAt = undefined;
        if (k >= 0 && r.tanks[k] > 0) { r.tanks[k]--; r.tank--; takeInto(s, id, { ...emptyBag(), water: 1 }); }
        else if (k >= 0) r.tdry[k] = true;
        r.dry = r.tdry.every((x) => x);
      } else if (r.tank > 0) { r.tank--; takeInto(s, id, { ...emptyBag(), water: 1 }); }
      else r.dry = true;
      break;
    }
    case 'light': {
      // 探知ゴーグル：物の入っている所が光る（中身と数は出ない）。ゴーグルは減らない（部屋に入るたび1回）
      p.inRoom!.lit = p.inRoom!.spots.map((x) => !x.done && (!!x.hid || LS_ITEMS.some((it) => x.bag[it] > 0)));
      break;
    }
    case 'use': {
      if (m.item === 'thermos') {
        hidUse(p, 'thermos');
        const to = m.to && m.to !== id ? m.to : id;
        const q = s.p[to];
        const gauges = gaugeMoves(s, [to], () => {
          q.g.t = clamp(q.g.t + P.hidden.thermos.t);
          q.g.w = clamp(q.g.w + P.hidden.thermos.w);
        });
        ev(s, ti, { kind: 'thermos', who: id, ...(to !== id ? { to } : {}), gauges });
        // 寒い中で分けてもらった温かい飲み物は、大きく効く（12-15 本人）
        if (to !== id) lsTrust(s, to, id, P.hidden.thermos.trust);
      } else {
        // 予備ヒューズ：明かりが戻り、端末の壊れた機能が直る（誰が直したかは出ない）
        hidUse(p, 'fuse');
        const was = !!g.dark;
        g.dark = false;
        g.term = [];
        if (p.inRoom) p.inRoom.broken = [];
        ev(s, ti, { kind: 'power', n: was ? 1 : 0 });
        ev(s, ti, { kind: 'power', who: id, vis: [id] });
      }
      break;
    }
    case 'unlock': {
      // マスターキー：共用部屋からロックの部屋へ（会議どおり「残った」に見える。卓にいた仲間には扉を開けるのが見える）
      hidUse(p, 'key');
      for (const o of lsAlive(s, g)) if (o !== id && s.p[o].room === 'stay' && s.p[o].out) lsTrust(s, o, id, P.hidden.keySeen);
      p.keyRoom = m.room;
      p.room = m.room;
      p.out = false;
      g.used[m.room] = id;
      p.got = emptyBag();
      p.inRoom = enterRoom(s, g, m.room);
      (s.keys ??= []).push({ stage: s.stage, team: ti, room: m.room, by: id });
      break;
    }
    case 'lay':
      doLay(p, m.lay);
      break;
    case 'search': {
      const sp = p.inRoom!.spots[m.spot];
      sp.done = true;
      // 見つけて取った物だけ（取らなかった物はそこに残って消える）。take が無ければ全部
      const tk = emptyBag();
      for (const it of LS_ITEMS) tk[it] = m.take ? Math.min(m.take[it] ?? 0, sp.bag[it]) : sp.bag[it];
      takeInto(s, id, tk);
      // 隠しアイテム：二重底は手に入れたらバッグそのものが替わる。ほかはバッグのマスへ。見逃したら、そこに残って消える
      if (sp.hid && m.hid !== false) {
        if (sp.hid === 'secret' || sp.hid === 'goggles') { p.hid = { ...(p.hid ?? {}), [sp.hid]: hidN(p, sp.hid) + 1 }; (p.hidGot ??= []).push(sp.hid); }
        else pick(s, id, sp.hid);
        (p.hidFound ??= []).push(sp.hid);
      }
      break;
    }
    case 'wear':
      wearCoat(s, id, m.coat);
      break;
    case 'bed': {
      if (m.bed === -1) {
        p.bed = -1;
        ev(s, ti, { kind: 'tatami', who: id });
      } else {
        const b = g.beds![m.bed];
        if (!b.people.length) {
          b.people.push(id);
          p.bed = m.bed;
          ev(s, ti, { kind: 'bed', who: id, bed: m.bed, reason: b.good ? 'team' : 'gauge' });
        } else {
          p.bedTries = (p.bedTries ?? 0) + 1;
          (p.bedTo ??= {})[b.people[0]] = (p.bedTo[b.people[0]] ?? 0) + 1;
          (g.bedAsks ??= []).push({ from: id, to: b.people[0], bed: m.bed });
          ev(s, ti, { kind: 'bedAsk', who: id, to: b.people[0], bed: m.bed });
        }
      }
      if (!pendingOf(s).length) resolveSleep(s);
      break;
    }
    case 'visit': {
      p.visited = m.tone;
      const b = (g.beds ?? []).find((bb) => bb.people.length >= 2 && !bb.people.includes(id));
      if (b && m.tone >= 0) {
        const [a0, b0] = b.people;
        ev(s, ti, { kind: 'visit', who: id, to: a0, about: b0, n: m.tone });
        const toMe = [P.trust.visitWorry, P.trust.visitTease, P.trust.visitDoubt][m.tone];
        for (const o of [a0, b0]) lsTrust(s, o, id, toMe);
        // 疑いをまく：言われた2人のあいだにも小さなすき間（組の割れ目＝2対1の抜け道）
        if (m.tone === 2) { lsTrust(s, a0, b0, P.trust.visitDoubtPair); lsTrust(s, b0, a0, P.trust.visitDoubtPair); }
      }
      if (!pendingOf(s).length) resolveSleep(s);
      break;
    }
    case 'toss': {
      p.bag.spoiled--;
      p.known.spoiled = Math.min(p.known.spoiled, p.bag.spoiled);
      ev(s, ti, { kind: 'tossed', who: id, vis: [id] });
      break;
    }
    case 'sabo': {
      // 端末が落ちる：変電室を出たのと同じ（口にする物はなし）
      (g.nextTerm ??= []).includes(m.fn) || g.nextTerm.push(m.fn);
      if (p.inRoom) p.inRoom.sabo = m.fn;
      p.sabo = m.fn;
      p.inRoom = null;
      p.out = true;
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'chill': {
      p.ic = { ...(p.ic ?? {}), chill: true };
      if (m.team >= 0) (s.chills ??= []).push({ stage: s.stage, team: m.team, where: m.where!, by: id });
      break;
    }
    case 'call': {
      p.ic = { ...(p.ic ?? {}), calls: (p.ic?.calls ?? 0) + 1 };
      const c: LsCall = { id: s.seq, stage: s.stage, from: id, to: m.to, kind: m.kind };
      for (const k of ['item', 'n', 'want', 'wn', 'send', 'about', 'ask'] as const) if (m[k] !== undefined) (c as unknown as Record<string, unknown>)[k] = m[k];
      (s.calls ??= []).push(c);
      break;
    }
    case 'callReply': {
      const c = (s.calls ?? []).find((x) => x.id === m.id)!;
      c.res = m.yes ? 'yes' : 'no';
      const I = P.info;
      if (!m.yes) lsTrust(s, c.from, id, I.trustNo);
      else {
        lsTrust(s, c.from, id, I.trustYes);
        lsTrust(s, id, c.from, I.trustYes);
        switch (c.kind) {
          case 'ally':
            (s.allies ??= []).push({ a: c.from, b: id, stage: s.stage });
            lsTrust(s, c.from, id, I.ally);
            lsTrust(s, id, c.from, I.ally);
            break;
          case 'info':
            c.claim = m.claim ? fixBag(m.claim) : null;
            break;
          case 'gift':
            c.gave = sendItems(s, c.from, id, c.item!, c.n!);
            break;
          case 'beg':
            c.back = Math.min(m.send ?? c.n!, c.n!);
            c.got = sendItems(s, id, c.from, c.item!, c.back);
            break;
          case 'swap':
            c.back = Math.min(m.send ?? c.wn!, c.wn!);
            c.gave = sendItems(s, c.from, id, c.item!, c.send ?? 0);
            c.got = sendItems(s, id, c.from, c.want!, c.back);
            break;
          case 'ask':
            lsTrust(s, id, c.about!, c.ask === 'help' ? I.askHelp : c.ask === 'hinder' ? I.askHinder : I.askDrop);
            if (c.ask === 'drop') (s.drops ??= []).push({ stage: s.stage, by: id, target: c.about!, from: c.from });
            break;
        }
      }
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'bedReply': {
      const asks = g.bedAsks ?? [];
      const x = asks.splice(asks.findIndex((y) => y.from === m.from && y.to === id), 1)[0];
      const b = g.beds![x.bed];
      if (m.yes && b.people.length < 2) {
        b.people.push(x.from);
        s.p[x.from].bed = x.bed;
        ev(s, ti, { kind: 'bedShare', who: x.from, to: id, bed: x.bed });
        lsTrust(s, x.from, id, P.trust.bedShare);
        lsTrust(s, id, x.from, P.trust.bedShare);
        // 2人で1枚：3人目は外された（布団がまだ空いていれば気にしない）
        const third = lsThird(s, x.from, id);
        if (third && !g.beds!.some((bb) => bb.people.length === 0)) {
          ev(s, ti, { kind: 'leftOut', who: third, to: x.from, about: id });
          s.p[third].leftOut = true;
          lsTrust(s, third, x.from, P.trust.bedLeftOut);
          lsTrust(s, third, id, P.trust.bedLeftOut);
        }
      } else {
        ev(s, ti, { kind: 'bedRefused', who: id, to: x.from, bed: x.bed });
        lsTrust(s, x.from, id, P.trust.bedRefused);
      }
      if (!pendingOf(s).length) resolveSleep(s);
      break;
    }
    case 'leave': {
      // 取らずに出た物・足元に置いた物は、その部屋に残って消える（小部屋では飲み食いできない。12-25 本人）
      p.inRoom = null;
      p.out = true;
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'declare':
      p.decl = { ...m.n };
      if (p.room === 'info') p.tell = { ...(m.info ?? {}) };
      if (!pendingOf(s).length) resolveDeclare(s);
      break;
    case 'ask':
      p.ask = m.to;
      if (m.to) p.asked = true;
      if (!pendingOf(s).length) resolveTalk(s);
      break;
    case 'stash': {
      const j = (g.judges ?? []).find((x) => s.phase === 'judge' && x.target === m.target);
      const by = j?.by ?? [id];
      const votes = j ? j.votes : [];
      votes.push(m.act);
      if (by.length > 1) ev(s, ti, { kind: 'stashSay', who: id, to: m.target, n: LS_STASH_ACTS.indexOf(m.act) });
      if (votes.length === by.length) settleStash(s, ti, g, by, votes, m.target);
      if (s.phase === 'judge' && !pendingOf(s).length) toGive(s);
      break;
    }
    case 'roomEv':
      doRoomEv(s, id, p.inRoom!.ev!, m.pick);
      break;
    case 'answer':
      answerShow(s, id, m.from, m.yes);
      if (!pendingOf(s).length) toJudge(s);
      break;
    case 'appeal':
      p.appeal = m.to ? { to: m.to, item: m.item!, reason: m.reason! } : null;
      if (!pendingOf(s).length) toSide(s);
      break;
    case 'side': {
      const x = (g.protests ?? []).find((y) => y.judge === id && y.from === m.from && !y.side)!;
      x.side = m.pick;
      if (!pendingOf(s).length) resolveSide(s);
      break;
    }
    case 'yield': {
      // 重なった相手（同じ部屋の札の人）から少し好感
      const was = p.plan;
      const other = lsAlive(s, g).find((o) => o !== id && s.p[o].plan === was);
      p.plan = m.dest;
      if (was && other) {
        ev(s, ti, { kind: 'yielded', who: id, to: other, room: was });
        lsTrust(s, other, id, P.trust.yield ?? 3);
      }
      break;
    }
    case 'give': {
      const mine = g.table.find((x) => x.from === id)!;
      (g.gives ??= []).push({ from: id, alloc: structuredClone(m.alloc) });
      for (const [to, b0] of Object.entries(m.alloc)) {
        const q = s.p[to];
        const b = fixBag(b0);
        q.share = fixBag(q.share);
        for (const it of LS_SHARE) q.share[it] += b[it];
        const n = bagAll(b);
        if (to !== id && n > 0) {
          ev(s, ti, { kind: 'gave', who: id, to: to as CharId, bag: { ...b } });
          lsTrust(s, to as CharId, id, P.trust.gave);
          s.debts.push({ stage: s.stage, from: id, to: to as CharId, kind: 'gave', n });
        }
      }
      // 弱っているのに何も分けなかった（抗議は分け方の後。12-14）
      for (const o of lsAlive(s, g)) {
        if (o === id) continue;
        const got = m.alloc[o] ? bagAll(fixBag(m.alloc[o])) : 0;
        const weak = lsDangerOf(s, o) !== 'safe';
        if (!got && weak && bagAll(mine.bag) >= 2 && !lsSilenced(s, o, id)) {
          ev(s, ti, { kind: 'withheld', who: id, to: o });
          lsTrust(s, o, id, P.trust.withheld);
          s.debts.push({ stage: s.stage, from: id, to: o, kind: 'withheld' });
        }
      }
      // 耳打ちの相手：何か回したら守った、回さなかったら破った（相手にだけ分かる）
      for (const x of s.pacts.filter((x) => x.stage === s.stage && (x.kind ?? 'pact') === 'pact' && (x.a === id || x.b === id))) {
        const o = x.a === id ? x.b : x.a;
        if (!s.p[o]?.alive) continue;
        const got = m.alloc[o] ? bagAll(fixBag(m.alloc[o])) : 0;
        if (got > 0) {
          ev(s, ti, { kind: 'pactKept', who: id, to: o, vis: [id, o] });
          lsTrust(s, o, id, P.trust.pactKept);
          s.debts.push({ stage: s.stage, from: id, to: o, kind: 'pactKept' });
        } else if (!lsSilenced(s, o, id)) {
          ev(s, ti, { kind: 'pactBroken', who: id, to: o, vis: [id, o] });
          lsTrust(s, o, id, P.trust.pactBroken);
          s.debts.push({ stage: s.stage, from: id, to: o, kind: 'pactBroken' });
        }
      }
      mine.bag = emptyBag();
      p.gave = true;
      if (!pendingOf(s).length) toAppeal(s);
      break;
    }
    case 'eat': {
      const e = [...s.events[ti]].reverse().find((x) => x.stage === s.stage && x.kind === 'serve');
      p.ate = emptyBag();
      for (const x of e?.serve ?? []) if (x.k !== 'bag') for (const it of LS_ITEMS) p.ate[it] += x.use[id]?.[it] ?? 0;
      if (!pendingOf(s).length) toNext(s);
      break;
    }
    case 'snack':
      eatInPublic(s, ti, id, m.eat);
      break;
    case 'nightSnack':
      if (m.later) p.night = { ...m.eat };
      else eatAtNight(s, id, m.eat);
      break;
    case 'next':
      p.next = true;
      if (!pendingOf(s).length) toSleep(s);
      break;
    case 'chat':
      p.chat = true;
      if (m.to) (s.offers ??= []).push({ from: id, to: m.to, kind: m.kind ?? 'pact' });
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    case 'chatReply': {
      const offers = s.offers ?? [];
      const i = offers.findIndex((o) => o.from === m.from && o.to === id);
      const o = offers.splice(i, 1)[0];
      if (m.yes) lsTalk(s, o.from, id, o.kind);
      else ev(s, ti, { kind: 'talkNo', who: o.from, to: id, kind2: o.kind, vis: [o.from, id] });
      if (!pendingOf(s).length) resolveRooms(s);
      break;
    }
    case 'cookVote':
      p.cv = m.vote;
      if (!pendingOf(s).length) resolveCook(s);
      break;
    case 'cookReply': {
      p.cookAnswered = true;
      if (m.yes) {
        g.cook = id;
        ev(s, ti, { kind: 'cookBy', who: id, n: g.pot });
      } else {
        p.cookNo = true;
        ev(s, ti, { kind: 'cookRefused', who: id });
        // 推した人は少しがっかりする（「失敗したら俺のせいになる」は分かるので小さく）
        for (const o of lsAlive(s, g)) if (o !== id && s.p[o].cv === id) lsTrust(s, o, id, P.trust.cookRefuse);
      }
      g.cookAsk = null;
      if (!pendingOf(s).length) cookAgain(s);
      break;
    }
    case 'cookDo':
      cookDone(s, id, m.sabotage, m.spoil ?? null);
      if (!pendingOf(s).length) toMeal(s);
      break;
  }
}

// ---- 密談（段階②。設計書 3.7） ----
/** その2人が密談できるか（同じチームの生きている2人、分配の前まで、同じ2人はそのステージ1回。疑うのは3人そろっている時だけ） */
export function lsCanTalk(s: LsState, a: CharId, b: CharId, kind: LsTalkKind = 'pact'): boolean {
  if (!lsCanPact(s, a, b)) return false;
  if (kind === 'suspect') return !!lsThird(s, a, b);
  return true;
}
/** 2人以外の、生きている仲間 */
export function lsThird(s: LsState, a: CharId, b: CharId): CharId | null {
  const g = lsTeamOf(s, a);
  return g ? lsAlive(s, g).find((x) => x !== a && x !== b) ?? null : null;
}
/** リュックを開けて見える中身。fresh＝今回手に入れて、まだ卓に出していない分。二重底の中と二重底そのものは見えない */
function bagSeen(p: LsPerson): { bag: Bag; fresh: Bag; hids: LsHidden[]; lay: LsCell[] } {
  lsSync(p);
  const sl = lsBottom(p.lay);
  const got = fixBag(p.got);
  const put = fixBag(p.put);
  const bag = emptyBag();
  const fresh = emptyBag();
  for (const it of LS_ITEMS) {
    bag[it] = Math.max(0, p.bag[it] - (sl[it as LsThing] ?? 0));
    fresh[it] = Math.max(0, Math.min(got[it] - put[it] - (p.eaten?.[it] ?? 0), bag[it]));
  }
  return { bag, fresh, hids: LS_HIDDEN.filter((x) => x !== 'secret' && hidN(p, x) - (sl[x as LsThing] ?? 0) > 0), lay: p.lay!.filter((c) => !c.b) };
}
/** このステージにバッグを見せ合った相手（id）の、今回手に入れていた分。見せ合っていなければ null */
export function lsSeenFresh(v: Pick<LsView, 'events' | 'stage' | 'me'>, id: CharId): Bag | null {
  const e = [...v.events].reverse().find((x) => x.stage === v.stage && x.kind === 'share' && ((x.who === id && x.to === v.me) || (x.who === v.me && x.to === id)));
  const f = e && (e.who === id ? e.fresh : e.fresh2);
  return f ? fixBag(f) : null;
}
/** 見せ合った時に見た数より、報告が少ない分（報告の後だけ。報告できない物は数えない）。見せ合っていなければ null */
export function lsSeenShort(v: Pick<LsView, 'events' | 'stage' | 'me' | 'members'>, id: CharId): Bag | null {
  const f = lsSeenFresh(v, id);
  const m = v.members.find((x) => x.id === id);
  if (!f || !m?.decl || !m.room) return null;
  const out = emptyBag();
  for (const it of lsDeclItems(m.room, f)) if (!LS_TODAY.includes(it)) out[it] = Math.max(0, f[it] - (m.decl[it] ?? 0));
  return out;
}
/**
 * 密談が成立した（a が持ちかけ、b が受けた）。中身は2人だけ。
 * 3人目がその場（卓）にいれば、ひそひそ話していたことだけ見える（−2）。仮眠室で休んでいれば、壁ごしに気配だけ（戻ると話が止まる）。
 * ほかの小部屋の中なら気づかない。
 */
export function lsTalk(s: LsState, a: CharId, b: CharId, kind: LsTalkKind = 'pact'): boolean {
  if (!lsCanTalk(s, a, b, kind)) return false;
  const ti = s.p[a].team;
  const third = lsThird(s, a, b);
  s.pacts.push({ stage: s.stage, a, b, kind, ...(kind === 'suspect' && third ? { about: third } : {}) });
  if (kind === 'pact') ev(s, ti, { kind: 'talk', who: a, to: b, kind2: 'pact', vis: [a, b] });
  else if (kind === 'share') {
    // 12-25 バッグを見せ合う：言葉ではなく中身そのもの。二重底の中は「見せて」と同じで出ない
    const x = bagSeen(s.p[a]);
    const y = bagSeen(s.p[b]);
    ev(s, ti, { kind: 'share', who: a, to: b, bag: x.bag, bag2: y.bag, fresh: x.fresh, fresh2: y.fresh, lay: x.lay, lay2: y.lay, ...(x.hids.length ? { hids: x.hids } : {}), ...(y.hids.length ? { hids2: y.hids } : {}), vis: [a, b] });
    lsTrust(s, a, b, P.trust.share);
    lsTrust(s, b, a, P.trust.share);
  } else if (kind === 'suspect' && third) {
    ev(s, ti, { kind: 'suspect', who: a, to: b, about: third, vis: [a, b] });
    lsTrust(s, a, third, P.trust.suspect);
    lsTrust(s, b, third, P.trust.suspect);
  }
  if (third) {
    const q = s.p[third];
    const away = s.phase === 'rooms' && q.room && q.room !== 'stay' && !q.out;
    if (!away) {
      // 卓にいる3人目には、内緒話をしているのが見える
      ev(s, ti, { kind: 'whisper', who: a, to: b });
      lsTrust(s, third, a, -2);
      lsTrust(s, third, b, -2);
    } else if (q.room === 'supply' && !(s.events[ti] ?? []).some((e) => e.stage === s.stage && e.kind === 'hush')) {
      // 備品室は共用部屋と壁一枚：話の中身は聞こえないが、戻ると2人の話が止まる
      ev(s, ti, { kind: 'hush', who: a, to: b, vis: [third] });
      lsTrust(s, third, a, P.trust.hush);
      lsTrust(s, third, b, P.trust.hush);
    }
  }
  return true;
}

/** チームがそろったら、仮想空間のステージ1へ */
function startGame(s: LsState) {
  s.teams = s.formation.groups.map((ids) => ({
    ids: [...ids],
    skew: 'water',
    stock: { water: emptyBag(), food: emptyBag(), supply: emptyBag() },
    used: {},
    minPrev: {},
    table: [],
    pot: 0,
    meal: null,
    box: null,
    boxTo: null,
    honest: true,
  }));
  // 主人公のチームを先頭に（画面の都合。ルールは同じ）
  s.teams.sort((a, b) => Number(b.ids.includes('hero')) - Number(a.ids.includes('hero')));
  s.events = s.teams.map(() => []);
  for (const [i, g] of s.teams.entries()) for (const id of g.ids) s.p[id].team = i;
  s.stage = 1;
  s.acted = [];
  beginStage(s);
}

/** 時間切れの時の手（会議は「残る」、部屋は決まった部屋か残る、申告は本当の数、見せては求めない・見せる、分配は低い人から） */
export function lsDefault(s: LsState, id: CharId): LsMove {
  const p = s.p[id];
  if (s.phase === 'forming') return { t: 'pulse' };
  if (!p?.alive) return { t: 'pulse' };
  const g = s.teams[p.team];
  switch (s.phase) {
    case 'meet':
      return p.plan ? { t: 'ready' } : { t: 'plan', dest: 'stay' };
    case 'rooms': {
      const call = (s.calls ?? []).find((c) => c.to === id && c.stage === s.stage && !c.res);
      if (call) return { t: 'callReply', id: call.id, yes: false };
      // 決まった部屋に入れない時（使用済み・ロック・仲間が先に決めた部屋）は「残る」。出せない手を返すと、時間切れで締め切れず試合が止まる
      if (!p.room) return { t: 'enter', room: p.plan && lsValid(s, id, { t: 'enter', room: p.plan }) ? p.plan : 'stay' };
      if (!p.out) return { t: 'leave' };
      const offer = (s.offers ?? []).find((o) => o.to === id);
      if (offer) return { t: 'chatReply', from: offer.from, yes: false };
      return { t: 'chat', to: null };
    }
    case 'declare':
      return { t: 'declare', n: lsHave(p.got, p.bag) };
    case 'talk':
      return { t: 'ask', to: null };
    case 'answer': {
      const from = lsAlive(s, g).find((o) => s.p[o].ask === id);
      return from ? { t: 'answer', from, yes: true } : { t: 'pulse' };
    }
    case 'judge': {
      const j = (g.judges ?? []).find((x) => x.by[x.votes.length] === id);
      return j ? { t: 'stash', target: j.target, act: 'table' } : { t: 'pulse' };
    }
    case 'appeal':
      return { t: 'appeal', to: null };
    case 'side': {
      const x = (g.protests ?? []).find((y) => y.judge === id && !y.side);
      return x ? { t: 'side', from: x.from, pick: 'to' } : { t: 'pulse' };
    }
    case 'give':
      return { t: 'give', alloc: lsFairAlloc(s, id) };
    case 'cook':
      return { t: 'cookVote', vote: 'pass' };
    case 'cookAsk':
      return { t: 'cookReply', yes: false };
    case 'kitchen':
      return { t: 'cookDo', sabotage: false };
    case 'meal':
      return { t: 'eat' };
    case 'next':
      return { t: 'next' };
    case 'sleep': {
      const ask = (g.bedAsks ?? []).find((x) => x.to === id);
      if (ask) return { t: 'bedReply', from: ask.from, yes: true };
      if (lsCanVisit(s, id)) return { t: 'visit', tone: -1 };
      if (p.bed !== undefined || (g.bedAsks ?? []).some((x) => x.from === id)) return { t: 'pulse' };
      const free = (g.beds ?? []).findIndex((b) => b.people.length === 0);
      return { t: 'bed', bed: free };
    }
    default:
      return { t: 'pulse' };
  }
}

/** 物がどのゲージをどれだけ戻すか（上着は着た時の1ステージ分の減りの軽さ、毛布・暖房は今夜の分） */
export function lsItemGain(it: LsItem, stage = 1): { key: keyof Gauge; v: number } {
  const t = atStage(A.decay.t, stage);
  switch (it) {
    case 'water': return { key: 'w', v: A.value.water };
    case 'mini': return { key: 'w', v: A.value.mini };
    case 'bread': return { key: 'f', v: A.value.bread };
    case 'can': return { key: 'f', v: A.value.can };
    case 'cook': return { key: 'f', v: A.value.cook };
    case 'kairo': return { key: 't', v: A.value.kairo };
    case 'coat1': return { key: 't', v: Math.round(t * A.coat.coat1) };
    case 'coat2': return { key: 't', v: Math.round(t * A.coat.coat2) };
    case 'blanket': return { key: 't', v: A.value.blanket };
    case 'heater': return { key: 't', v: A.value.heater };
    case 'spoiled': return { key: 'f', v: -A.spoiled.f };
    case 'poly': return { key: 'w', v: A.value.poly };
  }
}
/** 公平な分け方：1つずつ、そのゲージがいちばん低い人へ（上着は着ていない人から） */
export function lsFairAlloc(s: LsState, id: CharId): Record<string, Bag> {
  const p = s.p[id];
  const g = s.teams[p.team];
  const row = g.table.find((x) => x.from === id);
  const mine = fixBag(row?.bag);
  const mates = lsAlive(s, g);
  const out: Record<string, Bag> = Object.fromEntries(mates.map((m) => [m, emptyBag()]));
  const proj = Object.fromEntries(mates.map((m) => [m, { ...s.p[m].g, t: s.p[m].g.t + (s.p[m].wear ? 40 : 0) }]));
  for (const it of LS_SHARE) {
    const { key, v } = lsItemGain(it, s.stage);
    for (let k = 0; k < mine[it]; k++) {
      const to = mates.filter((m) => m !== id || out[id][it] < lsOwnMax(row!, it, mates.length)).sort((a, b) => proj[a][key] - proj[b][key] || s.priority.indexOf(a) - s.priority.indexOf(b))[0];
      out[to][it]++;
      proj[to][key] += it === 'coat1' || it === 'coat2' ? 40 : v;
    }
  }
  return out;
}
/** 次の減りで危なくならない分だけ口にする・使う（持っている数まで。満腹は乾パンから、足りなければ缶詰） */
export function lsNeedEat(g: Gauge, have: Bag, room: LsDest | null, margin = 15, stage = 1, wear = 0): Bag {
  const pr = lsProjected(g, room, stage, wear);
  const out = emptyBag();
  const fill = (it: LsItem, key: keyof Gauge) => {
    const v = lsItemGain(it, stage).v;
    let cur = pr[key];
    while (out[it] < (have[it] ?? 0) && cur < margin && (g[key] ?? 100) + (out[it] + 1) * v <= A.max + v / 2) {
      out[it]++;
      cur += v;
      pr[key] = cur;
    }
  };
  fill('mini', 'w');
  fill('water', 'w');
  fill('bread', 'f');
  fill('can', 'f');
  fill('kairo', 't');
  return out;
}

/** 耳打ちできるか：同じチームの生きている2人、分配の前まで、同じ2人はそのステージ1回 */
export function lsCanPact(s: LsState, a: CharId, b: CharId): boolean {
  const pa = s.p[a], pb = s.p[b];
  if (!pa?.alive || !pb?.alive || a === b || pa.team < 0 || pa.team !== pb.team) return false;
  if (!['meet', 'rooms', 'declare', 'talk', 'answer', 'judge'].includes(s.phase)) return false;
  if (s.phase === 'rooms' && (!pa.out || !pb.out)) return false;
  return !s.pacts.some((x) => x.stage === s.stage && ((x.a === a && x.b === b) || (x.a === b && x.b === a)));
}
/** 耳打ち（手を組む）が成立した。密談の一種（lsTalk） */
export function lsPact(s: LsState, a: CharId, b: CharId) {
  return lsTalk(s, a, b, 'pact');
}

/**
 * 弱った口調の共通の形（設計書 8 章、段階②）。不安＝最初の一文だけ・「！」を落とす。危ない＝途切れる（「……」で始まって終わる、長ければ読点で切る）。
 * 人ごとの #weak・#dying の言い回し（段階④）が入ったら、そちらが先。
 */
export function lsWeakSpeech(text: string, d: 'safe' | 'uneasy' | 'danger'): string {
  if (d === 'safe' || !text) return text;
  if (!/[\u3040-\u30ff\u4e00-\u9fff]/.test(text)) {
    // 英語の文：最初の一文だけ。頭の「...」は文の終わりに数えない
    const one = /^\W*.*?[^.][.!?](?=[\s"]|$)/s.exec(text)?.[0] ?? text;
    if (d === 'uneasy') return one.replace(/!+$/, '.');
    return `...${one.replace(/^\.+/, '').replace(/[.!?,]+$/, '')}...`;
  }
  const first = (text.match(/^[^。！？!?]*[。！？!?]?/)?.[0] ?? text).trim() || text;
  if (d === 'uneasy') return first.replace(/！/g, '。').replace(/!+/g, '.');
  let core = first.replace(/^[…\.]+/, '').replace(/[。！？!?…、,\.]+$/, '');
  // 12-16 本人：「……アレックスさんの言い……」のように言葉の途中で切れていた。切るのは読点の所だけ（無ければ一文そのまま）、
  // 読点は息継ぎ（……）にする
  if (core.length > 16 && core.includes('、')) {
    const parts = core.split('、');
    let out = parts[0];
    for (const x of parts.slice(1)) { if ((out + x).length > 16) break; out += `、${x}`; }
    core = out;
  }
  return `……${core.replace(/、/g, '……')}……`;
}

// ---- 見え方 ----
/** 外から見えるリュックの膨らみ（二重底の中は分からない） */
const fillOf = (p: LsPerson) => { const deep = lsBottom(p.lay); return lsFill(Object.fromEntries(LS_ITEMS.map((it) => [it, Math.max(0, p.bag[it] - (deep[it as LsThing] ?? 0))])) as Bag); };
const bar = (v: number) => Math.max(0, Math.round(v / 5) * 5);
export function lsView(s: LsState, who: CharId | 'spectator'): LsView {
  const me = who === 'spectator' ? null : who;
  const p = me ? s.p[me] : null;
  const ti = p && p.team >= 0 ? p.team : s.phase === 'forming' ? -1 : 0;
  const g = ti >= 0 ? s.teams[ti] : undefined;
  const reveal = s.phase !== 'meet' && s.phase !== 'rooms' && s.phase !== 'declare';
  const members: LsMemberView[] = (g?.ids ?? []).map((id) => {
    const q = s.p[id];
    const self = id === me;
    return {
      id,
      alive: q.alive,
      died: q.died,
      g: self ? { ...q.g } : { w: bar(q.g.w), f: bar(q.g.f), t: bar(q.g.t) },
      plan: q.plan,
      ready: q.ready,
      // 部屋は卓に戻ってから全員に見える（残った人は扉に入るところを見ている）
      // マスターキーで入った人は、周りには「残った」に見える（12-15）
      room: !self && q.keyRoom ? 'stay' : self || reveal || (me && s.p[me]?.room === 'stay') ? q.room : null,
      out: q.out,
      lockedOut: self || reveal ? q.lockedOut : null,
      decl: self || reveal ? q.decl : null,
      rep: q.rep ?? null,
      declared: !!q.decl,
      known: { ...q.known },
      fill: fillOf(q),
      share: fixBag(q.share),
      ask: q.ask,
      appeal: s.phase === 'appeal' && !self ? (q.appeal === undefined ? undefined : q.appeal ? { ...q.appeal } : null) : q.appeal,
      gave: q.gave,
      ate: q.ate,
      next: q.next,
      // 調理の札は締めの後に公開（自分の札は見える）
      cv: self || s.phase !== 'cook' ? q.cv : q.cv === undefined ? undefined : 'pass',
      cookNo: !!q.cookNo,
      wear: q.wear ?? 0,
      bed: q.bed,
    };
  });
  const td: Record<string, number> = {};
  if (me) for (const [k, v] of Object.entries(s.td)) if (k.startsWith(`${me}>`)) td[k.slice(me.length + 1)] = v;
  return {
    phase: s.phase,
    stage: s.stage,
    t: s.t,
    phaseAt: s.phaseAt,
    me,
    players: [...s.players],
    formation: s.phase === 'forming' ? { groups: s.formation.groups.map((x) => [...x]), invites: [...s.formation.invites], rejected: { ...s.formation.rejected }, social: s.formation.social, players: [...s.formation.players] } : null,
    team: ti,
    members,
    used: g ? (Object.keys(g.used) as LsRoom[]) : [],
    beds: g?.beds ? structuredClone(g.beds) : [],
    bedAsksToMe: me && g && s.phase === 'sleep' ? (g.bedAsks ?? []).filter((x) => x.to === me).map((x) => x.from) : [],
    bedAsking: me && g && s.phase === 'sleep' ? (g.bedAsks ?? []).find((x) => x.from === me)?.bed ?? null : null,
    canVisit: !!me && lsCanVisit(s, me),
    table: g ? structuredClone(g.table) : [],
    pot: g?.pot ?? 0,
    meal: g?.meal ?? null,
    box: g?.box ?? null,
    locks: [...(g?.locks ?? [])],
    boxTo: g?.boxTo ?? null,
    bag: p ? { ...p.bag } : null,
    got: p ? { ...p.got } : null,
    seen: p?.seen ? structuredClone(p.seen) : null,
    tricks: me && p?.room === 'info' ? lsTricks(s, me) : [],
    eaten: fixBag(p?.eaten),
    light: p?.light ?? null,
    hid: { ...(p?.hid ?? {}) },
    nightPlan: !!p?.night,
    lay: structuredClone(p?.lay ?? []),
    floor: p?.inRoom && !p.out ? (p.inRoom.floor ?? []).map((x) => x.k) : [],
    hidGot: [...(p?.hidGot ?? [])],
    keyRoom: p?.keyRoom ?? null,
    alarm: s.alarm ?? null,
    dark: !!g?.dark,
    inRoom: p?.inRoom && !p.out ? { dry: p.inRoom.dry, tdry: p.inRoom.tdry ? [...p.inRoom.tdry] : undefined, spots: p.inRoom.spots.map((x) => ({ done: x.done, bag: x.done ? { ...x.bag } : null, ...(x.done && x.hid ? { hid: x.hid } : {}) })), ...(p.inRoom.own ? { own: structuredClone(p.inRoom.own) } : {}), ...(p.inRoom.lit ? { lit: [...p.inRoom.lit] } : {}), ...(p.inRoom.ev ? { ev: { k: p.inRoom.ev.k, item: p.inRoom.ev.item, pick: p.inRoom.ev.pick, ...(p.inRoom.ev.pick !== undefined ? { ok: p.inRoom.ev.ok } : {}) } } : {}), ...(p.inRoom.snap ? { snap: structuredClone(p.inRoom.snap), est: { ...p.inRoom.est }, log: [...(p.inRoom.log ?? [])], broken: [...(p.inRoom.broken ?? [])], next: p.inRoom.next === null ? null : p.inRoom.next ? [...p.inRoom.next] : undefined, nextAlarm: p.inRoom.nextAlarm ?? null, keys: [...(p.inRoom.keys ?? [])] } : {}), ...(p.inRoom.leak !== undefined ? { leak: p.inRoom.leak, leaked: !!p.inRoom.leaked } : {}) } : null,
    // 変電室の通信（自分が出した・受けたものだけ。相手が実際に送った数は、受け取った本人にだけ got で見える）
    calls: me ? (s.calls ?? []).filter((c) => c.from === me || c.to === me).map((c) => (c.from === me ? { ...c } : { ...c, send: undefined, gave: c.gave, got: undefined })) : [],
    allies: me ? (s.allies ?? []).filter((x) => x.a === me || x.b === me).map((x) => (x.a === me ? x.b : x.a)) : [],
    ic: { ...(p?.ic ?? {}) },
    asksToMe: me && g ? lsAlive(s, g).filter((o) => s.p[o].ask === me && s.phase === 'answer') : [],
    judges: g ? structuredClone(g.judges ?? []) : [],
    judgeMe: me && g && s.phase === 'judge' ? (g.judges ?? []).filter((j) => j.by[j.votes.length] === me).map((j) => j.target) : [],
    mustShow: s.players.filter((x) => s.p[x].team === ti && lsRefused(s, x)),
    events: ti >= 0 ? (s.events[ti] ?? []).filter((e) => !e.vis || (me && e.vis.includes(me))).map((e) => ({ ...e })) : [],
    td,
    pacts: me ? s.pacts.filter((x) => x.stage === s.stage && (x.kind ?? 'pact') === 'pact' && (x.a === me || x.b === me)).map((x) => (x.a === me ? x.b : x.a)) : [],
    talks: me ? s.pacts.filter((x) => x.stage === s.stage && (x.a === me || x.b === me)).map((x) => ({ with: x.a === me ? x.b : x.a, kind: x.kind ?? 'pact', ...(x.about ? { about: x.about } : {}) })) : [],
    offersToMe: me && s.phase === 'rooms' ? (s.offers ?? []).filter((o) => o.to === me).map((o) => ({ from: o.from, kind: o.kind, ...(o.kind === 'suspect' ? { about: lsThird(s, o.from, me) ?? undefined } : {}) })) : [],
    cook: g?.cook ?? null,
    cookAsk: g?.cookAsk ?? null,
    cookRound: g?.cookRound ?? 1,
    sneak: !!(g && me && g.cook === me && g.sneak),
    gives: g?.gives ? structuredClone(g.gives) : [],
    protests: g?.protests ? structuredClone(g.protests) : [],
    sidesToMe: me && g && s.phase === 'side' ? (g.protests ?? []).filter((x) => x.judge === me && !x.side).map((x) => ({ ...x })) : [],
    canProtest: me && g && s.phase === 'appeal' ? (g.gives ?? []).flatMap((x) => LS_SHARE.filter((it) => lsCanProtest(s, me, x.from, it)).map((item) => ({ to: x.from, item }))) : [],
    others: s.teams.map((x, i) => ({ team: i, alive: lsAlive(s, x).length, ids: [...x.ids] })).filter((x) => x.team !== ti),
    ranking: s.phase === 'done' ? lsRanking(s).flat() : null,
    fell: s.phase === 'done' ? Object.fromEntries(s.players.map((id) => [id, s.p[id].alive ? 0 : s.p[id].died])) : null,
    // 生き残った人どうしの順位を決めた数（3つのゲージの合計。lsRanking と同じ）
    left: s.phase === 'done' ? Object.fromEntries(s.players.filter((id) => s.p[id].alive).map((id) => { const q = s.p[id].g; return [id, Math.round(q.w + q.f + q.t)]; })) : null,
  };
}

/** 順位：最後のステージを抜けた人（ゲージの合計順）→ 倒れたステージが深い順 → 不足が小さい順 → アセンブルパズルの優先順位 */
export function lsRanking(s: LsState): CharId[][] {
  const key = (id: CharId) => {
    const p = s.p[id];
    const depth = p.alive ? LS_STAGES + 1 : p.died;
    const sum = p.alive ? p.g.w + p.g.f + p.g.t : -p.deficit;
    return [depth, sum, -s.priority.indexOf(id)];
  };
  return [...s.players]
    .sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return kb[0] - ka[0] || kb[1] - ka[1] || kb[2] - ka[2];
    })
    .map((x) => [x]);
}
/** 生き延びたステージ数（0〜LS_STAGES） */
export const lsDepth = (s: LsState, id: CharId) => (s.p[id].alive && s.phase === 'done' ? LS_STAGES : s.p[id].alive ? s.stage - 1 : s.p[id].died - 1);

/** 前の版（3ゲージ・仮眠室）の保存を、極寒の形に直す（12-14） */
export function lsMigrate(s: LsState) {
  if (s.version < 4) migrate4(s);
  if (s.version >= 5) return;
  // 5（12-30）：ポリタンクが増えた・氷の塊は無くなった・補給箱はパンになった（途中のステージ数は今の12まで続く）
  s.version = 5;
  const seen = new Set<object>();
  const walk = (x: unknown) => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    const o = x as Record<string, unknown>;
    // 物の数の表（バッグ・部屋の在庫・卓・調べる所の中身）
    if (!Array.isArray(o) && typeof o.water === 'number' && typeof o.bread === 'number' && typeof o.spoiled === 'number') o.poly ??= 0;
    for (const v of Object.values(o)) walk(v);
  };
  walk(s);
  for (const p of Object.values(s.p)) if (p.inRoom?.ev && !(p.inRoom.ev.k in LS_EV_PICKS)) delete p.inRoom.ev;
}
function migrate4(s: LsState) {
  // 3（段階③）：品目に傷んだ食材が増えた。fixBag は何度かけても同じなので 2 の保存にもそのままかける
  // 4（12-25）：マス目のバッグ。手に持っていた物・二重底の1つ・トイレを、新しい形へ。休養のゲージは無くした
  (s as { version: number }).version = 4;
  for (const p of Object.values(s.p)) {
    p.g.t ??= A.startT;
    delete (p.g as { r?: number }).r;
    p.bag = fixBag(p.bag);
    p.known = fixBag(p.known);
    p.got = fixBag(p.got);
    const old = p as unknown as { hand?: Partial<Bag>; slot?: string | null; wc?: number };
    const hand = fixBag(old.hand);
    for (const it of LS_ITEMS) p.bag[it] += hand[it];
    p.share ??= emptyBag();
    if (!p.lay) {
      // 6個までだった時の持ち物をマスへ。入り切らない水は飲んだことに、ほかは置いていく
      const deep = hasSecret(p) && old.slot && (LS_THINGS as string[]).includes(old.slot) && lsHas(p, old.slot as LsThing) > 0 ? lsSpots(old.slot as LsThing, [], 1)[0] : null;
      const lay: LsCell[] = deep ? [deep] : [];
      let next: LsCell[] | null = lay;
      for (const k of LS_THINGS) for (let i = lsHas(p, k) - (deep?.k === k ? 1 : 0); i > 0; i--) {
        const t = tuck(next!, k, hasSecret(p));
        if (t) { next = t; continue; }
        if (k === 'water') p.g.w = clamp(p.g.w + A.value.water);
        if (isItem(k)) p.bag[k]--; else hidUse(p, k as LsHidden);
      }
      p.lay = next!;
      for (const it of LS_ITEMS) p.known[it] = Math.min(p.known[it], p.bag[it]);
    }
    delete old.hand;
    delete old.slot;
    delete old.wc;
    if (p.decl) p.decl = fixBag(p.decl);
    if ((p.room as string) === 'rest') p.room = 'stay';
    if ((p.plan as string) === 'rest') p.plan = 'stay';
    p.wear ??= 0;
  }
  for (const g of s.teams) {
    g.stock = { water: fixBag(g.stock?.water), food: fixBag(g.stock?.food), supply: fixBag((g.stock as { supply?: Bag })?.supply) };
    delete (g as { ranges?: unknown }).ranges;
    g.locks = (g.locks ?? []).filter((f) => LS_LOCKABLE.includes(f));
    g.nextLocks = (g.nextLocks ?? []).filter((f) => LS_LOCKABLE.includes(f));
    g.beds ??= [{ good: false, people: [] }, { good: false, people: [] }];
    g.bedAsks ??= [];
    for (const x of g.table) x.bag = fixBag(x.bag);
  }
}
export function lsTick(s: LsState, dt: number) {
  if (s.version !== 5) lsMigrate(s);
  s.t += Math.max(0, dt);
  if (s.phase === 'forming' && s.formation.phase === 'forming') {
    ccTick(s.formation, dt);
    if (s.t >= lsFormingMs()) lsFormFill(s);
  }
}

/** チーム結成の持ち時間（2026-12-13 本人「時間が無限で終わらない」→ 仮 90 秒。data/ls.json provisional.ms.forming） */
export const lsFormingMs = () => (P.ms as Record<string, number>).forming ?? 90000;

/** 結成の時間切れ：組めた3人はそのまま、2人組には1人を足し、残りは3人ずつ（並びは今の順）。そのまま試合を始める */
export function lsFormFill(s: LsState) {
  if (s.phase !== 'forming') return;
  const full = s.formation.groups.filter((g) => g.length >= 3).map((g) => [...g]);
  const pairs = s.formation.groups.filter((g) => g.length === 2).map((g) => [...g]);
  const singles = s.formation.groups.filter((g) => g.length === 1).map((g) => g[0]);
  while (pairs.length) {
    if (!singles.length) singles.push(...pairs.pop()!);
    else full.push([...pairs.shift()!, singles.shift()!]);
  }
  while (singles.length >= 3) full.push(singles.splice(0, 3));
  if (singles.length || full.length * 3 !== s.players.length) return; // 9人でなければ動かさない（起きない）
  s.formation.groups = full;
  s.formation.invites = [];
  startGame(s);
}

/** 締切：今の場面でまだ決めていない人に、時間切れの手を出す（次の場面には進めるだけで、手は出さない） */
export function lsTimeout(s: LsState, keep?: (id: CharId) => boolean) {
  const ph = s.phase;
  const st = s.stage;
  for (let guard = 0; guard < 60; guard++) {
    if (s.phase !== ph || s.stage !== st || s.phase === 'done' || s.phase === 'forming') return;
    // keep：まだ締め切らない人（変電室の中の主人公は 120 秒。ほかの部屋の人だけ 90 秒で締める）
    const pend = pendingOf(s).filter((x) => !keep?.(x));
    if (!pend.length) return;
    const id = pend[0];
    const m = lsDefault(s, id);
    if (!lsValid(s, id, m)) return;
    lsSubmit(s, id, m);
  }
}

/**
 * 場面ごとの持ち時間（会場の時間で使う。自動対戦では使わない）。
 * 変電室は 120 秒（12-14 本人：公式に 120 秒。主人公が入れば 120 秒、ほかの部屋は 90 秒）。id を渡すとその人の持ち時間、
 * 渡さなければ場面の締切（変電室にまだいる人がいれば 120 秒）。
 */
export function lsPhaseMs(s: LsState, id?: CharId): number {
  const ms = P.ms as Record<string, number>;
  const base = ms[s.phase] ?? 0;
  // 12-25：主人公が変電室から戻った時は、報告する話が多い分だけ長い
  if (s.phase === 'declare' && s.p.hero?.alive && s.p.hero.room === 'info' && !s.p.hero.decl) return Math.max(base, ms.declareInfo);
  if (s.phase !== 'rooms') return base;
  const inInfo = (x: CharId) => s.p[x]?.room === 'info' && !!s.p[x].inRoom && !s.p[x].out;
  if (id) return inInfo(id) ? P.info.ms : base;
  return s.players.some(inInfo) ? Math.max(base, P.info.ms) : base;
}
/** 変電室の中で、ふつうの部屋の締切（90 秒）を過ぎてもいてよい人 */
export function lsInfoStay(s: LsState, id: CharId): boolean {
  return s.phase === 'rooms' && s.p[id]?.room === 'info' && !!s.p[id].inRoom && !s.p[id].out;
}

export const LS: MatchEngine<LsState, LsMove, LsView> = {
  id: 'ls',
  name: LS_NAME,
  kind: 'main',
  minPlayers: 9,
  maxPlayers: 9,
  summary: '3人で物資を分け合い、仮想空間の奥へ進む。何ステージ目まで生き残ったかで順位が決まる。',
  rules: [
    `9人が3人×3チームに分かれ、とても寒い仮想空間の部屋を奥へ進みます（全${LS_STAGES}ステージ）。水分・満腹・体温のどれかが0になると倒れます。順位は何ステージ目まで生き残ったか。同じステージで倒れた人は、不足が大きい人ほど先に倒れた扱いです。`,
    '毎ステージ、卓で行き先を決めてから小部屋へ（持ち時間90秒、変電室だけ120秒）。給水所＝水、食糧庫＝乾パン・缶詰・調理する物、備品室＝カイロ・毛布・防寒着・暖房器具、変電室＝偵察・他チームとの通信・部屋の温度の操作、残る＝冷えた小部屋へ行かないので、体温の減りが半分。小部屋は1人1ステージ1回、1つの部屋も1ステージ1人まで。会議の決定に背いて別の部屋へ行くこともできます。',
    'バッグは9マスです。水・魔法瓶・薄手の上着は2マス、厚手の上着は4マス、ほかは1マス。見つけた物は空いた所へ適当に入るので、片づければもっと入ります。入らない物は部屋に置いて帰ります。小部屋の中では、食べたり使ったりできません（上着は着られます）。',
    '卓に戻ったら、手に入れた物を1つずつ「報告する」か「黙っておく」に決めて、3人一斉に公開します。報告した物は必ず卓に出します。毛布と暖房器具は大きくて隠せません。前のステージで隠した食材は、次の報告で鍋に出せます。',
    '疑った相手には「見せて」を1ステージ1回。バッグの中身が全部見えます。相手が断れるのは1試合に1回だけです。報告していない物が見つかったら、残りの2人で「回す・責める・見逃す」を話し合い、回した分は足りない人から受け取ります（あなたが見つけた時は、あなたが決めて、出した本人が分けます）。卓に出た物は出した人が分け、2対1なら抗議で1つ回させられます。',
    '調理する物は鍋へ入り、担当がキッチンで作って全員で等分します。担当は立候補か推薦で決めます。推された人は断れますが、決まるまで相談が続き、誰も引き受けなければ仲間の誰かが渋々作ります。わざと失敗すると、担当だけがこっそり1人分つまみ食いできます（失敗はわざとでも同じに見えます）。',
    '食事の順番は、水、乾パン・缶詰、料理、最後に残る物をバッグへ。分けてもらった水と食べ物は、その場で全部使います。誰が何を使って、どのゲージが増えたかは全員に見えます。カイロと上着は使うまでバッグに残ります。',
    '夜は寝室へ。布団は1〜3枚（良い布団・粗末な布団）。足りなければ2人で1枚（頼んで断られることも）か、布団の無い寝床。2人が1枚に寝た夜は、1人で寝た人が足元まで行って一言かけられます。2人で寝ると体温がよく戻ります。起きると体温が戻り、そのあと次のステージの寒さで減ります。毛布は寝た布団の人を、暖房器具は寝室の全員を温めます（どちらもその夜だけ）。',
    '防寒着は1人1着。厚手ほど体温の減りが小さくなります。カイロは共用部屋か寝室で、いつでも使えて体温が戻ります。',
    '隠した物は、共用部屋で口にすると全員に見えます。寝室なら、隣で寝ている人にだけ見えます。朝には全員のゲージの減りが出るので、1人だけ減り方が小さいと気づかれます。',
    '変電室では、他チームの人と1対1で通信できます（協力・情報交換・物のやり取り・依頼。1ステージ4回まで）。どこかのチームの寝室か共用部屋の温度を1回だけ下げられ、誰がやったかは誰にも分かりません。',
    'パン：3ステージごとの朝に、かごが届きます。その間、チーム全員の報告が本当だったら、中にパンが入っています（全員の満腹が少し戻ります）。誰か1人でも、物を黙っていたり嘘の報告をしていたら、かごは空です（誰のせいかは分かりません）。',
    '受付の時間（メダル）：チームが決まったら、受付で懐中電灯（1枚。停電の時に前が明るい）と探知ゴーグル（2枚。食糧庫・備品室で物のある所が光る）に交換できます。買ったことは周りに知らされません。受付が締め切られたら、奥の扉から仮想空間へ。',
    'ステージ3からは異変が起きることがあります：吹雪（体温の減りが大きい）・停電（部屋が暗く、暖房が動かない）・断水（給水所に入れない。非常用の水が1本配られる）。次のステージの異変は変電室で分かります。',
    '隠しアイテム：棚の奥でまれに見つかります（マスターキー・予備ヒューズ・魔法瓶・胃腸薬・固形燃料・二重底のバッグ）。誰にも知らされず、バッグのマスを使います（魔法瓶は2マス、ほかは1マス。二重底のバッグは、離れた隠しマスが2つ増えます）。奥の細い通路の先の棚は、物が入っている見込みが高い場所です。',
  ],
  init(players, r, opts) {
    if (players.length !== 9) throw new Error('ラスト・サバイバルは9人専用です');
    const f = CC.init(players, r, opts);
    return {
      version: 5,
      phase: 'forming',
      stage: 0,
      players: [...players],
      priority: [...f.priority],
      standing: (opts?.standing as CharId[] | undefined) ?? [],
      formation: f,
      seed: { s: r.int(1, 0xffffffff) },
      t: 0,
      phaseAt: 0,
      live: false,
      acted: [],
      seq: 0,
      teams: [],
      p: Object.fromEntries(
        players.map((id) => [
          id,
          {
            team: -1, alive: true, died: 0, deficit: 0,
            g: { w: A.start, f: A.start, t: A.startT },
            wear: 0,
            bag: emptyBag(), known: emptyBag(),
            plan: null, ready: false, room: null, out: false, got: emptyBag(), lockedOut: null,
            decl: null, ask: undefined, asked: false, appeal: undefined, gave: false, ate: null, next: false,
          } satisfies LsPerson,
        ]),
      ),
      events: [],
      td: {},
      debts: [],
      pacts: [],
    };
  },
  pending: (s) => pendingOf(s),
  stage: (s) => ({ label: s.phase === 'forming' ? 'チーム結成' : `ステージ ${s.stage}`, time: 3_600_000, hall: s.phase !== 'done' }),
  validate: lsValid,
  defaultMove: (s, p) => lsDefault(s, p),
  submit(s, id, m) {
    if (s.phase === 'forming') {
      lsSubmit(s, id, m);
      if (!s.live && s.phase === 'forming') {
        if (!s.acted.includes(id)) s.acted.push(id);
        if (s.players.every((x) => s.acted.includes(x))) {
          s.acted = [];
          lsTick(s, 500);
        }
      }
      return;
    }
    lsSubmit(s, id, m);
  },
  view: lsView,
  ai: (v, ctx) => lsAi(v, ctx),
  settle(game, s) {
    if (!s.standing.length) {
      const last = [...game.history].reverse().find((x) => x.mainRanking?.length);
      if (last) s.standing = last.mainRanking.filter((x) => s.players.includes(x));
    }
  },
  done: (s) => s.phase === 'done',
  scores: (s) => Object.fromEntries(s.players.map((id) => [id, lsDepth(s, id)])),
  ranking: lsRanking,
  live: (s) => {
    s.live = true;
  },
  held: (s) => s.live,
  unhold: () => {},
  timeUp: () => {},
  waiting: () => [],
  open: (s) => s.phase !== 'done',
};
