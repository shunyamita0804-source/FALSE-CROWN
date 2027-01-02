/**
 * 台詞の文に合う一言の声を選ぶ（2026-12-24 本人「ボイスの一言とセリフの感じが合わない箇所をすべて洗い出して適切なものに」）。
 *
 * 前は、台詞の中身を見ずに「表情」か「場面で最初の台詞か」だけで選んでいた。そのため
 * - 「おなか空いた」の頭に「ここだけの話なんですけど」
 * - 泣いている・照れている台詞の頭に「うん。」（表の無い表情は「ふつう」に落ちていた）
 * - 約束のお金を渡す台詞に「ありがとうございます」、対案を出す台詞に「少し、考えさせてください」
 * のように、声と台詞が食い違っていた。ここでは、台詞の文そのものから合う声だけを選び、合う声が無ければ鳴らさない。
 *
 * 選ぶ順（上から。最初に見つかった段だけを使う）
 * 1. 出だしが同じ：声の文が、台詞の出だしの言葉と同じ（「えっ。」と「えっ、そうなの？」）
 * 2. 同じ返事：引き受ける・断る・お礼・覚えておく・喜ぶ・残念が、台詞の1文目とそろっている
 * 3. 切り出し：自分から話し始める台詞で、話の種類（内緒話・見聞きした話・聞いてほしい話・頼みごと）に合う呼びかけ
 * 4. 気持ち：台詞に出だしの感嘆が無く、表情と文の両方に合う、中身の無い短い声（ふふ・はぁ・うーん など）
 *
 * 音にも画面にも状態にも依存しない（tests と scripts/voice/fit_audit.mjs が同じ物を使う）。
 */

export interface HkClip { code: string; text: string }
export interface HkAsk {
  /** 画面に出す文（名前などを差し込んだ後でも前でもよい） */
  text: string;
  expr?: string;
  /** その場面でこの人の最初の台詞か（切り出しの声を使ってよいか） */
  first?: boolean;
  /** 直前に、この人以外の「人」が話した・選んだ（相づちを打ってよいか）。地の文の後は false */
  reply?: boolean;
  /** 主人公から声をかけて返ってきた一言か（地の文の後でも、返事の声を使ってよい。相手から来た時は false） */
  asked?: boolean;
  /** 主人公に向けた台詞と分かっているか。分からない時は「相棒」「お前にだけ」などを使わない */
  toHero?: boolean;
  /** 仲の良さの段（切り出しの声は、同じ段の言い方を先に選ぶ） */
  tier?: 'l' | 'c' | 'n' | 'w';
  /** 出だしが同じ声・同じ返事の声だけ（場面ごとに手で選んだ声がある所で、先に試す） */
  strict?: boolean;
  /**
   * 台詞の言葉を読む声（出だし・返事）は使わず、中身の無い短い声だけ。ほかの台詞が全文の声で鳴る場面（自己紹介）で使う。
   * 出だしだけ読むと、声が途中で切れたように聞こえる（2026-12-25 本人「えへへまでしかボイスが鳴ってない」）
   */
  wordless?: boolean;
  /** クラウン・カンパニーの中か。会社の声（comp_*：命ごい・去りぎわなど）は、同じ言葉でもほかの場面では使わない */
  comp?: boolean;
}
export type FitWhy = 'head' | 'act' | 'start' | 'feel';
export interface HkFit { codes: string[]; why: FitWhy }

// ---------------- 文の下ごしらえ ----------------

