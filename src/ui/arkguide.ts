import { G } from "../app/game";
import { isArk2 } from "../matches/ark_deduction";
import { arkLegacyGuide } from "./arklegacyguide";
import type { VoicedGuide } from "./voicetut";
import { h, button } from "./dom";
import { ark2RoleCard } from "./games/arkdeduction";
import { ARK2_ROLE, ARK2_ROLES } from "../matches/ark_deduction";
import { ARKC_POINTS, ARKC_ROLE, ARKC_ROLES, arkcGames, isArkChase } from "../matches/ark_chase";
import { chaseArt } from "./games/arkchaseart";
import { arkcRoleCard } from "./games/arkchase";

/** PANDEMIC ARK 新（追いかけっこ版、2026-12-12。2 ゲーム制と部屋の仕掛けは 12-23）の説明。声は 2027-01-02 に収録（段階 ID は chase_ で始め、今の ARK の録音と混ぜない） */
function arkChaseGuide(): VoicedGuide {
  const slot = G.state?.match, two = !slot || !isArkChase(slot.state) || arkcGames(slot.state) > 1;
  const act = (n: string) => chaseArt(`act_${n}_idle`);
  const row = (art: string[], room: string, name: string, text: string) => h("div", { class: "arkc-guide-row" }, h("span", { class: "arkc-gi" }, art.map((n) => h("img", { src: act(n), alt: "" }))), h("b", null, room, name ? h("small", null, name) : null), h("p", null, text));
  /** 1 枚に 3 つまで：操作の絵・見出し・短い文 */
  const points = (...list: [string[], string, string][]) => ({ el: h("div", { class: "arkc-guide-points" }, list.map(([art, head, text]) => row(art, head, "", text))) });
  return {
    name: "ロックダウン・アーク",
    plainHead: true,
    bg: "ark",
    steps: [
      {
        id: "chase_roles",
        title: "ロックダウン・アーク\n～見えない感染～",
        text: "黒（感染者2・協力者1）と白（医師1・市民）。役職はゲームが終わるまで秘密。",
        build: () => ({ el: h("div", { class: "ark2-role-list" }, ARKC_ROLES.map((role) => h("div", null, arkcRoleCard(role, true), h("small", null, ARKC_ROLE[role].ability)))) }),
      },
      {
        id: "chase_win",
        title: two ? "3分 × 3ラウンドを、2ゲーム" : "3分 × 3ラウンド · 生き延びるか、感染させるか",
        text: "白は時間いっぱい生き延びれば勝ち。黒は時間内に白を全員感染させれば勝ち。1人でも残れば白の勝ち。",
        build: () => points(
          [["infect", "vaccine"], "黒と白", `会議も投票もなし。役職は動きから見抜きます。勝つと白は${ARKC_POINTS.white}点、黒は${ARKC_POINTS.black}点。`],
          [["inspect"], "倒れた人", "白が近づくと「誰が誰を見つけたか」を全員に発表し、札が立ちます。見つけた人は白と確定。"],
          ...(two ? [[["cheer"], "第2ゲーム", "倒れた人も全員復活し、役職を引き直します。点は2ゲームの合計。"] as [string[], string, string]] : []),
        ),
      },
      {
        id: "chase_lock",
        title: "ロックと解除",
        text: "協力者は部屋の入口のランプで部屋をロック（3秒）。2人が入口の前で3秒かけると解除。",
        build: () => points(
          [["lock"], "ロック", "部屋にいた白は入口の前へ出されます。黒はロック中も出入りできます。誰がロックしたかは出ません。"],
          [["unlock"], "解除", "解除した2人の名前は全員に発表されます。黒が味方のふりをして手伝うこともあります。"],
        ),
      },
      {
        id: "chase_support",
        title: "協力者の「支援」と、誤爆",
        text: "感染者は、協力者が誰かを始めは知りません。協力者は「支援」で、味方だと伝えられます。",
        build: () => points(
          [["infect"], "誤爆", "感染者は、味方の協力者も感染させてしまいます。仲間と分かった後は当たりません。"],
          [["cheer"], "支援", "協力者が感染者のそばで押すと、感染の待ち時間が20秒縮み、黒の3人が互いに分かります。"],
          [["inspect"], "白の人へ", "協力者が間違えて白を支援すると、その人には協力者だとばれます。"],
        ),
      },
      {
        id: "chase_tell",
        title: "怪しい人を、近くの人に知らせる",
        text: "右の丸いアイコンから顔を選ぶ。印は自分だけに見える。知らせた声は4マス以内の人に届く。",
        build: () => points(
          [["target"], "知らせる", "「〇〇、怪しいかも」と声をかけます。黒も同じ言葉で嘘をつけます。"],
          [["gather"], "周りの反応", "頭の上に「！」が出たら信じた合図、「？」なら疑っている合図。"],
          [["infect"], "黒の合図", "黒は右の「狙う」ボタンから顔を選ぶと、仲間にだけ狙う相手を伝えられます。"],
        ),
      },
      {
        id: "chase_rooms",
        title: "7つの部屋の仕掛け",
        text: "どれも各ラウンド1回、先に使った人だけ。使った後は「使用済み」とだけ出る。名前が出るのは電磁波だけ。",
        build: () => ({ el: h("div", { class: "arkc-guide-rooms" },
          row(["radar"], "保管室", "レーダー", "5秒、全員の位置が点で見える"),
          row(["brew", "drug"], "研究室", "調合台", "白は20秒感染しない。黒は待ち時間が0になる"),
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
        build: () => points(
          [["hide"], "隠れる", "中にいる間は誰からも見えません。ただし、そばを通った人には「ガサッ」と聞こえます。"],
          [["inspect"], "調べる", "隠れている人を引きずり出せます。感染者が待ち伏せしていることも。"],
          [["passage"], "秘密の通路", "黒だけが通れます。出入りを見られたら、正体を知られます。"],
        ),
      },
      {
        id: "chase_ghost",
        title: "倒れても、まだ終わらない",
        text: "倒れた人は幽霊になり、顔を選んで見守れる。同じ陣営の仲間を応援すると、足が4秒だけ1.2倍。",
        build: () => points(
          [["cheer"], "応援", "間隔30秒、同時に2人まで。陣営の点は、倒れた後も入ります。"],
          [["infect"], "気をつけて", "「近づいて何も起きない＝白」とは限りません。感染者は待ち時間中のことも、見られていてわざと何もしないこともあります。"],
        ),
      },
    ],
  };
}
export function arkGuide(): VoicedGuide {
  const slot = G.state?.match;
  if (slot?.id === "ark" && isArkChase(slot.state)) return arkChaseGuide();
  if (slot?.id === "ark" && !isArk2(slot.state)) return arkLegacyGuide();
  return {
    name: "ロックダウン・アーク",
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
        title: "ロックダウン・アーク",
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
