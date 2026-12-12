import {CAROLS,buildSongTimeline} from '../js/carols.js';
import {locate} from '../js/playhead.js';

export function track(state) {
  const carol=CAROLS[state.song];
  const timeline=buildSongTimeline(carol);
  const marker={
    startBeat:state.verse*carol.verseLengthBeats,
    startedAtServerMs:state.at, isPlaying:true,
    tempoScale:state.tempo/100, bpm:carol.bpm
  };
  return time=>{
    const {lineIdx,wordIdx,beat}=locate(timeline,marker,time);
    const line=timeline.flatLines[lineIdx];
    return {lineIdx,wordIdx,verse:line.verseIndex,line,done:beat>=timeline.totalBeats};
  };
}

// Preserve each word's position. Only replace text nodes when the verse changes.
export function singAlong(state, clock, article, label) {
  const at=track(state);
  const carol=CAROLS[state.song];
  let timer, verse=-1, line=-1, previous;
  function refresh(){
    const now=clock(), pos=at(now);
    if(pos.verse!==verse){
      verse=pos.verse;
      article.replaceChildren();
      for(const row of carol.verses[verse].lines){
        const div=document.createElement('div');
        for(const word of row.words){
          const span=document.createElement('span');
          span.textContent=word.text;
          div.append(span,' ');
        }
        article.append(div);
      }
    }
    const count=Math.ceil((state.at-now)/1000);
    const title=count>0?'Zaczynamy za '+count:pos.done?'Koniec pieśni':'Zwrotka '+(verse+1)+' z '+carol.verses.length;
    if(label.textContent!==title)label.textContent=title;
    const row=article.children[pos.line.lineIndex];
    if(line!==pos.lineIdx) {
      line=pos.lineIdx;
      const box=row.getBoundingClientRect();
      if(box.bottom>innerHeight-60 || box.top<0)row.scrollIntoView({block:'center'});
    }
    const next=row.children[pos.wordIdx];
    if(previous!==next){
      previous?.classList.remove('lit');
      next?.classList.add('lit');
      previous=next;
    }
    if(!pos.done)timer=setTimeout(refresh,document.hidden?1000:65);
  }
  refresh();
  return ()=>clearTimeout(timer);
}
