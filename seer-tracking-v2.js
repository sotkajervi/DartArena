// Experimental owner-only tracking. Camera coordinates are comparable only within the same camera.
const SeerTrackingBase = typeof module !== 'undefined' && module.exports ? require('./seer-visit.js') : SeerVisit;
class SeerTrackingV2 {
  constructor({lockConsensus=false,stablePlurality=false}={}) { this.lockConsensus=lockConsensus; this.stablePlurality=stablePlurality; this.seen = new Set(); this.darts = new Map(); this.calibrationId = null; this.closed = false; this.awaitEmpty = false; this.lastEmpty = false; this.emptyStreak = 0; this.rearmAfter = 0; this.manualAfter = 0; this.startupEmptyAt = null; this.recoveryFrames=[]; this.removalCandidate=null; }
  // SEER uses -1 for a detected off-board dart, and 50 x 1 for inner bull.
  // Preserve V1 and all existing match engines: normalize only inside this tracker.
  static hit(o) {
    if(!Number.isFinite(o?.dx)||!Number.isFinite(o?.dy)||(!o.dx&&!o.dy)) return null;
    if(o.score===-1 && o.base_score===-1 && o.multiplier===1) return 'MISS';
    if(o.score===50 && o.base_score===50 && o.multiplier===1) return 'D25';
    return SeerTrackingBase.hit(o);
  }
  static distance(a,b) { return Math.hypot(a.dx-b.dx,a.dy-b.dy); }
  static match(anchors, observations) {
    let best = { count:-1, cost:Infinity, pairs:[] };
    function search(i,used,pairs,cost) {
      if(i===anchors.length) {
        if(pairs.length>best.count || (pairs.length===best.count && cost<best.cost)) best={count:pairs.length,cost,pairs:[...pairs]};
        return;
      }
      search(i+1,used,pairs,cost);
      for(let j=0;j<observations.length;j++) {
        if(used.has(j)) continue;
        const d=SeerTrackingV2.distance(anchors[i].point,observations[j]);
        if(d>10) continue;
        used.add(j); pairs.push([anchors[i].number,j]); search(i+1,used,pairs,cost+d); pairs.pop(); used.delete(j);
      }
    }
    search(0,new Set(),[],0); return best.pairs;
  }
  // Only independent cameras assigned to this same physical dart in the
  // current snapshot can establish a lock. Never combine historical votes.
  lockFromViews(d,hits) {
    if(!this.lockConsensus||d.lockedHit||d.calibrationError||d.corrected!==null)return;
    const counts=new Map();
    for(const h of hits)counts.set(h,(counts.get(h)||0)+1);
    const winner=[...counts].find(([,n])=>n>=3);
    if(winner){d.lockedHit=winner[0];d.hits=[winner[0]];}
  }
  // Resolve an ambiguous physical track only when the same independent pair
  // repeats a unique plurality in two consecutive anchored snapshots.
  // This is provisional, never a three-camera lock; a 2:2 tie stays unresolved.
  refineStablePlurality(d,views) {
    if(!this.stablePlurality||d.lockedHit||d.calibrationError||d.corrected!==null||d.hits.length===1)return;
    const groups=new Map();
    for(const [cam,hit] of views){if(!groups.has(hit))groups.set(hit,[]);groups.get(hit).push(cam)}
    const ranked=[...groups].sort((a,b)=>b[1].length-a[1].length);
    const winner=ranked[0],frame=this.seen.size,previous=d.plurality;
    if(views.length<3||!winner||winner[1].length<2||winner[1].length<=(ranked[1]?.[1].length||0)){d.plurality=null;return}
    d.plurality={hit:winner[0],cams:winner[1],frame};
    if(previous?.hit===winner[0]&&previous.frame===frame-1&&winner[1].filter(cam=>previous.cams.includes(cam)).length>=2)d.hits=[winner[0]];
  }
  // Require two consecutive all-camera empty frames and a quiet interval after removal.
  ready(at=Date.now()) { return this.emptyStreak>=2 && at>=this.rearmAfter; }
  remove(at=Date.now()) { this.recoveryFrames=[];this.removalCandidate=null;this.closePairCandidate=null;this.darts.clear(); this.closed=false; this.awaitEmpty=true; this.rearmAfter=at+1000; this.manualAfter=at+3000; }
  canManualRearm(at=Date.now()) { return this.awaitEmpty && !this.ready(at) && at>=this.manualAfter && !this.darts.size; }
  // Startup only: one complete four-camera empty snapshot, no other frames
  // in this connection, and a quiet interval after that snapshot.
  startupRearm(at=Date.now(),quietMs=1000) {
    if(!this.awaitEmpty||this.closed||this.darts.size||this.seen.size!==1||
       !this.lastEmpty||this.emptyStreak!==1||this.startupEmptyAt===null||
       at<this.rearmAfter||at<this.startupEmptyAt+quietMs)return false;
    this.awaitEmpty=false;
    return true;
  }
  manualRearm(at=Date.now()) {
    if(!this.canManualRearm(at)) return false;
    this.awaitEmpty=false;
    // Keep the deduplication set; never replay observations from the previous round.
    this.emptyStreak=0; this.lastEmpty=false; this.rearmAfter=0; this.manualAfter=0;
    return true;
  }
  confirm() { this.closed=true; }
  correct(number,hit,at=Date.now()) {
    if(this.awaitEmpty && !this.ready(at)) return false;
    if(!Number.isInteger(number)||number<1||number>3||!SeerTrackingBase.points.has(hit)) return false;
    this.awaitEmpty=false;
    if(!this.darts.has(number)) this.darts.set(number,{hits:[],corrected:null,anchors:new Map(),throwId:this.lastId});
    this.darts.get(number).corrected=hit; this.closed=true; return true;
  }
  // During removal, refine ONE already tracked unresolved dart only. Never
  // create a new physical slot, overwrite a lock, or associate different calibrations.
  recoverDuringRemoval(score) {
    const closePair=this.recoverClosePairRemoval(score);if(closePair)return closePair;
    const fail=()=>{this.removalCandidate=null;return null};
    if(!this.lockConsensus||!this.closed||this.awaitEmpty||this.darts.size!==3||
       !score?.throwId||score.calibrationError||!score.calibrationId||
       score.calibrationId!==this.calibrationId||!Array.isArray(score.observations))return fail();
    const known=[...this.darts].filter(([,d])=>d.lockedHit&&d.corrected===null&&!d.calibrationError);
    const missing=[...this.darts].filter(([,d])=>!d.lockedHit&&d.corrected===null&&!d.calibrationError&&d.hits.length>1);
    if(known.length!==2||missing.length!==1)return fail();
    const [number,dart]=missing[0],groups=new Map();
    for(const o of score.observations){
      if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3||!Number.isFinite(o.dx)||!Number.isFinite(o.dy))return fail();
      if(!groups.has(o.Cam))groups.set(o.Cam,[]);
      if(!o.dx&&!o.dy){if(o.score!==0)return fail();continue}
      const hit=SeerTrackingV2.hit(o);if(!hit||hit==='MISS')return fail();
      groups.get(o.Cam).push({...o,hit});
    }
    if(groups.size!==4||[...groups.values()].some(g=>g.length!==1))return fail();
    const current=new Map([...groups].map(([cam,g])=>[cam,g[0]]));
    const hit=current.get(0).hit;
    if([...current.values()].some(o=>o.hit!==hit)){
      return this.recoverThreeViewRemoval(score,known,number,dart,current);
    }
    if(!dart.hits.includes(hit))return fail();
    const dist=SeerTrackingV2.distance,far=(o,anchors)=>anchors.every(a=>dist(o,a)>10);
    // At least one camera must connect the remaining dart to its actual
    // unresolved track, rather than merely to another dart with the same score.
    const anchored=[...current].filter(([cam,o])=>dart.anchors.has(cam)&&dist(o,dart.anchors.get(cam))<=10&&known.every(([,d])=>d.anchors.has(cam)&&dist(o,d.anchors.get(cam))>10));
    if(!anchored.length)return fail();
    // In two independent cameras and two distinct earlier captures, require
    // three separated physical tips: both locked darts and this residual tip.
    const witnesses=new Map();
    for(const frame of this.recoveryFrames){
      if(frame.calibrationId!==score.calibrationId||frame.id===score.throwId)continue;
      for(const [cam,o] of current){
        const anchors=known.map(([,d])=>d.anchors.get(cam));
        if(anchors.some(a=>!a)||!far(o,anchors))continue;
        const list=frame.groups.get(cam)||[];
        const pairs=anchors.map((a,i)=>list.filter(q=>q.hit===known[i][1].lockedHit&&dist(a,q)<=10));
        if(!pairs[0].some(a=>pairs[1].some(b=>dist(a,b)>10&&list.some(q=>dist(q,o)<=10&&far(q,[a,b])))))continue;
        if(!witnesses.has(cam))witnesses.set(cam,new Set());
        witnesses.get(cam).add(frame.id);
      }
    }
    const supported=[...witnesses].filter(([,ids])=>ids.size>=2);
    if(supported.length<2)return fail();
    const prev=this.removalCandidate;
    this.removalCandidate={id:score.throwId,hit,number,current};
    if(!prev||prev.id===score.throwId||prev.hit!==hit||prev.number!==number||
       [...current].filter(([cam,o])=>prev.current.has(cam)&&dist(o,prev.current.get(cam))<=10).length!==4)return null;
    dart.lockedHit=hit;dart.hits=[hit];this.removalCandidate=null;
    return {dart:number,hit,throwId:score.throwId,evidenceCameras:supported.map(([cam])=>cam),mode:'anchored_removal'};
  }
  // One camera may disagree after calibration. Never add a physical slot
  // during removal: require an existing ambiguous track, two different locked
  // hits, and the same three independent views in two singleton captures.
  // A close pair may have the same hit, and one of the other tracks may
  // have only two agreeing views. Resolve the existing ambiguous slot only
  // when the original two tips were co-visible in three cameras and the
  // remaining tip is consistently closer to the ambiguous track in those
  // same cameras. Do not relax ordinary matching or create a new slot.
  recoverClosePairRemoval(score) {
    const fail=()=>{if(this.closePairCandidate)this.closePairCandidate=null;return null};
    if(!this.lockConsensus||!this.closed||this.awaitEmpty||this.darts.size!==3||
       !score?.throwId||score.calibrationError||!score.calibrationId||
       score.calibrationId!==this.calibrationId||!Array.isArray(score.observations))return fail();
    if([...this.darts.values()].some(d=>d.corrected!==null||d.calibrationError))return fail();
    const entries=[...this.darts],missing=entries.filter(([,d])=>!d.lockedHit&&d.hits.length>1);
    if(missing.length!==1)return fail();
    const [number,dart]=missing[0];
    const known=entries.filter(([n])=>n!==number);
    const selected=d=>d.lockedHit||(d.hits.length===1&&[...d.anchors.values()].filter(o=>o.hit===d.hits[0]).length>=2?d.hits[0]:null);
    const groups=new Map();
    for(const o of score.observations){
      if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3||!Number.isFinite(o.dx)||!Number.isFinite(o.dy))return fail();
      if(!groups.has(o.Cam))groups.set(o.Cam,[]);
      if(!o.dx&&!o.dy){if(o.score!==0)return fail();continue}
      const hit=SeerTrackingV2.hit(o);if(!hit||hit==='MISS')return fail();
      groups.get(o.Cam).push({...o,hit});
    }
    if(groups.size!==4||[...groups.values()].some(g=>g.length!==1))return fail();
    const current=new Map([...groups].map(([cam,g])=>[cam,g[0]])),votes=new Map();
    for(const o of current.values())votes.set(o.hit,(votes.get(o.hit)||0)+1);
    const hit=[...votes].find(([,n])=>n>=3)?.[0];
    if(!hit||!dart.hits.includes(hit))return fail();
    const same=known.filter(([,d])=>d.lockedHit===hit);
    if(same.length!==1)return fail();
    const [sameNumber,pair]=same[0],other=known.find(([n])=>n!==sameNumber)[1],otherHit=selected(other);
    if(!otherHit||otherHit===hit||otherHit==='MISS')return fail();
    const dist=SeerTrackingV2.distance;
    // Require the other dart to have been independently confirmed in at least
    // two earlier snapshots; a provisional two-view hit is otherwise unsafe.
    const otherFrames=this.recoveryFrames.filter(f=>f.calibrationId===score.calibrationId&&
      [...other.anchors].filter(([cam,a])=>(f.groups.get(cam)||[]).some(o=>o.hit===otherHit&&dist(a,o)<=10)).length>=2);
    if(new Set(otherFrames.map(f=>f.id)).size<2)return fail();
    // Use the actual frame that established the ambiguous track. Co-visible
    // distinct tips are mandatory, not just repeated singleton score votes.
    const origin=this.recoveryFrames.find(f=>f.id===dart.throwId&&f.calibrationId===score.calibrationId);
    if(!origin)return fail();
    const witnesses=[],strict=[],otherVisible=[];
    for(const [cam,o] of current){
      const a=dart.anchors.get(cam),b=pair.anchors.get(cam),c=other.anchors.get(cam);
      if(!a||!b||a.hit!==b.hit||o.hit!==a.hit)continue;
      const separation=dist(a,b);
      if(separation<=5||separation>16||dist(o,a)>10||dist(o,a)>=dist(o,b))continue;
      if(c&&dist(o,c)<=10)continue;
      const list=origin.groups.get(cam)||[];
      if(!list.some(x=>x.hit===a.hit&&dist(x,a)<=2&&list.some(y=>y!==x&&y.hit===b.hit&&dist(y,b)<=2&&dist(x,y)>5)))continue;
      witnesses.push(cam);
      if(dist(o,b)-dist(o,a)>=2)strict.push(cam);
      if(c&&list.some(x=>dist(x,c)<=2&&dist(x,a)>10&&dist(x,b)>10))otherVisible.push(cam);
    }
    if(witnesses.length<3||strict.length<2||otherVisible.length<2||
       witnesses.filter(cam=>current.get(cam).hit===hit).length<2||
       !strict.some(cam=>current.get(cam).hit===hit))return fail();
    const prev=this.closePairCandidate;
    const consecutive=prev&&prev.number===number&&prev.hit===hit&&
      prev.id!==score.throwId&&witnesses.length===prev.witnesses.length&&
      witnesses.every(cam=>prev.witnesses.includes(cam))&&
      [...current].every(([cam,o])=>prev.current.has(cam)&&prev.current.get(cam).hit===o.hit&&dist(prev.current.get(cam),o)<=5);
    if(prev?.id===score.throwId)return fail();
    this.closePairCandidate={id:score.throwId,number,hit,current,witnesses,count:consecutive?prev.count+1:1};
    if(this.closePairCandidate.count<3)return null;
    dart.lockedHit=hit;dart.hits=[hit];this.closePairCandidate=null;this.removalCandidate=null;
    return {dart:number,hit,throwId:score.throwId,evidenceCameras:witnesses,mode:'close_pair_removal'};
  }
  recoverThreeViewRemoval(score,known,number,dart,current) {
    const fail=()=>{this.removalCandidate=null;return null};
    const votes=new Map();
    for(const [cam,o] of current){
      if(!votes.has(o.hit))votes.set(o.hit,new Map());
      votes.get(o.hit).set(cam,o);
    }
    const majority=[...votes].find(([,g])=>g.size===3);
    if(!majority)return fail();
    const [hit,views]=majority,knownHits=known.map(([,d])=>d.lockedHit);
    // This narrow recovery is only for a distinct score. Same-hit clusters
    // still need the stronger existing four-view anchored recovery.
    if(!dart.hits.includes(hit)||new Set([...knownHits,hit]).size!==3)return fail();
    const dist=SeerTrackingV2.distance,witnesses=[],strict=[];
    for(const [cam,o] of views){
      const anchors=known.map(([,d])=>d.anchors.get(cam));
      if(anchors.some(a=>!a||dist(a,o)<=10))continue;
      const history=new Set();let triple=false,anchoredTriple=false;
      for(const frame of this.recoveryFrames){
        if(frame.calibrationId!==score.calibrationId||frame.id===score.throwId)continue;
        const list=frame.groups.get(cam)||[];
        const residual=list.filter(q=>q.hit===hit&&dist(q,o)<=10);
        if(residual.length!==1)continue;
        const q=residual[0];
        if(anchors.some(a=>dist(a,q)<=10))continue;
        history.add(frame.id);
        const pair=knownHits.map(h=>list.filter(p=>p.hit===h));
        if(pair.some(g=>g.length!==1))continue;
        const [a,b]=pair.map(g=>g[0]);
        if(dist(a,b)<=10||dist(a,q)<=10||dist(b,q)<=10)continue;
        triple=true;
        if(dart.anchors.has(cam)&&dist(dart.anchors.get(cam),o)<=10&&
           dist(anchors[0],a)<=10&&dist(anchors[1],b)<=10)anchoredTriple=true;
      }
      if(history.size>=2&&triple){witnesses.push(cam);if(anchoredTriple)strict.push(cam);}
    }
    if(witnesses.length<2||strict.length<1)return fail();
    const prev=this.removalCandidate;
    this.removalCandidate={id:score.throwId,hit,number,current:views,mode:'three_view'};
    if(!prev||prev.mode!=='three_view'||prev.id===score.throwId||prev.hit!==hit||prev.number!==number||
       [...views].filter(([cam,o])=>prev.current.has(cam)&&dist(o,prev.current.get(cam))<=10).length!==3)return null;
    dart.lockedHit=hit;dart.hits=[hit];this.removalCandidate=null;
    return {dart:number,hit,throwId:score.throwId,evidenceCameras:witnesses,mode:'anchored_removal_three_view'};
  }
  receive(score, {at=Date.now()}={}) {
    if(!score?.throwId||!Array.isArray(score.observations)||this.seen.has(score.throwId)) return false;
    this.seen.add(score.throwId); this.lastId=score.throwId;
    const wasReady=this.ready(at);
    this.lastEmpty = score.calibrationError!==true && new Set(score.observations.filter(o=>o.dx===0&&o.dy===0&&o.score===0).map(o=>o.Cam)).size===4 && !score.observations.some(o=>o.dx||o.dy);
    this.emptyStreak=this.lastEmpty?Math.min(2,this.emptyStreak+1):0;
    if(this.lastEmpty){this.removalCandidate=null;this.closePairCandidate=null;}
    this.startupEmptyAt=this.seen.size===1&&this.lastEmpty&&score.observations.every(o=>Number.isInteger(o.Cam)&&o.Cam>=0&&o.Cam<=3&&o.dx===0&&o.dy===0&&o.score===0)?at:null;
    if(this.awaitEmpty) {
      // Nonempty frames during the guard invalidate the empty streak and restart the quiet interval.
      if(!this.lastEmpty && !wasReady) { this.rearmAfter=Math.max(this.rearmAfter,at+1000); this.manualAfter=Math.max(this.manualAfter,at+3000); return false; }
      if(this.lastEmpty) { if(this.ready(at)) this.awaitEmpty=false; return false; }
      // Empty evidence may precede the button press; the board may stop sending empty frames.
      this.awaitEmpty=false;
    }
    const byCam=new Map();
    for(const o of score.observations) {
      if(!Number.isInteger(o.Cam)||o.Cam<0||o.Cam>3||!Number.isFinite(o.dx)||!Number.isFinite(o.dy)||(!o.dx&&!o.dy)) continue;
      const hit=SeerTrackingV2.hit(o); if(hit===null) continue;
      if(!byCam.has(o.Cam)) byCam.set(o.Cam,[]);
      const list=byCam.get(o.Cam);
      if(list.length<12) list.push({...o,hit});
    }
    if(this.closed) return false;
    if(score.calibrationError===true || (this.calibrationId!==null && score.calibrationId!=null && score.calibrationId!==this.calibrationId && this.darts.size)) {
      for(const d of this.darts.values()) d.calibrationError=true;
      this.closed=true; return true;
    }
    if(score.calibrationId!=null) this.calibrationId=score.calibrationId;
    if(!byCam.size) return false;
    if(this.lockConsensus&&score.calibrationId){
      this.recoveryFrames.push({id:score.throwId,calibrationId:score.calibrationId,groups:new Map([...byCam].map(([cam,list])=>[cam,list.slice()]))});
      if(this.recoveryFrames.length>24)this.recoveryFrames.shift();
    }
    const remaining=new Map(), matched=new Map(), assignedByCam=new Map();
    for(const [cam,list] of byCam) {
      const anchors=[...this.darts].filter(([,d])=>d.anchors.has(cam)).map(([number,d])=>({number,point:d.anchors.get(cam)}));
      const pairs=SeerTrackingV2.match(anchors,list); const used=new Set();
      assignedByCam.set(cam,new Set(pairs.map(([number])=>number)));
      for(const [number,index] of pairs) {
        used.add(index); const d=this.darts.get(number); const o=list[index];
        d.anchors.set(cam,o); if(!matched.has(number)) matched.set(number,[]); matched.get(number).push(o.hit);
      }
      remaining.set(cam,list.filter((o,i)=>!used.has(i)&&!pairs.some(([,j])=>SeerTrackingV2.distance(o,list[j])<=5)));
    }
    // A nearby impact can shift the first dart's camera tip a few pixels.
    // Preserve a physical ambiguous slot only when three cameras show exactly
    // two distinct tips, two strictly match the locked dart and a third has a
    // uniquely closer same-hit match. Do not relax the general distance limit.
    if(this.lockConsensus&&this.darts.size===1){
      const d=this.darts.get(1);
      if(d?.lockedHit&&d.corrected===null){
        const two=[...byCam].filter(([cam,list])=>list.length===2&&d.anchors.has(cam)&&SeerTrackingV2.distance(list[0],list[1])>10);
        const strict=two.filter(([cam])=>assignedByCam.get(cam)?.has(1)&&remaining.get(cam)?.length===1);
        const relaxed=two.filter(([cam])=>!assignedByCam.get(cam)?.has(1)).flatMap(([cam,list])=>{
          const a=d.anchors.get(cam),ranked=list.map(o=>({o,d:SeerTrackingV2.distance(a,o)})).sort((a,b)=>a.d-b.d);
          return ranked[0].o.hit===d.lockedHit&&ranked[0].d>10&&ranked[0].d<=16&&ranked[1].d-ranked[0].d>=8?[{cam,o:ranked[0].o}]:[];
        });
        if(two.length===3&&strict.length===2&&relaxed.length===1){
          const {cam,o}=relaxed[0],list=remaining.get(cam);
          const residual=list?.filter(q=>q!==o)||[];
          const independent=[...strict.map(([k])=>remaining.get(k)[0]),...residual];
          // This fallback is restricted to disagreement: keep it unresolved.
          // No new automatically scored hit can be invented by this branch.
          if(list?.length===2&&list.includes(o)&&independent.length===3&&
             independent.every(q=>q.hit!=='MISS')&&new Set(independent.map(q=>q.hit)).size===3&&
             independent.some(q=>q.hit===d.lockedHit)&&
             [...remaining].filter(([k,g])=>k!==cam&&g.length>0).length===2){
            d.anchors.set(cam,o);assignedByCam.get(cam).add(1);list.splice(list.indexOf(o),1);
            const hits=matched.get(1)||[];hits.push(o.hit);matched.set(1,hits);
          }
        }
      }
    }
    // A full visit still needs to resolve missing camera angles. Only recover
    // an unambiguous late view of an existing unresolved track when BOTH other
    // darts are already matched on that camera in this same snapshot.
    // Require two matching anchored votes before accepting the third view.
    // Never create a fourth track or change a previously locked/corrected hit.
    if(this.lockConsensus && this.darts.size===3) {
      for(const [number,d] of this.darts) {
        if(d.lockedHit || d.calibrationError || d.corrected!==null || d.hits.length<2)continue;
        const current=matched.get(number)||[];
        const counts=new Map();
        for(const hit of current)counts.set(hit,(counts.get(hit)||0)+1);
        for(const [cam,list] of remaining) {
          if(d.anchors.has(cam))continue;
          const assigned=assignedByCam.get(cam);
          if(!assigned || assigned.size!==2 || assigned.has(number))continue;
          const candidates=list.filter(o=>d.hits.includes(o.hit));
          if(candidates.length!==1 || (counts.get(candidates[0].hit)||0)<2)continue;
          const o=candidates[0];
          d.anchors.set(cam,o);
          current.push(o.hit);matched.set(number,current);assigned.add(number);
          list.splice(list.indexOf(o),1);
          break;
        }
      }
    }
    // Unlocked tracks may reopen uncertainty. Locked values remain fixed until removal.
    for(const [number,hits] of matched) {
      const d=this.darts.get(number);
      this.lockFromViews(d,hits);
      if(d.lockedHit)continue;
      const counts=new Map(); for(const h of hits) counts.set(h,(counts.get(h)||0)+1);
      const strong=[...counts].filter(([,n])=>n>=2).map(([h])=>h);
      if(strong.length>1) d.hits=[...new Set([...d.hits,...strong])];
      else if(d.hits.length!==1&&hits.length>=3&&counts.size===1) d.hits=[hits[0]];
      this.refineStablePlurality(d,[...assignedByCam].filter(([,ids])=>ids.has(number)).map(([cam])=>[cam,d.anchors.get(cam).hit]));
    }
    if(this.darts.size>=3) return true;
    const votes=new Map();
    for(const [cam,list] of remaining) {
      // A late view of an already tracked dart cannot independently establish a new throw.
      const missing=[...this.darts.values()].filter(d=>!d.anchors.has(cam));
      for(const d of missing) {
        const candidates=list.filter(o=>d.hits.includes(o.hit));
        if(candidates.length===1) { d.anchors.set(cam,candidates[0]); list.splice(list.indexOf(candidates[0]),1); }
      }
      for(const hit of new Set(list.map(o=>o.hit))) votes.set(hit,(votes.get(hit)||0)+1);
    }
    const ranked=[...votes].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    const views=[...remaining.values()].filter(l=>l.length).length;
    const lead=ranked[0]?.[1]||0, runner=ranked[1]?.[1]||0;
    const singleViews=[...remaining.values()].filter(l=>l.length===1).length;
    // Reserve a physical slot if three independent single candidates disagree.
    if((lead<2 || (views<3 && runner>=lead)) && singleViews<3) return true;
    const resolved=lead>runner && (lead>=3||(views===2&&runner===0)||(lead===2&&singleViews===3&&views===3));
    const hits=resolved?[ranked[0][0]]:ranked.filter(([,n])=>n>=Math.max(1,lead-1)).map(([h])=>h);
    if(!hits.length) return true;
    const anchors=new Map();
    for(const [cam,list] of remaining) {
      const matching=list.filter(o=>hits.includes(o.hit));
      if(list.length===1) anchors.set(cam,list[0]);
      else if(matching.length===1) anchors.set(cam,matching[0]);
    }
    // Do not invent multiple throws from a single frame. Keep ambiguity explicit.
    const number=[1,2,3].find(n=>!this.darts.has(n));
    const dart={hits,corrected:null,anchors,throwId:score.throwId,calibrationError:false};
    this.lockFromViews(dart,[...anchors.values()].map(o=>o.hit));
    this.refineStablePlurality(dart,[...anchors].map(([cam,o])=>[cam,o.hit]));
    this.darts.set(number,dart);
    return true;
  }
  get total() { return [...this.darts.values()].reduce((n,d)=>n+(SeerTrackingBase.points.get(SeerTrackingBase.selected(d))||0),0); }
}
if(typeof module !== 'undefined' && module.exports) module.exports=SeerTrackingV2;
