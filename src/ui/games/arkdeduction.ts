import { openArkComms, arkCommText } from "../arkcomms";
import { arkCommView } from "../../matches/ark_communication";
import { arkMeetingQuestionStatus } from "../../matches/ark_meeting";
import { withEmoji } from "../../npc/emoji";
import { getLang } from "../../i18n/i18n";
import { arkAddress, arkSpeech } from "../arkdialogue";
import type { CharId } from "../../data/characters";
import {
  ARK2_ROLE,
  ARK2_ROLES,
  ARK2_RULES,
  type Ark2Role,
  type Ark2State,
  type Ark2View,
  type Ark2Move,
  type Ark2Statement,
} from "../../matches/ark_deduction";
import {
  ARK2_AREAS,
  ARK2_ZONES,
  ARK2_CORRIDOR_ROUTES,
  ARK2_DEPOSITS,
  ARK2_SIZE,
  ark2AreaDef,
} from "../../matches/ark_deduction_layout";
import type { MatchUi } from "../matchui";
import { button, h, choose, toast, closeX } from "../dom";
import { face } from "../art";
import { Sound } from "../../audio/audio";
import "./arkdeduction.css";
import "./arkart.css";

export const ark2Asset = (name: string) =>
  `${import.meta.env.BASE_URL}assets/ui/ark/${name}.png`;
export const ark2RoleArt = (role: Ark2Role) =>
  ark2Asset(`ark_role_${role === "spreader" ? "infected" : role}`);
export const ark2Icon = (name: string) =>
  h("img", {
    class: "ark2-ic",
    src: ark2Asset(`ark_ic_${name}`),
    alt: "",
    "aria-hidden": "true",
  });
