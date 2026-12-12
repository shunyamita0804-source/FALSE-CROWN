import { G } from "../app/game";
import { isArk2 } from "../matches/ark_deduction";
import { arkLegacyGuide } from "./arklegacyguide";
import type { VoicedGuide } from "./voicetut";
import { h, button } from "./dom";
import { ark2RoleCard } from "./games/arkdeduction";
import { ARK2_ROLE, ARK2_ROLES } from "../matches/ark_deduction";
import { ARKC_ROLE, ARKC_ROLES, isArkChase } from "../matches/ark_chase";
import { arkcRoleCard } from "./games/arkchase";

/** PANDEMIC ARK 新（追いかけっこ版、2026-12-12）の説明。声は無く字幕と図だけ（段階 ID は chase_ で始め、今の ARK の録音と混ぜない） */
function arkChaseGuide(): VoicedGuide {
  const demo = (big: string, text: string) => ({ el: h("div", { class: "ark-guide-demo" }, h("div", { class: "ark-guide-hero" }, big), h("p", null, text)) });
  return {
    name: "PANDEMIC ARK · パンデミック・アーク",
    plainHead: true,
    bg: "quest",
    steps: [
      {
        id: "chase_roles",
        title: "PANDEMIC ARK\n会議のない追いかけっこ",
        text: "黒（殺人鬼2・協力者1）と白（騎士1・市民）。役職は最後まで秘密。",
        build: () => ({ el: h("div", { class: "ark2-role-list" }, ARKC_ROLES.map((role) => h("div", null, arkcRoleCard(role, true), h("small", null, ARKC_ROLE[role].ability)))) }),
      },
      {
        id: "chase_win",
        title: "3分 × 3ラウンド · 生き延びるか、感染させるか",
        text: "白は時間いっぱい生き延びれば勝ち。黒は白を全員感染させるか、時間切れで白の生存を1人以下にすれば勝ち。",
        build: () => demo("逃げる　隠れる　助け合う", "会議も投票もありません。倒れた人はその場に残り、白が近づくと「誰が誰を見つけたか」が全員に発表されます。見つけた人は白と確定。"),
      },
      {
        id: "chase_lock",
        title: "ロックと解除",
        text: "協力者は部屋の入口のランプで部屋をロック（3秒）。白2人が入口の前で3秒かけると解除。",
        build: () => demo("🔵 → 🔴", "ロックされた部屋の白は入口の前へ出されます。黒はロック中も出入りできます。ロック・解除は全員に発表され、解除した人の名前が出ます（ロックした人は出ません）。"),
      },
      {
        id: "chase_tools",
        title: "隠れ場所・鐘・封鎖",
        text: "隠れ場所は最大15秒。動力室の鐘は白だけが各ラウンド1回、殺人鬼の居場所を5秒見せる。ラウンド2・3の始めに部屋が1つずつ封鎖される。",
        build: () => demo("隠れる　鐘　封鎖", "隠れ場所の前を通ると「ガサッ」。調べれば引きずり出せます。殺人鬼が隠れて待ち伏せすることも。鐘を鳴らした人の居場所は全員に知られます。封鎖する部屋は毎回ランダムで、解除できません。"),
      },
      {
        id: "chase_ghost",
        title: "倒れても、まだ終わらない",
        text: "倒れた人は幽霊になり、顔を選んで見守れる。白の仲間を応援すると、足が4秒だけ1.2倍。",
        build: () => demo("👻 応援", "陣営の点は倒れた後も入ります。応援は間隔30秒、同時に2人まで。『近づいて何も起きない＝白』とは限りません。殺人鬼は間隔中のことも、見られていてわざと何もしないこともあります。"),
      },
    ],
  };
}
export function arkGuide(): VoicedGuide {
  const slot = G.state?.match;
  if (slot?.id === "ark" && isArkChase(slot.state)) return arkChaseGuide();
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
              "感染者2人は互いの正体を知り、競技前から作戦を相談できます。会議では赤い「相棒通信」で相談。市民側の個別会話は競技前だけです。",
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
        text: "大小と形が異なる7部屋を歩き、◇を3秒調べて物資を回収。4個まで持ち、保管室・医務室・温室の▣へ納品します。56個で市民勝利。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "◇ → ♟ → ▣"),
            h(
              "p",
              null,
              "協力物資は2人なら各2個、3人なら各3個。1人で12秒かかる物資もあります。医務室は物資1個で感染予防、研究室は入室記録、動力室は妨害復旧。探索中は会話できず、スタンプ（助けて・OK・市民アピール・警戒）だけ出せます。",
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
        title: "会議 約4分（状況 → 議題 → 根回し → 匿名投票）",
        text: "疑いの集まる人から1人ずつ議題に。議題の人は弁明、ほかの人は目撃・検査で主張し、同意・疑問で反応。最後に根回し（約束・お願い・同盟）をして匿名投票。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "div",
              { class: "ark-guide-hero" },
              "主張する ／ 反応する ／ 根回しする",
            ),
            h(
              "p",
              null,
              "探索で見たこと（目撃・秘密通路・検査・スイッチと納品の記録）が主張の材料。嘘もつけます。最多得票者を追放、同票・棄権最多なら追放なし。約束は破れますが、破られた本人は票数のずれで気づくことがあります。",
            ),
          ),
        }),
      },
      {
        id: "evidence",
        title: "目撃と申告を区別する",
        text: "役職・ルート・目撃証言は本人の申告。嘘もありえます。公開スイッチの記録や、自分の目撃と照合してください。",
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
        title: "勝ち負けだけでなく、働きと生き残りも点になる",
        text: "陣営勝利40点・役割貢献最大30点・投票最大10点・生き残ったラウンドごとに3点。最大3ラウンドです。",
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "div",
              { class: "ark-guide-hero" },
              "勝利40 ＋ 貢献30 ＋ 投票10 ＋ 生存 3×ラウンド",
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
