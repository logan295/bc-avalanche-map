/* Capability links stay in the fragment. Only explicit Add actions publish pins. */
function initSharedMaps({getScene,getSaved,syncScene,point}){
  const $=id=>document.getElementById(id),launch=$('sharedMaps'),dialog=document.createElement('dialog');
  dialog.className='bc-dialog';dialog.id='sharedDialog';dialog.setAttribute('aria-labelledby','boardTitle');
  dialog.innerHTML='<header><h2 id="boardTitle">Shared maps</h2><button aria-label="Close shared maps">×</button></header>'+
    '<div id="mapLibrary"><form id="newBoard"><label>Map name<input name="title" maxlength="80" required placeholder="Weekend in the Cascades"></label><button>Create map</button></form><section id="recentBoards"></section></div>'+
    '<div id="board" hidden><p>Anyone with the link can add or remove pins. Display names are unverified. Only pins you add here are shared.</p>'+
    '<footer><button id="copyBoard">Copy invite link</button><button id="leaveBoard">Leave map</button></footer><input id="inviteUrl" readonly hidden aria-label="Invite link">'+
    '<form id="newPin"><label>Display name<input name="author" maxlength="40" required placeholder="Your name"></label><label>Destination<select name="place"></select></label><input aria-label="Pin name" name="title" placeholder="Pin name" maxlength="100" required><input aria-label="Note" name="note" placeholder="Add a note (optional)" maxlength="300"><button>Add shared pin</button></form><section id="boardPins"></section></div><p id="syncStatus" role="status"></p>';
  document.body.append(dialog);
  const form=$('newPin'),place=form.elements.place,author=form.elements.author,title=form.elements.title,status=$('syncStatus');
  const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch(_){return fallback;}};
  const store=(key,v)=>{try{localStorage.setItem(key,JSON.stringify(v));}catch(_){}};
  let recent=read('bc-boards',[]),token='',board=null,pins=[],pending=false,choices=[];
  author.value=read('bc-display-name','');
  function row(text,click){
    const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=click;return b;
  }
  function show(){
    $('mapLibrary').hidden=!!board;$('board').hidden=!board;$('boardTitle').textContent=board?.name||'Shared maps';
    $('inviteUrl').hidden=true;status.textContent='';
    $('recentBoards').replaceChildren(...recent.map(b=>row('Open · '+b.name,()=>request('read',{},b.token))));
    choices=[null,...getSaved().filter(f=>f.geometry.type==='Point')];
    place.replaceChildren(...choices.map((f,i)=>new Option(f?.properties.name||'Current map center',i)));
    title.value='';form.elements.note.value='';
    updateReady();
    if(!dialog.open)dialog.showModal();
  }
  function updateReady(){
    const waiting=!choices[place.value]&&!getScene()?.center;
    const submit=form.querySelector('button');submit.disabled=waiting;
    if(waiting&&board)setTimeout(()=>{if(dialog.open&&submit.disabled)updateReady();},650);
    submit.textContent=waiting?'Loading map center…':'Add shared pin';
  }
  document.addEventListener('renderer-changed',updateReady);
  function render(){
    launch.textContent=board?'Shared · '+pins.length:'Shared maps';
    $('boardPins').replaceChildren();
    for(const pin of board?.pins||[]){
      const group=document.createElement('footer');
      const view=row(pin.name+' · '+pin.author+(pin.note?' — '+pin.note:''),()=>{dialog.close();getScene()?.lookAt(...pin.coord,3500);});
      const remove=row('Remove',()=>{if(confirm('Remove this pin for everyone?'))request('remove',{id:pin.id});});
      group.append(view,remove);$('boardPins').append(group);
    }
  }
  async function request(action,data={},key=token,poll=false){
    if(!poll&&pending)return;
    const active=token;
    if(!poll){pending=true;status.textContent='Syncing…';}
    try{
      const r=await fetch('/api/shared-map',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,token:key,...data}),signal:AbortSignal.timeout(15000)});
      const result=await r.json();
      if(active!==token)return;
      if(!r.ok)throw new Error(result.error||'Map unavailable.');
      const opening=!poll&&(action==='create'||action==='read');
      if(!opening&&(!result.pins||result.revision<=board.revision)){
        if(status.textContent.startsWith('Offline')||!poll)status.textContent='Synced';
        return;
      }
      token=result.token||key;board=result;
      pins=result.pins.map(p=>({type:'Feature',geometry:{type:'Point',coordinates:p.coord},properties:{category:'shared',id:'shared-'+p.id,name:p.name}}));
      if(opening){
        timer??=setInterval(refresh,7000);
        recent=[{name:board.name,token},...recent.filter(b=>b.token!==token)].slice(0,12);store('bc-boards',recent);
        history.replaceState(null,'','#map='+token);show();
      }
      if(action==='add'){title.value='';form.elements.note.value='';place.selectedIndex=0;}
      render();syncScene();status.textContent=pins.length+' shared '+(pins.length===1?'pin':'pins')+' · Synced';
    }catch(error){if(active===token)status.textContent=poll?'Offline · Retrying sync':error.message;}
    finally{if(!poll)pending=false;}
  }
  $('newBoard').onsubmit=e=>{e.preventDefault();request('create',{name:e.target.elements.title.value});};
  place.onchange=()=>{updateReady();title.value=choices[place.value]?.properties.name||'';};
  form.onsubmit=e=>{
    e.preventDefault();const f=choices[place.value],center=getScene()?.center;
    if(!f&&!center){status.textContent='Wait for the map to load.';return;}
    store('bc-display-name',author.value);
    request('add',{name:title.value,author:author.value,note:form.elements.note.value,coord:f?point(f).slice(0,2):[center.lng,center.lat]});
  };
  $('copyBoard').onclick=async()=>{
    const url=location.origin+location.pathname+'#map='+token;
    try{await navigator.clipboard.writeText(url);status.textContent='Invite link copied.';}
    catch(_){$('inviteUrl').hidden=false;$('inviteUrl').value=url;$('inviteUrl').select();}
  };
  $('leaveBoard').onclick=()=>{
    clearInterval(timer);timer=null;token='';pins=[];board=null;history.replaceState(null,'',location.pathname+location.search);syncScene();render();show();
  };
  dialog.querySelector('header button').onclick=()=>dialog.close();launch.onclick=show;
  let polling=false;
  async function refresh(){
    if(board&&!document.hidden&&!pending&&!polling){
      polling=true;try{await request('read',{since:board.revision},token,true);}finally{polling=false;}
    }
  }
  let timer;
  function invite(){const key=new URLSearchParams(location.hash.slice(1)).get('map');if(key&&key!==token){show();request('read',{},key);}}
  BCRegions.config().then(config=>{
    if(!config.sharing_enabled)return;
    document.addEventListener('visibilitychange',refresh);launch.hidden=false;window.addEventListener('hashchange',invite);invite();
  }).catch(()=>{});
  return {show,get pins(){return pins;}};
}
