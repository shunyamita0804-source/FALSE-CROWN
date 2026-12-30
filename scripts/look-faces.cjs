#!/usr/bin/env node
/**
 * 見た目の点検（12-25）：ほかの確認の台本に差し込むと、見た目の違う画面が出るたびに写真を残し、
 * 出ているアップ絵（portrait_*）の顔を全部測る。
 *   LOOK_OUT=/tmp/look/park IPHONE=1 LOOK_CAST=random node -r ./scripts/look-faces.cjs scripts/check-park.cjs /tmp/out
 *   node scripts/look-faces.cjs /tmp/look/park …   … 残した枠に、主人公の全職業・NPC 全員を当てはめて、頭からあごまで入るかを出す
 * 印：ゆがみ（縦横の比）・上切れ・下切れ（あご）・横切れ・隠れ（ほかの物が顔に重なる）・ふち（絵の切れ目が四角く見える）・大・小。
 * 出たり消えたりする途中のコマも拾うので、写真を見て決める。LOOK_PORT でほかの番号のサーバーも見られる。
 * 頭のてっぺんとあごの高さは look-faces.heads.json（全表情のうち、いちばん高い頭）。人物の絵を足したら1行足す。
 */
const fs=require('fs'),path=require('path');
const HEADS=require('./look-faces.heads.json');
if(require.main===module){
  const seen=new Map();
  for(const d of process.argv.slice(2)) for(const l of fs.readFileSync(path.join(d,'faces.jsonl'),'utf8').split('\n').filter(Boolean)){
    const j=JSON.parse(l); if(!j.g)continue; const a=j.g[3]-j.g[1]; if(/^(guard|mask|host_|op_|reception|studio)/.test(j.who))continue;
    // 動きの途中を除くため、いちばん広く見えた形を採る
    if(!seen.has(j.path)||a>seen.get(j.path).a) seen.set(j.path,{...j,a});
  }
  let ng=0;
  for(const [p,j] of seen){
    const bad=[]; for(const [k,h] of Object.entries(HEADS)){ if(!/^(hero|npc)_/.test(k))continue; const f=h.c-h.t;
      if((j.g[1]-h.t)/f>.05)bad.push(`${k} 頭 ${((j.g[1]-h.t)/f).toFixed(2)}`); if((h.c-j.g[3])/f>.02)bad.push(`${k} あご ${((h.c-j.g[3])/f).toFixed(2)}`); }
    if(bad.length||j.ar>1.06||j.ar<.94){ng++;console.log(`NG ${j.shot} ${p} 比${j.ar} ${bad.slice(0,6).join('、')}${bad.length>6?` ほか${bad.length-6}`:''}`);}
  }
  console.log(`${seen.size} 枠のうち、切れる枠 ${ng}`); process.exit(ng?1:0);
}
const pw=require('playwright');
const { iosFonts }=require('./iphone.cjs');
const OUT=process.env.LOOK_OUT||'/tmp/look/x'; fs.mkdirSync(OUT,{recursive:true});
let n=0; const seen=[]; const seenFace=new Set();
const INIT=(HEADS)=>{
  window.__lookSig=()=>{
    const vis=(e)=>{const r=e.getBoundingClientRect(); if(r.width<3||r.height<3||r.right<0||r.bottom<0||r.left>innerWidth||r.top>innerHeight)return false; const c=getComputedStyle(e); return c.visibility!=='hidden'&&+c.opacity>.05;};
    const s=new Set(); let area=0;
    const walk=(e,d)=>{ if(d>9||e.id==='safe-probe'||!vis(e))return; const c=(typeof e.className==='string'?e.className:'').split(/\s+/).filter(x=>x&&!/^(on|quick|fade|in|out|me|sel|active)$/.test(x)).slice(0,3).join('.'); if(c)s.add(c); for(const k of e.children)walk(k,d+1); };
    for(const k of document.body.children) walk(k,0);
    const G=window.__fc?.G, st=G?.state; let top=''; try{top=window.__fc.layer().top||''}catch{}
    return {top, day:st?.day, phase:st?.phase, room:st?.actors?.hero?.pos?.room, match:st?.match?.id, mp:st?.match?.state?.phase??window.__fcSlot?.state?.phase, set:[...s]};
  };
  window.__lookFaces=()=>{
    const out=[]; const W=innerWidth,H=innerHeight;
    const st=document.createElement('style'); st.textContent='*{pointer-events:auto !important}#fade,.scene-hint{pointer-events:none !important}'; document.head.append(st);
    try{
    for(const e of document.querySelectorAll('body *')){
      let url=e.tagName==='IMG'?e.currentSrc||e.src:'' , bg=false; const cs=getComputedStyle(e);
      if((!url||url.startsWith('data:'))&&cs.backgroundImage.includes('portrait_')){url=(cs.backgroundImage.match(/url\("?([^")]+)/)||[])[1]||'';bg=true;}
      const m=url&&decodeURIComponent(url).match(/portrait_[a-z0-9_]+/); if(!m||/_ring|day12/.test(url))continue;
      const H0=window.__lookHead(url); if(!H0)continue;
      const r=e.getBoundingClientRect(); if(r.width<8||r.height<8)continue;
      let op=1; for(let p=e;p;p=p.parentElement){const c=getComputedStyle(p); if(c.visibility==='hidden'||c.display==='none'){op=0;break;} op*=+c.opacity;} if(op<.3)continue;
      const k=r.width/(e.offsetWidth||r.width), kh=r.height/(e.offsetHeight||r.height);
      const bw=e.offsetWidth||r.width, bh=e.offsetHeight||r.height; const pct=(v,free)=>v.endsWith('%')?parseFloat(v)/100*free:parseFloat(v)||0;
      let w,h,x,y; const AR=.75;
      if(bg){const sz=cs.backgroundSize; if(sz==='contain'){h=Math.min(bh,bw/AR);w=h*AR;}else if(sz==='cover'){w=Math.max(bw,bh*AR);h=w/AR;}else{const[a,b]=sz.split(' ');w=a==='auto'?null:a.endsWith('%')?parseFloat(a)/100*bw:parseFloat(a);h=!b||b==='auto'?null:b.endsWith('%')?parseFloat(b)/100*bh:parseFloat(b);if(w==null&&h==null){w=768;h=1024}else if(w==null)w=h*AR;else if(h==null)h=w/AR;} const[px,py]=cs.backgroundPosition.split(' ');x=pct(px,bw-w);y=pct(py||'50%',bh-h);}
      else{const f=cs.objectFit; if(f==='cover'){w=Math.max(bw,bh*AR);h=w/AR;}else if(f==='contain'){h=Math.min(bh,bw/AR);w=h*AR;}else{w=bw;h=bh;} const[px,py]=cs.objectPosition.split(' ');x=pct(px,bw-w);y=pct(py||'50%',bh-h);}
      const ar=(w*k)/(h*kh)/AR; const fx0=r.left+(x+w*H0.l)*k, fx1=r.left+(x+w*H0.r)*k, fy0=r.top+(y+h*H0.t)*kh, fy1=r.top+(y+h*H0.c)*kh;
      // 切る箱
      let L=Math.max(0,r.left),T=Math.max(0,r.top),R=Math.min(W,r.right),B=Math.min(H,r.bottom);
      for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){const c=getComputedStyle(p); if(c.overflowX!=='visible'||c.overflowY!=='visible'){const q=p.getBoundingClientRect();L=Math.max(L,q.left);T=Math.max(T,q.top);R=Math.min(R,q.right);B=Math.min(B,q.bottom);}}
      const fh=fy1-fy0; if(fh<6||R<=L||B<=T)continue; const cutT=(T-fy0)/fh, cutB=(fy1-B)/fh, cutL=(L-fx0)/(fx1-fx0), cutR=(fx1-R)/(fx1-fx0);
      let hid=0,tot=0; const by={}; for(let i=1;i<6;i++)for(let j=1;j<7;j++){const X=fx0+(fx1-fx0)*(.2+.6*i/6),Y=fy0+fh*(.3+.7*j/7); if(X<L||X>R||Y<T||Y>B)continue; tot++; const list=document.elementsFromPoint(X,Y); for(const q of list){ if(q===e||e.contains(q)||q.contains(e))break; const c=getComputedStyle(q); const solid=q.tagName==='IMG'||q.tagName==='CANVAS'||(c.backgroundImage!=='none')||(!/rgba\(.*, 0(\.[0-4]\d*)?\)|transparent/.test(c.backgroundColor)); if(solid&&+c.opacity>.5){hid++;const nm=(typeof q.className==='string'?q.className:q.tagName).slice(0,24)||q.tagName;by[nm]=(by[nm]||0)+1;break;}}}
      const ix=r.left+x*k,iy=r.top+y*kh,iw=w*k,ih=h*kh; const g=[(L-ix)/iw,(T-iy)/ih,(R-ix)/iw,(B-iy)/ih].map(v=>+v.toFixed(3)); const bad=[]; if(ar>1.06||ar<.94)bad.push('ゆがみ'+ar.toFixed(2)); if(cutT>.05)bad.push('上切れ'+cutT.toFixed(2)); if(cutB>.03)bad.push('下切れ'+cutB.toFixed(2)); if(cutL>.25||cutR>.25)bad.push('横切れ'+Math.max(cutL,cutR).toFixed(2)); if(tot&&hid/tot>.25)bad.push('隠れ'+(hid/tot).toFixed(2)+JSON.stringify(by)); if(fh>H*.62)bad.push('大'+(fh/H).toFixed(2)); if(fh<18)bad.push('小'+fh.toFixed(0));
      if(fh>60){let mk=false,bd=false;for(let p=e,i=0;p&&i<4;p=p.parentElement,i++){const c=getComputedStyle(p);if((c.webkitMaskImage||c.maskImage||'none')!=='none')mk=true;if(i<2&&(parseFloat(c.borderLeftWidth)>0||parseFloat(c.borderBottomWidth)>0||c.clipPath!=='none'))bd=true;}
        if(!mk&&!bd){const s=[];if(ix>L-1&&ix>3)s.push('左');if(ix+iw<R+1&&ix+iw<W-3)s.push('右');if(iy+ih<B+1&&iy+ih<H-3)s.push('下');if(s.length)bad.push('ふち'+s.join(''));}}
      let path=''; for(let p=e,i=0;p&&i<3;p=p.parentElement,i++)path=(typeof p.className==='string'&&p.className?'.'+p.className.trim().split(/\s+/).slice(0,2).join('.'):p.tagName)+' '+path;
      out.push({path:path.trim(),who:H0.k,img:m[0],fh:Math.round(fh),g,ar:+ar.toFixed(2),bad,r:[fx0,fy0,fx1,fy1].map(Math.round)});
    }}finally{st.remove();}
    return out;
  };
  window.__lookHead=(url)=>{const m=decodeURIComponent(url).match(/([a-z_0-9]+)\/(portrait_[a-z0-9_]+?)(-[A-Za-z0-9_]+)?\.webp/); let k=m&&m[1]; if(!k||!HEADS[k]){const q=decodeURIComponent(url).split('/').slice(-2,-1)[0]; k=HEADS[q]?q:null;} const h=k?HEADS[k]:{t:.03,c:.59,l:.25,r:.75}; return {...h,k:k||'?'};};
};
const jac=(a,b)=>{let i=0;for(const x of a)if(b.has(x))i++;return i/(a.size+b.size-i||1);};
async function watch(page){
  if(page.__look)return;page.__look=true; let busy=false,last=null;
  const tick=async()=>{ if(busy||page.isClosed())return;busy=true; try{
    const s=await page.evaluate(()=>window.__lookSig?.()); if(!s)return;
    const S=new Set(s.set); const key=`${s.top}|${s.match||''}|${s.mp||''}`; const th=+(process.env.LOOK_TH||.8);
    if(S.size>2&&!seen.some(x=>x.key.split('|')[0]===s.top&&(x.key===key||s.top!=='match')&&jac(S,x.S)>=th)){
      seen.push({key,S}); const nm=`${String(++n).padStart(3,'0')}_d${s.day??0}_${s.phase||'x'}_${s.match||s.room||''}_${s.mp||''}_${s.top}`.replace(/[^\w-]/g,'').slice(0,70);
      await page.waitForTimeout(+(process.env.LOOK_WAIT||350)); await page.screenshot({path:`${OUT}/${nm}.jpg`,type:'jpeg',quality:80,timeout:8000});
      last=nm; }
    const fs_=await page.evaluate(()=>window.__lookFaces()); for(const f of fs_){ if(!f.bad.length){const kk='ok|'+f.path;if(!seenFace.has(kk)){seenFace.add(kk);fs.appendFileSync(OUT+'/faces.jsonl',JSON.stringify({ok:1,shot:last,...f})+'\n');}continue;} const kk=f.path+'|'+f.bad.map(b=>b.replace(/[\d.]+.*/,'')).join(); if(seenFace.has(kk))continue; seenFace.add(kk); const p=`${OUT}/F_${String(++n).padStart(3,'0')}.jpg`; await page.screenshot({path:p,type:'jpeg',quality:80,timeout:8000}); fs.appendFileSync(OUT+'/faces.jsonl',JSON.stringify({shot:path.basename(p),...f})+'\n'); }
  }catch(e){ if(process.env.LOOK_DEBUG)console.log('look',String(e).slice(0,200)); }finally{busy=false;} };
  const iv=setInterval(tick,+(process.env.LOOK_EVERY||300)); page.on('close',()=>clearInterval(iv)); iv.unref?.();
}
const orig=pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch=async(...a)=>{const b=await orig(...a);const nc=b.newContext.bind(b);
  b.newContext=async(o={},...x)=>{const c=await nc({...o,deviceScaleFactor:+(process.env.LOOK_DPR||1)},...x);await iosFonts(c);await c.addInitScript(INIT,HEADS);if(process.env.LOOK_CAST)await c.addInitScript(x=>{try{localStorage.setItem('fc_dev_cast',x)}catch{}},process.env.LOOK_CAST);const np=c.newPage.bind(c);c.newPage=async()=>{const p=await np();if(process.env.LOOK_PORT){const g=p.goto.bind(p);p.goto=(u,...r)=>g(String(u).replace(':4173',':'+process.env.LOOK_PORT),...r);}watch(p);return p;};return c;};
  b.newPage=async(o)=>(await b.newContext(o)).newPage(); return b;};
module.exports={INIT,HEADS};
