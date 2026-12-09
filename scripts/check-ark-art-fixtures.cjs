// Visual fixtures supplement the real receipt/tutorial/collection flow in check-ark-deduction.
exports.gallery = async (page,check,shot) => {
 await page.getByRole('button',{name:'ARK 内装ラフ7室を見る',exact:true}).tap();
 const gallery=page.locator('[data-testid="ark-art-gallery"]');
 for(const name of ['ラウンジ','図書館','医務室','保管室','温室','研究室','動力室']) {
  await gallery.getByRole('button',{name,exact:true}).tap();
  await page.waitForFunction(()=>{const im=document.querySelector('.ark-art-concept');return im?.complete&&im.naturalWidth===1536;});
 }
 check('all seven original concept sheets are available in the developer viewer',true);
 await shot('00-art-gallery');
 await gallery.getByRole('button',{name:'閉じる',exact:true}).tap();
};
exports.field = async(page,check,shot)=>{
 // This fixture freezes NPC choices and explicitly starts helper work. It tests rendering and standing slots, not AI strategy.
 const setup=await page.evaluate(()=>{
  const {G}=window.__fc,s=G.state.match.state;
  for(const id of s.players){s.p[id].nextThink=Number.MAX_SAFE_INTEGER;s.p[id].nextTalk=Number.MAX_SAFE_INTEGER;s.p[id].pending=undefined;s.p[id].search=undefined;s.p[id].goal=undefined;const a=G.state.actors[id];a.path=[];a.step=undefined;a.route=[];}
  const n=s.nodes.find(n=>n.people===2),mate=s.players.find(id=>id!=='hero'&&s.p[id].alive);
  n.stock=4;n.disabledUntil=0;
  for(const id of ['hero',mate]){s.p[id].bag=0;s.p[id].pending=undefined;s.p[id].transit=undefined;s.p[id].hiddenUntil=0;G.state.actors[id].pos={room:'ark_exploration',...n.pos,dir:'up'};}
  window.__arkArtNode=n.id;window.__arkArtMate=mate;
  return {node:n.id,mate};
 });
 await page.waitForTimeout(400);
 await page.getByRole('button',{name:'物資を回収／協力に参加',exact:true}).tap();
 await page.evaluate(()=>{const s=window.__fc.G.state.match.state;s.p[window.__arkArtMate].search={node:window.__arkArtNode,started:s.t,waitingSince:s.t};});
 await page.waitForTimeout(750);
 check('cooperative actors stand at distinct reachable stations',await page.evaluate(()=>{const {G}=window.__fc,s=G.state.match.state,a=G.state.actors.hero.pos,b=G.state.actors[window.__arkArtMate].pos,n=s.nodes[window.__arkArtNode];return a.x!==b.x&&Math.hypot(a.x-n.pos.x,a.y-n.pos.y)<=1.5&&Math.hypot(b.x-n.pos.x,b.y-n.pos.y)<=1.5;}));
 const canvases=await page.evaluate(()=>[...window.__fc.field().worldCanvases].map(([id,c])=>({id,key:c.key,depth:c.img.depth})));
 check('cooperative back and foreground layers render working state',canvases.some(x=>x.id===`ark_art_device_${setup.node}_back`&&x.key.includes('work:'))&&canvases.some(x=>x.id===`ark_art_device_${setup.node}_front`));
 await shot('art-01-cooperative-work');
 await page.waitForFunction(()=>window.__fc.G.state.match.state.p.hero.bag===2,null,{timeout:12000});
 check('working at separated stations completes the shared collection',true);
 await shot('art-02-cooperative-empty');
 // Furniture in two distant map regions; this also exercises camera culling and high-y fog ordering.
 for(const [name,x,y] of [['lounge',20,15],['library',53,24],['medical',12,53],['storage',58,55],['garden',17,99],['lab',61,88],['power',62,111],['corridor',41,64]]){
  await page.evaluate(({x,y})=>{const {G}=window.__fc;G.state.actors.hero.pos={room:'ark_exploration',x,y,dir:'up'};G.state.actors.hero.step=undefined;},{x,y});
  await page.waitForTimeout(650);await shot(`art-03-${name}`);
 }
 check('official floors and cutaway walls render from streamed production layers',await page.evaluate(()=>{const cs=window.__fc.field().worldCanvases;const keys=[...cs.keys()];return keys.some(k=>k.startsWith('ark_arch_floor_'))&&keys.some(k=>k.startsWith('ark_arch_wall_'))&&!keys.some(k=>k.startsWith('ark_art_floor_'));}));
 await page.evaluate(()=>{const {G}=window.__fc;G.state.actors.hero.pos={room:'ark_exploration',x:17,y:99,dir:'up'};G.state.actors.hero.step=undefined;});await page.waitForTimeout(650);
 check('plant foreground and main trunk have separate sorted render layers',await page.evaluate(()=>{const cs=window.__fc.field().worldCanvases;const a=cs.get('ark_art_furniture_11_trunk_back'),b=cs.get('ark_art_furniture_11_canopy_front');return !!a&&!!b&&a.img.depth<b.img.depth;}));
};
exports.meeting=async(page,check)=>{
 check('meeting uses delivered background and readable chat row artwork',await page.evaluate(()=>{const root=document.querySelector('.ark2-meeting-v3'),row=document.querySelector('.ark2-main-feed .ark2-message-button');return !!root&&getComputedStyle(root).backgroundImage.includes('ark_f_meeting_bg')&&!!row&&getComputedStyle(row).borderImageSource.includes('ark_f_chat_row_');}));
};
