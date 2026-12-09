import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {arkArchitectureEdges} from '../src/ui/games/arkarchitecture';
import {ARK2_CORRIDOR_ROUTES,ark2Ground} from '../src/matches/ark_deduction_layout';
import manifest from '../resources/ark_1209/manifest.json';

describe('ARK finished architecture',()=>{
 it('does not put walls across any corridor connection or junction',()=>{
  const edges=arkArchitectureEdges();
  for(const route of ARK2_CORRIDOR_ROUTES)for(let i=0;i<route.length-1;i++){
   const a=route[i],b=route[i+1],steps=Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1]);
   for(let j=0;j<=steps;j++){
    const x=a[0]+Math.sign(b[0]-a[0])*j,y=a[1]+Math.sign(b[1]-a[1])*j;
    expect(ark2Ground({x,y})).toBe(true);
    const px=(x+.5)*64,py=(y+.5)*64;
    expect(edges.some(e=>e.vertical?Math.abs(e.x-px)<2&&py>e.y&&py<e.y+e.length:Math.abs(e.y-py)<2&&px>e.x&&px<e.x+e.length)).toBe(false);
   }
  }
 });
 it('keeps delivered room art, new wall materials, secret layers and action states available',()=>{
  expect(manifest.assets.filter(a=>a.file.includes('_floor_back'))).toHaveLength(7);
  expect(manifest.assets.filter(a=>a.file.includes('ark_action_'))).toHaveLength(6);
  for(const a of manifest.assets){const data=fs.readFileSync(`public/assets/ui/ark/${a.file}`);expect(createHash('sha256').update(data).digest('hex')).toBe(a.sha256);}
 });
});
