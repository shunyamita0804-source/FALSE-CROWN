const { chromium } = require('playwright'); const { newPhoneContext } = require('/home/claude/false-crown/scripts/iphone.cjs'); const fs=require('fs');
(async()=>{ const out=process.argv[2]; fs.mkdirSync(out,{recursive:true}); const b=await chromium.launch(); const p=await (await newPhoneContext(b,{deviceScaleFactor:1})).newPage();
const err=[]; p.on('pageerror',e=>err.push(e.message)); p.on('response',r=>r.status()>=400&&err.push(r.url()));
await p.goto('http://localhost:4180/FALSE-CROWN/'); await p.getByText('開発者メニュー',{exact:true}).tap(); await p.getByRole('button',{name:process.argv[3]||'決勝（全体）'}).first().tap();
let last='',n=0,t0=Date.now(),pre=0; while(Date.now()-t0<70000){ await p.waitForTimeout(150);
 const s=await p.evaluate(()=>{const v=document.querySelector('.vt-wrap:not(.mi-wrap)');const z=document.querySelector('.scr-zoom-frame');return {v:v?v.querySelector('.vt-head')?.innerText+v.querySelector('.vt-fig')?.innerText.slice(0,30):'',z:!!z,ph:window.__fc.G.state?.phase,fin:!!document.querySelector('.fin')}});
 if(!s.v&&s.z&&pre++<14&&pre%3==0) await p.screenshot({path:`${out}/00_zoom${String(pre).padStart(2,'0')}.jpg`,type:'jpeg'});
 if(s.v&&s.v!==last){last=s.v;await p.waitForTimeout(700);
  const over=await p.evaluate(()=>{const f=document.querySelector('.vt-fig').getBoundingClientRect();return [...document.querySelectorAll('.vt-fig .cer-box,.vt-fig .fs-pic,.vt-fig b,.vt-fig small')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.top<f.top-2||r.bottom>f.bottom+2||r.left<f.left-2||r.right>f.right+2)}).map(e=>e.className+e.textContent).slice(0,3)});
  if(over.length)console.log(n+1,'はみ出し',over);
  await p.screenshot({path:`${out}/${String(++n).padStart(2,'0')}.jpg`,type:'jpeg'}); }
 if(s.fin){await p.waitForTimeout(500);await p.screenshot({path:`${out}/99.jpg`,type:'jpeg'});break;}
 const btn=p.locator('.vt-wrap button, .layer button').filter({hasText:/^(次へ|スタート|始める|はじめる|閉じる|本番へ|進む)$/}).last(); if(await btn.count()&&await btn.isVisible().catch(()=>0)&&await btn.isEnabled().catch(()=>0)) await btn.tap({timeout:800}).catch(()=>{}); else if(!s.v&&!s.z) await p.touchscreen.tap(466,300); }
console.log(n,'枚',err.slice(0,5),((Date.now()-t0)/1000).toFixed(0)+'秒'); await b.close(); })();
