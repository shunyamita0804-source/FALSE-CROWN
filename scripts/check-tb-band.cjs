// トラップ・ボックスの全画面の帯（鍵が渡る・妨害者の種明かし・試合の後の一言）の顔が、頭からあごまで枠に入っているか。
// 全員・全表情の立ち絵を、本物の帯の枠に入れて画素で確かめる。鍵と宝石の数の重なり、操作の文字の折り返しも見る（2026-12-25 本人「顔がちょっとでかすぎる」）。
// VITE_CHANNEL=dev npm run build の後に、IPHONE=852 sh scripts/with-preview.sh node scripts/check-tb-band.cjs（SHOTS=出力先）
const {chromium}=require('playwright');const fs=require('fs'),path=require('path');const {newPhoneContext}=require('./iphone.cjs');
const out=process.env.SHOTS||'/tmp/tb-band';fs.mkdirSync(out,{recursive:true});
const dir=path.join(__dirname,'../public/assets/characters');
const EX=['normal','smile','smirk','wary','think','sad','surprise'];
const folders=fs.readdirSync(dir).filter(f=>/^(hero_|npc_)/.test(f));
(async()=>{
 const b=await chromium.launch();const p=await (await newPhoneContext(b)).newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto('http://localhost:4173/FALSE-CROWN/');
 await p.getByRole('button',{name:'設定',exact:true}).click();await p.locator('.title-settings-dev').click();await p.getByRole('button',{name:/トラップ・ボックス（説明/}).click({timeout:120000});
 for(let i=0;i<120;i++){if(await p.getByText('卓の近くで「競技を始める」を押してください。',{exact:true}).count())break;for(const n of ['説明を飛ばす','次へ']){const x=p.getByRole('button',{name:n,exact:true});if(await x.isVisible().catch(()=>false)){await x.click();break;}}await p.waitForTimeout(200);}
 await p.evaluate(()=>{const {G,sim}=window.__fc;sim.placeIn(G.state,'hero','main_arena',{x:18,y:11});});
 await p.getByRole('button',{name:'競技を始める',exact:true}).last().click();await p.locator('.tb-root').waitFor();
 for(let i=0;i<240;i++){if(['consult','cut'].includes(await p.evaluate(()=>window.__fcSlot?.state?.phase)))break;await p.evaluate(()=>window.__fcAuto?.());await p.waitForTimeout(80);}
 const fails=[];
 // 1. 鍵（奥の3人それぞれ）と宝石の数が重ならない
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.live=false;s.question=null;s.react=null;s.phase='cut';s.stage=String(++s.serial);window.__fcRender();});
 for(const n of [5,4])for(let i=0;i<3;i++){
  await p.evaluate(([i,n])=>{const s=window.__fcSlot.state;for(const k in s.hands)s.hands[k]=[...s.hands[k],...s.hands[k]].slice(0,n);s.holder=s.players.filter(p=>p!=='hero')[i];s.gems=6;window.__fcRender();},[i,n]);await p.waitForTimeout(250);
  const hit=await p.evaluate(()=>{const r=e=>e.getBoundingClientRect(),k=r(document.querySelector('.tb-key'));return [...document.querySelectorAll('.tb-center>*')].filter(e=>{const c=r(e);return c.left<k.right&&c.right>k.left&&c.top<k.bottom&&c.bottom>k.top;}).map(e=>e.textContent||'宝石の列');});
  if(hit.length)fails.push(`${n}枚・鍵（奥${i+1}人目）が重なる：${hit}`);
  if(i===0)await p.screenshot({path:path.join(out,`key_${n}.png`)});
 }
 // 2. 全員・全表情を本物の帯へ
 const sheet=[];
 for(const f of folders)for(const e of EX){
  if(!fs.existsSync(path.join(dir,f,`portrait_${e}.webp`)))continue;
  const r=await p.evaluate(async({f,e})=>{
   let w=document.getElementById('band-test');if(!w){w=document.createElement('div');w.id='band-test';w.className='tb-pass tb-rv-after';w.innerHTML='<div class="tb-pass-band"><div class="tb-pass-face"><div class="tb-cut only"></div></div><div class="tb-pass-text"></div></div>';document.querySelector('.tb-stage').append(w);}
   const url=`/FALSE-CROWN/assets/characters/${f}/portrait_${e}.webp`,im=new Image();im.src=url;await im.decode();
   const cut=w.querySelector('.tb-cut');cut.style.backgroundImage=`url("${url}")`;
   const cs=getComputedStyle(cut),W=parseFloat(cs.width),H=parseFloat(cs.height),oy=W*0+parseFloat(getComputedStyle(cut).getPropertyValue('--ch')||0)*.06;
   const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0);
   const d=g.getImageData(0,0,c.width,c.height).data;let top=0;for(;top<c.height;top++){let any=false;for(let x=0;x<c.width;x++)if(d[(top*c.width+x)*4+3]>60){any=true;break;}if(any)break;}
   const k=W/im.width;
   return {top:oy+top*k,chin:oy+660*k,H,W};
  },{f,e});
  // あごは、いちばん低い人でも絵の上から 660px まで
  if(r.top<6)fails.push(`${f} ${e}：頭の上の余白 ${r.top.toFixed(1)}px`);if(r.chin>r.H-6)fails.push(`${f} ${e}：あごが枠の下 ${r.chin.toFixed(0)}/${r.H}`);
  if(e==='normal'||e==='smirk')sheet.push([f+'_'+e,await p.locator('#band-test .tb-pass-face').screenshot({type:'jpeg',quality:80})]);
 }
 for(const [n,buf] of sheet)fs.writeFileSync(path.join(out,`face_${n}.jpg`),buf);
 await p.evaluate(()=>document.getElementById('band-test').remove());
 // 名札：数と印に「申告」と添えてあり、いちばん長い名前でも切れない・重ならない
 const plates=await p.evaluate(()=>[...document.querySelectorAll('.tb-person')].map(x=>{const b=x.querySelector('.tb-person-name b'),c=x.querySelector('.tb-claim-badge'),old=b.textContent;b.textContent='セバスチャン';const i=c.querySelector('i'),r={t:i?.textContent,cut:b.scrollWidth-b.clientWidth,gap:c.getBoundingClientRect().left-b.getBoundingClientRect().right,over:i?i.offsetHeight-c.clientHeight:0};b.textContent=old;return r;}));
 for(const x of plates)if(!x.t||x.cut>0||x.gap<0||x.over>0)fails.push('名札 '+JSON.stringify(x));
 // 3. 本物の場面：主人公が妨害者だと名乗る → 1人ずつ返事 → 返事の間は残り時間が減らない → 鍵が渡る帯 → 決着の帯
 const flow=await p.evaluate(()=>{const s=window.__fcSlot.state,o=s.players.filter(p=>p!=='hero');s.roles=Object.fromEntries(s.players.map(p=>[p,p==='hero'||p===o[4]?'saboteur':'explorer']));s.holder='hero';s.gems=2;s.live=true;s.release=false;s.timeUp=false;s.stage=String(++s.serial);window.__fcRender();return {left:window.__fcSlot.stageLeft};});
 await p.waitForTimeout(500);await p.getByRole('button',{name:'名乗る',exact:true}).tap();await p.getByRole('button',{name:'妨害者だと名乗る',exact:true}).tap();
 const t0=await p.evaluate(()=>window.__fcSlot.stageLeft);await p.waitForTimeout(1500);if(!await p.evaluate(()=>window.__fcSlot.state.react))console.log('（返事がすぐ終わった）');
 await p.waitForFunction(()=>!window.__fcSlot.state.react,{},{timeout:30000});const t1=await p.evaluate(()=>window.__fcSlot.stageLeft);
 if(t0-t1>1000)fails.push(`返事の間に残り時間が ${t0-t1}ms 減った`);
 console.log('名乗り',JSON.stringify(await p.evaluate(()=>window.__fcSlot.state.lines.filter(l=>l.type==='declare').map(l=>[l.who,l.side,l.note]))),'残り',flow.left,t0,t1);await p.screenshot({path:path.join(out,'declared.png')});
 // 奥の3席の誰が名乗っても、名乗りの印が宝石の数に重ならない
 const hit=await p.evaluate(()=>{const s=window.__fcSlot.state,keep={...s.declared},o=s.players.filter(x=>x!=='hero').slice(0,3);for(const q of o)s.declared[q]??='saboteur';window.__fcRender();const c=[...document.querySelectorAll('.tb-center>*')].map(x=>x.getBoundingClientRect()),m=[...document.querySelectorAll('.tb-seat:not(.front) .tb-marks')].map(x=>x.getBoundingClientRect());const n=m.filter(a=>c.some(b=>a.left<b.right&&b.left<a.right&&a.top<b.bottom-1&&b.top<a.bottom)).length;s.declared=keep;window.__fcRender();return {n,marks:m.length};});
 if(hit.n||hit.marks<3)fails.push('名乗りの印と宝石の数 '+JSON.stringify(hit));
 const open=async()=>{await p.locator('.tb-seat[data-seat="2"] .tb-box:not([disabled])').first().tap();await p.locator('.tb-open').tap();};
 await p.evaluate(()=>{const s=window.__fcSlot.state;for(const h of Object.values(s.hands))for(const c of h)c.kind='empty';});
 await open();await p.locator('.tb-pass-key').waitFor();await p.waitForTimeout(300);await p.screenshot({path:path.join(out,'pass_carry.png')});await p.waitForTimeout(1100);await p.screenshot({path:path.join(out,'pass.png')});
 await p.waitForFunction(()=>!document.querySelector('.tb-pass'),{},{timeout:15000});
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.question=null;s.react=null;s.holder='hero';const o=s.players.filter(p=>p!=='hero');for(const c of s.hands[o[2]])c.kind='bomb';for(const q of o)if(q!==o[0]&&s.declared[q])delete s.declared[q];s.lines=s.lines.filter(l=>!(l.type==='declare'&&l.who===o[4]));if(!s.lines.some(l=>l.type==='declare'&&l.who===o[0]))s.lines.push({id:s.lines.length,game:s.game,round:s.round,who:o[0],type:'declare',side:'saboteur',react:0});window.__fcRender();});
 // 段（stage）は進めない：段が替わった直後の 0.3 秒は、押し間違いよけで札が押せない
 await p.waitForTimeout(500);await open();
 for(const [sel,n] of [['.tb-rv-win','rv_win'],['.tb-rv-sab','rv_sab'],['.tb-rv-after','rv_after']]){await p.locator(sel).waitFor({timeout:15000});await p.waitForTimeout(sel==='.tb-rv-sab'?1700:500);await p.screenshot({path:path.join(out,n+'.png')});
  // 種明かしと試合の後の一言は、押すまで残る。人と同じように押して次へ進める
  if(sel!=='.tb-rv-win'){await p.waitForTimeout(900);for(let i=0;i<12&&await p.locator(sel).count();i++){await p.locator('.tb-pass').click({position:{x:60,y:60}}).catch(()=>{});await p.waitForTimeout(500);if(await p.locator('.tb-rv-after').count()&&sel==='.tb-rv-sab')break;}}}
 await p.waitForFunction(()=>!document.querySelector('.tb-pass'),{},{timeout:15000});
 // 4. 結果を閉じた後の操作が1行
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.results=[{game:0,winner:'explorer',why:'gems',roles:s.roles,delta:{},score:{},cuts:1}];s.phase='result';s.ready={};s.stage=String(++s.serial);window.__fcRender();});
 await p.waitForTimeout(700);await p.locator('.tb-modal-x').tap();await p.waitForTimeout(300);if(await p.locator('.tb-modal').count())fails.push('結果の画面が閉じない');
 const wrap=await p.evaluate(()=>[...document.querySelectorAll('.tb-side .tb-command')].map(b=>{const r=document.createRange();r.selectNodeContents(b.querySelector('span')??b);const ys=new Set([...r.getClientRects()].filter(x=>x.width>1).map(x=>Math.round(x.top/6)));return {t:b.textContent,n:ys.size};}));
 for(const x of wrap)if(x.n>1)fails.push(`「${x.t}」が${x.n}行`);if(!wrap.some(x=>x.t==='結果を見る'))fails.push('「結果を見る」が無い');
 await p.screenshot({path:path.join(out,'result.png')});
 if(errors.length)fails.push(...errors);console.log(fails.length?fails.join('\n'):`OK ${folders.length}人の帯・鍵・操作の文字`);await b.close();process.exit(fails.length?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
