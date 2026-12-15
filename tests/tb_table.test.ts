import { afterEach, describe, expect, it } from 'vitest';
import { installTbSeats, TB_SEATS } from '../src/matches/tb_table';
import { setMatchFurniture, seatsOf, furnitureOf } from '../src/world/furniture';
import { reserveSeat, seatTile } from '../src/world/seats';
import { setPathTo, placeIn, collisionOf } from '../src/world/sim';
import { freshState } from './helpers';
import { ALL_IDS } from '../src/data/characters';
afterEach(()=>setMatchFurniture(null));
describe('DAY7の卓への動線',()=>{
 it('配置時だけ6席と卓を出し、ラウンジ席と混ざらない',()=>{installTbSeats();setMatchFurniture(null);expect(seatsOf('main_arena').some(s=>s.id.startsWith('tb_'))).toBe(false);setMatchFurniture('tb');expect(seatsOf('main_arena').filter(s=>s.id.startsWith('tb_'))).toHaveLength(6);expect(furnitureOf('main_arena')!.props.some(p=>p.id==='tb_table')).toBe(true);expect(furnitureOf('main_arena')!.props.some(p=>p.id.startsWith('hall_lounge_'))).toBe(false);});
 it('集合位置から6席すべての立つ位置へ、卓を横切らず歩ける',()=>{installTbSeats();setMatchFurniture('tb');const g=freshState(1),targets=new Set<string>();for(const [i,seat] of TB_SEATS.entries()){const id=ALL_IDS[i];placeIn(g,id,'main_arena',{x:5,y:8});const chosen=reserveSeat(g,id,'main_arena',{id:seat.id});expect(chosen?.id).toBe(seat.id);const t=seatTile(chosen!);targets.add(`${t.x},${t.y}`);expect(collisionOf(g,'main_arena')[t.y][t.x]).toBe(false);expect(setPathTo(g,g.actors[id],t.x,t.y),seat.id).toBe(true);}expect(targets.size).toBe(6);});
});