const iconButton = (icon: string, ...args: Parameters<typeof button>) => {
  const el = button(...args);
  el.prepend(ark2Icon(icon));
  return el;
};
export const ark2RoleCard = (role: Ark2Role, small = false) =>
  h(
    "div",
    {
      class: `ark2-role-card${small ? " mini" : ""}`,
      style: `--role:${ARK2_ROLE[role].color}`,
      "data-role": role,
    },
    h("img", {
      class: "ark2-role-art",
      src: ark2RoleArt(role),
      alt: `${ARK2_ROLE[role].name}の役職イラスト`,
    }),
    h("img", {
      class: "ark2-role-frame",
      src: ark2Asset("ark_role_frame"),
      alt: "",
    }),
    h("small", { class: "ark2-role-your" }, "YOUR ROLE"),
    h("b", null, ARK2_ROLE[role].name),
    h("small", { class: "ark2-role-en" }, ARK2_ROLE[role].en),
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
  const body = ark2StatementContent(st, v, ui);
  const spoken =
    st.kind === "claim"
      ? body
      : arkSpeech(st.from, st.kind, body, !!st.to, st.id)
          .split("\n")
          .slice(1)
          .join("\n") || body;
  return st.from === "hero"
    ? spoken
    : withEmoji(
        spoken,
        st.from,
        `ark.${st.kind === "defend" ? "Yes" : st.kind === "challenge" ? "refuse" : "info"}.${st.id}`,
        getLang(),
        ui.state.actors[st.from]?.rel.hero?.like,
      );
}
function ark2StatementContent(
  st: Ark2Statement,
  v: Ark2View,
  ui: MatchUi,
): string {
  const target = st.target
      ? arkAddress(st.from, st.target, ui.name(st.target), !!st.to)
      : "",
    area = st.area ? ark2AreaDef(st.area).name : "";
  if (st.kind === "route")
    return `申告ルート：${(st.route ?? []).map((a) => ark2AreaDef(a).name).join(" → ")}`;
  if (st.kind === "claim") {
    const role = st.role === "inspector" ? "検査官" : "市民";
    const lines: Partial<Record<CharId, string>> = {
      npc_02_kanzaki: `私は${role}です。判断材料として聞いてください。`,
      npc_03_kurose: `えへへ……私は${role}です。`,
      npc_04_mido: `私は${role}だ。先に立場を伝えておく。`,
      npc_05_shiraishi: `私は${role}です。その上で、お話を聞かせてください。`,
      npc_06_kiryu: `俺は${role}。ここは情報を出す。`,
      npc_07_tachibana: `俺は${role}。疑いの目は、ほどほどにな。`,
      npc_08_dojima: `俺は${role}だ。話の裏は取ってくれ。`,
      npc_09_asahina: `私は${role}だよ。覚えておいてね。`,
      npc_10_kujo: `俺は${role}だ。この申告も、判断の材料にしてくれ。`,
      npc_11_kisaragi: `私は${role}よ。信じるかは、あなたが決めて。`,
      npc_12_kuze: `私は${role}だよ。ひとつの判断材料にしておくれ。`,
      npc_15_helena: `私は${role}よ。申告だけで信用しろとは言わないわ。`,
    };
    return lines[st.from] ?? `${role}です。`;
  }
  if (st.kind === "report")
    return `${target}を検査。${st.positive ? "陽性" : "陰性"}でした。${area}・${period(st.round, st.at ?? 0)}`;
  if (st.kind === "sighting") {
    const place = st.place ?? area,
      at = period(st.round, st.at ?? 0);
    if (st.source === "facility")
      return `${target}の${area}への入室記録です。${at}`;
    if (st.action === "passage_exit")
      return `${target}が${place}の秘密通路から出てきました。${at}`;
    if (st.action === "passage_enter")
      return `${target}が${place}の秘密通路に入るのを見ました。${at}`;
    return `${target}を${place}で見ました。${at}`;
  }
  if (st.kind === "suspect") return `${target}を疑っています。`;
  if (st.kind === "defend") return `${target}の説明を信じます。`;
  if (st.kind === "invite") return `次は${target}と${area}を探したい。`;
  if (st.kind === "accept")
    return st.accepted ? "一緒に探しましょう。" : "今回は別行動にします。";
  if (st.kind === "ask" && st.area)
    return `${target}、${area}にもいませんでしたか？説明を聞きたいです。`;
  if (st.kind === "ask")
    return st.detail === "where"
      ? "どこで、いつのことですか？"
      : "そう考えた理由は？";
  if (st.kind === "reply") {
    const question = v.statements.find((x) => x.id === st.ref),
      original = v.statements.find((x) => x.id === question?.ref);
    const subject = original?.target ? ui.name(original.target) : "";
    if (original?.kind === "route" && !st.area)
      return `移動した順をまとめた申告です：${(original.route ?? []).map((a) => ark2AreaDef(a).name).join(" → ")}`;
    if (original?.kind === "route")
      return st.answer === "omitted"
        ? `${area}も通りました。申告では省略していました。`
        : st.answer === "deny"
          ? `${area}には行っていない、というのが私の申告です。`
          : st.answer === "uncertain"
            ? "そこははっきり答えられません。"
            : `${area || "申告した部屋"}を通った、という説明です。`;
    if (st.answer === "uncertain")
      return "断定できる根拠はありません。確認したい、という意見です。";
    if (original?.kind === "claim")
      return "役職の申告です。場所についての証言ではありません。";
    if (question?.detail === "where")
      return area
        ? `${area}${original?.at !== undefined ? "・" + period(original.round, original.at) : ""}です。`
        : `${subject}について、場所までは確認できていません。`;
    if (original?.kind === "sighting")
      return original.source === "facility"
        ? "自分が確認した入室記録が根拠です。"
        : "私が見たという証言です。施設が保証した記録ではありません。";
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
        icon: ark2Icon("report"),
        disabled: v.mine?.announced !== "inspector",
        hint: "検査官を名乗ると使えます",
      },
      { label: "目撃したこと", value: "sighting", icon: ark2Icon("witness") },
      { label: "疑う", value: "suspect", icon: ark2Icon("suspect") },
      { label: "かばう", value: "defend", icon: ark2Icon("trust") },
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
              e.kind === m.kind &&
              Math.floor(e.at / 20000) === Math.floor(m.at / 20000),
          ) === i,
      )
      .slice(0, 20);
    const mode = await choose(
      "目撃を伝える",
      "目撃証言は本人の申告です。虚偽の証言もできます。",
      [
        { label: "自分の記録から選ぶ", value: "record" },
        { label: "人物と場所を指定する", value: "custom" },
      ],
      { pauses: false, cancel: null },
    );
    if (!mode) return;
    if (mode === "custom") {
      const target = await selectPerson(v, ui, "誰を見たと伝える？", false);
      if (!target) return;
      const area = await selectArea();
      if (!area) return;
      const at = await choose(
        "いつ見た？",
        "本人の申告として送信します",
        [30000, 90000, 150000].map((t, i) => ({
          label: ["前半", "中盤", "後半"][i],
          value: roundOffset(v.round) + t,
        })),
        { pauses: false, cancel: null },
      );
      if (
        at !== null &&
        (await confirmSpeech(
          `${ui.name(target)}を${ark2AreaDef(area).name}で見た`,
        ))
      )
        say(ui, { kind: "sighting", target, area, at });
      return;
    }
    const memory = await choose(
      "目撃を伝える",
      unique.length
        ? "目撃・端末の記録から選びます"
        : "この探索では目撃記録がありません",
      unique.map((m) => ({
        label: `${ui.name(m.who)}・${m.place ?? ark2AreaDef(m.area).name}${m.kind === "passage_exit" ? "・通路の出口" : m.kind === "passage_enter" ? "・通路の入口" : ""} ${stamp(v, m.at)}`,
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
  if (
    at !== null &&
    (await confirmSpeech(
      `${ui.name(target)}：${positive ? "陽性" : "陰性"}と報告`,
    ))
  )
    say(ui, { kind: "report", target, area, positive, at });
}
function map(v: Ark2View, ui: MatchUi): HTMLElement {
  const root = h("div", {
    class: "ark2-map",
    "data-testid": "ark2-map",
    style: `aspect-ratio:${ARK2_SIZE.w}/${ARK2_SIZE.h}`,
  });
  const W = ARK2_SIZE.w,
    H = ARK2_SIZE.h;
  for (const route of ARK2_CORRIDOR_ROUTES)
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1],
        b = route[i],
        x = Math.min(a[0], b[0]) - 1,
        y = Math.min(a[1], b[1]) - 1;
      root.append(
        h("div", {
          class: "ark2-map-corridor",
          style: `left:${(x / W) * 100}%;top:${(y / H) * 100}%;width:${((Math.abs(a[0] - b[0]) + 3) / W) * 100}%;height:${((Math.abs(a[1] - b[1]) + 3) / H) * 100}%`,
        }),
      );
    }
  for (const a of ARK2_AREAS)
    root.append(
      h(
        "div",
        {
          class: "ark2-map-room",
          style: `left:${(a.rect[0] / W) * 100}%;top:${(a.rect[1] / H) * 100}%;width:${((a.rect[2] - a.rect[0] + 1) / W) * 100}%;height:${((a.rect[3] - a.rect[1] + 1) / H) * 100}%;--room:${a.color};clip-path:polygon(${a.polygon.map((p) => `${((p[0] - a.rect[0]) / (a.rect[2] - a.rect[0] + 1)) * 100}% ${((p[1] - a.rect[1]) / (a.rect[3] - a.rect[1] + 1)) * 100}%`).join(",")})`,
        },
        h(
          "b",
          null,
          ui.local.ark2MapZoom ? [h("img",{class:"ark-art-room-icon",src:ark2Asset(`ark_i_room_${a.id}`),alt:""}),a.name] : String(ARK2_AREAS.indexOf(a) + 1),
        ),
        h(
          "small",
          null,
          a.id === "medical"
            ? "▣ 納品・感染予防"
            : a.id === "lab"
              ? "▣ 入室記録"
              : a.id === "power"
                ? "▣ 妨害復旧"
                : ARK2_DEPOSITS.some((d) => d.id === a.id)
                  ? "▣ 納品装置"
                  : "",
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
            ? `協力物資・${n.people}人で各2個`
            : n.stock === -1
              ? "探索場所・残量不明"
              : "探索場所",
        },
        n.coop ? String(n.people ?? 2) : n.duration === 12000 ? "長" : "◇",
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
  const viewport = h("div", { class: "ark2-map-viewport" }, root);
  root.classList.toggle("zoom", !!ui.local.ark2MapZoom);
  viewport.addEventListener(
    "scroll",
    () => {
      ui.local.ark2MapScroll = [viewport.scrollLeft, viewport.scrollTop];
    },
    { passive: true },
  );
  queueMicrotask(() => {
    const pos = ui.local.ark2MapScroll as number[] | undefined;
    if (pos) {
      viewport.scrollLeft = pos[0];
      viewport.scrollTop = pos[1];
    }
  });
  const zoom = (value: boolean) => {
    ui.local.ark2MapZoom = value;
    ui.local.ark2MapScroll = [0, 0];
    ui.rerender();
  };
  return h(
    "div",
    { class: "ark2-map-wrap" },
    h(
      "div",
      { class: "ark2-map-tools" },
      button("全体", () => zoom(false)),
      button("拡大", () => zoom(true)),
      button("部屋を探す", async () => {
        const a = await choose(
          "地図上の部屋",
          "地図を拡大して位置を表示します。キャラクターは移動しません。",
          ARK2_AREAS.map((a) => ({ label: a.name, value: a })),
          { pauses: false, cancel: null },
        );
        if (a) {
          ui.local.ark2MapZoom = true;
          ui.local.ark2MapScroll = [
            0,
            Math.max(
              0,
              ((a.rect[1] + a.rect[3]) / 2 / H) * 1050 -
                viewport.clientHeight / 2,
            ),
          ];
          ui.rerender();
        }
      }),
    ),
    h(
      "div",
      { class: `ark2-map-layout${ui.local.ark2MapZoom ? " zoom" : ""}` },
      viewport,
      h(
        "ol",
        { class: "ark2-map-legend" },
        ARK2_AREAS.map((a, i) =>
          h(
            "li",
            null,
            h("b", { style: `color:${a.color}` }, String(i + 1)),
            h("img", {class:"ark-art-room-icon",src:ark2Asset(`ark_i_room_${a.id}`),alt:""}),
            a.name,
          ),
        ),
      ),
    ),
    h(
      "small",
      { class: "dim" },
      "◇ 通常　長：12秒　2・3：協力人数　▣ 納品装置　人物は現在見えている人だけ。地図からは移動できません。",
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
      iconButton("records", "保存", () =>
        ark2Submit(ui, { t: "note", text: note.value }),
      ),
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
      .filter(
        (e, i, all) =>
          all.findIndex(
            (x) =>
              x.round === e.round &&
              x.who === e.who &&
              x.area === e.area &&
              x.kind === e.kind,
          ) === i,
      )
      .slice(0, 30)
      .map((e) =>
        h(
          "div",
          { class: "ark2-log" },
          `${e.source === "facility" ? "端末記録 " : ""}R${e.round} ${period(e.round, e.at)}　${ui.name(e.who)}・${e.place ?? ark2AreaDef(e.area).name}${e.kind === "passage_exit" ? "・秘密通路から出た" : e.kind === "passage_enter" ? "・秘密通路に入った" : e.kind === "hide" ? "・隠れ場所のそば" : e.kind === "contact" ? `・${e.target ? ui.name(e.target) + "に" : ""}接近操作` : e.kind === "search" ? "・棚を操作" : e.kind === "terminal" ? "・端末を操作" : ""}`,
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
    )
    .filter(
      (st) =>
        privateTo ||
        !ui.local.ark2Mentions ||
        st.from === "hero" ||
        st.target === "hero",
    );
  const pageKey = `ark2Feed:${v.round}:${privateTo ?? "public"}:${!!ui.local.ark2Mentions}`;
  const pageIndex = Math.max(0, Number(ui.local[pageKey] ?? 0));
  const pages = Math.max(1, Math.ceil(feed.length / 8));
  const controls = h(
    "div",
    { class: "ark2-feed-controls" },
    !privateTo &&
      button(ui.local.ark2Mentions ? "全発言を表示" : "自分宛てに絞る", () => {
        ui.local.ark2Mentions = !ui.local.ark2Mentions;
        ui.rerender();
      }),
    button(
      "前の発言",
      () => {
        ui.local[pageKey] = Math.max(0, pageIndex - 1);
        ui.rerender();
      },
      { disabled: pageIndex === 0 },
    ),
    h("span", null, `${pageIndex + 1}/${pages}ページ · ${feed.length}件`),
    button(
      "次の発言",
      () => {
        ui.local[pageKey] = Math.min(pages - 1, pageIndex + 1);
        ui.rerender();
      },
      { disabled: pageIndex >= pages - 1 },
    ),
    button(
      `新着へ${feed.length > (pageIndex + 1) * 8 ? "（" + (feed.length - (pageIndex + 1) * 8) + "件）" : ""}`,
      () => {
        ui.local[pageKey] = pages - 1;
        ui.local.ark2Statement = null;
        ui.rerender();
      },
    ),
  );
  const messages = h(
    "div",
    { class: "ark2-messages", "data-testid": "ark2-messages" },
    controls,
    feed.slice(pageIndex * 8, (pageIndex + 1) * 8).map((st) =>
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
  const scrollKey = `${pageKey}:scroll:${pageIndex}`;
  messages.addEventListener(
    "scroll",
    () => {
      ui.local[scrollKey] = messages.scrollTop;
    },
    { passive: true },
  );
  queueMicrotask(() => {
    messages.scrollTop = Number(ui.local[scrollKey] ?? 0);
  });
  const reply =
    chosen && canTalk
      ? h(
          "div",
          { class: "ark2-replies" },
          h("small", null, `${ui.name(chosen.from)}の発言に返す`),
          chosen.from !== "hero" &&
            iconButton("question", "どこで？", () =>
              say(ui, {
                kind: "ask",
                ref: chosen.id,
                target: chosen.from,
                detail: "where",
              }),
            ),
          chosen.from !== "hero" &&
            iconButton("question", "理由は？", () =>
              say(ui, {
                kind: "ask",
                ref: chosen.id,
                target: chosen.from,
                detail: "why",
              }),
            ),
          chosen.from !== "hero" &&
            iconButton("refute", "反論する", async () => {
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
      iconButton("private", "個別発信", async () => {
        const target = await selectPerson(v, ui, "発言を個別に送る相手");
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
        ? `${ui.name(privateTo)}への個別発信。ほかの人には聞こえません。`
        : "全員に聞こえる発言。発言を選ぶと質問・反論できます。",
    ),
    messages,
    reply,
    canTalk &&
      h(
        "div",
        { class: "ark2-command" },
        iconButton("claim", "名乗る", () => void announce(ui)),
        iconButton("report", "伝える", () => void communicate(ui)),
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
const roundOffset = (round: number) =>
  (round - 1) *
  (ARK2_RULES.explore +
    ARK2_RULES.reveal +
    ARK2_RULES.meeting +
    ARK2_RULES.vote +
    ARK2_RULES.result);
const period = (round: number, at: number) =>
  ["前半", "中盤", "後半"][
    Math.min(2, Math.max(0, Math.floor((at - roundOffset(round)) / 60000)))
  ];
const confirmSpeech = async (text: string) =>
  await choose("全体へ送信", text, [{ label: "送信する", value: true }], {
    pauses: false,
    cancel: null,
  });
async function speakMenu(v: Ark2View, ui: MatchUi) {
  delete ui.local.ark2To;
  const cmd = await choose(
    "何を伝えますか？",
    "発言は本人の申告です。",
    [
      { label: "ルートを伝える", value: "route" },
      { label: "役職を名乗る", value: "claim" },
      { label: "報告・目撃・疑いを伝える", value: "report" },
    ],
    { pauses: false, cancel: null },
  );
  if (cmd === "claim") await announce(ui);
  if (cmd === "report") await communicate(ui);
  if (cmd === "route") {
    ui.local.ark2RouteEdit = [...(v.mine?.routeDraft ?? [])];
    ui.local.ark2MeetingPage = "routes";
    ui.rerender();
  }
}
async function respondTo(st: Ark2Statement, v: Ark2View, ui: MatchUi) {
  if (!v.mine?.alive || v.phase !== "meeting" || st.from === "hero") return;
  delete ui.local.ark2To;
  const isQuestion = st.kind === "ask" && st.target === "hero";
  const action = await choose(
    isQuestion ? "質問に答える" : `${ui.name(st.from)}の発言`,
    ark2StatementText(st, v, ui),
    isQuestion
      ? [
          { label: "説明する", value: "explain" },
          { label: "省略していたと説明", value: "omitted" },
          { label: "その場所には行っていない", value: "deny" },
          { label: "はっきり答えられない", value: "uncertain" },
        ]
      : [
          { label: "場所・移動を質問", value: "where" },
          { label: "理由を質問", value: "why" },
          { label: "目撃した場所が違うと反論", value: "different" },
          { label: "同意・信用を伝える", value: "defend" },
        ],
    { pauses: false, cancel: null },
  );
  if (!action) return;
  if (isQuestion)
    say(ui, {
      kind: "reply",
      ref: st.id,
      target: st.from,
      area: st.area,
      answer: action as Ark2Statement["answer"],
    });
  else if (action === "where" || action === "why") {
    const area =
      st.kind === "route" && action === "where"
        ? await selectArea()
        : undefined;
    if (st.kind === "route" && action === "where" && !area) return;
    say(ui, {
      kind: "ask",
      ref: st.id,
      target: st.from,
      detail: action,
      ...(area ? { area } : {}),
    });
  } else if (action === "defend") say(ui, { kind: "defend", target: st.from });
  else
    say(ui, {
      kind: "challenge",
      ref: st.id,
      target: st.from,
      detail: "different",
    });
}
function routeList(v: Ark2View, ui: MatchUi) {
  const edit = ui.local.ark2RouteEdit as
    NonNullable<Ark2Statement["route"]> | undefined;
  const routes = v.players.map((p) => ({
    p,
    st: [...v.statements]
      .reverse()
      .find(
        (x) =>
          x.from === p.id && x.round === v.round && x.kind === "route" && !x.to,
      ),
  }));
  return h(
    "div",
    { class: "ark2-route-list" },
    h(
      "small",
      null,
      "本人の申告です。省略・虚偽・未提出もあり、正しさを保証しません。",
    ),
    edit &&
      h(
        "section",
        { class: "ark2-route-editor" },
        h("b", null, "申告ルートを編集"),
        h(
          "div",
          null,
          edit.map((a, i) =>
            h(
              "span",
              { class: "ark2-route-chip" },
              ark2AreaDef(a).name,
              button(
                "←",
                () => {
                  if (i) {
                    [edit[i - 1], edit[i]] = [edit[i], edit[i - 1]];
                    ui.rerender();
                  }
                },
                { disabled: !i },
              ),
              button("×", () => {
                edit.splice(i, 1);
                ui.rerender();
              }),
            ),
          ),
        ),
        button(
          "部屋を追加",
          async () => {
            const a = await selectArea();
            if (a && edit.length < 12) {
              edit.push(a);
              ui.rerender();
            }
          },
          { disabled: edit.length >= 12 },
        ),
        button(
          "このルートを提出",
          async () => {
            if (
              await confirmSpeech(
                edit.map((a) => ark2AreaDef(a).name).join(" → "),
              )
            ) {
              if (say(ui, { kind: "route", route: [...edit] })) {
                delete ui.local.ark2RouteEdit;
                ui.rerender();
              }
            }
          },
          { disabled: !edit.length },
        ),
        button("編集を閉じる", () => {
          delete ui.local.ark2RouteEdit;
          ui.rerender();
        }),
      ),
    routes.map(({ p, st }) =>
      button(
        h(
          "span",
          { class: "ark2-route-row" },
          face(p.id),
          h("b", null, ui.name(p.id)),
          h(
            "span",
            null,
            st?.route?.map((a) => ark2AreaDef(a).name).join(" → ") ?? "未提出",
          ),
        ),
        () => (st ? void respondTo(st, v, ui) : undefined),
        { disabled: !st || p.id === "hero" },
      ),
    ),
    v.mine?.alive &&
      button("自分のルートを提出・編集", () => {
        ui.local.ark2RouteEdit = [
          ...(routes.find((x) => x.p.id === "hero")?.st?.route ??
            v.mine?.routeDraft ??
            []),
        ];
        ui.rerender();
      }),
  );
}
function publicChat(v: Ark2View, ui: MatchUi) {
  const feed = v.statements.filter(
    (x) => x.round === v.round && !x.to && x.kind !== "route",
  );
  const key = `ark2ChatScroll:${v.round}`;
  const messages = h(
    "div",
    { class: "ark2-messages ark2-main-feed", "data-testid": "ark2-messages" },
    feed.length
      ? feed.map((st) => {
          const q =
            st.kind === "ask"
              ? arkMeetingQuestionStatus(ui.slot.state as Ark2State, st)
              : undefined;
          return button(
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
                  ui.name(st.from),
                  st.kind === "claim" ? " · 役職申告" : "",
                ),
                h("span", null, ark2StatementText(st, v, ui)),
                q
                  ? h(
                      "small",
                      { class: "ark2-question-status" },
                      q === "answered"
                        ? "回答あり"
                        : q === "waiting"
                          ? "回答待ち"
                          : "未回答・確認を保留",
                    )
                  : null,
              ),
            ),
            () => void respondTo(st, v, ui),
            {
              cls: `ark2-message-button${st.kind === "claim" ? " ark2-claim-message" : ""}${st.kind === "ask" ? " ark-art-question" : ""}${ui.local.ark2Statement === st.id ? " selected" : ""}`,
            },
          );
        })
      : h(
          "p",
          { class: "dim" },
          "申告ルートを確認し、気になる移動や発言を選んで質問できます。",
        ),
  );
  // Keep the reader's position across timer redraws. Browsers may queue a scroll event
  // from initial layout; it must not turn following back on before restoration finishes.
  const following = ui.local[key + ":follow"] !== false;
  const readTop = Number(ui.local[key] ?? 0);
  const generation = Number(ui.local[key + ":generation"] ?? 0) + 1;
  ui.local[key + ":generation"] = generation;
  let restoring = true;
  messages.addEventListener(
    "scroll",
    () => {
      if (restoring || !messages.isConnected || ui.local[key + ":generation"] !== generation) return;
      ui.local[key] = messages.scrollTop;
      ui.local[key + ":follow"] =
        messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24;
    },
    { passive: true },
  );
  requestAnimationFrame(() => {
    if (!messages.isConnected || ui.local[key + ":generation"] !== generation) return;
    messages.scrollTop = following ? messages.scrollHeight : readTop;
    requestAnimationFrame(() => { restoring = false; });
  });
  const latest = feed.at(-1)?.id ?? 0;
  if (ui.local[key + ":follow"] !== false) ui.local[key + ":read"] = latest;
  return h(
    "div",
    { class: "ark2-chat-wrap" },
    messages,
    button(
      `新着へ ↓${ui.local[key + ":follow"] === false && latest > Number(ui.local[key + ":read"] ?? 0) ? " · 新着あり" : ""}`,
      () => {
        ui.local[key + ":follow"] = true;
        ui.rerender();
      },
      { cls: "ark2-newest" },
    ),
  );
}
function teamChat(v: Ark2View, ui: MatchUi) {
  const s = ui.slot.state as Ark2State,
    messages = arkCommView(s, "hero").filter((m) => m.team),
    mate = v.mine?.mates.find(
      (id) => v.players.find((p) => p.id === id)?.alive,
    );
  const root = h(
    "div",
    { class: "ark2-chat-wrap" },
    h("small", null, "🔒 感染者同士だけの通信"),
    h(
      "div",
      { class: "ark2-messages ark2-team-feed" },
      messages.map((m) =>
        h(
          "div",
          { class: `ark2-team-message${m.from === "hero" ? " self" : ""}` },
          face(m.from),
          h(
            "span",
            null,
            h("b", null, ui.name(m.from)),
            h("span", null, arkCommText(m, s)),
          ),
        ),
      ),
    ),
  );
  queueMicrotask(() => {
    const feed = root.querySelector(".ark2-messages")!;
    feed.scrollTop = feed.scrollHeight;
  });
  if (mate && v.mine?.alive)
    root.append(
      button("作戦を送る", async () => {
        const kind = await choose(
          "相棒への依頼",
          "相棒は状況に応じて断ったり、別案を返すこともあります。",
          [
            { label: "検査官を名乗って", value: "claim" as const },
            { label: "庇って", value: "cover" as const },
            { label: "疑いを向けて", value: "agree" as const },
            { label: "方針を相談", value: "plan" as const },
          ],
          { pauses: false, cancel: null },
        );
        if (!kind) return;
        const target =
          kind === "cover"
            ? "hero"
            : kind === "agree"
              ? await selectPerson(v, ui, "誰へ疑いを向ける？")
              : undefined;
        if (kind === "agree" && !target) return;
        ark2Submit(ui, {
          t: "communicate",
          message: { to: mate, kind, ...(target ? { target } : {}) },
        });
      }),
    );
  return root;
}
function meetingScreen(v: Ark2View, ui: MatchUi): HTMLElement {
  delete ui.local.ark2To;
  let page = String(ui.local.ark2MeetingPage ?? "chat");
  if (page === "team" && v.mine?.role !== "spreader") page = "chat";
  const events = (v.publicEvents ?? []).filter((e) => e.round === v.round),
    feed = v.statements.filter(
      (x) => x.round === v.round && !x.to && x.kind !== "route",
    );
  const readKey = `ark2PublicRead:${v.round}`;
  if (page === "chat") ui.local[readKey] = feed.length;
  const unread = Math.max(0, feed.length - Number(ui.local[readKey] ?? 0));
  const go = (key: string) => {
    ui.local.ark2MeetingPage = key;
    ui.rerender();
  };
  const body =
    v.phase === "vote"
      ? meeting(v, ui).querySelector<HTMLElement>(".ark2-vote")!
      : page === "chat"
        ? publicChat(v, ui)
        : page === "team"
          ? teamChat(v, ui)
          : h(
              "div",
              { class: "ark2-evidence" },
              h(
                "nav",
                null,
                [
                  ["routes", "申告ルート"],
                  ["proof", "公開記録"],
                  ["records", "自分の目撃"],
                  ["claims", "役職申告"],
                ].map(([key, label]) =>
                  button(label, () => go(key), {
                    cls: page === key ? "selected" : "",
                  }),
                ),
              ),
              page === "routes"
                ? routeList(v, ui)
                : page === "records"
                  ? records(v, ui)
                  : page === "claims"
                    ? h(
                        "div",
                        null,
                        h(
                          "small",
                          null,
                          "すべて本人の申告です。真実の保証ではありません。",
                        ),
                        v.players
                          .filter((p) => p.claim)
                          .map((p) =>
                            h(
                              "div",
                              { class: "ark2-claim-pin ark-art-claim-badge" },
                              face(p.id),
                              ui.name(p.id),
                              p.claim === "inspector"
                                ? "検査官と申告"
                                : "市民と申告",
                            ),
                          ),
                      )
                    : h(
                        "div",
                        { class: "ark2-public-proof" },
                        h(
                          "b",
                          { class: "ark2-cert-heading" },
                          h("img", {
                            src: ark2Asset("ark_certified_stamp"),
                            alt: "",
                          }),
                          "実行者・場所・時刻だけが確定",
                        ),
                        events.length
                          ? events.map((e) =>
                              button(
                                `${ui.name(e.from)} · ${ark2AreaDef(e.area).name} · ${period(v.round, e.at)} · ${e.kind === "switch" ? "スイッチ操作" : "公開納品 " + e.amount + "個"}`,
                                () =>
                                  void choose(
                                    "確定記録",
                                    `${ui.name(e.from)} · ${ark2AreaDef(e.area).name} · ${e.elapsed === undefined ? stamp(v, e.at) : `${Math.floor(e.elapsed / 60000)}:${String(Math.floor(e.elapsed / 1000) % 60).padStart(2, "0")}`}。同室者や感染の有無は証明しません。`,
                                    [{ label: "戻る", value: true }],
                                    { pauses: false, cancel: null },
                                  ),
                              ),
                            )
                          : h("p", null, "この探索の公開記録はありません。"),
                      ),
            );
  return h(
    "section",
    {
      class: `ark2-meeting-screen ark2-meeting-v3${page === "team" ? " team" : ""}`,
      "data-testid": "ark2-meeting",
    },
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
        `${v.phase === "vote" ? "匿名投票" : page === "team" ? "🔒 相棒通信" : "全体会議"} R${v.round}`,
      ),
      h(
        "strong",
        null,
        `${Math.floor(Math.ceil(v.phaseLeft / 1000) / 60)}:${String(Math.ceil(v.phaseLeft / 1000) % 60).padStart(2, "0")}`,
      ),
    ),
    h(
      "div",
      { class: "ark2-meeting-layout" },
      h(
        "div",
        { class: "ark2-meeting-left" },
        h(
          "div",
          { class: "ark2-participants" },
          v.players.map((p) =>
            button(
              h(
                "span",
                { class: p.alive ? "" : "dead" },
                h(
                  "small",
                  {class:p.claim ? "ark-art-claim-badge" : ""},
                  p.claim
                    ? `${p.claim === "inspector" ? "検査官" : "市民"}と申告`
                    : "",
                ),
                face(p.id),
                h("small", null, ui.name(p.id)),
              ),
              () => {
                go("routes");
              },
              { cls: "ark2-participant" },
            ),
          ),
        ),
        h("div", { class: "ark2-meeting-content" }, body),
      ),
      h(
        "aside",
        { class: "ark2-meeting-actions" },
        h(
          "div",
          { class: "ark2-meeting-dead" },
          h("small", null, "今回の死亡者"),
          (v.results.at(-1)?.deaths ?? []).length
            ? (v.results.at(-1)?.deaths ?? []).map((id) =>
                h(
                  "span",
                  {
                    title: ui.name(id),
                    "aria-label": `${ui.name(id)}・競技内死亡`,
                  },
                  face(id),
                  h("b", null, "×"),
                ),
              )
            : h("small", null, "なし"),
        ),
        v.phase !== "vote" && [
          button(
            page === "chat"
              ? "発言する"
              : `全体会議へ${unread ? ` · 新着${unread}` : ""}`,
            () => (page === "chat" ? void speakMenu(v, ui) : go("chat")),
            { disabled: page === "chat" && !v.mine?.alive },
          ),
          button("証拠を見る", () => go("routes")),
          v.mine?.role === "spreader" && button("相棒通信", () => go("team")),
        ],
        h(
          "small",
          null,
          v.phase === "vote"
            ? "誰が誰に投票したかは非公開"
            : "発言・ルートを選んで質問",
        ),
      ),
    ),
  );
}
/**
 * ARK の局面の BGM（2026-12-11 本人）：探索の間だけ Deep Haze（match_ark）、死亡発表と会議（状況・議題・根回し）は
 * ほかの競技と同じいつもの競技の曲（match_main）、投票と結果は重い曲（ark_vote）。会場の毎フレームと会議の画面から呼ぶ。
 */
export function arkBgmFor(phase: string, councilPhase?: string): "match_ark" | "match_main" | "ark_vote" | null {
  if (phase === "entry" || phase === "explore") return "match_ark";
  if (phase === "meeting" && councilPhase) return councilPhase === "vote" || councilPhase === "result" ? "ark_vote" : "match_main";
  if (phase === "reveal" || phase === "meeting") return "match_main";
  if (phase === "vote" || phase === "result") return "ark_vote";
  return null;
}
export function renderArk2(v: Ark2View, ui: MatchUi) {
  // 局面に合わせた BGM（2026-12-11 本人）：探索の間だけ Deep Haze（match_ark）、会議はほかの競技と同じいつもの競技の曲（match_main）、
  // 投票と結果は重い曲（ark_vote）。会議の間は会議の画面（arkcouncil.ts の councilSounds）が鳴らし分けるので、ここでは触らない。同じ曲なら何もしない
  const bgm = arkBgmFor(v.phase);
  if (bgm) Sound.bgm(bgm, 1200);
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
    {
      class: "ark2-tablet ark2-field-info",
      "data-testid": "ark2-tablet",
      style: `--ark-tablet-image:url("${ark2Asset("ark_tablet_bezel")}")`,
    },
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
          `R${v.round}/${ARK2_RULES.rounds} · ${{ entry: "入場待ち", explore: "探索", reveal: "感染判定", meeting: "議論", vote: "匿名投票", result: "投票結果", done: "決着" }[v.phase]} ${Math.floor(v.phaseLeft / 60000)}:${String(Math.ceil(v.phaseLeft / 1000) % 60).padStart(2, "0")} · 物資 ${v.collected}/${v.target}`,
        ),
      ),
      h(
        "div",
        { class: "ark2-role-badge", style: `color:${ARK2_ROLE[role].color}` },
        h("img", {
          src: ark2RoleArt(role),
          alt: "",
        }),
        `${ARK2_ROLE[role].name}${v.mine?.alive ? "" : " · 観戦"}`,
      ),
    ),
    h(
      "nav",
      { class: "ark2-tabs" },
      v.mine?.role === "spreader" &&
        v.mine.alive &&
        button("作戦通信", () =>
          openArkComms(ui.slot.state as Ark2State, true),
        ),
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
