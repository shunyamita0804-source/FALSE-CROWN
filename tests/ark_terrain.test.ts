import {it,expect,afterEach} from 'vitest';
import {ARK2_AREAS,ARK2_TASKS,ARK2_DEPOSITS,ARK2_PASSAGES,ark2Ground,ark2Floor,ark2Path,ark2SetArtCollision,ark2Area} from '../src/matches/ark_deduction_layout';
import {ARK2,ark2Assign,ark2DistributeStarts} from '../src/matches/ark_deduction';
import {Rng} from '../src/core/rng';
import {installArkFieldArt} from '../src/ui/games/arkfieldart';
import {NPCS,type CharId} from '../src/data/characters';
const ids:CharId[]=['hero',...NPCS.slice(0,10).map(n=>n.id)];
afterEach(()=>ark2SetArtCollision(null));
it('rejects the actual window, shelf wall and side-wall pixels shown in the playtest',()=>{
 for(const p of [{x:20,y:84},{x:8,y:43},{x:20,y:5},{x:35,y:12},{x:55,y:5},{x:55,y:76},{x:65,y:106},{x:55,y:44}])expect(ark2Ground(p),JSON.stringify(p)).toBe(false);
});
it('all collection stations, entry deposits and special devices remain reachable on the delivered floor',()=>{
 const s=ARK2.init(ids,Rng.from(71));ark2Assign(s);const dispose=installArkFieldArt(s);
 try{const root={x:42,y:118};for(const p of [...ARK2_TASKS.map(n=>n.pos),...ARK2_DEPOSITS.map(n=>n.terminal),...ARK2_AREAS.map(a=>a.terminal),...ARK2_PASSAGES.flatMap(a=>a.exits)]){
  expect(ark2Floor(p),JSON.stringify(p)).toBe(true);expect(ark2Path(root,p).length,JSON.stringify(p)).toBeGreaterThan(0);
 }}finally{dispose();}
});
it('starts are seeded, role blind, non-overlapping and spread across every room',()=>{
 const a=ARK2.init(ids,Rng.from(23)),b=ARK2.init(ids,Rng.from(23));ark2Assign(a);ark2Assign(b);
 const da=installArkFieldArt(a);try{ark2DistributeStarts(a);}finally{da();}
 const db=installArkFieldArt(b);try{ark2DistributeStarts(b);}finally{db();}
 expect(ids.map(id=>a.p[id]!.pos)).toEqual(ids.map(id=>b.p[id]!.pos));
 expect(new Set(ids.map(id=>JSON.stringify(a.p[id]!.pos))).size).toBe(11);
 expect(new Set(ids.map(id=>ark2Area(a.p[id]!.pos!))).size).toBe(7);
 const c=ARK2.init(ids,Rng.from(24));ark2Assign(c);const dc=installArkFieldArt(c);try{ark2DistributeStarts(c);}finally{dc();}
 expect(ids.map(id=>c.p[id]!.pos)).not.toEqual(ids.map(id=>a.p[id]!.pos));
});
