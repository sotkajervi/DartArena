/* Keep waiting-room transport alive until both match clients have new media.
   Keep the readiness channel alive briefly after local success so a missed
   reciprocal broadcast does not strand the other client. */
(()=>{
  'use strict';
  if(window.DartArenaHandoffBarrier)return;
  const valid=id=>/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id||'');
  async function wait({client,matchId,me,opponent,timeout=12000}={}){
    if(!client||!valid(matchId)||!valid(me)||!valid(opponent)||me===opponent)
      throw new Error('Invalid handoff synchronization participants');
    const channel=client.channel('match-handoff-ready-'+matchId);
    const trace=(label,detail={})=>window.DartArenaMediaTrace?.mark(label,{matchId:matchId.slice(0,8),...detail});
    let interval=null,deadline=null,linger=null,settled=false,closed=false,subscribed=false,sending=null;
    let peerSeen=false,attempts=0,sendFailures=0;
    let resolveDone,rejectDone;
    const done=new Promise((resolve,reject)=>{resolveDone=resolve;rejectDone=reject});
    function cleanup(){
      if(closed)return;
      closed=true;clearInterval(interval);clearTimeout(deadline);clearTimeout(linger);
      try{client.removeChannel(channel).catch?.(()=>{})}catch{}
    }
    function finish(error){
      if(settled)return;
      settled=true;clearTimeout(deadline);
      if(error){
        trace('HANDOFF_BARRIER_FAILED',{reason:error.message,peerSeen,attempts,sendFailures});
        cleanup();rejectDone(error);return;
      }
      trace('HANDOFF_BOTH_CLIENTS_READY',{attempts,sendFailures});
      // Resolve now, but continue responding for a bounded grace period.
      linger=setTimeout(cleanup,4000);
      resolveDone(true);
    }
    function send(){
      if(!subscribed||closed)return Promise.resolve(false);
      if(sending)return sending;
      attempts++;
      sending=Promise.resolve().then(()=>channel.send({type:'broadcast',event:'ready',payload:{matchId,from:me}}))
        .then(result=>{if(result==='ok')return true;sendFailures++;return false})
        .catch(()=>{sendFailures++;return false})
        .finally(()=>{sending=null});
      return sending;
    }
    async function tick(){
      const ok=await send();
      if(ok&&peerSeen&&!settled&&!closed)finish();
    }
    deadline=setTimeout(()=>finish(new Error('Both-player SFU readiness timeout')),timeout);
    channel.on('broadcast',{event:'ready'},({payload})=>{
      if(payload?.matchId!==matchId||payload?.from!==opponent||closed)return;
      if(!peerSeen){peerSeen=true;trace('HANDOFF_PEER_READY_RECEIVED')}
      void tick();
    }).subscribe(status=>{
      if(closed)return;
      if(status==='SUBSCRIBED'){
        if(subscribed)return;
        subscribed=true;trace('HANDOFF_LOCAL_SFU_READY');
        interval=setInterval(()=>void tick(),400);
        void tick();
      }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
        if(settled)cleanup();
        else finish(new Error('Handoff synchronization channel: '+status));
      }
    });
    return done;
  }
  window.DartArenaHandoffBarrier=Object.freeze({wait});
})();
