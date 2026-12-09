/** Match-local artwork. Source pixels are scaled to world pixels once, with shared anchors. */
import { installArkArchitecture } from './arkarchitecture';
import assembly from '../../../resources/ark_1208/assembly.json';
import furniture from '../../../resources/ark_1208/furniture_anchors.json';
import { ark2NodeDuration, ark2NodePeople, ark2Player, type Ark2State, type Ark2Node } from '../../matches/ark_deduction';
import { ARK2_ROOM, ARK2_AREAS, ARK2_HIDES, ARK2_PASSAGES, ark2Sight, ark2Floor, ark2SetArtCollision } from '../../matches/ark_deduction_layout';
import { canvasImage, setWorldCanvas } from '../worldcanvas';

const url = (file: string) => `${import.meta.env.BASE_URL}assets/ui/ark/${file}`;
export type ArkDeviceFamily = 'dual' | 'triple' | 'crank' | 'case';
export const arkDeviceFamily = (n: Ark2Node): ArkDeviceFamily =>
  ark2NodePeople(n) === 3 ? 'triple' : ark2NodePeople(n) === 2 ? 'dual' : ark2NodeDuration(n) > 3000 ? 'crank' : 'case';

/** Work stations stay inside the model's 1.5-tile interaction radius and on walkable floor. */
export function arkWorkStations(n: Ark2Node): {x:number;y:number}[] {
  const count=ark2NodePeople(n);
  const offsets=count===3 ? [[-1,0],[0,0],[1,0]] : count===2 ? [[-1,0],[1,0]] : [[0,0]];
  return offsets.map(([x,y])=>({x:n.pos.x+x,y:n.pos.y+y})).filter(p=>ark2Floor(p)&&ark2Sight(p,n.pos));
}

type Device = { canvas_size: number[]; body_anchor_px: number[]; parts: Record<string,string>; states: Record<string,string[]>; wheel_offsets_px?: number[][]; handle_offset_px?: number[]; platform_preview_offset_px?: number[]; bundle_preview_offset_px?: number[]; rope_top_endpoints_px?: number[][]; rope_platform_attachment_px?: number[][] };
const devices = assembly.families as unknown as Record<ArkDeviceFamily, Device>;
const placements = [
  // Existing collision blocks remain the source of walkability. No exits or task points are moved.
  { family: 'sofa', x: 11.5, y: 16.5, width: 620 },
  { family: 'sofa', x: 25.5, y: 24.5, width: 380 },
  { family: 'bookcase', x: 49.5, y: 22.5, width: 230 },
  { family: 'bookcase', x: 57.5, y: 24.5, width: 230 },
  { family: 'bookcase', x: 65.5, y: 27.5, width: 230 },
  { family: 'bookcase', x: 72.5, y: 19.5, width: 230 },
  { family: 'bed', x: 7.5, y: 50.5, width: 210 },
  { family: 'bed', x: 16.5, y: 49.5, width: 210 },
  { family: 'bed', x: 7.5, y: 57.5, width: 210 },
  { family: 'bookcase', x: 56.5, y: 59.5, width: 230 },
  { family: 'bookcase', x: 66.5, y: 61.5, width: 230 },
  { family: 'planter', x: 10.5, y: 97.5, width: 500 },
  { family: 'planter', x: 22.5, y: 99.5, width: 420 },
] as const;