const PUNCT = /[…、。，．！？!?〜~ー・\s「」『』♡♪]/g;
/** 記号・伸ばし・語尾の小さい「っ」を外した形 */
const bare = (x: string): string => x.replace(PUNCT, '').replace(/[ぁぃぅぇぉ]/g, (c) => ({ ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お' })[c]!).replace(/[っッ]+$/, '');
interface Phrase { w: string; end: string }
/** 読点・句点ごとの区切り。end は直後の記号のまとまり */
function phrases(text: string): Phrase[] {
  const out: Phrase[] = [];
  const re = /([^…、。，．！？!?〜~\s「」『』♡♪]+)([…、。，．！？!?〜~ー\s「」『』♡♪]*)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ w: bare(m[1]), end: m[2] });
  return out.filter((p) => p.w);
}
const firstSentence = (text: string): string => /^[…\s「]*[^。！？!?]*[。！？!?…]*/.exec(text)?.[0] ?? text;

/**
 * 出だしの感嘆・呼びかけの「同じ音の仲間」。仲間が同じなら、声と文の出だしは同じ言葉に聞こえる。
 * 語尾が「？」の時と違う意味になる物（はあ？・あ？・うん？）は Q を付けて分ける
 */
const FAMILY: [string, RegExp][] = [
  ['ee', /^ええ$/], ['e', /^え+$/], ['uso', /^(うそ|ウソ|嘘)(でしょ)?$/], ['uwa', /^(うわ|うわあ|ううわ|うわわ)$/], ['wa', /^(わ|わあ|わあい)$/],
  ['uo', /^(うお|うおお)$/], ['ott', /^おっと$/], ['oo', /^おお$/], ['o', /^お$/], ['aa', /^ああ$/], ['a', /^あ$/],
  ['araara', /^あらあら$/], ['ara', /^あら$/], ['aramaa', /^(あらま|あらまあ)$/], ['arayada', /^あらやだ$/], ['maa', /^まあ$/],
  ['nn', /^(うん|うんうん)$/], ['n', /^(ん|んん)$/], ['fumu', /^ふむ$/], ['etto', /^(えっと|えと|ええと|えっとね|えっとえっと)$/], ['sate', /^さて$/],
  ['hai', /^はい$/], ['ou', /^おう$/], ['umu', /^うむ$/], ['so', /^(そう|そうね|そうねえ)$/], ['sodesu', /^そうですね$/], ['sokka', /^(そっか|そっかあ|そうか|そうですか)$/],
  ['hee', /^(へえ|へ|へええ)$/], ['fuun', /^(ふうん|ふん|ふうむ)$/], ['hou', /^ほう$/], ['hohou', /^ほほう$/], ['naruhodo', /^なるほど(ね|な|ねえ)?$/],
  ['fufu', /^(ふふ|うふふ|んふ|ふふふ|うふふふ|うふ)$/], ['fufun', /^(ふふん|ふっふん|ふふうん)$/], ['hehe', /^(へへ|へへへ|えへへ|えへ|へへん)$/], ['haha', /^(はは|ははは|あはは|あははは|あっはっは|はっはっは)$/], ['gaha', /^(がはは|がははは|がっはっは)$/],
  ['fu', /^ふ$/], ['ha', /^は$/], ['haa', /^(はあ|はああ)$/], ['mou', /^もう$/], ['mu', /^(む|むう|むうう)$/], ['chi', /^ち$/], ['kuso', /^(くそ|くっそ)$/],
  ['oi', /^(おい|おいおい)$/], ['mattaku', /^まったく(もう)?$/], ['nee', /^(ねえ|ね|ねえねえ|ねねえ)$/], ['naa', /^(なあ|なあなあ)$/],
  ['ano', /^(あの|あのさ|あのね|あのう|あのですね)$/], ['uu', /^うう$/], ['acha', /^あちゃ$/], ['yoshi', /^(よし|よっし)$/], ['yossha', /^(よっしゃ|っしゃ|っしゃあ|よっしゃあ)$/], ['yatta', /^(やった|やったあ)$/], ['yokatta', /^よかった(あ|わ|わあ|ね|わね|わねえ|です)?$/],
  ['arigato', /^ありがとう?(な|ね|よ)?$/], ['arigatop', /^ありがとうございます$/],
  ['maji', /^マジか?$/], ['ya', /^(いや|いやいや|いやあ)$/], ['gomen', /^ごめん(ね|な)?$/], ['masaka', /^まさか$/], ['yareyare', /^やれやれ(だ)?$/], ['hi', /^(ひ|ひい)$/], ['fuhi', /^(ふひ|ふひひ)$/], ['kya', /^きゃあ?$/],
];
/** 「ふーん」「うーん」「んー」のように伸ばしで意味が決まる物は、記号を外す前の形で見る */
function family(raw: string): string | null {
  const t = raw.replace(/^[…\s「（(]+/, '');
  const q = /^[^…、。！!]*[？?]/.test(t) && !/^(えっ?|ええ|う?そ)/.test(t) ? 'Q' : '';
  const head = /^[^…、。，．！？!?\s「」♡♪]+/.exec(t)?.[0] ?? '';
  if (/^(う[ーー〜~]+ん|ん[ー〜~]+|うー+む?)$/.test(head)) return 'uun';
  if (/^(ふ[ー〜~]+ん|ふうん)$/.test(head)) return `fuun${q}`;
  if (/^(あ[ー〜~]+)$/.test(head)) return 'aー';
  if (/^(え[ー〜~]+っ?|ええ[ー〜~]*っ|ぇえ)$/.test(head)) return /[ー〜~]/.test(head) ? 'eー' : 'e';
  if (/^(ふふ[ー〜~]+ん|ふっふ[ー〜~]*ん|へへ[ー〜~]*ん)$/.test(head)) return 'fufun';
  if (/^はぁ/.test(head) && q) return 'haaQ';
  const b = bare(head);
  // 「もう、ほかの人には〜しない」（これ以上は）は、怒った「もう！」と別の言葉
  if (b === 'もう' && /^もう、(?!や|ひど|ばか|バカ|知ら|な[にん]|びっくり|意地悪|いじわる)/.test(t)) return null;
  for (const [f, re] of FAMILY) if (re.test(b)) return f === 'haa' || f === 'ha' || f === 'a' || f === 'nn' || f === 'n' || f === 'so' || f === 'hee' || f === 'fuun' || f === 'ee' ? f + q : f;
  return null;
}
/** 音は近いが、並べると別の言葉に聞こえる物どうしは別の仲間のまま。ここは「聞いて違和感が無い」近さだけ */
const NEAR: Record<string, string[]> = { e: ['eー'], 'eー': ['e'], uwa: ['wa'], araara: ['ara'], ara: ['aramaa'], 'aー': ['aa'], aa: ['aー'], fuun: ['hee'], hehe: ['fufu'] };

/** 声と同じ言葉が文の中にもう一度出る（「顔に書いてあるわよ。」＋「今の人、顔に書いてあったわよ」）。二度言って聞こえるので使わない */
const twice = (clip: string, text: string): boolean => phrases(clip).some((p) => p.w.length >= 4 && bare(text).includes(p.w.slice(0, 5)));
/** 打ち消し・とぼけ・逆に問い返す文。頭に「うん。」「ええ。」が付くと食い違う */
const DENY = /^[…「\s]*(いえ|いや|別に|べつに|(な、?|だ、?|み、?)?(なんでも|何でも|大丈夫|見すぎ)|何だ|何よ|なんだよ|なあに|見ないで|そんな見|じろじろ)|いえ、|^[^。]*(見んな|見ましたね|詮索)/;
/** 手で選んだ声を、その台詞の頭に重ねてよいか（別の感嘆で始まる・静かに始まる・打ち消す・同じ言葉が二度出る時はだめ） */
export function agrees(clip: string, text: string): boolean {
  const tf = family(text), cf = family(clip) ?? '';
  if (tf && cf !== tf && !(NEAR[tf] ?? []).includes(cf)) return false;
  if (/^(nn|ee|aa|ou|hai|a|so)$/.test(cf) && (DENY.test(text) || /[？?]$/.test(firstSentence(text)))) return false;
  if (twice(clip, text)) return false;
  return !(/^[「\s]*…/.test(text) && /[！!♡]/.test(clip));
}

// ---------------- 声の側の性質 ----------------

export type HkFeel = 'normal' | 'smile' | 'anger' | 'sad' | 'surprise' | 'think' | 'wary' | 'smirk' | 'laugh' | 'greet' | 'call' | 'any';
const FEEL_OF: [RegExp, HkFeel][] = [
  [/^emo_(normal|smile|anger|sad|surprise|think|wary|smirk)/, 'any'], [/^ans_(accept|thanks|glad)|^crowd_cheer/, 'smile'], [/^ans_down|^crowd_sigh|^cue_cry/, 'sad'], [/^cue_shy/, 'smile'], [/^ans_learn/, 'normal'], [/^ans_refuse/, 'normal'],
  [/^comp_beg/, 'sad'], [/^crowd_surprise/, 'surprise'], [/^crowd_laugh/, 'laugh'], [/^crowd_tease/, 'smirk'], [/^greet_wary|^open_w/, 'wary'], [/^(greet|bye)_/, 'greet'], [/^(call|start|open|tag)_/, 'call'],
];
export function clipFeel(code: string, text = ''): HkFeel {
  // 甘えた言い方・はしゃいだ言い方は、鍵の頭が何でも笑顔の声
  if (/[♡]|いやん|うふふ|えへへ/.test(text) && !/^emo_/.test(code)) return 'smile';
  const m = /^emo_([a-z]+)/.exec(code);
  if (m) return m[1] as HkFeel;
  return FEEL_OF.find(([re]) => re.test(code))?.[1] ?? 'any';
}
/** 恋人の場面だけの声・観客の声などは、台詞の頭には使わない */
const NEVER = /^(love_|crowd_tease)/;
/** 主人公にしか言わない言い方（ほかの人へ向けた台詞の頭には使わない） */
const HERO_ONLY = /相棒|相方|お前|キミ|君|あなた/;

/** 表情の名前（絵の種類は多い）を、声の気持ちに寄せる */
export function feelOf(expr: string | undefined): HkFeel | 'shy' | 'tired' | 'firm' {
  const e = (expr ?? 'normal').replace(/^sp_/, '');
  if (/^(normal|smile|anger|sad|surprise|think|wary|smirk)$/.test(e)) return e as HkFeel;
  if (/^laugh$/.test(e)) return 'laugh';
  if (/^(cry|hurt|lonely|tear)/.test(e)) return 'sad';
  if (/^(pale|fear)/.test(e)) return 'firm';
  if (/^(blush|shy|flustered|dere|smitten)/.test(e)) return 'shy';
  if (/^(tired|exasperated|akire)/.test(e)) return 'tired';
  if (/^(rage|glare)/.test(e)) return 'anger';
  if (/^(dark|sharp|cold)/.test(e)) return 'wary';
  if (/^(devil|charm|sneer|beckon|tease)/.test(e)) return 'smirk';
  if (/^(softsmile|sweet|tender|gentle|sparkle|fawn|puppy|cling|dreamy)/.test(e)) return 'smile';
  return 'firm';
}
/** 出だしが同じ時でも、調子が逆の声（笑顔の台詞に沈んだ「そっか……」など）は使わない */
const CLASH: Record<string, HkFeel[]> = {
  smile: ['sad', 'anger', 'wary'], greet: [], laugh: ['sad', 'anger', 'wary'], shy: ['sad', 'anger', 'wary', 'laugh'], smirk: ['sad', 'anger'],
  sad: ['smile', 'laugh', 'smirk', 'anger'], tired: ['smile', 'laugh', 'smirk'], anger: ['smile', 'laugh', 'smirk', 'sad'], wary: ['smile', 'laugh', 'sad', 'anger'],
  surprise: ['sad', 'anger', 'wary'], think: ['laugh', 'anger'], normal: ['anger', 'sad', 'laugh'], firm: ['laugh', 'smile', 'anger'],
};
const clash = (feel: string, clip: HkFeel): boolean => (CLASH[feel] ?? []).includes(clip);

// ---------------- 台詞の側の中身 ----------------

type Act = 'accept' | 'refuse' | 'thanks' | 'learn' | 'glad' | 'down';
const NEG = /ない|ません|ねえ[。！…]|ねえよ|無理|だめ|嫌|いや[、。…]|違う/;
/** 1 文目がどんな返事か。はっきりしない時は null */
export function actOf(text: string): Act | null {
  const s = firstSentence(text).replace(/^[…\s「]+/, '');
  const ask = /[？?]/.test(s);
  if (!ask && !/(だ|る|い)けど|でも、|けれど|^(た、)?助かった(けど|のは)/.test(s) && /ありがと|感謝(する|します)|恩に着|(^|、)助か(った|りました|ります|るわ|るよ|る[。！])/.test(s) && !/(ありがと[^。]*(って|と)(言|伝))/.test(s)) return 'thanks';
  if (!ask && /断る(?!理由|こと|の|って|とは|人|時|なら)|断り(します|するわ|よ|[。！…])|お断り|遠慮し(とく|ておく|ます|ておきます)|やめ(とく|ておく(?!か)|ておきます)|見送(る(?!の|とは|な)|ります|るわ)|乗れ(ない|ねえ|ません)|乗らない|パス(で|だ|[。！、])|(その|それ)[^。]*(できません|できない|無理(?!が))/.test(s) && !/^\{\w+\}は[^。]*乗らない|と言えば/.test(s)) return 'refuse';
  if (!ask && !NEG.test(s) && /^(いい(です)?(よ|わ|ぜ|わよ|だろう|でしょう|とも)([、。！…]|$)|ええ、[^。]*いいです|乗(った|る)[、。！よわぜ…]?$|乗った|任せ(て|ろ|とけ)([。、！…]|って[。！]|$)|決まり(だ|ね|[、。！])|よし、(乗|成立|決まり)|よかろう|引き受け|受けよう|やろう(ぜ)?[。！])/.test(s)) return 'accept';
  if (!ask && /^(いいこと聞|いい(情報|話|ネタ)(だ|じゃん|ですね|ね|よ|[。！])|興味深い(です|話|わ|[。！])|なるほど)/.test(s)) return 'learn';
  if (!NEG.test(s) && /！/.test(s) && /^(やった|よっしゃ|勝った|最高)/.test(s)) return 'glad';
  if (!ask && /残念(だ(?!が|けど)|です(?!が|けど)|ね|[。…])|負け(た|ちゃった|ました)[。…]|外れ(た(?!ら)|だ)|当てが外れ|だめだった/.test(s) && !/でした？/.test(s)) return 'down';
  return null;
}
/** 出だしの言葉が、返事の意味と同じ物 */
const SAME_ACT: Partial<Record<Act, string[]>> = { thanks: ['arigato', 'arigatop'], refuse: ['ya', 'gomen'], glad: ['yossha', 'yatta', 'yokatta'], learn: ['naruhodo'] };
/** 声の返事のうち、言い切る中身が濃くて、同じ言葉の台詞にしか合わない物 */
const SPECIFIC = /俺に指図|モニカ、|計算|ツキ|借り(は|に|が)|時間の無駄|なにそれ|今回だけ|ちゃんと返す|やろうぜ|やってやる|しょうがない|全部|メモ|大好き|使える|知らなかった|買った|賭け|すべった|もうちょい|どうして|ひどくない|つまんない|うまくいった|結果|そうしましょう|それでい[いこ]|いい流れ|やなこった|や〜だ|いらない|やだ|優しい|やさしい|いい知らせ|いい感じ|やってみ|やります|当て|待って|本当|冗談|覚えておく(ね|から)|なんで|番組|主婦|顔に|想像|見て(た|ま)|嘘|怒/;

type Talk = 'secret' | 'ask' | 'plain';
/** 自分から話し始める台詞の、話の種類。挨拶・叫び・返事のような文は null（呼びかけの声は付けない） */
export function talkOf(text: string): Talk | null {
  // 言いよどみ（「い、いえ」「ご、ごめん」）は、言い直した方の言葉で見る
  const s = text.replace(/^[…\s「]+/, '').replace(/^([ぁ-んァ-ヶ])、\s*(?=\1)/, '').replace(/^ご、ご/, 'ご');
  if (/^(いえ|あっそ|うわ|ひっ|きゃ|知らね|知らな|さあ|まあ|はず|やめ|おはよう|おはよ|こんにちは|こんばんは|お疲れ|おつかれ|おやすみ|ただいま|おかえり|お帰り|いらっしゃい|ようこそ|どうぞ|はい|うん|いや|違|来た|誰|待っ|待て|ほら|見て|見ろ|乾杯|いただき|ごちそう|ごめん|すみません|すまない|悪い|ありがと|でも|だから|だったら|じゃあ|じゃ、|なら|では|それじゃ|でしょ|だろ|ですよね|だよね|だね|ですね|だって|しー|それ(だ|で|な|は|も)|そ(こ|れ)、?は|そう|分か|了解|もちろん|大丈夫|ほんと|本当|マジ|だよな|やるじゃ|だめ|もう謝|まだ待|もう(大丈夫|いい)|いい(よ|わ|ぜ|です|じゃん|の)|よかった|決まり|任せ|乗った|上等|冗談|助か|約束(だ|ね)|行く|行こ|言う|当た|「|どっち|なんで、あなたに|お前に言うこと)/.test(s)) return null;
  if (/^(半分|だいたい|ほぼ)?(正解|当たり|外れ)/.test(s)) return null;
  if (/！/.test(firstSentence(s)) || bare(s).length < 9) return null;
  // いま起きた事への一言（「隣、来てくれたんだ。」「また来たのかよ。」）は、話の切り出しではない
  if (/^(また(来|会|？|\?|!)|二回目|.{0,4}隣(、来|か。|選んで)|両思い|ゼロ|.{0,6}いてくれてる)|(てくれたんだ|のかよ|っすか|かよ)[。…]/.test(firstSentence(s))) return null;
  // 「〇〇さん、ちょっといい？」と、台詞の中で先に呼んでいる
  if (/(ちょっと|少し)、?いい(です)?か?[？?]/.test(firstSentence(s))) return 'plain';
  // 謝る台詞・相手の言葉を受ける台詞（「さっき聞いたよ。」「その噂、誰から？」）は、話の切り出しではない
  if (/悪かった|ごめん|すまな|すみませんでした|申し訳/.test(s) || /^(さっき|もう|前も|前に|今の|(その|あの)(話|噂|言葉|冗談)|.{0,3}(見た|見ました|聞いた|聞きました)[。よわねぜ])/.test(s) || /さっき(も)?聞/.test(s)) return null;
  // 自分から打ち明ける事が、出だしの言葉ではっきりしている台詞だけ。途中に「内緒」「誰にも」がある口止め・問い詰め・からかいは入れない
  if (/^(これ(、|は)?内緒|実は(ね|さ|私|俺|僕|わたし|モニカ|、|…)|ここだけの話|(あなた|君|お前|あんた)にだけ[、。])/.test(s) && !/してもいい|本人に|全国放送|気づいて|聞こえちゃ|妨害者/.test(s)) return 'secret';
  // 頼み・相談を持ちかける台詞だけ
  if (/(組まない(か|かしら)?？|組まないか[。…]?|組まないかしら|組みたいん(です。|だ。)|(と|に)組んでくれ(ない|ませんか|[。…])|手を組んでくれ|相談して(も)?いい|(話|相談|頼み|お願い|提案|聞きたい(こと|事))が(ある|あって|あるん)(?!なら))/.test(s) && !/(少し|ちょっと|今|今、)(いい|付き合)/.test(s)) return 'ask';
  return 'plain';
}
/**
 * 話の中身まで言う切り出しの声。「聞いてほしいことがあって」「あのね、見ちゃったの」「ねえ、知ってた？」は、
 * 続く台詞がまさにその話でないと食い違って聞こえるのに、文の形だけでは見分けられない（12-24 本人の指摘が3度続いた）。
 * 台詞の頭には使わず、字幕も同じ文になる呼びかけ・あいさつの時だけ鳴らす。ここに残すのは、打ち明けと頼みの2つだけ
 */
const START: Record<Talk, RegExp> = {
  secret: /^…*(ここだけの話|内緒|ないしょ|あなたにだけ|お前にだけ|これ、あなたに|あの、実は|実は)/,
  ask: /ちょっといい|少し(だけ)?、?(いい|時間|付き合)|今、?(いい|時間|お時間)|よろしいでしょうか|時間(ある|もら|をくれ|をもら)/,
  plain: /^$/,
};

/** 話の中身に関係なく、ただ声を掛けるだけの物（ねえ・なあ・あのさ・おい） */
const ATTEND = /^(…*(ねえ|ねぇ|なあ|あの|あのさ|あのね|あのですね|おい|えっとね|ねえねえ|ねぇねぇ|なあなあ、ちょっと|ねえ、ちょっと))[…。！〜♡\s]*$/;

/** 話し始めの呼びかけが、台詞の中身と食い違わないか */
function opens(clip: string, text: string, gay: boolean): boolean {
  // 「ちょっと聞いてもいい？」の後は、何かを尋ねる台詞だけ
  if (/聞いても(いい|よ)/.test(clip) && !/[？?]|聞き(たい|ま)/.test(text)) return false;
  // 「聞いて聞いて！」「一つ、気になることが」は、明るい話・気がかりな話だけ
  if (/聞いて聞いて/.test(clip) && !gay) return false;
  // 「実は、ですね。」＋「実は、…」のように、同じ切り出しを二度言わない
  return !(/実は/.test(clip) && /^…*実は/.test(text.trim()));
}
/** 相手の話を受ける言い方（「そっか。」「そりゃ残念だなあ。」）。自分の負けを自分から話し始める台詞には付けない */
const HEARD = /そっか|そうか|そうですか|そう、?ですか|そりゃ|残念(です)?(ね|だな|だね|だった)/;
const ABOUT_YOU = /残念|惜し|ね[ぇえ]?[。…]|(の|ん)(か|だな|だね)[。…]/;

/** 気持ちの声を重ねてはいけない文（笑い・ため息など。1 文ずつの食い違いを防ぐ） */
const NO_LAUGH = /ごめん|すみません|すまな|申し訳|悪かった|つら|辛い|悲し|泣|怖|死|痛|負け(た|ちゃ|ました)|脱落|さみし|寂し|心配|無理し|無理は|元気出|落ち込|残念|許さ|怒|裏切|最後に|お別れ|会えない|できません|ほっとけ/;
const NO_SIGH = /ありがと|おめでと|楽し|嬉し|うれし|よかった|がんば|頑張|元気|大丈夫|ごめん|すみません|すまな|申し訳|おやすみ|お願い|助か|！|怖|信じて|くれ(た|て)|最後が/;
const MUSE = /かな|かしら|だろう|でしょう|どう|迷|難し|考え|悩|分から|分かんな|もし|気になる|不思議|なぜ|なんで|思(う|い|って|え)|気がし|見え|よう(だ|です|ね)/;
const FIRM = /！|(しよう|しましょう|決めた|決めました|ください|くれ|なさい|しろ)[。]?$/;
const STARTLED = /[？?！!]|まさか|本当|ほんと|驚|びっくり|知らなかった|いつの間|どうして|なんで/;
const CONSENT = /^(いい(です)?(よ|わ|ぜ|だろう)|分か(った|りま|って|る)|そう(だ|です|ね|よ|する|しま|かも)|もちろん|大丈夫(だ|です|よ|[。、！])|構わ|かまわ|任せ|了解|お願い|頼(む|んだ|り)|行こ|行きま|やろう|やりま|約束(する|しま|だ|ね|よ)|確かに|たしかに|その通り|そのとおり|それでい)/;

const SOFT: Record<string, RegExp> = {
  smile: /^(ふふ|うふふ|んふ|へへ|えへへ|えへ|へ|ふひ|ふ)$/, smirk: /^(ふふ|うふふ|へへ|ふふん|へへん|ふっふん|ふん|ふひ|ふ|ふっふっふ|ふふうん)$/, laugh: /^(あはは|あははは|はは|ははは|あっはっは|はっはっは|がはは|がっはっは|うふふふ|ふふふ|ふふ|ふひふひひ|ふひ)$/,
  shy: /^(えへへ|へへ|ふふ|ふひ)$/, sad: /^(はあ|うう|ふう|あちゃ)$/, tired: /^(はあ|はああ|やれやれ|やれやれだ|ああ|ふう|まったく|まったくもう)$/, surprise: /^(え|ええ|えええ|わ|うお|うわ|ひ|あら|ええええ|ううわ|えええええ|なんと|おっと|あらやだ)$/,
  think: /^(うん|んん|ん|ふむ|えと|えっと|さて|そうねえ|あ|うんん)$/, anger: /^(もう|む|むう|っ|ち|くそ|くっそ|まったく|まったくもう|んん|はあ|あ|ああ|は)$/, wary: /^(ふうん|ふん|ほう|へえ)$/,
};
/** 気持ちの声に使ってよい鍵（表情 → 一言集の鍵の頭） */
const FEEL_KEYS: Record<string, RegExp> = {
  smile: /^emo_smile/, smirk: /^emo_smirk/, laugh: /^crowd_laugh/, shy: /^emo_smile/, sad: /^emo_sad/, tired: /^crowd_sigh|^emo_anger/, surprise: /^emo_surprise|^crowd_surprise/, think: /^emo_think/, anger: /^emo_anger/, wary: /^emo_wary/,
  normal: /^emo_normal/,
};

/** 「は？」「はあ？」は、言われた事への言い返し。自分から話す台詞や、悲鳴・意気込みには付けない */
const HUH = /^…*は[あぁ]?？/;
const RETORT = /[？?]|うるさ|うっさ|なんで|何|なに|ふざけ|冗談|勝手|違う|関係な|わけ|知ら|(ない|ねえ)(し|から|わ|でしょ|って)|ひど|最悪|やめ/;

/** 台詞に合う一言の候補（同じくらい合う物は全部返す。呼ぶ側が、直前と違う物を選ぶ）。合う物が無ければ null */
export function fitHitokoto(ask: HkAsk, clips0: HkClip[]): HkFit | null {
  const text = ask.text.trim();
  if (!text || /^[（(]/.test(text) || !/[^…。、！？!?〜ー・\s]/.test(text)) return null;
  const feel = feelOf(ask.expr);
  const clips = clips0.filter((c) => !NEVER.test(c.code) && (ask.comp || !c.code.startsWith('comp_')) && (ask.toHero || !HERO_ONLY.test(c.text)));
  const pick = (why: FitWhy, xs: HkClip[]): HkFit | null => (xs.length ? { why, codes: [...new Map(xs.map((c) => [bare(c.text) + /[？?]/.test(c.text), c.code])).values()] } : null);

  // 台詞が「……」で静かに始まる時は、張った声・甘えた声を重ねない（笑顔と驚きは別）
  const quiet = /^[「\s]*…/.test(text) && !/^(smile|surprise|laugh)$/.test(feel);
  // 叫び声（「ええーっ！」「えっ、ウソ!?」）は、驚いた顔か、1文目に「！」がある台詞だけ。
  // 「えー、」と伸ばす台詞には伸ばす声、問い返す「え、〜の？」には短い「えっ!?」もよい
  const loud = feel === 'surprise' || feel === 'anger' || /[！!]/.test(firstSentence(text));
  const long = /^[…\s「]*[えぇ]+っ?[ー〜~]/.test(text), asks = /[？?]/.test(firstSentence(text));
  const shout = (t: string) => (/^[えぇうわひ][^…、。！？!?]*[ーぇァ]っ?[！!]|、.*(？！|！？|!\?|\?!)/.test(t) ? !long : /^[えぇうわひ].*(？！|！？|!\?|\?!)/.test(t) && !asks);
  const cold = /^[…\s「]*ね[えぇ][。、]/.test(text) && !/^(smile|laugh|smirk)$/.test(feel);
  const huhOk = !!ask.reply && RETORT.test(text) && !/^(――|[^。？?]{0,8}！)/.test(text);
  const hush = (c: HkClip) => (quiet && /[！!♡]/.test(c.text)) || (!loud && shout(c.text)) || (HUH.test(c.text) && !huhOk && !/^…*は[あぁ]?？/.test(text))
    // 静かに切り出す「……ねえ。」に、はしゃいだ「ねえねえ」は重ねない
    || (cold && /ねえねえ|ねぇねぇ/.test(c.text) && (quiet || /^[…\s「]*ね[えぇ]。/.test(text)));
  // 悲鳴（「――きゃああっ！」）に、短い声は重ねない
  if (/^[「\s]*――/.test(text)) return null;

  /** 4. 気持ち：表情と文の両方に合う、中身の無い短い声 */
  function moodFit(): HkFit | null {
    const s1 = firstSentence(text);
    // 涙声・照れ声は、その顔の時だけ（1/2 に録る。録るまでは下のため息・笑い）
    const special = /cry|tear/.test(ask.expr ?? '') ? 'cue_cry' : feel === 'shy' ? 'cue_shy' : '';
    const own = special ? clips.filter((c) => c.code.startsWith(special)) : [];
    if (own.length) return pick('feel', own);
    if ((feel === 'smile' || feel === 'smirk' || feel === 'laugh' || feel === 'shy') && NO_LAUGH.test(text)) return null;
    if ((feel === 'sad' || feel === 'tired') && NO_SIGH.test(text)) return null;
    if (feel === 'think' && (!MUSE.test(s1) || FIRM.test(s1))) return null;
    if (feel === 'surprise' && !STARTLED.test(s1)) return null;
    if (feel === 'wary' && !ask.reply) return null;
    if (feel === 'normal' && !(ask.reply && CONSENT.test(s1.replace(/^[…\s]+/, '')) && !NEG.test(s1) && !/[？?]|か[。…]*$/.test(s1))) return null;
    const keys = FEEL_KEYS[feel];
    if (!keys) return null;
    const soft = feel === 'normal' ? /^(うん|はい|ええ|おう|ああ|うむ|あはい)$/ : SOFT[feel];
    const slip = /すべ|失敗|しくじ|負け|間違|外れ|外し|忘れ|こぼ|割/.test(text);
    return pick('feel', clips.filter((c) => keys.test(c.code) && soft.test(bare(c.text)) && !hush(c) && (slip || !/^あちゃ/.test(c.text)) && !(/^(sad|tired)$/.test(feel) && /[？?]/.test(c.text))));
  }

  // 1. 出だしが同じ
  const tp = phrases(text);
  let best = 0;
  let same: HkClip[] = [];
  for (const c of clips) {
    if (hush(c) || /^cue_(cry|shy)/.test(c.code) || clash(feel, clipFeel(c.code, c.text))) continue;
    const cp = phrases(c.text);
    if (!cp.length || cp.length > tp.length) continue;
    if (!cp.every((p, i) => p.w === tp[i].w)) continue;
    // 問いかけと言い切りは別の言葉（「分かった？」と「分かった。」）
    if (/[？?]/.test(cp[cp.length - 1].end) !== /[？?]/.test(tp[cp.length - 1].end) && !family(c.text)) continue;
    const n = cp.reduce((a, p) => a + p.w.length, 0);
    if (cp.length === 1 && family(c.text) !== family(text)) continue;
    if (n > best) { best = n; same = []; }
    if (n === best) same.push(c);
  }
  // 気持ちの合う方を先に（「そうか」の普通の声と沈んだ声が両方ある時）
  const tone = (cs: HkClip[]) => { const m = cs.filter((c) => clipFeel(c.code, c.text) === feel); return m.length ? m : cs; };
  if (ask.wordless) return same.length || family(text) ? null : moodFit();
  if (same.length) return pick('head', tone(same));
  const tf = family(text);
  if (tf) {
    const inFam = (f: string) => clips.filter((c) => !/^cue_(cry|shy)/.test(c.code) && phrases(c.text).length === 1 && family(c.text) === f && !hush(c) && !clash(feel, clipFeel(c.code, c.text)));
    const own = inFam(tf);
    if (own.length) return pick('head', tone(own));
    for (const f of NEAR[tf] ?? []) { const x = inFam(f); if (x.length) return pick('head', tone(x)); }
  }

  // 2. 同じ返事（台詞が別の感嘆で始まる時は、出だしが食い違うので重ねない）
  // ただし、出だしの言葉がその返事そのものの時（「ありがとう、〜」「ごめん、今回はパス」「いや、やめとく」）は重ねてよい
  const said = actOf(text);
  const sameAct = tf && said && SAME_ACT[said]?.includes(tf);
  const act = (tf && !sameAct) || feel === 'surprise' || (feel === 'anger' && actOf(text) !== 'refuse') ? null : actOf(text);
  if (act) {
    // 「乗った」「任せて」は、誘い・頼みごとへの返事だけ（「いいよ、別に」「いいよ、入れよ」には重ねない）
    const deal = /乗|組|賭|勝負|その話|決まり|同盟|成立|やろう|任せ|引き受/.test(text);
    const ride = /乗(る|った|ろう)|組(む|もう|みま)|賭|勝負|決まり|成立/.test(text);
    // しんみりしたお礼（「助かった……。これ、誰にも言うなよ」）に、張った「サンキュー！」は重ねない
    const soft = act === 'thanks' && /^[^。！]*…/.test(text);
    const xs = clips.filter((c) => !(soft && /！/.test(c.text)) && c.code.startsWith(`ans_${act}`) && (act !== 'accept' || (/乗/.test(c.text) ? ride : deal || !/任せ|まかせ/.test(c.text))) && (act !== 'learn' || !/いい(こと|話|情報)|興味深/.test(c.text) || /いい(こと|話|情報)|興味深/.test(text)) && !SPECIFIC.test(c.text) && !(act === 'down' && HEARD.test(c.text) && !ABOUT_YOU.test(text)) && !hush(c) && !clash(feel, act === 'refuse' ? 'normal' : clipFeel(c.code, c.text)));
    if (xs.length) return pick('act', xs);
  }

  if (ask.strict) return null;
  // 沈んだ台詞の話し始めは、「あのさ」より先にため息
  const mood = tf ? null : moodFit();
  if (mood && (feel === 'sad' || feel === 'tired')) return mood;

  // 3. 切り出し
  if (ask.first && !ask.reply && !tf && feel !== 'surprise' && feel !== 'anger') {
    const talk = talkOf(text);
    if (talk) {
      const open = clips.filter((c) => /^(start|call|tag|cue_call)/.test(c.code));
      // 「ねぇねぇ！」「ねえねえ〜♡」のはしゃいだ呼びかけは、明るい台詞だけ
      const gay = /^(smile|laugh|smirk)$/.test(feel) || (feel !== 'sad' && feel !== 'wary' && /[！♡〜♪]/.test(text));
      const xs = open.filter((c) => START[talk].test(c.text) && opens(c.text, text, gay) && !twice(c.text, text) && !hush(c) && !clash(feel, clipFeel(c.code, c.text)));
      const own = xs.filter((c) => c.code.includes(`_${ask.tier ?? 'n'}`));
      if (xs.length) return pick('start', own.length ? own : xs);
      const at = open.filter((c) => opens(c.text, text, gay) && (c.code.startsWith('cue_call') || ATTEND.test(c.text)) && (gay || !/[！♡〜]/.test(c.text)) && !twice(c.text, text) && !hush(c) && !clash(feel, clipFeel(c.code, c.text)));
      if (at.length) return pick('start', at);
    }
  }

  // 4. 気持ち
  return mood;
}

// ---------------- 本人が耳で選んだ声 ----------------

export interface HkPick { who: string; why: string; feel?: string; quiet?: boolean; from: string; to: string | null; answer?: boolean; only?: string; not?: string }
/**
 * 三田さんが聞いて選んだ声への差し替え（data/hk_picks.json、2026-12-25）。選んだ声がその台詞と食い違う時
 *（問いかけの頭に「うん。」、同じ言葉が二度出る など）は、差し替えずに元の声のまま。
 * answer の付いた物は返事の声なので、相手から話し始めた台詞には使わない
 */
export function applyPicks(who: string, ask: HkAsk, fit: HkFit, clips: HkClip[], picks: HkPick[]): HkFit | null {
  let codes = fit.codes;
  for (const p of picks) {
    if (p.who !== who || p.why !== fit.why || !codes.includes(p.from)) continue;
    if (p.feel && feelOf(ask.expr) !== p.feel) continue;
    if (p.quiet && /[！!]/.test(ask.text)) continue;
    if ((p.only && !new RegExp(p.only).test(ask.text)) || (p.not && new RegExp(p.not).test(ask.text))) continue;
    if (p.answer && !ask.reply && !ask.asked) continue;
    if (p.to === null) { codes = codes.filter((c) => c !== p.from); continue; }
    const to = clips.find((c) => c.code === p.to);
    if (!to || !agrees(to.text, ask.text)) continue;
    codes = [...new Set(codes.map((c) => (c === p.from ? to.code : c)))];
  }
  return codes.length ? { why: fit.why, codes } : null;
}

// ---------------- 合う声が無い時の、会話の最初の一言 ----------------

/**
 * 中身の無い、ただのあいさつか（「こんばんは。」「お、どうも。」）。字幕が別の台詞の時に、声だけ先に鳴らしてよいのはこれだけ。
 * 「夜ごはん食べた？」「君か。」のような中身のある言い方は、字幕と食い違って聞こえる
 */
export function plainGreet(clip: string): boolean {
  const t = clip.replace(/[。、！!〜ー…♡っッ\s]/g, '');
  return /^(ああ|あら|やあ|よう?|おう|おす|へへ|ふふ|お|こ|あ)?(おはよう?(ございます)?|こんにちは|こんばんは|や?ほ|どう?も(です|どうも)?|ごきげんよう|お(つか|疲)れ(さまです|さま|さん)?|おす|う?す|やあ|よう?|おう|あら)$/.test(t);
}

/** 相手の話を受ける・考えを言う声。自分から話し始める台詞の頭には付けない（「そうか。」「へえ。」「ちょっと待って。」） */
const RESPONDS = /^…*(そう|そっか|へえ|ふうん|ふーん|なるほど|どう|ちょ|少し|今、|待|本当|ほんと|それ|マジ|嘘|うそ|分か|いい)/;

/**
 * 話しかけた時の最初の台詞に合う一言が無い時、代わりに頭に鳴らしてよい声の鍵（最初の一言は必ず声を出す決まり）。
 * greets＝いまの関係と時間に合うあいさつ、tags＝表情に合う短い声（「ん。」「……はあ。」など）、spare＝沈んだ台詞でどちらも無い時の考えこむ声。
 * 今日もう話した相手にはあいさつを繰り返さない。沈んだ・怒った台詞に、はしゃいだあいさつを重ねない
 */
export function openingFallback(text: string, expr: string | undefined, greeted: boolean, greets: HkClip[], tags: HkClip[], spare: HkClip[] = []): string[] {
  const calm = !/^(normal|smile|laugh|smirk|surprise)$/.test(expr ?? 'normal') || /^[「\s]*…/.test(text);
  const hello = greeted ? [] : greets.filter((c) => plainGreet(c.text) && !(calm && /[！!♡〜]|やっほ|^(へへ|ふふ)/.test(c.text)) && agrees(c.text, text));
  const sound = tags.filter((c) => !RESPONDS.test(c.text) && agrees(c.text, text) && !(NO_SIGH.test(text) && /^…*(はあ|はぁ|ふう|うう|うぅ|あちゃ)/.test(c.text)));
  const [a, b] = feelOf(expr) === 'sad' ? [sound, hello] : [hello, sound];
  if (a.length || b.length) return (a.length ? a : b).map((c) => c.code);
  // 台詞が感嘆や言いよどみで始まる時（「わあ、今日みんなここにいる。」）も、あいさつが先に付くのは自然。台詞の方があいさつなら重ねない
  const plain = greeted || /おかえり|お帰り|おはよ|こんにち|こんばん|お疲れ|おつかれ|ようこそ/.test(text) ? [] : greets.filter((c) => plainGreet(c.text) && !(calm && /[♡〜]|やっほ|^(へへ|ふふ)/.test(c.text)));
  // 沈んだ台詞は、明るいあいさつより考えこむ声（「んー……。」）を先に
  const muse = spare.filter((c) => !RESPONDS.test(c.text));
  return (calm && muse.length && !/！/.test(text) ? muse : plain).map((c) => c.code);
}
