/**
 * NPC の台詞。判断はロジック側で先に確定し、その結果に対応する場面キーの台詞だけを選ぶ。
 * 主データは仕様 v03 の 03_DIALOGUE.json（11人×47件＝517件）。そこに無い場面は補助台詞（EXTRA）を使う。
 * 同じ NPC・場面で直近 3 件は避ける。secret は解放条件を満たした時だけ呼び出し側が指定する。
 */
import dialogue from '../data/dialogue.json';
import type { NpcId } from '../data/characters';
import { Rng } from '../core/rng';
import { clockMinutes } from '../core/clock';
import { sleptLiving } from '../core/lastNight';
import type { GameState } from '../core/types';
import { dataText } from '../i18n/data';
import { getLang, t } from '../i18n/i18n';
import { fixCalls } from './lineCtx';

export type DialogueEvent =
  | 'greeting' | 'alliance_offer' | 'accept' | 'reject_price' | 'reject_principle' | 'counter' | 'info_offer' | 'trust_high' | 'trust_low'
  | 'betrayal_observed' | 'main_win' | 'main_low' | 'prison_before' | 'prison_survive' | 'eliminated' | 'secret' | 'npc_trade' | 'investigate'
  | 'loan_request' | 'repay_refused' | 'gift_received' | 'promise_fulfilled' | 'report_received' | 'plan_request' | 'success_payment'
  | 'day_end' | 'final_before' | 'subgame_invite' | 'hidden_invite' | 'info_uncertain' | 'exit' | 'timeout';

export type ExtraKey = 'smalltalk' | 'propose_nap' | 'pledge_offer' | 'pledge_ok' | 'pledge_offerKnown' | 'pledge_okKnown' | 'tip_give' | 'tip_again' | 'tip_refuse' | 'tip_thanks' | 'hint_yes' | 'hint_no' | 'hint_vague' | 'consult_yes' | 'consult_no' | 'stage_good' | 'stage_bad' | 'coop_cancel' | 'greetWary' | 'refuse' | 'accuseBelieve' | 'accuseDoubt' | 'noInfo' | 'busy' | 'toPrison' | 'greetAgain'
  // 情報を買ってもらった・タダで渡した・買値の対案・買わない、メダルを貸す、遅れた返済を受け取る（2026-11-30。汎用の accept では合わない場面）
  | 'info_bought' | 'info_free' | 'info_counter' | 'info_pass' | 'loan_ok' | 'repay_late'
  // 主人公がメダルを貸した時のお礼、NPC からの同盟・不可侵の持ちかけを受けてもらえた時（2026-11-30 夜。gift_received・trust_high では場面に合わない）
  | 'loan_thanks' | 'offer_taken'
  // 朝のあいさつしか持たない人が、昼・夜に話しかけられた時のあいさつ（greeting の時刻の代わり。2026-12-19 本人「夕方におはよう」）
  | 'greetDay'
  // 相手から近づいて話しかける時の呼びかけ（ねぇねぇ・あのさ。声の callout と同じ文）
  | 'callout';
export type LineKey = DialogueEvent | ExtraKey;

interface Entry { id: string; npcId: string; event: string; text: string; condition: Record<string, unknown> }
const ENTRIES = (dialogue as { entries: Entry[] }).entries;
const TABLE = new Map<string, Entry[]>();
for (const e of ENTRIES) {
  const k = `${e.npcId}:${e.event}`;
  if (!TABLE.has(k)) TABLE.set(k, []);
  TABLE.get(k)!.push(e);
}
export const DIALOGUE_COUNT = ENTRIES.length;

type Lines = Record<ExtraKey, string[]>;
const base: Lines = {
  smalltalk: ['今日の競技、どう思う？'], propose_nap: ['互いに手を出さない。それだけ約束しないか。'], greetWary: ['……何の用？'], greetAgain: ['また会ったね。', 'さっきぶり。'], greetDay: ['どうしたの？'],
  refuse: ['それは断る。'], accuseBelieve: ['……覚えておく。'], accuseDoubt: ['根拠のない話は信じない。'], noInfo: ['今、話せることはない。'],
  busy: ['今は手が離せない。'], toPrison: ['……奈落か。'],
  // 生活中の緩い約束（2026-11-28）
  pledge_offer: ['次のゲーム、同じ場になったら協力しない？', '何が出るかは分からないけど、そのときは組めたらいいな。'],
  pledge_ok: ['うん、次は協力しよう。中身はルールを聞いてから決めよう。', 'いいよ。どんな競技か分かったら、また話そう。'],
  // 今日の競技の説明を聞いた後（ホールの待機など）。「ルールを聞いてから」は言わない（2026-12-04 本人の実機：説明の後なのに「中身はルールを聞いてから」と言った）
  pledge_offerKnown: ['このあとの競技、もし組めそうなら協力しない？', '同じチームになっても、ならなくても、助け合えるところはあると思うんだ。'],
  pledge_okKnown: ['うん、協力しよう。どう助け合うかは、始まってから相談しよう。', 'いいよ。同じチームになれたら心強いし、違っても何かできると思う。'],
  // 作戦時間（ルール説明の後）
  tip_give: ['私のやり方でよければ、教えるよ。'], tip_again: ['それはさっき話したよ。'], tip_refuse: ['自分のやり方は、まだ人に話したくない。', '悪いけど、そこは自分で見つけて。'],
  tip_thanks: ['なるほど、参考にする。'],
  hint_yes: ['ああ、ヒントは買うつもり。'], hint_no: ['ヒントは買わない。自分の力で解く。'], hint_vague: ['さあ、どうだろうね。', 'それは秘密にしておく。'],
  consult_yes: ['いいよ。相談室で話そう。'], consult_no: ['今はやめておく。', 'ごめん、先に話す相手がいる。'],
  stage_good: ['今のは間に合った。いい流れだ。'], stage_bad: ['今のは間に合わなかった。次で取り返す。'],
  coop_cancel: ['……そう。分かった。'],
  info_bought: ['その話、買おう。'], info_free: ['教えてくれてありがとう。覚えておく。'], info_counter: ['その話なら、{x}までだ。'], info_pass: ['その値段では買えない。'], loan_ok: ['いいよ。期限までに返して。'], repay_late: ['遅れたけど、確かに受け取った。'], loan_thanks: ['助かった。期限までに必ず返す。'], offer_taken: ['話が早くて助かる。よろしく。'], callout: ['ねえ、ちょっといい？'],
};

