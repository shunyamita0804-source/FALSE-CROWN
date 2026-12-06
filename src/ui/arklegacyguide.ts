import { t } from "../i18n/i18n";
import type { VoicedGuide } from "./voicetut";
import { h, button } from "./dom";
import { ARK_ROOMS, type ArkRoom } from "../matches/ark_places";
import "./games/ark.css";
export function arkLegacyGuide(): VoicedGuide {
  return {
    name: t("ark.name"),
    plainHead: true,
    bg: "quest",
    steps: [
      {
        id: "walk",
        title: "歩いて、見て、判断する",
        text: "6つのエリアは一枚のマップ。壁の向こうは見えず、窓から一部が見えます。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "♟ → ◉ → ✚ → ⌘"),
            h(
              "p",
              null,
              "目撃は自動でメモへ。知らない場所の人数や役職は分かりません。",
            ),
          ),
        }),
      },
      {
        id: "intel",
        title: "申告と、証拠は違う",
        text: "口では人間と名乗っても、本当とは限りません。端末を見せ合うには相手の同意が必要です。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "「人間」？　→　▣ 確認"),
            h(
              "p",
              null,
              "端末はその時点の役職・感染状態を証明。時間が経てば、感染している可能性も。",
            ),
          ),
        }),
      },
      {
        id: "actions",
        title: "怪しい行動にも、理由がある",
        text: "設備点検と汚染工作は、外から同じ操作に見えます。居場所の説明・目撃・環境検査を照合しましょう。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "⌘ 点検　／　⌘ 工作"),
            h(
              "p",
              null,
              "会話は「情報・協力・追及」。検疫官は1度だけ予防処置。孤独な行動でも治療・脱出を狙えます。",
            ),
          ),
        }),
      },
      {
        id: "escape",
        title: "生き延びる道を選ぶ",
        text: "人間は非感染で3席のポッドへ。感染者は全員感染へ。感染しても素材2個で単独治療を狙えます。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "♟ ♟ ♟ → ↑　　◇＋◇ → ✚"),
            h(
              "p",
              null,
              "各ラウンド：相談20秒・行動160秒・判定10秒・確認10秒。AP6。施錠は行動の最後15秒。",
            ),
          ),
        }),
      },
      {
        id: "practice",
        title: "情報の違いを試す",
        text: "この3つを押し、何が証拠になるか確認してください。",
        build: () => {
          let done: (() => void) | undefined;
          const task = new Promise<void>((resolve) => {
            done = resolve;
          });
          const checked = new Set<string>();
          const note = h(
            "p",
            { class: "ark-guide-caption" },
            "「人間と名乗る」は、それだけでは証拠になりません。",
          );
          const demos = [
            [
              "claim",
              "口頭で「人間」",
              "本人の申告。嘘かもしれないので、発言として記録。",
            ],
            [
              "sight",
              "部屋に入る姿を目撃",
              "その時刻の居場所は事実。感染者かどうかは未確定。",
            ],
            [
              "proof",
              "端末を直接確認",
              "役職と感染状態の確かな証拠。ただし確認時刻に注意。",
            ],
          ];
          return {
            el: h(
              "div",
              { class: "ark-guide-demo" },
              h(
                "div",
                { class: "ark-guide-rooms" },
                demos.map(([key, label, text]) =>
                  button(
                    label,
                    () => {
                      checked.add(key);
                      note.textContent = text;
                      if (checked.size === 3) done?.();
                    },
                    { cls: "ark-guide-card" },
                  ),
                ),
              ),
              note,
            ),
            task,
            final: true,
            prompt: "3つの情報を確認してください。",
          };
        },
      },
      {
        id: "facilities",
        title: "部屋の役割",
        text: "地図を開けば効果をいつでも確認できます。何もしないで相談・休憩する場所もあります。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-rooms" },
            (
              [
                "monitor",
                "medical",
                "control",
                "shelter",
                "isolation",
                "pod",
              ] as ArkRoom[]
            ).map((key) =>
              h(
                "div",
                { class: "ark-guide-card" },
                h(
                  "b",
                  { style: `color:${ARK_ROOMS[key].color}` },
                  `${ARK_ROOMS[key].icon} ${t(`ark.room.${key}`)}`,
                ),
                h("small", null, t(`ark.effect.${key}`)),
              ),
            ),
          ),
        }),
      },
    ],
  };
}
