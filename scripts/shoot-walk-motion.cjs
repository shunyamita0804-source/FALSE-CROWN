// 人物の絵を主人公の枠に入れて、廊下を右・左・下・上に歩かせ、ゲームの画面をコマごとに写す（2026-12-30、D-3302）。実機ではない。
// 新しい歩く絵は check-walk-passing.py・check-head-rigid.py の後に、これで動きを目で見る。
// npm run build の後：sh scripts/with-preview.sh node scripts/shoot-walk-motion.cjs 保存先 絵の場所（- は public） npc_09_asahina npc_09_asahina/night_a …
// 1 着ずつ JSON（向きごとに {t 時刻, f コマ, k 絵の名前, d 画像} の列）で残す。一度に 8 着まで（多いと時間切れになる）
const { chromium } = require('playwright');const fs=require('fs');
const { newPhoneContext } = require('./iphone.cjs');
const [out,root,...names]=process.argv.slice(2);const R=root==='-'?require('path').resolve(__dirname,'../public/assets/characters'):root;
fs.mkdirSync(out,{recursive:true});
async function one(b,n){
 const ctx=await newPhoneContext(b,{serviceWorkers:'block'});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(String(e)));
 try{
 await p.route(/characters\/hero_m\/.*\.webp/,(r)=>{const f=decodeURIComponent(r.request().url()).match(/hero_m\/(?:night_\w\/)?([^/]*)\.webp/)[1];const q=`${R}/${n}/${f}.webp`;fs.existsSync(q)?r.fulfill({path:q,contentType:'image/webp'}):r.fulfill({status:404,body:''})});
 await p.addInitScript(()=>{localStorage.setItem('fc.devGender','m');localStorage.setItem('fc.devJob','sales')});
 const W=ms=>p.waitForTimeout(ms);
 await p.goto('http://localhost:4173/FALSE-CROWN/');await W(1500);
 await p.getByText('開発者メニュー').tap();await W(400);
 await p.getByRole('button',{name:'生活棟 廊下',exact:true}).tap();await W(2200);
 await p.evaluate(()=>{document.querySelectorAll('.overlay,.modal,.screen').forEach(e=>e.remove());
  const {G,sim}=window.__fc;const s=G.state;s.phase='free';s.match=undefined;s.phaseLeft=1e9;
  for(const a of Object.values(s.actors)){if(a.id==='hero')continue;a.goal=undefined;a.path=[];a.step=undefined;a.busyUntil=1e15;a.nextThink=1e15;a.talkCd={hero:1e15};sim.placeIn(s,a.id,'living_lounge')}
  sim.placeIn(s,'hero','living_hallway')});
 await W(2200);
 const rows=[];
 for(const k of ['ArrowRight','ArrowLeft','ArrowDown','ArrowUp']){
  await p.evaluate(()=>{const f=window.__fc.field(),g=f.game;window.__cap=[];window.__t0=performance.now();let last=-99;window.__h=()=>{const t=performance.now()-window.__t0;if(t-last<62||window.__cap.length>=26)return;last=t;
   const v=f.actors.get('hero').sprite,c=f.cameras.main,m=v.getWorldTransformMatrix?.();const z=c.zoom,sx=(( m?m.tx:v.x)-c.worldView.x)*z,sy=((m?m.ty:v.y)-c.worldView.y)*z;const cv=g.canvas,q=cv.width/g.scale.gameSize.width;
   const o=document.createElement('canvas');o.width=220;o.height=250;const H=v.displayHeight*z*q*(m?m.scaleY/v.scaleY:1);const S=H*1.0;o.getContext('2d').drawImage(cv,sx*q-S*.44,sy*q-H*v.originY,S*.88,S,0,0,220,250);window.__cap.push([Math.round(t),Number(v.frame.name),v.texture.key,o])};g.events.on('postrender',window.__h)});
  await p.keyboard.down(k);await W(1750);await p.keyboard.up(k);
  rows.push(await p.evaluate(()=>{window.__fc.field().game.events.off('postrender',window.__h);return window.__cap.map(([t,f,k,o])=>({t,f,k,d:o.toDataURL('image/jpeg',.9)}))}));await W(250)}
 const nm=n.replace('/','__');fs.writeFileSync(`${out}/${nm}.json`,JSON.stringify(rows));
 console.log(n,rows.map(r=>r.map(x=>x.f).join(',')).join(' | '),rows[0][0]?.k,errs.slice(0,2).join());
 }catch(e){console.log('ERR',n,String(e).slice(0,150))}
 await ctx.close();}
(async()=>{const b=await chromium.launch();const q=[...names];await Promise.all([0,1,2,3].map(async()=>{while(q.length)await one(b,q.shift())}));await b.close()})();
