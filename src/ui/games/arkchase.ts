/**
 * PANDEMIC ARK 新（会議なしの追いかけっこ版、2026-12-12 設計書「PANDEMIC ARK 追いかけっこ版 設計書」）の画面の部品：
 * 役職の札・結果の画面（真相の発表）。会場（歩く・逃げる・操作）は arkchasehall.ts。
 * 役職の絵は今の ARK の絵を使い回す（感染者＝感染者・協力者＝内通者・医師＝検査官・市民＝市民。12-13 に殺人鬼→感染者・騎士→医師・加護→ワクチンへ改名、id は killer/knight のまま）。
 */
import type { CharId } from "../../data/characters";
import { h } from "../dom";
import { face } from "../art";
import { Sound } from "../../audio/audio";
import type { MatchUi } from "../matchui";
import { ark2Asset } from "./arkdeduction";
import { ARKC_ROLE, ARKC_POINTS, arkcBlack, arkcRoomName, type ArkcRole, type ArkcView } from "../../matches/ark_chase";
import "./arkdeduction.css";
import "./arkart.css";
import "./arkchase.css";

export const arkcRoleArt = (role: ArkcRole) => ark2Asset(`ark_role_${ARKC_ROLE[role].art}`);
export const arkcRoleCard = (role: ArkcRole, small = false) =>
  h(
    "div",
    { class: `ark2-role-card${small ? " mini" : ""}`, style: `--role:${ARKC_ROLE[role].color}`, "data-role": role },
    h("img", { class: "ark2-role-art", src: arkcRoleArt(role), alt: `${ARKC_ROLE[role].name}の役職イラスト` }),
    h("img", { class: "ark2-role-frame", src: ark2Asset("ark_role_frame"), alt: "" }),
    h("small", { class: "ark2-role-your" }, "YOUR ROLE"),
    h("b", null, ARKC_ROLE[role].name),
    h("small", { class: "ark2-role-en" }, ARKC_ROLE[role].en),
  );

const mmss = (ms: number) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};

/** 結果：勝った陣営・全員の役職（真相の発表）・誰が誰を感染させたか・点数 */
export function renderArkc(v: ArkcView, ui: MatchUi): { main: HTMLElement } {
  if (v.phase !== "done") {
    return { main: h("div", { class: "arkc-wait" }, h("h2", null, "PANDEMIC ARK"), h("p", null, "会場で追いかけっこが続いています。")) };
  }
  Sound.bgm("ark_vote", 1200);
  const name = (id: CharId) => ui.name(id);
  const whiteWin = v.winner === "white";
  const infections = v.log.filter((e) => e.kind === "infect");
  const saves = v.log.filter((e) => e.kind === "save");
  const roleTag = (role: ArkcRole) => h("small", { class: "arkc-role-tag", style: `--role:${ARKC_ROLE[role].color}` }, ARKC_ROLE[role].name);
  const roleOf = (id: CharId) => v.outcome.find((o) => o.id === id)?.role ?? "citizen";
  return {
    main: h(
      "div",
      { class: `ark2-final arkc-final ${whiteWin ? "white" : "black"}`, "data-testid": "arkc-result" },
      h("div", { class: "arkc-final-left" },
      h("small", { class: "arkc-final-kicker" }, "PANDEMIC ARK · 真相"),
      h("h2", null, whiteWin ? "白の陣営 WIN" : "黒の陣営 WIN"),
      h("p", null, v.reason ?? ""),
      h(
        "div",
        { class: "arkc-truth" },
        (["killer", "accomplice", "knight"] as ArkcRole[]).map((role) =>
          h(
            "div",
            { class: "arkc-truth-col", style: `--role:${ARKC_ROLE[role].color}` },
            h("b", null, ARKC_ROLE[role].name),
            v.outcome.filter((o) => o.role === role).map((o) => h("span", { class: o.alive ? "" : "down" }, face(o.id), name(o.id))),
          ),
        ),
      ),
      infections.length || saves.length
        ? h(
            "div",
            { class: "arkc-log" },
            h("b", null, "記録"),
            [...infections, ...saves]
              .sort((a, b) => a.at - b.at)
              .map((e) =>
                h(
                  "div",
                  { class: `arkc-log-row ${e.kind}` },
                  h("small", null, `R${e.round}`),
                  e.kind === "infect"
                    ? `${name(e.by)}（${ARKC_ROLE[roleOf(e.by)].name}）が${name(e.target!)}を感染させた${e.area ? ` · ${arkcRoomName(e.area)}` : ""}`
                    : `${name(e.by)}のワクチンが${name(e.target!)}を守った`,
                ),
              ),
          )
        : null,
      ),
      h(
        "div",
        { class: "ark2-score-list arkc-score-list" },
        v.outcome.map((p, i) =>
          h(
            "div",
            { class: `ark2-score-row${p.alive ? "" : " down"}` },
            h("b", null, `${i + 1}`),
            face(p.id),
            h("span", null, name(p.id), roleTag(p.role)),
            h("strong", null, `${p.points} pt`),
            h("small", null, `陣営${p.victory} / 生存${p.survival} / 役割${p.personal}${arkcBlack(p.role) ? "" : p.alive ? " · 生存" : " · 感染"}`),
          ),
        ),
      ),
      h("p", { class: "dim small arkc-points-note" }, `陣営の勝ち ${ARKC_POINTS.victory} 点・生き残ったラウンドごとに ${ARKC_POINTS.perRound} 点・役割の点（感染・ロック／解除・ワクチン・鐘・応援）。`),
    ),
  };
}
export { mmss as arkcClock };
