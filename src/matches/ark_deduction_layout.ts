/** ARK exploration layout B. Public walking and secret-route travel are separate. */
import {arkTerrain,arkEntryLane,ARK_DEPOSIT_DOCKS} from './ark_terrain';
import type { RoomDef } from "../world/maps";
export type Ark2Point = { x: number; y: number };
export const ARK2_ROOM = "ark_exploration";
export const ARK2_SIZE = { w: 85, h: 127 };
export const ARK2_AREAS = [
  {
    id: "lounge",
    name: "ラウンジ",
    color: "#c7a775",
    rect: [3, 3, 37, 31],
    polygon: [
      [3, 3],
      [38, 3],
      [38, 16],
      [33, 16],
      [33, 32],
      [3, 32],
    ],
    terminal: { x: 28, y: 28 },
  },
  {
    id: "library",
    name: "図書館",
    color: "#b3a8dc",
    rect: [45, 3, 76, 33],
    polygon: [
      [49, 3],
      [73, 3],
      [77, 7],
      [77, 30],
      [73, 34],
      [61, 34],
      [61, 29],
      [45, 29],
      [45, 7],
    ],
    terminal: { x: 70, y: 31 },
  },
  {
    id: "medical",
    name: "医務室",
    color: "#88c9ce",
    rect: [3, 40, 26, 63],
    polygon: [
      [3, 40],
      [27, 40],
      [27, 52],
      [20, 52],
      [20, 64],
      [3, 64],
    ],
    terminal: { x: 16, y: 60 },
  },
  {
    id: "storage",
    name: "保管室",
    color: "#dbb477",
    rect: [47, 42, 76, 65],
    polygon: [
      [47, 42],
      [77, 42],
      [77, 62],
      [65, 62],
      [65, 66],
      [47, 66],
    ],
    terminal: { x: 62, y: 63 },
  },
  {
    id: "garden",
    name: "温室",
    color: "#8bbc91",
    rect: [3, 79, 39, 114],
    polygon: [
      [3, 85],
      [9, 79],
      [29, 79],
      [29, 83],
      [35, 83],
      [40, 89],
      [40, 107],
      [33, 115],
      [9, 115],
      [3, 109],
    ],
    terminal: { x: 31, y: 111 },
  },
  {
    id: "lab",
    name: "研究室",
    color: "#86a9e1",
    rect: [46, 73, 76, 97],
    polygon: [
      [46, 73],
      [66, 73],
      [66, 78],
      [77, 78],
      [77, 98],
      [46, 98],
    ],
    terminal: { x: 70, y: 95 },
  },
  {
    id: "power",
    name: "動力室",
    color: "#d6b85b",
    rect: [54, 105, 76, 114],
    polygon: [
      [58, 105],
      [77, 105],
      [77, 115],
      [54, 115],
      [54, 110],
      [58, 110],
    ],
    terminal: { x: 58, y: 113 },
  },
] as const;
export const ARK2_CORRIDOR_ROUTES = [
  [
    [41, 7],
    [41, 36],
    [34, 36],
    [34, 68],
    [41, 68],
    [41, 101],
    [51, 101],
    [51, 118],
  ],
  [
    [38, 10],
    [45, 10],
  ],
  [
    [28, 32],
    [28, 36],
    [34, 36],
  ],
  [
    [11, 32],
    [11, 37],
    [24, 37],
    [24, 40],
  ],
  [
    [27, 47],
    [34, 47],
  ],
  [
    [10, 64],
    [10, 73],
    [34, 73],
    [34, 68],
  ],
  [
    [14, 73],
    [14, 79],
  ],
  [
    [34, 39],
    [66, 39],
    [66, 34],
  ],
  [
    [60, 39],
    [60, 42],
  ],
  [
    [34, 58],
    [47, 58],
  ],
  [
    [73, 62],
    [73, 70],
    [43, 70],
    [43, 81],
    [46, 81],
  ],
  [
    [40, 94],
    [41, 94],
  ],
  [
    [64, 98],
    [64, 101],
    [51, 101],
  ],
  [
    [51, 107],
    [58, 107],
  ],
  [
    [30, 115],
    [30, 118],
    [51, 118],
  ],
  [
    [43, 124],
    [43, 118],
    [51, 118],
  ],
] as const;
export const ARK2_BLOCKS: [number, number, number, number][] = [
  [7, 14, 16, 16],
  [23, 19, 28, 24],
  [6, 25, 12, 27],
  [48, 14, 50, 22],
  [56, 13, 58, 24],
  [64, 16, 66, 27],
  [71, 11, 73, 19],
  [6, 48, 9, 50],
  [15, 47, 18, 49],
  [6, 55, 9, 57],
  [55, 51, 58, 59],
  [64, 47, 71, 49],
  [64, 59, 68, 61],
  [7, 94, 14, 97],
  [21, 88, 24, 99],
  [13, 105, 25, 108],
  [51, 81, 55, 83],
  [63, 84, 67, 92],
  [61, 109, 67, 111],
];
export const ARK2_TASKS = [
  {
    area: "lounge",
    pos: { x: 8, y: 10 },
    people: 1,
    yieldEach: 1,
    duration: 3000,
    label: "ソファ広場",
  },
  {
    area: "lounge",
    pos: { x: 29, y: 10 },
    people: 2,
    yieldEach: 2,
    duration: 5000,
    label: "大窓の共同ケース",
  },
  {
    area: "lounge",
    pos: { x: 18, y: 28 },
    people: 1,
    yieldEach: 2,
    duration: 12000,
    label: "奥の保管箱",
  },
  {
    area: "library",
    pos: { x: 49, y: 10 },
    people: 1,
    yieldEach: 1,
    duration: 3000,
    label: "入口の返却棚",
  },
  {
    area: "library",
    pos: { x: 60, y: 11 },
    people: 3,
    yieldEach: 2,
    duration: 7000,
    label: "三連書架の操作盤",
  },
  {
    area: "library",
    pos: { x: 72, y: 25 },
    people: 1,
    yieldEach: 2,
    duration: 12000,
    label: "奥の書架裏",
  },
  {
    area: "medical",
    pos: { x: 8, y: 46 },
    people: 1,
    yieldEach: 1,
    duration: 3000,
    label: "白いベッド前",
  },
  {
    area: "medical",
    pos: { x: 14, y: 59 },
    people: 2,
    yieldEach: 2,
    duration: 5000,
    label: "奥の処置台",
  },
  {
    area: "storage",
    pos: { x: 51, y: 49 },
    people: 2,
    yieldEach: 2,
    duration: 5000,
    label: "西の共同ケース",
  },
  {
    area: "storage",
    pos: { x: 71, y: 55 },
    people: 3,
    yieldEach: 2,
    duration: 7000,
    label: "大型保管庫",
  },
  {
    area: "storage",
    pos: { x: 51, y: 62 },
    people: 1,
    yieldEach: 2,
    duration: 12000,
    label: "棚の裏の箱",
  },
  {
    area: "garden",
    pos: { x: 9, y: 91 },
    people: 2,
    yieldEach: 2,
    duration: 5000,
    label: "入口の散水盤",
  },
  {
    area: "garden",
    pos: { x: 25, y: 92 },
    people: 1,
    yieldEach: 1,
    duration: 3000,
    label: "大樹の根元",
  },
  {
    area: "garden",
    pos: { x: 31, y: 109 },
    people: 1,
    yieldEach: 2,
    duration: 12000,
    label: "温室の奥",
  },
  {
    area: "lab",
    pos: { x: 58, y: 88 },
    people: 3,
    yieldEach: 2,
    duration: 7000,
    label: "三連の実験台",
  },
  {
    area: "lab",
    pos: { x: 72, y: 91 },
    people: 1,
    yieldEach: 1,
    duration: 3000,
    label: "東の水槽前",
  },
  {
    area: "lab",
    pos: { x: 49, y: 94 },
    people: 1,
    yieldEach: 2,
    duration: 12000,
    label: "水槽の背面",
  },
  {
    area: "power",
    pos: { x: 73, y: 112 },
    people: 2,
    yieldEach: 2,
    duration: 5000,
    label: "発電機の共同盤",
  },
] as const;
export const ARK2_HIDES = [
  { pos: { x: 29, y: 27 }, label: "ラウンジのソファ裏" },
  { pos: { x: 74, y: 31 }, label: "図書館の奥の書架" },
  { pos: { x: 18, y: 61 }, label: "医務室の仕切り裏" },
  { pos: { x: 35, y: 110 }, label: "温室の大きな植栽" },
  { pos: { x: 75, y: 96 }, label: "研究室の水槽裏" },
] as const;
export const ARK2_PASSAGES = [
  {
    name: "書庫裏の連絡路",
    points: [
      [75, 24],
      [80, 24],
      [80, 84],
      [74, 84],
    ],
    exits: [
      { x: 75, y: 24 },
      { x: 74, y: 58 },
      { x: 74, y: 84 },
    ],
  },
  {
    name: "植栽裏の通路",
    points: [
      [5, 61],
      [1, 61],
      [1, 88],
      [6, 96],
    ],
    exits: [
      { x: 5, y: 61 },
      { x: 6, y: 96 },
    ],
  },
] as const;
export const ARK2_HALLS = [
  {
    id: "central_hall",
    name: "北の連絡廊下",
    color: "#a9b9c8",
    rect: [29, 1, 82, 40],
    terminal: { x: 62, y: 63 },
  },
  {
    id: "west_hall",
    name: "西の曲がり廊下",
    color: "#a9b9c8",
    rect: [1, 35, 45, 78],
    terminal: { x: 16, y: 60 },
  },
  {
    id: "east_hall",
    name: "東の連絡廊下",
    color: "#a9b9c8",
    rect: [28, 63, 82, 126],
    terminal: { x: 70, y: 95 },
  },
] as const;
export const ARK2_ZONES = [...ARK2_AREAS, ...ARK2_HALLS];
export const ARK2_DEPOSITS = ARK_DEPOSIT_DOCKS;
export type Ark2Area = (typeof ARK2_ZONES)[number]["id"];
const inside = (p: Ark2Point, r: readonly number[]) =>
  p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3];
