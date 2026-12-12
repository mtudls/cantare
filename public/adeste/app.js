import {setupVariants} from './variants.js';
import {meanings} from './echo.js';
import {singAlong,track} from './rhythm.js';
import {setupInstruments} from './instruments.js';
import {setupVisits} from './visits.js';
import {CAROLS} from '../js/carols.js';
import {arrange,setupCollection} from './collection.js';
import {songs} from './songs.js';
import {calendar,calendarDay,worship} from './context.js';
import {center,cell} from './season.js';
import {renderQrSvg} from '../js/qr.js';
import {setupBook} from './book.js';
import {setupCards} from './cards.js';
import {setupMemory} from './memory.js';

const $ = id=>document.getElementById(id);
const show = (id,visible)=> { $(id).hidden=!visible };
const say = text=>{ $('info').textContent=text };
const base = location.origin+'/adeste/index.html';
let today = calendar();
worship();
let extraSong;
const selectedSong=n=>typeof n==='number'?songs[n]:extraSong;
let room=null, current=null, last=null, busy=false, revision=-1;
let earth, selection=null, refreshTimer, drawPoland, lightCells=[];
let keepAlive, wake;
async function awake(){
  if(!navigator.wakeLock || document.hidden || !document.body.classList.contains('singing') || wake && !wake.released)return;
  try{
    const lock=await navigator.wakeLock.request('screen');
    if($('sing').hidden || document.hidden)await lock.release();
    else wake=lock;
  }catch{ /* Low battery can prevent wake lock. */ }
}
document.addEventListener('visibilitychange',awake);
let offset=0, stopTrack=()=>{};
const clock=()=>Date.now()+offset;
const translate=meanings($('lang'),$('meaning'),$('afterMeaning'));
const instruments=setupInstruments($('instruments'));
setupVisits($('visits'));
const host=()=>!!room?.key;
const guest=()=>!!room && !host();
const variants=setupVariants({
  send:request, meeting:()=>room,
  accept:result=>{revision=result.rev;display(result.state)}
});

function view(name){
  if(name==='home') refreshSeason();
  for(const id of ['home','library','waiting','invite','sing','echo']){
    show(id,id===name || (name==='home' && id==='library' && today));
  }
  show('again',host());
  show('exitGuest',guest());
  $('exitGuest').textContent=name==='sing'?'Opuść wspólny śpiew':'Wróć do własnego śpiewnika';
  document.body.classList.toggle('singing',name==='sing');
  $('lite').hidden=!['home','library'].includes(name);
  show('instruments',today && ['library','home','waiting'].includes(name));
  if(!host() && earth && selection!==null) {
    earth.clear();
    selection=null;
    $('publish').disabled=true;
    $('preview').textContent='';
  }
  show('end',host());
  show('pick',host());
  show('extras',['home','library','echo'].includes(name));

  $('map').open=false;
  $('mass').open=false;
  if(name==='sing')awake();
  else if(wake){wake.release().catch(()=>{});wake=null}
  const heading=$(name).querySelector('h1,h2');
  if(heading && name!=='home'){
    heading.tabIndex=-1;
    heading.focus({preventScroll:true});
  }
  window.scrollTo(0,0);
}
function report(err){
  if(err.name==='AbortError') return;
  if(err.message==='full') return say('Chwilowo brakuje miejsca na nowe spotkania. Spróbuj za kilka minut. Teksty są nadal dostępne.');
  if(err.message==='missing' && !guest()){
    $('resume').hidden=true;
    try{sessionStorage.removeItem('adeste-meeting')}catch{}
  }
  if(err.message==='missing' && host()){
    leave();
    display(null);
  }
  say(err.message==='missing' ? 'Spotkanie wygasło. Możesz otworzyć własny śpiewnik.' :
    'Nie udało się połączyć. Sprawdź internet lub skorzystaj z tekstów na tym urządzeniu.');
}
async function request(action,data={}){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),6000);
  try{
    const sent=Date.now();
    const response=await fetch('/api/adeste',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,...data}),signal:controller.signal});
    if(!response.ok) throw Error(response.status===409?'stale':response.status===429?'full':response.status===410?'missing':'unavailable');
    const result=await response.json();
    if(result.time && data.id && (action==='show' || result.rev!==revision)){
      offset=result.time-(sent+Date.now())/2;
    }
    return result;
  } catch(e){
    if(controller.signal.aborted) throw Error('timeout');
    throw e;
  } finally {clearTimeout(timeout)}
}
async function operation(task){
  if(busy) return;
  busy=true;
  say('');
  try {await task()} catch(e){report(e)} finally {busy=false}
}

