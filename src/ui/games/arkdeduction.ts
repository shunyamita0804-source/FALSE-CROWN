import type { CharId } from "../../data/characters";
import {
  ARK2_ROLE,
  ARK2_ROLES,
  ARK2_RULES,
  type Ark2Role,
  type Ark2View,
  type Ark2Move,
  type Ark2Statement,
} from "../../matches/ark_deduction";
import {
  ARK2_AREAS,
  ARK2_ZONES,
  ARK2_HALLS,
  ARK2_DEPOSITS,
  ARK2_SIZE,
  ark2AreaDef,
} from "../../matches/ark_deduction_layout";
import type { MatchUi } from "../matchui";
import { button, h, choose, toast, closeX } from "../dom";
import { face } from "../art";
import "./arkdeduction.css";

export const ark2RoleCard = (role: Ark2Role, small = false) =>
  h(
    "div",
    {
      class: `ark2-role-card${small ? " mini" : ""}`,
      style: `--role:${ARK2_ROLE[role].color}`,
      "data-role": role,
    },
    h("small", null, "YOUR ROLE"),
    h("img", {
      src: `${import.meta.env.BASE_URL}assets/ui/v11/quest/ark2_${role}.svg`,
      alt: `${ARK2_ROLE[role].name}の仮イラスト`,
    }),
    h("b", null, ARK2_ROLE[role].name),
    h("small", null, ARK2_ROLE[role].en),
  );
const get = (ui: MatchUi): Ark2View => ui.engine.view(ui.slot.state, "hero");
export function ark2Submit(ui: MatchUi, move: Ark2Move): boolean {
  if (!ui.engine.validate(ui.slot.state, "hero", move)) {
    toast("今はその操作ができません", "info", 1500);
    return false;
  }
  ui.submit(move);
  return true;
}
const scope = (ui: MatchUi) => ui.local.ark2To as CharId | undefined;
const say = (
  ui: MatchUi,
  statement: Omit<Ark2Statement, "id" | "from" | "round">,
) => ark2Submit(ui, { t: "say", statement: { to: scope(ui), ...statement } });
const selectPerson = async (
  v: Ark2View,
  ui: MatchUi,
  title: string,
  living = true,
) =>
  choose<CharId | null>(
    title,
    "顔を選んでください",
    v.players
      .filter((p) => p.id !== "hero" && (!living || p.alive))
      .map((p) => ({ label: ui.name(p.id), value: p.id, icon: face(p.id) })),
    { pauses: false, cancel: null },
  );
const selectArea = () =>
  choose(
    "場所を選ぶ",
    "部屋を選んでください",
    ARK2_ZONES.map((a) => ({ label: a.name, value: a.id })),
    { pauses: false, cancel: null },
  );
