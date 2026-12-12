const words = {
  pl:['Polski','Przyjdźcie, wierni, radośni i pełni triumfu. Chodźcie do Betlejem. Zobaczcie nowo narodzonego Króla aniołów.',
    'Tego, który dla nas stał się ubogi i leży na sianie, otoczmy czułym uściskiem. Któż nie odwzajemniłby takiej miłości?',
    'Przyjdźcie, oddajmy pokłon Panu.'],
  en:['English','Come, faithful ones, joyful and triumphant. Come to Bethlehem. See the newborn King of angels.',
    'Let us tenderly embrace the One who became poor for us and lies on the hay. Who could fail to love Him in return?',
    'Come, let us adore the Lord.'],
  es:['Español','Venid, fieles, alegres y triunfantes. Venid a Belén. Mirad al Rey de los ángeles que acaba de nacer.',
    'Abracemos con ternura a quien se hizo pobre por nosotros y yace sobre el heno. ¿Quién no correspondería a tanto amor?',
    'Venid, adoremos al Señor.'],
  it:['Italiano','Venite, fedeli, lieti e trionfanti. Venite a Betlemme. Guardate il Re degli angeli appena nato.',
    'Stringiamo con tenerezza Colui che per noi si è fatto povero e giace sul fieno. Chi non ricambierebbe un simile amore?',
    'Venite, adoriamo il Signore.'],
  fr:['Français','Venez, fidèles, dans la joie et le triomphe. Venez à Bethléem. Voyez le Roi des anges qui vient de naître.',
    'Embrassons avec tendresse Celui qui pour nous s’est fait pauvre et repose sur le foin. Qui ne répondrait à tant d’amour ?',
    'Venez, adorons le Seigneur.'],
  de:['Deutsch','Kommt, ihr Gläubigen, voll Freude und Jubel. Kommt nach Bethlehem. Seht den neugeborenen König der Engel.',
    'Lasst uns den zärtlich umarmen, der für uns arm geworden ist und auf Heu liegt. Wer würde solche Liebe nicht erwidern?',
    'Kommt, lasst uns den Herrn anbeten.']
};

export function meanings(select,main,after){
  for(const [code,[name]] of Object.entries(words))select.add(new Option(name,code));
  select.value=(navigator.languages||[]).map(l=>l.split('-')[0]).find(code=>Object.hasOwn(words,code))||'pl';
  let active=null;
  function refresh(){
    if(!active)return;
    const source=words[select.value];
    const text=source[active.verse+1]+' '+source[3];
    for(const element of [main,after]){
      element.lang=select.value;
      element.textContent=text;
    }
  }
  select.onchange=refresh;
  return state=>{
    active=state.song===5 && !state.variant?state:null;
    after.hidden=!active;
    refresh();
    return !!active;
  };
}