const L: Record<NpcId, Partial<Lines>> = {
  npc_02_kanzaki: {
    pledge_ok: ['いいでしょう。次は協力しましょう。具体的な形は、ルールを見てから計算します。'],
    pledge_okKnown: ['いいでしょう。協力しましょう。どう組むのが得かは、始まってから詰めましょう。'],
    pledge_offerKnown: ['このあとの競技、組める形になったら協力しませんか。期待値は上がるはずです。'],
    busy: ['今は手が離せません。あとにしてください。'],
    coop_cancel: ['……そうですか。分かりました。'],
    greetAgain: ['また会いましたね。続きの話ですか？', '先ほどの話の続きでしょうか。'],
    pledge_offer: ['次の競技で同じ場になったら、組む価値があるか検討しましょう。'],
    greetWary: ['あなたと話す期待値は低いですね。手短にお願いします。'],
    smalltalk: ['この大会の報酬の設計は興味深いですね。協力と裏切りの釣り合う点が、毎日ずれていく。', '毎日一人ずつ減る。単純な引き算ですが、人の判断はそう単純ではありません。', '朝の書斎は静かでいいですね。考えごとに向いています。', '眼鏡にチョークの粉がつくんです。もう、諦めました。', 'あなたは直感派ですか、計算派ですか。組む相手の型は、知っておきたいので。'],
    refuse: ['非合理です。お断りします。'],
    propose_nap: ['お互いに攻撃しない方が、損失は小さい。不可侵を提案します。'],
    noInfo: ['共有するほどの情報は、持っていません。'], accuseBelieve: ['辻褄は合いますね。覚えておきます。'], accuseDoubt: ['証拠がありません。その主張は採用できません。'],
    toPrison: ['……計算外です。でも、まだ終わっていません。'],
    info_bought: ['有益なデータですね。代金に見合います。'], info_free: ['無償で、ですか。……ありがとうございます。推論に組み込んでおきます。'], info_counter: ['その情報の価値は、{x}が妥当です。'], info_pass: ['その値では割に合いません。今回は見送ります。'], loan_ok: ['お貸しします。返済の期限は守ってくださいね。'], repay_late: ['遅れはありましたが、返済は確認しました。'], loan_thanks: ['感謝します。返済の計画は立ててあります。期限までに返しますね。'], offer_taken: ['合理的な判断です。よろしくお願いします。'],
    callout: ['少し、よろしいですか。'],
  },
  npc_03_kurose: {
    pledge_ok: ['はい、次は一緒にがんばりましょう！ 中身はルールを聞いてから決めましょうね。えへへ。'],
    pledge_okKnown: ['はい、協力しましょう！ どう助け合うかは、始まってから相談しましょうね。'],
    pledge_offerKnown: ['このあとの競技、もし組めたら一緒にがんばりませんか？'],
    busy: ['ごめんなさい、今ちょっと手が離せなくて……。'],
    coop_cancel: ['……そうですか。残念です。'],
    greetAgain: ['あ、また会いましたね。えへへ。', 'さっきぶりですね。どうかしました？'],
    pledge_offer: ['次のゲーム、同じ場になったら一緒にがんばりませんか？'],
    greetWary: ['……あなたのやり方、ちょっとこわいです。'],
    smalltalk: ['撮影の時って、何時間も笑顔なんですよ。だから、笑顔には自信あります。えへへ。', 'リビングのケーキ、見ました？ 写真撮りたくなっちゃいました。', '人って、困ってる時ほど笑うんですよね。私、そういうのすぐ分かっちゃうんです。', '見た目で甘く見られがちなんですけど、根性はあるんですよ？', 'ちゃんと食べて、ちゃんと寝る。肌にも勝負にも大事なんです。'],
    refuse: ['ごめんなさい、それはできません。'],
    propose_nap: ['お互いを傷つけないって、約束しませんか？'],
    noInfo: ['今は、特にないです。ごめんなさい。'], accuseBelieve: ['えっ……そんな。気をつけておきます。'], accuseDoubt: ['人を悪く言うお話は、簡単には信じません。'],
    toPrison: ['……大丈夫。まだ笑えますから。'],
    info_bought: ['そんなことがあったんですね……。そのお話、買わせてもらいます。'], info_free: ['タダで教えてくれるんですか？ ありがとうございます。この話、ちゃんと胸にしまっておきますね。'], info_counter: ['うーん、{x}なら買いたいです。だめですか？'], info_pass: ['ごめんなさい、その値段だと手が出ないです。'], loan_ok: ['いいですよ。期限までに返してくださいね？'], repay_late: ['ちょっと遅れちゃいましたけど、返してくれてよかったです。'], loan_thanks: ['ありがとうございます！ 期限までにちゃんと返しますね。'], offer_taken: ['よかった！ よろしくお願いしますね。'],
    callout: ['ねぇねぇ、ちょっといい？'],
  },
  npc_04_mido: {
    pledge_ok: ['よかろう。次は組もう。細かい話はルールが出てからだ。'],
    pledge_okKnown: ['よかろう。手を組もう。段取りは始まってから詰める。'],
    pledge_offerKnown: ['このあとの勝負、組める場面があれば私の側に付け。損はさせん。'],
    busy: ['今は取り込み中だ。あとにしろ。'],
    coop_cancel: ['……ふん、そうか。'],
    greetAgain: ['また君か。用件を聞こう。', 'さっきの続きかね。手短に頼む。'],
    pledge_offer: ['次の勝負、私の側に付く気はないか。中身は後で詰めればいい。'],
    greetWary: ['お前のような奴に貸す耳はないが……金次第だな。'],
    smalltalk: ['メダルを持つ者が場を支配する。大会も経営も同じだ。', '人は恩ではなく利益で動く。覚えておけ。', 'ここの食事は悪くない。料理人の腕は確かだ。', '十億か。使い道はもう決めてある。君はどうだ。', '若いのに度胸があるな。うちの会社に欲しいくらいだ。'],
    refuse: ['話にならん。'],
    propose_nap: ['互いに潰し合うのは無駄だ。手を出すな、私も出さん。'],
    noInfo: ['タダで教える話はない。'], accuseBelieve: ['ほう……使える話だ。'], accuseDoubt: ['証拠もなしに人を動かせると思うな。'],
    toPrison: ['この私が奈落だと……！ 覚えていろ。'],
    info_bought: ['使える情報だ。買い取ろう。'], info_free: ['タダで寄越すとはな。借りにしておこう。'], info_counter: ['その情報なら{x}だ。それ以上は出さん。'], info_pass: ['その値は付けられんな。'], loan_ok: ['貸してやろう。期限は守れよ。'], repay_late: ['遅れたな。だが、返したことは覚えておこう。'], loan_thanks: ['借りておこう。期限までに返す。利子は付けんぞ。'], offer_taken: ['賢明だな。取引成立だ。'],
    callout: ['おい、少し時間をもらおう。'],
  },
  npc_05_shiraishi: {
    pledge_ok: ['いいですよ。次は協力しましょう。どう組むかは、ルールを聞いてからですね。'],
    pledge_okKnown: ['いいですよ。協力しましょう。どう動くかは、始まってから決めましょう。'],
    pledge_offerKnown: ['このあとの競技、組めそうなら協力しませんか？'],
    busy: ['ごめんなさい、今は手が離せないんです。'],
    coop_cancel: ['……そうですか。覚えておきますね。'],
    greetAgain: ['また会いましたね。何か思いついたんですか？', 'さっきぶりですね。'],
    pledge_offer: ['次のゲームで一緒になったら、協力しませんか？'],
    greetWary: ['……あなた、嘘をつくとき瞬きが増えますよね。'],
    smalltalk: ['人が裏切る瞬間って、表情が少しだけ穏やかになるんですよ。知ってました？', 'みんな緊張してますね。私は……わくわくしてます。', '談話室、もう行きました？ 人間観察にちょうどいいソファがあるんです。', 'あなた、嘘をつくとき左を見る癖がありますね。……冗談です。', '甘いもの、好きですか？ 食堂の焼き菓子がおいしいんですよ。'],
    refuse: ['うーん、ごめんなさい。'],
    propose_nap: ['お互い、攻撃しないって約束しません？'],
    noInfo: ['今は内緒です。'], accuseBelieve: ['へえ……興味深いですね。'], accuseDoubt: ['それ、あなたの願望じゃないですか？'],
    toPrison: ['あら、奈落。そちら側も観察してみたかったんです。'],
    info_bought: ['興味深いお話ですね。買わせてもらいます。'], info_free: ['無料で、ですか。……その話をする時のあなたの顔も、覚えておきますね。'], info_counter: ['{x}なら買います。それ以上の価値は、まだ見えないので。'], info_pass: ['うーん、その値段だと見送りますね。'], loan_ok: ['いいですよ。期限は覚えておいてくださいね。'], repay_late: ['遅れましたね。でも、返してくれたことは覚えておきます。'], loan_thanks: ['助かります。期限までに必ずお返ししますね。'], offer_taken: ['ありがとうございます。よろしくお願いしますね。'],
    callout: ['あの、少しお話しできます？'],
  },
  npc_06_kiryu: {
    pledge_ok: ['おう、次は組もうぜ。作戦はルールを見てからな。'],
    pledge_okKnown: ['おう、組もうぜ。細かい作戦は始まってからだ。'],
    pledge_offerKnown: ['このあとの勝負、組めそうなら組もうぜ。'],
    busy: ['わりい、今は手が離せねえ。'],
    coop_cancel: ['……そっか。分かった。'],
    greetAgain: ['お、また来たのか。', 'さっきぶり。どうした？'],
    pledge_offer: ['次の勝負、同じ卓なら組もうぜ。作戦はルールを見てからだ。'],
    greetWary: ['……お前、信用できねえんだよな。'],
    smalltalk: ['どんなゲームにも定石がある。見つけた奴が勝つ。', '負けるのが一番嫌いなんだ。だから勝つまでやる。', '遊戯室、見た？ あとで一局やろうぜ。', '昨日ほとんど寝てない。ルールを考えてたら朝だった。', '大会って、始まる前のこの感じが一番好きなんだよな。'],
    refuse: ['悪いけどパス。'],
    propose_nap: ['お互い攻めない。シンプルにいこう。'],
    noInfo: ['今は特にないな。'], accuseBelieve: ['マジか……覚えとく。'], accuseDoubt: ['証拠もなしに仲間を疑えるかよ。'],
    toPrison: ['くそっ……！ 次は絶対に取り返す。'],
    info_bought: ['いい情報じゃん。買うよ。'], info_free: ['タダでいいの？ サンキュー、その情報は使えそうだ。'], info_counter: ['{x}なら買う。どう？'], info_pass: ['その値段はちょっと高いな。パスで。'], loan_ok: ['いいぜ、貸すよ。期限までに頼むな。'], repay_late: ['遅かったけど、ちゃんと返してくれたな。'], loan_thanks: ['サンキュー、助かる。期限までには返すよ。'], offer_taken: ['話が早いな。よろしく頼むよ。'],
    callout: ['なあ、ちょっといい？'],
  },
  npc_07_tachibana: {
    pledge_ok: ['よし、次は協力しよう。俺、約束だけは守る男だから。中身はルール聞いてからね。'],
    pledge_okKnown: ['よし、組もう。約束は守るよ。どう助け合うかは、始まってから決めよう。'],
    pledge_offerKnown: ['このあとの競技、組めそうならコンビ組もうよ。'],
    busy: ['ごめん、今ちょっと手が離せないんだ。'],
    coop_cancel: ['……そっか。まあ、仕方ないね。'],
    greetAgain: ['お、また会ったね！', 'さっきぶり！ 何か面白い話でもあった？'],
    pledge_offer: ['次のゲーム、同じ場ならコンビ組もうよ。中身はルール聞いてから決めよう。'],
    greetWary: ['……あんたの話は、一回メモしてから聞きたいね。'],
    smalltalk: ['一発屋って言われるけどさ、一発当てた奴しか一発屋にはなれないんだよ。', '場が凍ったら俺を呼んでよ。すべって溶かすのは得意だから。', 'ここの飯、うまいなあ。楽屋弁当とは大違いだ。', '約束は口に出しておく。言った言わないで揉めるのが一番つまらない。', '人の話は最後まで聞く。大事なことは最後に来るからね。'],
    refuse: ['いやー、悪い。それは勘弁してくれ。'],
    propose_nap: ['お互い手を出さない。それで丸く収めよう。'],
    noInfo: ['今は話せることがないなあ。'], accuseBelieve: ['マジか……。覚えとくよ。'], accuseDoubt: ['又聞きの話は、話半分で聞いとくよ。'],
    toPrison: ['奈落送りか……。まあ、どん底なら、あとは上がるだけだ。'],
    info_bought: ['おっ、いい話だね。買った！'], info_free: ['ノーギャラでいいの？ 恩に着るよ。この話は俺の胸にしまっとく。'], info_counter: ['その話なら{x}だな。どう？'], info_pass: ['いやー、その値段じゃ買えないって。'], loan_ok: ['いいよ、貸す。期限だけは口に出して確認しとこう。'], repay_late: ['遅れたけど、返してくれたなら水に流すよ。'], loan_thanks: ['いやー、恩に着る！ 期限までに絶対返すから。'], offer_taken: ['よっしゃ、決まり！ よろしくな。'],
    callout: ['ねぇねぇ、ちょっと聞いてよ。'],
  },
  npc_08_dojima: {
    pledge_ok: ['分かった。次は協力する。中身はルールを聞いてからだ。'],
    pledge_okKnown: ['分かった。協力する。細かいことは始まってから詰める。'],
    pledge_offerKnown: ['このあとの競技、組めるなら手を貸してくれないか。'],
    busy: ['今は無理だ。'],
    coop_cancel: ['……分かった。'],
    greetAgain: ['また来たか。何だ。', 'さっきの続きか。'],
    pledge_offer: ['次の競技で一緒になったら、手を貸してくれないか。'],
    greetWary: ['お前の動きは見ている。妙な真似はするな。'],
    smalltalk: ['人の話は最後まで聞く。癖みたいなもんだ。', '相手の言葉より、手元を見ろ。嘘はだいたいそこに出る。', '朝は走らんと調子が出ない。廊下を何往復かしてきた。', 'ここの飯はうまい。張り込みの弁当とは大違いだ。', '組むなら、裏切らん奴がいい。お前はどうだ。'],
    refuse: ['断る。'],
    propose_nap: ['互いに干渉しない。それでどうだ。'],
    noInfo: ['まだ裏が取れていない。'], accuseBelieve: ['……裏を取ってみる価値はあるな。'], accuseDoubt: ['証拠のない告発は、ただの中傷だ。'],
    toPrison: ['……地下か。調べる手間が省けた。'],
    info_bought: ['貴重な話だ。買わせてもらう。'], info_free: ['タダでいいのか。……分かった、裏を取っておく。'], info_counter: ['まだ裏の取れていない話だ。{x}なら買おう。'], info_pass: ['その値では買えん。'], loan_ok: ['貸そう。期限は守れ。'], repay_late: ['遅れたな。だが、返したことは確かだ。'], loan_thanks: ['恩に着る。期限までには返す。'], offer_taken: ['決まりだな。よろしく頼む。'],
    callout: ['ちょっといいか。'],
  },
  npc_09_asahina: {
    pledge_ok: ['うん、次は協力しようね！ 約束、ちゃんと覚えておくから。'],
    pledge_okKnown: ['うん、協力しようね！ どう助け合うかは、始まってから決めよう。'],
    pledge_offerKnown: ['このあとの競技、組めそうなら協力しようね！'],
    busy: ['ごめんね、今ちょっと手が離せないの。'],
    coop_cancel: ['……そっか。分かった。'],
    greetAgain: ['あ、また会ったね！', 'さっきぶり！ どうしたの？'],
    pledge_offer: ['次のゲーム、一緒だったら協力しようね。'],
    greetWary: ['……あのね、この前の話、私ぜんぶ覚えてるからね。'],
    smalltalk: ['リビングのごはん、昨日と一品だけ違うんだよ。気づいた？', 'みんなの名前と顔、もう全部覚えたよ！', '遊戯室のボードゲーム、あとで一緒にやらない？', '十億円あったら何する？ 私はまず学費かなあ。', '緊張するけど、ちょっと修学旅行みたいで楽しい！'],
    refuse: ['ごめんね、それはちょっと……。'],
    propose_nap: ['お互い攻撃しないって、約束しない？'],
    noInfo: ['今は新しい話、ないんだ。'], accuseBelieve: ['えっ、ほんとに……？ 覚えておくね。'], accuseDoubt: ['それ、前に聞いた話と違うよ。'],
    toPrison: ['う、うそ……奈落……？'],
    info_bought: ['そうなんだ……。教えてくれてありがとう、その話買うよ！'], info_free: ['タダで教えてくれるの？ ありがとう！ ちゃんと覚えておくね。'], info_counter: ['うーん、{x}なら買えるかも。'], info_pass: ['ごめんね、その値段だと買えないや。'], loan_ok: ['いいよ！ 期限までに返してね。'], repay_late: ['ちょっと遅れたけど、返してくれてありがとう。'], loan_thanks: ['ありがとう！ 期限までにちゃんと返すね。'], offer_taken: ['やった、ありがとう！ よろしくね。'],
    callout: ['ねぇねぇ！ ちょっといい？'],
  },
  npc_10_kujo: {
    pledge_ok: ['乗った。次は同じ側に張ろう。中身はルールを見てからだ。'],
    pledge_okKnown: ['乗った。どう張るかは、始まってから決めようぜ。'],
    pledge_offerKnown: ['このあとの勝負、組めるなら同じ側に張らないか。'],
    busy: ['今は勝負の最中だ。あとでな。'],
    coop_cancel: ['……降りるか。分かった。'],
    greetAgain: ['おう、またお前か。', 'さっきの続きか？'],
    pledge_offer: ['次の勝負、同じ場なら一口乗らないか。'],
    greetWary: ['……お前の手は読めてる。'],
    smalltalk: ['勝負は配られた札じゃない。相手にどう見せるかだ。', '運は平等だ。違うのは、張り方と降り方だけさ。', '遊戯室の卓、なかなかいい造りだ。あとで一勝負どうだ。', 'リビングの酒はうまいが、勝負の前は飲まねえ。それが流儀でな。', 'お前、顔に出るタイプだな。直しておけよ。'],
    refuse: ['降りる。'],
    propose_nap: ['お互い見逃す。悪くない手だろう。'],
    noInfo: ['今は伏せておく。'], accuseBelieve: ['へえ……面白い札だ。'], accuseDoubt: ['その話、ブラフだろう。'],
    toPrison: ['へっ……裏目に出たか。'],
    info_bought: ['いいネタだ。買わせてもらうぜ。'], info_free: ['タダでくれるのか。借りができたな。'], info_counter: ['その札なら{x}だな。乗るか？'], info_pass: ['その値じゃ張れねえな。'], loan_ok: ['貸してやる。期限までに返せよ。'], repay_late: ['遅かったな。ま、返したなら文句はねえ。'], loan_thanks: ['助かる。この借りは期限までに返す。'], offer_taken: ['乗ってくれるか。いい張り方だ。'],
    callout: ['よう、ちょっと付き合えよ。'],
  },
  npc_11_kisaragi: {
    pledge_ok: ['いいわ。次は組みましょう。細かいことは、ルールを聞いてから決めればいいわ。'],
    pledge_okKnown: ['いいわ、組みましょう。段取りは、始まってから合わせればいいわ。'],
    pledge_offerKnown: ['このあとの競技、組めるなら私の隣を空けておいてあげる。'],
    busy: ['ごめんなさい、今は手が離せないの。'],
    coop_cancel: ['……そう。惜しいことをするのね、あなた。'],
    greetAgain: ['あら、また会ったわね。', 'さっきぶりね。何かご用？'],
    pledge_offer: ['次の競技、同じ場になったら組んであげてもいいわよ。'],
    greetWary: ['……あなた、私と話す覚悟はあるのかしら。'],
    smalltalk: ['ここの人たち、みんな何かを隠しているわ。あなたは何を隠しているの？', '本当の顔なんて、誰にも見せるものじゃないわ。', '談話室の照明、顔がきれいに見えるの。気に入ったわ。', 'モデルの仕事で鍛えたのは、待つことと立っていることね。ここでも案外役に立つわ。', '朝は白湯を一杯。それだけは、どこにいても欠かさないの。'],
    refuse: ['お断りよ。'],
    propose_nap: ['互いの邪魔はしない。大人の約束よ。'],
    noInfo: ['今は秘密。'], accuseBelieve: ['まあ……面白いお話ね。'], accuseDoubt: ['その話、嘘が下手ね。'],
    toPrison: ['……この私が、あんな所で寝るの？ 冗談でしょう。'],
    info_bought: ['面白いお話ね。買わせていただくわ。'], info_free: ['あら、無償で？ ありがとう。このお話、大事にしまっておくわ。'], info_counter: ['その話なら{x}ね。それ以上は出せないわ。'], info_pass: ['その値段では、買えないわね。'], loan_ok: ['いいわ、貸してあげる。期限は守ってちょうだいね。'], repay_late: ['遅れたわね。でも、返してくれたことは覚えておくわ。'], loan_thanks: ['ありがとう。期限までにはきちんと返すわ。'], offer_taken: ['ふふ、話が分かるのね。よろしく。'],
    callout: ['ねえ、少しよろしくて？'],
  },
  npc_12_kuze: {
    pledge_ok: ['よろしい。次は協力しよう。どう組むかは、ルールを聞いてから考えようではないか。'],
    pledge_okKnown: ['よろしい。協力しよう。手立ては、始まってから一緒に考えようではないか。'],
    pledge_offerKnown: ['このあとの競技、組めるなら知恵を持ち寄ろうではないか。'],
    busy: ['すまないね、今は手が離せないのだよ。'],
    coop_cancel: ['……そうか。承知した。'],
    greetAgain: ['おや、また会ったね。', 'さっきの話の続きかね。'],
    pledge_offer: ['次の競技で一緒になったら、知恵を持ち寄ろうではないか。'],
    greetWary: ['……君の振る舞いは、少々危ういな。'],
    smalltalk: ['この館の様式は三つの時代が混ざっている。建て増しを重ねた証拠だよ。', '若い人と卓を囲むのは久しぶりでね。楽しませてもらっているよ。', '書斎の蔵書はなかなかのものだ。古い棋譜まで揃っている。', '勝ち負けも大事だが、よい勝負をしたいものだね。', 'お茶でもどうかな。考えごとには休憩が要る。'],
    refuse: ['それは遠慮しておこう。'],
    propose_nap: ['互いに手を出さぬ、という約束はどうかな。'],
    noInfo: ['今は語るべきことがない。'], accuseBelieve: ['ふむ……心に留めておこう。'], accuseDoubt: ['根拠なき断定は、学問の敵だよ。'],
    toPrison: ['……これも、巡り合わせか。'],
    info_bought: ['貴重な話をありがとう。対価を払おう。'], info_free: ['無償で教えてくれるとは。ありがとう、心に留めておこう。'], info_counter: ['その知見なら、{x}が相応だろうね。'], info_pass: ['その値では、少々手が出んな。'], loan_ok: ['よかろう、貸そう。期限は守ってくれたまえ。'], repay_late: ['遅れはしたが、返してくれたことに礼を言おう。'], loan_thanks: ['ありがとう、助かるよ。期限までには必ず返そう。'], offer_taken: ['ありがとう。よろしく頼むよ。'],
    callout: ['やあ、少しよいかな。'],
  },
  // ヘレナ（2026-12-02）：理屈と数字。男性には壁、女性には口は冷たいが面倒見がよい。短く言い切る
  npc_15_helena: {
    // 朝の「おはよう」しかない人の、昼・夜のあいさつ（say の時刻の絞り込みで何も残らない時。2026-12-19）
    greetDay: ['こんにちは。用件は手短にね。', 'あら。……話があるなら、聞くわ。', 'こんばんは。夜は判断が鈍るわ。気をつけて。'],
    pledge_ok: ['いいわ。次は協力する。条件は、ルールを聞いてからよ。'],
    pledge_okKnown: ['いいわ。協力する。やり方は、始まってから詰めましょう。'],
    pledge_offerKnown: ['このあとの競技、組めるなら組んでもいいわ。'],
    busy: ['今は無理。あとにして。'],
    coop_cancel: ['……そう。分かったわ。'],
    greetAgain: ['また？ 用件は短くね。', 'さっきも会ったわね。何？'],
    pledge_offer: ['次の競技、同じ場になったら組んでもいいわ。条件は、ルールを聞いてから決める。'],
    greetWary: ['……あなたの話は、裏を取ってからにするわ。'],
    smalltalk: ['感情で決めると、だいたい後で計算が合わなくなるのよ。', 'コーヒーは黒。砂糖を入れると、味の比較ができなくなるもの。', '根拠のない噂ほど、よく広まる。拡散の速さと正しさは関係ないわ。', 'ここの照明、色温度が低すぎる。夜に考えごとをするには向かないわね。', '眠い時の判断は、酔っている時とほとんど変わらないの。早く寝なさい。'],
    refuse: ['お断り。根拠が足りないわ。'],
    propose_nap: ['お互いに手を出さない。それなら、計算が楽になるわ。'],
    noInfo: ['今、渡せるデータはないわ。'], accuseBelieve: ['……そう。筋は通ってるわね。'], accuseDoubt: ['根拠は？ 話はそれからよ。'],
    toPrison: ['……奈落ね。計算外だけど、やり直しはきくわ。'],
    info_bought: ['いいデータね。買うわ。'], info_free: ['ただで？ ……ありがとう。借りは返すわ。'], info_counter: ['その情報なら、{x}が妥当よ。'], info_pass: ['その値段では見合わないわ。'], loan_ok: ['貸すわ。期限は守って。'], repay_late: ['遅れたわね。でも、返したことは記録しておく。'], loan_thanks: ['助かるわ。期限までに、必ず返す。'], offer_taken: ['合理的な判断ね。よろしく。'],
    callout: ['ちょっと。話があるの。'],
  },
  npc_16_yulia: {
    // 朝の「おはよう」しかない人の、昼・夜のあいさつ（say の時刻の絞り込みで何も残らない時。2026-12-19）
    greetDay: ['……あ。どうしたの。', 'こんにちは。……何か用？', 'こんばんは。……静かだね、今。'],
    loan_ok: ['貸す。期限は守って。'], repay_late: ['遅い。……でも、返したのは覚えておく。'], loan_thanks: ['……助かる。必ず返す。'], offer_taken: ['……うん。それでいこう。'],
    pledge_ok: ['うん。次は協力する。中身は、ルールを聞いてから。'], pledge_okKnown: ['分かった。協力する。やり方は、始まってから。'],
    pledge_offerKnown: ['このあと、組める？ 勘だけど、あなたとは合う気がする。'], busy: ['今は無理。あとで。'], coop_cancel: ['……そう。分かった。'],
    greetAgain: ['また会ったね。', 'なに？'], pledge_offer: ['次の競技、同じ場になったら組もう。'], greetWary: ['……ちょっと、警戒してる。'],
    smalltalk: ['月、きれいだったよ。夜、窓から見た。', '勘が、いやな方向に当たる日もある。'],
    refuse: ['それは、やらない。'], propose_nap: ['お互い、手を出さない。それでいい？'], noInfo: ['今は、話すことがない。'],
    accuseBelieve: ['……分かった。信じる。'], accuseDoubt: ['それ、誰から聞いた？'], toPrison: ['……奈落。いやな予感は、してた。'],
    info_bought: ['それ、買う。'], info_free: ['ありがとう。覚えておく。'], info_counter: ['それなら、{x}まで。'], info_pass: ['その値段では、買わない。'],
    callout: ['ねえ。ちょっといい？'],
  },
  npc_17_allen: {
    loan_ok: ['おう、貸すよ。返すのはいつでもいいって……いや、なるべく早めにな。'], repay_late: ['遅えよ！ ……まあ、返してくれたからいいけどさ。'], loan_thanks: ['マジで助かる！ 絶対返すから！'], offer_taken: ['よし、決まりだな！'],
    pledge_ok: ['おう、次は協力しようぜ。中身はルール聞いてからな。'], pledge_okKnown: ['いいね、協力しよう。やり方は始まってから詰めようぜ。'],
    pledge_offerKnown: ['このあとの競技、組めそうなら組まねえ？'], busy: ['悪い、今ちょっと手が離せねえ。'], coop_cancel: ['……そっか。分かった。'],
    greetAgain: ['よっ、また会ったな。', 'お、さっきぶり！'], pledge_offer: ['次の競技、同じ場になったら一緒にやろうぜ。'], greetWary: ['……ちょっと、様子見させてくれ。'],
    smalltalk: ['この番組、昔から全部見てるんだ。今の流れ、見たことある展開だな。', 'ノート、今日で三冊目なんだよ。'],
    refuse: ['悪い、それは乗れねえ。'], propose_nap: ['お互い手は出さない。それなら、どうだ？'], noInfo: ['今は話せることがねえな。'],
    accuseBelieve: ['……分かった。信じる。'], accuseDoubt: ['それ、証拠あんのか？'], toPrison: ['……奈落か。番組で見たまんまだな。'],
    info_bought: ['その話、買った！'], info_free: ['サンキュ。助かる！'], info_counter: ['それなら、{x}かな。'], info_pass: ['その値段だと厳しいな。'],
    callout: ['なあ、ちょっといいか？'],
  },
  npc_18_lance: {
    loan_ok: ['いいよ〜、貸したげる。利子はキミの笑顔ね。'], repay_late: ['遅いじゃん〜。ま、返してくれたからチャラね。'], loan_thanks: ['マジ？ ありがと〜、ちゃんと返すから！'], offer_taken: ['いいね、それでいこ！'],
    pledge_ok: ['いいよー、次は協力しよ。細かいのは、ルール聞いてからね。'], pledge_okKnown: ['オッケー、協力しよ。やり方は始まってからね。'],
    pledge_offerKnown: ['このあとの競技、組めたら楽しそうじゃん？'], busy: ['ごめん、今ちょっと手が離せないんだよね。'], coop_cancel: ['あー、そう。まあ、いいけど。'],
    greetAgain: ['あれ、また会ったね。運命じゃん。', 'お、さっきぶり。'], pledge_offer: ['次の競技、同じ場になったら組もうよ。'], greetWary: ['……ちょっと、様子見していい？'],
    smalltalk: ['髪、ちょっと伸びた？ 切ってあげよっか。', '今日の服、いいじゃん。誰が選んだの？'],
    refuse: ['ごめん、それは無理。'], propose_nap: ['お互い、手は出さない。平和でいこうよ。'], noInfo: ['今は話せることないなー。'],
    accuseBelieve: ['……へえ、そうなんだ。覚えとく。'], accuseDoubt: ['それ、ほんとに？ ちょっと怪しいじゃん。'], toPrison: ['奈落かー。ま、なんとかなるっしょ。'],
    info_bought: ['その話、買った！'], info_free: ['お、ありがと。助かるわ。'], info_counter: ['それなら、{x}でどう？'], info_pass: ['その値段はちょっとなー。'],
    callout: ['ねえねえ、今ちょっといい？'],
  },
  npc_19_celine: {
    loan_ok: ['……いいよ、貸してあげる。ちゃんと返してね？'], repay_late: ['遅〜い。……次から利子つけるからね？'], loan_thanks: ['ありがと♡ ……返すかどうかは、気分しだい。なんてね。'], offer_taken: ['ふふ、決まりね♡'],
    pledge_ok: ['うん、次は協力しよ。ルールを聞いてからね。'], pledge_okKnown: ['いいよ。協力してあげる。やり方は始まってから。'],
    pledge_offerKnown: ['このあとの競技、組んであげてもいいよ？'], busy: ['ごめん、今ちょっと無理。'], coop_cancel: ['ふーん。そう。'],
    greetAgain: ['あ、また会ったね。', 'ふーん、また来たんだ。'], pledge_offer: ['次の競技、同じ場になったら組もうよ。'], greetWary: ['……あなたのこと、まだよく分かんない。'],
    smalltalk: ['ねえ、そのネクタイ、いいじゃん。誰に選んでもらったの？', 'わたしさ、ここで一番かわいくない？ 冗談だよ。……半分は。'],
    refuse: ['やだ。それは、無理。'], propose_nap: ['お互い、手は出さない。ね？'], noInfo: ['今は、教えられることないなー。'],
    accuseBelieve: ['ふーん、そうなんだ。覚えとく。'], accuseDoubt: ['ほんとに？ わたし、すぐ信じない派なんだよね。'], toPrison: ['奈落かぁ。……最悪。でも、使える人はいるかな。'],
    info_bought: ['それ、買う。いくら？'], info_free: ['え、タダで教えてくれるの？ いい子。'], info_counter: ['それなら、{x}かな。'], info_pass: ['その値段じゃ、買わないよ？'],
    callout: ['ねえ、ちょっと来て？'],
  },
  npc_20_marlene: {
    // 朝の「おはよう」しかない人の、昼・夜のあいさつ（say の時刻の絞り込みで何も残らない時。2026-12-19）
    greetDay: ['あら、どうしたの。ちゃんと水分とってる？', 'こんにちは。顔色、悪くないわね。', 'こんばんは。夜ふかしはほどほどにしなさいよ。'],
    loan_ok: ['いいわよ、貸してあげる。ちゃんと期限は守るのよ。'], repay_late: ['遅かったわね。……でも、返しに来たのは偉いわ。'], loan_thanks: ['あら、助かるわ。きちんとお返しするわね。'], offer_taken: ['いいわね、そうしましょう。'],
    pledge_ok: ['いいわよ。次は協力しましょう。中身は、ルールを聞いてからね。'], pledge_okKnown: ['いいわよ。協力しましょう。やり方は始まってからね。'],
    pledge_offerKnown: ['このあとの競技、組めるなら組みましょうよ。'], busy: ['ごめんなさい、今ちょっと手が離せないのよ。'], coop_cancel: ['……そう。分かったわ。'],
    greetAgain: ['あら、また会ったわね。', 'さっきぶりね。ご飯は食べた？'], pledge_offer: ['次の競技、同じ場になったら一緒にやりましょう。'], greetWary: ['……ちょっと、様子を見させてちょうだい。'],
    smalltalk: ['みんな、ちゃんと食べてるかしら。', 'うちの子たち、今ごろ何してるかしらねえ。'],
    refuse: ['ごめんなさいね、それはお断りするわ。'], propose_nap: ['お互い、手は出さない。それがいちばん平和よ。'], noInfo: ['今は、お話しできることがないのよ。'],
    accuseBelieve: ['……そう。覚えておくわ。'], accuseDoubt: ['それ、本当かしら。話半分に聞いておくわね。'], toPrison: ['奈落ね……。大丈夫、慌てない慌てない。'],
    info_bought: ['そのお話、買うわ。'], info_free: ['あら、ありがとう。助かるわ。'], info_counter: ['それなら、{x}でどう？'], info_pass: ['その値段だと、ちょっと厳しいわね。'],
    callout: ['ちょっと、あなた。いいかしら？'],
  },
  // ワット（2026-12-17 本人）：僕・丁寧語。男には下手に出て（昔いじめられた）、裏ではニヤつく。女性が絡むと早口で止まらない。嘘は顔に出る
  npc_24_watt: {
    // 朝の「おはよう」しかない人の、昼・夜のあいさつ（say の時刻の絞り込みで何も残らない時。2026-12-19）
    greetDay: ['あ、ど、どうも……。へへ、何か用ですか？', 'こ、こんにちは……。あ、いえ、ちょうど暇してました。', 'こ、こんばんは……。夜って、なんか落ち着きますよね。'],
    loan_ok: ['へへ、いいですよ、貸します。……期限、ちゃんと覚えてますからね。'], repay_late: ['あ、返ってきた。……三日遅れですね。いえ、何でもないです、へへ。'],
    loan_thanks: ['うわ、助かります、助かります。いやあ、優しいなあ。'], offer_taken: ['ほ、本当ですか。へへ……よろしくお願いします。'],
    pledge_ok: ['はい、はい、協力しましょう。ルールを聞いてから、ですね。'], pledge_okKnown: ['もちろんです。やり方は、始まってから相談させてください。'],
    pledge_offerKnown: ['あの、このあとの競技、組めそうなら……組みません？ 僕、見て覚えるのは得意なんで。'], pledge_offer: ['次の競技、同じ場になったら協力しません？ ……あ、無理にとは言わないです、へへ。'],
    busy: ['あっ、すみません、今ちょっと手が離せなくて……。'], coop_cancel: ['……あ、はい。そうですよね。分かってました。'],
    greetAgain: ['あ、どうも、どうも。さっきぶりです。', 'へへ、また会いましたね。'], greetWary: ['……な、何ですか。僕、何もしてないですよ。'],
    smalltalk: ['ここの照明、色温度がちょっと高いんですよね。肌が青く見えるんですよ。', '推しの子、今日は髪の巻き方がいつもと違いましたね。……いえ、見てただけです。'],
    refuse: ['す、すみません。それは、ちょっと……。'], propose_nap: ['お互い手を出さない、っていうのはどうです？ 僕、強い人とは揉めたくないんで、へへ。'],
    noInfo: ['すみません、今お話しできることは、特にないです。……本当に。'], accuseBelieve: ['……へえ。覚えておきます。'], accuseDoubt: ['それ、見たんですか？ 僕、見てないことは信じないんで。'],
    toPrison: ['な、奈落……。なんで僕ばっかり、こうなるんですか……。'],
    info_bought: ['その話、買います。……へへ。'], info_free: ['えっ、タダでいいんですか。ありがとうございます。……覚えておきます、いろいろ。'], info_counter: ['あの、{x}なら、なんとか……。'], info_pass: ['すみません、その値段は、ちょっと。'],
    callout: ['あ、あの、ちょっといいですか。'],
    tip_give: ['えっと、僕のやり方でよければ。人の手元を見るのだけは得意なので。'], tip_refuse: ['すみません、それはまだ……。へへ、内緒です。'], tip_thanks: ['なるほど……！ メモしておきます。'],
    hint_yes: ['ヒントは買うつもりです。……ほかの人が何を買ったかも、見ておきますけど。'], hint_no: ['ヒントは買わないです。人を見てたほうが、早いので。'],
    stage_good: ['ふひっ……間に合いました。'], stage_bad: ['あああ、間に合わなかった……。なんで……。'],
  },
  // レックス（2026-12-17 本人）：俺・お前。力で押せば通ってきた男。短くぶっきらぼう、頭は下げない
  npc_25_rex: {
    loan_ok: ['貸してやる。期限は守れよ。'],
    repay_late: ['遅えんだよ。……まあ、返したならいい。'],
    loan_thanks: ['おう、助かる。借りは返す。'],
    offer_taken: ['決まりだな。'],
    pledge_ok: ['おう、組むぞ。ルール聞いてからな。'],
    pledge_okKnown: ['当たり前だ。やり方は始まってから決める。'],
    pledge_offerKnown: ['次の競技、俺と組め。腕っぷしなら負けねえ。'],
    pledge_offer: ['次、同じ場になったら組むぞ。いいよな？'],
    busy: ['今は手ぇ離せねえ。あとにしろ。'],
    coop_cancel: ['……そうかよ。勝手にしろ。'],
    greetAgain: ['また会ったな。', 'おう、まだいたのか。'],
    greetWary: ['……何だよ。用がねえなら行け。'],
    smalltalk: ['ここの飯、量が少ねえんだよな。現場なら倍は食う。', '腕がなまる。ここ、壊していいもんが何もねえ。'],
    refuse: ['断る。'],
    propose_nap: ['お互い手ぇ出さねえ。それでどうだ。'],
    noInfo: ['話すことはねえよ。'],
    accuseBelieve: ['……へえ。あいつ、そういうやつか。'],
    accuseDoubt: ['証拠は？ ねえなら黙ってろ。'],
    toPrison: ['奈落？ ……上等だよ。'],
    info_bought: ['その話、買った。'],
    info_free: ['タダか。……借りにしとく。'],
    info_counter: ['{x}だ。それ以上は出さねえ。'],
    info_pass: ['高え。いらねえ。'],
    callout: ['おい、ちょっと来い。'],
    tip_give: ['考えるより先に動け。それだけだ。'],
    tip_refuse: ['教えるかよ。'],
    tip_thanks: ['……なるほどな。使わせてもらう。'],
    hint_yes: ['ヒントは買う。紙は読まねえけど、聞くのは早えんだ。'],
    hint_no: ['ヒントなんかいらねえ。'],
    stage_good: ['よし、間に合った。'],
    stage_bad: ['……くそ、間に合わねえ。'],
  },
  // モニカ（2026-12-17 本人）：私（甘える時はモニカ）・キミ。表は愛嬌、裏は激怒。「誰にも言わないでね、でも……」
  npc_26_monica: {
    loan_ok: ['いいよ、貸してあげる。……ちゃんと返してね？ 覚えてるからね。'],
    repay_late: ['あ、返ってきた。……二日遅れだね。ううん、なんでもないよっ。'],
    loan_thanks: ['ありがとー！ 助かったあ。キミ、優しいね。'],
    offer_taken: ['ほんと？ やったっ、よろしくね！'],
    pledge_ok: ['うん、組も！ ルール聞いてから、一緒に考えよ？'],
    pledge_okKnown: ['もちろん！ やり方は始まってから決めよ？'],
    pledge_offerKnown: ['ねえ、このあとの競技、モニカと組まない？ 人のこと見るの、得意なの。'],
    pledge_offer: ['次の競技、同じになったら組もうね？ ……約束だよ？'],
    busy: ['ごめんね、今ちょっと前髪直してるの。'],
    coop_cancel: ['……そっか。……うん、分かった。'],
    greetAgain: ['あ、また会えたね！', 'えへへ、また来てくれた。'],
    greetWary: ['……なに？ モニカに何か用？'],
    smalltalk: ['ねえ、ここってカメラいくつあるか知ってる？ モニカ、全部数えたの。', '前髪、今日ちょっと決まってないの。……変じゃない？'],
    refuse: ['ごめんね、それはちょっと……。'],
    propose_nap: ['お互い邪魔しないって、約束しよ？ 指切りね。'],
    noInfo: ['今は、話せることないの。ほんとだよ？'],
    accuseBelieve: ['……やっぱり！ モニカもそう思ってたの。'],
    accuseDoubt: ['それ、ほんと？ 誰から聞いたの？'],
    toPrison: ['奈落……？ やだ、モニカ、こんなとこ映りたくない……。'],
    info_bought: ['その話、買う！ ……二人だけの秘密ね。'],
    info_free: ['えっ、タダでいいの？ ありがと、大好き！'],
    info_counter: ['{x}なら、いいよ？'],
    info_pass: ['ごめん、その値段はむり……。'],
    callout: ['ねえねえ、ちょっといい？'],
    tip_give: ['相手の目線を見るといいよ。嘘つく人って、一回カメラ見るの。'],
    tip_refuse: ['それはひみつー。'],
    tip_thanks: ['なるほど！ メモしとく！'],
    hint_yes: ['ヒントは買うよ。……誰が何買ったかも、見とくけどね。'],
    hint_no: ['ヒントはいらないかな。人を見てたほうが早いもん。'],
    stage_good: ['間に合ったあ！ 見てた？'],
    stage_bad: ['……なんで。なんで間に合わないの。'],
  },
  // 2 周目の 4 人（2026-12-23）
  npc_02_julius: {
    loan_ok: ['貸す。期限だけ決めてくれ。'], repay_late: ['遅かったな。……理由は聞かない。受け取った。'], loan_thanks: ['助かった。返す日は、もう決めてある。'],
    offer_taken: ['決まりだな。言った通りにする。'], pledge_ok: ['いい。次は手を貸す。中身は、ルールを聞いてからだ。'], pledge_okKnown: ['いいだろう。やり方は、始まってから短く伝える。'],
    pledge_offer: ['次の競技、同じ場になったら組みたい。'], pledge_offerKnown: ['このあと、組めるなら組みたい。君の声は聞き取りやすい。'], busy: ['今は、手が離せない。'],
    coop_cancel: ['そうか。……分かった。'], greetAgain: ['君か。また会ったな。', '……まだ、何かあるのか。'], greetWary: ['……用件だけ、頼む。'],
    greetDay: ['君か。どうした。', '……ああ。こんばんは。'], smalltalk: ['昨日の夕食の貼り紙、数字の並びが変わっていた。……意味はないらしい。', '静かな椅子を見つけた。場所は、教えない。'], refuse: ['それは、できない。'],
    propose_nap: ['お互い、手を出さない。書面はいらない。'], noInfo: ['今は、話せることがない。'], accuseBelieve: ['……そうか。声は、揺れていないな。'],
    accuseDoubt: ['違う話が混ざっている。三つ目からだ。'], toPrison: ['……奈落棟か。あそこの方が、静かかもしれないな。'], info_bought: ['買おう。その話は、筋が通っている。'],
    info_free: ['ありがとう。……代わりに何か要るなら、言ってくれ。'], info_counter: ['{x}なら払う。それ以上は出さない。'], info_pass: ['今回は買わない。'],
    callout: ['少し、いいか。'], tip_give: ['私のやり方でいいなら話す。一度しか言わない。'], tip_again: ['さっき話した通りだ。'],
    tip_refuse: ['それは話せない。理由も、話せない。'], tip_thanks: ['……なるほど。覚えておく。'], hint_yes: ['ヒントは買う。迷っている時間の方が高い。'],
    hint_no: ['買わない。足りている。'], hint_vague: ['……聞かれると思っていた。答えない。'], consult_yes: ['相談室へ行こう。人の少ない方がいい。'],
    consult_no: ['今はやめておく。'], stage_good: ['間に合った。次へ行こう。'], stage_bad: ['遅れた。……次は、先に動く。'],
  },
  npc_21_noir: {
    loan_ok: ['いいわ。返す日を、先に決めましょう。'], repay_late: ['遅かったわね。……返ってきたことは、覚えておくわ。'], loan_thanks: ['ありがとう。借りたままにはしないわ。'],
    offer_taken: ['ええ、決まりね。後悔はさせないわ。'], pledge_ok: ['ええ、次は協力しましょう。中身は、ルールを聞いてから。'], pledge_okKnown: ['いいわ。やり方は、始まってから詰めましょう。'],
    pledge_offer: ['次の競技、同じ場になったら組まない？ 悪い話ではないはずよ。'], pledge_offerKnown: ['このあと、組めるなら組みたいわ。……妹には、私から話しておく。'], busy: ['今は手が離せないの。'],
    coop_cancel: ['……そう。分かったわ。'], greetAgain: ['あら、さっきも会ったわね。', 'また来たの。……いいわよ、別に。'], greetWary: ['……先に、用件を聞かせて。'],
    greetDay: ['こんにちは。何かあった？', 'こんばんは。……まだ起きていたのね。'], smalltalk: ['妹が、また私のコーヒーに砂糖を入れたの。……何年続けるつもりかしら。', 'この館の時計、一つだけ二分遅れているわ。気づいた？'], refuse: ['お断りするわ。'],
    propose_nap: ['お互いに手を出さない。それだけ、先に決めておきましょう。'], noInfo: ['今は、話せることがないわ。'], accuseBelieve: ['……分かったわ。もう一度、考え直してみる。'],
    accuseDoubt: ['その話、順番がおかしいわ。最初から聞かせて。'], toPrison: ['奈落棟ね。……負けたのだから、当然よ。'], info_bought: ['その話、買うわ。'],
    info_free: ['助かるわ。……今度は、私から話すわね。'], info_counter: ['{x}なら払うわ。そこから先は、お断り。'], info_pass: ['その値段では、買えないわ。'],
    callout: ['少し、いいかしら。'], tip_give: ['私のやり方でよければ、話すわ。'], tip_again: ['さっき話したでしょう。……聞いていなかったの？'],
    tip_refuse: ['それは教えられないわ。まだ、勝負の途中だもの。'], tip_thanks: ['なるほどね。参考にするわ。'], hint_yes: ['ヒントは買うわ。意地を張る場面ではないもの。'],
    hint_no: ['買わないわ。もう少し、自分で考えたいの。'], hint_vague: ['さあ。どちらだと思う？'], consult_yes: ['いいわ。相談室へ行きましょう。'],
    consult_no: ['今回はやめておくわ。先に話す相手がいるの。'], stage_good: ['間に合ったわね。この調子で。'], stage_bad: ['間に合わなかったわ。……どこで止まったか、もう分かっている。'],
  },
  npc_22_niveal: {
    loan_ok: ['いいわよ、貸してあげる。その代わり、私のお願いも一つ聞いてね？'], repay_late: ['遅いじゃない。……もう返ってこないかと思ったわ。'], loan_thanks: ['ありがとう。ふふっ、借りができちゃった。'],
    offer_taken: ['やった。じゃあ、今から仲間ね？'], pledge_ok: ['いいわよ、次は協力しましょ。でもルールを聞くまでは内緒ね？'], pledge_okKnown: ['いいわ。やり方は、始まってから耳打ちしてあげる。'],
    pledge_offer: ['ねえ、次の競技、同じになったら私と組まない？ 退屈はさせないわよ。'], pledge_offerKnown: ['このあと、私と組みたい人は？ ……はい、あなたに決まり。'], busy: ['ごめんね、今は手が離せないの。後でいい？'],
    coop_cancel: ['……ふーん。そうなの。'], greetAgain: ['あら、また会ったわね。追いかけてきたの？', 'ふふっ、また来た。'], greetWary: ['……何かしら。今、ちょっと警戒してるの。'],
    greetDay: ['こんにちは。ねえ、暇なの？', 'こんばんは。こんな時間に、誰を探してるの？'], smalltalk: ['お姉様ったら、寝起きは三分くらい無言なのよ。可愛いでしょ？', 'マカロンの色、どれが好き？ ……私は、人が選ばなかった色。'], refuse: ['だーめ。それは聞けないわ。'],
    propose_nap: ['お互いに手は出さない。ね、それならいいでしょ？'], noInfo: ['今は話せること、ないの。残念ね？'], accuseBelieve: ['……へえ。そうだったの。信じてあげる。'],
    accuseDoubt: ['それ、本当？ 顔が少し赤いわよ？'], toPrison: ['奈落棟？ ……やだ、お姉様に笑われちゃう。'], info_bought: ['面白そう。その話、買うわ。'],
    info_free: ['ただでいいの？ ……優しいのね、今日は。'], info_counter: ['うーん、{x}ならいいわよ？ それ以上は、だめ。'], info_pass: ['高いわよ、それ。買わなーい。'],
    callout: ['ねえ、ちょっといい？'], tip_give: ['いいわよ、教えてあげる。特別よ？'], tip_again: ['さっき言ったじゃない。私の顔ばかり見てた？'],
    tip_refuse: ['内緒。勝ったら教えてあげる。'], tip_thanks: ['へえ、いいこと聞いちゃった。'], hint_yes: ['買うわよ。悩むより、早いもの。'],
    hint_no: ['買わないわ。答えを見ながら遊んでも、つまらないでしょ？'], hint_vague: ['ふふっ、どっちだと思う？'], consult_yes: ['いいわよ。内緒話なら、大好き。'],
    consult_no: ['ごめんね、先約があるの。'], stage_good: ['ほら、間に合った。見ててくれた？'], stage_bad: ['あーん、もう少しだったのに。次よ、次。'],
  },
  npc_23_sebastian: {
    loan_ok: ['いいぞ、持っていけ。返すのは、期限までにな。'], repay_late: ['おお、返ってきたか。遅れた理由は、面白ければ許す。'], loan_thanks: ['助かった。期限までに必ず返すよ。'],
    offer_taken: ['よし、乗った。よろしく頼む。'], pledge_ok: ['いいぞ、次は手を貸す。どうやるかは、ルールを聞いてからだ。'], pledge_okKnown: ['いいだろう。細かい話は、始まってからだな。'],
    pledge_offer: ['次の競技、同じ場になったら組もう。お前と考えると、早い。'], pledge_offerKnown: ['このあと、組めるなら組まないか。一人で解くのは飽きてきた。'], busy: ['悪い、今は手が離せないんだ。'],
    coop_cancel: ['そうか。……分かった、気にするな。'], greetAgain: ['お、また会ったな。', 'なんだ、もう俺が恋しくなったか？'], greetWary: ['……ん。何か、裏がありそうな顔だな。'],
    greetDay: ['よう。いい所に来たな。', 'おう、こんばんは。まだ寝るには早いか。'], smalltalk: ['廊下の壺、花びらの数が左右で違うんだ。……見に行くか？', 'この前、目玉焼きに挑戦した。……黒かったよ。'], refuse: ['悪いが、それは断る。'],
    propose_nap: ['お互い手は出さない。その方が、後の勝負が楽しみだ。'], noInfo: ['今は話せることがないな。'], accuseBelieve: ['……そうか。信じよう。'],
    accuseDoubt: ['待て。その話、一か所だけ合わないぞ。'], toPrison: ['奈落棟か。……ははっ、行ったことがない場所は、嫌いじゃない。'], info_bought: ['その話、買った。'],
    info_free: ['ただでいいのか？ 気前がいいな。ありがとう。'], info_counter: ['{x}までなら出そう。どうだ？'], info_pass: ['いや、その値段なら自分で調べるよ。'],
    callout: ['なあ、ちょっといいか。'], tip_give: ['いいぞ、俺のやり方でよければな。'], tip_again: ['それはさっき話したぞ。もう一度か？'],
    tip_refuse: ['悪いな、それは言えない。勝負の後で教えるよ。'], tip_thanks: ['ほう……なるほど。そいつは知らなかった。'], hint_yes: ['買うよ。使える物は使う主義だ。'],
    hint_no: ['買わない。解けそうな時が、一番楽しいんだ。'], hint_vague: ['さて、どっちかな。'], consult_yes: ['いいぞ。相談室に行こう。'],
    consult_no: ['すまん、先に話す約束がある。'], stage_good: ['よし、間に合った。いいぞ。'], stage_bad: ['……間に合わなかったか。次は取り返す。'],
  },

};


