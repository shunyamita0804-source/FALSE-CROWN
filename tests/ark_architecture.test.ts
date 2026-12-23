import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {arkArchitectureEdges} from '../src/ui/games/arkarchitecture';
import {ARK2_CORRIDOR_ROUTES,ARK2_ROOM_BOUNDARIES,ARK2_AREAS,ark2Ground,ark2ArtStep,ark2PartitionStep,ark2Sight,ark2Path} from '../src/matches/ark_deduction_layout';
import {arkSightPolygon} from '../src/ui/games/arkvisibility';
import {arkPaintedOver,arkPaintedWall,arkWallPlan} from '../src/ui/games/arkwallplan';
import manifest from '../resources/ark_1209/manifest.json';

describe('ARK finished architecture',()=>{
 it('gives every room an explicit door and closes the long garden/corridor seam',()=>{
  for(const room of ARK2_AREAS)expect(ARK2_ROOM_BOUNDARIES.some(e=>e.room===room.id&&e.opening),room.id).toBe(true);
  expect(ark2ArtStep({x:39,y:100},{x:40,y:100})).toBe(false);
  expect(ark2Sight({x:39,y:100},{x:41,y:100})).toBe(false);
  expect(ark2ArtStep({x:39,y:94},{x:40,y:94})).toBe(true);
  const path=ark2Path({x:39,y:100},{x:41,y:100});expect(path.length).toBeGreaterThan(2);
  for(const [i,p] of path.entries())expect(ark2ArtStep(i?path[i-1]:{x:39,y:100},p)).toBe(true);
 });
 it('uses the same barrier for every shared-floor seam and leaves every doorway passable',()=>{
  for(const e of ARK2_ROOM_BOUNDARIES){
   const a=e.vertical?{x:e.x/64-1,y:e.y/64}:{x:e.x/64,y:e.y/64-1};
   const b=e.vertical?{x:a.x+1,y:a.y}:{x:a.x,y:a.y+1};
   expect(ark2PartitionStep(a,b),`${e.room}:${e.x},${e.y}`).toBe(e.opening);
  }
 });
 it('intersects a straight corridor wall exactly rather than stepping rays into a serrated edge',()=>{
  const points=arkSightPolygon({x:96,y:500},576,[{x:0,y:-1000,length:3000,vertical:true,stone:true},{x:192,y:-1000,length:3000,vertical:true,stone:true}]);
  const near=points.filter(p=>Math.abs(p.y-500)<300);
  expect(near.length).toBeGreaterThan(50);
  for(const p of near)expect(Math.min(Math.abs(p.x+12),Math.abs(p.x-204))).toBeLessThan(.0001);
 });
 it('keeps sloped silhouettes straight instead of making tile-sized wall teeth',()=>{
  const edges=arkArchitectureEdges().filter(e=>e.endX!==undefined);
  expect(edges.length).toBeGreaterThan(4);
  const points=arkSightPolygon({x:400,y:100},576,[{x:0,y:0,endX:512,endY:512,length:Math.hypot(512,512),vertical:false,stone:true}]);
  const onFace=points.filter(p=>p.x>150&&p.x<350&&p.y>150&&p.y<350&&Math.abs(p.x-p.y)<40);
  expect(onFace.length).toBeGreaterThan(20);
  for(const p of onFace)expect(Math.abs(p.x-p.y+21*Math.SQRT2)).toBeLessThan(.0001);
 });
 it('does not put walls across any corridor connection or junction',()=>{
  const edges=arkArchitectureEdges();
  for(const route of ARK2_CORRIDOR_ROUTES)for(let i=0;i<route.length-1;i++){
   const a=route[i],b=route[i+1],steps=Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1]);
   for(let j=0;j<=steps;j++){
    const x=a[0]+Math.sign(b[0]-a[0])*j,y=a[1]+Math.sign(b[1]-a[1])*j;
    expect(ark2Ground({x,y})).toBe(true);
    const px=(x+.5)*64,py=(y+.5)*64;
    expect(edges.some(e=>{
     if(e.endX!==undefined){const dx=e.endX-e.x,dy=e.endY!-e.y,t=((px-e.x)*dx+(py-e.y)*dy)/(dx*dx+dy*dy);return t>0&&t<1&&Math.hypot(px-e.x-dx*t,py-e.y-dy*t)<2;}
     return e.vertical?Math.abs(e.x-px)<2&&py>e.y&&py<e.y+e.length:Math.abs(e.y-py)<2&&px>e.x&&px<e.x+e.length;
    })).toBe(false);
   }
  }
 });
 it('receives every wall end, corner and junction with one post, and never doubles posts',()=>{
  const {runs,posts}=arkWallPlan(),at=(x:number,y:number)=>posts.some(p=>Math.abs(p.x-x)<1&&Math.abs(p.y-y)<65);
  for(const r of runs.filter(r=>r.kind!=='rail'))for(const [x,y] of [[r.x1,r.y1],[r.x2,r.y2]]){
   // 長い壁を分けた継ぎ目（同じ向きの続きがある）は柱なしでよい
   const goesOn=runs.some(o=>o!==r&&o.kind===r.kind&&((o.x1===x&&o.y1===y)||(o.x2===x&&o.y2===y)));
   expect(at(x,y)||goesOn,`${r.kind} ${x/64},${y/64}`).toBe(true);
  }
  for(const [i,p] of posts.entries())for(const q of posts.slice(i+1))expect(Math.hypot(p.x-q.x,p.y-q.y),`${p.x/64},${p.y/64}`).toBeGreaterThan(p.cap||q.cap?25:60);
 });
 it('draws a wall on every closed floor edge, and none across a doorway or over painted back walls',()=>{
  const {runs}=arkWallPlan();
  const near=(px:number,py:number)=>runs.some(r=>r.kind!=='rail'&&(()=>{const dx=r.x2-r.x1,dy=r.y2-r.y1,t=Math.max(0,Math.min(1,((px-r.x1)*dx+(py-r.y1)*dy)/(dx*dx+dy*dy)));return Math.hypot(px-r.x1-dx*t,py-r.y1-dy*t)<66;})());
  for(let y=0;y<127;y++)for(let x=0;x<85;x++){
   if(!ark2Ground({x,y})||arkPaintedOver(x,y))continue;
   for(const [dx,dy] of [[0,-1],[0,1],[-1,0],[1,0]])if(!ark2Ground({x:x+dx,y:y+dy})&&!arkPaintedWall(x+dx,y+dy))
    expect(near((x+.5+dx/2)*64,(y+.5+dy/2)*64),`${x},${y} ${dx},${dy}`).toBe(true);
  }
  for(const e of ARK2_ROOM_BOUNDARIES.filter(e=>e.opening)){const x=e.x+(e.vertical?0:32),y=e.y+(e.vertical?32:0);
   expect(runs.some(r=>r.kind===(e.vertical?'v':'h')&&x>=r.x1-1&&x<=r.x2+1&&y>=r.y1-1&&y<=r.y2+1),`${e.room} ${e.x/64},${e.y/64}`).toBe(false);}
 });
 it('keeps delivered room art, new wall materials, secret layers and action states available',()=>{
  expect(manifest.assets.filter(a=>a.file.includes('_floor_back'))).toHaveLength(7);
  expect(manifest.assets.filter(a=>a.file.includes('ark_action_'))).toHaveLength(6);
  for(const a of manifest.assets){const data=fs.readFileSync(`public/assets/ui/ark/${a.file}`);expect(createHash('sha256').update(data).digest('hex')).toBe(a.sha256);}
 });
});
