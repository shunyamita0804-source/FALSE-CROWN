import { afterEach, describe, expect, it } from 'vitest';
import { TB_STANDS, tbCanStart, clearTbSideTables } from '../src/matches/tb_table';
import { setMatchFurniture, furnitureOf } from '../src/world/furniture';
import { setPathTo, placeIn, collisionOf } from '../src/world/sim';
import { freshState } from './helpers';
import { ALL_IDS } from '../src/data/characters';
afterEach(()=>setMatchFurniture(null));
describe('DAY7の卓と開始操作',()=>{
 it('競技前はソファと小卓を撤去し、終わったら小卓を戻す',()=>{const before=furnitureOf('main_arena')!.props.filter(p=>p.id.startsWith('hall_high_table_')).length;const restore=clearTbSideTables();setMatchFurniture('tb');expect(furnitureOf('main_arena')!.props.some(p=>/^hall_(lounge_|high_table_)/.test(p.id))).toBe(false);restore();setMatchFurniture(null);expect(furnitureOf('main_arena')!.props.filter(p=>p.id.startsWith('hall_high_table_'))).toHaveLength(before);});
 it('対面3人を含む全員の立ち位置へ、集合位置から歩ける',()=>{setMatchFurniture('tb');const g=freshState(1);for(const [i,p] of TB_STANDS.entries()){const id=ALL_IDS[i];placeIn(g,id,'main_arena',{x:5,y:8});expect(collisionOf(g,'main_arena')[p.y][p.x]).toBe(false);expect(setPathTo(g,g.actors[id],p.x,p.y)).toBe(true);expect(g.actors[id].seat).toBeUndefined();}});
 it('特定の1席だけでなく、卓の左右・手前の歩ける場所で開始できる',()=>{setMatchFurniture('tb');const g=freshState(3);for(const p of [{x:13,y:11},{x:24,y:11},{x:18,y:13},{x:17,y:13},{x:19,y:13}]){placeIn(g,'hero','main_arena',p);expect(collisionOf(g,'main_arena')[p.y][p.x]).toBe(false);expect(tbCanStart(g),JSON.stringify(p)).toBe(true);}placeIn(g,'hero','main_arena',{x:5,y:8});expect(tbCanStart(g)).toBe(false);placeIn(g,'hero','dining',{x:18,y:13});expect(tbCanStart(g)).toBe(false);});
});
