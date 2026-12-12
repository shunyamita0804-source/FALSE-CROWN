/** Match-local preparation and unanimous distribution UI. */
import type { CharId } from "../../data/characters";
import {
  CC_ROLES,
  ccEqual,
  ccGroup,
  type CcState,
  type CcView,
  type CcRole,
} from "../../matches/cc";
import { face } from "../art";
import { button, closeX, h, type Child } from "../dom";
import type { MatchUi } from "../matchui";
import "./cc.css";
export const CC_ROLE_NAMES: Record<CcRole, string> = {
  sword: "ソード",
  shield: "シールド",
  healer: "ヒーラー",
};
export const CC_ROLE_ICONS: Record<CcRole, string> = {
  sword: "⚔",
  shield: "⬟",
  healer: "✚",
};
export const CC_COLORS = ["#e46c72", "#7baff7", "#78cc9a"];
export const CC_TEAM_NAMES = ["赤", "青", "緑"];
export function renderCc(
  v: CcView,
  ui: MatchUi,
): { main: Child; side?: Child } {
  const me = v.me,
    p = me ? v.p[me] : null,
    s = ui.slot.state as CcState;
  const person = (id: CharId) =>
    h(
      "div",
      { class: "cc-person" },
      face(id),
      h("b", null, ui.name(id)),
      h("span", null, v.p[id]?.role ? CC_ROLE_NAMES[v.p[id].role!] : ""),
    );
  const head = h(
    "header",
    null,
    h("b", null, "CROWN CHASE"),
    h("span", null, "クラウンチェイス"),
    h("strong", null, `ROUND ${v.round + 1}/3`),
    v.phase !== "done" && (ui.hallBack || !ui.slot.practice)
      ? closeX(
          "ホールへ戻る",
          () => {
            if (ui.hallBack) {
              ui.hallBack();
              return;
            }
            // Recover a main-match screen opened without the field controller.
            ui.hallMode = true;
            CC.live?.(s);
            ui.submit({ t: "pulse" });
          },
          "cc-panel-close",
        )
      : null,
  );
  let body: Child;
  if (v.phase === "forming")
    body = h(
      "div",
      { class: "cc-formation" },
      h("h2", null, "仲間を誘って、3人チームを作る"),
      h(
        "p",
        null,
        "ホールで近づいて「チームに誘う」。NPCからの誘いにも返答できます。",
      ),
      ...v.groups.map((g) =>
        h(
          "div",
          { class: "cc-party" },
          g.map(person),
          h("b", null, `${g.length}/3`),
        ),
      ),
      h(
        "p",
        null,
        me && ccGroup(s, me).length === 3
          ? "チーム成立。受付で待ち合わせます。"
          : "結成に時間制限はありません。",
      ),
    );
  else if (v.phase === "equip" && p) {
    const group = v.teams[p.team];
    body = h(
      "div",
      { class: "cc-preparation", style: `--team:${CC_COLORS[p.team]}` },
      h("h2", null, `${CC_TEAM_NAMES[p.team]}チーム · 装備と作戦`),
      h("div", { class: "cc-party" }, group.ids.map(person)),
      h(
        "div",
        { class: "cc-equipment" },
        CC_ROLES.map((role) => {
          const taker = group.ids.find((id) => v.p[id].role === role);
          return h(
            "div",
            { class: "cc-equipment-slot" },
            h("strong", null, taker ? "" : CC_ROLE_ICONS[role]),
            h("b", null, CC_ROLE_NAMES[role]),
            taker
              ? h("span", null, `${ui.name(taker)}が所持`)
              : button("装備を取る", () => ui.submit({ t: "equip", role }), {
                  kind: "primary",
                }),
          );
        }),
      ),
      h("p", null, "攻撃・防衛・回復を分担。装備変更は戦闘前だけ。"),
      typeof ui.local.ccOrders === "function"
        ? button("作戦を相談", () => {
            void (ui.local.ccOrders as () => Promise<void>)();
          })
        : null,
      button("準備完了", () => ui.submit({ t: "ready" }), {
        disabled: !p.role,
        kind: "primary",
      }),
    );
  } else if (v.phase === "share" && p) {
    const g = v.teams[p.team],
      key = `${v.round}:${p.team}`,
      L = ui.local as { ccKey?: string; ccShares?: number[] };
    if (L.ccKey !== key) {
      L.ccKey = key;
      L.ccShares = [...g.proposal];
    }
    const values = L.ccShares!;
    const total = h(
      "b",
      { class: "cc-share-total" },
      `合計 ${values.reduce((a, b) => a + b, 0)} / ${g.points}`,
    );
    const inputs = g.ids.map((id, i) => {
      const input = h("input", {
        type: "number",
        step: 1,
        value: String(values[i]),
        "aria-label": `${ui.name(id)}の取り分`,
        oninput: (e: Event) => {
          values[i] = Number((e.target as HTMLInputElement).value);
          total.textContent = `合計 ${values.reduce((a, b) => a + b, 0)} / ${g.points}`;
        },
      });
      const m = v.p[id].metrics;
      return h(
        "div",
        { class: "cc-share-row" },
        person(id),
        h(
          "small",
          null,
          `王冠 ${m.crown}回 · 破壊ダメージ ${m.crystal} · 回復 ${m.heal} · 護衛 ${Math.floor(m.escort / 1000)}秒 · 防衛 ${Math.floor(m.defend / 1000)}秒 · 装置 ${m.device}回`,
        ),
        input,
        h("span", null, g.votes.includes(id) ? "賛成" : "考え中"),
      );
    });
    body = h(
      "div",
      { class: "cc-share" },
      h("h2", null, `今回 ${g.points}点を3人で分ける`),
      h("p", null, "貢献は交渉の材料です。自動加点ではありません。"),
      h("div", null, inputs),
      total,
      h(
        "div",
        { class: "cc-share-actions" },
        button("均等案を作る", () => {
          L.ccShares = ccEqual(s, p.team);
          ui.rerender();
        }),
        button("自分の案を出す", () =>
          ui.submit({ t: "propose", shares: [...values] }),
        ),
        button("現在の案に賛成", () => ui.submit({ t: "vote", yes: true }), {
          kind: "primary",
          disabled: g.settled,
        }),
        button("反対", () => ui.submit({ t: "vote", yes: false }), {
          disabled: g.settled,
        }),
      ),
      h(
        "div",
        { class: "cc-current-offer" },
        "現在の案：",
        g.ids.map((id, i) => `${ui.name(id)} ${g.proposal[i]}点`).join(" ／ "),
      ),
      h(
        "small",
        null,
        g.settled
          ? "分配確定。ほかのチームを待っています。"
          : "全員の賛成で確定。時間切れは均等分配。",
      ),
      h(
        "div",
        { class: "cc-conversation" },
        v.log
          .filter((e) => e.kind === "proposal" || e.kind === "share")
          .slice(-5)
          .map((e) => h("p", null, e.who ? ui.name(e.who) : "", e.text)),
      ),
    );
  } else if (v.phase === "done")
    body = h(
      "div",
      { class: "cc-results" },
      h("h2", null, "個人累計順位"),
      CC.ranking(s).map((ids, i) =>
        h(
          "div",
          { class: "cc-share-row" },
          h("b", null, String(i + 1)),
          person(ids[0]),
          h("strong", null, `${v.scores[ids[0]]}点`),
        ),
      ),
      h("small", null, "同点はアセンブルパズルの優先順位。"),
    );
  else
    body = h(
      "div",
      { class: "cc-overview" },
      h(
        "h2",
        null,
        v.phase === "entry"
          ? "受付奥の扉から会場へ"
          : v.phase === "countdown"
            ? "開始まで"
            : "王冠を奪い、仲間と帰還する",
      ),
      h("strong", null, Math.ceil(v.left / 1000)),
      v.teams.map((g, i) =>
        h(
          "div",
          { class: "cc-party", style: `border-color:${CC_COLORS[i]}` },
          h("b", null, `${CC_TEAM_NAMES[i]} ${g.points}点`),
          g.ids.map(person),
        ),
      ),
      h("p", null, "操作画面を閉じてフィールドへ戻れます。"),
    );
  return { main: h("div", { class: "cc-panel" }, head, body) };
}
import { CC } from "../../matches/cc";
