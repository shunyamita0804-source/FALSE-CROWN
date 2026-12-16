import { describe,it,expect } from 'vitest';
import { tbLayout,TB_CARD_W,TB_CARD_H } from '../src/ui/games/tb_layout';
type Point={x:number;y:number};
function poly(x:number,y:number,w:number,h:number,angle:number):Point[]{const t=angle*Math.PI/180;return [[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([dx,dy])=>({x:x+dx*Math.cos(t)-dy*Math.sin(t),y:y+dx*Math.sin(t)+dy*Math.cos(t)}));}
function overlap(a:Point[],b:Point[]){for(const ps of [a,b])for(let i=0;i<ps.length;i++){const p=ps[i],q=ps[(i+1)%ps.length],n={x:p.y-q.y,y:q.x-p.x},as=a.map(v=>v.x*n.x+v.y*n.y),bs=b.map(v=>v.x*n.x+v.y*n.y);if(Math.max(...as)<=Math.min(...bs)+.01||Math.max(...bs)<=Math.min(...as)+.01)return false;}return true;}
describe('DAY7の同寸・横一直線の卓',()=>{
 for(const [w,h] of [[814,330],[844,340],[814,350],[814,370],[1000,450]])it(`${w}×${h}：30枚の四隅・人物・鍵・操作と干渉しない`,()=>{
  const q=tbLayout(w,h),cards:Point[][]=[];
  for(const p of q.seats){const r=p.angle*Math.PI/180;for(let j=0;j<5;j++){const d=(j-2)*48;const c=poly(p.x+d*Math.cos(r),p.y+d*Math.sin(r),TB_CARD_W,TB_CARD_H,p.angle);for(const t of c){expect(t.x).toBeGreaterThanOrEqual(0);expect(t.x).toBeLessThanOrEqual(w);expect(t.y).toBeGreaterThanOrEqual(0);expect(t.y).toBeLessThanOrEqual(h);}cards.push(c);}}
  for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++)expect(overlap(cards[i],cards[j]),`札${i}/${j}`).toBe(false);
  const ui=q.seats.flatMap(p=>[poly(p.px+90,p.py+14,180,28,0),poly(p.x,p.far?p.py-24+12:p.py+30+12,58,24,0)]);
  ui.push(poly(q.controls.x+q.controls.w/2,q.controls.y+q.controls.h/2,q.controls.w,q.controls.h,0),poly(q.chat.x+q.chat.w/2,q.chat.y+q.chat.h/2,q.chat.w,q.chat.h,0));
  for(let i=0;i<6;i++){expect(q.seats[i].angle).toBe(0);expect(q.seats[i].px+90).toBe(q.seats[i].x);expect(q.seats[i].y).toBe(q.seats[i<3?0:3].y);}
  for(const [ci,c] of cards.entries())for(const [uii,u] of ui.entries())expect(overlap(c,u),`札${ci}とUI${uii}`).toBe(false);
 });
});
