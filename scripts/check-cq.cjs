// Build first. iPhone landscape equivalent; not a physical device.
const {chromium}=require('playwright');
const fs=require('node:fs');
const {newPhoneContext,offscreen}=require('./iphone.cjs');
(async()=>{
 const out=process.argv[2]||'/tmp/cq-shots';fs.mkdirSync(out,{recursive:true});
 const imported=process.env.CQ_CHROMIUM?require(process.env.CQ_CHROMIUM):null,pack=imported?.default??imported;
 const browser=await chromium.launch(pack?{executablePath:await pack.executablePath(),args:pack.args,headless:true}:{});
 const page=await(await newPhoneContext(browser)).newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const snap=()=>page.evaluate(()=>{const g=window.__fc.G,s=g.state?.match?.state;return {phase:g.state?.phase,state:s,team:s?.teams?.find(g=>g.ids.includes('hero')),room:g.state?.actors.hero.pos.room,top:window.__fc.layer().top,hall:!!g.hall};});
 const tick=async(n=25)=>{await page.evaluate(n=>{for(let k=0;k<n;k++)window.__fc.G.tick(100);},n);await page.waitForTimeout(50);};
 const tap=async re=>{const loc=page.getByRole('button',{name:re});for(let i=await loc.count()-1;i>=0;i--){const e=loc.nth(i);if(await e.isVisible().catch(()=>false)&&await e.isEnabled().catch(()=>false)){try{await e.scrollIntoViewIfNeeded();await e.tap();return true;}catch(error){if(!String(error).includes('attached'))throw error;}}}return false;};
 const shot=n=>page.screenshot({path:`${out}/${n}.png`});
 const fits=async label=>{const overflow=await page.evaluate(()=>[...document.querySelectorAll('.cq-content,.cq-command-content')].filter(e=>e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2).map(e=>`${e.className}:${e.scrollHeight}/${e.clientHeight},${e.scrollWidth}/${e.clientWidth}`));if(overflow.length)throw Error(label+' needs scrolling '+overflow);const clipped=await offscreen(page,'.cq-overlay,.cq-command-window');if(clipped.length)throw Error(label+' outside safe area '+clipped);};
 try{
  await page.goto('http://localhost:4173/FALSE-CROWN/');await page.getByText('開発者メニュー',{exact:true}).tap();await page.getByRole('button',{name:'四択の回廊（仮）',exact:true}).tap();
  for(let n=0;n<500;n++){
   const s=await snap();if(s.hall&&s.phase==='main')break;
   const dlg=page.locator('.dlg-box').first();if(await dlg.isVisible().catch(()=>false))await dlg.tap();else await tap(/^(次へ|OK|閉じる|始める|はじめる|本番へ|②)$/);await page.waitForTimeout(70);
  }
  let s=await snap();if(!s.hall||s.state?.phase!=='forming')throw Error('formation missing '+JSON.stringify(s));
  await shot('01-formation');console.log('formation');
  await page.evaluate(()=>void window.__fc.G.hall.screen());await page.locator('.cq-panel .btn-x').waitFor({state:'visible'});await page.locator('.cq-panel .btn-x').tap();
  if((await snap()).top)throw Error('formation X failed');
  for(let k=0;k<4&&(await snap()).top;k++){await page.keyboard.press('Escape');await page.waitForTimeout(50);}
  await page.evaluate(()=>void window.__fc.G.hall.hooks.extras.find(x=>x.label==='チーム一覧').run());await page.locator('.cq-overlay .btn-x').waitFor({state:'visible'});await page.locator('.cq-overlay .btn-x').tap();
  for(let n=0;n<120;n++){if((await snap()).state.phase==='entry')break;await page.evaluate(()=>{const m=window.__fcHint?.();if(m)window.__fcSubmit?.(m);});if((await snap()).top)await page.keyboard.press('Escape');await tick(25);}
  s=await snap();if(s.state.phase!=='entry')throw Error('teams stalled '+JSON.stringify(s.state.formation.groups));
  if((await snap()).top)await page.keyboard.press('Escape');await page.waitForTimeout(100);
  await page.evaluate(()=>{const {G,rooms}=window.__fc;const d=rooms.reception.doors.find(d=>d.id==='to_cq');G.state.actors.hero.pos={room:'reception',...d.tiles[0],dir:d.dir};G.interact({kind:'door',door:d});});
  await page.waitForFunction(()=>window.__fc.G.state.actors.hero.pos.room==='cq_room_1',{timeout:15000});await page.waitForTimeout(600);
  if((await snap()).top||(await snap()).team.step!=='waiting')throw Error('entry must show the room before any category UI');
  await tick(650);if((await snap()).team.step!=='waiting')throw Error('question started without screen command');
  await page.locator('.world-panel.on .cq-screen-anchor').waitFor({state:'visible'});await shot('02-first-room-screen');
  for(let round=0;round<10;round++){
   s=await snap();console.log('room',round+1,s.team.step);if(s.team.room!==round)throw Error('wrong room '+s.team.room+' expected '+round);
   if(round===4){await tap(/^速報を見る$/);if(s.team.step!=='bulletin')throw Error('fifth room must start with bulletin');for(let i=0;i<100&&!(await snap()).state.bulletin;i++)await tick(100);await fits('bulletin');await shot('07-fifth-room-bulletin');await tap(/^第5問へ$/);}
   if(round!==4){if(s.team.step!=='waiting')throw Error('new room did not wait for screen');await tap(/^スクリーンを見る$/);await page.waitForTimeout(450);}
   const category=page.locator('.cq-overlay .cq-options .btn:enabled').first();await category.waitFor({state:'visible'});await category.tap();await tick(50);
   s=await snap();if(s.team.step==='memorize'){await fits('memory');await shot('04-memory');await tick(130);}
   await page.waitForFunction(()=>{const s=window.__fc.G.state.match.state;return s.teams.find(g=>g.ids.includes('hero')).step==='answer';});
   if(round===0){
    const before=await page.evaluate(()=>window.__fc.G.state.actors.hero.pieces);
    await tap(/^メダル/);
    if(before>0&&!(await snap()).team.hintUsed){if(!(await tap(/^自分のメダルを1個使う$/)))await tap(/^1個使う$/);await tick(1);const after=await page.evaluate(()=>window.__fc.G.state.actors.hero.pieces);if(after!==before-1)throw Error('hint cost');s=await snap();if(s.team.eliminated.length!==1)throw Error('hint not applied');}
    await fits('hint');await shot('03-question-hint');await page.getByRole('button',{name:'問題に戻る',exact:true}).tap();
   }
   await tap(/^相談する$/);await page.waitForTimeout(250);await fits('consult');await shot('03b-consult');await page.getByRole('button',{name:'問題に戻る',exact:true}).tap();
   await tap(/^回答する$/);await page.waitForTimeout(200);
   const choice=page.locator('.cq-command-window .cq-options .btn:enabled').first();await choice.tap();await tap(/^個人回答を確定$/);await tick(65);
   for(let retry=0;retry<4;retry++){const current=await snap();if(current.team.ids.every(id=>current.state.p[id].locked))break;if(!current.state.p.hero.locked){if(current.state.p.hero.choice===null)await page.locator('.cq-command-window .cq-options .btn:enabled').first().tap();await tap(/^個人回答を確定$/);}await tick(30);}
   const overflow=await page.evaluate(()=>[...document.querySelectorAll('.cq-content,.cq-command-content')].filter(e=>e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2).map(e=>`${e.className}:${e.scrollHeight}/${e.clientHeight},${e.scrollWidth}/${e.clientWidth}`));if(overflow.length)throw Error('scroll needed '+overflow);
   const clipped=await offscreen(page,'.cq-overlay,.cq-command-window');if(clipped.length)throw Error('overlay clips '+clipped);
   for(let retry=0;retry<4;retry++){if(await tap(/^チーム回答を確定して扉へ$/))break;await tick(5);}
   await tick(12);s=await snap();
   if(s.team.step!=='doors')throw Error('doors missing '+s.team.step);if(s.top)throw Error('fullscreen did not close');
   if(round===0){
    await shot('05-four-doors');const old=await page.evaluate(()=>window.__fc.G.state.actors.hero.pos.x);await page.keyboard.down('ArrowRight');await page.waitForTimeout(450);await page.keyboard.up('ArrowRight');const next=await page.evaluate(()=>window.__fc.G.state.actors.hero.pos.x);if(old===next)throw Error('directional walking failed');
   }
   const selected=s.team.selected;
   // Wrong doors must fail through the same inspect hook used by the action button.
   await page.evaluate(async selected=>{const G=window.__fc.G,a=G.state.actors.hero,g=G.state.match.state.teams.find(g=>g.ids.includes('hero'));const wrong=(selected+1)%4;a.pos.x=[3,7,12,16][wrong];a.pos.y=4;await G.hall.hooks.inspect(`quest_cq_door:${wrong}`);if(g.step!=='doors')throw Error('unselected door opened');a.pos.x=[3,7,12,16][selected];a.pos.y=5;a.path=[];a.step=undefined;},selected);
   await tick(12);await tap(new RegExp('^'+['①','②','③','④'][selected]+'の扉に入る$'));
   await page.waitForFunction(()=>window.__fc.G.state.match.state.teams.find(g=>g.ids.includes('hero')).step==='feedback');await page.waitForTimeout(450);
   if(round===0)await shot('06-answer-feedback');
   if(round===2){
    await page.evaluate(()=>window.__fc.G.save());const saved=await snap();await page.reload();await page.getByRole('button',{name:'つづきから',exact:true}).waitFor({timeout:30000});await tap(/^つづきから$/);
    await page.waitForFunction(()=>window.__fc.G.hall?.slot.id==='cq'&&window.__fc.G.state.actors.hero.pos.room==='cq_room_3',{timeout:30000});await page.waitForTimeout(500);const resumed=await snap();if(resumed.team.room!==saved.team.room||resumed.team.history.length!==saved.team.history.length||resumed.state.payments.filter(p=>p.paid).length!==saved.state.payments.filter(p=>p.paid).length)throw Error('save/resume changed results');await shot('06b-resumed');
   }
   for(let retry=0;retry<6;retry++){if(await tap(round===9?/^競技を終了$/:/^次の部屋へ$/))break;await page.waitForTimeout(400);}
   await tick(20);await page.waitForFunction(round=>{const s=window.__fc.G.state.match.state;return s.teams.find(g=>g.ids.includes('hero')).room===round+1;},round);
  }
  for(let i=0;i<100&&(await snap()).state.phase!=='done';i++)await tick(100);
  s=await snap();if(s.state.phase!=='done'||s.state.teams.some(g=>g.history.length!==10))throw Error('incomplete match');await shot('08-results');if(errors.length)throw Error(errors.join('\n'));console.log(JSON.stringify({viewport:await page.viewportSize(),histories:s.state.teams.map(g=>g.history.length),scores:s.state.scores,paid:s.state.payments.filter(p=>p.paid).length,browserErrors:errors.length}));
 }catch(e){await shot('ERROR');const fail=await snap();console.error(JSON.stringify({phase:fail.phase,room:fail.room,top:fail.top,step:fail.team?.step,groups:fail.state?.formation?.groups}));throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
