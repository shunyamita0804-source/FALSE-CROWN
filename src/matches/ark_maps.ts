import { ARK_AREAS } from "./ark_layout";
import { ARK2_MAP } from './ark_deduction_layout';
import type { RoomDef, DoorDef } from "../world/maps";
import { ARK_HUB, ARK_KEYS, ARK_ROOMS } from "./ark_places";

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
  ARK2_MAP,
  {
    id: ARK_HUB,
    name: "PANDEMIC ARK",
    floor: "1F",
    area: "ground",
    theme: "arena",
    w: 40,
    h: 28,
    image: "maps/1f/ark_facility",
    ghost: true,
    belowHud: true,
    walk: [
      [2, 12, 37, 15],
      [13, 16, 14, 26],
      ...ARK_KEYS.flatMap((key) => [
        ARK_AREAS[key].rect,
        [
          ARK_AREAS[key].gate.x,
          ARK_AREAS[key].gate.y,
          ARK_AREAS[key].gate.x + 1,
          ARK_AREAS[key].gate.y,
        ] as [number, number, number, number],
      ]),
    ],
    block: [
      [3, 2, 5, 3],
      [9, 2, 11, 3],
      [16, 2, 18, 3],
      [22, 2, 24, 3],
      [29, 2, 31, 3],
      [34, 2, 36, 3],
      [3, 17, 5, 18],
      [9, 17, 11, 18],
      [16, 17, 18, 18],
      [22, 17, 24, 18],
      [29, 17, 31, 18],
      [34, 17, 36, 18],
      [6, 21, 8, 23],
      [16, 20, 18, 22],
      [19, 20, 21, 22],
      [23, 20, 24, 22],
      [29, 21, 30, 22],
      [35, 21, 36, 22],
    ],
    props: [],
    doors: [
      door("to_reception", "down", 13, 26, "reception", "to_ark", "受付室"),
      // Inactive aliases keep first-version ARK saves loadable; live play uses one room only.
      ...ARK_KEYS.map((key) => ({
        ...door(
          `to_${key}`,
          "down",
          13,
          26,
          ARK_ROOMS[key].id,
          "to_hub",
          `ark.room.${key}`,
          "ark_legacy_closed",
        ),
        noPlate: true,
      })),
    ],
    inspects: ARK_KEYS.map((key) => ({
      id: `ark_${key}_device`,
      x: ARK_AREAS[key].device.x,
      y: ARK_AREAS[key].device.y,
      area: [
        ARK_AREAS[key].device.x - 1,
        ARK_AREAS[key].device.y - 2,
        ARK_AREAS[key].device.x + 1,
        ARK_AREAS[key].device.y - 1,
      ],
      text: "",
      event: `quest_ark:${key}`,
    })),
    spots: [
      { x: 5, y: 13 },
      { x: 34, y: 14 },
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
