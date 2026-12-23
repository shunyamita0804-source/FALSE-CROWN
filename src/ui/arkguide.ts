import { G } from "../app/game";
import { isArk2 } from "../matches/ark_deduction";
import { arkLegacyGuide } from "./arklegacyguide";
import type { VoicedGuide } from "./voicetut";
import { h, button } from "./dom";
import { ark2RoleCard } from "./games/arkdeduction";
import { ARK2_ROLE, ARK2_ROLES } from "../matches/ark_deduction";
import { ARKC_ROLE, ARKC_ROLES, arkcGames, isArkChase } from "../matches/ark_chase";
import { arkcRoleCard } from "./games/arkchase";

/** PANDEMIC ARK 新（追いかけっこ版、2026-12-12。2 ゲーム制と部屋の仕掛けは 12-23）の説明。声は無く字幕と図だけ（段階 ID は chase_ で始め、今の ARK の録音と混ぜない） */
function arkChaseGuide(): VoicedGuide {
  const demo = (big: string, text: string) => ({ el: h("div", { class: "ark-guide-demo" }, h("div", { class: "ark-guide-hero" }, big), h("p", null, text)) });
  const slot = G.state?.match, two = !slot || !isArkChase(slot.state) || arkcGames(slot.state) > 1;
  const act = (n: string) => `${import.meta.env.BASE_URL}assets/ui/ark/chase/act_${n}_idle.webp`;
  const row = (art: string[], room: string, name: string, text: string) => h("div", { class: "arkc-guide-row" }, h("span", { class: "ic" }, art.map((n) => h("img", { src: act(n), alt: "" }))), h("b", null, room, h("small", null, name)), h("p", null, text));
  return {
    name: "パンデミック・アーク",
    plainHead: true,
    bg: "ark",
    steps: [
      {
        id: "chase_roles",
        title: "パンデミック・アーク\n会議のない追いかけっこ",
        text: "黒（感染者2・協力者1）と白（医師1・市民）。役職はゲームが終わるまで秘密。",
        build: () => ({ el: h("div", { class: "ark2-role-list" }, ARKC_ROLES.map((role) => h("div", null, arkcRoleCard(role, true), h("small", null, ARKC_ROLE[role].ability)))) }),
      },
      {
        id: "chase_win",
        title: two ? "3分 × 3ラウンドを、2ゲーム" : "3分 × 3ラウンド · 生き延びるか、感染させるか",
        text: "白は時間いっぱい生き延びれば勝ち。黒は白を全員感染させるか、時間切れで白の生存を1人以下にすれば勝ち。",
        build: () => two
          ? demo("第1ゲーム　第2ゲーム", "第2ゲームは役職を引き直し、倒れた人も全員復活します。点は2ゲームの合計。倒れた人はその場に残り、白が近づくと「誰が誰を見つけたか」が全員に発表され、札が立ちます。見つけた人は白と確定。")
          : demo("逃げる　隠れる　助け合う", "会議も投票もありません。倒れた人はその場に残り、白が近づくと「誰が誰を見つけたか」が全員に発表されます。見つけた人は白と確定。"),
      },
      {
        id: "chase_lock",
        title: "ロックと解除",
        text: "協力者は部屋の入口のランプで部屋をロック（3秒）。2人が入口の前で3秒かけると解除。",
        build: () => demo("🔵 → 🔴", "ロックされた部屋の白は入口の前へ出されます。黒はロック中も出入りできます。ロック・解除は全員に発表され、解除した人の名前が出ます（ロックした人は出ません）。黒が味方のふりをして解除を手伝うこともあります。"),
      },
      {
        id: "chase_tell",
        title: "怪しい人を、近くの人に知らせる",
        text: "右の丸いアイコンから顔を選ぶ。印は自分だけに見える。知らせた声は4マス以内の人に届く。",
        build: () => demo("「〇〇、怪しいかも」", "聞いた人の頭の上に「！」が出たら信じた合図、「？」は疑っている合図。黒も同じ言葉で嘘をつけます。黒は仲間にだけ見える「狙う」の印も付けられます。"),
      },
      {
        id: "chase_rooms",
        title: "7つの部屋の仕掛け",
        text: "どれも各ラウンド1回、先に使った人だけ。使った後は「使用済み」とだけ出る。誰が使ったかは出ない。",
        build: () => ({ el: h("div", { class: "arkc-guide-rooms" },
          row(["radar"], "保管室", "レーダー", "5秒、全員の位置が点で見える"),
          row(["brew", "drug"], "研究室", "調合台", "白は20秒感染しない抗体。黒は待ち時間がすぐ終わる薬"),
          row(["crystal"], "図書館", "占いの水晶", "1人を選ぶ。白には白か黒か、黒には役職まで"),
          row(["disinfect", "sabotage"], "医務室", "消毒装置", "2人で3秒、20秒この部屋は安全。黒は細工もできる"),
          row(["mist"], "温室", "散水", "15秒、霧で中が見えにくくなる"),
          row(["gather", "scream"], "ラウンジ", "放送", "白は皆を集める。黒は別の部屋からにせの悲鳴"),
          row(["emp", "blackout"], "動力室", "電磁波・停電", "白は感染者を5秒光らせる。黒は15秒の停電"),
        ) }),
      },
      {
        id: "chase_tools",
        title: "隠れ場所と封鎖",
        text: "隠れ場所は最大15秒、姿が見えなくなる。ラウンド2・3の始めに部屋が1つずつ封鎖される。",
        build: () => demo("隠れる　封鎖", "隠れ場所の前を通ると「ガサッ」。調べれば引きずり出せます。感染者が隠れて待ち伏せすることも。封鎖する部屋は毎回ランダムで、そのゲームの間は解除できません。"),
      },
      {
        id: "chase_ghost",
        title: "倒れても、まだ終わらない",
        text: "倒れた人は幽霊になり、顔を選んで見守れる。白の仲間を応援すると、足が4秒だけ1.2倍。",
        build: () => demo("👻 応援", `陣営の点は倒れた後も入ります。応援は間隔30秒、同時に2人まで。${two ? "第2ゲームではまた全員が走れます。" : ""}『近づいて何も起きない＝白』とは限りません。感染者は間隔中のことも、見られていてわざと何もしないこともあります。`),
      },
    ],
  };
}
export function arkGuide(): VoicedGuide {
  const slot = G.state?.match;
  if (slot?.id === "ark" && isArkChase(slot.state)) return arkChaseGuide();
  if (slot?.id === "ark" && !isArk2(slot.state)) return arkLegacyGuide();
  return {
    name: "パンデミック・アーク",
    plainHead: true,
    bg: "ark",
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
        title: "パンデミック・アーク",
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
