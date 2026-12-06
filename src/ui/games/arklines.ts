/** Refusals express personal attitudes, never a hidden role. */
import type { CharId } from "../../data/characters";
const refusal: Partial<Record<CharId, string>> = {
  npc_02_kanzaki: "今の情報だけで、そこまで渡す理由はない。",
  npc_03_kurose: "えへへ……まだ、見せるのは少し怖いかな。",
  npc_04_mido: "先に、信用できる条件をそろえよう。",
  npc_05_shiraishi: "断った顔まで、判断の材料にするつもり？",
  npc_06_kiryu: "その情報、いま切るカードじゃない。",
  npc_07_tachibana: "俺だって、一枚くらい手札を残したいさ。",
  npc_08_dojima: "先に、お前の話の裏を取らせてもらう。",
  npc_09_asahina: "さっきの話、覚えてるよ。今は見せない。",
  npc_10_kujo: "全部さらす賭けは、まだ張れない。",
  npc_11_kisaragi: "私の出番を、あなたが決めるの？",
  npc_12_kuze: "興味深い申し出だが、判断の材料が足りない。",
};
export const arkRefusal = (id: CharId) =>
  refusal[id] ?? "見せる必要がある、その根拠を教えて。";