export function ark2InPolygon(
  p: Ark2Point,
  poly: readonly (readonly number[])[],
): boolean {
  const x = p.x + 0.5,
    y = p.y + 0.5;
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (
      a[1] > y !== b[1] > y &&
      x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]
    )
      hit = !hit;
  }
  return hit;
}
const corridor = (p: Ark2Point) =>
  ARK2_CORRIDOR_ROUTES.some((route) =>
    route.some((a, i) => {
      const b = route[i + 1];
      return (
        b &&
        p.x >= Math.min(a[0], b[0]) - 1 &&
        p.x <= Math.max(a[0], b[0]) + 1 &&
        p.y >= Math.min(a[1], b[1]) - 1 &&
        p.y <= Math.max(a[1], b[1]) + 1
      );
    }),
  );
export const ark2Ground = (p: Ark2Point): boolean => {const t=arkTerrain(p);return arkEntryLane(p)||t==='floor'||(t==='outside'&&corridor(p));};
export type ArkRoomBoundary={x:number;y:number;length:number;vertical:boolean;room:string;opening:boolean};
/** Shared-floor room/corridor seams need real walls too; only crossing routes become doors. */
export const ARK2_ROOM_BOUNDARIES:ArkRoomBoundary[]=(()=>{
 const out:ArkRoomBoundary[]=[];
 const room=(p:Ark2Point)=>ARK2_AREAS.find(a=>ark2InPolygon(p,a.polygon))?.id;
 for(let y=0;y<ARK2_SIZE.h;y++)for(let x=0;x<ARK2_SIZE.w;x++){
  const a={x,y};if(!ark2Ground(a))continue;
  for(const [dx,dy] of [[1,0],[0,1]]){
   const b={x:x+dx,y:y+dy};if(!ark2Ground(b)||room(a)===room(b))continue;
   const id=room(a)??room(b);if(!id)continue;
   const vertical=!!dx,cx=x+.5+dx*.5,cy=y+.5+dy*.5;
   const opening=ARK2_CORRIDOR_ROUTES.some(route=>route.some((a,i)=>{
    const b=route[i+1];if(!b)return false;
    // A route along the outside wall must not erase that entire wall.
    return vertical ? a[1]===b[1]&&Math.abs(cy-(a[1]+.5))<=1.01&&cx>=Math.min(a[0],b[0])-.5&&cx<=Math.max(a[0],b[0])+1.5
      : a[0]===b[0]&&Math.abs(cx-(a[0]+.5))<=1.01&&cy>=Math.min(a[1],b[1])-.5&&cy<=Math.max(a[1],b[1])+1.5;
   }));
   out.push({x:(x+dx)*64,y:(y+dy)*64,length:64,vertical,room:id,opening});
  }
 }return out;
})();
const partitions=ARK2_ROOM_BOUNDARIES.filter(e=>!e.opening);
const partitionSteps=new Uint8Array(ARK2_SIZE.w*ARK2_SIZE.h);
for(const e of partitions){
 const x=e.x/64,y=e.y/64;
 if(e.vertical){partitionSteps[y*ARK2_SIZE.w+x-1]|=1;partitionSteps[y*ARK2_SIZE.w+x]|=2;}
 else {partitionSteps[(y-1)*ARK2_SIZE.w+x]|=4;partitionSteps[y*ARK2_SIZE.w+x]|=8;}
}
export function ark2PartitionStep(a:Ark2Point,b:Ark2Point):boolean{
 if([a.x,a.y,b.x,b.y].every(Number.isInteger)&&Math.abs(a.x-b.x)+Math.abs(a.y-b.y)===1){
  const direction=b.x>a.x?1:b.x<a.x?2:b.y>a.y?4:8;
  return !(partitionSteps[a.y*ARK2_SIZE.w+a.x]&direction);
 }
 const ax=(a.x+.5)*64,ay=(a.y+.5)*64,bx=(b.x+.5)*64,by=(b.y+.5)*64;
 return !partitions.some(e=>{
  const d=e.vertical?bx-ax:by-ay;if(Math.abs(d)<1e-9)return false;
  const t=((e.vertical?e.x:e.y)-(e.vertical?ax:ay))/d;if(t<=0||t>1)return false;
  const v=e.vertical?ay+(by-ay)*t:ax+(bx-ax)*t,start=e.vertical?e.y:e.x;
  return v>=start-1e-6&&v<=start+e.length+1e-6;
 });
}
const floor = new Uint8Array(ARK2_SIZE.w * ARK2_SIZE.h);
for (let y = 0; y < ARK2_SIZE.h; y++)
  for (let x = 0; x < ARK2_SIZE.w; x++) {
    const p = { x, y };
    floor[y * ARK2_SIZE.w + x] = Number(
      ark2Ground(p) &&
        !ARK2_BLOCKS.some((r) => inside(p, r)),
    );
  }