const stamp = (v: Ark2View, at: number) => {
  // Current round's exploration starts at a fixed point in the saved match clock.
  const offset =
    (v.round - 1) *
    (ARK2_RULES.explore +
      ARK2_RULES.reveal +
      ARK2_RULES.meeting +
      ARK2_RULES.vote +
      ARK2_RULES.result);
  const sec = Math.max(0, Math.floor((at - offset) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};
export function ark2StatementText(
  st: Ark2Statement,
  v: Ark2View,
  ui: MatchUi,
): string {
  const target = st.target ? ui.name(st.target) : "",
    area = st.area ? ark2AreaDef(st.area).name : "";
  if (st.kind === "claim") {
    const role = st.role === "inspector" ? "検査官" : "市民";
    const lines: Partial<Record<CharId, string>> = {
      npc_02_kanzaki: `私は${role}です。判断材料として聞いてください。`,
      npc_03_kurose: `えへへ……私は${role}です。`,
      npc_04_mido: `私は${role}だ。先に立場を伝えておく。`,
      npc_05_shiraishi: `私は${role}。その上で、話を聞いて。`,
      npc_06_kiryu: `俺は${role}。ここは情報を出す。`,
      npc_07_tachibana: `俺は${role}。疑いの目は、ほどほどにな。`,
      npc_08_dojima: `俺は${role}だ。話の裏は取ってくれ。`,
      npc_09_asahina: `私は${role}です。覚えておいて。`,
      npc_10_kujo: `俺は${role}。この情報で張る。`,
      npc_11_kisaragi: `私は${role}。信じるかは、あなたが決めて。`,
      npc_12_kuze: `私は${role}だ。ひとつの判断材料にしてほしい。`,
      npc_15_helena: `私は${role}です。申告だけで信用しろとは言いません。`,
    };
    return lines[st.from] ?? `${role}です。`;
  }
  if (st.kind === "report")
    return `${target}を検査。${st.positive ? "陽性" : "陰性"}でした。${area}・${stamp(v, st.at ?? 0)}`;
  if (st.kind === "sighting")
    return st.source === "facility"
      ? `${target}の${area}への入室記録です。${stamp(v, st.at ?? 0)}`
      : `${target}を${area}で見ました。${stamp(v, st.at ?? 0)}`;
  if (st.kind === "suspect") return `${target}を疑っています。`;
  if (st.kind === "defend") return `${target}の説明を信じます。`;
  if (st.kind === "invite") return `次は${target}と${area}を探したい。`;
  if (st.kind === "accept")
    return st.accepted ? "一緒に探しましょう。" : "今回は別行動にします。";
  if (st.kind === "ask")
    return st.detail === "where"
      ? "どこで、いつのことですか？"
      : "そう考えた理由は？";
  if (st.kind === "reply") {
    const question = v.statements.find((x) => x.id === st.ref),
      original = v.statements.find((x) => x.id === question?.ref);
    const subject = original?.target ? ui.name(original.target) : "";
    if (original?.kind === "claim")
      return "役職の申告です。場所についての証言ではありません。";
    if (question?.detail === "where")
      return area
        ? `${area}${original?.at !== undefined ? "・" + stamp(v, original.at) : ""}です。`
        : `${subject}について、場所までは確認できていません。`;
    return original?.kind === "report"
      ? `${subject}を検査したという、先ほどの報告が根拠です。`
      : `${subject}への疑いは確証ではありません。優先して確認したい、という意見です。`;
  }
  return st.detail === "together"
    ? "その時は私と一緒にいました。"
    : st.detail === "different"
      ? "私が見た場所とは違います。"
      : "その相手に近づく姿は見ていません。";
}
async function announce(ui: MatchUi): Promise<void> {
  const role = await choose<"citizen" | "inspector" | null>(
    "役職を名乗る",
    "申告は自己申告です。偽の役職も名乗れます。",
    [
      { label: "市民と名乗る", value: "citizen" },
      { label: "検査官と名乗る", value: "inspector" },
    ],
    { pauses: false, cancel: null },
  );
  if (role) say(ui, { kind: "claim", role });
}
async function communicate(ui: MatchUi): Promise<void> {
  const v = get(ui);
  const kind = await choose(
    "伝える",
    "伝えたい情報を選んでください",
    [
      {
        label: "検査結果",
        value: "report",
        disabled: v.mine?.announced !== "inspector",
        hint: "検査官を名乗ると使えます",
      },
      { label: "目撃したこと", value: "sighting" },
      { label: "疑う", value: "suspect" },
      { label: "かばう", value: "defend" },
      { label: "次の探索へ誘う", value: "invite" },
    ],
    { pauses: false, cancel: null },
  );
  if (!kind || get(ui).phase !== "meeting") return;
  if (kind === "sighting") {
    const memories = [...(v.mine?.memories ?? [])]
      .reverse()
      .filter((m) => m.round === v.round);
    const unique = memories
      .filter(
        (m, i) =>
          memories.findIndex(
            (e) =>
              e.who === m.who &&
              e.area === m.area &&
              Math.floor(e.at / 20000) === Math.floor(m.at / 20000),
          ) === i,
      )
      .slice(0, 20);
    const memory = await choose(
      "目撃を伝える",
      unique.length
        ? "目撃・端末の記録から選びます"
        : "この探索では目撃記録がありません",
      unique.map((m) => ({
        label: `${ui.name(m.who)}・${ark2AreaDef(m.area).name} ${stamp(v, m.at)}`,
        value: m,
      })),
      { pauses: false, cancel: null },
    );
    if (memory)
      say(ui, {
        kind: "sighting",
        target: memory.who,
        area: memory.area,
        at: memory.at,
      });
    return;
  }
  const target = await selectPerson(
    v,
    ui,
    kind === "report" ? "誰を検査したと伝える？" : "相手を選ぶ",
    kind !== "report",
  );
  if (!target || get(ui).phase !== "meeting") return;
  if (kind === "suspect" || kind === "defend") {
    say(ui, { kind, target });
    return;
  }
  const area = await selectArea();
  if (!area || get(ui).phase !== "meeting") return;
  if (kind === "invite") {
    say(ui, { kind, target, area });
    return;
  }
  const positive = await choose<boolean | null>(
    "検査結果を選ぶ",
    "虚偽の結果も報告できます",
    [
      { label: "陽性", value: true, kind: "danger" },
      { label: "陰性", value: false },
    ],
    { pauses: false, cancel: null },
  );
  if (positive === null) return;
  const actual = v.mine?.scans.find(
    (e) => e.round === v.round && e.target === target,
  );
  const offset =
    (v.round - 1) *
    (ARK2_RULES.explore +
      ARK2_RULES.reveal +
      ARK2_RULES.meeting +
      ARK2_RULES.vote +
      ARK2_RULES.result);
  const at =
    actual?.at ??
    (await choose(
      "いつの検査？",
      "主張する時刻を選びます",
      [30, 90, 150].map((sec) => ({
        label: `探索開始から${sec}秒`,
        value: offset + sec * 1000,
      })),
      { pauses: false, cancel: null },
    ));
  if (at !== null) say(ui, { kind: "report", target, area, positive, at });
}
function map(v: Ark2View, ui: MatchUi): HTMLElement {
  const root = h("div", { class: "ark2-map", "data-testid": "ark2-map" });
  const W = ARK2_SIZE.w,
    H = ARK2_SIZE.h;
  for (const a of ARK2_HALLS)
    root.append(
      h("div", {
        class: "ark2-map-corridor",
        style: `left:${(a.rect[0] / W) * 100}%;top:${(a.rect[1] / H) * 100}%;width:${((a.rect[2] - a.rect[0] + 1) / W) * 100}%;height:${((a.rect[3] - a.rect[1] + 1) / H) * 100}%`,
        title: a.name,
      }),
    );
  for (const a of ARK2_AREAS)
    root.append(
      h(
        "div",
        {
          class: "ark2-map-room",
          style: `left:${(a.rect[0] / W) * 100}%;top:${(a.rect[1] / H) * 100}%;width:${((a.rect[2] - a.rect[0] + 1) / W) * 100}%;height:${((a.rect[3] - a.rect[1] + 1) / H) * 100}%;--room:${a.color}`,
        },
        h("b", null, a.name),
        h(
          "small",
          null,
          a.id === "medical" ? "▣ 納品・感染予防" : a.id === "lab" ? "▣ 入室記録" : a.id === "power" ? "▣ 妨害復旧" : ARK2_DEPOSITS.some((d) => d.id === a.id) ? "▣ 納品装置" : "",
        ),
      ),
    );
  for (const n of v.nodes)
    root.append(
      h(
        "span",
        {
          class: `ark2-map-node${n.stock === 0 ? " empty" : ""}${n.coop ? " coop" : ""}`,
          style: `left:${(n.pos.x / W) * 100}%;top:${(n.pos.y / H) * 100}%`,
          title: n.coop
            ? "協力物資・2人で回収"
            : n.stock === -1
              ? "探索場所・残量不明"
              : "探索場所",
        },
        n.coop ? "2" : "◇",
      ),
    );
  for (const p of v.players.filter((p) => p.visible && p.pos))
    root.append(
      h(
        "span",
        {
          class: `ark2-map-person${p.id === "hero" ? " self" : ""}`,
          style: `left:${(p.pos!.x / W) * 100}%;top:${(p.pos!.y / H) * 100}%`,
          title: ui.name(p.id),
        },
        face(p.id),
      ),
    );
  return h(
    "div",
    { class: "ark2-map-wrap" },
    root,
    h(
      "small",
      { class: "dim" },
      "◇ 探索場所　2：2人協力　▣ 納品装置　人物は現在見えている人だけ。地図からは移動できません。",
    ),
  );
}
function records(v: Ark2View, ui: MatchUi): HTMLElement {
  const note = h("textarea", {
    class: "ark2-note",
    maxlength: 600,
    placeholder: "自分だけのメモ",
    value: v.mine?.note ?? "",
    "aria-label": "自分だけのメモ",
  });
  return h(
    "div",
    { class: "ark2-records" },
    h(
      "div",
      { class: "ark2-note-row" },
      note,
      button("保存", () => ark2Submit(ui, { t: "note", text: note.value })),
    ),
    h("h3", null, "人物・自分の印"),
    h(
      "div",
      { class: "ark2-people" },
      v.players
        .filter((p) => p.id !== "hero")
        .map((p) =>
          h(
            "div",
            { class: "ark2-person" },
            face(p.id),
            h(
              "span",
              null,
              ui.name(p.id),
              h(
                "small",
                null,
                `${p.alive ? "生存" : p.death === "exile" ? "追放" : "競技内死亡"} · 申告：${p.claim ? (p.claim === "inspector" ? "検査官" : "市民") : "なし"}${p.seen ? " · 最後の目撃：" + ark2AreaDef(p.seen.area).name : ""}`,
              ),
            ),
            button(
              "信用",
              () => ark2Submit(ui, { t: "mark", target: p.id, mark: "trust" }),
              { cls: v.mine?.marks[p.id] === "trust" ? "selected" : "" },
            ),
            button(
              "疑い",
              () =>
                ark2Submit(ui, { t: "mark", target: p.id, mark: "suspect" }),
              { cls: v.mine?.marks[p.id] === "suspect" ? "selected" : "" },
            ),
          ),
        ),
    ),
    h("h3", null, "自分の検査結果"),
    (v.mine?.scans ?? []).map((e) =>
      h(
        "div",
        { class: "ark2-log" },
        `R${e.round} ${ui.name(e.target)}：${e.positive ? "陽性" : "陰性"}　${ark2AreaDef(e.area).name}`,
      ),
    ),
    h("h3", null, "目撃・入室記録"),
    h(
      "small",
      { class: "dim" },
      "接近や装置操作を見ても、感染・検査・妨害の区別はつきません。",
    ),
    [...(v.mine?.memories ?? [])]
      .reverse()
      .slice(0, 50)
      .map((e) =>
        h(
          "div",
          { class: "ark2-log" },
          `${e.source === "facility" ? "端末記録 " : ""}R${e.round} ${stamp({ ...v, round: e.round }, e.at)}　${ui.name(e.who)}・${ark2AreaDef(e.area).name}${e.kind === "contact" ? `・${e.target ? ui.name(e.target) + "に" : ""}接近操作` : e.kind === "search" ? "・棚を操作" : e.kind === "terminal" ? "・端末を操作" : ""}`,
        ),
      ),
  );
}
function meeting(v: Ark2View, ui: MatchUi): HTMLElement {
  const canTalk = v.phase === "meeting" && !!v.mine?.alive;
  const chosen = v.statements.find((st) => st.id === ui.local.ark2Statement);
  const privateTo = scope(ui);
  const feed = v.statements
    .filter((st) => st.round === v.round)
    .filter((st) =>
      privateTo
        ? (st.from === "hero" && st.to === privateTo) ||
          (st.from === privateTo && st.to === "hero")
        : !st.to,
    );
  const messages = h(
    "div",
    { class: "ark2-messages", "data-testid": "ark2-messages" },
    feed.slice(-35).map((st) =>
      button(
        h(
          "span",
          { class: "ark2-message" },
          face(st.from),
          h(
            "span",
            null,
            h(
              "b",
              null,
              `${st.kind === "claim" ? "📌 役職申告 · " : ""}${ui.name(st.from)}${st.to ? " · 個別" : ""}`,
            ),
            h("span", null, ark2StatementText(st, v, ui)),
          ),
        ),
        () => {
          ui.local.ark2Statement = st.id;
          ui.rerender();
        },
        {
          cls: `ark2-message-button${st.kind === "claim" ? " ark2-claim-message" : ""}${chosen?.id === st.id ? " selected" : ""}`,
        },
      ),
    ),
  );
  const reply =
    chosen && canTalk
      ? h(
          "div",
          { class: "ark2-replies" },
          h("small", null, `${ui.name(chosen.from)}の発言に返す`),
          chosen.from !== "hero" &&
            button("どこで？", () =>
              say(ui, {
                kind: "ask",
                ref: chosen.id,
                target: chosen.from,
                detail: "where",
              }),
            ),
          chosen.from !== "hero" &&
            button("理由は？", () =>
              say(ui, {
                kind: "ask",
                ref: chosen.id,
                target: chosen.from,
                detail: "why",
              }),
            ),
          chosen.from !== "hero" &&
            button("反論する", async () => {
              const detail = await choose(
                "反論の内容",
                "目撃記録は「記録」タブで確認できます。発言自体は自己申告です。",
                [
                  { label: "その時は一緒にいた", value: "together" as const },
                  { label: "見た場所が違う", value: "different" as const },
                  { label: "接近を見ていない", value: "notseen" as const },
                ],
                { pauses: false, cancel: null },
              );
              if (detail)
                say(ui, {
                  kind: "challenge",
                  ref: chosen.id,
                  target: chosen.from,
                  detail,
                });
            }),
          chosen.kind === "invite" &&
            chosen.target === "hero" &&
            button("誘いに答える", async () => {
              const accepted = await choose<boolean | null>(
                "次の探索",
                chosen.area
                  ? `${ark2AreaDef(chosen.area).name}を一緒に探す？`
                  : "",
                [
                  { label: "一緒に行く", value: true },
                  { label: "別行動にする", value: false },
                ],
                { pauses: false, cancel: null },
              );
              if (accepted !== null)
                say(ui, { kind: "accept", ref: chosen.id, accepted });
            }),
        )
      : null;
  const voting =
    v.phase === "vote"
      ? h(
          "div",
          { class: "ark2-vote", "data-testid": "ark2-vote" },
          h(
            "h3",
            null,
            v.mine?.alive ? "匿名投票 · 締切まで変更できます" : "投票を観戦中",
          ),
          h(
            "div",
            { class: "ark2-vote-grid" },
            v.players
              .filter((p) => p.alive && p.id !== "hero")
              .map((p) =>
                button(
                  h("span", null, face(p.id), ui.name(p.id)),
                  () => ark2Submit(ui, { t: "vote", target: p.id }),
                  {
                    disabled: !v.mine?.alive,
                    cls: v.mine?.ballot === p.id ? "selected" : "",
                  },
                ),
              ),
            button(
              "棄権",
              () => ark2Submit(ui, { t: "vote", target: "skip" }),
              {
                disabled: !v.mine?.alive,
                cls: v.mine?.ballot === "skip" ? "selected" : "",
              },
            ),
          ),
          h(
            "small",
            null,
            v.mine?.ballot
              ? `あなたの投票：${v.mine.ballot === "skip" ? "棄権" : ui.name(v.mine.ballot)}。ほかの人には表示されません。`
              : "未投票は棄権になります。",
          ),
        )
      : null;
  return h(
    "div",
    { class: "ark2-discussion" },
    h(
      "div",
      { class: "ark2-scope" },
      button(
        "全体発信",
        () => {
          delete ui.local.ark2To;
          ui.rerender();
        },
        { cls: !privateTo ? "selected" : "" },
      ),
      button("個別相談", async () => {
        const target = await selectPerson(v, ui, "個別相談する相手");
        if (target) {
          ui.local.ark2To = target;
          delete ui.local.ark2Statement;
          ui.rerender();
        }
      }),
      privateTo ? h("b", null, ui.name(privateTo)) : null,
    ),
    h(
      "small",
      { class: "dim" },
      privateTo
        ? `${ui.name(privateTo)}との個別相談。ほかの人には聞こえません。`
        : "全員に聞こえる発言。発言を選ぶと質問・反論できます。",
    ),
    messages,
    reply,
    canTalk &&
      h(
        "div",
        { class: "ark2-command" },
        button("名乗る", () => void announce(ui)),
        button("伝える", () => void communicate(ui)),
      ),
    !v.mine?.alive &&
      h(
        "small",
        { class: "dim" },
        "競技内死亡・追放後は観戦です。陣営勝利点は獲得できます。",
      ),
    voting,
  );
}
function result(v: Ark2View, ui: MatchUi): HTMLElement {
  return h(
    "div",
    { class: "ark2-final" },
    h("h2", null, v.winner === "citizen" ? "市民側 WIN" : "ウイルス側 WIN"),
    h("p", null, v.reason),
    v.results.at(-1) &&
      h(
        "p",
        null,
        `最後の投票：${v.results.at(-1)!.exiled ? ui.name(v.results.at(-1)!.exiled!) + "を追放" : "追放なし"}　` +
          Object.entries(v.results.at(-1)!.counts)
            .map(
              ([id, n]) =>
                `${id === "skip" ? "棄権" : ui.name(id as CharId)} ${n}票`,
            )
            .join(" / "),
      ),
    h(
      "div",
      { class: "ark2-score-list" },
      v.outcome.map((p, i) =>
        h(
          "div",
          { class: "ark2-score-row" },
          h("b", null, `${i + 1}`),
          face(p.id),
          h(
            "span",
            null,
            ui.name(p.id),
            h("small", null, ARK2_ROLE[p.role].name),
          ),
          h("strong", null, `${p.points} pt`),
          h(
            "small",
            null,
            `勝利${p.victory} / 貢献${p.contribution} / 投票${p.vote} / 生存${p.survival}`,
          ),
        ),
      ),
    ),
  );
}
function meetingScreen(v: Ark2View, ui: MatchUi): HTMLElement {
  const page = String(ui.local.ark2MeetingPage ?? "chat");
  const claims = v.players.filter((p) => p.claim);
  const content =
    v.phase === "vote"
      ? meeting(v, ui).querySelector<HTMLElement>(".ark2-vote")!
      : page === "chat"
        ? meeting(v, ui)
        : page === "records"
          ? records(v, ui)
          : page === "map"
            ? map(v, ui)
            : h(
                "div",
                { class: "ark2-claims" },
                h("p", null, "役職は本人の申告です。真偽はまだ分かりません。"),
                claims.map((p) =>
                  h(
                    "div",
                    { class: "ark2-claim-pin" },
                    face(p.id),
                    h("b", null, ui.name(p.id)),
                    h(
                      "span",
                      null,
                      p.claim === "inspector" ? "検査官と申告" : "市民と申告",
                    ),
                  ),
                ),
              );
  const main = h(
    "section",
    { class: "ark2-meeting-screen", "data-testid": "ark2-meeting" },
    h(
      "header",
      null,
      h(
        "div",
        null,
        h("b", null, "PANDEMIC ARK"),
        h("small", null, "パンデミック・アーク"),
      ),
      h(
        "strong",
        null,
        `${v.phase === "vote" ? "匿名投票" : "会議"} · ${Math.floor(Math.ceil(v.phaseLeft / 1000) / 60)}:${String(Math.ceil(v.phaseLeft / 1000) % 60).padStart(2, "0")}`,
      ),
    ),
    h(
      "nav",
      null,
      [
        ["chat", "会話"],
        ["claims", `📌 役職申告 ${claims.length}`],
        ["records", "記録"],
        ["map", "地図"],
      ].map(([key, label]) =>
        button(
          label,
          () => {
            ui.local.ark2MeetingPage = key;
            ui.rerender();
          },
          { cls: page === key ? "selected" : "", disabled: v.phase === "vote" },
        ),
      ),
    ),
    h("div", { class: "ark2-meeting-content" }, content),
  );
  if (page === "chat" && v.phase !== "vote" && !ui.local.ark2Statement)
    queueMicrotask(() => {
      const el = main.querySelector(".ark2-messages");
      if (el) el.scrollTop = el.scrollHeight;
    });
  return main;
}
export function renderArk2(v: Ark2View, ui: MatchUi) {
  if (v.phase === "done") return { main: result(v, ui) };
  if (["meeting", "vote"].includes(v.phase))
    return { main: meetingScreen(v, ui) };
  const tab = String(
    ui.local.ark2Tab ??
      (["meeting", "vote"].includes(v.phase) ? "meeting" : "map"),
  );
  const role = v.mine?.role ?? "citizen";
  const content =
    tab === "map"
      ? map(v, ui)
      : tab === "meeting"
        ? meeting(v, ui)
        : tab === "records"
          ? records(v, ui)
          : h(
              "div",
              { class: "ark2-rules" },
              ...ui.engine.rules.map((line) => h("p", null, line)),
              h(
                "div",
                { class: "ark2-role-list" },
                ARK2_ROLES.map((r) =>
                  h(
                    "div",
                    null,
                    ark2RoleCard(r, true),
                    h("small", null, ARK2_ROLE[r].ability),
                  ),
                ),
              ),
            );
  const main = h(
    "div",
    { class: "ark2-tablet", "data-testid": "ark2-tablet" },
    h(
      "header",
      { class: "ark2-tablet-head" },
      h(
        "div",
        null,
        h("b", null, "PANDEMIC ARK"),
        h("small", { class: "ark2-kana" }, "パンデミック・アーク"),
        h(
          "small",
          null,
          `R${v.round}/4 · ${{ entry: "入場待ち", explore: "探索", reveal: "感染判定", meeting: "議論", vote: "匿名投票", result: "投票結果", done: "決着" }[v.phase]} ${Math.floor(v.phaseLeft / 60000)}:${String(Math.ceil(v.phaseLeft / 1000) % 60).padStart(2, "0")} · 物資 ${v.collected}/${v.target}`,
        ),
      ),
      h(
        "div",
        { class: "ark2-role-badge", style: `color:${ARK2_ROLE[role].color}` },
        h("img", {
          src: `${import.meta.env.BASE_URL}assets/ui/v11/quest/ark2_${role}.svg`,
          alt: "",
        }),
        `${ARK2_ROLE[role].name}${v.mine?.alive ? "" : " · 観戦"}`,
      ),
    ),
    h(
      "nav",
      { class: "ark2-tabs" },
      [
        ["map", "地図"],
        ["records", "記録"],
        ["rules", "ルール"],
      ].map(([key, label]) =>
        button(
          label,
          () => {
            ui.local.ark2Tab = key;
            ui.rerender();
          },
          { cls: tab === key ? "selected" : "" },
        ),
      ),
    ),
    h("div", { class: "ark2-content" }, content),
  );
  if (ui.hallBack)
    main.append(closeX("閉じる", () => ui.hallBack?.(), "ark2-x"));
  if (tab === "meeting")
    queueMicrotask(() => {
      const el = main.querySelector(".ark2-messages");
      if (el && !ui.local.ark2Statement) el.scrollTop = el.scrollHeight;
    });
  return { main };
}
