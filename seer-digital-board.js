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
 function update(hits){if(!Array.isArray(hits))return;status='connected';latest=Array.from({length:3},(_,i)=>parse(hits[i])?.hit||'');active?.draw()}
 function connection(connected){status=connected?'connected':'waiting';active?.draw()}
 function create(audio,oldVideo=[],sessions=[]){
   if(active)active.stop();latest=[];status='waiting';
   const canvas=root.document.createElement('canvas');canvas.width=1280;canvas.height=720;const c=canvas.getContext('2d');
   if(!c||typeof canvas.captureStream!=='function')throw Error('Digital board video unavailable');
   const board=new root.Image(),x=70,y=24,size=672,cx=x+size*.496,cy=y+size*.493,R=size*.362;
   const cleaned=root.document.createElement('canvas');cleaned.width=cleaned.height=size;
   const bc=cleaned.getContext('2d',{willReadFrequently:true});
   let ready=false,ended=false,track,timer;
   const en=()=>root.DartArenaI18n?.getLanguage?.()==='en';
   function txt(v,x,y,font,color='#eaf1f1',align='left'){c.font=font;c.fillStyle=color;c.textAlign=align;c.fillText(v,x,y)}
   function draw(){
     if(ended)return;c.fillStyle='#071012';c.fillRect(0,0,1280,720);
     if(ready)c.drawImage(cleaned,x,y,size,size);
     else{c.fillStyle='#17262b';c.fillRect(x,y,size,size);txt(en()?'Loading board…':'Laster skive…',cx,cy,'32px Arial','#9aabad','center')}
     if(ready)latest.forEach((hit,i)=>{
       const same=latest.filter(h=>h===hit).length,prior=latest.slice(0,i).filter(h=>h===hit).length,p=marker(hit,prior,same);if(!p)return;
       const px=cx+p.u*R,py=cy+p.v*R;
       c.beginPath();c.arc(px,py,13,0,Math.PI*2);c.fillStyle='#00e5e9';c.fill();c.lineWidth=3;c.strokeStyle='#fff';c.stroke();txt(String(i+1),px,py+5,'bold 15px Arial','#071012','center');
     });
     txt('SEER · DIGITAL',790,78,'bold 34px Arial','#00d8e3');
     txt(status==='connected'?(en()?'Live scoring':'Live scoring'):(en()?'Waiting for SEER':'Venter på SEER'),790,115,'25px Arial','#a3b6bd');
     latest.concat(['','','']).slice(0,3).forEach((hit,i)=>{
       const y=160+i*115;c.fillStyle='#142830';c.fillRect(790,y,420,92);c.strokeStyle='#2a5860';c.lineWidth=2;c.strokeRect(790,y,420,92);
       txt((en()?'DART ':'PIL ')+(i+1),810,y+30,'21px Arial','#a3b6bd');txt(hit==='MISS'?(en()?'MISS':'BOM'):hit||'–',910,y+65,'bold 43px Arial','#00e5e9');txt(hit?String(parse(hit).points):'–',1184,y+65,'bold 31px Arial','#eaf1f1','right');
     });
     txt(en()?'VISIT TOTAL':'RUNDETOTAL',790,550,'24px Arial','#a3b6bd');
     txt(String(latest.reduce((n,h)=>n+(parse(h)?.points||0),0)),790,620,'bold 64px Arial','#00e5e9');
   }
   board.onload=()=>{
     if(ended||!bc)return;
     bc.imageSmoothingQuality='high';bc.drawImage(board,0,0,size,size);
     const pixels=bc.getImageData(0,0,size,size);darkenOutside(pixels.data,size,size);bc.putImageData(pixels,0,0);
     ready=true;draw();
   };
   board.onerror=()=>{if(!ended){c.fillStyle='#071012';c.fillRect(x,y,size,size);txt(en()?'Board unavailable':'Skive ikke tilgjengelig',cx,cy,'32px Arial','#9aabad','center')}};board.src='./assets/dartarena-heatmap-board.png?v=20261023-heatmap3';
   draw();const video=canvas.captureStream(5);track=video.getVideoTracks()[0];if(!track)throw Error('Digital video track unavailable');
   const media=new root.MediaStream([track,...audio]);inherited={video:oldVideo,sessions};
   const handle={stream:media,draw,stop(){if(ended)return;ended=true;root.clearInterval(timer);track.stop();releaseInherited();if(active===handle)active=null}};
   active=handle;timer=root.setInterval(()=>{if(track.readyState==='ended')handle.stop();else{if(inherited?.video.length&&!root.DartArenaChallengeRoomState?.stream?.())releaseInherited();draw()}},200);return handle;
 }
 const api={parse,marker,darkenOutside,set,requested,create,update,connection,releaseInherited};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerDigital=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
