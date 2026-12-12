/** DAY4 introduction precedes team formation; there is no tablet reception. */
import { G } from "../app/game";
import type { MatchSlot } from "../core/types";
import { h } from "./dom";
import { releaseZoom, screenZoom } from "./asmbrief";
import { setScreenProvider } from "./worldscreen";
export async function cqBriefing(_slot: MatchSlot): Promise<void> {
  G.fieldVisible = true;
  G.camFocus = {
    x: 8,
    y: 4
  };
  const labels = {
    order: "DAY4 クラウン・マッチ",
    sub: "9人 · 3チーム"
  };
  setScreenProvider("main_arena", () => ({
    key: "cq-brief",
    build: () => h("div", {
      class: "ark-screen-preview"
    }, h("small", null, labels.order), h("h1", null, "FOUR DOORS"), h("b", null, "四択の回廊（仮）"), h("p", null, "相談・四択・個人の貢献"))
  }));
  await screenZoom("FOUR DOORS", "in", labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen("cq", {
      prison: false
    });
    await screenZoom("FOUR DOORS", "out", labels);
  } finally {
    G.camFocus = null;
    setScreenProvider("main_arena", null);
  }
}
