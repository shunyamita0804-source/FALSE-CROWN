import { G } from "../app/game";
import { isArk2 } from "../matches/ark_deduction";
import { arkLegacyGuide } from "./arklegacyguide";
import type { VoicedGuide } from "./voicetut";
import { h, button } from "./dom";
import { ark2RoleCard } from "./games/arkdeduction";
import { ARK2_ROLE, ARK2_ROLES } from "../matches/ark_deduction";
export function arkGuide(): VoicedGuide {
  const slot = G.state?.match;
  if (slot?.id === "ark" && !isArk2(slot.state)) return arkLegacyGuide();
  return {
    name: "PANDEMIC ARK · パンデミック・アーク",
    plainHead: true,
    bg: "quest",
    steps: [
      {
        id: "switches",
        title: "所在確認スイッチと証言",
        text: "スイッチを押すと、実行者・部屋・時刻が全員に通知されます。その場にいた他の人物は公開されません。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "p",
              null,
              "『私は押した。その時、○○もいた』は本人の証言。通知が証明するのは押した本人だけです。感染者も信用を得るために使えますが、自分の居場所も知られます。各探索1人1回・物資不要。",
            ),
          ),
        }),
      },
      {
        id: "private-comms",
        title: "秘密通路と個別通信",
        text: "秘密通路を使えるのは感染者だけ。出口で見られれば、正体を疑う強い根拠になります。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "p",
              null,
              "感染者2人は互いの正体を知っています。端末で現在地・感染操作・狙いを共有し、競技前から相談できます。市民側も競技前と会議中に個別相談できますが、役職の返答は自己申告で、嘘の場合もあります。",
            ),
          ),
        }),
      },
      {
        id: "roles",
        title: "PANDEMIC ARK\nパンデミック・アーク",
        text: "市民7・検査官1 対 感染者2・内通者1。役職は自分だけの秘密。",
        build: () => ({
          el: h(
            "div",
            { class: "ark2-role-list" },
            ARK2_ROLES.map((role) =>
              h(
                "div",
                null,
                ark2RoleCard(role, true),
                h("small", null, ARK2_ROLE[role].ability),
              ),
            ),
          ),
        }),
      },
      {
        id: "search",
        title: "探索3分 · 探す、運ぶ、見届ける",
        text: "大小と形が異なる7部屋を歩き、◇を3秒調べて物資を回収。2個まで持ち、保管室・医務室・温室の▣へ納品します。56個で市民勝利。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "◇ → ♟ → ▣"),
            h(
              "p",
              null,
              "協力物資は2人・3人で同時作業して各2個。1人で12秒かかる物資もあります。医務室は物資1個で感染予防、研究室は入室記録、動力室は妨害復旧。探索中の会話はできません。",
            ),
          ),
        }),
      },
      {
        id: "contact",
        title: "接近には、複数の理由がある",
        text: "感染者は接近して感染、検査官は接近して検査。外から見えるのは「接近操作」だけ。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "感染？　検査？　同行？"),
            h(
              "p",
              null,
              "感染は各探索2回まで、間隔90秒。感染された人は探索終了時に競技内死亡。検査は各探索1回、感染者だけ陽性。",
            ),
          ),
        }),
      },
      {
        id: "meeting",
        title: "会議10分（議論9分 → 匿名投票1分）",
        text: "事実確認1分30秒→質問・反論5分→最終意見2分30秒。生存者はゲームホールへ。全体発信・個別相談で情報を比べ、発言を選んで質問・反論。検査官の騙りも可能です。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "div",
              { class: "ark-guide-hero" },
              "名乗る ／ 伝える ／ 発言に返す",
            ),
            h(
              "p",
              null,
              "最多得票者を追放。同票・棄権最多なら追放なし。感染者全員を追放すれば即、市民勝利。役職カードは他人に見せられません。",
            ),
          ),
        }),
      },
      {
        id: "evidence",
        title: "目撃と申告を区別する",
        text: "「検査官です」は自己申告。「近づいていた」は目撃。どちらも、それだけで正体は確定しません。",
        build: () => {
          let done: (() => void) | undefined;
          const task = new Promise<void>((resolve) => {
            done = resolve;
          });
          const seen = new Set<number>(),
            note = h("p", null, "2つの情報を比べてください。");
          return {
            el: h(
              "div",
              { class: "ark-guide-demo" },
              h(
                "div",
                { class: "row" },
                button("「検査官です」", () => {
                  seen.add(1);
                  note.textContent = "感染者や内通者も、同じ申告ができます。";
                  if (seen.size === 2) done?.();
                }),
                button("相手への接近を目撃", () => {
                  seen.add(2);
                  note.textContent =
                    "接近した事実。検査か感染かは、ほかの証言と照合します。";
                  if (seen.size === 2) done?.();
                }),
              ),
              note,
            ),
            task,
            final: true,
            prompt: "2つの情報を確認してください。",
          };
        },
      },
      {
        id: "score",
        title: "死亡しても、チームの勝利が得点になる",
        text: "陣営勝利100点・役割貢献最大30点・投票最大10点・最終生存10点。最大4ラウンドです。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "div",
              { class: "ark-guide-hero" },
              "勝利100 ＋ 貢献30 ＋ 投票10 ＋ 生存10",
            ),
            h(
              "p",
              null,
              "市民側全滅、または最終投票後も感染者が残ればウイルス側勝利。死亡・追放後は観戦。大会そのものからの脱落ではありません。",
            ),
          ),
        }),
      },
    ],
  };
}
