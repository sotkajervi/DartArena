/* Diagnostic display only: last observed calibration event, scoped to one board. */
(function(root){
'use strict';
function create(){
 const states=new Map();
 function observe(key,event,at){
  if(!key||!Number.isFinite(at))return false;
  if(!['calibration-successfully','calibration-failed','board-calibration-error'].includes(event))return false;
  if(states.has(key)&&states.get(key).at>at)return false;
  states.set(key,{ok:event==='calibration-successfully',at});return true;
 }
 return Object.freeze({observe,read:key=>states.get(key)||null,clear:()=>states.clear(),remove:key=>states.delete(key)});
}
const api=Object.freeze({create});if(typeof module==='object'&&module.exports)module.exports=api;else root.DartArenaSeerCalibration=api;
})(typeof window!=='undefined'?window:globalThis);
