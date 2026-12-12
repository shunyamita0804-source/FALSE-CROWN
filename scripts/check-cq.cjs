// iPhone landscape equivalent. Accelerates challenge clocks; real-time difficulty is owner-tested.
const {chromium}=require('playwright'),fs=require('node:fs');
const {newPhoneContext,offscreen}=require('./iphone.cjs');
(async()=>{
 const out=process.argv[2]||'/tmp/cq-adventure';fs.mkdirSync(out,{recursive:true});
 const imported=process.env.CQ_CHROMIUM?require(process.env.CQ_CHROMIUM):null,pack=imported?.default??imported;
 const browser=await chromium.launch(pack?{executablePath:await pack.executablePath(),args:pack.args,headless:true}:{executablePath:process.env.CQ_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await(await newPhoneContext(browser)).newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const snap=()=>page.evaluate(()=>{const G=window.__fc.G,s=G.state?.match?.state;return {phase:G.state?.phase,state:s,team:s?.teams.find(g=>g.ids.includes('hero')),pos:G.state?.actors.hero.pos,top:window.__fc.layer().top,hall:!!G.hall};});
 const tick=async(n=20)=>{await page.evaluate(n=>{for(let k=0;k<n;k++)window.__fc.G.tick(100);},n);await page.waitForTimeout(60);};
 const tap=async(re,required=true)=>{for(let k=0;k<5;k++){const loc=page.getByRole('button',{name:re});for(let i=await loc.count()-1;i>=0;i--){const e=loc.nth(i);if(await e.isVisible().catch(()=>false)&&await e.isEnabled().catch(()=>false)){try{await e.tap();return true;}catch(error){if(!/attached|intercepts|stable/.test(String(error)))throw error;}}}await page.waitForTimeout(120);}if(required)throw Error('button unavailable '+re);return false;};
 const shot=n=>page.screenshot({path:`${out}/${n}.png`});
 const fits=async label=>{const bad=await page.evaluate(()=>[...document.querySelectorAll('.cq-content,.cq-command-content')].filter(e=>e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2).map(e=>`${e.className}:${e.scrollHeight}/${e.clientHeight}`));if(bad.length)throw Error(label+' needs scrolling '+bad);const clipped=await offscreen(page,'.cq-overlay,.cq-command-window');if(clipped.length)throw Error(label+' outside safe area '+clipped);};
 const advanceEvent=async()=>{for(let k=0;k<3;k++){await tap(/^(次へ|続ける)$/);await page.waitForTimeout(80);}};
 const setPos=async(x,y)=>page.evaluate(({x,y})=>{const a=window.__fc.G.state.actors.hero;a.pos.x=x;a.pos.y=y;a.path=[];a.route=[];a.step=undefined;a.goal=undefined;},{x,y});
 const walk=async(key,ms=700)=>{await page.keyboard.down(key);await page.waitForTimeout(ms);await page.keyboard.up(key);await page.waitForTimeout(650);};
 try{
  await page.goto('http://localhost:4173/FALSE-CROWN/');await page.getByText('開発者メニュー',{exact:true}).tap();await page.getByRole('button',{name:'四択の回廊（仮）',exact:true}).tap();
  for(let k=0;k<500;k++){const s=await snap();if(s.hall&&s.phase==='main')break;const dlg=page.locator('.dlg-box').first();if(await dlg.isVisible().catch(()=>false))await dlg.tap();else await tap(/^(次へ|OK|閉じる|始める|はじめる|本番へ|②)$/,false);await page.waitForTimeout(60);}
  let s=await snap();if(!s.hall||s.state.phase!=='forming')throw Error('no formation');
  if(s.state.teams.length)throw Error('NPC teams rushed formation');await shot('01-formation-grace');
  const targets=s.state.players.filter(id=>id!=='hero').slice(0,2);
  for(const to of targets){await page.evaluate(to=>window.__fcSubmit({t:'form',move:{t:'invite',to}}),to);await tick(120);}
  s=await snap();if(!s.team||s.team.step!=='rally')throw Error('team was not formed by invitation');
  if(s.state.teams.length!==1)throw Error('other teams formed too early');
  await page.locator('.cq-event-cast .bust').first().waitFor({state:'visible'});if(await page.locator('.cq-event-cast .bust').count()!==3)throw Error('not three close-up portraits');await fits('rally');await shot('02-team-rally');await advanceEvent();
  await fits('council');await shot('03-leader-council');
  const heroIndex=(await snap()).team.ids.indexOf('hero');await page.getByRole('button',{name:'この人に投票',exact:true}).nth(heroIndex).tap();
  for(let k=0;k<20&&(await snap()).team.step==='council';k++)await tick(50);
  s=await snap();if(s.team.step!=='pledge'||!s.team.leader)throw Error('no elected captain');await fits('pledge');await shot('04-team-pledge');await advanceEvent();
  s=await snap();if(s.team.step!=='depart')throw Error('not ready to depart independently');
  if(s.top)await page.keyboard.press('Escape');
  await page.evaluate(()=>{const {G,rooms}=window.__fc;const d=rooms.reception.doors.find(d=>d.id==='to_cq');G.state.actors.hero.pos={room:'reception',x:9,y:3,dir:'up'};G.state.actors.hero.path=[];G.state.actors.hero.step=undefined;});
  await walk('ArrowUp',900);await page.waitForFunction(()=>window.__fc.G.state.match.state.teams.find(g=>g.ids.includes('hero')).step==='arrival');await advanceEvent();
  await page.waitForTimeout(400);await fits('room arrival');if((await snap()).top)throw Error('first room opened quiz automatically');await shot('05-first-room-all-doors-screen');
  for(let room=0;room<10;room++){
   s=await snap();console.log('question',room+1,s.team.step,s.pos.room);if(s.team.room!==room)throw Error('wrong room');
   if(room===4){if(s.team.step!=='bulletin')throw Error('no fifth-room bulletin');await tap(/^速報を見る$/);if(!(await snap()).state.bulletin)await tap(/^ほかのチームを早送り$/);await tick(5);await fits('bulletin');await shot('10-midway-bulletin');await tap(/^第5問へ$/);}
   await tap(/^スクリーンを見る$/);await page.waitForTimeout(450);await fits('category');
   if(room===0){await shot('06-category-roulette');await tap(/^メダルでカテゴリを決める$/);await tap(/^記憶を指定/);await tick(35);}else if(room===1){await tap(/^メダルでカテゴリを決める$/);await tap(/^観察を指定/);await tick(35);}else await tick(95);
   s=await snap();if(s.team.step!=='study')throw Error('study not reached '+s.team.step);
   if(await page.getByRole('button',{name:'回答する',exact:true}).count())throw Error('answers available during study');
   await fits('study');if(room<3)await shot(`07-study-${room}`);
   await tick(905);s=await snap();if(s.team.step!=='answer')throw Error('answer did not follow 90 seconds');await fits('question');
   await tap(/^相談する$/);await fits('consult');if(room===0)await shot('08-consult-close-ups');await page.getByRole('button',{name:'問題に戻る',exact:true}).tap();
   await tap(/^回答する$/);await page.locator('.cq-command-window .cq-options .btn:enabled').first().tap();await tap(/^個人回答を確定$/);await tick(110);
   for(let k=0;k<5;k++){s=await snap();if(s.team.ids.every(id=>s.state.p[id].locked))break;if(!s.state.p.hero.locked){if(s.state.p.hero.choice===null)await page.locator('.cq-command-window .cq-options .btn:enabled').first().tap();await tap(/^個人回答を確定$/);}await tick(50);}
   await fits('answer window');await tap(/^チーム回答を確定して扉へ$/);await tick(12);s=await snap();if(s.team.step!=='doors'||s.top)throw Error('screen did not lift');
   if(await page.getByRole('button',{name:/の扉に入る/}).count())throw Error('door command still exists');
   const selected=s.team.selected;
   if(room===0){await shot('09-open-door');await setPos([3,7,12,16][(selected+1)%4],5);await walk('ArrowUp',600);if((await snap()).team.room!==room)throw Error('wrong door opened');}
   await setPos([3,7,12,16][selected],5);await walk('ArrowUp',800);
   await page.waitForFunction(()=>window.__fc.G.state.match.state.teams.find(g=>g.ids.includes('hero')).step==='feedback');
   await fits('room result dialogue');if(room===0)await shot('09b-next-room-reaction');
   if(room===2){await page.evaluate(()=>window.__fc.G.save());const before=await snap();await page.reload();await page.getByRole('button',{name:'つづきから',exact:true}).waitFor({timeout:30000});await tap(/^つづきから$/);await page.waitForFunction(()=>window.__fc.G.hall?.slot.id==='cq');await page.waitForTimeout(500);const after=await snap();if(after.team.history.length!==before.team.history.length||after.team.leader!==before.team.leader||after.team.eventIndex!==before.team.eventIndex)throw Error('save/resume lost team event');}
   await advanceEvent();await tick(5);
   if(room===3){s=await snap();if(s.pos.room!=='cq_corridor'||s.team.step!=='corridor')throw Error('no long corridor');await shot('10a-corridor');const x=s.pos.x;await walk('ArrowRight',600);if((await snap()).pos.x<=x)throw Error('corridor not walkable');await setPos(15,7);await walk('ArrowRight',900);if((await snap()).team.step!=='midway')throw Error('no mid-corridor event');await fits('midway');await shot('10b-midway-team-event');await advanceEvent();await setPos(31,7);await walk('ArrowRight',900);s=await snap();if(s.team.step!=='bulletin'||s.pos.room!=='cq_room_5')throw Error('corridor exit did not reach fifth room');}
  }
  for(let k=0;k<100&&(await snap()).state.phase!=='done';k++){await tick(100);if(await page.getByRole('button',{name:'ほかのチームを早送り',exact:true}).isVisible().catch(()=>false))await tap(/^ほかのチームを早送り$/);}
  s=await snap();if(s.state.phase!=='done'||s.state.teams.some(g=>g.history.length!==10))throw Error('unfinished match');await shot('11-results');if(errors.length)throw Error(errors.join('\n'));console.log(JSON.stringify({viewport:page.viewportSize(),histories:s.state.teams.map(g=>g.history.length),leader:s.team.leader,errors:errors.length,paid:s.state.payments.filter(x=>x.paid).length}));
 }catch(e){await shot('ERROR');const s=await snap();console.error(JSON.stringify({phase:s.state?.phase,step:s.team?.step,event:s.team?.eventIndex,pos:s.pos,top:s.top,teams:s.state?.teams.map(g=>({step:g.step,room:g.room,entered:g.entered}))}));throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
