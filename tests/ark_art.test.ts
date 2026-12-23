import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ARK2_TASKS, ark2Floor, ark2Sight } from '../src/matches/ark_deduction_layout';
import { arkDeviceFamily, arkWorkStations } from '../src/ui/games/arkfieldart';
import assembly from '../resources/ark_1208/assembly.json';
import furniture from '../resources/ark_1208/furniture_anchors.json';
import manifest from '../resources/ark_1208/manifest.json';
import { createHash } from 'node:crypto';
import type { Ark2Node } from '../src/matches/ark_deduction';

const folder=path.resolve('public/assets/ui/ark');
/** 内装ラフの原本は公開データに入れず resources/ark_1208/concepts/ に置く（公開データには縮めた webp だけ。2026-12-23） */
const approved=(file:string)=>file.includes('arkconcepts/')?path.resolve('resources/ark_1208/concepts',path.basename(file)):path.join(folder,file);
describe('ARK delivered art integration',()=>{
 it('keeps all approved image bytes including the v03 plant and concepts',()=>{
  expect(manifest.assets).toHaveLength(61);
  for(const asset of manifest.assets) expect(createHash('sha256').update(fs.readFileSync(approved(asset.file))).digest('hex')).toBe(asset.sha256);
 });
 it('resolves every layer in all device states, including shared payload',()=>{
  for (const f of Object.values(assembly.families)) {
   for(const name of Object.values(f.parts)) expect(fs.existsSync(path.join(folder,name))).toBe(true);
   for(const state of Object.values(f.states)) for(const part of state) expect(part in f.parts || part in assembly.shared_parts).toBe(true);
  }
  for(const f of Object.values(furniture.families)) for(const file of Object.values(f.files)) expect(fs.existsSync(path.join(folder,file))).toBe(true);
 });
 it('provides a distinct reachable station for every cooperative worker without changing the map',()=>{
  for(const [id,t] of ARK2_TASKS.entries()) {
   const n={...t,id,coop:t.people>1,stock:99,disabledUntil:0,duration:t.duration} as unknown as Ark2Node;
   expect(arkDeviceFamily(n)).toBe(t.people===3?'triple':t.people===2?'dual':t.duration>3000?'crank':'case');
   const stations=arkWorkStations(n);
   expect(stations).toHaveLength(t.people);
   expect(new Set(stations.map(p=>`${p.x},${p.y}`)).size).toBe(t.people);
   for(const p of stations) {expect(ark2Floor(p)).toBe(true);expect(ark2Sight(p,t.pos)).toBe(true);expect(Math.hypot(p.x-t.pos.x,p.y-t.pos.y)).toBeLessThanOrEqual(1.5);}
  }
 });
});