let artCollision: ((p: Ark2Point) => boolean) | null = null;
export function ark2SetArtCollision(test: ((p: Ark2Point) => boolean) | null): void { artCollision = test; }
const stepAt = { x: 0, y: 0 };
export function ark2ArtStep(from: Ark2Point, to: Ark2Point): boolean {
  if(!ark2PartitionStep(from,to))return false;
  if (artCollision?.(from)) return !artCollision?.(to);
  const steps=Math.max(1,Math.ceil(Math.hypot(to.x-from.x,to.y-from.y)*16));
  if(!artCollision)return true;
  for(let i=1;i<=steps;i++){stepAt.x=from.x+(to.x-from.x)*i/steps;stepAt.y=from.y+(to.y-from.y)*i/steps;if(artCollision(stepAt))return false;}
  return true;
}
export const ark2Floor = (p: Ark2Point): boolean =>
  p.x >= 0 &&
  p.y >= 0 &&
  p.x < ARK2_SIZE.w &&
  p.y < ARK2_SIZE.h &&
  (artCollision ? ark2Ground(p) && !artCollision(p) : !!floor[Math.round(p.y) * ARK2_SIZE.w + Math.round(p.x)]);
export const ark2Area = (p: Ark2Point): Ark2Area =>
  ARK2_AREAS.find((a) => ark2InPolygon(p, a.polygon))?.id ??
  (p.y < 40
    ? "central_hall"
    : p.y < 76 && p.x < 45
      ? "west_hall"
      : "east_hall");
