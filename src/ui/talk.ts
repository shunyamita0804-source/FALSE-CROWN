import { isArk2, ark2Player } from '../matches/ark_deduction';
/**
 * NPC との会話・交渉の画面。
 * 受諾・拒否・対案は npc/negotiation.ts の evaluate が決める（NPC 同士の交渉と同じ関数、プレイヤー専用の補正なし）。
 * ここは提案を組み立て、結果に対応する台詞を表示するだけ。会話中も大会の時計は進む。
 */
import { hallWaiting } from '../core/hallwait';
import { answerCinRemark, takeCinRemark } from '../core/cin_social';
import { HEAD_ICON, TALK_HEADS } from './talkcard';
import { noteNegotiation } from '../core/selfrecord';
import { isClose, addFriend, canTrueAlly, daily, formTrueAlliance, FRIEND, friendOf, isTrueAlly, respectOf, shareCount } from '../core/friendship';
import { announceUnlocks, friendMeter } from './friendui';
import { answerQuestion, nextQuestion, skipQuestion } from '../core/chatq';
import { clockMinutes } from '../core/clock';
import { jumpVoiceTo, voiceReached } from './voiceParts';
import { categoryForLine, hitokotoCandidates, lineClip, playFit, playHitokoto, playLineVoice, playVoice, setVoiceHero, setVoiceTimely, sourceOf, voiceSource, stopVoice, voiceClip, type PlayOpts } from '../audio/voice';
import { hkEmo, hkGreet, hkSlot, hkTier } from '../npc/hitokotoTier';
import { hkTimely } from '../npc/hkTimely';
import { openingFallback } from '../audio/hkFit';
import { noteAsked } from '../audio/turn';
import { chanSlot, fixCalls, heroHonor } from '../npc/lineCtx';
import { medalIssued, promiseRescue, promised } from '../core/rescue';
import { G, eatMeal } from '../app/game';
import { acceptsMeal, canHaveMeal, mealState } from '../app/meal';
import { afterDue, sameDayWords, takeAfter } from '../core/afterline';
import { canGift, itemName, lifeOf, mishapPending, sorryMishap } from '../core/life';
import { itemIcon } from './fridge';
import { fillLine, giftLabel, giftMenu } from '../app/life';
import { playReaction } from '../app/aftermath';
import { askMediate, medCommand } from '../app/mediate';
import { mediatedToday, noteHeroRefused, noteRefused } from '../core/mediate';
import { playTalkEvent } from '../app/talkEvents';
import { playApproachChat, playChatTopic } from '../app/approachChat';
import { playLateTalk } from '../app/lateTalks';
import { playSpontaneousShare } from '../app/pieceShare';
import { playNpcGift } from '../app/npcGift';
import { aloneToday, backGreeted } from '../core/aftermath';
import { hardToday } from '../core/ripple';
import { playRipple } from '../app/ripple';
import { askLover, playLoverReaction } from '../app/lover';
import { canAskLover, loverTold } from '../core/lover';
import { clipLine, lineText } from '../i18n/data';
import { sellUnsure } from '../core/sellUnsure';
import { askShare, shareAgainLine, shareLines, sharePesterText } from '../core/pieceShare';
import { noteTalkedWith } from '../core/sceneHold';
import { aboutHero, heroSighting, noteTalkClosed, pickTopic } from '../core/approachChat';
import { jobFirstLine } from '../core/heroJob';
import { followScene } from '../app/lifeScenes';
import { conditionOf } from '../core/lifeScenes';
import { Sound, type BgmId } from '../audio/audio';
import { buildCtx, engineOf } from '../core/runner';
import { activeDeals, adjustRel, allied, pledged, aliveIds, infoLive, learn, log, markTell, nameOf, rel, rngOf, shortName, noTeam, transfer } from '../core/state';
import type { Deal, GameState, Info, MatchSlot, PlanTerm } from '../core/types';
import { NPC_BY_ID, PROFILES, fillNames, twinOf, type CharId, type NpcId } from '../data/characters';
import { CONFIG, FINAL_DAY } from '../data/config';
import { getLang, t } from '../i18n/i18n';
import { tn } from '../npc/speech';
import { inOwnWords } from '../npc/ownWords';
import { measureParts, unquote } from './lineSeq';
import type { BrainEvent } from '../npc/brain';
import { say, type LineKey } from '../npc/lines';
import { absorb, accuse, commit, dealLabel, describeDeal, evaluate, noteDeal, PAIR_PLEDGE, type Proposal } from '../npc/negotiation';
import { pairMatchPlayers, prisonOf } from '../core/lineup';
import { plainMatchName } from '../core/elimInterview';
import { MATCHES } from '../matches/registry';
import { pairLine } from './games/pairdraft';
import { answerHint, askTip, cancelCooperation, giveTip, newStrategy, talkRule, tipsOf } from '../core/strategy';
import { engagedElsewhere, inviteToRoom } from './strategy';
import { aboutTarget, dismissGuest, personalState, isPrivate, observeAttitude } from '../npc/social';
import { actorsIn, distance, faceForTalk, holdForTalk } from '../world/sim';
import { ROOMS } from '../world/maps';
import { bgClueToTell, syncClues } from '../story/backgames';
import { bust, day12, fieldArt, icon, setBust } from './art';
import { assetUrl } from '../assets/registry';
import { button, choose, clear, closeLayer, closeX, confirmDialog, h, openLayer, panel, talkCmdRow, toast, type Layer } from './dom';
import { pieces, storyTail } from './screens';
import { jobText, storyText } from '../i18n/data';
import { gateLine, isProto, popularity, testTalk } from '../core/day1proto';
import { knownAlliances } from '../core/relationview';
import { BONDS, allianceOf, allianceVerdict, otherAlliance, twinPair, poachToHero, poachVerdict, dueText, hasOverdueWith, heroLoans, joinAlliance, leaveAlliance, makeRequest, notices, repayLoan, requestLabel, requestPrice, requestVerdict, requests, sameAlliance, type RequestKind } from '../core/bonds';
import { allianceFx, pieceDialog, pieceFly } from './pieceflow';
import { numStepper } from './stepper';
import { ARC, invitePieceValue } from '../core/allianceArc';
import { greetLineSrc } from '../core/morning';
import { takeImpression } from '../core/matchTalk';
import { lateTalkDue } from '../core/lateTalks';
import { closeLine, varyGreet, type CloseSlot } from '../npc/closegreet';
import { greetFace } from '../npc/speech';
import { beginPair, endPair, pairWith } from './pairtalk';
import { createPairTopics, friendFloat, type PairItem } from './pairTopics';
import { isParty, loosen, seenEvents } from '../core/topics';
import type { Said } from '../npc/topicPlay';
import { peopleFx, peopleRow, type PersonSlot, type SlotState } from './peoplecard';
import { cheerTalk, cheerTopic, cheerTopicOpen, wantsCheerTalk } from './cheer';
import { mournTalk, wantsMournTalk } from '../app/prisonOut';

/** 話題・依頼のアイコン（DAY1〜2 UI 第2便）。押している間は選択の絵（オレンジの縁）に替わる */
const topicIc = (name: string): HTMLElement | undefined => {
  const n = day12(`${name}_normal`, 'ch-ic n'), sel = day12(`${name}_selected`, 'ch-ic s');
  return n ? h('span', { class: 'ch-icw' }, n, sel) : undefined;
};
/** 会話コマンドのアイコン（UI 第4便）。cmd_ で始まる名前は第4便の絵、それ以外は旧の共通アイコン */
const cmdIc = (name: string): HTMLElement | null => (name.startsWith('cmd_') ? day12(name, 'ic') ?? fieldArt(name, 'ic') : icon(name));
/** 選択肢の窓のアイコン（UI 第5便 v2 の会話コマンド 22 点。choose の icon に渡す） */
const fIc = (name: string): HTMLElement | undefined => fieldArt(name, 'ch-ic') ?? undefined;
/** 「食事に誘う」：生活の絵（第8便）の皿とフォーク。ほかの話題と同じ大きさの丸い枠つき */
const mealIc = (): HTMLElement | undefined => { const u = assetUrl('ui/v11/life/life_meal'); return u ? h('img', { class: 'ch-ic', src: u, alt: '' }) : undefined; };
const reqIc = (k: string): HTMLElement | undefined => day12(k === 'intro' ? 'request_introduction' : 'request_invitation', 'ch-ic') ?? undefined;

const EXPR: Partial<Record<LineKey, string>> = {
  accept: 'smile', gift_received: 'smile', info_bought: 'smile', info_free: 'smile', loan_ok: 'normal', repay_late: 'normal', info_counter: 'think', info_pass: 'wary', promise_fulfilled: 'smile', trust_high: 'smile',
  reject_price: 'wary', reject_principle: 'anger', trust_low: 'wary', refuse: 'wary', accuseDoubt: 'wary',
  counter: 'think', info_offer: 'smirk', alliance_offer: 'normal', loan_request: 'sad', accuseBelieve: 'think', noInfo: 'normal',
  smalltalk: 'normal', greeting: 'normal', greetWary: 'wary', info_uncertain: 'think', plan_request: 'think',
};

/** 相手の反応から主人公が読み取れる好意の変化（値、1 日 1 回だけ数えるか）。関係一覧の推定に使う */
const ATTITUDE: Partial<Record<LineKey, [number, boolean]>> = {
  accept: [8, false], gift_received: [6, false], info_bought: [3, false], info_free: [5, false], loan_ok: [4, false], info_pass: [-1, false], trust_high: [6, false], promise_fulfilled: [8, false], alliance_offer: [6, true], smalltalk: [2, true], accuseBelieve: [2, false],
  reject_price: [-2, false], reject_principle: [-8, false], trust_low: [-8, true], refuse: [-5, false], greetWary: [-4, true], accuseDoubt: [-3, false],
};


/** 数値入力（メダルの数など） */
export function askNumber(title: string, text: string, min: number, max: number, init = min): Promise<number | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    let v = Math.max(min, Math.min(max, init));
    const set = (d: number) => {
      v = Math.max(min, Math.min(max, v + d));
      step.draw(v);
      Sound.se('chip');
    };
    const step = numStepper({ min, max, value: v, onStep: set });
    const done = (r: number | null) => {
      closeLayer(layer);
      resolve(r);
    };
    const body = h('div', { class: 'col', style: 'gap:12px;align-items:center' }, h('div', { class: 'text' }, text), step.el);
    layer = openLayer(h('div', { class: 'overlay' }, panel(title, body, { cls: 'dialog', footer: [button(t('common.cancel'), () => done(null), { kind: 'ghost' }), button(t('common.ok'), () => done(v), { kind: 'primary', autofocus: true })] })), { onCancel: () => done(null), name: 'number' });
  });
}

function witnesses(s: GameState, npc: NpcId): CharId[] {
  const a = s.actors[npc];
  // 個室で 2 人きりなら、誰にも見られない（v10）
  if (isPrivate(s, 'hero', npc)) return [];
  return actorsIn(s, a.pos.room).filter((x) => x.id !== npc && x.id !== 'hero' && distance(x, a) <= 7 && NPC_BY_ID[x.id as NpcId].stats.observation >= 7).map((x) => x.id);
}

function infoLabel(i: Info): string {
  return t(i.kind === 'clue' ? 'talk.infoClue' : i.kind === 'betrayal' ? 'talk.infoBetrayal' : 'talk.infoRumor');
}

/** 競技中に話せるか：none＝雑談だけ、ownTurn＝自分の手番なので話さない、ok＝相談できる */
function matchGate(slot: MatchSlot): 'none' | 'ownTurn' | 'ok' {
  const rule = talkRule(slot.id);
  const eng = engineOf(slot.id);
  const st = eng.stage(slot.state);
  if (rule.window === 'none') return 'none';
  if (st.negotiation) return 'ok';
  if (rule.window === 'during' && !eng.pending(slot.state).includes('hero')) return 'ok';
  return 'ownTurn';
}

type TalkOpts = { event?: BrainEvent; match?: MatchSlot; hallOpening?: boolean; pair?: boolean;
  /** 会話の前に、出来事や反応の話をもう済ませた（呼びかけ「ちょっといい？」を出し直さず、再会のあいさつから。2026-12-21） */
  spoke?: boolean;
  /** 会話イベントを流した直後（あいさつ・呼びかけ・職業の一言を出さない） */
  afterEvent?: boolean };

/** 会話を開いた時の最初の一言（あいさつ）。この声は間引かず毎回鳴らす（2026-12-10 本人「最初の一言・あいさつは必ず出して」） */
const OPENING_KEYS = new Set<string>(['greeting', 'greetAgain', 'greetWary']);
/** 会話の入口と出口の声は、フルボイスの範囲（audio/voiceScope.ts）に関係なく録音どおり鳴らす */
const FORCE = { force: true, any: true } as const;
const ANY = { any: true } as const;
/** 一人でいたい日の、そっけない様子（話しかけるたびに替える） */
/**
 * 同じ日に何度も話しかけた時、3 回目からのあいさつの代わり（再会のあいさつは 2 文しか無く、少人数の日は 20 分おきに
 * 「また会ったな」「さっきぶり！」が交互に出ていた。2026-12-25 通し）
 */
const AGAIN_KEYS = ['talk.again1', 'talk.again2', 'talk.again3'] as const;
const WARY_KEYS = ['talk.wary1', 'talk.wary2'] as const;
const ALONE_KEYS = ['talk.alone', 'talk.alone2', 'talk.alone3'] as const;

/**
 * 話しかける。生活の時間（合流の時間を含む）は、いつもの会話の前に、その人の競技の出来事への反応を一度だけ流す
 * （約束を破った・救った・生き残った など。app/aftermath.ts）。競技中・作戦時間・2 人で話す時は流さない
 */
export async function talkTo(npc: NpcId, opts: TalkOpts = {}): Promise<void> {
  const ark = (opts.match ?? G.hall?.slot);
  if (ark?.id === 'ark' && isArk2(ark.state) && (ark.state.phase !== 'meeting' || !ark2Player(ark.state, 'hero').alive || !ark2Player(ark.state, npc)?.alive)) { toast('会話は生存者の議論時間だけ行えます', 'info', 1500); return; }
  let spoke = false;
  if (G.state) faceForTalk(G.state, npc);
  if (!opts.event) noteAsked();
  if (!opts.match && !G.hall && !G.strategy && !opts.pair && !opts.hallOpening) {
    const was = G.heroBusy;
    G.heroBusy = true;
    try {
      // 出来事の後の最初の一言が残っている人は、持ちかけや世間話の話しかけに替えて、その一言から始まるいつもの会話にする（core/afterline.ts）。
      // 今日の出来事なら、競技への反応・噂・断った困りごとの続きよりも先（どれも消えず、次に話した時に出る）。前の日の分は、競技への反応が先
      const due = afterDue(G.state!, npc);
      const after = !!due;
      const first = due?.day === G.state!.day;
      const reacted = !first && await playReaction(npc);
      // 情報の波紋が戻ってくる（その話、○○から聞いたよ／私にだけって言ってたよね／自分の話が回っていた／乗り換えの言い訳。app/ripple.ts）
      const rippled = !first && !reacted && await playRipple(npc);
      const hard = hardToday(G.state!, npc);
      if (hard) opts = { ...opts, event: undefined };
      // 恋人の噂を聞いた人の冷やかし・嫉妬（app/lover.ts）
      const teased = !first && !reacted && !rippled && await playLoverReaction(npc);
      // 断った困りごとを、後で気にかける（断った日と翌日に 1 回）
      if (!first && await followScene(npc)) return;
      // 会話イベント：頼まれごとの場面か、その日の持ちかけ（app/talkEvents.ts）。流した後はいつもの会話へ
      const evented = !after && !hard && aloneToday(G.state!) !== npc && await playTalkEvent(npc);
      // 話題を持って話しかけてきた（ちょっといい？）：その話だけして終わる。会話の画面は開かない（core/approachChat.ts）。話題が無ければいつもの会話へ
      // 仲の良い人・同盟の仲間が、手持ちの少ない主人公に自分からメダルを渡しに来た（2026-12-06、app/pieceShare.ts）
      if (opts.event?.chat && !after && !reacted && !rippled && !teased && !evented && await playSpontaneousShare(npc)) return;
      // 贈り物を渡しに来た（こちらから話しかけた時も、渡す品を持っていればその場で渡す。app/npcGift.ts）
      const gifted = !after && !reacted && !rippled && !teased && !evented && (!opts.event || !!opts.event.chat) && await playNpcGift(npc);
      if (gifted && opts.event?.chat) return;
      // 残り4人以下の日：同じ棟に残った人との話（core/lateTalks.ts）。こちらから話しかけた時は、その日の2回目から（最初は試合の感想やあいさつ）。一人で過ごしている人は最初から
      const late = !after && !reacted && !rippled && !teased && !evented && !gifted && !hard && !opts.event?.proposal && lateTalkDue(G.state!, npc);
      if (late && opts.event?.chat) { if (await playLateTalk(npc, true)) return; }
      const retold = !!late && !opts.event && (aloneToday(G.state!) === npc || (!!G.state!.flags[`heroTalk:${G.state!.day}:${npc}`] && !takeImpression(G.state!, npc, true))) && await playLateTalk(npc, false);
      if (opts.event?.chat && !after && !reacted && !evented && await playApproachChat(npc)) return;
      // 困りごとが片付くまでの間は、会話の始めに一言（腰・眼鏡・寝不足）
      const st = G.state!;
      const cond = conditionOf(st, npc);
      if (cond && !st.flags[`condLine:${st.day}:${npc}`]) {
        st.flags[`condLine:${st.day}:${npc}`] = true;
        await G.ui.playStory([{ speaker: npc, text: fillLine(cond.line), expr: 'sad' }]);
        spoke = true;
      }
      spoke ||= reacted || rippled || teased || evented || gifted || retold;
      // 会話イベントを流した直後は、初対面のような職業の一言や呼びかけを挟まない（2026-12-21 DAY6 奈落棟：リチャードの持ちかけを断った直後に「フリーターか。」と始まっていた）
      if (evented || gifted) opts = { ...opts, afterEvent: true };
    } finally { G.heroBusy = was; }
  }
  return talkInner(npc, spoke ? { ...opts, spoke } : opts);
}

