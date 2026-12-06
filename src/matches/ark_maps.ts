import type { RoomDef, DoorDef } from "../world/maps";
import { ARK_HUB, ARK_KEYS, ARK_ROOMS, arkFlag } from "./ark_places";

const door = (
  id: string,
  dir: DoorDef["dir"],
  x: number,
  y: number,
  to: string,
  toDoor: string,
  label: string,
  lock?: string,
): DoorDef => ({
  id,
  dir,
  tiles: [
    { x, y },
    {
      x: x + (dir === "up" || dir === "down" ? 1 : 0),
      y: y + (dir === "left" || dir === "right" ? 1 : 0),
    },
  ],
  side: ({ up: "top", down: "bottom", left: "left", right: "right" } as const)[
    dir
  ],
  at: dir === "up" || dir === "down" ? x : y,
  size: 2,
  to,
  toDoor,
  kind: "iron",
  label,
  lock,
});
const furnitureBlocks = (
  key: (typeof ARK_KEYS)[number],
): NonNullable<RoomDef["block"]> =>
  key === "shelter"
    ? [[8, 6, 11, 8]]
    : key === "pod"
      ? [
          [3, 6, 6, 8],
          [8, 6, 11, 8],
          [12, 6, 16, 8],
        ]
      : key === "monitor" || key === "control"
        ? [
            [3, 7, 6, 7],
            [13, 7, 16, 7],
          ]
        : [
            [3, 6, 6, 7],
            [13, 6, 16, 7],
          ];
export const ARK_MAPS: Omit<RoomDef, "ambient">[] = [
  {
    id: ARK_HUB,
    name: "ARK 共用通路",
    floor: "1F",
    area: "ground",
    theme: "arena",
    w: 30,
    h: 20,
    image: "maps/1f/ark_concourse",
    ghost: true,
    walk: [
      [2, 4, 27, 17],
      [1, 6, 1, 7],
      [1, 12, 1, 13],
      [28, 6, 28, 7],
      [28, 12, 28, 13],
      [8, 3, 9, 3],
      [20, 3, 21, 3],
      [14, 18, 15, 18],
    ],
    block: [
      [12, 7, 17, 8],
      [4, 15, 8, 16],
      [21, 15, 25, 16],
    ],
    props: [],
    doors: [
      ...ARK_KEYS.map((key) => {
        const r = ARK_ROOMS[key];
        return door(
          `to_${key}`,
          r.door.dir,
          r.door.x,
          r.door.y,
          r.id,
          "to_hub",
          `ark.room.${key}`,
          arkFlag(key),
        );
      }),
      door("to_reception", "down", 14, 18, "reception", "to_ark", "受付室"),
    ],
    signs: [
      {
        text: "PANDEMIC ARK",
        x: 960,
        y: 116,
        depth: 1,
        size: 28,
        color: "#d3e8ef",
      },
    ],
    inspects: [
      {
        id: "ark_terminal",
        x: 15,
        y: 9,
        area: [12, 7, 17, 8],
        text: "",
        event: "quest_ark:terminal",
      },
    ],
    spots: [
      { x: 6, y: 9 },
      { x: 22, y: 10 },
    ],
  },
  ...ARK_KEYS.map((key): Omit<RoomDef, "ambient"> => ({
    id: ARK_ROOMS[key].id,
    name: `ark.room.${key}`,
    floor: "1F",
    area: "ground",
    theme: "arena",
    w: 20,
    h: 14,
    image: `maps/1f/ark_${key}`,
    ghost: true,
    belowHud: true,
    walk: [
      [2, 4, 17, 10],
      [9, 11, 10, 12],
    ],
    block: [[3, 4, 6, 5], [13, 4, 16, 5], ...furnitureBlocks(key)],
    props: [],
    doors: [
      door(
        "to_hub",
        "down",
        9,
        12,
        ARK_HUB,
        `to_${key}`,
        "ARK 共用通路",
        "arkOpen",
      ),
    ],
    inspects: [
      {
        id: `ark_${key}_device`,
        x: 10,
        y: 5,
        area: [8, 2, 11, 4],
        text: "",
        event: `quest_ark:${key}`,
      },
    ],
    spots: [
      { x: 5, y: 10 },
      { x: 14, y: 10 },
      { x: 8, y: 10 },
    ],
  })),
];
