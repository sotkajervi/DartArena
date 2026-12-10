// Pure request validation and signing for the restricted wrong-score pilot.
// Vendor contract: Autoscoring Integration Guide, Step 3 (Score feedback).
const slots=['1','2','3'];
const validPoints=new Set([0,25,50,...Array.from({length:20},(_,i)=>i+1).flatMap(n=>[n,n*2,n*3])]);
const validScore=x=>x===null||validPoints.has(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export function buildEvent(input,{boardId,userId,now}){
 if(!object(input)||!Number.isSafeInteger(input.report_id)||input.report_id<=0||input.board_id!==boardId)throw Error('invalid_report');
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(boardId))throw Error('invalid_board');
 if(!object(input.payload))throw Error('invalid_payload');
 const {scores,manualScores}=input.payload;
 if(!object(scores)||!object(manualScores)||Object.keys(scores).length!==3||Object.keys(manualScores).length!==3)throw Error('invalid_scores');
 const payload={scores:{},manualScores:{}};
 let changed=0;
 for(const i of slots){
   if(!Object.hasOwn(scores,i)||!Object.hasOwn(manualScores,i)||!validScore(scores[i])||!validScore(manualScores[i]))throw Error('invalid_score');
   payload.scores[i]=scores[i];payload.manualScores[i]=manualScores[i];
   const id=input.payload['dart'+i];
   if(id!==undefined){
     if(typeof id!=='string'||id.length>240||!id.startsWith(boardId+'_')||!/^[A-Za-z0-9_-]+$/.test(id))throw Error('invalid_capture');
     payload['dart'+i]=id;
   }
   if(scores[i]!==manualScores[i]){
     // Conservative pilot: only explicit corrections to resolved captured darts.
     if(!id||scores[i]===null||manualScores[i]===null)throw Error('missing_capture');
     changed++;
   }
 }
 if(!changed)throw Error('no_correction');
 return {type:'throw.feedback',version:1,data:{report_id:input.report_id,external_user_id:userId,board_id:boardId,reported_at:new Date(now).toISOString(),payload}};
}
export async function signEvent(event,keyId,secret,{eventId,timestamp,cryptoImpl=globalThis.crypto}){
 const body=JSON.stringify(event),enc=new TextEncoder();
 const key=await cryptoImpl.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signed=await cryptoImpl.subtle.sign('HMAC',key,enc.encode(timestamp+'.'+eventId+'.'+body));
 const signature=Array.from(new Uint8Array(signed),b=>b.toString(16).padStart(2,'0')).join('');
 return {body,headers:{'Content-Type':'application/json','X-Autoscore-Key-Id':keyId,'X-Autoscore-Event-Id':eventId,'X-Autoscore-Timestamp':timestamp,'X-Autoscore-Signature':signature}};
}
