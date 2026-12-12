import {season} from './season.js';
const $=id=>document.getElementById(id);
export function calendarDay(){
  const q=new URL(location.href).searchParams;
  return season(new Date(),q.get('place')==='bethlehem',q.get('until'));
}

export function calendar(){
  const url=new URL(location.href);
  const bethlehem=url.searchParams.get('place')==='bethlehem';
  const end=url.searchParams.get('until') || '0202';
  const day=calendarDay();

  if(bethlehem) $('bethlehem').checked=true;
  $('until').value=end==='baptism'?'baptism':'0202';
  $('apply').onclick=()=>{
    url.search='';
    if($('bethlehem').checked)url.searchParams.set('place','bethlehem');
    if($('until').value==='baptism')url.searchParams.set('until','baptism');
    location.href=url.toString();
  };
  return day;
}
export function worship(){
  const current=new Date();
  const day=(current.getMonth()+1)*100+current.getDate();
  $('mass').hidden=day!==1224 && day!==1225;
  $('massTime').oninput=()=>{
    const [h,m]=$('massTime').value.split(':').map(Number);
    const earlier=((h+23)%24).toString().padStart(2,'0');
    $('fasting').textContent=Number.isInteger(m)?
      'Dla zapasu możesz zacząć post o '+earlier+':'+String(m).padStart(2,'0')+
      (h===0?' poprzedniego dnia.':'.')+' To godzina przed rozpoczęciem Mszy. Wymaganą godzinę liczymy przed przyjęciem Komunii.':'';
  };
  $('town').oninput=()=>{
    const town=$('town').value.trim();
    const url=new URL('https://www.google.com/search');
    url.searchParams.set('q','Pasterka '+current.getFullYear()+' ogłoszenia parafialne '+town);
    $('find').hidden=!town;
    $('find').href=url.toString();
    $('find').textContent='Szukaj w Google · '+town;
  };
}
