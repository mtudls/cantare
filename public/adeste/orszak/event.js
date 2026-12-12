import {CAROLS,buildSongTimeline} from '../../js/carols.js';
import {decodeCue, cueToState, nextPollDelay, parseTraceTs} from '../../js/cue.js';
import {locate} from '../../js/playhead.js';

const $=id=>document.getElementById(id);
let run=0, listening=false, timer, tick, offset=0, signature='';
function stop(){
  run++;
  listening=false;
  clearTimeout(timer);
  clearTimeout(tick);
  signature='';
  $('online').textContent='Dołącz do wspólnego śpiewu';
}
function display(carol, state){
  clearTimeout(tick);
  $('name').textContent=carol.title;
  $('identity').hidden=true;
  const lines=buildSongTimeline(carol);
  let current=-1, lit;
  function paint(){
    const time=Date.now()+offset;
    const manual=state.mode==='conductor';
    const pos=locate(lines,state,time);
    const line=manual?Math.min(state.manualLineIndex,lines.flatLines.length-1):pos.lineIdx;
    if(current!==line){
      current=line;
      $('words').replaceChildren();
      for(const row of lines.flatLines.slice(line,line+3)){
        const p=document.createElement('p');
        if(row===lines.flatLines[line])p.className='current';
        for(const word of row.words){
          const span=document.createElement('span');
          span.textContent=word.text;
          p.append(span,' ');
        }
        $('words').append(p);
      }
    }
    const next=$('words').firstChild.children[manual?state.manualWordIndex:pos.wordIdx];
    if(lit!==next){
      lit?.classList.remove('lit');
      next?.classList.add('lit');
      lit=next;
    }
    if(!manual && state.isPlaying && pos.beat<lines.totalBeats){
      const seconds=Math.ceil((state.startedAtServerMs-time)/1000);
      const text=seconds>0?'Zaczynamy za '+seconds:'Zwrotka '+(lines.flatLines[line].verseIndex+1);
      if($('status').textContent!==text)$('status').textContent=text;
      if(!document.hidden)tick=setTimeout(paint,80);
    }else $('status').textContent=manual?'Z prowadzącym':state.isPlaying?'Koniec pieśni':'Czekamy na rozpoczęcie';
  }
  paint();
}
for(const c of CAROLS){
  const button=document.createElement('button');
  button.textContent=c.title;
  button.onclick=()=>{
    stop();
    $('identity').hidden=true;
    $('choose').open=false;
    $('status').textContent='Własne tempo';
    $('note').textContent='';
    $('name').textContent=c.title;
    $('words').replaceChildren(...c.verses.map(v=>{
      const p=document.createElement('p');
      p.textContent=v.lines.map(l=>l.words.map(w=>w.text).join(' ')).join('\n');
      return p;
    }));
    window.scrollTo(0,0);
  };
  $('titles').append(button);
}
async function signal(url,ms){
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),ms);
  try{
    const response=await fetch(url,{cache:'no-cache',signal:abort.signal});
    if(!response.ok)throw Error();
    return await response.arrayBuffer();
  }finally{clearTimeout(timeout)}
}
async function listen(id){
  if(id!==run || document.hidden)return;
  let gap=3500;
  try{
    const cue=decodeCue(await signal('/cue.bin',4500));
    if(!cue)throw Error();
    if(id!==run)return;
    gap=cue.pollMs||1000;
    const carol=CAROLS[cue.carolNo-1];
    $('note').textContent='';
    if(!cue.live || !carol){
      clearTimeout(tick);
      $('identity').hidden=false;
      $('status').textContent='Śpiewnik na trasę';
      $('name').textContent=!cue.live?'Przed wspólnym śpiewem':!cue.carolNo?'Czekamy na wybór pieśni':'Tej pieśni nie ma w zestawie próbnym';
      $('words').replaceChildren();
      signature='';
    }else{
      const key=[cue.seq,cue.playing,cue.carolNo].join('/');
      if(signature!==key){
        signature=key;
        display(carol,cueToState(cue,carol.id));
      }
    }
  }catch{
    if(id===run)$('note').textContent='Czekamy na sygnał. Możesz otworzyć tekst samodzielnie.';
  }finally{
    if(id===run && !document.hidden)timer=setTimeout(()=>listen(id),nextPollDelay(gap));
  }
}
$('online').onclick=async()=>{
  if(listening){
    stop();
    $('status').textContent='Odbieranie wstrzymane';
    $('note').textContent='';
    $('choose').open=true;
    return;
  }
  listening=true;
  $('online').textContent='Odłącz się od prowadzącego';
  $('choose').open=false;
  $('note').textContent='Czekamy na sygnał…';
  const id=++run;
  const t0=Date.now();
  try{
    const ts=parseTraceTs(new TextDecoder().decode(await signal('/cdn-cgi/trace',1600)));
    if(ts && id===run)offset=ts-(Date.now()+t0)/2;
  }catch{ /* Local clock is sufficient for a manual conductor. */ }
  listen(id);
};
document.addEventListener('visibilitychange',()=>{
  if(!listening)return;
  clearTimeout(timer);
  clearTimeout(tick);
  signature='';
  const id=++run;
  if(!document.hidden)listen(id);
});
async function install(){
  try{
    const registration=await navigator.serviceWorker.register('./sw.js');
    const worker=registration.installing||registration.waiting||registration.active;
    if(worker.state!=='activated')await new Promise((ok,fail)=>{
      worker.addEventListener('statechange',()=>{
        if(worker.state==='activated')ok();
        if(worker.state==='redundant')fail();
      });
    });
    $('storage').textContent='Pięć tekstów dostępnych offline na tym urządzeniu.';
  }catch{$('storage').textContent='Brak potwierdzenia zapisu offline. Pozostaw tę kartę otwartą.'}
}
install();
