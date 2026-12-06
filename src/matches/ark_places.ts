/** ARK identifiers and capacities. Legacy room IDs stay for saves; live geometry is ark_layout.ts. */
export const ARK_ID = "ark";
export const ARK_HUB = "ark_concourse";
export const ARK_KEYS = [
  "monitor",
  "medical",
  "control",
  "shelter",
  "pod",
  "isolation",
] as const;
export type ArkRoom = (typeof ARK_KEYS)[number];
export const ARK_ROOMS: Record<
  ArkRoom,
  {
    id: string;
    capacity: number;
    icon: string;
    color: string;
    door: { x: number; y: number; dir: "up" | "left" | "right" };
  }
> = {
  monitor: {
    id: "ark_monitor",
    capacity: 2,
    icon: "◉",
    color: "#6ac8f5",
    door: { x: 1, y: 6, dir: "left" },
  },
  medical: {
    id: "ark_medical",
    capacity: 3,
    icon: "✚",
    color: "#70d9bd",
    door: { x: 1, y: 12, dir: "left" },
  },
  control: {
    id: "ark_control",
    capacity: 2,
    icon: "⌘",
    color: "#e4b66e",
    door: { x: 28, y: 6, dir: "right" },
  },
  shelter: {
    id: "ark_shelter",
    capacity: 1,
    icon: "⬡",
    color: "#b3a0ee",
    door: { x: 28, y: 12, dir: "right" },
  },
  pod: {
    id: "ark_pod",
    capacity: 3,
    icon: "↑",
    color: "#83dfa5",
    door: { x: 8, y: 3, dir: "up" },
  },
  isolation: {
    id: "ark_isolation",
    capacity: 11,
    icon: "◇",
    color: "#e48787",
    door: { x: 20, y: 3, dir: "up" },
  },
};
export const arkRoomKey = (room: string): ArkRoom | null =>
  ARK_KEYS.find((key) => ARK_ROOMS[key].id === room) ?? null;
export const isArkVenue = (room: string): boolean =>
  room === ARK_HUB || arkRoomKey(room) !== null;
export const arkStart = (i: number) => ({
  x: 6 + (i % 6) * 3,
  y: 10 + Math.floor(i / 6) * 3,
});
export const arkFlag = (key: ArkRoom) => `ark_${key}_open`;