function sustain(){
  clearInterval(keepAlive);
  const active=room;
  async function check(){
    if(document.hidden || room!==active)return;
    try{
      const data=await request('keep',active);
      if(room===active && data.until-Date.now()<15*60000){
        say('Spotkanie zakończy się za mniej niż 15 minut. Możecie dokończyć z własnych śpiewników.');
      }
    }catch(error){
      if(room===active && error.message==='missing')report(error);
    }
  }
  keepAlive=setInterval(check,3*60000);
}
function invite(){
  const url=base+'#'+room.id;
  view('invite');
  try { $('qr').innerHTML=renderQrSvg(url,{fg:'#101c30',bg:'#fff'}) }
  catch { $('qr').textContent='Adres jest za długi na kod QR. Udostępnij link.' }
  $('send').onclick=()=>share('Zapraszam do wspólnego śpiewania w Adeste.',url);
}
async function share(text,url){
  try{
    if(navigator.share) await navigator.share({text,url});
    else if(navigator.clipboard){
      await navigator.clipboard.writeText(text+' '+url);
      say('Link z treścią skopiowany. Możesz wkleić go do wiadomości.');
    } else prompt('Skopiuj wiadomość',text+' '+url);
  }catch(e){if(e.name!=='AbortError') prompt('Skopiuj wiadomość',text+' '+url)}
}
const startMeeting=()=>operation(async()=>{
  room=await request('create');
  $('resume').hidden=true;
  try {sessionStorage.setItem('adeste-meeting',JSON.stringify(room))} catch {}
  last=null;
  sustain();
  invite();
});
$('recommend').onclick=()=>share('Polecam Adeste, rodzinny śpiewnik.',base);
$('ready').onclick=()=>view('library');
$('again').onclick=invite;
$('lite').onclick=()=>{
  const lite=document.body.classList.toggle('lite');
  if(lite)$('map').open=false;
  $('lite').textContent=lite?'Pełny widok':'Sam śpiewnik';
  $('lite').setAttribute('aria-pressed',String(lite));
  say(lite?'Widać tylko śpiewnik i zaproszenia. Pozostałe narzędzia wrócą w pełnym widoku.':'');
};
function stop(){
  variants(null,revision);
  stopTrack();
  instruments.stop();
}
function echo(){
  stop();
  worship();
  translate(last || {});
  $('echoName').textContent=last && selectedSong(last.song).advent?'Echo pieśni':'Echo kolędy';
  $('reflection').textContent=last?selectedSong(last.song).echo:'Dziękujemy za wspólny czas.';
  view('echo');
}
function display(state){
  stop();
  current=state;
  if(!state) return view(guest()?'waiting':host()?'library':'home');
  last=state;
  if(state.entry) extraSong=arrange(state.entry);
  const {song,verse}=state, s=selectedSong(song);
  $('num').textContent='Zwrotka '+(verse+1)+' z '+s.verses.length;
  $('title').textContent=s.title;
  $('verse').lang=song===5 && !state.variant?'la':'pl';
  const text=state.variant||s.verses[verse].trim();
  variants(state,revision,text);
  $('verse').textContent=text+(s.refrain?'\n\n'+s.refrain:'');
  show('translation',translate(state));
  $('translation').open=false;
  show('controls',!guest());
  $('prev').disabled=!verse;
  $('next').textContent=verse+1<s.verses.length?'Następna zwrotka':host()?'Koniec pieśni':'Echo pieśni';
  show('timing',!state.variant && !guest() && typeof song==='number' && !!CAROLS[song]);
  $('play').textContent=state.tempo?'Zatrzymaj na bieżącej zwrotce':'Śpiewaj w rytmie od tej zwrotki';
  $('tempo').parentElement.hidden=!!state.tempo;
  show('controls',!guest() && !state.tempo);
  view('sing');
  if(state.tempo){
    stopTrack=singAlong(state,clock,$('verse'),$('num'));
    instruments.sync(state,clock);
  }
}
function lead(state){
  return operation(async()=>{
    if(host()){
      const result=await request('show',{...room,state});
      revision=result.rev;
      state=result.state;
    }
    else if(state?.tempo)state.at=clock()+3000;
    display(state);
  });
}
$('tempo').oninput=()=>{$('percent').textContent=$('tempo').value+'%'};
$('play').onclick=()=>{
  const {song,verse,tempo}=current;
  if(tempo)lead({song,verse:track(current)(clock()).verse});
  else lead({song,verse,tempo:Number($('tempo').value)});
};
$('prev').onclick=()=>lead({song:current.song,verse:current.verse-1});
$('next').onclick=()=>{
  if(current.verse+1<selectedSong(current.song).verses.length) lead({song:current.song,verse:current.verse+1});
  else if(host()) lead(null);
  else echo();
};
$('return').onclick=()=>lead(null);
$('back').onclick=()=>display(null);
$('end').onclick=()=>operation(async()=>{
  if(!confirm('Zakończyć śpiew dla wszystkich i przejść do Echa kolędy?')) return;
  await request('end',room);
  leave();
  echo();
});
function leave(){
  clearInterval(keepAlive);
  if(host())try{sessionStorage.removeItem('adeste-meeting')}catch{}
  room=null;
  revision=-1;
  history.replaceState(null,'',base+location.search);
  show('manual',false);
  say('');
}
$('exitGuest').onclick=()=>{
  if(guest() && !confirm('Opuścić wspólny śpiew? Możesz wrócić przez otrzymane zaproszenie.'))return;
  leave();display(null);
};
$('manual').onclick=()=>{
  if(guest())return $('exitGuest').click();
  leave();display(null);
};
async function follow(){
  if(!guest())return;
  try{
    if(document.hidden)return;
    const r=await request('read',{id:room.id,since:revision});
    if(!guest())return;
    say('');
    show('manual',false);
    if(r.done){
      if(r.state){
        last=r.state;
        if(last.entry)extraSong=arrange(last.entry);
      }
      leave();echo();return;
    }
    if(revision!==r.rev){
      revision=r.rev;
      display(r.state);
    }
  } catch(e){
    if(!guest())return;
    report(e);
    show('manual',true);
    if(e.message==='missing'){
      leave();
      if(last){
        echo();
        say('Spotkanie nie jest już dostępne. Zostały słowa ostatniej pieśni.');
      }else{
        display(null);
        say('Zaproszenie wygasło. Poproś prowadzącego o nowy kod QR.');
      }
      return;
    }
  } finally {if(guest())setTimeout(follow,1100)}
}

