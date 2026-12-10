import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { buildEvent, signEvent } from "./feedback.mjs";

const headers={
 "Content-Type":"application/json; charset=utf-8",
 "Cache-Control":"no-store",
 "Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
 "Access-Control-Allow-Methods":"POST, OPTIONS"
};
const reply=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{status,headers});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{status:"method_not_allowed"});
 const auth=req.headers.get("Authorization");
 if(!auth?.startsWith("Bearer "))return reply(401,{status:"unauthorized"});
 try{
   const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
   const {data,error}=await db.auth.getUser(auth.slice(7));
   if(error||!data.user)return reply(401,{status:"unauthorized"});
   const owner=await db.rpc("is_owner");
   if(owner.error||owner.data!==true)return reply(403,{status:"owner_required"});
   // Explicit server-side single-board restriction. Never trust user_metadata.
   const boardId=Deno.env.get("SEER_FEEDBACK_BOARD_ID");
   const keyId=Deno.env.get("SEER_FEEDBACK_KEY_ID");
   const secret=Deno.env.get("SEER_FEEDBACK_SECRET");
   if(!boardId||!keyId||!secret||secret.length<32)return reply(503,{status:"not_configured"});
   const limit=8192;
   if(Number(req.headers.get("Content-Length")||0)>limit)return reply(413,{status:"too_large"});
   const reader=req.body?.getReader();if(!reader)return reply(400,{status:"invalid_report"});
   const decoder=new TextDecoder();let raw="",size=0;
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();return reply(413,{status:"too_large"})}raw+=decoder.decode(value,{stream:true})}
   raw+=decoder.decode();
   let event;
   try{event=buildEvent(JSON.parse(raw),{boardId,userId:data.user.id,now:Date.now()})}catch{return reply(422,{status:"invalid_report"})}
   const signed=await signEvent(event,keyId,secret,{eventId:crypto.randomUUID(),timestamp:String(Math.floor(Date.now()/1000))});
   const upstream=await fetch("https://autoscoring.dartsorakel.com/v1/webhooks",{method:"POST",...signed,redirect:"error",signal:AbortSignal.timeout(10000)});
   if(upstream.status===200){
     const result=await upstream.json();
     if(result?.type==="throw.feedback"&&["accepted","ignored"].includes(result.status))return reply(200,{status:result.status});
   }
   // Do not forward provider response bodies or credentials.
   if(upstream.status===401)return reply(200,{status:"provider_auth_failed"});
   if(upstream.status===422)return reply(200,{status:"provider_invalid_report"});
   return reply(200,{status:"retry_later"});
 }catch{return reply(200,{status:"retry_later"})}
});
