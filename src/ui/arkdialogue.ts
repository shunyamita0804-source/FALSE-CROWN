/** ARK-only delivery styles. Facts, names and times remain unchanged. Emoji preferences are explicit, never inferred from gender/job. */
import type { CharId } from "../data/characters";
const voices: Record<
  string,
  { report: string; ask: string; yes: string; no: string; chat: string }
> = {
  npc_02_kanzaki: {
    report: "確認できた範囲を整理します。",
    ask: "そこは確かめたいです。",
    yes: "その条件なら合理的です。",
    no: "そのままでは賛成できません。",
    chat: "焦って決める必要はありません。",
  },
  npc_03_kurose: {
    report: "私が分かってるのは、ここまでだよ。",
    ask: "えっと、そこ、聞いてもいい？",
    yes: "うん、一緒に考えよう。",
    no: "ごめん、それはまだ決められないな。",
    chat: "えへへ……少し話せると落ち着くね。",
  },
  npc_04_mido: {
    report: "まず、判断材料を共有しよう。",
    ask: "その話をもう少し詰めたまえ。",
    yes: "いいだろう。役割ははっきりさせよう。",
    no: "その条件では動かんよ。",
    chat: "君がどう動くつもりか、聞いておきたい。",
  },
  npc_05_shiraishi: {
    report: "私が見たことと、推測は分けて話すね。",
    ask: "その時、相手はどんな様子だった？",
    yes: "うん。その理由なら分かるよ。",
    no: "その言い方だと、少し引っかかるな。",
    chat: "言いにくいことなら、ここで聞くよ。",
  },
  npc_06_kiryu: {
    report: "俺の側では、こうなってる。",
    ask: "そこ、もう一段確認しよう。",
    yes: "おけ、その動きなら合わせられる。",
    no: "ちょい待ち。そのプランはまだ危ないじゃん。",
    chat: "落ち着こう。まだ次の一手は選べる。",
  },
  npc_07_tachibana: {
    report: "俺が話せるのはこれだ。",
    ask: "ちょっと待った。そこを聞かせてくれ。",
    yes: "よし、引き受けた。約束は守る。",
    no: "勢いでうんとは言えないな。",
    chat: "俺も余裕たっぷり、とはいかないけどな。",
  },
  npc_08_dojima: {
    report: "裏を取れた話から出す。",
    ask: "それは見た話か、聞いた話か？",
    yes: "その根拠なら動ける。",
    no: "確かめる前には乗れない。",
    chat: "急ぐ時ほど、確認を一つ残しておこう。",
  },
  npc_09_asahina: {
    report: "私が覚えてるのは、こうだよ。",
    ask: "そこ、もう一度聞かせて？",
    yes: "うん。ちゃんと覚えておくね。",
    no: "それは、まだ約束できないな。",
    chat: "話してくれてありがとう。私も少し緊張してる。",
  },
  npc_10_kujo: {
    report: "俺の見てる材料を出す。",
    ask: "その読み、どこまで確かなんだい？",
    yes: "その条件なら、俺も乗る。",
    no: "その話だけでは乗れないぜ。",
    chat: "強気ではいたいけど、無理な勝負は別だな。",
  },
  npc_11_kisaragi: {
    report: "私から話せるのは、ここまでよ。",
    ask: "ねえ、その続きを聞かせて。",
    yes: "いいわ。任せる理由は分かった。",
    no: "ふふ、その頼み方だけでは動かないわ。",
    chat: "少し肩の力を抜いたら？　話くらいは聞くわ。",
  },
  npc_12_kuze: {
    report: "ふむ。観察できた範囲では、こうだよ。",
    ask: "その結論に至った過程を聞かせておくれ。",
    yes: "筋は通っているね。試してみよう。",
    no: "その仮説には、まだ穴があると思う。",
    chat: "同じ状況でも、見方が違うのは興味深いね。",
  },
  npc_15_helena: {
    report: "確認できた事実だけ話すわ。",
    ask: "根拠を聞かせて。",
    yes: "その説明なら納得できるわ。",
    no: "気持ちだけでは賛成できないわ。",
    chat: "用件を一つずつ言って。確認するわ。",
  },
};
/** Owner-specified overrides can be populated without changing game logic. */
export function arkAddress(
  from: CharId,
  to: CharId | undefined,
  label: string,
  privateChat = false,
): string {
  if (!to || from === "hero") return label;
  if (to === "hero")
    return (
      (
        {
          npc_04_mido: "君",
          npc_06_kiryu: "お前",
          npc_07_tachibana: "あんた",
          npc_08_dojima: "君",
          npc_10_kujo: "お前",
          npc_12_kuze: "君",
        } as Record<string, string>
      )[from] ?? "あなた"
    );
  return (
    label +
    (["npc_02_kanzaki", "npc_12_kuze"].includes(from) ||
    (!privateChat && ["npc_03_kurose", "npc_05_shiraishi"].includes(from))
      ? "さん"
      : "")
  );
}
export function arkSpeech(
  id: CharId,
  intent: string,
  body: string,
  privateChat = false,
  seed = 0,
): string {
  if (id === "hero") return body;
  const v = voices[id];
  if (!v) return body;
  let head =
    intent === "accept" || intent === "defend"
      ? v.yes
      : intent === "decline" || intent === "challenge"
        ? v.no
        : intent === "ask" || intent === "request_target"
          ? v.ask
          : intent === "chat"
            ? v.chat
            : v.report;
  if (!privateChat && id === "npc_03_kurose")
    head =
      intent === "report" || intent === "sighting"
        ? "私が分かっているのは、ここまでです。"
        : intent === "ask"
          ? "あの、そこを聞いてもいいですか？"
          : head;
  if (!privateChat && id === "npc_05_shiraishi")
    head =
      intent === "report" || intent === "sighting"
        ? "見たことと推測は、分けてお話ししますね。"
        : intent === "ask"
          ? "少し確認させてください。"
          : head;
  if (id === "npc_08_dojima" && !head.startsWith("……")) head = "……" + head;
  const alternate: Record<string, [string, string]> = {
    npc_02_kanzaki: [
      "前提に矛盾はありません。その方針で進めます。",
      "いまの材料だけでは、根拠が足りません。",
    ],
    npc_03_kurose: [
      "うん、その理由なら私も分かるよ。",
      "むぅ……そのままだと、ちょっと心配だな。",
    ],
    npc_04_mido: [
      "その条件なら評価できる。役割を決めよう。",
      "話を急ぐな。先に条件を詰めたまえ。",
    ],
    npc_05_shiraishi: [
      "ふふ、その説明なら信じる。",
      "その結論だけでは、まだ信じられないわね。",
    ],
    npc_06_kiryu: [
      "おけ。そこは俺も合わせる。",
      "ちょい待ち。そのまま行くのは危ないじゃん。",
    ],
    npc_07_tachibana: [
      "よし、約束な。俺は守るから。",
      "いや、そこは笑ってうなずくところじゃないな。",
    ],
    npc_08_dojima: [
      "……分かった。俺も確かめながら動く。",
      "……まだ半信半疑だ。裏を取らせてくれ。",
    ],
    npc_09_asahina: [
      "うん、ちゃんと覚えてるよ。一緒に考えよ。",
      "そのままだと、少し不安だな。もう一度話して？",
    ],
    npc_10_kujo: [
      "いいね。その条件なら俺も乗るさ。",
      "参ったね。その話だけでは決められないだろ。",
    ],
    npc_11_kisaragi: [
      "ふうん。理由は分かったわ。付き合ってあげる。",
      "あら。私を動かしたいなら、もう少し説明して。",
    ],
    npc_12_kuze: [
      "よろしい。その筋道なら引き受けよう。",
      "ふむ。まだ納得できない点があるね。",
    ],
    npc_15_helena: [
      "いいわ。根拠があるなら乗る。",
      "お断り。根拠が足りないわ。",
    ],
  };
  if (
    seed % 2 &&
    alternate[id] &&
    (intent === "accept" || intent === "decline")
  )
    head = alternate[id][intent === "accept" ? 0 : 1];
  const rough = [
    "npc_06_kiryu",
    "npc_07_tachibana",
    "npc_08_dojima",
    "npc_10_kujo",
  ].includes(id);
  let spoken = rough ? body.replaceAll("私", "俺") : body;
  if (rough)
    spoken = spoken
      .replaceAll("違います。", "違う。")
      .replaceAll("見ました。", "見た。")
      .replaceAll("疑っています。", "疑っている。")
      .replaceAll("説明を信じます。", "説明を信じる。")
      .replaceAll("できていません。", "できていない。")
      .replaceAll("です。", "だ。");
  if (
    id === "npc_09_asahina" ||
    (privateChat && ["npc_03_kurose", "npc_05_shiraishi"].includes(id))
  )
    spoken = spoken
      .replaceAll("見ました。", "見たよ。")
      .replaceAll("疑っています。", "疑ってる。")
      .replaceAll("説明を信じます。", "説明を信じるよ。");
  return `${head}\n${spoken}`;
}