function refreshSeason(){
  const day=calendarDay();
  if(today===day || room)return;
  today=day;
  library();
}

// Keep the open page and all drafts. Never reload while a group is singing.
function refreshWhenIdle(){
  if(document.hidden)return;
  worship();
  if($('home').hidden || room || calendarDay()===today)return;
  refreshSeason();
  show('library',!!today);
  show('instruments',!!today);
}
document.addEventListener('visibilitychange',refreshWhenIdle);
window.addEventListener('pageshow',refreshWhenIdle);
setInterval(refreshWhenIdle,60000);

const initialInvite=$('create').textContent, initialNote=$('explain').textContent;
function library(){
  document.body.classList.toggle('advent',today==='Adwent');
  $('songs').replaceChildren();
  $('create').textContent=initialInvite;
  $('explain').textContent=initialNote;
  $('create').onclick=startMeeting;
  for(const id of ['card','book','map','visits','event']) show(id,!!today);
  if(today)$('manual').textContent='Opuść spotkanie i otwórz zapisane teksty';
  $('season').textContent=today || 'Poza sezonem · podgląd';
  $('heading').textContent=today==='Adwent'?'Pieśni adwentowe i kolędy':'Śpiewnik rodzinny';
  const order=today==='Adwent'?[7,6,5,3,2,1,0,4]:[5,3,2,1,0,4,7,6];
  for(const song of order){
    const button=document.createElement('button');
    button.textContent=songs[song].title;
    button.onclick=()=>lead({song,verse:0});
    $('songs').append(button);
  }
  if(!today){
    $('create').textContent='Zobacz pierwszą zwrotkę Adeste fideles';
    $('create').onclick=()=>{display({song:5,verse:0});show('controls',false);show('manual',true);$('manual').textContent='Zamknij podgląd'};
    $('explain').textContent='Wspólny śpiew wróci w Adwencie. Twoje nagrania są dostępne przez cały rok.';

  }
}
function degrees(value,axis){
  const suffix=axis==='lat'?(value>0?'północnej':'południowej'):(value>0?'wschodniej':'zachodniej');
  return Math.abs(value).toLocaleString('pl-PL')+'° '+suffix;
}
function describe(id){
  const [x,y]=center(id);
  return 'Pole '+id+' · środek na '+degrees(y,'lat')+' szerokości i '+degrees(x,'lon')+' długości.';
}
function coordinates(polish){
  for(const [id,axis,low,high,start] of [
    ['latitude','lat',polish?49:-90,polish?55:90,51.5],
    ['longitude','lon',polish?14:-180,polish?25:180,19.5]
  ]){
    const select=$(id);
    select.replaceChildren();
    for(let i=low+.5;i<high;i++)select.add(new Option(degrees(i,axis),i));
    select.value=String(start);
  }
  $('coords').onclick=()=>earth.focus(cell(Number($('longitude').value),Number($('latitude').value)));
}
async function updateLights(){
  try{
    const {lights}=await request('lights');
    lightCells=lights;
    show('areas',lights.length);
    $('areaList').replaceChildren(...lights.map(id=>{
      const li=document.createElement('li');
      li.textContent=describe(id);
      return li;
    }));
    earth.update(lights);
    drawPoland?.(lights,selection);
    $('lights').textContent=lights.length?'Światła z ostatniej godziny.':'Obecnie nie ma opublikowanych świateł.';
  }catch{
    show('areas',false);
    lightCells=[];
    earth.update([]);
    drawPoland?.([],selection);
    $('lights').textContent='Nie udało się pobrać świateł. Glob nadal pokazuje dzień i noc.';
  }
}
$('map').ontoggle=async()=>{
  clearInterval(refreshTimer);
  if(!$('map').open)return;
  if(!earth){
    let modules;
    try{ modules=await Promise.all([import('./globe.js'),import('./polish-map.js')]) }
    catch{ $('lights').textContent='Nie udało się pobrać mapy. Otwórz ją ponownie po odzyskaniu połączenia.';return }
    const [{globe},{mapPoland}]=modules;
    drawPoland=mapPoland($('plMap'), id=>earth.pick(id),host);
    function region(polish){
      coordinates(polish);
      if(selection!==null){
        earth.clear();
        selection=null;
        $('publish').disabled=true;
        $('preview').textContent='Wybierz obszar na tej mapie.';
      }
      show('earth',!polish);
      show('plMap',polish);
      show('turn',!polish);
      show('middle',!polish);
      $('world').setAttribute('aria-pressed',String(!polish));
      $('poland').setAttribute('aria-pressed',String(polish));
      drawPoland(lightCells,selection);
    }
    $('world').onclick=()=>region(false);
    $('poland').onclick=()=>region(true);
    earth=globe($('earth'),id=>{
      selection=id;
      drawPoland(lightCells,id);
      const [x,y]=center(id);
      $('preview').textContent='Podgląd. '+describe(id);
      $('latitude').value=String(y);
      $('longitude').value=String(x);
      $('publish').disabled=false;
    },host);
    for(const [id,x,y] of [['west',-15,0],['east',15,0],['north',0,10],['south',0,-10]]) $(id).onclick=()=>{
      earth.move(x,y);
      if(host()){
        earth.clear();
        selection=null;
        $('publish').disabled=true;
        $('preview').textContent='Środek widoku. '+describe(earth.position());
      }
    };
    $('middle').onclick=()=>earth.select();
    region(false);
  }
  if(!$('map').open)return;
  await updateLights();
  if($('map').open)refreshTimer=setInterval(()=>{if(!document.hidden)updateLights()},60000);
};
function light(cell){
  if(!host())return;
  operation(async()=>{
    await request('light',{...room,cell});
    $('preview').textContent=cell===null?'Wasze światło zgasło.':'Wasze światło jest widoczne na globie.';
    selection=null;
    $('publish').disabled=true;
    earth.clear();
    await updateLights();
  });
}
$('publish').onclick=()=>light(selection);
$('remove').onclick=()=>light(null);

