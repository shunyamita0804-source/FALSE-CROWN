/** DAY4 introduction precedes team formation; there is no tablet reception. */
import { G } from "../app/game";
import type { MatchSlot } from "../core/types";
import { t } from "../i18n/i18n";
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from "./asmbrief";
import { setScreenProvider } from "./worldscreen";
export async function cqBriefing(_slot: MatchSlot): Promise<void> {
  G.fieldVisible = true;
  G.camFocus = {
    x: 8,
    y: 4
  };
  const labels = mainZoomLabels(G.state!.day);
  const name = t("eng.cq.name");
  setScreenProvider("main_arena", () => ({
    key: "cq-brief",
    build: () => mainScreenPreview(name, labels, "相談・四択・個人の貢献"),
  }));
  await screenZoom(name, "in", labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen("cq", {
      prison: false
    });
    await screenZoom(name, "out", labels);
  } finally {
    G.camFocus = null;
    setScreenProvider("main_arena", null);
  }
}
