/* Owner-only exploratory coordinate model. Never use these estimates for scoring. */
(function(root){const api=(function coordinateLab(){
 const order=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
 const finite=Number.isFinite;
 function center(n,m){
  if(n===25&&[1,2].includes(m))return [0,0];
  if(!order.includes(n)||![2,3].includes(m))return null;
  const a=order.indexOf(n)*Math.PI/10,r=m===2?166/170:103/170;
  return [r*Math.sin(a),-r*Math.cos(a)];
 }
 function segment(x,y){
  const r=Math.hypot(x,y);
  if(r>1)return 'MISS';
  if(r<=6.35/170)return 'D25';
  if(r<=15.9/170)return 'S25';
  const i=(Math.round(Math.atan2(x,-y)*10/Math.PI)+20)%20;
  return (r>=162/170?'D':r>=99/170&&r<=107/170?'T':'S')+order[i];
 }
 function observations(log){
  const out=[],seen=new Set();
  for(const event of (Array.isArray(log?.events)?log.events:[])){
   const p=event?.payload;
   if(event.event!=='score'||!Array.isArray(p)||p.length<3||p[1]?.has_calibration_error===true)continue;
   const meta=p[1],id=p[0]?.id,cal=meta?.calibration_id;
   if(typeof id!=='string'||typeof cal!=='string'||!cal||seen.has(id))continue;
   seen.add(id);
   if(Number(meta?.time?.rpi_to_api_duration)>5e9)continue;
   const boxes=meta.board_bound_boxes||p[0]?.board_bound_boxes;
   if(!boxes)continue;
   const rows=p.slice(2).filter(d=>d&&Number.isInteger(d.Cam)&&d.Cam>=0&&d.Cam<=3&&finite(d.dx)&&finite(d.dy)&&(d.dx!==0||d.dy!==0)&&Number(d.c)>0&&d.score>0&&d.score===d.multiplier*d.base_score&&center(d.base_score,d.multiplier));
   // Camera-local dart indices do not establish shared physical identity. Use only
   // snapshots with one positive detection per camera and a cross-camera majority.
   const counts=new Map();for(const d of p.slice(2)){if(d&&finite(d.dx)&&finite(d.dy)&&(d.dx!==0||d.dy!==0))counts.set(d.Cam,(counts.get(d.Cam)||0)+1)}
   if([...counts.values()].some(n=>n>1))continue;
   const unique=rows.filter(d=>counts.get(d.Cam)===1),votes=new Map();
   for(const d of unique){const k=d.multiplier+':'+d.base_score;votes.set(k,(votes.get(k)||0)+1)}
   const majority=[...votes].find(([,n])=>n>=3)?.[0];if(!majority)continue;
   for(const d of unique){
    if(d.multiplier+':'+d.base_score!==majority)continue;
    const b=boxes[d.Cam];if(!Array.isArray(b)||b.length!==4||!b.every(finite)||b[2]-b[0]<10||b[3]-b[1]<10)continue;
    const x=2*(d.dx-b[0])/(b[2]-b[0])-1,y=2*(d.dy-b[1])/(b[3]-b[1])-1;
    if(Math.abs(x)>1.2||Math.abs(y)>1.2)continue;
    out.push({id,cal,cam:d.Cam,x,y,target:center(d.base_score,d.multiplier),hit:({1:'S',2:'D',3:'T'})[d.multiplier]+d.base_score});
   }
  }return out;
 }
 function solve(m,v){
  const a=m.map((r,i)=>[...r,v[i]]);
  for(let k=0;k<a.length;k++){
   let j=k;for(let i=k+1;i<a.length;i++)if(Math.abs(a[i][k])>Math.abs(a[j][k]))j=i;
   [a[k],a[j]]=[a[j],a[k]];const p=a[k][k];if(!finite(p)||Math.abs(p)<1e-8)return null;
   a[k]=a[k].map(n=>n/p);
   for(let i=0;i<a.length;i++)if(i!==k){const f=a[i][k];a[i]=a[i].map((n,j)=>n-f*a[k][j])}
  }return a.map(r=>r[a.length]);
 }
 function fit(rows){
  if(rows.length<12||new Set(rows.map(r=>r.hit)).size<5)return null;
  const m=Array.from({length:3},()=>[0,0,0]),u=[0,0,0],v=[0,0,0];
  for(const r of rows){const a=[r.x,r.y,1];for(let i=0;i<3;i++){u[i]+=a[i]*r.target[0];v[i]+=a[i]*r.target[1];for(let j=0;j<3;j++)m[i][j]+=a[i]*a[j]}}
  const fx=solve(m,u),fy=solve(m,v);if(!fx||!fy)return null;
  return {fx,fy};
 }
 function project(model,r){const a=[r.x,r.y,1];return [model.fx.reduce((s,n,i)=>s+n*a[i],0),model.fy.reduce((s,n,i)=>s+n*a[i],0)]}
 function evaluate(rows){
  const groups=new Map();
  for(const r of rows){const key=r.cal+':'+r.cam;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}
  return [...groups.values()].map(group=>{
   // Keep near-identical observations together; do not count repeated captures as independent.
   const distinct=[];for(const r of group)if(!distinct.some(o=>o.hit===r.hit&&Math.hypot(o.x-r.x,o.y-r.y)<.025))distinct.push(r);
   const train=distinct.filter((_,i)=>i%4!==0),test=distinct.filter((_,i)=>i%4===0),model=fit(train);
   const result={cal:group[0].cal,cam:group[0].cam,observations:group.length,distinct:distinct.length,training:train.length,validation:test.length,points:[],agreement:null};
   if(!model||test.length<4)return result;
   result.points=test.map(r=>{const [x,y]=project(model,r);return {x,y,hit:r.hit,predicted:segment(x,y)}});
   result.agreement=result.points.filter(p=>p.hit===p.predicted).length/result.points.length;
   return result;
  });
 }
 return {center,segment,observations,fit,project,evaluate};
})();if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerCoordinateLab=Object.freeze(api);})(typeof window!=='undefined'?window:globalThis);