library();
say('');
const id=location.hash.slice(1);
if(/^[\w-]{24}$/.test(id)){
  room={id};
  view('waiting');
  follow();
}else {
  view('home');
  if(id)say('Niepełny adres zaproszenia. Zeskanuj ponownie kod QR prowadzącego.');
  let saved;
  try {saved=JSON.parse(sessionStorage.getItem('adeste-meeting'))} catch {}
  if(today && saved?.key && saved.id){
    $('resume').hidden=false;
    $('resume').onclick=()=>operation(async()=>{
      const snapshot=await request('read',{id:saved.id});
      if(snapshot.done){
        try{sessionStorage.removeItem('adeste-meeting')}catch{}
        $('resume').hidden=true;
        return say('To spotkanie zostało zakończone.');
      }
      room=saved;
      sustain();
      revision=snapshot.rev;
      $('resume').hidden=true;
      display(snapshot.state);
    });
  }
}
window.addEventListener('hashchange',()=>{
  const next=location.hash.slice(1);
  if(next===room?.id)return;
  const previous=guest()?'#'+room.id:'';
  if(!/^[\w-]{24}$/.test(next) || !confirm('Otworzyć nowe zaproszenie? Niezapisane szkice zostaną utracone.')){
    history.replaceState(null,'',base+location.search+previous);
    return;
  }
  location.reload();
});
setupCollection((state,entry)=>{extraSong=entry;lead(state)});
setupBook(songs);
setupCards();
setupMemory($('memory'));
async function offline(){
  try {
    const reg=await navigator.serviceWorker.register('./sw.js');
    if(!reg.active){
      const worker=reg.installing||reg.waiting;
      await new Promise((ok,fail)=>{
        const check=()=>{
          if(worker.state==='activated')ok();
          else if(worker.state==='redundant')fail();
        };
        worker.addEventListener('statechange',check);
        check();
      });
    }
    $('offline').textContent='Teksty są dostępne offline. Wspólne prowadzenie wymaga internetu.';
  } catch { $('offline').textContent='Nie potwierdzono zapisu offline. Zachowaj wydruk.' }
}
offline();
