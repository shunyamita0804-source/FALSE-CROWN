/** Compact private channels shared by the receipt, tablet and meeting screens. */
import { G, save } from "../app/game";
import type { CharId } from "../data/characters";
import { NPC_BY_ID } from "../data/characters";
import { friendOf, respectOf } from "../core/friendship";
import {
  ark2PhaseLeft,
  ark2Act,
  type Ark2State,
} from "../matches/ark_deduction";
import {
  arkCommView,
  arkCommValid,
  arkCommTick,
  arkCommIntro,
  type ArkCommInput,
  type ArkCommMessage,
} from "../matches/ark_communication";
import { ark2AreaDef } from "../matches/ark_deduction_layout";
import { h, button, openLayer, closeLayer, closeX, choose } from "./dom";
import { face } from "./art";
import { getLang } from "../i18n/i18n";
import { withEmoji } from "../npc/emoji";
import { arkAddress, arkSpeech } from "./arkdialogue";
const asset = (name: string) =>
  `${import.meta.env.BASE_URL}assets/ui/ark/${name}.png`;
const name = (id?: CharId) =>
  !id ? "相手" : id === "hero" ? "あなた" : NPC_BY_ID[id].short;
const reason = {
  danger: "推理や観察が鋭い相手を先に抑えたい。",
  score: "公開得点の高い相手を先に抑えたい。",
  duplicate: "同じ相手への感染操作を重ねるのは避けよう。",
  witness: "会議の発言と照らし合わせて、判断の根拠を確かめたい。",
  trust: "信頼している。ただし、人前では根拠も添えよう。",
  caution: "まだ判断材料が足りない。先に場所と時刻を確かめたい。",
  separate: "同じ場所へ固まらず、別の相手を見よう。",
  privacy: "ここだけの自己申告として聞いてほしい。",
  honesty: "分かっていることだけを話す。",
};
export function arkCommText(m: ArkCommMessage, s: Ark2State): string {
  const target = arkAddress(m.from, m.target, name(m.target), true),
    r = m.reason ? reason[m.reason] : "";
  const labels = {
    citizen: "市民",
    inspector: "検査官",
    spreader: "感染者",
    insider: "内通者",
  };
  const ref = s.communication?.messages.find((x) => x.id === m.ref);
  const task =
    ref?.kind === "claim"
      ? "検査官を名乗る"
      : ref?.kind === "cover"
        ? `${target}を庇う`
        : ref?.kind === "agree"
          ? `${target}への意見に賛成する`
          : `${target}を狙う`;
  let text: string;
  switch (m.kind) {
    case "plan":
      text = "探索前に、誰を狙うかと会議での役割を決めたい。";
      break;
    case "location":
      text = m.area
        ? `現在地は${ark2AreaDef(m.area).name}。`
        : "まだ会場には入っていない。";
      break;
    case "infected":
      text = `${target}への感染操作を済ませた。結果は探索終了まで未確認。`;
      break;
    case "target":
      text = `こちらは${target}を狙う。${r}`;
      break;
    case "request_target":
      text = `${target}を狙ってほしい。${r}`;
      break;
    case "cover":
      text = `会議では${target}を庇ってほしい。`;
      break;
    case "claim":
      text = m.team
        ? "会議で検査官を名乗ってほしい。"
        : "会議で役職を名乗ってほしい。";
      break;
    case "agree":
      text = `${target}を疑う意見に賛成してほしい。${r}`;
      break;
    case "ask_role":
      text = m.role
        ? `${labels[m.role]}だと伝える。${r}（本人の申告）`
        : "本当の役職を教えてほしい。";
      break;
    case "accept":
      text = `${task}方針を引き受ける。${r}`;
      break;
    case "decline":
      text = `そのままでは引き受けられない。${r}`;
      break;
    default:
      if (m.topic) {
        const asking = m.from === "hero";
        text =
          m.topic === "mood"
            ? asking
              ? "緊張してる？"
              : m.reason === "trust"
                ? "緊張はある。でも、一緒に話せる相手がいるのは助かる。"
                : "緊張はある。だから、まず状況を整理したい。"
            : m.topic === "support"
              ? asking
                ? "一緒だと心強いよ。"
                : m.reason === "trust"
                  ? "その言葉はうれしい。意見が違う時も、きちんと話そう。"
                  : "声をかけてくれたことは受け取った。判断はそれぞれで確かめよう。"
              : asking
                ? "今の状況をどう見てる？"
                : "今は見たことと聞いた話を分けて考えている。断定する前に、場所と時刻を確かめたい。";
        break;
      }
      text = m.target
        ? `${target}の件は記録した。${r}`
        : r || "状況をどう見ているか、聞かせてほしい。";
  }
  return m.from === "hero"
    ? text
    : withEmoji(
        arkSpeech(m.from, m.kind, text, true, m.id),
        m.from,
        `ark.${m.kind === "accept" ? "Yes" : m.kind === "decline" ? "refuse" : m.kind === "chat" && m.reason === "trust" ? "Warm" : "info"}.${m.id}`,
        getLang(),
        G.state?.actors[m.from]?.rel.hero?.like,
      );
}
export function syncArkComms(s: Ark2State): void {
  const game = G.state!;
  s.commContext = { friend: {}, respect: {}, scores: {} };
  const previous = game.history.at(-1);
  for (const id of s.players) {
    s.commContext.scores[id] = previous?.mainScores[id] ?? 0;
    if (id !== "hero") {
      s.commContext.friend[id] = friendOf(game, id);
      s.commContext.respect[id] = respectOf(game, id);
    }
  }
}
export function openArkComms(s: Ark2State, onlyTeam = false): void {
  syncArkComms(s);
  arkCommTick(s);
  let selected = s.players.find(
    (id) =>
      id !== "hero" &&
      s.p[id]?.alive &&
      (!onlyTeam || s.p[id]?.role === "spreader"),
  );
  if (!selected || (onlyTeam && s.p.hero?.role !== "spreader")) return;
  let page = 0,
    section: "strategy" | "chat" = "strategy";
  let layer: ReturnType<typeof openLayer>;
  let timer: ReturnType<typeof setInterval>;
  const root = h("section", {
    class: "ark2-comms",
    "data-testid": "ark2-comms",
    style: [
      "private_panel",
      "team_header",
      "private_header",
      "bubble_self",
      "bubble_peer",
      "bubble_proposal",
    ]
      .map((k) => `--ark-${k.replaceAll("_", "-")}:url("${asset("ark_" + k)}")`)
      .join(";"),
  });
  const close = () => {
    clearInterval(timer);
    closeLayer(layer);
    save();
  };
  const send = (input: ArkCommInput) => {
    if (arkCommValid(s, "hero", input)) {
      ark2Act(s, "hero", { t: "communicate", message: input });
      save();
      draw();
    }
  };
  const target = async (kind: ArkCommInput["kind"]) => {
    const ids =
      kind === "infected"
        ? (s.p.hero?.infectionAttempts ?? [])
            .filter((x) => x.round === s.round)
            .map((x) => x.target)
        : s.players.filter(
            (id) =>
              s.p[id]?.alive &&
              id !== "hero" &&
              (!["target", "request_target"].includes(kind) ||
                s.p[id]?.role !== "spreader"),
          );
    const who = await choose<CharId | null>(
      "相手を指定",
      "この通信は受信者だけに届きます。",
      [...new Set(ids)].map((id) => ({
        label: name(id),
        value: id,
        icon: face(id),
      })),
      { pauses: false, cancel: null },
    );
    if (who && selected) send({ to: selected, kind, target: who });
  };
  const status = () =>
    `PRIVATE · ${{ entry: "競技前（時計停止）", explore: "探索", reveal: "感染判定", meeting: "会議", vote: "匿名投票・閉じて投票してください", result: "投票結果", done: "決着" }[s.phase]}${s.phase === "entry" ? "" : ` · ${Math.ceil(ark2PhaseLeft(s) / 1000)}秒`} · 自己申告を含みます。`;
  function draw() {
    if (selected) arkCommIntro(s, selected, "hero");
    const scroll = root.querySelector(".ark2-comms-feed")?.scrollTop ?? 0;
    const to = selected!,
      team = s.p.hero?.role === "spreader" && s.p[to]?.role === "spreader";
    root.classList.toggle("ark2-comms-team", team);
    const feed = arkCommView(s, "hero").filter(
      (m) =>
        (m.from === "hero" && m.to === to) ||
        (m.from === to && m.to === "hero"),
    );
    const pages = Math.max(1, Math.ceil(feed.length / 6));
    page = Math.min(page, pages - 1);
    if (s.communication) {
      s.communication.reads ??= {};
      s.communication.reads[to] = Math.max(
        s.communication.reads[to] ?? 0,
        ...feed
          .slice(page * 6, page * 6 + 6)
          .filter((m) => m.to === "hero")
          .map((m) => m.id),
      );
    }
    const canSend =
      !!s.p.hero?.alive &&
      !!s.p[to]?.alive &&
      ["entry", "explore", "meeting"].includes(s.phase) &&
      (s.phase !== "explore" || team);
    const cmd = (label: string, kind: ArkCommInput["kind"], pick = false) =>
      button(label, () => (pick ? target(kind) : send({ to, kind })), {
        disabled: !canSend || (!pick && !arkCommValid(s, "hero", { to, kind })),
      });
    root.replaceChildren(
      h(
        "header",
        null,
        h("img", {
          class: "ark2-comms-lock",
          src: asset("ark_private_lock"),
          alt: "非公開",
        }),
        h(
          "div",
          null,
          h("b", null, team ? "感染者の作戦通信" : "個別相談"),
          h("small", { class: "ark2-comms-clock" }, status()),
        ),
        closeX("閉じる", close),
      ),
      h(
        "nav",
        null,
        s.players
          .filter(
            (id) =>
              id !== "hero" &&
              s.p[id]?.alive &&
              (!onlyTeam || s.p[id]?.role === "spreader"),
          )
          .map((id) =>
            button(
              h(
                "span",
                { class: "ark2-contact-label" },
                name(id),
                (s.communication?.messages ?? []).some(
                  (m) =>
                    m.from === id &&
                    m.to === "hero" &&
                    m.id > (s.communication?.reads?.[id] ?? 0),
                )
                  ? h("img", {
                      class: "ark2-unread-dot",
                      src: asset("ark_unread_dot"),
                      alt: "新着",
                    })
                  : null,
              ),
              () => {
                selected = id;
                page = 0;
                draw();
              },
              { cls: id === to ? "selected" : "" },
            ),
          ),
      ),
      h(
        "div",
        { class: "ark2-comms-pages" },
        button(
          "前へ",
          () => {
            page--;
            draw();
          },
          { disabled: page === 0 },
        ),
        h("span", null, `${page + 1}/${pages}`),
        button(
          "次へ",
          () => {
            page++;
            draw();
          },
          { disabled: page === pages - 1 },
        ),
        button(`新着へ（${feed.length}件）`, () => {
          page = pages - 1;
          draw();
        }),
      ),
      h(
        "div",
        { class: "ark2-comms-feed" },
        feed.slice(page * 6, page * 6 + 6).map((m) =>
          h(
            "article",
            {
              class:
                m.from === "hero"
                  ? "ark2-comms-self"
                  : [
                        "request_target",
                        "cover",
                        "claim",
                        "agree",
                        "plan",
                      ].includes(m.kind)
                    ? "ark2-comms-proposal"
                    : "ark2-comms-peer",
            },
            face(m.from),
            h(
              "div",
              null,
              h(
                "b",
                null,
                m.to === "hero" &&
                  [
                    "request_target",
                    "cover",
                    "claim",
                    "agree",
                    "plan",
                  ].includes(m.kind) &&
                  h("img", {
                    class: "ark2-request-pin",
                    src: asset("ark_request_pin"),
                    alt: "提案",
                  }),
                `${name(m.from)} · R${m.round}`,
              ),
              h("p", null, arkCommText(m, s)),
              m.to === "hero" &&
                ["request_target", "cover", "claim", "agree", "plan"].includes(
                  m.kind,
                ) &&
                h(
                  "div",
                  null,
                  ["accept", "decline"].map((kind) =>
                    button(
                      kind === "accept" ? "引き受ける" : "断る",
                      () =>
                        send({
                          to: m.from,
                          kind: kind as "accept" | "decline",
                          ref: m.id,
                        }),
                      {
                        disabled: !arkCommValid(s, "hero", {
                          to: m.from,
                          kind: kind as "accept" | "decline",
                          ref: m.id,
                        }),
                      },
                    ),
                  ),
                ),
            ),
          ),
        ),
      ),
      h(
        "nav",
        null,
        button("連携・相談", () => {
          section = "strategy";
          draw();
        }),
        button("普通に話す", () => {
          section = "chat";
          draw();
        }),
      ),
      h(
        "div",
        { class: "ark2-comms-commands" },
        section === "chat"
          ? [
              ...(
                [
                  ["mood", "緊張してる？"],
                  ["support", "一緒だと心強い"],
                  ["read", "今どう見てる？"],
                ] as const
              ).map(([topic, label]) =>
                button(label, () => send({ to, kind: "chat", topic }), {
                  disabled: !arkCommValid(s, "hero", {
                    to,
                    kind: "chat",
                    topic,
                  }),
                }),
              ),
              cmd("本当の役職は？", "ask_role"),
            ]
          : [
              ...(team
                ? [
                    cmd("作戦を相談", "plan"),
                    cmd("現在地を共有", "location"),
                    cmd("感染操作を報告", "infected", true),
                    cmd("自分が狙う相手", "target", true),
                    cmd("狙ってほしい相手", "request_target", true),
                  ]
                : []),
              ...(["entry", "meeting"].includes(s.phase)
                ? [
                    button(
                      "私を庇って",
                      () => send({ to, kind: "cover", target: "hero" }),
                      {
                        disabled: !arkCommValid(s, "hero", {
                          to,
                          kind: "cover",
                          target: "hero",
                        }),
                      },
                    ),
                    cmd("誰かを庇って", "cover", true),
                    cmd("役職を名乗って", "claim"),
                    cmd("疑いに賛成して", "agree", true),
                    cmd("本当の役職は？", "ask_role"),
                  ]
                : []),
            ],
      ),
    );
    const el = root.querySelector(".ark2-comms-feed");
    if (el) el.scrollTop = scroll;
  }
  draw();
  layer = openLayer(h("div", { class: "overlay ark2-comms-overlay" }, root), {
    pausesClock: false,
    name: "ark2Comms",
    sticky: true,
    onCancel: close,
  });
  let key = `${s.seq}:${s.phase}`;
  timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
      return;
    }
    const clock = root.querySelector(".ark2-comms-clock");
    if (clock) clock.textContent = status();
    const next = `${s.seq}:${s.phase}`;
    if (next !== key) {
      key = next;
      draw();
    }
  }, 500);
}