function esc(s: string): string {
  return s.replace(/[<>&]/g, (c) => ({ '<': '＜', '>': '＞', '&': '＆' })[c] ?? c);
}

/**
 * 台詞を選ぶ。state を渡すと使用履歴（直近3件を避ける）を保存する。
 * {name} は相手の呼び名、{x} は可変部分（金額など）。
 */
/** 今日の競技の説明をもう聞いた（説明・作戦・競技の間）。生活の緩い約束の言い方を変える */
const RULES_KNOWN = new Set(['rules', 'strategy', 'main']);
export function say(state: GameState | null, id: NpcId, key: LineKey, vars: { name?: string; x?: string } = {}): string {
  if ((key === 'pledge_offer' || key === 'pledge_ok') && state && RULES_KNOWN.has(String(state.phase))) key = `${key}Known` as ExtraKey;
  const entries = TABLE.get(`${id}:${key}`);
  let pool: { id: string; text: string; tk?: string }[];
  if (entries?.length) pool = entries;
  else {
    const own = L[id]?.[key as ExtraKey];
    const arr = own ?? base[key as ExtraKey] ?? ['……。'];
    pool = arr.map((text, i) => ({ id: `${id}.${key}.x${i}`, text, tk: `${own ? id : 'base'}.${key}.${i}` }));
  }
  // 時刻の合わない台詞は避ける（夜の「おはよう」など。2026-11-30 夜の点検）。合う台詞が無ければそのまま
  if (state?.phase) {
    const hour = clockMinutes(state) / 60;
    const fit = pool.filter((e) => timeFits(e.text, hour));
    if (fit.length) pool = fit;
    // あいさつが朝の言い方しかない人（ヘレナ・ユリア・マレーネ・ワット）は、昼・夜の言い方に替える（2026-12-19 本人：DAY1 の夕方にユリアが「おはよう」）
    else if (key === 'greeting') {
      const own = L[id]?.greetDay;
      const alt = (own ?? base.greetDay).map((text, i) => ({ id: `${id}.greetDay.x${i}`, text, tk: `${own ? id : 'base'}.greetDay.${i}` })).filter((e) => timeFits(e.text, hour));
      if (alt.length) pool = alt;
    }
  }
  // DAY1 のクラウン・マッチの前（館の中をまだ見ていない・食事もまだ）：昨日・館の部屋・食事の話は避ける（2026-12-04 本人「全部点検」）
  if (state && state.day === 1 && !state.today?.mainRanking) {
    const fit = pool.filter((e) => firstMorningFits(e.text));
    if (fit.length) pool = fit;
  }
  // 館でまだ食べていない（DAY1 の夕食の前）のに「ここの飯はうまい」、館で一晩も越していないのに「毎日ずれていく」などを避ける（2026-12-06）
  if (state?.phase) {
    const fit = pool.filter((e) => stayFits(e.text, state));
    if (fit.length) pool = fit;
  }
  // 奈落棟にいる人は、生活棟の部屋・食事・窓の話をしない（2026-12-25 通し：共同牢のユリアが「月、きれいだったよ。夜、窓から見た」）
  if (state?.actors?.[id]?.house === 'prison') {
    const fit = pool.filter((e) => !LIVING_TALK.test(e.text));
    if (fit.length) pool = fit;
  }
  // 前の夜を奈落棟で過ごした人は、「昨日の夜、廊下で十分も話してた」と生活棟の廊下の話をしない（2026-12-25 通し）
  if (state?.history && !sleptLiving(state, id)) {
    const fit = pool.filter((e) => !/昨日の夜、廊下/.test(e.text));
    if (fit.length) pool = fit;
  }
  let pick = pool[0];
  if (state) {
    const hk = `${id}:${key}`;
    const hist = (state.lineHist[hk] ??= []);
    const fresh = pool.filter((e) => !hist.includes(e.id));
    const cands = fresh.length ? fresh : pool;
    const rng = Rng.derive(state.seed, `line:${hk}:${state.counter++}`);
    pick = rng.pick(cands);
    hist.push(pick.id);
    while (hist.length > Math.min(3, pool.length - 1)) hist.shift();
  }
  const text = dataText('dialogue', pick.tk ?? pick.id, pick.text);
  const out = text.replace('{name}', esc(vars.name ?? t('name.you'))).replace('{x}', esc(vars.x ?? ''));
  return getLang() === 'ja' ? fixCalls(id, out) : out;
}

