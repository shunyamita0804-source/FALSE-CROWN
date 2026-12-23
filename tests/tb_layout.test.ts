import { describe,it,expect } from 'vitest';
import { tbLayout,tbHandW,TB_CARD_W,TB_CARD_H,TB_CARD_GAP,TB_PERSON_W,TB_PERSON_H } from '../src/ui/games/tb_layout';
type Point={x:number;y:number};
function poly(x:number,y:number,w:number,h:number,angle:number):Point[]{const t=angle*Math.PI/180;return [[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([dx,dy])=>({x:x+dx*Math.cos(t)-dy*Math.sin(t),y:y+dx*Math.sin(t)+dy*Math.cos(t)}));}
function overlap(a:Point[],b:Point[]){for(const ps of [a,b])for(let i=0;i<ps.length;i++){const p=ps[i],q=ps[(i+1)%ps.length],n={x:p.y-q.y,y:q.x-p.x},as=a.map(v=>v.x*n.x+v.y*n.y),bs=b.map(v=>v.x*n.x+v.y*n.y);if(Math.max(...as)<=Math.min(...bs)+.01||Math.max(...bs)<=Math.min(...as)+.01)return false;}return true;}
describe('DAY7の同寸・横一直線の卓',()=>{
 for(const [w,h] of [[814,330],[844,340],[814,350],[814,370],[1000,450]])it(`${w}×${h}：30枚の四隅・人物・鍵・操作と干渉しない`,()=>{
  const q=tbLayout(w,h),cards:Point[][]=[];
  for(const p of q.seats){const r=p.angle*Math.PI/180;for(let j=0;j<5;j++){const d=(j-2)*(TB_CARD_W+TB_CARD_GAP);const c=poly(p.x+d*Math.cos(r),p.y+d*Math.sin(r),TB_CARD_W,TB_CARD_H,p.angle);for(const t of c){expect(t.x).toBeGreaterThanOrEqual(0);expect(t.x).toBeLessThanOrEqual(w);expect(t.y).toBeGreaterThanOrEqual(0);expect(t.y).toBeLessThanOrEqual(h);}cards.push(c);}}
  for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++)expect(overlap(cards[i],cards[j]),`札${i}/${j}`).toBe(false);
  const ui=q.seats.flatMap(p=>[poly(p.px+90,p.py+14,180,28,0),poly(p.x,p.far?p.tray.y-20+12:p.tray.y+p.tray.h-4+12,58,24,0)]);
  ui.push(poly(q.controls.x+q.controls.w/2,q.controls.y+q.controls.h/2,q.controls.w,q.controls.h,0),poly(q.chat.x+q.chat.w/2,q.chat.y+q.chat.h/2,q.chat.w,q.chat.h,0));
  for(let i=0;i<6;i++){expect(q.seats[i].angle).toBe(0);expect(q.seats[i].px+90).toBe(q.seats[i].x);expect(q.seats[i].y).toBe(q.seats[i<3?0:3].y);}
  for(const [ci,c] of cards.entries())for(const [uii,u] of ui.entries())expect(overlap(c,u),`札${ci}とUI${uii}`).toBe(false);
 });
});
// 2026-12-17 本人「人と人の間の5枚が上下に15枚並んで見える」→ 人ごとのトレイで名札と札をまとめる
describe('DAY7の人ごとのトレイ',()=>{
 for(const [w,h] of [[814,330],[844,339],[814,358],[1000,450]])for(const n of [5,4,3,2])it(`${w}×${h}・${n}枚：トレイは名札と札を包み、隣と離れ、中央の帯と重ならない`,()=>{
  const q=tbLayout(w,h,n),T=q.seats.map(p=>p.tray);
  for(const [i,p] of q.seats.entries()){const t=p.tray,hw=tbHandW(n);
   expect(t.x).toBeGreaterThanOrEqual(12);expect(t.x+t.w).toBeLessThanOrEqual(w-12);expect(t.y).toBeGreaterThanOrEqual(30);expect(t.y+t.h).toBeLessThanOrEqual(h-30);
   expect(t.x).toBeLessThanOrEqual(Math.min(p.x-hw/2,p.px));expect(t.x+t.w).toBeGreaterThanOrEqual(Math.max(p.x+hw/2,p.px+TB_PERSON_W));
   expect(t.y).toBeLessThanOrEqual(Math.min(p.y-TB_CARD_H/2,p.py));expect(t.y+t.h).toBeGreaterThanOrEqual(Math.max(p.y+TB_CARD_H/2,p.py+TB_PERSON_H));
   for(const band of [q.chat,q.controls])expect(t.y+t.h<=band.y+.01||t.y>=band.y+band.h-.01,`トレイ${i}と帯`).toBe(true);
  }
  for(const row of [[0,1,2],[3,4,5]])for(let k=0;k<2;k++)expect(T[row[k+1]].x-(T[row[k]].x+T[row[k]].w)).toBeGreaterThanOrEqual(20);
  expect(q.controls.h).toBeGreaterThanOrEqual(54);
 });
});
// 2026-12-22 本人「5枚の時、隣の人の1番目と5番目の札が被る。幅を狭めて、自分の札どうしは少し重なってもいい」
describe('DAY7の狭い画面（実機 852×393 の余白の内側は横734、小さい画面は横667）',()=>{
 for(const [w,h] of [[734,330],[734,372],[667,340],[700,350]])for(const n of [5,4,3,2,1])it(`${w}×${h}・${n}枚：隣のトレイと離れ、札は自分のトレイの中`,()=>{
  const q=tbLayout(w,h,n),T=q.seats.map(p=>p.tray);
  for(const row of [[0,1,2],[3,4,5]])for(let k=0;k<2;k++)expect(T[row[k+1]].x-(T[row[k]].x+T[row[k]].w)).toBeGreaterThanOrEqual(12-.01);
  for(const p of q.seats){expect(p.tray.x).toBeGreaterThanOrEqual(12);expect(p.tray.x+p.tray.w).toBeLessThanOrEqual(w-12);expect(p.x-q.handW/2).toBeGreaterThanOrEqual(p.tray.x);expect(p.x+q.handW/2).toBeLessThanOrEqual(p.tray.x+p.tray.w);}
  // 自分の札どうしの重なりは4分の1まで（番号と絵が読める）
  expect(q.step).toBeGreaterThanOrEqual(TB_CARD_W*.75);
 });
 it('広い画面と、4枚以下の時の実機では、札を重ねない',()=>{expect(tbLayout(814,350,5).gap).toBe(TB_CARD_GAP);expect(tbLayout(734,350,4).gap).toBe(TB_CARD_GAP);});
});
