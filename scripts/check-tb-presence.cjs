// 卓上レイアウト・質問対象・ラウンド配り直し。iPhone相当、実機ではない。
// VITE_CHANNEL=dev npm run build の後に、IPHONE=1 sh scripts/with-preview.sh node scripts/check-tb-presence.cjs
const {chromium}=require('playwright');
const fs=require('fs');const path=require('path');const {newPhoneContext,offscreen}=require('./iphone.cjs');
const output=process.env.TB_SHOTS||'/tmp/tb-presence';
async function main(){
 console.log('TB starting browser');
 const b=await chromium.launch(process.env.TB_CHROMIUM?{executablePath:process.env.TB_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{});
 const p=await (await newPhoneContext(b,process.env.TB_STORAGE?{storageState:process.env.TB_STORAGE}:{})).newPage();const shot=async name=>{if(process.env.TB_NO_SHOTS)return;const cdp=await p.context().newCDPSession(p);try{const r=await cdp.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(output,name),Buffer.from(r.data,'base64'));}finally{await cdp.detach();}};const errors=[];p.on('pageerror',e=>errors.push(e.message));fs.mkdirSync(output,{recursive:true});
 try{
 // 部分チェックアウトに音源がない場合だけ、画面検証用の無音WAVを配る。本体は変更しない。
 if(process.env.TB_SILENT_FIXTURE){const wav=Buffer.alloc(1644);wav.write('RIFF');wav.writeUInt32LE(1636,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);await p.route('**/assets/audio/**',r=>r.fulfill({status:200,contentType:'audio/wav',body:wav}));}
 console.log('TB opening page');await p.goto(process.env.TB_URL||'http://localhost:4173/FALSE-CROWN/');
 console.log('TB page opened');if(process.env.TB_STORAGE){await p.getByRole('button',{name:'つづきから',exact:true}).click();await p.locator('.tb-root').waitFor({timeout:30000});}
 else{
 await p.getByRole('button',{name:'設定',exact:true}).click();await p.locator('.title-settings-dev').click();console.log('TB developer menu opened');
 await p.getByRole('button',{name:/トラップ・ボックス（説明/}).click({timeout:120000});
 for(let i=0;i<120;i++){
  if(await p.getByText('卓の近くで「競技を始める」を押してください。',{exact:true}).count())break;
  const skip=p.getByRole('button',{name:'説明を飛ばす',exact:true});
  if(await skip.isVisible().catch(()=>false)){await skip.click();}
  else{const next=p.getByRole('button',{name:'次へ',exact:true});if(await next.isVisible().catch(()=>false))await next.click();}
  await p.waitForTimeout(300);
 }
 await p.evaluate(()=>{const {G,sim}=window.__fc;sim.placeIn(G.state,'hero','main_arena',{x:18,y:11});});
 await p.getByRole('button',{name:'競技を始める',exact:true}).last().waitFor();
 if(!process.env.TB_SKIP_HALL_WAIT)await p.waitForFunction(()=>{const g=window.__fc.G.state,spots=[[15,8],[18,8],[21,8],[15,11],[21,11]];return g.match.players.filter(p=>p!=='hero').every((p,i)=>{const a=g.actors[p];return !a.step&&a.pos.x===spots[i][0]&&a.pos.y===spots[i][1]&&!a.seat;});},{},{timeout:45000});await shot('hall.png');
 await p.getByRole('button',{name:'競技を始める',exact:true}).last().click();await p.locator('.tb-root').waitFor();console.log('TB board entered');}

 for(let i=0;i<240;i++){
  const phase=await p.evaluate(()=>window.__fcSlot?.state?.phase);if(phase==='cut')break;
  await p.evaluate(()=>window.__fcAuto?.());await p.waitForTimeout(100);
 }
 await p.context().storageState({path:'/tmp/tb-straight-storage.json'});
 // 固定の検証局面：全札が未開封で、主人公が鍵を持つ状態。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.holder='hero';s.question=null;s.phase='cut';s.stage=String(++s.serial);window.__fcRender();s.live=true;});
 await p.waitForTimeout(1800);
 async function closeProbe(open,selector){await open();const x=p.locator(selector);await x.waitFor({state:'visible'});const hit=await x.evaluate(el=>{const r=el.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:el===at||el.contains(at),x:r.x+r.width/2,y:r.y+r.height/2};});if(!hit.ok)throw Error('×の上に別要素');await p.touchscreen.tap(hit.x,hit.y);await x.waitFor({state:'hidden'});}
 await closeProbe(()=>p.getByRole('button',{name:'自分の配置を見る',exact:true}).click(),'.tb-modal-x');
 await closeProbe(()=>p.getByRole('button',{name:'会話履歴を開く',exact:true}).click(),'.tb-chat-x');
 if(await p.locator('.tb-open:visible').count())throw Error('未選択で開封ボタン');
 const ownBacks=await p.locator('.tb-seat.self .tb-card>img').evaluateAll(xs=>xs.every(x=>x.src.endsWith('tb_card_back.webp')));if(!ownBacks)throw Error('自分の札が表向き');
 const bad=await offscreen(p,'.tb-stage,.tb-side,.tb-person,.tb-box,.tb-command,.tb-bubble');if(bad.length)throw Error(bad.join('\n'));
 const geometry=await p.evaluate(()=>{
  const table=document.querySelector('.tb-table').getBoundingClientRect();const cards=[...document.querySelectorAll('.tb-box')];
  for(const c of cards){const r=c.getBoundingClientRect();if(r.x<table.x||r.right>table.right||r.y<table.y||r.bottom>table.bottom)throw Error('天板の矩形外に札');const s=getComputedStyle(c),span=getComputedStyle(c.firstElementChild);if(s.opacity!=='1'||span.opacity!=='1'||s.filter!=='none')throw Error('札が減光されている');}
  const widths=cards.map(c=>parseFloat(getComputedStyle(c).width));for(const c of cards){const r=c.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!c.contains(hit))throw Error('札の中央に別要素が重なっている '+c.title);}const angles=[...document.querySelectorAll('.tb-hand')].map(c=>c.style.getPropertyValue('--angle'));return {cards:cards.length,widths,angles,stage:document.querySelector('.tb-stage').getBoundingClientRect().toJSON()};
 });
 const fullHandFixture=await p.evaluate(()=>structuredClone(window.__fcSlot.state));
 if(geometry.cards!==30||geometry.widths.some(w=>Math.abs(w-44)>.01)||geometry.angles.some(a=>a!=='0deg'))throw Error(JSON.stringify(geometry));
 // 鍵が誰に移っても、対面は顔の上・手前は下。絵の幅も44px以上。
 for(let i=0;i<6;i++){
  await p.evaluate(i=>{const s=window.__fcSlot.state,others=s.players.filter(p=>p!=='hero'),order=[...others.slice(0,3),others[3],'hero',others[4]];s.holder=order[i];s.live=true;s.stage=String(++s.serial);window.__fcRender();},i);await p.waitForTimeout(130);
  await p.waitForFunction(i=>{const el=document.querySelector(`.tb-seat[data-seat="${i}"] .tb-key`);if(!el?.style.top)return false;const k=el.getBoundingClientRect(),a=el.parentElement.querySelector('.tb-person').getBoundingClientRect();return k.width>=44&&Math.abs(k.x+k.width/2-a.x-a.width/2)<1&&(i<3?k.bottom<=a.top+3:k.top>=a.bottom);},i,{timeout:5000});
 }
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.holder='hero';s.live=true;s.stage=String(++s.serial);window.__fcRender();});await p.waitForTimeout(130);
 await shot('table.png');
 await p.locator('.tb-box:not([disabled])').first().click();await p.getByRole('button',{name:'これは何？',exact:true}).click();await p.waitForTimeout(300);
 const focus=await p.locator('.tb-box.targeted').count();if(focus!==1)throw Error('質問対象が一意でない');
 const color=await p.locator('.tb-card.selected').evaluate(el=>getComputedStyle(el).outlineColor);if(color!=='rgb(255, 74, 74)')throw Error('赤枠なし '+color);
 await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform&&[...document.querySelectorAll('.tb-box:not([disabled])')].every(c=>{const r=c.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return c.contains(hit);} ),{},{timeout:5000});
 await p.waitForFunction(()=>{const c=document.querySelector('.tb-command-x'),a=document.querySelector('.tb-controls>.tb-command');if(!c||!a||!document.querySelector('.tb-hand')?.style.transform)return false;const cr=c.getBoundingClientRect(),ar=a.getBoundingClientRect();return cr.width>=43&&ar.width>=43&&cr.x>=ar.right-1;},{},{timeout:5000});
 await p.locator('.tb-bubble').waitFor({state:'visible'});
 for(const index of [3,4]){await p.locator('.tb-seat[data-seat="0"] .tb-box').nth(index).click();await p.waitForFunction(index=>{const hand=document.querySelector('.tb-seat[data-seat="0"] .tb-hand'),boxes=[...hand.querySelectorAll('.tb-box')];return boxes.indexOf(hand.querySelector('.targeted'))===index;},index);}
 await p.getByRole('button',{name:'これは何？',exact:true}).click();await p.waitForFunction(()=>window.__fcSlot.state.question.index===4&&window.__fcSlot.state.question.answer!==undefined);
 await shot('question.png');console.log('TB cards, red frame and selection 3→4→5 after answer verified');
 // 通常開封：札は元の位置でめくれ、宝石が全員に公開されたまま残る。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.question=null;s.holder='hero';s.live=true;s.cutsInRound=0;s.opened={};s.openings=[];for(const h of Object.values(s.hands))for(const c of h)c.kind='gem';s.stage=String(++s.serial);window.__fcRender();});await p.waitForTimeout(120);
 const regular=p.locator('.tb-seat[data-seat="0"] .tb-box').nth(4);await regular.click();await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform);const before=await regular.boundingBox();await p.locator('.tb-open').click();await p.locator('.tb-flip').waitFor();await p.locator('.tb-flip').waitFor({state:'hidden'});await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform);
 const front=p.locator('.tb-box:has(img[src$="tb_card_gem.webp"])').first(),after=await front.boundingBox();if(Math.abs(before.x-after.x)>1||Math.abs(before.y-after.y)>1)throw Error('開封した札の位置が動いた '+JSON.stringify({before,after,state:await p.evaluate(()=>({round:window.__fcSlot.state.round,gems:window.__fcSlot.state.gems,openings:window.__fcSlot.state.openings}))}));await shot('opened.png');
 console.log('TB local flip and public face verified');
 // 6枚目直前を作る。通常の操作で開封し、エンジンの回収とUIの演出を確認。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.question=null;s.holder='hero';s.cutsInRound=5;const owner=s.players.find(p=>p!=='hero');s.opened={[owner]:[0,1,2,3,4]};s.openings=[0,1,2,3,4].map(index=>({game:s.game,round:s.round,opener:'hero',owner,index,kind:'empty',points:0}));for(const h of Object.values(s.hands))for(const c of h)c.kind='empty';s.stage=String(++s.serial);window.__fcRender();});await p.waitForTimeout(1400);
 await p.locator('.tb-box:not([disabled])').first().click();await p.locator('.tb-open').click();
 await p.locator('.tb-flip').waitFor({state:'visible'});if(await p.locator('.tb-reveal').count())throw Error('中央の巨大開封画面が残っている');
 await p.locator('.tb-transfer').waitFor();await p.waitForTimeout(1250);await shot('redeal.png');
 // 開封済み6枚を除いた24枚を配り直し、4枚の配置パネルへ進む。
 await p.locator('.tb-transfer').waitFor({state:'hidden'});await p.locator('.tb-modal').waitFor({state:'visible'});
 const dealt=await p.evaluate(()=>Object.values(window.__fcSlot.state.hands).map(h=>h.length));if(dealt.some(n=>n!==4))throw Error('再配布が4枚でない '+dealt);const round=await p.evaluate(()=>window.__fcSlot.state.round);if(round!==1)throw Error('次ラウンドへ進まない');
 // 各準備パネルは5→2枚すべて、両画面幅でスクロールなし。
 async function panelFits(label){
  await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform);
  const bad=await p.evaluate(()=>{const modal=document.querySelector('.tb-modal'),r=modal.getBoundingClientRect(),bad=[];for(const e of [modal,...modal.querySelectorAll('.tb-layout,.tb-phase,.tb-places')])if(e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2)bad.push(e.className+' scroll '+e.scrollHeight+'/'+e.clientHeight+' '+e.scrollWidth+'/'+e.clientWidth);for(const e of modal.querySelectorAll('.tb-card,.tb-command,.tb-place')){const b=e.getBoundingClientRect();if(b.top<r.top-1||b.bottom>r.bottom+1||b.left<r.left-1||b.right>r.right+1)bad.push(e.className+' clipped');}return bad;});if(bad.length)throw Error(label+': '+bad.join(';'));
 }
 async function fixture(phase,n){await p.evaluate(({seed,phase,n})=>{const slot=window.__fcSlot,s=slot.state,serial=s.serial;Object.assign(s,structuredClone(seed));for(const id of s.players)s.hands[id]=s.hands[id].slice(0,n);s.phase=phase;s.question=null;s.openings=[];s.opened={};s.ready={};s.arranged={};s.claims={};s.preference={};s.live=true;s.serial=serial+1;s.stage=String(s.serial);if(phase==='result')s.results=[{winner:'explorer',why:'gems',roles:s.roles,delta:Object.fromEntries(s.players.map(id=>[id,10]))}];window.__fcRender();},{seed:fullHandFixture,phase,n});await p.waitForTimeout(350);if(phase==='cut')await p.locator('.tb-modal').waitFor({state:'hidden'});else await p.locator('.tb-modal').waitFor();}
 for(const [width,height] of [[844,390],[932,430],[852,393]]){
  await p.setViewportSize({width,height});await p.evaluate(width=>{let st=document.getElementById('tb-test-safe');if(!st){st=document.createElement('style');st.id='tb-test-safe';document.head.append(st);}st.textContent=`#safe-probe{padding:${width!==844?'0 59px 21px 59px':'0'} !important}`;window.dispatchEvent(new Event('resize'));},width);await p.waitForTimeout(300);
  await fixture('cut',5);await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform);
  const alignment=await p.evaluate(()=>{const rs=[...document.querySelectorAll('.tb-seat')].map(s=>({p:s.querySelector('.tb-person').getBoundingClientRect(),h:s.querySelector('.tb-hand').getBoundingClientRect()}));return rs.every((r,i)=>Math.abs(r.p.x+r.p.width/2-r.h.x-r.h.width/2)<1&&Math.abs(r.p.y-rs[i<3?0:3].p.y)<1&&Math.abs(r.h.y-rs[i<3?0:3].h.y)<1);});const trays=await p.evaluate(()=>{const t=[...document.querySelectorAll('.tb-tray')].map(e=>e.getBoundingClientRect());return [[0,1],[1,2],[3,4],[4,5]].every(([a,b])=>t[a].right+8<=t[b].left);});if(!trays)throw Error('隣の人の札とトレイが重なる '+width);if(!alignment)throw Error('人物と手札の列がずれている '+width);
  await shot(`board-${width}.png`);
  for(const n of [5,4,3,2]){await fixture('layout',n);await p.waitForFunction(n=>document.querySelectorAll('.tb-place').length===n,n);await panelFits(`${width} layout ${n}`);if(n===5)await shot(`layout-${width}.png`);
   // 本人が実際に並べて決定する。既定の順をsubmitするだけで済ませない。
   const names=()=>p.locator('.tb-place').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label').split('、')[1]));
   const was=await names();await p.locator('.tb-place').first().click();await p.locator('.tb-place').nth(n-1).click();const now=await names();
   if(now[0]!==was[n-1]||now[n-1]!==was[0])throw Error(`swap ${was} -> ${now}`);
   await panelFits(`${width} placed ${n}`);await p.getByRole('button',{name:'この並びで伏せる',exact:true}).click();
   await fixture('claim',n);await panelFits(`${width} claim ${n}`);if(n===5)await shot(`claim-${width}.png`);
  }
  for(const phase of ['preference','role','result']){await fixture(phase,5);await panelFits(`${width} ${phase}`);}
 }
 console.log('TB PANELS OK: 5/4/3/2 cards, manual arrangement, claim, role, preference, results at 844, 932 and 852');
 if(errors.length)throw Error(errors.join('\n'));console.log('TB PRESENCE OK',JSON.stringify({viewport:p.viewportSize(),...geometry,round,focus}));
 }catch(e){console.error(e);console.error((await p.locator('body').innerText()).slice(-1800));await p.screenshot({path:path.join(output,'failure.png'),timeout:3000}).catch(()=>{});throw e;}finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exit(1)});
