// A suggestion belongs to a single displayed verse and expires with it.
export function setupVariants({send,meeting,accept}) {
  const $=id=>document.getElementById(id);
  let snapshot, timer, pending=false;
  async function check(version){
    try{
      const data=await send('review',{...meeting(),rev:version});
      if(version!==snapshot)return;
      $('incoming').hidden=!data.proposal;
      $('suggestedText').textContent=data.proposal?.text || '';
      $('incoming').dataset.ref=data.proposal?.ref || '';
    } catch { /* The reading controls remain usable when offline. */ }
  }
  $('sendChange').onclick=async()=>{
    const version=snapshot;
    const text=$('newVerse').value.trim();
    if(pending)return;
    if(!text || text.length>900 || text.split('\n').length>24){
      $('changeNotice').textContent='Wpisz tekst do 900 znaków i 24 wierszy.';
      return;
    }
    pending=true;
    try{
      await send('suggest',{id:meeting().id,rev:version,text});
      if(version===snapshot)$('changeNotice').textContent='Przekazano prowadzącemu.';
    }catch(error){
      if(version===snapshot)$('changeNotice').textContent=error.message==='stale'
        ? 'Zmieniła się zwrotka albo ktoś już przesłał propozycję. Sprawdź tekst za chwilę.'
        : 'Nie wysłano. Sprawdź połączenie.';
    }finally{pending=false}
  };
  async function decide(approve){
    const version=snapshot;
    try{
      const result=await send('decide',{...meeting(),rev:version,ref:$('incoming').dataset.ref,approve});
      if(version!==snapshot)return;
      $('incoming').hidden=true;
      if(approve)accept(result);
    }catch{$('reviewNotice').textContent='Nie udało się potwierdzić decyzji. Sprawdź połączenie.'}
  }
  $('accept').onclick=()=>decide(true);
  $('reject').onclick=()=>decide(false);
  return function refresh(state,rev,text){
    clearInterval(timer);
    snapshot=rev;
    const room=meeting();
    const available=!!room && !!state && !state.tempo;
    $('propose').hidden=!available || !!room?.key;
    $('propose').open=false;
    $('incoming').hidden=true;
    $('incoming').open=false;
    $('changeNotice').textContent=$('reviewNotice').textContent='';
    $('newVerse').value=text || '';
    if(available && room.key) {
      check(rev);
      timer=setInterval(()=>{if(!document.hidden)check(rev)},4000);
    }
  };
}
