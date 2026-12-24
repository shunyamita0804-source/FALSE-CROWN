/**
 * PANDEMIC ARK 新（会議なしの追いかけっこ版、2026-12-12 設計書「PANDEMIC ARK 追いかけっこ版 設計書」）の画面の部品：
 * 役職の札・結果の画面（真相の発表）。会場（歩く・逃げる・操作）は arkchasehall.ts。
 * 役職の絵は今の ARK の絵を使い回す（感染者＝感染者・協力者＝内通者・医師＝検査官・市民＝市民。12-13 に殺人鬼→感染者・騎士→医師・加護→ワクチンへ改名、id は killer/knight のまま）。
 */
import type { CharId } from "../../data/characters";
import { h } from "../dom";
import { chaseArt } from "./arkchaseart";
import { face } from "../art";
import { Sound } from "../../audio/audio";
import type { MatchUi } from "../matchui";
import { ark2Asset } from "./arkdeduction";
import { ARKC_ROLE, ARKC_POINTS, arkcRoomName, type ArkcGameResult, type ArkcRole, type ArkcView } from "../../matches/ark_chase";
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

/**
 * 黒の役職の人にだけ見せる大事な 3 つ（役職の札の横。受付と第 2 ゲームの始まり）。
 * 2026-12-24 本人「感染者も協力者が分かるように、チュートリアルでしっかり伝えよう」
 */
export function arkcRoleTips(role: ArkcRole, mates: string[]): HTMLElement | null {
  const list: [string, string, string][] | null =
    role === "killer" ? [
      ["act_infect_idle", "誤爆に注意", "味方の協力者も感染させてしまう。だれが協力者かは、始めは分からない。"],
      ["act_cheer_idle", "支援してくれた人が協力者", "感染の待ち時間が20秒縮み、仲間の欄に名前が出る。もう誤爆しない。"],
      ["act_target_idle", "狙う", `仲間に次の相手を合図する。${mates.length ? `もう1人の感染者は${mates.join("・")}。` : ""}`],
    ] : role === "accomplice" ? [
      ["act_cheer_idle", "感染者に「支援」", "そばで押すと感染の待ち時間が20秒縮み、味方だと伝わる。白に押すとばれる。"],
      ["act_lock_idle", "感染者の探し方", "感染者が近いと、ロックの待ち時間が早く回る。だれのそばで早いかを見る。"],
      ["act_infect_idle", "誤爆に注意", "伝えるまでは、味方の感染者に感染させられることがある。"],
    ] : null;
  return list && h("div", { class: "arkc-role-tips" }, list.map(([art, head, text]) => h("div", null, h("img", { src: chaseArt(art), alt: "" }), h("p", null, h("b", null, head), text))));
}

const mmss = (ms: number) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};