function talkInner(npc: NpcId, opts: TalkOpts = {}): Promise<void> {
  const s = G.state!;
  const def = NPC_BY_ID[npc];
  const A = s.actors[npc];
  const hero = s.actors.hero;
  const me = shortName(s, 'hero');
  const inMatch = opts.match ?? G.hall?.slot;
  // 競技中の会場の時間（新しいクラウン・マッチ）：その競技の会話コマンドを使う
  const hall = G.hall && inMatch && G.hall.slot === inMatch ? G.hall : null;
  return new Promise((resolve) => {
    let layer: Layer;
    let closed = false;
    const noticesBefore = new Set(notices(s).map((n) => n.id));
    const portrait = bust(npc, 'normal', 'dlg-portrait left');
    const text = h('div', { class: 'dlg-text' });
    const menu = h('div', { class: 'talk-menu' });
    const info = h('div', { class: 'talk-info hud-box' });
    const priv = () => !inMatch && isPrivate(s, 'hero', npc);
    /**
     * 個室での会話の BGM（本人の指示 2026-12-01）：ふだんは部屋の曲のまま。友好度が深まった相手は Pale_Warmth、
     * さらに親密なら Guitar_Melancholy2。秘密の取引・同盟・駆け引きに入ると Investigation。話し終えたらフェードで元の曲へ
     */
    const bgmBefore = Sound.bgmId;
    let bgmChanged = false;
    const moodBgm = (id: BgmId) => { if (!priv() || Sound.bgmId === id) return; bgmChanged = true; Sound.bgm(id, 1400); };
    const secretBgm = () => moodBgm('room_secret');
    if (priv()) {
      const f = friendOf(s, npc);
      if (f >= FRIEND.unlock.consult) moodBgm('room_deep');
      else if (f >= FRIEND.warmBgm) moodBgm('room_warm');
    }
    const hold = () => {
      A.busyUntil = s.simTime + 2500;
      A.path = [];
      A.route = [];
      faceForTalk(s, npc);
    };
    const timer = setInterval(() => {
      if (!closed && (!inMatch || hall)) hold();
    }, 400);
    holdForTalk(npc, true);
    setVoiceHero(s.hero.gender);
    setVoiceTimely(hkTimely(s, npc));
    /**
     * 字幕を変えずに、その台詞に合う一言だけを頭に鳴らす（選び方は audio/hkFit.ts。合う声が無ければ鳴らさない。2026-12-24）。
     * opening＝相手から話し始めた台詞（「あのさ」などの切り出しを使ってよい）。返事の時は false
     */
    const sayFit = (str: string, expr: string | undefined, opening: boolean, reply = !opening): boolean =>
      !!playFit(npc, { text: str, expr, first: opening, reply, asked: !opts.event, toHero: true, tier: hkTier(s, npc), gender: s.hero.gender }, FORCE);
    /**
     * 会話を開いて最初に出す台詞の声（最初の一言は必ず声を出す）。台詞に合う一言 → その日初めてなら、ただのあいさつ（「こんばんは。」）
     * → 表情に合う中身の無い声。沈んだ・怒った台詞には、はしゃいだあいさつを重ねない。字幕は変えない（2026-12-24）
     * calls＝相手が自分から切り出した台詞か。主人公が声を掛けて返ってきた一言は false にして、「あのね」「なあなあ、ちょっと」を付けない
     *（相手から近づいて来た時だけ true。前は、館で話しかけた時の感想や職業の一言にも呼びかけが付いていた。2026-12-25 本人の指摘）
     */
    const openVoice = (str: string, expr: string | undefined, greeted: boolean, calls = !!opts.event): void => {
      if (sayFit(str, expr, calls, false)) return;
      const of = (pres: string[], tagOnly: boolean) => pres.flatMap((k) => hitokotoCandidates(npc, k, s.hero.gender, true, tagOnly));
      const keys = openingFallback(voiceSource(str) ?? '', expr, greeted, of(hkGreet(s, npc), false), of(hkEmo(expr), true), of(['emo_think'], true));
      if (keys.length) playHitokoto(npc, [keys[Math.floor(Math.random() * keys.length)]], s.hero.gender, undefined, FORCE);
    };
    /** 相手から近づいて話しかけてきた（生活中）：最初に「ねぇねぇ」などの呼びかけ。声が届くまでは文字だけ（2026-11-30 本人の依頼） */
    const approached = opts.event?.type === 'approach' && !opts.pair && !opts.spoke;
    let calling = false;
    /** 呼びかけの一言を出した後、持ちかけの話は押してから（incoming の最初で待つ） */
    let callHold = false;
    const line = (key: LineKey, vars: { x?: string } = {}, expr?: string) => {
      dropBeats();
      const seen = ATTITUDE[key];
      if (seen) observeAttitude(s, npc, seen[0], seen[1] ? key : undefined);
      // 仲良し段（友好度 40〜）は、あいさつ・2 回目のあいさつ・別れ際の言い方が変わる（2026-12-03）
      const cs: CloseSlot | null = inMatch ? null : key === 'greeting' ? (clockMinutes(s) < 600 ? 'morning' : 'hello') : key === 'greetAgain' ? 'again' : key === 'exit' ? 'exit' : null;
      if (cs && closeSay(cs)) return;
      const shown = say(s, npc, key, { name: me, ...vars });
      text.textContent = shown;
      setBust(portrait, npc, expr ?? EXPR[key] ?? 'normal');
      // 汎用ボイス：内容が一致する場面だけ鳴らす（一致しなければ、前の音声を止めるだけ）
      // 初めて話しかけた時の挨拶は、自己紹介の声（持っている人だけ）
      if (calling) return; // 相手から話しかけてきた最初の一言は、呼びかけの声だけを鳴らす
      // 会話の最初の一言（あいさつ）は、続けて話しかけても毎回鳴らす（間引きしない。2026-12-10 本人）
      const vo = OPENING_KEYS.has(key) ? FORCE : {};
      // 自己紹介イベントが済んだ（聞いた・飛ばした・途中から始めた）後は、自己紹介の声を鳴らさない（2026-12-01 本人の指摘）
      // 競技の会場でも鳴らさない（同じ日、ハイストの会場でココの挨拶が自己紹介の声になった）
      const firstMeet = key === 'greeting' && !opts.event && !inMatch && !s.flags.introDone && !s.flags[`introHeard_${npc}`] && !s.flags[`voice_intro_${npc}`];
      if (firstMeet && playVoice(npc, 'introduction')) { s.flags[`voice_intro_${npc}`] = true; const c = voiceClip(npc, 'introduction'); if (c) text.textContent = lineText(c.text); }
      // その文の声が録ってあれば、それを鳴らす（2 回目のあいさつ・別れ際など。2026-12-03）
      else if (lineClip(npc, voiceSource(shown) ?? undefined, true)) { if (!playLineVoice(npc, voiceSource(shown) ?? undefined, undefined, { ...vo, any: true })) stopVoice(); }
      else if (hkOpen(key)) { /* 一言集のあいさつ・第一声（字幕もその一言にそろえる） */ }
      else {
        // 同じ日の 2 回目からのあいさつ（greetAgain）は録音が無いので、「どうした？」などの汎用の声（hello）を鳴らす
        //（2026-12-05 本人「リビングで話しかけても一言目のボイスが出ない」。2 回目以降は字幕だけだった）
        const again = key === 'greetAgain' && !opts.event;
        const cat = again ? 'hello' : categoryForLine(key, { hour: Math.floor(clockMinutes(s) / 60), heroStarted: !opts.event });
        // 返事の台詞は、文に合う声だけ（前は種類だけで選び、対案の台詞に「少し、考えさせてください」、お金を渡す台詞に「ありがとうございます」が鳴っていた。2026-12-24）
        if (key !== 'greeting' && !again) { if (!sayFit(shown, expr ?? EXPR[key], false)) stopVoice(); }
        else if (!playVoice(npc, cat, undefined, vo)) stopVoice();
        // 最初のあいさつは、字幕を鳴っている声の文にそろえる（字幕と声が別の文だった。2026-12-03）
        else if ((key === 'greeting' || again) && cat) { const c = voiceClip(npc, cat); if (c) text.textContent = lineText(c.text); }
      }
    };
    /**
     * 一言集（data/hitokoto.json、2026-12-11）：あいさつ・2 回目の第一声・警戒のあいさつを、時間帯と段（恋人・仲良し・ふつう・警戒）に合う短い声で。
     * 録ってあれば鳴らして字幕をその一言（英語の時はその訳）にそろえ、true。録っていなければ false（今までの汎用の声に戻る）
     */
    const hkOpen = (key: LineKey): boolean => {
      if (opts.event) return false;
      const keys = key === 'greeting' ? hkGreet(s, npc) : key === 'greetAgain' ? hkSlot(s, npc, 'open') : key === 'greetWary' ? ['greet_wary'] : key === 'exit' && !inMatch ? hkSlot(s, npc, 'bye') : null;
      const hk = keys ? playHitokoto(npc, keys, s.hero.gender, undefined, FORCE) : null;
      if (!hk) return false;
      text.textContent = lineText(hk);
      return true;
    };
    /**
     * 台詞ごとの声が録っていない入口・出口の一言の代わりに、一言集の同じ場面の声（時間帯と段に合う物）を鳴らし、字幕をその一言にそろえる。
     * 鳴らしたら true（2026-12-12 本人「話しかけてもたまに一言のボイスが鳴らない」：ユリアの仲良し段・朝のあいさつは録り直しで声が無く、無音だった）
     */
    const hkFallback = (keys: string[] | null, o: PlayOpts = FORCE): boolean => {
      if (!keys || opts.event) return false;
      const hk = playHitokoto(npc, keys, s.hero.gender, undefined, o);
      if (!hk) return false;
      text.textContent = lineText(hk);
      return true;
    };
    /** 仲良し段の言い方（npc/closegreet.ts）。台詞ごとの声があれば鳴らし、無ければ一言集の同じ場面の声（字幕もそれにそろえる） */
    const closeSay = (slot: CloseSlot): boolean => {
      const cl = closeLine(s, npc, slot);
      if (!cl) return false;
      setBust(portrait, npc, greetFace(npc));
      const nk = `againN:${s.day}:${npc}`;
      const nth = slot === 'again' ? Number(s.flags[nk] ?? 0) : 0;
      if (slot === 'again') s.flags[nk] = nth + 1;
      // 同じ 1 文ばかりにならないよう、一言集の仲良し・恋人の段と替わりばんこに（録っていない人は字幕だけ）
      if (!calling && !opts.event && varyGreet(s, npc, slot, nth)) {
        const ks = slot === 'again' ? hkSlot(s, npc, 'open') : hkGreet(s, npc);
        if (hkFallback(ks)) return true;
        const cands = hitokotoCandidates(npc, ks[0], s.hero.gender, false);
        if (cands.length) { text.textContent = lineText(cands[(s.day + nth) % cands.length].text); stopVoice(); return true; }
      }
      text.textContent = cl.text;
      if (calling || playLineVoice(npc, cl.src, undefined, slot === 'exit' ? ANY : FORCE)) return true;
      const keys = slot === 'morning' || slot === 'hello' ? hkGreet(s, npc) : slot === 'again' ? hkSlot(s, npc, 'open') : slot === 'exit' ? hkSlot(s, npc, 'bye') : null;
      if (!hkFallback(keys, slot === 'exit' ? ANY : FORCE)) stopVoice();
      return true;
    };
    /**
     * 台詞は 1 つの箱に 1 文だけ。続きの文は、押してから次の台詞として出す（2026-12-19 本人「2行出てるの嫌です。
     * 1文目を出して、タップしてから2文目をバッと一文で出すように。全セリフ」。前はあいさつの下に線を引いて 2 行目を重ねていた）。
     * 続きが残っている間はコマンドの並びを隠し（× は残す）、押すと次の文。別の台詞（raw・line）が出たら、残りは捨てる
     */
    type Beat = { text: string; stage: boolean; expr?: string };
    const beatQ: Beat[] = [];
    let beatGen = 0;
    let beatRun: Promise<void> | null = null;
    /** 「会話を終える」を押した後（別れ際の一言〜まとめの間）。コマンドの並びは戻さない */
    let leaving = false;
    /** 押すまで待つ（▼ の印）。声が続きの文に入った時は押さなくても進む（'voice'）。別の台詞に替わった・会話が閉じた時は false */
    const waitBeatTap = (gen: number) => new Promise<boolean | 'voice'>((res) => {
      const mark = h('span', { class: 'dlg-tapnext', 'aria-hidden': 'true' }, '▼');
      text.append(mark);
      const scr = text.closest('.dlg-screen') as HTMLElement | null;
      scr?.classList.add('tapwait');
      let iv = 0;
      let to = 0;
      const done = (ok: boolean | 'voice') => { mark.remove(); scr?.classList.remove('tapwait'); document.removeEventListener('pointerup', onUp, true); window.clearInterval(iv); window.clearTimeout(to); res(ok); };
      const onUp = (e: Event) => {
        const el = e.target as HTMLElement | null;
        if (!el || el.closest('button, .talk-x, .choose, .overlay:not(.dlg-screen)')) return;
        if (!el.closest('.dlg-screen')) return;
        Sound.se('page');
        done(true);
      };
      // 開いたその押し（会話を開いた指を離した時）で進まないように、少しおいてから受け付ける
      to = window.setTimeout(() => { if (!closed) document.addEventListener('pointerup', onUp, true); }, 250);
      iv = window.setInterval(() => { if (closed || gen !== beatGen) done(false); else if (beatQ.length && voiceReached(beatQ[0].text)) done('voice'); }, 120);
    });
    const showBeat = (b: Beat) => {
      const stage = b.stage || /^[（(]/.test(b.text.trim());
      text.replaceChildren(stage ? h('span', { class: 'dlg-stage' }, b.text) : b.text);
      if (b.expr) setBust(portrait, npc, b.expr);
    };
    const pumpBeats = (): Promise<void> => {
      if (beatRun) return beatRun;
      if (!beatQ.length) return Promise.resolve();
      menu.classList.add('beat-wait');
      const gen = beatGen;
      beatRun = (async () => {
        // 会話を開いた時の組み立て（呼びかけの文の差し込みなど）が済むまで待つ
        await Promise.resolve();
        while (beatQ.length && !closed && gen === beatGen) {
          const by = (text.textContent ?? '').trim() ? await waitBeatTap(gen) : 'voice';
          if (!by) break;
          if (closed || gen !== beatGen) break;
          // 押して次の文へ進めたら、前の文の声を止めて、その文の声から鳴らす（2026-12-22 本人「ボイスはそのまま喋る。違和感」）
          if (by === true) jumpVoiceTo(beatQ[0].text);
          showBeat(beatQ.shift()!);
        }
        // 別の台詞に替わっていたら、並びと残りの文は新しい台詞のもの。ここで触ると、新しい台詞の 2 文目が消え、
        // 別れ際の一言の下にコマンドの並びが戻っていた（2026-12-25 通し）
        if (gen !== beatGen) return;
        beatQ.length = 0;
        beatRun = null;
        if (!leaving) menu.classList.remove('beat-wait');
      })();
      return beatRun;
    };
    /** 残っている続きの文を捨てる（新しい台詞を出す時） */
    const dropBeats = () => {
      if (!beatQ.length && !beatRun) return;
      beatQ.length = 0;
      beatGen++;
      beatRun = null;
      if (!leaving) menu.classList.remove('beat-wait');
    };
    /** 1 つの文字列の中の改行ごとに、別の台詞に分ける */
    // 1 行に収まらない台詞は文の区切りで分け、押すたびに次の文へ（2026-12-19 本人「2行出てるの嫌です。全セリフ」）。
    // 台詞全体のかぎかっこは外す（ほかの台詞はかっこ無しなので、質問の返事などだけ「」付きで出ていた）
    const splitLines = (str: string) => str.split('\n').map((x) => unquote(x.trim())).filter(Boolean).flatMap((x) => (/^[（(]/.test(x) ? [x] : measureParts(x, text)));
    /**
     * あいさつの後に続ける一言（約束・インサイトの出来事・速報の応援など）：あいさつの声を止めず、押してから次の台詞として出す。
     * 前は字幕を差し替えて声も止めていたので、DAY1 の後などは話しかけても無音になっていた（2026-12-12）
     */
    const follow = (str: string, expr = 'normal') => addBeat(splitLines(str).map((x) => ({ text: x, stage: false, expr })));
    /** 最初の一言のあとに続く一言：押してから次の台詞として出す。地の文（括弧）は薄く斜めに出す（2026-12-10 本人「誰が言ってるの？」） */
    const addBeat = (beats: Beat[]): Promise<void> => {
      for (const b of beats) if (b.text.trim()) beatQ.push(b);
      // 会話を終えると押した後は、途中だった話題の続き（相手からの質問など）を始めない
      return pumpBeats().then(() => (leaving && !closed ? new Promise<void>(() => {}) : undefined));
    };
    /** その人の口から出る文の呼び方（さん・ちゃん・くん）をそろえる。お知らせの文（t の文）には使わない（npc/lineCtx.ts） */
    const own = (str: string): string => (getLang() === 'ja' ? fixCalls(npc, heroHonor(npc, str, sourceOf(str))) : str);
    /** かぎかっこの中に入れる文：中のかぎかっこは二重にする（「…『星が続く』。」） */
    const nested = (str: string): string => str.replace(/「/g, '『').replace(/」/g, '』');
    /** 台詞を出す。改行で区切った 2 文目からは、押してから次の台詞として出す */
    const raw = (str: string, expr = 'normal'): Promise<void> => {
      stopVoice();
      dropBeats();
      const [first = '', ...rest] = splitLines(str);
      text.textContent = first;
      setBust(portrait, npc, expr);
      return rest.length ? addBeat(rest.map((x) => ({ text: x, stage: false }))) : Promise.resolve();
    };
    /** 表情の違う台詞を続けて出す（個室の話題の答え。npc/topicPlay.ts） */
    const play = (said: Said[]): Promise<void> => {
      stopVoice();
      dropBeats();
      const bs = said.flatMap((x) => splitLines(own(x.text)).map((y) => ({ text: y, stage: false, expr: x.expr })));
      if (!bs.length) return Promise.resolve();
      showBeat(bs[0]);
      return bs.length > 1 ? addBeat(bs.slice(1)) : Promise.resolve();
    };
    /** いまの場所と、そこで使える話の範囲（生活棟・個室・奈落棟・競技ごと） */
    const whereLabel = () => {
      if (hall) return t('talk.where.hall');
      if (inMatch) return t(`talk.rule.${talkRule(inMatch.id).window}`);
      if (G.strategy) return t('talk.where.strategy');
      if (priv()) return t('talk.where.private');
      if (opts.pair) return t('talk.where.pairPrison');
      const area = ROOMS[s.actors.hero.pos.room]?.area;
      return t(area === 'prison' ? 'talk.where.prison' : area === 'living' ? 'talk.where.living' : 'talk.where.public');
    };
    const refreshInfo = () => {
      clear(info);
      const deals = activeDeals(s, 'hero', npc);
      const left = hall?.hooks.talkLeft?.();
      // 同じ種類の約束がいくつあっても、札は1つ（「協力の約束」が2つ並んでいた。12-25 通し）
      info.append(h('span', { class: 'tag where' }, whereLabel()), ...(left ? [h('span', { class: 'tag fact talk-left' }, left)] : []), friendMeter(s, npc, true), h('span', null, t('talk.myPieces')), pieces(hero.pieces), ...[...new Set(deals.map((d) => dealLabel(d.kind)))].map((x) => h('span', { class: 'tag fact' }, x)));
    };
    const close = () => {
      stopVoice();
      if (closed) return;
      closed = true;
      // 会話の中で相手から聞いた情報は、画面で読んだので既読にする（お知らせの未読を増やさない）
      for (const n of notices(s)) if (!noticesBefore.has(n.id) && n.from === npc && n.kind === 'info') n.read = true;
      clearInterval(timer);
      setVoiceTimely(null);
      holdForTalk(npc, false);
      if (bgmChanged && bgmBefore) Sound.bgm(bgmBefore, 1800);
      document.body.classList.remove('talking');
      closeLayer(layer);
      G.heroBusy = false;
      // 話し終えても、すぐには立ち去らない（同行中はすぐ付いてくる）
      A.busyUntil = s.simTime + (A.goal?.kind === 'follow' ? 300 : hall ? 1200 : 4000);
      A.talkCd.hero = s.simTime + CONFIG.npc.approachHeroCooldown;
      A.bubble = undefined;
      // 話し終えたら、次に誰かが話しかけてくるまで一息おく（core/approachChat.ts）
      noteTalkClosed(s);
      noteTalkedWith(npc, s.simTime);
      announceUnlocks(floats() ? npc : undefined);
      G.save();
      resolve();
    };

    /** 提案を評価させ、結果を反映する */
    /** 競技中か（競技の会場・休憩、ルール説明の後の作戦時間）。この間は個人間のメダルのやり取りをしない */
    const competing = () => !!inMatch || !!G.strategy;
    const negotiate = async (p: Proposal): Promise<boolean> => {
      let cur = p;
      let v = evaluate(s, cur);
      // 情報を売る・メダルを借りる時は、場面に合う台詞を使う（汎用の accept「任せてください！約束ですよ」は合わない。本人の指摘 2026-11-30）
      const sell = p.kind === 'info_sell' && p.from === 'hero';
      // 競技中（作戦時間を含む）は個人間のメダルのやり取り無し（本人の決定 2026-12-01）：メダルを求める対案は出さず、断りとして扱う
      if (!v.accept && v.counter && competing() && ((v.counter.payNow ?? cur.payNow) !== 0 || (v.counter.payOnSuccess ?? cur.payOnSuccess) !== 0)) {
        Sound.se('back');
        if (p.from === 'hero' && p.kind !== 'gift') noteNegotiation(s, 'refused');
        line('reject_price');
        return false;
      }
      // 値が付かない話（買い取り 0 枚）は対案ではなく断り。前は「条件を出してきた：」の後が空のまま出て、合意するとただで教えることになっていた（2026-12-24）
      if (!v.accept && v.counter && !v.counterText) v = { ...v, counter: undefined };
      if (!v.accept && v.counter) {
        line(sell ? 'info_counter' : 'counter', { x: v.counterText ?? '' });
        const next: Proposal = { ...cur, ...v.counter };
        const affordable = next.payNow <= hero.pieces;
        const ok = await choose(t('talk.counterTitle'), t('talk.counterText', { name: def.short, x: v.counterText ?? '' }), [
          { label: t('talk.counterAccept'), value: true, kind: 'primary', disabled: !affordable, hint: affordable ? undefined : t('talk.notEnough') },
          { label: t('talk.counterDecline'), value: false },
        ], { cancel: false, pauses: false });
        if (!ok) {
          // 対案を断った：提案は通らなかった（自分の成績の交渉の記録）
          if (p.from === 'hero' && p.kind !== 'gift') noteNegotiation(s, 'refused');
          line('exit');
          return false;
        }
        cur = next;
        v = evaluate(s, cur);
      }
      if (v.accept) {
        const d = commit(s, cur, witnesses(s, npc));
        if (d) {
          if (p.from === 'hero' && p.kind !== 'gift') noteNegotiation(s, cur === p ? 'accepted' : 'countered');
          noteDeal(s, d);
          if (cur.payNow !== 0) Sound.se('coins');
          else Sound.se('confirm');
          line(cur.kind === 'gift' ? 'gift_received' : sell ? (cur.payNow < 0 ? 'info_bought' : 'info_free') : cur.kind === 'loan' ? 'loan_ok' : 'accept');
          refreshInfo();
          return true;
        }
      }
      Sound.se('back');
      if (p.from === 'hero' && p.kind !== 'gift') noteNegotiation(s, 'refused');
      line(sell && (v.reason === 'counter' || v.reason === 'reject_price') ? 'info_pass' : v.reason === 'counter' ? 'reject_price' : v.reason);
      return false;
    };

    const proposeTreaty = async (kind: 'alliance' | 'nonaggression') => {
      secretBgm();
      if (allied(s, 'hero', npc, kind === 'alliance' ? ['alliance'] : ['alliance', 'nonaggression'])) return raw(t('talk.already'));
      const pay = competing() ? 0 : await askNumber(t(`talk.${kind}`), t('talk.payAsk', { name: def.short }), 0, hero.pieces, 0);
      if (pay === null) return;
      let until = s.day;
      if (kind === 'alliance') until = await choose(t('talk.alliance'), t('talk.untilAsk'), [{ label: t('talk.untilToday'), value: s.day }, { label: t('talk.untilTomorrow'), value: s.day + 1 }], { cancel: s.day, pauses: false });
      await negotiate({ kind, from: 'hero', to: npc, payNow: pay, payOnSuccess: 0, untilDay: until });
    };

    const buyInfo = async () => {
      secretBgm();
      const r = rel(s, npc, 'hero');
      if (r.hostility >= 50 || r.trust < 20) return line('trust_low');
      const list = Object.keys(A.knows).map((k) => s.infos[k]).filter((i): i is Info => !!i && i.source !== 'public' && !hero.knows[i.id] && i.value >= 1 && !i.about.includes(npc) && !i.about.includes('hero') && infoLive(s, i));
      if (!list.length) return line('noInfo');
      const priced = list.slice(0, 5).map((i) => ({ i, price: Math.max(0, Math.min(PROFILES[npc].basePrices.SELL_INFO, i.value) - (r.trust >= 70 ? 1 : 0) - (r.debt >= 40 ? 1 : 0)) }));
      line('info_offer', { x: String(priced[0].price) });
      const pick = await choose(t('talk.buyTitle'), t('talk.buyText'), [...priced.map((x) => ({ label: `${infoLabel(x.i)}（${x.price}${t('unit.piece')}）`, value: x, disabled: x.price > hero.pieces, hint: x.price > hero.pieces ? t('talk.notEnough') : undefined })), { label: t('common.cancel'), value: null }], { cancel: null, pauses: false });
      if (!pick) return;
      const d = commit(s, { kind: 'info_sell', from: npc, to: 'hero', payNow: -pick.price, payOnSuccess: 0, infoId: pick.i.id, untilDay: s.day });
      if (!d) return line('reject_price');
      if (pick.price) Sound.se('coins');
      const conf = A.knows[pick.i.id]?.conf ?? 0.5;
      raw(`${conf < 0.7 ? sellUnsure(npc, say(s, npc, 'info_uncertain', { name: me })) + '\n' : ''}「${nested(own(inOwnWords(s, npc, pick.i)))}」`, 'think');
      refreshInfo();
    };

    const sellInfo = async () => {
      secretBgm();
      const list = Object.keys(hero.knows).map((k) => s.infos[k]).filter((i): i is Info => !!i && i.source !== 'public' && !A.knows[i.id] && i.kind !== 'result' && !i.about.includes(npc) && !aboutHero(i) && infoLive(s, i));
      if (!list.length) return raw(t('talk.nothingToSell'));
      const pick = await choose(t('talk.sellTitle'), t('talk.sellText'), [...list.slice(0, 6).map((i) => ({ label: clipLine(i.text, 34), value: i })), { label: t('common.cancel'), value: null }], { cancel: null, pauses: false });
      if (!pick) return;
      const price = await askNumber(t('talk.sellTitle'), t('talk.priceAsk'), 0, 5, 1);
      if (price === null) return;
      // 「あなたにだけ」と約束して売る（少し高く売れる。ほかの人にも話したと分かると、問い詰められる。core/ripple.ts）
      const only = await choose<boolean | null>(t('talk.sellTitle'), t('rp.onlyAsk', { name: def.short }), [
        { label: t('rp.onlyNo'), value: false, kind: 'primary' },
        { label: t('rp.onlyYes'), value: true },
        { label: t('common.cancel'), value: null },
      ], { cancel: null, pauses: false });
      if (only === null) return;
      await negotiate({ kind: 'info_sell', from: 'hero', to: npc, payNow: -price, payOnSuccess: 0, infoId: pick.id, untilDay: s.day, only });
    };

    const othersLeft = () => aliveIds(s).some((x) => x !== 'hero' && x !== npc);
    const doAccuse = async () => {
      const targets = aliveIds(s).filter((x) => x !== 'hero' && x !== npc);
      const target = await choose<CharId | null>(t('talk.accuse'), t('talk.accuseAsk'), [...targets.map((x) => ({ label: nameOf(s, x), value: x as CharId | null })), { label: t('common.cancel'), value: null }], { cancel: null, pauses: false });
      if (!target) return;
      const evidence = Object.keys(hero.knows).map((k) => s.infos[k]).find((i) => i && i.kind === 'betrayal' && i.about[0] === target && (hero.knows[i.id]?.conf ?? 0) >= 0.9);
      // 真同盟の相手に、根拠のない噂（作り話になりうる話）は伝えられない
      if (!evidence && isTrueAlly(s, npc)) return raw(t('ta.noRumor'), 'normal');
      const v = evaluate(s, { kind: 'accuse', from: 'hero', to: npc, target, payNow: 0, payOnSuccess: 0, untilDay: s.day, infoId: evidence?.id });
      accuse(s, 'hero', npc, target, evidence ? evidence.text : `${nameOf(s, target)}は、約束を守るつもりがないらしい。`, !evidence, v.accept);
      line(v.accept ? 'accuseBelieve' : 'accuseDoubt');
    };

    const smalltalk = async () => {
      const key = `met_${s.day}_${['hero', npc].sort().join('_')}`;
      if (!s.flags[key]) {
        s.flags[key] = true;
        adjustRel(s, npc, 'hero', { like: 2, trust: 1 });
        adjustRel(s, 'hero', npc, { like: 2, trust: 1 });
      }
      // 友好度：その日はじめて話した分だけ（雑談を繰り返しても上がらない）
      addFriend(s, 'hero', npc, FRIEND.gain.talk, daily(s, 'talk'));
      // 話題（core/approachChat.ts）：相手から来る雑談と同じ話題の中から、1 日 1 人 1 つまで、相手が話を広げる（2026-12-05 本人「会話のボリュームを」）
      const tk = `chatTopic:${s.day}:${npc}`;
      const tp = !inMatch && !strat && !s.flags[tk] ? pickTopic(s, npc) : null;
      // 一人で過ごす人は、世間話を広げない（「一人でいたい」の後に、笑って競技の話や質問をしていた。12-25 の通し）
      if (alone) { hush(); return; }
      if (tp) {
        s.flags[tk] = true;
        // 話し終えたら、最後の文を枠に残す（前は関係のない世間話の一言が、話題の前と後に 2 回見えた。12-25 の通し）
        const last = await playChatTopic(npc, false, tp);
        if (closed) return;
        if (last) { dropBeats(); text.textContent = splitLines(last).at(-1) ?? last; }
      } else line('smalltalk');
      // 雑談の中身は、友好度と尊敬で少し変わる（打ち解けた一言・腕を認める一言。低い時は素っ気ない）。話題を話した時は足さない
      const fv = tp ? 50 : friendOf(s, npc), rv = tp ? 30 : respectOf(s, npc);
      const tone = fv >= 70 ? 'warm' : fv < 25 ? 'cool' : null;
      // 素っ気ない一言は、最初の一言が相手に問いかける形（？で終わる）だと温度が食い違うので出さない（2026-12-10）
      const base = text.textContent ?? '';
      const asks = /[?？]\s*$/.test(base.trim());
      const add: { text: string; stage: boolean }[] = [
        tone && !(tone === 'cool' && asks) ? { text: tn(`chat.${tone}`, npc), stage: tone === 'cool' } : null,
        // 尊敬が低い時の「脅威には見えない」は、言われても嫌なだけで話が広がらないので出さない（2026-12-15 本人）
        rv >= 60 ? { text: tn('chat.respect', npc), stage: false } : null,
      ].filter((x): x is { text: string; stage: boolean } => !!x && !!x.text);
      await addBeat(add);
      if (closed) return;
      // 近況（前日の結果）とパズルの話（DAY1 試作の交流時間）も、雑談の中で 1 度に話す（会話コマンドを減らす。本人の要望 2026-11-30）
      // パズルの話は、その人とその日はじめて雑談した時だけ（毎回同じ話が続いてくどい。本人の指摘 2026-11-30）
      const pk = `puzzleTalk:${s.day}:${npc}`;
      const puzzle = puzzleTime() && !s.flags[pk] ? testTalk(s, npc).slice(0, 2) : [];
      if (puzzle.length) s.flags[pk] = true;
      const extra = tp ? [] : [...newsLines(), ...puzzle];
      await addBeat(extra.map((x) => ({ text: x, stage: false })));
      if (closed) return;
      // 相手からの質問（DAY が進むほど増える。1 日 1 人 1 問）
      const q = !inMatch && !strat ? nextQuestion(s, npc) : null;
      if (q) {
        const pick = await choose<number | null>(t('chatq.title', { name: def.short }), `「${tn(`chatq.${q.id}.q`, npc)}」`, [
          ...q.answers.map((_, i) => ({ label: t(`chatq.${q.id}.a${i}`), value: i as number | null })),
          { label: t('chatq.skip'), value: null },
        ], { cancel: null, pauses: false });
        if (pick === null) { skipQuestion(s, npc, q.id); raw(tn('chatq.skipped', npc), 'normal'); }
        else {
          const r = answerQuestion(s, npc, q.id, pick);
          raw(tn(`chatq.r.${r}`, npc), r === 'good' ? 'smile' : r === 'bad' ? 'wary' : 'normal');
          refreshInfo();
        }
      }
      // 裏ゲームの手掛かり：相手が自分で調べて知っている書き込みを、雑談のついでに話す（誰でも、何度でも。関係の値は動かさない）
      const share = bgClueToTell(s, npc);
      if (share) {
        void addBeat([{ text: t('bg.tell', { text: s.infos[share]?.text ?? '' }), stage: false }]);
        learn(s, 'hero', share, npc, 1);
        if (syncClues(s).length) toast(t('bg.noted'), 'good');
      }
    };

    /** 個人的な話（私的な場所だけ）。既存の解放条件（日数と信頼）はそのまま */
    const personal = async () => {
      const st = personalState(s, npc);
      if (st.kind === 'ready') {
        s.seen.push(st.ev.id);
        observeAttitude(s, npc, 6);
        addFriend(s, 'hero', npc, FRIEND.gain.personal, `personal:${st.ev.id}`);
        raw(st.ev.lines.map((l, i) => storyText(st.ev.id, i, l.text)).join('\n'), 'think');
        return;
      }
      // 「まだ話す気がない（条件を満たしていない）」と「聞ける話を聞き終えた」を分けて伝える。条件の中身（信頼の値）は出さない
      raw(t(st.kind === 'done' ? 'talk.personalDone' : 'talk.personalNone', { name: def.short }));
    };

    /** 公の場で聞ける話：誰でも見て分かることだけ */
    const publicInfo = async () => {
      const alive = aliveIds(s);
      const rich = [...alive].sort((a, b) => s.actors[b].pieces - s.actors[a].pieces)[0];
      const last = s.history[s.history.length - 1];
      // 1 行目はその人の言葉、残りは誰でも知っている記録
      const n = s.actors[rich].pieces;
      const parts: string[] = [];
      if (last?.mainRanking?.length) parts.push(t('talk.pubRank', { day: last.day, name: shortName(s, last.mainRanking[0]) }));
      if (last?.eliminated?.length) parts.push(t('talk.pubOut', { day: last.day, name: shortName(s, last.eliminated[0]) }));
      raw([rich === npc ? tn('talk.pubRichMe', npc, { n }) : rich === 'hero' ? tn('talk.pubRichHero', npc, { name: me, n }) : tn('talk.pubRich', npc, { name: shortName(s, rich), n }), ...(parts.length ? [t('talk.pubHint', { list: parts.join('') })] : [])].join('\n'));
    };

    /** 他者の動向（私的な場所だけ）：相手が実際に知っていることだけを聞ける。
     * 人を選ぶ画面を開いたまま、続けて何人でも聞ける（答えは画面の上に出る）。「やめる」で話題の選択に戻る（2026-12-01 本人の依頼） */
    /** ついさっきまで、その人と話していたか（NPC どうしの会話の後の間が残っている・今日その 2 人を見た） */
    const justWith = (x: CharId) => (A.talkCd[x] ?? 0) > s.simTime || seenEvents(s).some((e) => e.day === s.day && isParty(e, npc) && isParty(e, x));
    const askAbout = async () => {
      const targets = aliveIds(s).filter((x) => x !== 'hero' && x !== npc);
      const asked = new Set<CharId>();
      let last: { who: CharId; text: string } | null = null;
      for (;;) {
        const body: HTMLElement | string = last
          ? h('div', null, h('div', { class: 'about-answer' }, h('b', null, nameOf(s, last.who)), h('div', null, last.text)), h('div', { class: 'about-next' }, t('talk.aboutNext')))
          : t('talk.aboutAsk');
        const target: CharId | null = await choose<CharId | null>(t('talk.about'), body, [...targets.map((x) => ({ label: asked.has(x) ? `${nameOf(s, x)}${t('topic.doneMark')}` : nameOf(s, x), value: x as CharId | null })), { label: t('common.cancel'), value: null }], { cancel: null, pauses: false });
        if (!target) return;
        asked.add(target);
        const ans = aboutTarget(s, npc, 'hero', target, rngOf(s));
        if (ans.kind === 'refuse') return line('trust_low');
        // 直前まで一緒にいた人のことを「何も知らない」とは言わない（2026-12-23 本人の指摘。その人の口調で答える）
        if (ans.kind === 'none') raw(tn(justWith(target) ? 'pt.about.just' : twinOf(npc) === target ? 'pt.about.twin' : 'pt.about.none', npc, { x: shortName(s, target) }), justWith(target) ? 'normal' : 'think');
        else if (ans.kind === 'secret') raw(tn('pt.about.secret', npc, { x: shortName(s, target) }), 'think');
        else {
          if (ans.kind === 'price') {
            const ok = await choose(t('talk.about'), t('talk.aboutPrice', { name: def.short, n: ans.price }), [{ label: t('talk.aboutPay', { n: ans.price }), value: true, kind: 'primary', disabled: hero.pieces < ans.price, hint: hero.pieces < ans.price ? t('talk.notEnough') : undefined }, { label: t('common.cancel'), value: false }], { cancel: false, pauses: false });
            if (!ok || !transfer(s, 'hero', npc, ans.price, '情報の代金')) { asked.delete(target); last = null; line('exit'); continue; }
            Sound.se('coins');
            refreshInfo();
          }
          for (const i of ans.infos) {
            absorb(s, 'hero', i.id, npc, Math.min(0.85, (A.knows[i.id]?.conf ?? 0.6) * 0.9));
            if (ans.kind === 'price') markTell(s, npc, 'hero', i.id, { paid: true });
          }
          // 「一緒にいた」ことを隠す嘘（core/lies.ts の denyAbout）は、手帳の文でなく、その人の口調で言う
          const said = ans.infos.map((i) => (i.tags.includes('denial') ? tn('lie.denySay', npc, { name: shortName(s, target) }) : `「${inOwnWords(s, npc, i)}」`)).join('\n');
          void raw(own(said), 'think');
          // 答えは人を選ぶ画面の上にまとめて出す（箱の台詞は 1 文ずつ）
          last = { who: target, text: said };
          continue;
        }
        last = { who: target, text: text.textContent ?? '' };
      }
    };

    const treatyMenu = async () => {
      const medal = medalIssued(s.day) && !s.today.mainRanking;
      // 今日の奈落マッチが 2 人 1 組で、相手も同じ試合に出る：「奈落マッチで組もう」の約束（メダルを添えられる。2026-12-11 本人）
      const pairIds = pairMatchPlayers(s);
      const pairTalk = !!pairIds?.includes('hero') && pairIds.includes(npc);
      const pairName = pairTalk ? plainMatchName(MATCHES[prisonOf(s, s.day) ?? '']?.name ?? '') : '';
      // 生活中は「次は協力しよう」という緩い約束まで。支払いや具体的な条件の付いた協力は、競技のルール説明の後（本人の決定 2026-11-28）
      const pick = await choose<'pledge' | 'askRescue' | 'offerRescue' | null>(t('talk.treaty'), `${pairTalk ? t('talk.pairNote', { match: pairName }) : t('talk.pledgeNote')}\n${t(priv() ? 'talk.treatyPrivate' : 'talk.treatyPublic')}`, [
        { label: t(pairTalk ? 'talk.pairPledge' : 'talk.pledge'), value: 'pledge', kind: 'primary' },
        ...(medal ? [{ label: t('talk.rescueAsk'), value: 'askRescue' as const, icon: fIc('cmd_medal_promise') }, { label: t('talk.rescueOffer'), value: 'offerRescue' as const, icon: fIc('cmd_medal_promise') }] : []),
        { label: t('common.cancel'), value: null },
      ], { cancel: null, pauses: false });
      if (pick === 'askRescue') {
        // 救いの鍵の約束（v11）。履行は強制されない
        const r = rel(s, npc, 'hero');
        if (promised(s, npc, 'hero')) raw(tn('talk.rescueAlready', npc), 'normal');
        else if (r.trust >= 35 || r.like >= 20 || allied(s, 'hero', npc)) { promiseRescue(s, npc, 'hero'); Sound.se('confirm'); raw(tn('talk.rescueYes', npc), 'normal'); }
        else raw(tn('talk.rescueNo', npc), 'normal');
      } else if (pick === 'offerRescue') {
        if (!promised(s, 'hero', npc)) { promiseRescue(s, 'hero', npc); adjustRel(s, npc, 'hero', { trust: 4, like: 3 }); Sound.se('confirm'); }
        raw(tn('talk.rescueThanks', npc), 'normal');
      } else if (pick === 'pledge' && pairTalk) {
        if (activeDeals(s, 'hero', npc).some((d) => d.kind === 'pledge' && d.note === PAIR_PLEDGE)) return raw(t('talk.already'));
        const pay = hero.pieces > 0 ? await askNumber(t('talk.pairPledge'), t('talk.pairPay', { name: def.short }), 0, Math.min(3, hero.pieces), 0) : 0;
        if (pay === null) return;
        if (await negotiate({ kind: 'pledge', from: 'hero', to: npc, payNow: pay, payOnSuccess: 0, untilDay: s.day })) raw(pairLine(s, s.day, npc, 'yes'), 'normal');
      } else if (pick === 'pledge') {
        if (pledged(s, 'hero', npc)) return raw(t('talk.already'));
        // DAY1 の交流時間：声のかかっている人ほど慎重（旧「パズルの話」の誘いをここへ移した）
        if (puzzleTime() && popularity(s, npc) >= 3 && rel(s, npc, 'hero').trust < 60) { refusedBy('pledge'); return raw(gateLine(npc, 'test_busy'), 'think'); }
        if (await negotiate({ kind: 'pledge', from: 'hero', to: npc, payNow: 0, payOnSuccess: 0, untilDay: Math.min(s.day + 2, FINAL_DAY) })) line('pledge_ok');
        else refusedBy('pledge');
      }
    };

    /** DAY1 試作の交流時間（アセンブルパズルの後、本戦の前）：パズルの成績の話を雑談に混ぜる */
    const puzzleTime = () => isProto(s) && s.day === 1 && !!s.tiePriority && !s.today.mainRanking;

    // ---- 生活中の会話（第一フェーズ集中開発指示 08〜12 章） ----
    /** 2 人で話している（自室に 2 人きり、または「2人で話す」で着いた奈落棟の一角） */
    const pairMode = () => !inMatch && !strat && (!!opts.pair || priv());
    const topicKey = (k: string) => `topic:${s.day}:${npc}:${k}`;
    /** 同じ話題で関係が動くのは 1 日 1 回だけ（繰り返して好感度を稼げないようにする） */
    const onceToday = (k: string) => {
      if (s.flags[topicKey(k)]) return false;
      s.flags[topicKey(k)] = true;
      return true;
    };
    const lastDay = () => s.history[s.history.length - 1];
    /** 相手の前日の様子（公開の結果だけ）：奈落マッチに出た・順位が下の方だった */
    const hadBadDay = () => {
      const d = lastDay();
      if (!d) return false;
      const rank = d.mainRanking?.indexOf(npc) ?? -1;
      return (d.prisonRanking ?? []).includes(npc) || (rank >= 0 && rank >= (d.mainRanking!.length * 2) / 3);
    };
    /** 謝る理由がある：主人公が相手を裏切ったことを相手が知っている、相手への借りが延滞、相手が強く敵意を持っている */
    const apologyCause = (): string | null => {
      const betrayed = Object.keys(A.knows).map((k) => s.infos[k]).find((i) => i && i.kind === 'betrayal' && i.about[0] === 'hero' && i.about[1] === npc);
      if (betrayed) return `b:${betrayed.id}`;
      if (s.flags[`gatePromise:${npc}`] === 'broke' || s.flags[`gatePromise:${npc}`] === 'paidBroke') return 'gate';
      if (s.flags[`heistPromise:${npc}`] === 'broke' || s.flags[`heistPromise:${npc}`] === 'paidBroke') return 'heist';
      if (hasOverdueWith(s, 'hero', npc)) return 'overdue';
      // トイレ・シャワーのハプニング（core/life.ts）
      if (mishapPending(s, npc)) return `mishap:${lifeOf(s).mishaps[npc]?.day ?? s.day}`;
      if (rel(s, npc, 'hero').hostility >= 25) return 'cold';
      return null;
    };

    /** 近況：前日の公開の結果だけ（雑談の中で話す。関係は雑談の側で動く） */
    const newsLines = (): string[] => {
      const d = lastDay();
      if (!d) return [];
      const rank = d.mainRanking?.indexOf(npc) ?? -1;
      const parts: string[] = [];
      if (rank === 0) parts.push(tn('topic.newsTop', npc));
      else if ((d.prisonRanking ?? []).includes(npc)) parts.push(tn('topic.newsPrison', npc));
      else if (rank >= 0) parts.push(tn('topic.newsMid', npc, { n: rank + 1 }));
      if (d.eliminated?.length) parts.push(tn('topic.newsOut', npc, { name: d.eliminated.map((x) => shortName(s, x)).join(t('eng.listSep')) }));
      return parts;
    };

    const encourage = async () => {
      if (!onceToday('cheer')) return raw(tn('topic.again', npc), 'normal');
      const r = rel(s, npc, 'hero');
      // 素直に受け取るかは、相手との仲と性格しだい（自立心の強い人は慰めを嫌う）
      const warm = r.like + r.trust / 2 - r.wary / 2 - (def.personality.independence - 50) / 2 >= 25;
      if (warm) { adjustRel(s, npc, 'hero', { like: 3, trust: 1 }); observeAttitude(s, npc, 4); addFriend(s, 'hero', npc, FRIEND.gain.cheer, daily(s, 'cheer')); raw(tn('topic.cheerOk', npc), 'smile'); }
      else { observeAttitude(s, npc, -1); raw(tn('topic.cheerCold', npc), 'wary'); }
    };

    const apologize = async () => {
      const cause = apologyCause();
      if (!cause) return raw(t('topic.noNeed'), 'normal');
      const k = `sorry:${npc}:${cause}`;
      // 同じ件で謝れるのは 1 回だけ（何度謝っても関係は戻らない）
      if (s.flags[k]) return raw(tn('topic.sorryAgain', npc), 'wary');
      s.flags[k] = true;
      if (cause.startsWith('mishap:')) {
        const r = sorryMishap(s, npc);
        observeAttitude(s, npc, 1);
        return raw(r.text, r.expr);
      }
      const r = rel(s, npc, 'hero');
      const forgive = def.personality.morality / 100 * 30 + r.like / 2 - r.hostility / 2 >= 10;
      if (forgive) { adjustRel(s, npc, 'hero', { hostility: -8, trust: 2 }); observeAttitude(s, npc, 3); addFriend(s, 'hero', npc, FRIEND.gain.sorry, `sorry:${cause}`); raw(tn('topic.sorryOk', npc), 'think'); }
      else { adjustRel(s, npc, 'hero', { hostility: -3 }); observeAttitude(s, npc, -1); raw(tn('topic.sorryCold', npc), 'wary'); }
    };

    const rumor = async () => {
      const pick = await choose<string | null>(t('topic.rumor'), t('talk.infoPublicText'), [
        { label: t('talk.pubAsk'), value: 'pub', icon: fIc('cmd_ask_info') }, ...(othersLeft() ? [{ label: t('topic.tellRumor'), value: 'accuse', icon: fIc('cmd_rumor') }] : []),
        { label: t('common.cancel'), value: null },
      ], { cancel: null, pauses: false });
      if (pick === 'pub') await publicInfo();
      else if (pick === 'accuse') await doAccuse();
    };

    /** 応援の話（ui/cheer.ts）から台詞と関係の欄を書き換える */
    const cheerApi = { raw, refresh: () => refreshInfo(), closed: () => closed };
    /** 話をする：いまの状況に合う話題だけを並べる。話した話題には「話した」と付く */
    const topicMenu = async () => {
      const done = (k: string, label: string) => (s.flags[topicKey(k)] ? `${label}${t('topic.doneMark')}` : label);
      const met = `met_${s.day}_${['hero', npc].sort().join('_')}`;
      const cause = apologyCause();
      // 誘いを断った人への口利き（同盟の仲間・真同盟・恋人だけ。app/mediate.ts）
      const med = !inMatch && !strat ? medCommand(npc) : null;
      const opts2: { label: string; value: string | null; icon?: HTMLElement; disabled?: boolean; hint?: string }[] = [
        { label: s.flags[met] ? `${t('topic.chat')}${t('topic.doneMark')}` : t('topic.chat'), value: 'chat', icon: topicIc('topic_smalltalk') },
        ...(hadBadDay() ? [{ label: done('cheer', t('topic.cheer')), value: 'cheer', icon: topicIc('topic_cheer') }] : []),
        ...(cause && !s.flags[`sorry:${npc}:${cause}`] ? [{ label: t('topic.sorry'), value: 'sorry', icon: topicIc('topic_apology') }] : []),
        // 決勝の前夜・奈落マッチで1対1の相手：次に組める競技がもう無い（core/state.ts の noTeam）
        ...(noTeam(s, 'hero', npc) ? [] : [{ label: t('topic.coop'), value: 'coop', icon: topicIc('topic_cooperation') }]),
        ...(med ? [{ label: t('med.cmd'), value: 'mediate', icon: topicIc('topic_cooperation'), disabled: !!med.why, hint: med.why }] : []),
        { label: t('topic.rumor'), value: 'rumor', icon: topicIc('topic_rumor') },
        // リビングで、まだ食事をしていない時：この人を食事に誘う（配膳台から誘うのと同じ。2026-11-30）
        ...(!inMatch && !G.strategy && mealOpen() ? [{ label: t('mealp.talk'), value: 'meal', icon: mealIc() }] : []),
        // 奈落マッチの速報中のリビング：誰を応援しているかの話（ui/cheer.ts）
        ...(!inMatch && !G.strategy && cheerTopicOpen(npc) ? [{ label: t('bcc.topic'), value: 'bcc', icon: topicIc('topic_smalltalk') }] : []),
        // 冷蔵庫から持ってきた品を渡す（1 人に 1 日 1 回。core/life.ts）
        ...(!inMatch && !G.strategy && canGift(s, npc) ? [{ label: giftLabel(), value: 'gift' }] : []),
        { label: t('common.cancel'), value: null },
      ];
      const pick = await choose<string | null>(t('topic.title'), t('topic.text'), opts2, { cancel: null, pauses: false });
      if (pick === 'gift') await giftFlow();
      else if (pick === 'chat') await smalltalk();
      else if (pick === 'cheer') await encourage();
      else if (pick === 'sorry') await apologize();
      else if (pick === 'coop') await treatyMenu();
      else if (pick === 'mediate') await mediate();
      else if (pick === 'rumor') await rumor();
      else if (pick === 'bcc') await cheerTopic(npc, cheerApi);
      else if (pick === 'meal') await mealFlow();
    };
    /** 差し入れを渡す（1 人に 1 日 1 回。渡した後は、その日は話しやすくなる。苦手な物の時はならない） */
    const giftFlow = async () => {
      const r = await giftMenu(npc);
      if (!r) return;
      if (r.taste !== 'dislike') loosen(s, npc);
      void raw(own(r.text), r.expr);
    };
    const mealFlow = async () => {
      if (!acceptsMeal(s, npc)) { observeAttitude(s, npc, -1); return raw(tn('mealp.talkNo', npc), 'normal'); }
      Sound.se('confirm');
      close();
      await eatMeal([npc], true);
    };
    const mealOpen = () => canHaveMeal(s) && mealState(s, npc) === 'ok';

    /** 2人で話す：承諾されたら同行して、自室（生活棟）か話せる一角（奈落棟）へ歩く */
    const pairInvite = async () => {
      if (A.goal?.kind === 'follow' && A.goal.target === 'hero') {
        if (pairWith(npc)) endPair('cancel');
        else dismissGuest(s, npc);
        return raw(t('talk.followEnd', { name: def.short }));
      }
      const r = beginPair(npc);
      if (!r.ok) {
        observeAttitude(s, npc, r.reason === 'distrust' ? -4 : 0);
        return raw(t(r.reason === 'noPlace' ? 'pair.noPlace' : `talk.invite.${r.reason}`), r.reason === 'distrust' ? 'wary' : 'normal');
      }
      observeAttitude(s, npc, 3);
      raw(t(r.area === 'living' ? 'pair.okLiving' : 'pair.okPrison', { name: def.short }), 'normal');
      // 会話の画面を閉じて歩き出す（着いたら 2 人用の会話が開く）
      setTimeout(() => close(), 900);
    };

    /** メダルを渡す（自分の顔 → 枚数 → 相手の顔）。相手が受け取ってから動かす */
    const giveFlow = async () => {
      if (hero.pieces < 1) return raw(t('talk.noPieces'));
      const r = await pieceDialog({ title: t('talk.gift'), from: 'hero', to: npc, min: 1, max: hero.pieces, init: 1, note: t('pf.giftNote'), okLabel: t('pf.giveOk') });
      if (!r) return;
      const before = { from: hero.pieces, to: A.pieces };
      if (await negotiate({ kind: 'gift', from: 'hero', to: npc, payNow: r.n, payOnSuccess: 0, untilDay: s.day })) pieceFly('hero', npc, r.n, before);
    };

    /** メダルを借りる（相手の顔 → 枚数 → 自分の顔）。返済期限を選ぶ。相手が承諾してから受け取る */
    const borrowFlow = async () => {
      const owed = heroLoans(s, npc)[0];
      if (owed) return repayFlow(owed);
      if (hasOverdueWith(s, 'hero', npc)) return line('trust_low');
      const max = Math.min(BONDS.loanMax, A.pieces);
      if (max < 1) return raw(t('pf.theyHaveNone', { name: def.short }));
      const r = await pieceDialog({ title: t('talk.loan'), from: npc, to: 'hero', min: 1, max, init: 1, dueDays: BONDS.loanDueDays.filter((d) => s.day + d <= FINAL_DAY), note: t('pf.loanNote'), okLabel: t('pf.askOk') });
      if (!r || r.dueDay === undefined) return;
      const before = { from: A.pieces, to: hero.pieces };
      if (await negotiate({ kind: 'loan', from: 'hero', to: npc, payNow: -r.n, payOnSuccess: r.n, untilDay: r.dueDay })) pieceFly(npc, 'hero', r.n, before);
    };

    const repayFlow = async (d: Deal) => {
      const late = d.status === 'overdue';
      const ok = await choose(t('talk.repayTitle'), `${t('talk.repayText', { n: d.payOnSuccess })}\n${t(late ? 'pf.overdue' : 'pf.dueLine', { due: dueText(d.untilDay) })}`, [
        { label: t('talk.repayYes'), value: true, kind: 'primary', disabled: hero.pieces < d.payOnSuccess, hint: hero.pieces < d.payOnSuccess ? t('talk.notEnough') : undefined },
        { label: t('common.cancel'), value: false },
      ], { cancel: false, pauses: false });
      if (!ok) return;
      const before = { from: hero.pieces, to: A.pieces };
      if (!repayLoan(s, d)) return raw(t('talk.notEnough'));
      pieceFly('hero', npc, d.payOnSuccess, before);
      line(late ? 'repay_late' : 'promise_fulfilled');
      refreshInfo();
    };

    /** 約束を確かめる：この相手との貸し借り・約束・依頼（期限と状況） */
    const promiseCheck = async () => {
      const ds = s.deals.filter((d) => ((d.from === 'hero' && d.to === npc) || (d.from === npc && d.to === 'hero')) && ((d.status === 'active' && d.untilDay >= s.day) || d.status === 'overdue'));
      const reqs = requests(s).filter((q) => q.client === 'hero' && q.agent === npc && q.status === 'pending');
      const lines = [
        ...ds.map((d) => `${describeDeal(s, d)}${d.kind === 'loan' ? `（${d.status === 'overdue' ? t('pf.overdueTag') : dueText(d.untilDay)}）` : ''}`),
        ...reqs.map((q) => t('req.pendingLine', { name: def.short, target: shortName(s, q.target), what: requestLabel(q.kind) })),
        promised(s, 'hero', npc) ? t('strat.rescueMine') : '', promised(s, npc, 'hero') ? t('strat.rescueTheirs') : '',
      ].filter(Boolean);
      const owed = heroLoans(s, npc)[0];
      const pick = await choose<string | null>(t('strat.cmdPromise'), lines.length ? lines.join('\n') : t('strat.noPromise'), [
        ...(owed ? [{ label: t('talk.repayTitle'), value: 'repay', kind: 'primary' as const }] : []),
        { label: t('common.close'), value: null },
      ], { cancel: null, pauses: false });
      if (pick === 'repay' && owed) await repayFlow(owed);
    };
    const hasPromises = () => s.deals.some((d) => ((d.from === 'hero' && d.to === npc) || (d.from === npc && d.to === 'hero')) && ((d.status === 'active' && d.untilDay >= s.day) || d.status === 'overdue')) || promised(s, 'hero', npc) || promised(s, npc, 'hero') || requests(s).some((q) => q.client === 'hero' && q.agent === npc && q.status === 'pending');

    /** 少し分けてくれない？（2026-12-06 本人案。くれても友好度は動かない。1 人 1 日 1 回、頼みすぎると好感が下がる） */
    const shareFlow = async () => {
      const L = shareLines(npc);
      const fill = (x: string, n = 0) => fillNames(lineText(x)).replace(/\{n\}/g, String(n)).replace(/\{you\}/g, shortName(s, 'hero'));
      const before = { from: A.pieces, to: hero.pieces };
      const r = askShare(s, npc);
      if (r.kind === 'again' || !L) { const [x, e] = shareAgainLine(); raw(fill(x), e); return; }
      const [x, e] = r.kind === 'yes' ? L.yes : r.kind === 'poor' ? L.poor : L.no;
      raw(fill(x, r.kind === 'yes' ? r.n : 0), e);
      if (r.kind === 'yes') pieceFly(npc, 'hero', r.n, before);
      if (r.pestered) toast(sharePesterText(), 'info', 3200);
      refreshInfo();
      G.save();
    };

    /** メダルのやりとり：渡す・分けてもらう・借りる（返す） */
    const pieceItems = (): (PairItem & { primary?: boolean })[] => {
      const owed = heroLoans(s, npc)[0];
      const canLend = friendOf(s, npc) >= FRIEND.unlock.pieces;
      // 返す日が残っていない日（決勝の日）は、借りられない
      const canOwe = BONDS.loanDueDays.some((d) => s.day + d <= FINAL_DAY);
      return [
        ...(owed ? [{ id: 'repay', label: t('talk.repayTitle'), ic: 'cmd_return_piece', primary: true, run: () => repayFlow(owed) }] : []),
        ...(canLend ? [{ id: 'give', label: t('talk.gift'), ic: 'cmd_give_piece', why: 'piece', run: giveFlow }] : []),
        ...(canLend && shareLines(npc) ? [{ id: 'share', label: t('share.ask'), ic: 'cmd_borrow_piece', run: shareFlow }] : []),
        ...(canLend && canOwe && !owed ? [{ id: 'borrow', label: t('talk.loan'), ic: 'cmd_borrow_piece', run: borrowFlow }] : []),
      ];
    };
    /** 人目のある場所では、1 つの窓にまとめる */
    const piecesMenu = async () => {
      const items = pieceItems();
      const pick = await choose<number>(t('fr.cmdPieces'), t('fr.piecesText', { name: def.short }), [
        ...items.map((x, i) => ({ label: x.label, value: i, kind: x.primary ? 'primary' as const : undefined, icon: fIc(x.ic ?? '') })),
        { label: t('common.cancel'), value: -1 },
      ], { cancel: -1, pauses: false });
      if (pick >= 0) await items[pick].run();
    };

    /** 同盟の相談：同盟について・情報を聞く・（友好度 70 から）計略を相談する を 1 つにまとめる */
    const consultMenu = async () => {
      const deep = friendOf(s, npc) >= FRIEND.unlock.consult;
      const pick = await choose<'about' | 'info' | 'scheme' | null>(t('fr.cmdConsult'), t(deep ? 'fr.consultText' : 'fr.consultTextLow', { name: def.short }), [
        { label: t('ally.info'), value: 'info', kind: 'primary', icon: day12('cmd_consult_info', 'ch-ic') ?? undefined },
        ...(deep ? [{ label: t('ally.scheme'), value: 'scheme' as const, icon: day12('cmd_consult_scheme', 'ch-ic') ?? undefined }] : []),
        { label: t('ally.about'), value: 'about', icon: day12('cmd_consult_about', 'ch-ic') ?? undefined },
        { label: t('common.cancel'), value: null },
      ], { cancel: null, pauses: false });
      if (pick === 'info') await allyInfo();
      else if (pick === 'scheme') await schemeMenu();
      else if (pick === 'about') await allianceAbout();
    };

    /** 真同盟を結ぶ：中身を 2 人で確かめてから結ぶ（友好度 100 になっただけでは結ばない） */
    const trueAllyOffer = async () => {
      secretBgm();
      // 恋人になれる人（異性・色恋 1 以上・既婚でない）には、真同盟か恋人かを先に選ぶ（core/lover.ts）
      if (canAskLover(s, npc)) {
        const which = await choose<'ally' | 'lover' | null>(t('lv.pickTitle'), t('lv.pickText', { name: def.short, n: friendOf(s, npc) }), [
          { label: t('lv.pickAlly'), value: 'ally', kind: 'primary' },
          { label: t('lv.pickLover'), value: 'lover' },
          { label: t('common.cancel'), value: null },
        ], { cancel: null, pauses: false });
        if (!which) return;
        if (which === 'lover') { await loverOffer(); return; }
      }
      const ok = await choose(t('ta.title'), h('div', { class: 'col', style: 'gap:8px' }, peopleRow([{ id: 'hero', state: 'self', label: t('ally.st.proposer') }, { id: npc, state: 'pending', label: t('ally.st.pending') }], 'alliance'), h('div', { class: 'ta-terms' }, t('ta.terms'))), [
        { label: t('ta.ok'), value: true, kind: 'primary' }, { label: t('common.cancel'), value: false },
      ], { cancel: false, pauses: false });
      if (!ok || !formTrueAlliance(s, npc)) return;
      Sound.se('confirm');
      observeAttitude(s, npc, 6);
      raw(tn('ta.yes', npc), 'smile');
      peopleFx(t('ta.formed'), [{ id: 'hero', state: 'self' }, { id: npc, state: 'success' }], 'alliance');
      log(s, t('ta.log', { name: def.name }), 'deal');
      refreshInfo();
    };

    /** 恋人になってほしいと切り出す（悩み → 答え → 返事。app/lover.ts） */
    const loverOffer = async () => {
      secretBgm();
      // 場面の間は会話の画面を隠す（アップ絵が 2 枚並ばないように）
      el.style.visibility = 'hidden';
      try {
        // 場面の前の一言が残っていると、告白が無かったように見える。場面の最後の一言に替える
        const last = await askLover(npc);
        if (closed) return;
        if (last) raw(own(last.text), last.e);
        refreshInfo();
      } finally { el.style.visibility = ''; }
    };

    /** 組む誘いを断られた：同盟の仲間・真同盟・恋人に仲介を頼めるようになる（core/mediate.ts、2026-12-28 本人）。頼める人がいれば 1 日 1 回だけ知らせる */
    const refusedBy = (kind: 'ally' | 'pledge') => {
      const can = noteRefused(s, npc, kind).slice(0, 3);
      if (!can.length || s.flags[`medHint:${s.day}`]) return;
      s.flags[`medHint:${s.day}`] = true;
      toast(t('med.hint', { names: can.map((x) => shortName(s, x)).join(t('eng.listSep')), x: def.short }), 'info', 4200);
    };
    const mediate = () => askMediate(npc, { play, next: hallApi.next, closed: () => closed, close: () => close() });

    /** 同盟を提案する（生活中の同盟。結んでも協力や約束の履行は強制されない） */
    const allianceOffer = async () => {
      secretBgm();
      // 顔の並び：自分（提案者）—相手（返事待ち）。相手がすでに同盟にいれば、その仲間も並べる
      const others = (allianceOf(s, npc)?.members ?? []).filter((m) => m !== npc && m !== 'hero');
      const slots = (st: SlotState): PersonSlot[] => [{ id: 'hero', state: 'self', label: t('ally.st.proposer') }, ...[npc as CharId, ...others].map((m) => ({ id: m, state: st, label: t(`ally.st.${st}`) }))];
      const ok = await choose(t('ally.proposeTitle'), h('div', { class: 'col', style: 'gap:8px' }, peopleRow(slots('pending'), 'alliance'), h('div', null, t('ally.proposeText', { name: def.short }))), [
        { label: t('ally.proposeOk'), value: true, kind: 'primary' }, { label: t('common.cancel'), value: false },
      ], { cancel: false, pauses: false });
      if (!ok) return;
      const v = allianceVerdict(s, 'hero', npc);
      let paid = 0;
      if (!v.accept) {
        peopleFx(t('ally.refusedFx'), slots('failed'), 'alliance');
        observeAttitude(s, npc, v.reason === 'hostile' ? -4 : -1);
        raw(tn(`ally.no.${v.reason}`, npc), v.reason === 'hostile' ? 'wary' : 'think');
        refusedBy('ally');
        // 断られた時だけ、メダルを添えてもう一度頼める（1 人 1 日 1 回。受けてもらえた時だけ渡す。core/allianceArc.ts）
        const key = `sweeten:${s.day}:${npc}`;
        if (v.reason === 'hostile' || otherAlliance(s, npc) || s.flags[key] || hero.pieces <= 0) return;
        const again = await choose(t('arc.sweetenTitle'), t('arc.sweetenText', { name: def.short, have: hero.pieces }), [
          { label: t('arc.sweeten'), value: true, kind: 'primary' }, { label: t('common.cancel'), value: false },
        ], { cancel: false, pauses: false });
        if (!again) return;
        const pay = await askNumber(t('arc.sweetenTitle'), t('arc.sweetenText', { name: def.short, have: hero.pieces }), 1, Math.min(ARC.inviteMax, hero.pieces), Math.min(3, hero.pieces));
        if (pay === null) return;
        s.flags[key] = true;
        if (!allianceVerdict(s, 'hero', npc, pay * invitePieceValue(npc)).accept) {
          peopleFx(t('ally.refusedFx'), slots('failed'), 'alliance');
          return raw(t('arc.sweetenNo', { name: def.short }), 'think');
        }
        transfer(s, 'hero', npc, pay, '同盟の礼');
        Sound.se('coins');
        paid = pay;
      }
      const a = joinAlliance(s, 'hero', npc);
      if (paid) toast(t('arc.sweetenDone', { name: def.short, n: paid }), 'info', 2600);
      Sound.se('confirm');
      observeAttitude(s, npc, 6);
      raw(tn('ally.yes', npc), 'smile');
      allianceFx(a.members);
      refreshInfo();
    };

    /** 主人公が知っている、相手の今の同盟（手帳の同盟の図と同じ。知らない同盟は出さない） */
    const knownOtherAlliance = () => knownAlliances(s).find((g) => g.sure && !g.mine && g.members.includes(npc) && !twinPair(g.members));
    /** 引き抜きを持ちかける：相手が別の同盟にいると知っている時だけ。メダルを上乗せできる（本人の要望 2026-11-30） */
    const poachOffer = async () => {
      const g = knownOtherAlliance();
      if (!g) return allianceOffer();
      const mates = g.members.filter((m) => m !== npc);
      const pay = await askNumber(t('ally.poachTitle'), t('ally.poachText', { name: def.short, names: mates.map((m) => shortName(s, m)).join(t('eng.listSep')) }), 0, Math.min(BONDS.poachMax, hero.pieces), 0);
      if (pay === null) return;
      const slots = (st: SlotState): PersonSlot[] => [{ id: 'hero', state: 'self', label: t('ally.st.proposer') }, { id: npc, state: st, label: t(`ally.st.${st}`) }];
      const v = poachVerdict(s, npc, pay);
      if (!v.accept) {
        peopleFx(t('ally.poachFail'), slots('failed'), 'alliance');
        observeAttitude(s, npc, v.reason === 'hostile' ? -4 : -1);
        adjustRel(s, npc, 'hero', { wary: 3 });
        refusedBy('ally');
        return raw(tn(`ally.poachNo.${v.reason}`, npc), v.reason === 'never' || v.reason === 'hostile' ? 'wary' : 'think');
      }
      const a = poachToHero(s, npc, pay);
      Sound.se('confirm');
      if (pay) Sound.se('coins');
      observeAttitude(s, npc, 4);
      raw(tn('ally.poachYes', npc), 'smile');
      allianceFx(a.members);
      refreshInfo();
    };

    /** 同盟について：顔ぶれ・結んだ日。抜けることもできる */
    const allianceAbout = async () => {
      const a = allianceOf(s, 'hero');
      if (!a) return;
      const text = `${t('ally.members', { names: a.members.map((m) => (m === 'hero' ? me : shortName(s, m))).join(t('eng.listSep')) })}\n${t('ally.since', { day: a.day })}\n${t('ally.notForced')}`;
      const pick = await choose<string | null>(t('ally.about'), text, [
        { label: t('ally.leave'), value: 'leave', kind: 'danger' }, { label: t('common.close'), value: null },
      ], { cancel: null, pauses: false });
      if (pick !== 'leave') return;
      if (!(await confirmDialog(t('ally.leaveTitle'), t('ally.leaveText'), { danger: true, pauses: false }))) return;
      leaveAlliance(s, 'hero', 'leave');
      line('refuse');
      refreshInfo();
    };

    /** 情報を聞く（同盟の仲間）：相手が実際に知っていることを、確かさの目安つきで聞く */
    const allyInfo = async () => {
      // 主人公が当事者の話（「クロエが主人公の個室に入っていった」など）は、本人に教える話ではない。代わりに「何してたの？」と聞いてくる（2026-12-05 本人）
      if (heroSighting(s, npc)) {
        const pk = pickTopic(s, npc);
        if (pk?.topic.kind === 'probe') { await playChatTopic(npc, false, pk); return; }
      }
      const known = Object.keys(A.knows).map((k) => s.infos[k]).filter((i): i is Info => !!i && i.source !== 'public' && !hero.knows[i.id] && !i.about.includes(npc) && !aboutHero(i) && i.kind !== 'profile' && i.kind !== 'result' && !(i.tags ?? []).includes('life'));
      if (!known.length) return raw(t('ally.infoNone', { name: def.short }));
      const share = known.sort((x, y) => (A.knows[y.id]?.conf ?? 0) - (A.knows[x.id]?.conf ?? 0)).slice(0, shareCount(s, npc));
      const out = share.map((i) => {
        const conf = Math.min(0.9, (A.knows[i.id]?.conf ?? 0.6) * 0.95);
        absorb(s, 'hero', i.id, npc, conf);
        return `「${inOwnWords(s, npc, i)}」（${t(conf >= 0.8 ? 'ally.sure' : conf >= 0.55 ? 'ally.maybe' : 'ally.rumor')}）`;
      });
      raw(out.join('\n'), 'think');
    };

    /** 計略を相談する：紹介（口添え）・勧誘を頼む。頼む前に 相手・目的・必要なメダル・期限 を見せる */
    const schemeMenu = async () => {
      secretBgm();
      const kind = await choose<RequestKind | null>(t('req.title'), t('req.text'), [
        { label: t('req.intro'), value: 'intro', icon: reqIc('intro') }, { label: t('req.recruit'), value: 'recruit', icon: reqIc('recruit') }, { label: t('common.cancel'), value: null },
      ], { cancel: null, pauses: false });
      if (!kind) return;
      const targets = aliveIds(s).filter((x) => x !== 'hero' && x !== npc && !(kind === 'recruit' && (sameAlliance(s, 'hero', x) || mediatedToday(s, x))));
      const target = await choose<CharId | null>(t('req.target'), t(`req.targetText.${kind}`), [...targets.map((x) => ({ label: nameOf(s, x), value: x as CharId | null })), { label: t('common.cancel'), value: null }], { cancel: null, pauses: false });
      if (!target) return;
      const pay = requestPrice(s, npc, 'hero', kind);
      const card = t('req.card', { agent: def.short, target: shortName(s, target), goal: t(`req.goal.${kind}`), n: pay, due: dueText(s.day), cond: t(`req.cond.${kind}`, { target: shortName(s, target) }) });
      const ok = await choose(t('req.confirm'), h('div', { class: 'req-card' }, reqIc(kind) ?? null, h('div', { class: 'req-card-text' }, card)), [
        { label: t('req.ask'), value: true, kind: 'primary' },
        { label: t('common.cancel'), value: false },
      ], { cancel: false, pauses: false });
      if (!ok) return;
      const v = requestVerdict(s, 'hero', npc, kind, target);
      if (!v.accept) { observeAttitude(s, npc, -1); return raw(tn(`req.no.${v.reason}`, npc), 'think'); }
      const q = makeRequest(s, 'hero', npc, kind, target, pay);
      if (!q) return raw(t('talk.notEnough'));
      Sound.se('confirm');
      raw(t('req.taken', { name: def.short, target: shortName(s, target), what: requestLabel(kind) }), 'normal');
      toast(t('req.takenToast', { name: def.short, what: requestLabel(kind) }), 'good', 3000);
      refreshInfo();
    };

    // ---- 作戦時間（ルール説明の後）と、M01 の休憩の会話（競技用コマンド。試作） ----
    const strat = !inMatch ? G.strategy : null;
    /** 親しい人の脱落の翌日で、今日は一人で過ごしている人（core/aftermath.ts）。明るいあいさつも世間話もしない */
    const alone = !inMatch && !strat && aloneToday(s) === npc;
    /** 続けて話しかけても同じ一文を出さない（1日に6回同じ文が出た。12-25 通し） */
    const hush = () => {
      const k = `hush:${s.day}:${npc}`;
      const n = Number(s.flags[k] ?? 0);
      s.flags[k] = n + 1;
      void raw(t(ALONE_KEYS[n % ALONE_KEYS.length], { name: shortName(s, npc) }), 'sad');
    };
    /** 今日もう 2 回あいさつし直した相手（警戒している相手は 1 回）：あいさつの代わりに、そぶりだけ。まだなら false */
    const quiet = (wary: boolean): boolean => {
      const k = `quiet:${s.day}:${npc}`;
      const n = Number(s.flags[k] ?? 0);
      s.flags[k] = n + 1;
      const free = wary ? 1 : 2, keys = wary ? WARY_KEYS : AGAIN_KEYS;
      if (n < free) return false;
      void raw(t(keys[(n - free) % keys.length], { name: shortName(s, npc) }), wary ? 'wary' : greetFace(npc));
      return true;
    };
    const v2 = !!strat || (!!inMatch && !!talkRule(inMatch.id).breakTalk);
    const mslot = inMatch ?? strat?.slot ?? null;
    const stCtx = () => s.strategy ?? newStrategy(s, mslot?.id ?? '');

    const coopOffer = async () => {
      if (allied(s, 'hero', npc)) return raw(t('talk.already'));
      // 競技中はメダルを渡さない（2026-12-01）：協力の提案は言葉だけ
      await negotiate({ kind: 'alliance', from: 'hero', to: npc, payNow: 0, payOnSuccess: 0, untilDay: s.day });
    };
    const consult = () => {
      const r = inviteToRoom(npc);
      if (r.ok) Sound.se('confirm');
      raw(r.text, r.ok ? 'smile' : 'normal');
    };
    const infoV2 = async () => {
      const results = mslot ? (engineOf(mslot.id).view(mslot.state, 'hero') as { results?: Record<string, { complete: boolean; base: number; speed: number; team: number }[]> }).results : undefined;
      const last = results?.[npc]?.[results[npc].length - 1];
      const pick = await choose<string | null>(t('strat.cmdInfo'), t('strat.infoText'), [
        ...(inMatch && last ? [{ label: t('strat.askHow'), value: 'how' }] : []),
        { label: t('strat.askHint'), value: 'hint' }, { label: t('talk.pubAsk'), value: 'pub' }, { label: t('common.cancel'), value: null },
      ], { cancel: null, pauses: false });
      if (pick === 'how' && last) {
        line(last.complete ? 'stage_good' : 'stage_bad');
        await addBeat([{ text: t('strat.howPublic', { n: results![npc].length, pts: last.base + last.speed + last.team }), stage: false }]);
      } else if (pick === 'hint') {
        const a = answerHint(s, npc, 'hero', rngOf(s));
        line(a === 'yes' ? 'hint_yes' : a === 'no' ? 'hint_no' : 'hint_vague');
      } else if (pick === 'pub') await publicInfo();
    };
    const tipAsk = () => {
      const a = askTip(s, mslot, stCtx(), npc, 'hero', rngOf(s));
      if (a.kind === 'refuse') return line('tip_refuse');
      raw(`${a.kind === 'again' ? say(s, npc, 'tip_again') + '\n' : say(s, npc, 'tip_give') + '\n'}「${a.text}」`, 'think');
    };
    const tipTeach = async () => {
      const list = tipsOf(stCtx().match);
      if (!list.length) return line('noInfo');
      const pick = await choose<string | null>(t('strat.teachTitle'), t('strat.teachText'), [...list.map((x) => ({ label: x, value: x as string | null })), { label: t('common.cancel'), value: null }], { cancel: null, pauses: false });
      if (!pick) return;
      giveTip(s, stCtx(), 'hero', npc);
      line('tip_thanks');
    };
    const promiseMenu = async () => {
      const deals = activeDeals(s, 'hero', npc);
      const rescueMine = promised(s, 'hero', npc);
      const rescueTheirs = promised(s, npc, 'hero');
      const lines = [...deals.map((d) => describeDeal(s, d)), rescueMine ? t('strat.rescueMine') : '', rescueTheirs ? t('strat.rescueTheirs') : ''].filter(Boolean);
      const medal = medalIssued(s.day) && !s.today.mainRanking;
      const pick = await choose<string | null>(t('strat.cmdPromise'), lines.length ? lines.join('\n') : t('strat.noPromise'), [
        ...(medal && !rescueTheirs ? [{ label: t('talk.rescueAsk'), value: 'askRescue', icon: fIc('cmd_medal_promise') }] : []),
        ...(medal && !rescueMine ? [{ label: t('talk.rescueOffer'), value: 'offerRescue', icon: fIc('cmd_medal_promise') }] : []),
        ...(allied(s, 'hero', npc) ? [{ label: t('strat.cancelCoop'), value: 'cancel', kind: 'danger' as const }] : []),
        { label: t('common.close'), value: null },
      ], { cancel: null, pauses: false });
      if (pick === 'askRescue') {
        const r = rel(s, npc, 'hero');
        if (r.trust >= 35 || r.like >= 20 || allied(s, 'hero', npc)) { promiseRescue(s, npc, 'hero'); Sound.se('confirm'); raw(tn('talk.rescueYes', npc), 'normal'); }
        else raw(tn('talk.rescueNo', npc), 'normal');
      } else if (pick === 'offerRescue') {
        promiseRescue(s, 'hero', npc);
        adjustRel(s, npc, 'hero', { trust: 4, like: 3 });
        Sound.se('confirm');
        raw(tn('talk.rescueThanks', npc), 'normal');
      } else if (pick === 'cancel') {
        if (await confirmDialog(t('strat.cancelCoop'), t('strat.cancelText', { name: def.short }), { ok: t('strat.cancelCoop'), cancel: t('common.cancel'), danger: true, pauses: false })) {
          cancelCooperation(s, 'hero', npc);
          line('coop_cancel');
          refreshInfo();
        }
      }
    };

    // ---- 競技中の交渉 ----
    const planMenu = async (performer: 'npc' | 'hero') => {
      const slot = inMatch!;
      const eng = engineOf(slot.id);
      const clauses: PlanTerm[] = eng.clauses?.(slot.state, performer === 'npc' ? npc : 'hero', performer === 'npc' ? 'hero' : npc) ?? [];
      if (!clauses.length) return raw(t('talk.noClause'));
      const plan = await choose<PlanTerm | null>(t(performer === 'npc' ? 'talk.planAsk' : 'talk.planOffer'), t(performer === 'npc' ? 'talk.planAskText' : 'talk.planOfferText', { name: def.short }), [...clauses.map((c) => ({ label: c.label, value: c as PlanTerm | null })), { label: t('common.cancel'), value: null }], { cancel: null, pauses: false });
      if (!plan) return;
      if (performer === 'hero') {
        await negotiate({ kind: 'plan', from: 'hero', to: npc, performer: 'hero', plan, payNow: 0, payOnSuccess: 0, untilDay: s.day });
        return;
      }
      // 競技中はメダルを渡さない（2026-12-01）：作戦の頼みに代金・成功報酬は付けない
      const pay = 0;
      const later = 0;
      const ctx = buildCtx(s, npc, slot.id, rngOf(s));
      const cost = eng.planCost?.(eng.view(slot.state, npc), ctx, plan) ?? 1;
      line('plan_request');
      await negotiate({ kind: 'plan', from: 'hero', to: npc, performer: npc, plan, payNow: pay, payOnSuccess: later, planCost: cost, untilDay: s.day });
    };

    const askIntent = () => {
      const slot = inMatch!;
      const eng = engineOf(slot.id);
      const r = rel(s, npc, 'hero');
      const ctx = buildCtx(s, npc, slot.id, rngOf(s));
      const it = eng.intent?.(eng.view(slot.state, npc), ctx);
      if (!it) return line('noInfo');
      const friendly = !!allied(s, 'hero', npc) || r.trust >= 55 || def.personality.morality >= 75;
      if (friendly) raw(t('talk.intentSay', { x: it.label }), 'normal');
      else if (def.stats.acting >= 7 && def.personality.morality < 50) {
        // 信頼していない相手には、もっともらしい別の手を告げることがある（真偽はプレイヤーには分からない）
        const others = (eng.clauses?.(slot.state, npc, 'hero') ?? []).filter((c) => c.code !== it.code);
        const fake = others.length ? others[(s.counter++ + s.day) % others.length].label.replace(/^R\d+で/, '').replace(/する$/, '') : it.label;
        raw(t('talk.intentSay', { x: fake }), 'smirk');
      } else line('noInfo');
    };

    // ---- 個室で 2 人で話す時の並び（話題・雑談・メダル・組む） ----
    /** 生活の時間の会話は、友好度の動きを大きい数字で出す（下のお知らせとは重ねない） */
    const floats = () => !inMatch && !strat;
    let lastFriend = friendOf(s, npc);
    const floatGain = () => {
      const now = friendOf(s, npc);
      if (floats() && now !== lastFriend) friendFloat(el, now - lastFriend);
      lastFriend = now;
    };
    let pairUi: ReturnType<typeof createPairTopics> | null = null;
    const pair = () => (pairUi ??= createPairTopics({
      s, npc, root: () => el, play, closed: () => closed, refresh: () => refreshInfo(), rebuild: () => { if (!closed) buildMenu(); },
      acts: () => {
        const cause = apologyCause();
        return [
          ...(canGift(s, npc) ? [{ id: 'gift', label: giftLabel(), title: lifeOf(s).bag.length === 1 ? itemName(lifeOf(s).bag[0].id) : undefined, pic: lifeOf(s).bag.length === 1 ? itemIcon(lifeOf(s).bag[0].id) : null, ic: 'cmd_give_piece', why: 'gift', run: giftFlow }] : []),
          ...(cause && !s.flags[`sorry:${npc}:${cause}`] ? [{ id: 'sorry', label: t('topic.sorry'), ic: 'topic_apology_normal', why: 'sorry', run: apologize }] : []),
          ...(hadBadDay() && !s.flags[topicKey('cheer')] ? [{ id: 'cheer', label: t('topic.cheer'), ic: 'topic_cheer_normal', why: 'cheer', run: encourage }] : []),
          // 身の上話は、話してくれる時だけ出す（出せない時は置かない）
          ...(personalState(s, npc).kind === 'ready' ? [{ id: 'personal', label: t('talk.personal'), why: 'personal', run: personal }] : []),
          ...(mealOpen() ? [{ id: 'meal', label: t('mealp.talk'), run: mealFlow }] : []),
          ...(cheerTopicOpen(npc) ? [{ id: 'bcc', label: t('bcc.topic'), ic: 'topic_smalltalk_normal', run: () => cheerTopic(npc, cheerApi) }] : []),
        ];
      },
      chat: () => [
        { id: 'chat', label: t('tp.chatHow'), ic: 'cmd_chat', why: 'chat', run: smalltalk },
        // 館に 2 人だけなら、ほかの人の話は出せない（選ぶ相手のいない窓が開いていた）
        ...(othersLeft() ? [{ id: 'about', label: t('tp.chatWho'), ic: 'cmd_topic', run: askAbout }] : []),
        { id: 'pub', label: t('tp.chatAll'), ic: 'cmd_ask_info', run: publicInfo },
        ...(othersLeft() ? [{ id: 'accuse', label: t('tp.chatRumor'), ic: 'cmd_rumor', run: doAccuse }] : []),
      ],
      medal: () => [
        ...pieceItems(),
        { id: 'buy', label: t('tp.buy'), ic: 'cmd_trade_info', run: buyInfo },
        { id: 'sell', label: t('tp.sell'), ic: 'cmd_trade_info', run: sellInfo },
      ],
      // 使えないものは並べない（同盟に誘う＝友好度 40〜、真同盟＝100）
      team: () => {
        const poach = !!knownOtherAlliance(), med = medCommand(npc);
        return [
          ...(med ? [{ id: 'mediate', label: t('med.cmd'), ic: 'topic_cooperation_normal', run: () => (med.why ? toast(med.why, 'info', 2600) : mediate()) }] : []),
          ...(noTeam(s, 'hero', npc) ? [] : [{ id: 'coop', label: t('topic.coop'), ic: 'topic_cooperation_normal', run: treatyMenu }]),
          ...(!sameAlliance(s, 'hero', npc) && !noTeam(s, 'hero', npc) && friendOf(s, npc) >= FRIEND.unlock.pieces ? [{ id: 'ally', label: t(poach ? 'ally.poach' : 'ally.propose'), ic: poach ? 'cmd_poach' : 'cmd_ally_propose', run: poach ? poachOffer : allianceOffer }] : []),
          ...(canTrueAlly(s, npc) ? [{ id: 'true', label: t('ta.cmd'), ic: 'cmd_true_ally', run: trueAllyOffer }] : []),
          // 友好度 50 から気持ちを伝えられる。先に真同盟を結んだ相手にも、後から切り出せる。
          // 気持ちを伝えた相手の「返事を聞く」は、真同盟を結べる友好度 100 になっても消さない（2027-01-01）
          ...(canAskLover(s, npc) && (!canTrueAlly(s, npc) || loverTold(s, npc)) ? [{ id: 'lover', label: t(loverTold(s, npc) ? 'lv.cmdAgain' : 'lv.cmd'), ic: 'cmd_true_ally', run: loverOffer }] : []),
          ...(hasPromises() ? [{ id: 'check', label: t('strat.cmdPromise'), ic: 'cmd_promise_check', run: promiseCheck }] : []),
        ];
      },
      consult: () => (sameAlliance(s, 'hero', npc) ? consultMenu : null),
    }));

    let cmdRunning = false;
    const buildMenu = () => {
      clear(menu);
      const add = (label: string, fn: () => void | Promise<void>, ic?: string) => menu.append(button([ic ? cmdIc(ic) : null, label], async () => {
        // 前の用事（食事の誘い・雑談など）がまだ終わっていないうちは、次の用事を始めない（2 つの話が重なって流れていた）
        if (cmdRunning) return;
        cmdRunning = true;
        try { await fn(); } finally { cmdRunning = false; }
        // 友好度が動いたら、上の帯の数字を新しくし「友好度 +N」を短く出す
        if (!closed) { refreshInfo(); floatGain(); announceUnlocks(floats() ? npc : undefined); buildMenu(); }
      }, { small: true }));
      const busy = strat ? engagedElsewhere(npc) : null;
      const gate = inMatch && !hall ? matchGate(inMatch) : null;
      if (hall) {
        const cmds = hall.hooks.talk(npc);
        const run = async (c: ReturnType<typeof hall.hooks.talk>[number]) => { await c.run(hallApi); if (!closed) buildMenu(); };
        for (const c of cmds.filter((x) => !x.head)) menu.append(button([c.icon ? cmdIc(c.icon) : null, c.label], () => run(c), { small: true, disabled: c.disabled, why: c.hint }));
        // 全競技共通の 4 つの見出し（聞く／伝える／頼む・組む／約束）。押すと、その見出しの札が並ぶ（設計メモ 2026-12-01）
        for (const head of TALK_HEADS) {
          const list = cmds.filter((x) => x.head === head);
          if (!list.length) continue;
          menu.append(button([cmdIc(HEAD_ICON[head]), t(`tc.head.${head}`)], async () => {
            if (list.length === 1 && !list[0].disabled) return run(list[0]);
            const i = await choose<number>(t(`tc.head.${head}`), t('tc.headNote'), [
              ...list.map((c, k) => ({ label: c.label, value: k, disabled: c.disabled, hint: c.hint })),
              { label: t('common.cancel'), value: -1 },
            ], { pauses: false, cancel: -1 });
            if (i >= 0 && !closed) await run(list[i]);
          }, { small: true, disabled: list.every((c) => c.disabled && !c.hint) }));   // 全部押せなくても、開けば理由が読める
        }
      } else if (gate === 'ownTurn') {
        // 自分の手番の間は話さない（自分の操作を会話で妨げない。本人の補足 2026-11-28）
        text.textContent = t('talk.rule.ownTurn');
      } else if (gate === 'none') {
        // 相談できない競技：休憩に話せるのは雑談だけ
        add(t('talk.smalltalk'), smalltalk, 'cmd_chat');
      } else if (busy) {
        // 作戦時間に、ほかの人との相談へ向かっている人とは話せない（NPC 同士と同じ：1 枠に 1 組）
        text.textContent = busy;
      } else if (v2) {
        add(t('strat.cmdCoop'), coopOffer, 'cmd_gate_coop');
        if (strat) add(t('strat.cmdConsult'), consult, 'contract');
        add(t('strat.cmdInfo'), infoV2, 'rumor');
        add(t('strat.cmdTipAsk'), tipAsk, 'help');
        add(t('strat.cmdTeach'), tipTeach, 'cmd_topic');
        add(t('strat.cmdPromise'), promiseMenu, 'cmd_promise_check');
      } else if (inMatch) {
        // 作戦の約束と「次の手」は、競技側にその部品（約束できる行動、本人の予定の手）がある時だけ出す（v11 の競技はまだ無い）
        const eng = engineOf(inMatch.id);
        if (eng.clauses) {
          add(t('talk.planAsk'), () => planMenu('npc'));
          add(t('talk.planOffer'), () => planMenu('hero'));
        }
        if (eng.intent) add(t('talk.intent'), askIntent, 'help');
        add(t('talk.alliance'), () => proposeTreaty('alliance'), 'cmd_ally_propose');
        add(t('talk.nonaggression'), () => proposeTreaty('nonaggression'), 'contract');
        // 競技中の贈り物（メダル）は無し（2026-12-01）
      } else if (pairMode()) {
        // 2 人で話す（自室に 2 人きり／奈落棟の一角）：話題と「雑談・メダル・組む」（ui/pairTopics.ts。2026-12-23 本人）
        pair().build(menu);
      } else {
        // 通常の会話（人目のある場所）：話をする・2人で話す・会話を終える。約束がある相手には「約束を確かめる」
        const following = A.goal?.kind === 'follow' && A.goal.target === 'hero';
        add(t('talk.talk'), topicMenu, 'cmd_talk');
        // クラウン・マッチ前の待機（DAY1）はホールから出られないので、2 人で話す（自室へ歩く）は出さない（core/hallwait.ts）
        // 合流の時間（app/merge.ts）も同じ
        if (!(hallWaiting(s) || G.merge) || following) add(following ? t('talk.followStop') : t('talk.pair'), pairInvite, following ? 'cmd_end_follow' : 'cmd_pair');
        // 同盟の仲間（友好度 40 から）には、人目のある場所でもメダルのやりとりができる（引き継ぎ書 2026-11-30 §9 の方針）
        if (sameAlliance(s, 'hero', npc) && friendOf(s, npc) >= FRIEND.unlock.pieces) add(t('fr.cmdPieces'), piecesMenu, 'cmd_pieces');
        if (hasPromises()) add(t('strat.cmdPromise'), promiseCheck, 'cmd_promise_check');
      }
      layer && requestAnimationFrame(() => (menu.querySelector('button') as HTMLElement | null)?.focus({ preventScroll: true }));
    };

    /** NPC から持ちかけられた提案 */
    const incoming = async (p: Proposal) => {
      if (callHold) {
        callHold = false;
        await waitBeatTap(beatGen);
        if (closed) return;
      }
      const priceIn = Math.max(0, -p.payNow);
      const offerOut = Math.max(0, p.payNow);
      if (p.kind === 'pledge' && isProto(s) && s.day === 1 && s.tiePriority && !s.today.mainRanking) await raw(`${testTalk(s, npc)[0]}\n${gateLine(npc, 'test_recruit')}`, 'normal');
      else if (p.kind === 'pledge' && pairMatchPlayers(s)?.includes(npc) && pairMatchPlayers(s)?.includes('hero')) raw(pairLine(s, s.day, npc, 'offer'), 'normal');
      else if (p.kind === 'pledge') line('pledge_offer');
      else if (p.kind === 'alliance') line('alliance_offer');
      else if (p.kind === 'nonaggression') line('propose_nap');
      else if (p.kind === 'info_sell') line('info_offer', { x: String(priceIn) });
      else if (p.kind === 'loan') line('loan_request', { x: String(priceIn) });
      else line(talkedToday ? 'greetAgain' : 'greeting');
      const terms = [
        t(`offer.${p.kind}`, { name: def.short, day: p.untilDay, n: priceIn, back: p.payOnSuccess, info: p.infoId && s.infos[p.infoId] ? infoLabel(s.infos[p.infoId]) : '' }),
        offerOut ? t('offer.theyPay', { n: offerOut }) : '', priceIn && p.kind !== 'loan' ? t('offer.youPay', { n: priceIn }) : '',
      ].filter(Boolean).join('\n');
      const ok = await choose(t('offer.title', { name: def.name }), terms, [
        { label: t('offer.accept'), value: true, kind: 'primary', disabled: priceIn > hero.pieces, hint: priceIn > hero.pieces ? t('talk.notEnough') : undefined },
        { label: t('offer.decline'), value: false },
      ], { cancel: false, pauses: false });
      if (ok) {
        const d = commit(s, p, witnesses(s, npc));
        if (d) {
          noteDeal(s, d);
          Sound.se(p.payNow ? 'coins' : 'confirm');
          // 自分のいる同盟を教える時は、自分のことを名前で呼ばない（2026-12-21 通しの確認：ココが「ココ・ダニーは同盟を組んでいる。」と言っていた）
          const sold = p.kind === 'info_sell' && p.infoId ? s.infos[p.infoId] : null;
          if (sold) raw(own(`「${inOwnWords(s, npc, sold)}」`), 'think');
          else if (p.kind === 'pledge' && activeDeals(s, 'hero', npc).some((d) => d.kind === 'pledge' && d.note === PAIR_PLEDGE)) raw(pairLine(s, s.day, npc, 'yes'), 'normal');
          else line(p.kind === 'loan' ? 'loan_thanks' : p.kind === 'pledge' ? 'pledge_ok' : 'offer_taken');
          refreshInfo();
        } else line('refuse');
      } else {
        // 後で、その人と仲の良い人が頼みに来る事がある（core/mediate.ts）
        if (!inMatch && !strat && (p.kind === 'pledge' || p.kind === 'alliance')) noteHeroRefused(s, npc, p.kind === 'pledge' ? 'pledge' : 'ally');
        // 断ったら相手は別れを言って立ち去る：押したら会話を閉じる（2026-12-21 通し：アレンの「じゃあな。また後で。」の後もコマンドが残っていた）
        line('exit');
        menu.classList.add('beat-wait');
        const gen = beatGen;
        const tapped = await waitBeatTap(gen);
        if (gen === beatGen) menu.classList.remove('beat-wait');
        if (tapped && !closed) close();
      }
    };

    /** 押すまで待つ（▼ の印。ボタン・× を押した時は進めない。会話が閉じたら終わる） */
    const tapNext = () => new Promise<void>((res) => {
      if (closed) { res(); return; }
      const mark = h('span', { class: 'dlg-tapnext', 'aria-hidden': 'true' }, '▼');
      text.append(mark);
      const scr = text.closest('.dlg-screen') as HTMLElement | null;
      scr?.classList.add('tapwait');
      let iv = 0;
      const done = () => { mark.remove(); scr?.classList.remove('tapwait'); document.removeEventListener('pointerup', onUp, true); window.clearInterval(iv); res(); };
      const onUp = (e: Event) => {
        const el = e.target as HTMLElement | null;
        if (!el || el.closest('button, .talk-x, .choose, .overlay:not(.dlg-screen)')) return;
        if (!el.closest('.dlg-screen')) return;
        Sound.se('page');
        done();
      };
      // 開いたその押し（会話を開いた指を離した時）で進まないように、少しおいてから受け付ける
      window.setTimeout(() => { if (!closed) document.addEventListener('pointerup', onUp, true); }, 250);
      iv = window.setInterval(() => { if (closed) done(); }, 250);
    });
    // 続きの文が残っていれば、それを出し切ってから押すのを待つ
    const hallApi = { say: (str: string, expr = 'normal') => { refreshInfo(); void raw(str, expr); }, close: () => close(), next: async () => { await pumpBeats(); await tapNext(); }, closed: () => closed };
    /** 出来事の後の最初の一言。台詞の録音は無いので、気持ちの声（一言集）だけ鳴らす。字幕は変えない */
    const sayAfter = (af: { text: string; expr: string; sameDay?: number }) => {
      const words = fillLine(af.text);
      void raw(own(af.sameDay !== undefined && getLang() === 'ja' ? sameDayWords(words, af.sameDay) : words), af.expr);
      if (!playLineVoice(npc, voiceSource(af.text) ?? undefined, undefined, FORCE)) openVoice(af.text, af.expr, talkedToday);
    };
    G.heroBusy = true;
    hold();
    s.flags[`heroMet_${npc}`] = true;
    const todayKey = `heroTalk:${s.day}:${npc}`;
    // 「また来てくれたの？」は、さっき話したばかりの時だけ（2026-12-05 本人：朝に話しただけの相手に、夜に初めて話しかけても再会のあいさつになっていた）。
    // 最後に話してから 2 時間（ゲーム内）たっていれば、ふつうのあいさつに戻す。古いセーブの true は「さっき」とみなす
    const AGAIN_WITHIN = 120;
    const nowM = clockMinutes(s);
    const recent = (v: unknown) => v === true || (typeof v === 'number' && nowM - v < AGAIN_WITHIN);
    /** その日もう話した（時間がたっていても、朝の最初のあいさつには戻さない。7:00 に話し込んだ相手が 7:21 に「おはよう」と言った。12-25 通し） */
    const metToday = !!s.flags[todayKey];
    if (metToday) s.flags[backGreeted(s, npc)] = true;
    const talkedToday = !!opts.spoke || !!opts.afterEvent || recent(s.flags[todayKey]) || recent(s.flags[`greet:${s.day}:${npc}`]);
    s.flags[todayKey] = nowM;
    learn(s, 'hero', `profile_${npc}`, 'self', 1);
    const r0 = rel(s, npc, 'hero');
    // インサイトの出来事（密約・同じチームだったこと）：次に話した時に一度だけ（core/cin_social.ts）
    const cr = !inMatch && !opts.event ? takeCinRemark(s, npc) : null;
    let crShown: Promise<void> | null = null;
    /** 初めての 1 対 1 で出した職業の一言（相手からの呼びかけの声に字幕をそろえる時、下に残す） */
    let jobShown: { text: string; e: string } | null = null;
    // 出来事・反応の続きで開いた会話：その人が最後に言った文を枠に残す（話している途中の相手に「さっきぶり！」とあいさつしていた。12-25 の通し）
    const tail = (opts.spoke || opts.afterEvent) && !inMatch && !strat ? storyTail.get(npc) : undefined;
    const carried = tail && Math.abs(s.simTime - tail.at) < 1500 ? tail : null;
    if (carried) {
      text.textContent = splitLines(carried.text).at(-1) ?? carried.text;
      setBust(portrait, npc, carried.expr ?? 'normal');
    } else if (pairMode() && !opts.event?.proposal) {
      // 2 人で向かい合った最初の一言。出来事の後なら、それを受けた一言（core/afterline.ts）。「2 人で話した」分の友好度は、話し終えた時に付く
      const af = !opts.spoke && !opts.afterEvent ? takeAfter(s, npc) : null;
      if (af) sayAfter(af);
      else if (alone) hush();
      else {
        // 最初の一言は順に回す。仲良しは束が 2 文しか無いので、同じ日の 2 回目・4 回目…は再会のあいさつをはさむ（2026-12-24）
        const ok = `ptOpen:${s.day}:${npc}`, n = Number(s.flags[ok] ?? 0);
        s.flags[ok] = n + 1;
        const wary = r0.wary > 60 || r0.hostility > 40 || hardToday(s, npc);
        if (!(n % 2 === 1 && !wary && closeSay('again'))) {
          const open = tn('pt.open', npc, { _pick: s.day + (isClose(s, npc) ? Math.floor(n / 2) : n) });
          void raw(open, greetFace(npc));
          openVoice(open, greetFace(npc), talkedToday);
        }
      }
    } else {
      // 競技の会場は、競技に合ったあいさつを先に（ラスト・サバイバルで生活棟の「さっきぶり」が出ていた、2026-12-14 本人の指摘）
      const hg = hall?.hooks.greet?.(npc) ?? null;
      // 出来事の後の最初の一言：あいさつの代わりに 1 文だけ。あとは普通に戻る（2026-12-23 本人。core/afterline.ts）
      const af = !hg && !inMatch && !strat && !opts.spoke && !opts.afterEvent && !opts.event?.proposal ? takeAfter(s, npc) : null;
      if (af) sayAfter(af);
      else if (alone && !opts.event) hush();
      else if (hg) { void raw(own(hg.text), hg.expr ?? 'normal'); openVoice(hg.text, hg.expr, true, false); }
      else {
        // 朝、その日に初めて話しかけた時は朝のあいさつ（core/morning.ts）
        const wary = r0.wary > 60 || r0.hostility > 40 || hardToday(s, npc);
        // 試合の感想・いま起きている事から始める（2026-12-24 本人。core/matchTalk.ts）。警戒している相手・ほかの話が控えている人は、いつものあいさつ
        const im = wary || cr || inMatch || strat || opts.event || opts.spoke || opts.afterEvent || wantsCheerTalk(npc) || wantsMournTalk(npc) ? null : takeImpression(s, npc);
        // 仲良し段（友好度 40〜）は、あいさつの言い方が変わる（本人の決定 2026-12-03）。朝のあいさつより先
        const slot: CloseSlot = talkedToday ? 'again' : clockMinutes(s) < 600 ? 'morning' : 'hello';
        const gm = !metToday && !opts.event && !inMatch && !wary && !closeLine(s, npc, slot) && greetLineSrc(s, npc);
        // 初めて 1 対 1 で話した時：主人公の職業を踏まえた一言（core/heroJob.ts。競技中は短い版）
        // 競技の会場では出さない：話せる時間なのに「今は競技中だ、後で」と全員が言っていた（2026-12-24 通しの点検）。館で初めて話した時に出る
        const jf = opts.afterEvent || inMatch || hardToday(s, npc) ? null : jobFirstLine(s, npc, false);
        if (jf) {
          jobShown = jf;
          raw(own(jf.text), jf.e);
          // 職業を踏まえた一言は録音が無い：あいさつの一言（時間帯と段に合う声）を鳴らすが、字幕は職業の一言の1行だけ（2026-12-17 本人
          //「どうもとかはなくして、下の一文だけ。どうもって言うんだけど、下の1行が出てる方が良い」。12-12 の #409 から上にあいさつの行が出ていた）
          // その一言に合う声があれば、そちらを先に（2026-12-24）
          if (!opts.event) openVoice(jf.text, jf.e, wary);
          for (const [x, e] of im?.lines ?? []) follow(x, e);
        }
        // インサイトで主人公との間に起きた事は、あいさつを挟まずにその話から
        else if (cr && !wary) { sayAfter({ text: cr.text, expr: cr.mood }); crShown = Promise.resolve(); }
        else if (im) {
          const [[x, e], ...rest] = im.lines;
          sayAfter({ text: x, expr: e });
          for (const [y, e2] of rest) follow(y, e2);
          if (!talkedToday) s.flags[`greet:${s.day}:${npc}`] = nowM;
        }
        else if (!inMatch && !strat && !opts.event && !calling && talkedToday && !gm && quiet(wary)) { /* そぶりだけ */ }
        else if (!inMatch && !wary && closeSay(slot)) { if (!talkedToday) s.flags[`greet:${s.day}:${npc}`] = nowM; }
        else if (gm) {
          raw(own(fillNames(getLang() === 'ja' ? chanSlot(npc, gm.text) : gm.text).replace(/\{player\}/g, me)), greetFace(npc));
          // 朝のあいさつは録音済み（台本確定版）。鳴らしていなかった（2026-12-03）
          // 主人公の性別で言い方を変えた朝のあいさつ（npc/heroAlt.ts）は録音が無いので、一言集の朝のあいさつ（性別で出し分け済み）を鳴らす
          // 録っていない朝のあいさつ（録り直し中のユリアなど）も同じく一言集の朝のあいさつに（2026-12-12）
          if (!playLineVoice(npc, gm.src, undefined, FORCE) && !hkOpen('greeting')) stopVoice();
        }
        else if (wary) line('greetWary');
        // 同じ日の 2 回目からは「おはようございます」などの最初のあいさつではなく、再会のあいさつ（2026-12-01 本人の指摘）
        else line(talkedToday ? 'greetAgain' : 'greeting');
      }
    }
    // ゲートで交わした約束と実際の選択：次に話した時に一度だけ触れる（競技中は触れない）
    const gp = s.flags[`gatePromise:${npc}`];
    if (gp && !s.flags[`gateRemark:${npc}`] && !inMatch && !opts.event) {
      s.flags[`gateRemark:${npc}`] = true;
      follow(tn(`gate.remark.${gp}`, npc, { name: shortName(s, 'hero') }), gp === 'kept' ? 'smile' : gp === 'broke' || gp === 'paidBroke' ? 'wary' : 'think');
    }
    // ハイストの約束も同じ（core/heist_social.ts の heistPromise）
    const hp = s.flags[`heistPromise:${npc}`];
    if (hp && !s.flags[`heistRemark:${npc}`] && !inMatch && !opts.event) {
      s.flags[`heistRemark:${npc}`] = true;
      follow(tn(`heist.remark.${hp}`, npc, { name: shortName(s, 'hero') }), hp === 'kept' ? 'smile' : hp === 'broke' || hp === 'paidBroke' ? 'wary' : 'think');
    }
    if (cr && !crShown) crShown = follow(cr.text, cr.mood);
    // 奈落マッチの速報を見ている人：一度だけ「誰を応援してる？」（ui/cheer.ts、2026-12-05 本人）
    const bcc = !cr && !inMatch && !strat && !opts.event?.proposal && wantsCheerTalk(npc);
    // 奈落マッチの敗退者と仲の良かった人が、その夜一人で落ち込んでいる（app/prisonOut.ts）
    const mourn = !cr && !bcc && !inMatch && !strat && !opts.event?.proposal && wantsMournTalk(npc);
    refreshInfo();
    announceUnlocks();
    const box = h('div', { class: 'dlg-box' }, h('div', { class: 'dlg-name' }, h('b', null, def.name), h('span', null, `${t('intro.age', { n: def.age })}　${jobText(def.id, def.job)}`)), text);
    // 会話を終えるのは、コマンドの並びではなく丸い ×（2026-12-03 本人「閉じるもわざわざコマンドにいれるから文字文字して見える」）。
    // 置き場所はコマンドの並びのすぐ右（同日「コマンドの近くに置かないとわかんないよ」。右上は上の帯と重なっていた）。
    // 読み上げ名は「会話を終える」「2人の会話を終える」のまま
    const leave = async () => {
      // 別れ際の一言の途中でもう一度押したら、まとめを出さずに閉じる
      if (leaving) { close(); return; }
      if (closed) return;
      leaving = true;
      Sound.se('back');
      const priv2 = pairMode();
      const talked = priv2 && !!pairUi?.acted();
      if (talked) {
        // 別れ際の一言 → 「2 人で話した」分の数字 → 会話のまとめ（2026-12-23 本人）
        menu.classList.add('beat-wait');
        dropBeats();
        pairUi!.leaveGain();
        if (pairUi!.sour()) void raw(tn('pt.bye.bad', npc), 'wary');
        else line('exit', {}, greetFace(npc));
        menu.classList.add('beat-wait');
        await tapNext();
        if (closed) return;
        await pairUi!.recap();
        if (closed) return;
      }
      // 2 人の会話を終えたら、相手は通常の行動へ戻る（同行・招待を解く。結んだ約束はそのまま）
      if (priv2 && A.goal?.kind === 'follow' && A.goal.target === 'hero' && !opts.pair) dismissGuest(s, npc);
      close();
      // 別れ際の一言を頭の上に出す（声があれば鳴らす。生活の時間だけ。2026-12-03）。2 人で話した後は、もう言ったので出さない
      if (!inMatch && !strat && !hall && !talked) {
        const cl = closeLine(s, npc, 'exit');
        let bye = cl?.text ?? say(s, npc, 'exit');
        // 録音が無ければ、一言集の別れ際（段ごと）を鳴らし、頭の上の一言もそれにそろえる（2026-12-11）
        if (!playLineVoice(npc, cl?.src ?? voiceSource(bye) ?? undefined, undefined, ANY)) {
          setVoiceTimely(hkTimely(s, npc));
          const hk = playHitokoto(npc, hkSlot(s, npc, 'bye'), s.hero.gender);
          setVoiceTimely(null);
          if (hk) bye = lineText(hk);
        }
        A.bubble = { text: bye, until: s.simTime + 3200 };
      }
    };
    const leaveX = closeX(t(inMatch || strat ? 'talk.leave' : pairMode() ? 'talk.pairEnd' : 'talk.leave'), () => void leave(), 'talk-x');
    const el = h('div', { class: `overlay ${inMatch && !hall ? '' : 'clear'} dlg-screen` }, portrait, info, talkCmdRow(menu, leaveX), box);
    document.body.classList.add('talking');
    // 生活の時間の会話中は時計を止める（2026-11-30 本人「会話している時は時間流れないようにしよう」）。
    // 競技中の会場・作戦時間の会話は、競技の残り時間を止めない（全員同じ条件で進む）
    layer = openLayer(el, { pausesClock: !inMatch && !G.strategy, name: 'talk', onCancel: () => (pairMode() ? void leave() : close()) });
    if (approached && !opts.afterEvent) {
      calling = true;
      stopVoice();
      const greetShown = (text.textContent ?? '').trim();
      const cc = closeLine(s, npc, 'callout');
      let call: string;
      // 呼びかけ（ねえねえ・なあ など）：声の文に字幕をそろえる。一言集から段に合わせて、録っていなければ今までの呼びかけの声
      if (cc && playLineVoice(npc, cc.src, undefined, FORCE)) call = cc.text;
      else {
        const hk = playHitokoto(npc, hkSlot(s, npc, 'call'), s.hero.gender, undefined, FORCE);
        if (hk) call = lineText(hk);
        else {
          playVoice(npc, 'callout', undefined, FORCE);
          const clip = voiceClip(npc, 'callout');
          call = cc ? cc.text : clip ? lineText(clip.text) : say(s, npc, 'callout');
        }
      }
      // 初めての 1 対 1 で職業の一言を出した時は、呼びかけの声だけ鳴らして字幕は職業の一言の1行のまま（2026-12-17 本人）。
      // それ以外は呼びかけを出し、押してからあいさつ（前は呼びかけとあいさつを 1 つの箱に 2 行で重ねていた。2026-12-19 本人「全セリフ」）
      if (!jobShown && call.trim()) {
        text.textContent = call;
        // 持ちかけの話がある時は、あいさつの代わりに、押してから持ちかけの一言（incoming）
        if (!opts.event?.proposal && greetShown && greetShown !== call.trim()) {
          beatQ.unshift({ text: greetShown, stage: false });
          void pumpBeats();
        }
      }
      callHold = !!opts.event?.proposal && !!(text.textContent ?? '').trim();
      calling = false;
    }
    if (opts.event?.proposal) void incoming(opts.event.proposal).then(() => !closed && buildMenu());
    else if (hall && hall.hooks.opening && (opts.hallOpening || hall.hooks.hasOpening?.(npc))) { buildMenu(); void hall.hooks.opening(npc, hallApi).then(() => !closed && buildMenu()); }
    else buildMenu();
    // 密約・1 文字の話題は、返事を選ぶ小さな出来事（core/cin_social.ts の answerCinRemark）
    // 速報の応援・落ち込んでいる人の話は、あいさつに続けて始まる。最初の一言であいさつの声を止めない（2026-12-12）。
    // 落ち込んでいる人は、明るいあいさつの声の代わりに沈んだ一言（emo_sad）を鳴らす
    const openApi = (mood: boolean) => {
      let first = true;
      return { ...cheerApi, raw: (str: string, expr = 'normal') => {
        if (!first) return raw(str, expr);
        first = false;
        if (!mood || beatQ.length || beatRun) return follow(str, expr);
        text.textContent = str;
        setBust(portrait, npc, expr);
        sayFit(str, 'sad', true);
      } };
    };
    if (bcc) void cheerTalk(npc, openApi(false)).then(() => !closed && buildMenu());
    if (mourn) void mournTalk(npc, openApi(true)).then(() => !closed && buildMenu());
    if (cr && cr.replies.length) {
      const body = cr.text;
      // 話題の台詞を押して読んでから、返事を選ぶ
      void (crShown ?? Promise.resolve()).then(() => closed ? null : choose(t('cin.rpTitle'), body, [...cr.replies.map((r) => ({ label: t(`cin.rp.${cr.kind}.${r.id}`), value: r }))], { cancel: cr.replies[0], pauses: false }).then((r) => {
        if (closed || !r) return;
        void raw(answerCinRemark(s, npc, cr.kind, r), r.mood);
        refreshInfo();
      }));
    }
  });
}
