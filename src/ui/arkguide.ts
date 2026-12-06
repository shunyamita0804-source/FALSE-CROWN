import { t } from "../i18n/i18n";
import type { VoicedGuide } from "./voicetut";
import { h, button } from "./dom";
import { ARK_ROOMS, type ArkRoom } from "../matches/ark_places";
import "./games/ark.css";

export function arkGuide(): VoicedGuide {
  const rooms: ArkRoom[] = ["monitor", "medical", "control", "shelter"];
  return {
    name: t("ark.name"),
    plainHead: true,
    bg: "quest",
    steps: [
      {
        id: "walk",
        title: t("ark.guide.walk"),
        text: t("ark.guide.walkText"),
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "div",
              { class: "ark-guide-hero" },
              "受付",
              "→",
              h("b", null, "♟"),
              "→",
              "ARK",
            ),
            h(
              "div",
              { class: "ark-guide-rooms" },
              rooms.map((key) =>
                h(
                  "div",
                  { class: "ark-guide-card" },
                  h(
                    "b",
                    { style: `color:${ARK_ROOMS[key].color}` },
                    ARK_ROOMS[key].icon,
                  ),
                  t(`ark.room.${key}`),
                  h("small", null, ` ${ARK_ROOMS[key].capacity}人`),
                ),
              ),
            ),
          ),
        }),
      },
      {
        id: "intel",
        title: t("ark.guide.trust"),
        text: t("ark.guide.trustText"),
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "div",
              { class: "ark-guide-hero" },
              h("b", null, "●"),
              "？",
              h("b", null, "○"),
            ),
            h("p", { class: "ark-guide-caption" }, t("ark.rule3")),
          ),
        }),
      },
      {
        id: "escape",
        title: t("ark.guide.escape"),
        text: t("ark.guide.escapeText"),
        build: () => ({
          el: h(
            "div",
            { class: "ark-guide-demo" },
            h("div", { class: "ark-guide-hero" }, "♟ ♟ ♟", h("b", null, "↑")),
            h("div", { class: "ark-guide-hero" }, "◇ ＋ ◇", "→", "✚"),
            h("p", { class: "ark-guide-caption" }, t("ark.rule4")),
          ),
        }),
      },
      {
        id: "practice",
        title: t("ark.guide.walk"),
        text: t("ark.guide.practice"),
        build: () => {
          let done: (() => void) | undefined;
          const note = h(
            "p",
            { class: "ark-guide-caption" },
            t("ark.guide.practice"),
          );
          const checked = new Set<ArkRoom>();
          const task = new Promise<void>((resolve) => {
            done = resolve;
          });
          const el = h(
            "div",
            { class: "ark-guide-demo" },
            h(
              "div",
              { class: "ark-guide-rooms" },
              rooms.map((key) =>
                button(
                  h(
                    "span",
                    null,
                    ARK_ROOMS[key].icon,
                    " ",
                    t(`ark.room.${key}`),
                  ),
                  () => {
                    checked.add(key);
                    note.textContent = t(`ark.effect.${key}`);
                    if (checked.size === rooms.length) done?.();
                  },
                  { cls: "ark-guide-card" },
                ),
              ),
            ),
            note,
          );
          return { el, task, final: true, prompt: t("ark.guide.practice") };
        },
      },
    ],
  };
}
