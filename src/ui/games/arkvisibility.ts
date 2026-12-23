/** Exact segment intersections keep architectural sight boundaries straight at every camera scale. */
import {arkArchitectureEdges,type ArkWallEdge} from './arkarchitecture';
import {arkPaintedTop,arkWallRise} from './arkwallplan';
export type SightVertex={x:number;y:number};
export function arkSightPolygon(origin:SightVertex,radius:number,edges:readonly ArkWallEdge[]=arkArchitectureEdges()):SightVertex[]{
 const end=(e:ArkWallEdge)=>({x:e.endX??e.x+(e.vertical?0:e.length),y:e.endY??e.y+(e.vertical?e.length:0)});
 const near=edges.filter(e=>{const b=end(e);return origin.x>=Math.min(e.x,b.x)-radius-64&&origin.x<=Math.max(e.x,b.x)+radius+64&&origin.y>=Math.min(e.y,b.y)-radius-64&&origin.y<=Math.max(e.y,b.y)+radius+64;});
 const angles:number[]=[];
 for(let i=0;i<360;i++)angles.push(i*Math.PI/180);
 for(const e of near)for(const p of [{x:e.x,y:e.y},end(e)]){
  const a=Math.atan2(p.y-origin.y,p.x-origin.x);angles.push(a-.00001,a,a+.00001);
 }
 return angles.map(a=>(a+Math.PI*2)%(Math.PI*2)).sort((a,b)=>a-b).flatMap(angle=>{
  const dx=Math.cos(angle),dy=Math.sin(angle);let distance=radius,wall:ArkWallEdge|undefined;
  for(const e of near){
   if(e.endX!==undefined){
    const b=end(e),sx=b.x-e.x,sy=b.y-e.y,den=dx*sy-dy*sx;if(Math.abs(den)<1e-10)continue;
    const ax=e.x-origin.x,ay=e.y-origin.y,t=(ax*sy-ay*sx)/den,u=(ax*dy-ay*dx)/den;
    if(t>.001&&t<distance&&u>=-.0001&&u<=1.0001){distance=t;wall=e;}continue;
   }
   const d=e.vertical?dx:dy;if(Math.abs(d)<1e-10)continue;
   const t=((e.vertical?e.x:e.y)-(e.vertical?origin.x:origin.y))/d;if(t<.001||t>=distance)continue;
   const v=e.vertical?origin.y+dy*t:origin.x+dx*t,start=e.vertical?e.y:e.x;
   if(v>=start-.0001&&v<=start+e.length+.0001){distance=t;wall=e;}
  }
  let x=origin.x+dx*distance,y=origin.y+dy*distance;
  // Show the wall's complete cutaway profile, instead of blacking out its outer half.
  if(wall){
   const painted=wall.back&&dy<0?arkPaintedTop(x,y):undefined;
   if(painted!==undefined){
    // 絵に描いてある奥の壁は、見える丸の中なら上のはしまで見せる（床の線の少し上で真っ黒に切れていた）。人の見える・見えないは変わらない
    const reach=Math.sqrt(Math.max(0,radius*radius-(x-origin.x)**2)),up=Math.max(Math.min(y-60,origin.y-reach),painted-12);
    const b=end(wall),side=Math.abs(x-Math.min(wall.x,b.x))<1?-12:Math.abs(x-Math.max(wall.x,b.x))<1?12:0;
    // 壁の絵のはしでは、わきの縁の板まで見せる
    return side<0?[{x:x+side,y:up},{x,y:up}]:side>0?[{x,y:up},{x:x+side,y:up}]:[{x,y:up}];
   }
   if(wall.endX!==undefined){const b=end(wall),nx=-(b.y-wall.y)/wall.length,ny=(b.x-wall.x)/wall.length,sign=Math.sign(dx*nx+dy*ny);x+=nx*sign*21;y+=ny*sign*21;}
   else if(wall.vertical)x+=Math.sign(dx)*12;else y+=dy<0?-60-arkWallRise(x,Math.round(y)):13;
  }
  return [{x,y}];
 });
}
