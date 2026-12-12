/* Owner pilot: a synthetic video source, not a scoring engine. */
(function(root){
 'use strict';
 const order=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
 const key=(id,user)=>'dartarena-seer-digital:'+id+':'+user;
 const parse=hit=>{if(hit==='MISS'||hit==='BOM')return {hit:'MISS',points:0};const m=/^([SDT])([1-9]|1[0-9]|20|25)$/.exec(hit||'');if(!m||m[2]==='25'&&m[1]==='T')return null;return {hit,field:m[1],number:Number(m[2]),points:Number(m[2])*({S:1,D:2,T:3}[m[1]])}};
 function marker(hit,index=0,count=1){
   const d=parse(hit);if(!d||d.hit==='MISS')return null;
   if(d.number===25){const a=index*2*Math.PI/3,r=d.field==='D'?.018:.068;return {u:Math.sin(a)*r,v:-Math.cos(a)*r}}
   const angle=order.indexOf(d.number)*Math.PI/10+(index-(count-1)/2)*.045;
   const radius={S:.80,D:.976,T:.606}[d.field];return {u:Math.sin(angle)*radius,v:-Math.cos(angle)*radius};
 }
 // Remove only light neutral pixels connected to the image perimeter.
 // Preserve the sisal, numbers and wires inside the board.
 function darkenOutside(data,w,h){
   const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);let head=0,tail=0;
   function visit(i){
     if(seen[i])return;seen[i]=1;
     const k=i*4,r=data[k],g=data[k+1],b=data[k+2];
     if(data[k+3]!==0&&(Math.min(r,g,b)<155||Math.max(r,g,b)-Math.min(r,g,b)>35))return;
     queue[tail++]=i;
   }
   for(let x=0;x<w;x++){visit(x);visit((h-1)*w+x)}
   for(let y=0;y<h;y++){visit(y*w);visit(y*w+w-1)}
   while(head<tail){
     const i=queue[head++],k=i*4,x=i%w,y=Math.floor(i/w);
     data[k]=7;data[k+1]=16;data[k+2]=18;data[k+3]=255;
     if(x>0)visit(i-1);if(x<w-1)visit(i+1);
     if(y>0)visit(i-w);if(y<h-1)visit(i+w);
   }
 }
 function set(id,user,value){try{if(value)root.sessionStorage.setItem(key(id,user),'1');else root.sessionStorage.removeItem(key(id,user));return true}catch{return false}}
 function requested(match,user){try{return !!user&&match?.game_variant==='x01'&&Number(match.game)===501&&!match.game_config?.chicago&&root.sessionStorage.getItem(key(match.id,user))==='1'}catch{return false}}
 let active=null,latest=[],status='waiting',inherited=null;
 function releaseInherited(){const old=inherited;inherited=null;if(!old)return;old.video.forEach(t=>t.stop());for(const s of old.sessions){s?.stop?.();s?.sourceTrack?.stop?.()}}
 function normalizeFrame(frame){
   if(!frame||typeof frame!=='object'||typeof frame.enabled!=='boolean')return null;
   if(!frame.enabled)return {enabled:false};
   if(!Array.isArray(frame.hits)||frame.hits.length!==3||typeof frame.connected!=='boolean'||frame.hits.some(h=>typeof h!=='string'||h!==''&&!parse(h)))return null;
   return {enabled:true,connected:frame.connected,hits:frame.hits.map(h=>parse(h)?.hit||'')};
 }
 function update(hits){if(!Array.isArray(hits))return;status='connected';latest=Array.from({length:3},(_,i)=>parse(hits[i])?.hit||'');active?.refresh()}
 function connection(connected){status=connected?'connected':'waiting';active?.refresh()}
 function surface(scale=1){
   const canvas=root.document.createElement('canvas');canvas.width=1280*scale;canvas.height=720*scale;
   const c=canvas.getContext('2d');if(!c)throw Error('Digital board canvas unavailable');
   c.scale(scale,scale);
   const board=new root.Image(),x=54,y=24,size=672,cx=x+size*.496,cy=y+size*.493,R=size*.362;
   const cleaned=root.document.createElement('canvas');cleaned.width=cleaned.height=Math.round(size*scale);
   const bc=cleaned.getContext('2d',{willReadFrequently:true});
   let ready=false,failed=false,ended=false,state={enabled:true,connected:false,hits:['','','']};
   const en=()=>root.DartArenaI18n?.getLanguage?.()==='en';
   function txt(v,x,y,font,color='#eaf1f1',align='left'){c.font=font;c.fillStyle=color;c.textAlign=align;c.fillText(v,x,y)}
   function draw(){
     if(ended)return;c.fillStyle='#071012';c.fillRect(0,0,1280,720);
     if(ready){c.imageSmoothingQuality='high';c.drawImage(cleaned,x,y,size,size)}
     else txt(failed?(en()?'Board unavailable':'Skive ikke tilgjengelig'):(en()?'Loading board…':'Laster skive…'),cx,cy,'26px Arial','#9aabad','center');
     if(ready)state.hits.forEach((hit,i)=>{
       const same=state.hits.filter(h=>h===hit).length,prior=state.hits.slice(0,i).filter(h=>h===hit).length,p=marker(hit,prior,same);if(!p)return;
       const px=cx+p.u*R,py=cy+p.v*R;
       c.beginPath();c.arc(px,py,10,0,Math.PI*2);c.fillStyle='#00dce5';c.fill();c.lineWidth=2;c.strokeStyle='#e9ffff';c.stroke();txt(String(i+1),px,py+4,'bold 12px Arial','#071012','center');
     });
     c.beginPath();c.arc(800,83,6,0,Math.PI*2);c.fillStyle=state.connected?'#5de2a1':'#82939a';c.fill();
     txt(state.connected?(en()?'SEER connected':'SEER tilkoblet'):(en()?'Waiting for SEER':'Venter på SEER'),817,90,'22px Arial','#a3b6bd');
     state.hits.forEach((hit,i)=>{
       const y=125+i*106;c.fillStyle='#102128';c.fillRect(785,y,425,88);
       c.fillStyle='#214047';c.fillRect(785,y+87,425,1);
       txt(String(i+1).padStart(2,'0'),807,y+52,'22px Arial','#839da3');
       txt(hit==='MISS'?(en()?'MISS':'BOM'):hit==='D25'?'BULL':hit==='S25'?'25':hit||'–',858,y+60,'bold 48px Arial','#00e5e9');
       txt(hit?String(parse(hit).points):'–',1187,y+57,'bold 32px Arial','#eaf1f1','right');
     });
     txt(en()?'VISIT TOTAL':'RUNDETOTAL',785,487,'22px Arial','#a3b6bd');
     txt(String(state.hits.reduce((n,h)=>n+(parse(h)?.points||0),0)),785,596,'bold 96px Arial','#00e5e9');
   }
   board.onload=()=>{if(ended||!bc)return;try{bc.imageSmoothingQuality='high';bc.drawImage(board,0,0,cleaned.width,cleaned.height);const pixels=bc.getImageData(0,0,cleaned.width,cleaned.height);darkenOutside(pixels.data,cleaned.width,cleaned.height);bc.putImageData(pixels,0,0);ready=true}catch{failed=true}draw()};
   board.onerror=()=>{failed=true;draw()};board.src='./assets/dartarena-heatmap-board.png?v=20261023-heatmap3';
   draw();
   return {canvas,draw(frame){if(frame?.enabled)state=frame;draw()},stop(){ended=true;canvas.remove()}};
 }
 function attach(canvas,video){
   if(!video?.parentElement)return false;
   canvas.className='seer-digital-direct';
   canvas.setAttribute('role','img');canvas.setAttribute('aria-label','SEER digital dartboard');
   canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#071012;pointer-events:none;';
   const parent=video.parentElement,label=parent.querySelector('.video-name');
   parent.insertBefore(canvas,label||null);return true;
 }
 function createReceiver(video,{timeout=12000}={}){
   let display=null,timer=null;
   function clear(){root.clearTimeout(timer);timer=null;display?.stop();display=null}
   return {receive(raw){const frame=normalizeFrame(raw);if(!frame)return false;if(!frame.enabled){clear();return true}
     if(!display){display=surface(1.5);if(!attach(display.canvas,video)){clear();return false}}
     display.draw(frame);root.clearTimeout(timer);timer=root.setTimeout(clear,timeout);return true},clear};
 }
 function snapshot(){return active?.snapshot()||{enabled:false}}
 function create(audio,oldVideo=[],sessions=[],onChange){
   if(active)active.stop();
   const display=surface(),canvas=display.canvas;
   if(typeof canvas.captureStream!=='function'){display.stop();throw Error('Digital board video unavailable')}
   const video=canvas.captureStream(5),track=video.getVideoTracks()[0];if(!track){display.stop();throw Error('Digital video track unavailable')}
   const media=new root.MediaStream([track,...audio]);inherited={video:oldVideo,sessions};
   let ended=false,timer,direct=null,signature='';
   function frame(){return {enabled:!ended&&track.readyState==='live'&&track.enabled,connected:status==='connected',hits:Array.from({length:3},(_,i)=>latest[i]||'')}}
   function refresh(force=false){
     if(ended)return;const f=frame(),key=JSON.stringify(f);
     display.draw({...f,enabled:true});
     if(direct){direct.canvas.hidden=!f.enabled;if(force||signature!==key)direct.draw(f)}
     if(signature!==key){signature=key;onChange?.()}
   }
   const handle={stream:media,snapshot:frame,refresh,attach(video){direct?.stop();direct=surface(1.5);if(!attach(direct.canvas,video)){direct.stop();direct=null;return false}refresh(true);return true},stop(){if(ended)return;ended=true;root.clearInterval(timer);track.stop();display.stop();direct?.stop();releaseInherited();if(active===handle){active=null;latest=[];status='waiting'}onChange?.()}};
   active=handle;refresh(true);timer=root.setInterval(()=>{if(track.readyState==='ended')handle.stop();else{if(inherited?.video.length&&!root.DartArenaChallengeRoomState?.stream?.())releaseInherited();refresh()}},200);return handle;
 }
 const api={parse,marker,darkenOutside,normalizeFrame,set,requested,create,createReceiver,snapshot,update,connection,releaseInherited};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerDigital=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
