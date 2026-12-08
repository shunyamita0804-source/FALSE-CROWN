import {describe,it,expect,afterEach} from 'vitest';
import {ark2SetArtCollision,ark2ArtStep} from '../src/matches/ark_deduction_layout';
afterEach(()=>ark2SetArtCollision(null));
describe('接地領域への進入',()=>{
 it('両端が外でも細い物体を横切らない',()=>{ark2SetArtCollision(p=>p.x>.4&&p.x<.6);expect(ark2ArtStep({x:0,y:0},{x:1,y:0})).toBe(false);});
 it('輪郭のすぐ外を通れ、接触時は止まる',()=>{ark2SetArtCollision(p=>p.x>0&&p.x<1&&p.y>0&&p.y<1);expect(ark2ArtStep({x:-.01,y:-.01},{x:1.01,y:-.01})).toBe(true);expect(ark2ArtStep({x:-.01,y:.5},{x:.5,y:.5})).toBe(false);});
 it('旧セーブが物体内なら外へ出られる',()=>{ark2SetArtCollision(p=>p.x>0&&p.x<1);expect(ark2ArtStep({x:.5,y:0},{x:1.5,y:0})).toBe(true);});
});

import {installArkFieldArt} from '../src/ui/games/arkfieldart';
import {ARK2_TASKS,ark2Floor} from '../src/matches/ark_deduction_layout';
import type {Ark2State} from '../src/matches/ark_deduction';
it('実装置の接地を横切れず、回収地点は全て歩ける',()=>{
 const state={nodes:ARK2_TASKS.map((n,id)=>({...n,id,coop:n.people>1,stock:6,disabledUntil:0})),players:[],p:{},t:0} as unknown as Ark2State;
 const dispose=installArkFieldArt(state);
 try {
  for(const n of state.nodes){expect(ark2Floor(n.pos),n.label).toBe(true);expect(ark2ArtStep({x:n.pos.x,y:n.pos.y-2},n.pos),n.label).toBe(false);}
  expect(ark2Floor({x:57,y:14})).toBe(true); // Empty space formerly covered by an oversized shelf rectangle.
 } finally {dispose();}
});