export function installArkFieldArt(s: Ark2State): () => void {
  const ids: string[] = [];
  const bounds: {x:number;y:number;w:number;h:number}[]=[];
  ark2SetArtCollision(p=>bounds.some(b=>{
    const x=(p.x+.5)*64,y=(p.y+1)*64-10;
    return x>b.x && x<b.x+b.w && y>b.y && y<b.y+b.h;
  }));
  const put = (id: string, def: Parameters<typeof setWorldCanvas>[1]) => { ids.push(id); setWorldCanvas(id, def); };
  const clearArchitecture=installArkArchitecture(s);
  for (const n of s.nodes) {
    const family = arkDeviceFamily(n), f = devices[family];
    const scale = (family === 'triple' ? 290 : family === 'dual' ? 245 : family === 'crank' ? 215 : 130) / f.canvas_size[0];
    const rect = { x: (n.pos.x + .5) * 64 - f.body_anchor_px[0] * scale, y: (n.pos.y + .5) * 64 - f.body_anchor_px[1] * scale - 32, w: f.canvas_size[0] * scale, h: f.canvas_size[1] * scale };
    bounds.push({x:rect.x+f.canvas_size[0]*scale*.08,y:rect.y+(f.body_anchor_px[1]-75)*scale,w:rect.w*.84,h:75*scale});
    const workers = () => s.players.filter(id => s.p[id]?.alive && s.p[id]?.search?.node === n.id);
    const state = () => !n.stock ? 'empty' : workers().length >= ark2NodePeople(n) ? 'work' : 'idle';
    for (const front of [false, true]) put(`ark_art_device_${n.id}_${front ? 'front' : 'back'}`, {
      room: ARK2_ROOM, rect, base: {w: rect.w, h: rect.h},
      depth: (n.pos.y + .5) * 64 + (front ? .2 : -100),
      get: () => {
        const hero = ark2Player(s, 'hero');
        if (!hero.pos || !ark2Sight(hero.pos, n.pos)) return null;
        const mode = state(), ws = workers(), working = mode === 'work';
        const frame = working ? Math.floor(s.t / 250) % (family === 'crank' ? 4 : 3) : 0;
        const progress = working ? Math.min(1, (s.t - Math.max(...ws.map(id => s.p[id]!.search!.started))) / ark2NodeDuration(n)) : 0;
        return { key: `${mode}:${frame}:${ws.join(',')}:${Math.floor(progress * 20)}:${n.disabledUntil > s.t}`, draw(g,w,h) {
          g.save(); g.scale(w/f.canvas_size[0], h/f.canvas_size[1]);
          const opened = mode === 'empty';
          const parts = opened ? f.states.empty : working ? f.states.work : f.states.idle;
          const draw = (file: string, offset = [0,0]) => { const im = canvasImage(url(file)); if (im) g.drawImage(im,offset[0],offset[1]); };
          for (let part of parts) {
            if ((part === 'body_front') !== front) continue;
            if (working && part.startsWith('handle_') && family === 'crank') part = ['handle_00','handle_90','handle_180','handle_270'][frame];
            if (working && part.startsWith('wheel_')) part = ['wheel_idle','wheel_turn_a','wheel_turn_b'][frame];
            const file = f.parts[part]; if (!file) continue;
            const offsets = part.startsWith('wheel_') ? f.wheel_offsets_px! : [part.startsWith('handle_') && family === 'crank' ? f.handle_offset_px! : part === 'platform' ? f.platform_preview_offset_px! : [0,0]];
            for (const off of offsets) draw(file,off);
          }
          if (!front && working && family === 'crank') {
            g.strokeStyle='#b29b67'; g.lineWidth=3;
            f.rope_top_endpoints_px?.forEach((top,i) => { const end=f.rope_platform_attachment_px![i];g.beginPath();g.moveTo(...top as [number,number]);g.lineTo(...end as [number,number]);g.stroke(); });
            draw(assembly.shared_parts.bundle.filename, f.bundle_preview_offset_px);
          }
          // Only public task state; no role or infection information is drawn here.
          if (front && n.stock) {
            g.font='bold 24px sans-serif';g.textAlign='center';g.fillStyle='#ffedbe';
            g.fillText(ark2NodePeople(n)>1 ? `${ws.length}/${ark2NodePeople(n)}人` : '回収',f.canvas_size[0]/2,35);
            if (working) { g.fillStyle='#07111b';g.fillRect(f.canvas_size[0]*.25,45,f.canvas_size[0]*.5,8);g.fillStyle='#ddc782';g.fillRect(f.canvas_size[0]*.25,45,f.canvas_size[0]*.5*progress,8); }
            if (n.disabledUntil > s.t) {g.fillStyle='#f09b85';g.fillText('使用不可',f.canvas_size[0]/2,70);}
          }
          g.restore();
        }};
      },
    });
  }
  for (const [i,p] of placements.entries()) {
    const f=furniture.families[p.family];
    const files=f.files as Record<string,string>, size=f.canvas_size, anchor=f.foot_anchor_px, scale=p.width/size[0];
    const rect={x:p.x*64-anchor[0]*scale,y:p.y*64-anchor[1]*scale,w:p.width,h:size[1]*scale};
    const footprint=f.footprint_px;
    const x0=Math.min(...footprint.map(p=>p[0])),y0=Math.min(...footprint.map(p=>p[1]));
    bounds.push({x:rect.x+x0*scale,y:rect.y+y0*scale,w:(Math.max(...footprint.map(p=>p[0]))-x0)*scale,h:(Math.max(...footprint.map(p=>p[1]))-y0)*scale});
    for (const [layer,file] of Object.entries(files)) put(`ark_art_furniture_${i}_${layer}`,{
      room:ARK2_ROOM,rect,base:{w:rect.w,h:rect.h},
      depth:layer==='shadow' ? .9 : p.y*64+(layer==='canopy_front' || layer==='front' ? .2 : p.family==='planter' ? -120 : -.2),
      get:()=>({key:'v03',draw(g,w,h){const im=canvasImage(url(file));if(im)g.drawImage(im,0,0,w,h);}}),
    });
  }
  // Delivered room equipment replaces schematic rectangles. Contact footprints use only the plinth.
  const prop=(id:string,file:()=>string,x:number,y:number,width:number,solid=true)=>{
    const scale=width/512,rect={x:(x+.5)*64-256*scale,y:(y+.5)*64-440*scale-30,w:width,h:width};
    if(solid)bounds.push({x:rect.x+width*.16,y:rect.y+width*.78,w:width*.68,h:width*.08});
    put(`ark_art_prop_${id}`,{room:ARK2_ROOM,rect,base:{w:width,h:width},depth:(y+.5)*64-30,
      get:()=>{const hero=s.p.hero;if(!hero?.pos||!ark2Sight(hero.pos,{x,y}))return null;const f=file();return {key:f,draw(g,w,h){const im=canvasImage(url(f));if(im)g.drawImage(im,0,0,w,h);}};},
    });
  };
  for(const a of ARK2_AREAS){
    const file=a.id==='lab'?'record_terminal':a.id==='power'?'power_terminal':a.id==='medical'?'medical_terminal':'deposit';
    prop(`terminal_${a.id}`,()=>`ark_prop_${file}.webp`,a.terminal.x,a.terminal.y,190);
  }
  for(const [i,h] of ARK2_HIDES.entries())prop(`hide_${i}`,()=>`ark_prop_hide_partition.webp`,h.pos.x,h.pos.y,175);
  for(const [r,p] of ARK2_PASSAGES.entries())for(const [exit,pt] of p.exits.entries()){
    const width=165,scale=width/512,rect={x:(pt.x+.5)*64-256*scale,y:(pt.y+.5)*64-440*scale-30,w:width,h:width};
    for(const front of [false,true])put(`ark_art_prop_secret_${r}_${exit}_${front?'front':'back'}`,{
      room:ARK2_ROOM,rect,base:{w:width,h:width},depth:(pt.y+.5)*64+(front?16:-31),
      get:()=>{const hero=s.p.hero;if(!hero?.pos||!ark2Sight(hero.pos,pt))return null;
        const open=s.players.some(id=>{const t=s.p[id]?.transit;return t?.route===r&&(t.from===exit||t.to===exit);});
        return {key:`${open}:${front}`,draw(g,w,h){
          const files=front?['frame_front']:['frame_back',`panel_${open?'open':'closed'}`];
          for(const f of files){const im=canvasImage(url(`ark_prop_secret_${f}.webp`));if(im)g.drawImage(im,0,0,w,h);}
        }};
      },
    });
  }
  prop('generator',()=>`ark_prop_generator.webp`,61,111,215);
  prop('lab_tank',()=>`ark_prop_lab_tank.webp`,63,88,185);
  return () => {clearArchitecture();ids.forEach(id=>setWorldCanvas(id,null));ark2SetArtCollision(null);};
}
