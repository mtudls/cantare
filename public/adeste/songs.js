import {CAROLS} from '../js/carols.js';
const echoes = [
  'Maryja i Józef czuwają przy Dziecku. Kto dziś czuwa nad Tobą?',
  'Pasterze wyruszyli razem. Czyj głos rozpoznajesz pośród śpiewających?',
  '„Ma granice Nieskończony”. Bóg pozwolił, by ludzkie ramiona stały się Jego domem.',
  'Pasterze przynieśli muzykę. Jaki dar sprawił Ci dziś radość?',
  'Spróbuj usłyszeć tę kołysankę tak, jakby śpiewała ją Maryja.'
];
export const songs=CAROLS.map((c,i)=>({
 title:c.title, echo:echoes[i], verses:c.verses.map(v=>v.lines.map(l=>l.words.map(w=>w.text).join(' ')).join('\n'))
}));
songs.push({
 title:'Adeste fideles',echo:'Któż nie odwzajemniłby miłości Temu, który tak nas ukochał?',
 verses:[`Adeste, fideles, laeti triumphantes,
venite, venite in Bethlehem.
Natum videte Regem angelorum.`,`Pro nobis egenum et foeno cubantem
piis foveamus amplexibus.
Sic nos amantem quis non redamaret?`],
 refrain:'Venite, adoremus,\nvenite, adoremus,\nvenite, adoremus Dominum.',
},{
 title:'Spuśćcie nam na ziemskie niwy', advent:true,echo:'Na co czekasz w ciszy tego Adwentu?',
 verses:[`Spuśćcie nam na ziemskie niwy
Zbawcę z niebios, obłoki!
Świat przez grzechy nieszczęśliwy
wołał w nocy głębokiej.
Gdy wśród przekleństwa od Boga
czart panował, śmierć i trwoga,
a ciężkie przewinienia
zamkły bramy zbawienia.`]
},{
 title:'Archanioł Boży Gabriel', advent:true,echo:'Bóg czeka na odpowiedź Maryi. Jest w tym tyle zaufania.',
 verses:[`Archanioł Boży Gabriel,
posłan do Panny Maryjej,
z majestatu Trójcy Świętej,
tak sprawował poselstwo k Niej.`,
`Zdrowaś, Panno, łaskiś pełna,
Pan jest z Tobą, to rzecz pewna.
Szczęsnaś Ty, błogosławiona,
między niewiastami sławiona.`]
});
