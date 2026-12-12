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
 function set(id,user,value){try{root.sessionStorage.setItem(key(id,user),value?'1':'0');return true}catch{return false}}
 function supportedMedia(match){return match?.game_variant==='x01'&&[170,301,501,1001,2001].includes(Number(match.game))||['cricket','half_it','sixty_one','jdc','pentathlon'].includes(match?.game_variant)}
 function setMode(id,user,mode){
   if(!['manual','seer','digital'].includes(mode))return false;
   try{root.sessionStorage.setItem('dartarena-seer-match-mode:'+id+':'+user,mode);return set(id,user,mode==='digital')}catch{return false}
 }
 function mode(match,user){try{const v=root.sessionStorage.getItem('dartarena-seer-match-mode:'+match.id+':'+user);return ['manual','seer','digital'].includes(v)?v:null}catch{return null}}
 function choice(match,user){try{const stored=root.sessionStorage.getItem(key(match.id,user));return stored==='1'?true:stored==='0'?false:null}catch{return null}}
 function requested(match,user){return !!user&&supportedMedia(match)&&choice(match,user)===true}
 async function resolve(match,user,db){
   if(!user||!supportedMedia(match))return false;
   const saved=choice(match,user);if(saved!==null)return saved;
   const A=root.DartArenaSeerAccount;if(!A)return false;
   const {data:{session}}=await db.auth.getSession();
   if(A.preferredMode(session?.user?.user_metadata)!=='digital')return false;
   const a=await (A.loadPlayer||A.load)();if(a?.userId!==user||!a.board||a.mediaMode!=='digital')throw Error('Digital SEER source not authorized');
   set(match.id,user,true);return true;
 }
 let active=null,latest=[],status='waiting',inherited=null;
 function releaseInherited(){const old=inherited;inherited=null;if(!old)return;old.video.forEach(t=>t.stop());for(const s of old.sessions){s?.stop?.();s?.sourceTrack?.stop?.()}}
 function update(hits){if(!Array.isArray(hits))return;status='connected';latest=Array.from({length:3},(_,i)=>parse(hits[i])?.hit||'');active?.draw()}
 function connection(connected){status=connected?'connected':'waiting';active?.draw()}
 function normalizeSnapshot(value){
   if(!value||typeof value!=='object'||value.version!==1||!Number.isSafeInteger(value.epoch)||value.epoch<=0||!Number.isSafeInteger(value.seq)||value.seq<0||typeof value.visible!=='boolean'||typeof value.connected!=='boolean'||!Array.isArray(value.hits)||value.hits.length!==3)return null;
   if(value.hits.some(h=>typeof h!=='string'||h!==''&&!parse(h)))return null;
   return {version:1,epoch:value.epoch,seq:value.seq,visible:value.visible,connected:value.connected,hits:value.hits.map(h=>parse(h)?.hit||'')};
 }
 function newer(next,previous){return !previous||next.epoch>previous.epoch||next.epoch===previous.epoch&&next.seq>=previous.seq}
 function ordinary(match){return match?.game_variant==='x01'&&Number(match.game)===501&&!match.game_config?.chicago}
 function makeRenderer(width=1280){
   const canvas=root.document.createElement('canvas');canvas.width=width;canvas.height=width*9/16;
   const c=canvas.getContext('2d');if(!c)throw Error('Digital board unavailable');
   const board=new root.Image(),x=70,y=24,size=672,cx=x+size*.496,cy=y+size*.493,R=size*.362;
   const cleaned=root.document.createElement('canvas');const bc=cleaned.getContext('2d',{willReadFrequently:true});
   let ready=false,failed=false,ended=false,view={hits:['','',''],connected:false};
   const en=()=>root.DartArenaI18n?.getLanguage?.()==='en';
   function txt(v,x,y,font,color='#eaf1f1',align='left'){c.font=font;c.fillStyle=color;c.textAlign=align;c.fillText(v,x,y)}
   function draw(next){
     if(ended)return;if(next)view=next;
     const hits=view.hits,scale=canvas.width/1280;c.setTransform(scale,0,0,scale,0,0);c.imageSmoothingQuality='high';
     c.fillStyle='#071012';c.fillRect(0,0,1280,720);
     if(ready)c.drawImage(cleaned,x,y,size,size);
     else txt(failed?(en()?'Board unavailable':'Skive ikke tilgjengelig'):(en()?'Loading board…':'Laster skive…'),cx,cy,'32px Arial','#9aabad','center');
     if(ready)hits.forEach((hit,i)=>{
       const same=hits.filter(h=>h===hit).length,prior=hits.slice(0,i).filter(h=>h===hit).length,p=marker(hit,prior,same);if(!p)return;
       const px=cx+p.u*R,py=cy+p.v*R;
       c.beginPath();c.arc(px,py,10,0,Math.PI*2);c.fillStyle='#00e5e9';c.fill();c.lineWidth=2;c.strokeStyle='#eaf1f1';c.stroke();txt(String(i+1),px,py+4,'bold 12px Arial','#071012','center');
     });
     c.beginPath();c.arc(795,81,6,0,Math.PI*2);c.fillStyle=view.connected?'#39d98a':'#94a3ad';c.fill();
     txt(view.connected?'SEER · LIVE':(en()?'Waiting for SEER':'Venter på SEER'),811,88,'bold 22px Arial',view.connected?'#a6e8c5':'#a3b6bd');
     hits.forEach((hit,i)=>{
       const y=130+i*108;c.fillStyle='#14242a';c.fillRect(780,y,420,90);c.fillStyle='#21454c';c.fillRect(780,y,3,90);
       txt(String(i+1),805,y+53,'bold 24px Arial','#81989f');
       txt(hit==='D25'?'BULL':hit==='S25'?'25':hit==='MISS'?(en()?'MISS':'BOM'):hit||'–',990,y+60,'bold 48px Arial','#eaf1f1','center');
     });
     txt(en()?'VISIT TOTAL':'RUNDETOTAL',780,502,'bold 21px Arial','#a3b6bd');
     txt(String(hits.reduce((n,h)=>n+(parse(h)?.points||0),0)),780,597,'bold 90px Arial','#00e5e9');
   }
   board.onload=()=>{
     if(ended||!bc)return;
     try{
       const factor=Math.min(1,2048/Math.max(board.naturalWidth,board.naturalHeight));
       cleaned.width=Math.max(1,Math.round(board.naturalWidth*factor));cleaned.height=Math.max(1,Math.round(board.naturalHeight*factor));
       bc.imageSmoothingQuality='high';bc.drawImage(board,0,0,cleaned.width,cleaned.height);
       const pixels=bc.getImageData(0,0,cleaned.width,cleaned.height);darkenOutside(pixels.data,cleaned.width,cleaned.height);bc.putImageData(pixels,0,0);
       ready=true;
     }catch{failed=true}draw();
   };
   board.onerror=()=>{failed=true;draw()};board.src='./assets/dartarena-heatmap-board.png?v=20261023-heatmap3';
   draw();
   return {canvas,draw,stop(){ended=true;canvas.remove?.()}};
 }
 function mount(video,renderer){
   if(!video?.parentElement)return false;
   const canvas=renderer.canvas;canvas.className='seer-digital-direct';canvas.setAttribute('aria-hidden','true');
   canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#071012;pointer-events:none;z-index:1;display:none';
   video.insertAdjacentElement('afterend',canvas);return true;
 }
 function remoteView(video){
   let renderer=null,previous=null,timer=null,originalVisibility=null;
   function hide(){
     renderer?.stop();renderer=null;root.clearTimeout(timer);timer=null;
     if(video?.style&&originalVisibility!==null){video.style.visibility=originalVisibility;originalVisibility=null}
   }
   function show(){
     if(!renderer){renderer=makeRenderer(1920);if(!mount(video,renderer)){hide();return false}}
     if(originalVisibility===null){originalVisibility=video.style.visibility;video.style.visibility='hidden'}
     renderer.canvas.style.display='block';return true;
   }
   return {accept(raw){
     const next=normalizeSnapshot(raw);if(!next||!newer(next,previous))return false;
     if(previous&&next.epoch===previous.epoch&&next.seq===previous.seq&&JSON.stringify(next)!==JSON.stringify(previous))return false;
     previous=next;root.clearTimeout(timer);
     if(!next.visible){hide();return true}
     if(!show())return false;
     renderer.draw(next);
     // Do not reveal compressed synthetic video if the display heartbeat stalls.
     timer=root.setTimeout(()=>renderer?.draw({...next,connected:false,hits:['','','']}),15000);return true;
   },stop:hide};
 }
 // Shared microphone-only capture. No permission request for a physical camera.
 async function capture(mediaDevices=root.navigator?.mediaDevices,audioConstraints={echoCancellation:true,noiseSuppression:true,autoGainControl:true}){
   if(!mediaDevices?.getUserMedia)throw Error('Microphone unavailable');
   const raw=await mediaDevices.getUserMedia({video:false,audio:audioConstraints});
   try{
     const audio=raw.getAudioTracks().filter(t=>t.readyState==='live');
     if(!audio.length)throw Error('Microphone unavailable');
     return create(audio);
   }catch(error){raw.getTracks().forEach(t=>t.stop());throw error}
 }
 // Renderer state stays independent of the score engine and media transport.
 // The host supplies its already-authorized match channel and opponent identity.
 function bridge({matchId,other,video,send}){
   const receiver=remoteView(video);let session=null,closed=false;
   const publish=view=>{if(!closed&&view)send('seer-digital-view',{matchId,view})};
   return {
     attach(source,localVideo){if(closed)return;session=source;source.mount(localVideo,publish)},
     heartbeat(){if(!closed&&session)publish(session.snapshot())},
     accept(payload){if(closed||payload?.matchId!==matchId||payload?.from!==other)return false;return receiver.accept(payload.view)},
     stop(){closed=true;receiver.stop();session=null}
   };
 }
 // Only a verified digital choice may enter microphone-only capture.
 // Returning null means the caller should retain its ordinary camera path.
 let pendingCapture=null;
 async function captureMatch(match,user,db,mediaDevices=root.navigator?.mediaDevices,audioConstraints){
   if(!await resolve(match,user,db))return null;
   const A=root.DartArenaSeerAccount;const a=await (A?.loadPlayer||A?.load)?.();
   if(a?.userId!==user||!a.board)throw Error('Digital SEER source not authorized');
   if(active?.stream?.active&&active.stream.getVideoTracks().some(t=>t.readyState==='live'))return active;
   if(!pendingCapture)pendingCapture=capture(mediaDevices,audioConstraints).finally(()=>{pendingCapture=null});
   return pendingCapture;
 }
 function isDigitalStream(stream){return !!stream&&active?.stream===stream}
 function preview(frame){if(active&&frame&&Array.isArray(frame.hits))update(frame.hits)}
 let lastEpoch=0;
 function create(audio,oldVideo=[],sessions=[]){
   if(active)active.stop();latest=['','',''];status='waiting';
   const renderer=makeRenderer(),canvas=renderer.canvas;
   if(typeof canvas.captureStream!=='function'){renderer.stop();throw Error('Digital board video unavailable')}
   const video=canvas.captureStream(5),track=video.getVideoTracks()[0];if(!track){renderer.stop();throw Error('Digital video track unavailable')}
   const media=new root.MediaStream([track,...audio]);inherited={video:oldVideo,sessions};
   let ended=false,timer,direct=null,notify=null,signature='',seq=0;
   const epoch=lastEpoch=Math.max(Date.now(),lastEpoch+1);
   function snapshot(){return {version:1,epoch,seq,visible:!ended&&track.enabled&&track.readyState==='live',connected:status==='connected',hits:[...latest]}}
   function draw(){
     if(ended)return;
     const next=snapshot();renderer.draw(next);
     const sig=JSON.stringify([next.visible,next.connected,next.hits]);
     if(sig!==signature){signature=sig;seq++;const state=snapshot();direct?.draw(state);if(direct)direct.canvas.style.display=state.visible?'block':'none';notify?.(state)}
   }
   const handle={stream:media,draw,snapshot,mount(video,onChange){
     if(ended)return;direct?.stop();direct=makeRenderer(1920);if(!mount(video,direct)){direct.stop();direct=null}
     notify=onChange;signature='';draw();
   },stop(){
     if(ended)return;ended=true;seq++;notify?.(snapshot());notify=null;root.clearInterval(timer);track.stop();renderer.stop();direct?.stop();releaseInherited();if(active===handle)active=null
   }};
   active=handle;draw();timer=root.setInterval(()=>{if(track.readyState==='ended')handle.stop();else{if(inherited?.video.length&&!root.DartArenaChallengeRoomState?.stream?.())releaseInherited();draw()}},200);return handle;
 }
 const api={parse,marker,darkenOutside,normalizeSnapshot,newer,ordinary,supportedMedia,choice,resolve,set,setMode,mode,requested,create,capture,captureMatch,isDigitalStream,bridge,remoteView,preview,update,connection,releaseInherited};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerDigital=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
