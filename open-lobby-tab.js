(()=>{
  const button=document.getElementById('openLobbyTabBtn');
  if(!button)return;
  if(button.dataset?.daLobbyTabBound==='1')return;
  if(button.dataset)button.dataset.daLobbyTabBound='1';
  button.addEventListener('click',event=>{
    event.preventDefault();
    event.stopImmediatePropagation();
    // Called synchronously from a player click; keep the current room and media alive.
    // A previously named lobby tab may now be hosting a live match.
    // _blank always creates a separate browsing context.
    const tab=window.open('./','_blank');
    if(!tab){
      alert('Nettleseren blokkerte lobbyfanen. Tillat popup-vinduer for DartArena.');
      return;
    }
    try{tab.opener=null;tab.focus()}catch{}
  },true);
})();
