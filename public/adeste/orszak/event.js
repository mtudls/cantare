import {CAROLS,buildSongTimeline} from '../../js/carols.js';
import {decodeCue, cueToState, nextPollDelay, parseTraceTs, bestOffset, TIMED_CAROL_IDS} from '../../js/cue.js';
import {locate} from '../../js/playhead.js';

const $=id=>document.getElementById(id);
let run=0, listening=false, timer, tick, offset=0, signature='';
let repaint, wake, failures=0, clockRun, retryClockAt=0;
async function keepScreenOn(id){
  if(!navigator.wakeLock || document.hidden || !listening || wake && !wake.released)return;
  try{
    const lock=await navigator.wakeLock.request('screen');
    if(id!==run || document.hidden)await lock.release();
    else wake=lock;
  }catch{ /* Battery saving and browser policy may prevent the screen lock. */ }
}
function releaseScreen(){
  wake?.release().catch(()=>{});
  wake=null;
}
function stop(){
  run++;
  listening=false;
  clearTimeout(timer);
  clearTimeout(tick);
  repaint=null;
  releaseScreen();
  signature='';
  $('online').textContent='Dołącz do wspólnego śpiewu';
}
function display(carol, state){
  clearTimeout(tick);
  $('name').textContent=carol.title;
  $('identity').hidden=true;
  const lines=buildSongTimeline(carol);
  const firstMs=state.startedAtServerMs - Math.min(0,state.startBeat)*60000/(state.bpm*state.tempoScale);
  let current=-1, lit;
  function paint(){
    clearTimeout(tick);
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
      const seconds=Math.ceil((firstMs-time)/1000);
      const text=seconds>0?'Zaczynamy za '+seconds:'Zwrotka '+(lines.flatLines[line].verseIndex+1);
      if($('status').textContent!==text)$('status').textContent=text;
      if(!document.hidden)tick=setTimeout(paint,80);
    }else $('status').textContent=manual?'Z prowadzącym':state.isPlaying?'Koniec pieśni':'Czekamy na rozpoczęcie';
  }
  repaint=paint;
  repaint();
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
    const response=await fetch(url,{cache:url==='/cue.bin'?'no-cache':'no-store',signal:abort.signal});
    if(!response.ok)throw Error();
    return await response.arrayBuffer();
  }finally{clearTimeout(timeout)}
}
// Sample in parallel with cue polling. If both clocks fail, retry on a subsequent
// successful cue and keep the previous offset until a better clock is available.
async function syncClock(id){
  if(clockRun===id || Date.now()<retryClockAt)return;
  clockRun=id;
  const samples=[];
  let trace=true;
  for(let i=0;i<3 && id===run;i++){
    const t0=Date.now();
    try{
      const text=new TextDecoder().decode(await signal(trace?'/cdn-cgi/trace':'/api/time',1600));
      const server=trace?parseTraceTs(text):(/^\d{12,}$/.test(text.trim())?Number(text):null);
      if(!server || !Number.isFinite(server))throw Error();
      if(id!==run)return;
      samples.push({t0,t1:Date.now(),server});
      offset=bestOffset(samples).offsetMs;
      repaint?.();
    }catch{
      if(!samples.length)trace=false;
    }
  }
  if(id===run){
    retryClockAt=Date.now()+(samples.length?180000:5000);
    clockRun=null;
  }
}
async function listen(id){
  if(id!==run || document.hidden)return;
  let gap=3500;
  try{
    const cue=decodeCue(await signal('/cue.bin',4500));
    if(!cue)throw Error();
    if(id!==run)return;
    failures=0;
    syncClock(id);
    gap=cue.pollMs||1000;
    const carol=CAROLS.find(c=>c.id===TIMED_CAROL_IDS[cue.carolNo]);
    $('note').textContent='';
    if(!cue.live || !carol){
      clearTimeout(tick);
      repaint=null;
      $('identity').hidden=false;
      $('status').textContent='Śpiewnik na trasę';
      $('name').textContent=!cue.live?'Przed wspólnym śpiewem':!cue.carolNo?'Czekamy na wybór pieśni':'Tej pieśni nie ma w zestawie próbnym';
      $('words').replaceChildren();
      signature='';
    }else{
      const key=[cue.seq,cue.playing,cue.carolNo,cue.anchorMs,cue.anchorBeat,
        cue.mode,cue.line,cue.word,cue.bpm,cue.tempoScale].join('/');
      if(signature!==key){
        signature=key;
        display(carol,cueToState(cue,carol.id));
      }
    }
  }catch{
    if(id===run){
      gap=Math.min(30000,3500*2**Math.min(4,failures++));
      $('note').textContent='Czekamy na sygnał. Możesz otworzyć tekst samodzielnie.';
    }
  }finally{
    if(id===run && !document.hidden)timer=setTimeout(()=>listen(id),nextPollDelay(gap));
  }
}
function resume(){
  if(!listening || document.hidden)return;
  clearTimeout(timer);
  failures=0;
  const id=++run;
  repaint?.();
  keepScreenOn(id);
  listen(id);
  syncClock(id);
}
$('online').onclick=()=>{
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
  retryClockAt=0;
  resume();
};
document.addEventListener('visibilitychange',()=>{
  if(!listening)return;
  if(!document.hidden)return resume();
  run++;
  clearTimeout(timer);
  clearTimeout(tick);
  releaseScreen();
});
window.addEventListener('online',resume);
async function install(){
  try{
    const registration=await navigator.serviceWorker.register('./sw.js');
    // A previous active worker still serves the route while an update waits.
    const worker=registration.active||registration.installing||registration.waiting;
    await new Promise((ok,fail)=>{
      const timeout=setTimeout(()=>finish(fail),20000);
      function finish(done){
        clearTimeout(timeout);
        worker?.removeEventListener('statechange',check);
        done();
      }
      function check(){
        if(!worker || worker.state==='redundant')finish(fail);
        else if(worker.state==='activated')finish(ok);
      }
      worker?.addEventListener('statechange',check);
      check();
    });
    $('storage').textContent='Pięć tekstów dostępnych offline na tym urządzeniu.';
  }catch{$('storage').textContent='Brak potwierdzenia zapisu offline. Pozostaw tę kartę otwartą.'}
}
install();