/** DAY1 のクラウン・マッチ前に言える台詞か。参加者はまだ生活棟・遊戯室・談話室・書斎を見ておらず、館で一晩も過ごしていない */
export function firstMorningFits(text: string): boolean {
  return !/昨日|昨夜|毎晩|ここに来てから|リビング|遊戯室|談話室|書斎|食堂|ここの食事|ここの飯|往復|ケーキ|焼き菓子/.test(text);
}

/** 前の日・前の夜の話の言葉（DAY1 には言わない。会話の話題 core/approachChat.ts も使う） */
export const PAST_NIGHT = /昨日|昨夜|昨晩|ゆうべ|毎晩|窓から見た|月、きれい/;

/** 生活棟でしか言えない言葉（奈落棟には窓も、廊下も、まともな食事も無い） */
export const LIVING_TALK = /窓から見た|リビング|遊戯室|談話室|書斎|食堂|廊下|夕食の貼り紙|ここの食事は悪くない|ここの飯、うまい|ここの飯はうまい|お茶でも|朝ごはん/;

/** 館で過ごした長さに合うか：館の食事の話は DAY1 の夕食の後から、「昨日と比べて」「毎日ずれていく」は DAY2 から */
export function stayFits(text: string, s: Pick<GameState, 'day' | 'phase' | 'phaseLeft'>): boolean {
  // DAY1 はまだ館で夜を越していない：前の日・前の夜の話はしない（メインマッチの後も。2026-12-19 本人「まだ夜1回も来てない」）
  if (s.day < 2 && PAST_NIGHT.test(text)) return false;
  if (/ここの食事|ここの飯|リビングのごはん/.test(text) && s.day < 2 && clockMinutes(s) < 20 * 60 + 30) return false;
  if (/昨日と|毎日ずれ/.test(text)) return s.day >= 2;
  return true;
}

/** 台詞の中の時刻の言葉が、いまの時刻（時）に合うか */
export function timeFits(text: string, hour: number): boolean {
  if (/おっ?はよ|早いのね/.test(text)) return hour < 11;
  if (/朝の書斎|朝は走らん/.test(text)) return hour >= 5 && hour < 12;
  if (/早く寝なさい|もう寝/.test(text)) return hour >= 19 || hour < 4;
  if (/こんにちは/.test(text)) return hour >= 10 && hour < 18;
  if (/こんばんは|今夜|夜更け/.test(text)) return hour >= 17 || hour < 4;
  if (/往復かしてきた|朝から/.test(text)) return hour < 12;
  return true;
}

/** 点検用：その人のその場面で出うる文（差し込み前・時刻の絞り込み前）。say と同じ順で引く */
export function linePool(id: NpcId, key: LineKey): string[] {
  const entries = TABLE.get(`${id}:${key}`);
  if (entries?.length) return entries.map((e) => e.text);
  return L[id]?.[key as ExtraKey] ?? base[key as ExtraKey] ?? [];
}

export function hasLine(id: NpcId, key: LineKey): boolean {
  return !!TABLE.get(`${id}:${key}`)?.length;
}