export const ark2AreaDef = (id: Ark2Area) =>
  ARK2_ZONES.find((a) => a.id === id)!;
export function ark2PlaceName(p: Ark2Point): string {
  const area = ark2Area(p),
    near = [
      ...ARK2_TASKS.map((n) => ({ pos: n.pos, label: n.label })),
      ...ARK2_HIDES,
    ]
      .filter((n) => ark2Area(n.pos) === area)
      .sort(
        (a, b) =>
          Math.hypot(a.pos.x - p.x, a.pos.y - p.y) -
          Math.hypot(b.pos.x - p.x, b.pos.y - p.y),
      )[0];
  return near && Math.hypot(near.pos.x - p.x, near.pos.y - p.y) <= 5
    ? near.label
    : ark2AreaDef(area).name;
}
export function ark2Sight(a: Ark2Point, b: Ark2Point, radius = 9): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d > radius || !ark2PartitionStep(a,b)) return false;
  for (let i = 1; i < d * 5; i++) {
    const f = i / (d * 5);
    if (
      !ark2Floor({
        x: Math.round(a.x + (b.x - a.x) * f),
        y: Math.round(a.y + (b.y - a.y) * f),
      })
    )
      return false;
  }
  return true;
}
export function ark2Path(a: Ark2Point, b: Ark2Point): Ark2Point[] {
  const w = ARK2_SIZE.w,
    h = ARK2_SIZE.h,
    s = Math.round(a.y) * w + Math.round(a.x),
    t = Math.round(b.y) * w + Math.round(b.x);
  if (!ark2Floor(a) || !ark2Floor(b)) return [];
  const parents = new Int32Array(w * h);
  parents.fill(-2);
  parents[s] = -1;
  const q = new Int32Array(w * h);
  q[0] = s;
  let len = 1;
  for (let i = 0; i < len; i++) {
    const n = q[i];
    if (n === t) {
      const out: Ark2Point[] = [];
      for (let c = t; c !== s; c = parents[c])
        out.push({ x: c % w, y: Math.floor(c / w) });
      return out.reverse();
    }
    for (const m of [n - 1, n + 1, n - w, n + w])
      if (
        m >= 0 &&
        m < w * h &&
        parents[m] === -2 &&
        ark2Floor({x:m%w,y:Math.floor(m/w)}) &&
        ark2ArtStep({x:n%w,y:Math.floor(n/w)},{x:m%w,y:Math.floor(m/w)}) &&
        Math.abs((m % w) - (n % w)) +
          Math.abs(Math.floor(m / w) - Math.floor(n / w)) ===
          1
      ) {
        parents[m] = n;
        q[len++] = m;
      }
  }
  return [];
}
/** Secret transit uses this explicit route, never ordinary pathfinding. */
export function ark2PassagePath(
  route: number,
  from: number,
  to: number,
): Ark2Point[] {
  const r = ARK2_PASSAGES[route],
    a = r.exits[from],
    b = r.exits[to],
    trunk = route === 0 ? 80 : 1;
  const way = [a, { x: trunk, y: a.y }, { x: trunk, y: b.y }, b],
    out: Ark2Point[] = [{ ...a }];
  for (let i = 1; i < way.length; i++)
    while (out.at(-1)!.x !== way[i].x || out.at(-1)!.y !== way[i].y) {
      const p = out.at(-1)!;
      out.push({
        x: p.x + Math.sign(way[i].x - p.x),
        y: p.y + Math.sign(way[i].y - p.y),
      });
    }
  return out;
}
export const ark2Start = (i: number): Ark2Point => ({
  x: 42 + (i % 3),
  y: 118 + Math.floor(i / 3),
});
export const ARK2_MAP: Omit<RoomDef, "ambient"> = {
  id: ARK2_ROOM,
  name: "探索会場",
  floor: "1F",
  area: "ground",
  theme: "arena",
  w: ARK2_SIZE.w,
  h: ARK2_SIZE.h,
  image: "maps/1f/ark_exploration",
  ghost: true,
  belowHud: true,
  walk: Array.from({ length: ARK2_SIZE.w * ARK2_SIZE.h }, (_, i) => ({
    x: i % ARK2_SIZE.w,
    y: Math.floor(i / ARK2_SIZE.w),
  }))
    .filter(ark2Floor)
    .map((p) => [p.x, p.y, p.x, p.y]),
  block: ARK2_BLOCKS,
  props: [],
  inspects: [],
  spots: [ark2Start(0)],
  doors: [
    {
      id: "to_reception",
      dir: "down",
      tiles: [
        { x: 42, y: 125 },
        { x: 43, y: 125 },
      ],
      side: "bottom",
      at: 42,
      size: 2,
      to: "reception",
      toDoor: "to_ark2",
      kind: "iron",
      label: "受付室",
      // 通路は3マス幅（42〜44）。扉のマスは2つなので、矢印と札は通路の中央に出す
      markX: 43.5 * 64,
    },
  ],
};
