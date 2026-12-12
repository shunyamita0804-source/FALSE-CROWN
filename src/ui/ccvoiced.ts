import { t } from "../i18n/i18n";
import { h, button } from "./dom";
import { big, row, titleCard } from "./slidekit";
import type { VoicedGuide } from "./voicetut";
export function ccVoiced(): VoicedGuide {
  const slides = ["goal", "roles", "battle", "team", "device", "share"];
  return {
    name: t("eng.cc.name"),
    plainHead: true,
    steps: [
      {
        id: "title",
        title: t("eng.cc.name"),
        text: t("cc.intro"),
        build: () => ({ el: titleCard(t("eng.cc.name"), "CROWN CHASE") }),
      },
      ...slides.map((id) => ({
        id,
        title: t(`cc.slide.${id}.title`),
        text: t(`cc.slide.${id}.text`),
        build: () => ({
          el: row("", big(t(`cc.slide.${id}.icon`), t(`cc.slide.${id}.title`))),
        }),
      })),
      {
        id: "practice",
        title: t("cc.practice.title"),
        text: t("cc.practice.text"),
        build: () => {
          let finish!: () => void;
          const task = new Promise<void>((resolve) => {
            finish = resolve;
          });
          const out = h("p");
          const el = h(
            "div",
            { class: "col" },
            h("b", null, t("cc.practice.question")),
            button(t("cc.practice.attack"), () => {
              out.textContent = t("cc.practice.wrong");
            }),
            button(t("cc.practice.escort"), () => {
              out.textContent = t("cc.practice.correct");
              finish();
            }),
            out,
          );
          return { el, task, final: true, prompt: t("cc.practice.text") };
        },
      },
    ],
  };
}
