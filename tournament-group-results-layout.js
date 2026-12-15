/* Keep the official group standings available through the cup phase.
 * Group ranks are computed by tournament.js from group-stage fixtures only.
 * This module changes page placement; it never recalculates rankings. */
(function(root){
  'use strict';
  function show(t){
    return t?.tournament_type==='groups_cup'&&
      ['groups','cup_setup','cup','finished'].includes(t.status);
  }
  function placement(t){
    if(!show(t))return null;
    if(t.status==='cup_setup')return 'after-setup';
    if(t.status==='cup'||t.status==='finished')return 'after-cup';
    return 'before-setup';
  }
  const views=new WeakMap();
  function defaultView(t){return ['cup','finished'].includes(t?.status)?'stats':'standings'}
  function refreshView(doc=root.document){
    const state=views.get(doc),nav=doc?.getElementById('groupResultsView');
    if(!nav||!state)return;
    const group=doc.getElementById('groupLobby'),stats=doc.getElementById('tournamentStats');
    nav.classList.toggle('hidden',!state.active);
    group?.classList.toggle('group-view-off',state.active&&state.view==='stats');
    stats?.classList.toggle('group-view-off',state.active&&state.view==='standings');
    const en=root.DartArenaI18n?.getLanguage?.()==='en';
    nav.setAttribute('aria-label',en?'Group view':'Puljevisning');
    for(const button of nav.querySelectorAll('[data-group-view]')){
      const standings=button.dataset.groupView==='standings';
      button.textContent=standings?(en?'Group standings':'Puljestilling'):(en?'Statistics':'Statistikk');
      button.setAttribute('aria-pressed',String(button.dataset.groupView===state.view));
    }
    if(state.active&&group?.parentNode&&nav.nextElementSibling!==group)
      group.parentNode.insertBefore(nav,group);
  }
  function select(view,doc=root.document){
    const state=views.get(doc);
    if(!state?.active||!['standings','stats'].includes(view)||state.view===view)return false;
    state.view=view;refreshView(doc);
    if(doc===root.document)root.dispatchEvent(new CustomEvent('dartarena:group-view-changed',{detail:{view}}));
    return true;
  }
  function syncView(t,doc=root.document){
    const nav=doc?.getElementById('groupResultsView');
    if(!nav)return;
    const active=show(t),phase=defaultView(t),old=views.get(doc);
    const state=old&&old.active===active&&old.phase===phase&&old.id===t?.id
      ?old:{active,phase,id:t?.id,view:phase};
    views.set(doc,state);
    nav.onclick=e=>{
      const button=e.target.closest?.('[data-group-view]');
      if(button)select(button.dataset.groupView,doc);
    };
    const link=doc.getElementById('groupStatsLink');
    if(link)link.onclick=()=>select('stats',doc);
    refreshView(doc);
  }
  root.document?.addEventListener('dartarena:languagechange',()=>refreshView());
  function sync(t,doc=root.document){
    const group=doc?.getElementById('groupLobby');
    const setup=doc?.getElementById('cupSetup');
    const cup=doc?.getElementById('cupLobby');
    if(!group||!setup||!cup)return;
    const mode=placement(t);
    group.classList.toggle('hidden',!mode);
    group.classList.toggle('cup-group-results',mode==='after-cup');
    if(!mode){syncView(t,doc);return;}
    if(mode==='before-setup'){
      if(group.nextElementSibling!==setup)setup.parentNode?.insertBefore(group,setup);
    }else{
      const anchor=mode==='after-cup'?cup:setup;
      if(anchor.nextElementSibling!==group)anchor.insertAdjacentElement('afterend',group);
    }
    syncView(t,doc);
  }
  const api=Object.freeze({show,placement,sync,defaultView,select,refreshView});
  root.DartArenaGroupResultsLayout=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