/** 結果：ゲームごとの勝った陣営・役職（真相）・誰が誰を感染させたか、2 ゲームの合計点 */
export function renderArkc(v: ArkcView, ui: MatchUi): { main: HTMLElement } {
  if (v.phase !== "done") {
    return { main: h("div", { class: "arkc-wait" }, h("h2", null, "パンデミック・アーク"), h("p", null, "会場で追いかけっこが続いています。")) };
  }
  Sound.bgm("ark_vote", 1200);
  const name = (id: CharId) => ui.name(id);
  // 12-23 より前のセーブ（1 ゲーム）は、今のゲームの記録だけを同じ形にして見せる
  const games: ArkcGameResult[] = v.past.length ? v.past : [{
    game: 1, winner: v.winner ?? "white", reason: v.reason ?? "", rounds: v.round, log: v.log, bodies: v.bodies,
    roles: Object.fromEntries(v.outcome.map((o) => [o.id, { role: o.role, alive: o.alive, survived: 0 }])),
    points: Object.fromEntries(v.outcome.map((o) => [o.id, { victory: o.victory, survival: o.survival, personal: o.personal, points: o.points }])),
  }];
  const many = games.length > 1;
  /** 1 ゲームの役職と点（倒れた人は薄く） */
  const roleTag = (g: ArkcGameResult, id: CharId) => {
    const q = g.roles[id];
    return q ? h("small", { class: `arkc-role-tag${q.alive ? "" : " down"}`, style: `--role:${ARKC_ROLE[q.role].color}` }, h("b", null, ARKC_ROLE[q.role].name), `${g.points[id]?.points ?? 0}`) : null;
  };
  const me = v.outcome.find((o) => o.id === "hero");
  const page = (g: ArkcGameResult) => {
    const white = g.winner === "white", roleOf = (id: CharId) => g.roles[id]?.role ?? "citizen";
    const rows = g.log.filter((e) => e.kind === "infect" || e.kind === "save");
    return h("div", { class: `arkc-game ${white ? "white" : "black"}` },
      h("h2", null, white ? "白の陣営 WIN" : "黒の陣営 WIN", h("small", null, g.reason)),
      h("div", { class: "arkc-truth" },
        (["killer", "accomplice", "knight"] as ArkcRole[]).map((role) => {
          const ids = v.outcome.map((o) => o.id).filter((id) => roleOf(id) === role);
          return ids.length ? h("div", { class: "arkc-truth-col", style: `--role:${ARKC_ROLE[role].color}` }, h("b", null, ARKC_ROLE[role].name), ids.map((id) => h("span", { class: g.roles[id]!.alive ? "" : "down" }, face(id), name(id)))) : null;
        }),
      ),
      g.marks ? h("p", { class: "arkc-marks-hit" }, `あなたの推理の印：${g.marks.total}人中${g.marks.hit}人が当たり`) : null,
      rows.length
        ? h("div", { class: "arkc-log" }, h("b", null, "記録"), rows.map((e) =>
            h("div", { class: `arkc-log-row ${e.kind}` }, h("small", null, `R${e.round}`),
              e.kind === "infect"
                ? `${name(e.by)}が${roleOf(e.target!) === "accomplice" ? "味方の" : ""}${name(e.target!)}を感染${roleOf(e.target!) === "accomplice" ? "（誤爆）" : ""}${e.area ? ` · ${arkcRoomName(e.area)}` : ""}`
                : e.by === e.target ? `${name(e.by)}の試作抗体が感染を防いだ` : `${name(e.by)}のワクチンが${name(e.target!)}を守った`)))
        : null,
    );
  };
  const holder = h("div", { class: "arkc-game-page" }, page(games.at(-1)!));
  const tabs = many
    ? h("div", { class: "arkc-game-tabs", role: "tablist" }, games.map((g, i) => {
        const b = h("button", { type: "button", role: "tab", "aria-selected": String(i === games.length - 1), onclick: () => {
          Sound.se("page");
          tabs!.querySelectorAll("button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
          holder.replaceChildren(page(g));
        } }, `第${g.game}ゲーム`, h("i", { class: g.winner }, g.winner === "white" ? "白" : "黒"));
        return b;
      }))
    : null;
  return {
    main: h("div", { class: "ark2-final arkc-final", "data-testid": "arkc-result" },
      h("div", { class: "arkc-final-left" }, h("small", { class: "arkc-final-kicker" }, "パンデミック・アーク · 真相"),
        // 自分の点の内訳は記録より上に（下に置くと 844×390 で画面の外へ切れていた、2026-12-24）
        me ? h("p", { class: "arkc-mine" }, `あなた ${me.points}点（陣営 ${me.victory}・生存 ${me.survival}・役割 ${me.personal}）`) : null,
        tabs, holder),
      h("div", { class: "ark2-score-list arkc-score-list" },
        v.outcome.map((p, i) =>
          h("div", { class: `ark2-score-row${p.id === "hero" ? " you" : ""}` },
            h("b", null, `${i + 1}`),
            face(p.id),
            h("span", null, name(p.id)),
            h("span", { class: "arkc-tags" }, games.map((g) => roleTag(g, p.id))),
            h("strong", null, `${p.points}`),
          ),
        ),
      ),
      h("p", { class: "dim small arkc-points-note" }, `${many ? "1ゲームごとに、" : ""}陣営の勝ち 白 ${ARKC_POINTS.white} 点・黒 ${ARKC_POINTS.black} 点・生き残ったラウンドごとに ${ARKC_POINTS.perRound} 点・役割の点（感染・ロック・支援／解除・ワクチン・電磁波・応援）。`),
    ),
  };
}
export { mmss as arkcClock };
