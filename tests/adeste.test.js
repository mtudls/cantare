import {test} from 'node:test';
import assert from 'node:assert/strict';
import {meetings} from '../server/adeste.js';
import {season,sun,cell,center} from '../public/adeste/season.js';
import {track} from '../public/adeste/rhythm.js';
import {CAROLS} from '../public/js/carols.js';
import {readFileSync,existsSync} from 'node:fs';

test('Adeste: Polish Advent, octave, Epiphany, Baptism, custom and Bethlehem',()=>{
  const day=(month,date,hour=12)=>season(new Date(month>=6?2026:2027,month-1,date,hour));
  assert.equal(day(11,28),'');
  assert.equal(day(11,29),'Adwent');
  assert.equal(day(12,24,15),'Adwent');
  assert.equal(day(12,24,17),'Wieczór wigilijny');
  assert.equal(day(12,25),day(1,1));
  assert.equal(day(1,2),'Boże Narodzenie');
  assert.equal(day(1,6),'Objawienie Pańskie');
  assert.equal(day(1,10),'Chrzest Pański');
  assert.equal(day(2,2),'Polska tradycja kolędowania');
  assert.equal(day(2,3),'');
  assert.equal(season(new Date(2026,5,21),true),'Betlejem');
  assert.equal(season(new Date(NaN)),'');
});

test('Adeste: sunlight follows UTC and seasons, coarse cells round trip',()=>{
  for(const [date,angle] of [['2026-06-21',23.44],['2026-12-21',-23.44],['2026-03-20',0]]){
    const [lon,lat]=sun(new Date(date+'T12:00Z'));
    assert.ok(Math.abs(lat-angle)<.65);
    assert.ok(Math.abs(lon)<3);
    assert.ok(Math.abs(sun(new Date(date+'T00:00Z'))[0])>177);
  }
  for(let id=0;id<64800;id++)assert.equal(cell(...center(id)),id);
  assert.equal(cell(-180,-90),cell(180,-90));
});
test('Adeste: guest sees only public state and accepted text, never pending text or key',()=>{
  const {handle}=meetings(()=>100);
  const a=handle({action:'create'}), b=handle({action:'create'});
  const guest={id:a.id};
  const read=()=>handle({...guest,action:'read'});
  const state={song:0,verse:0};
  assert.ok(handle({...guest,action:'show',state}).error);
  assert.equal(handle({...a,action:'show',state:{song:0,verse:12}}),null);
  const {rev}=handle({...a,action:'show',state});
  const proposal={...guest,action:'suggest',rev,text:'Nasza zwrotka'};
  assert.ok(handle(proposal).sent);
  assert.equal(handle(proposal),null);
  assert.deepEqual(read(),{state,rev,time:100,done:false});
  assert.equal(handle({...guest,action:'read',since:rev}).state,undefined);
  assert.equal(handle({...b,action:'read'}).state,null);
  const ref=handle({...a,action:'review',rev}).proposal.ref;
  assert.equal(handle({...a,action:'decide',ref,rev,approve:true}).state.variant,proposal.text);
  assert.equal(handle(proposal),null);
  handle({...a,action:'show',state:null});
  assert.equal(read().state,null);
});
test('Adeste: public light expires, meeting ends, snapshots are released',()=>{
  let now=0;
  const {handle,prune}=meetings(()=>now);
  const a=handle({action:'create'}), b=handle({action:'create'});
  const lights=()=>handle({action:'lights'}).lights;
  assert.equal(handle({...a,action:'light',cell:-1}),null);
  for(const group of [a,b])handle({...group,action:'light',cell:100});
  assert.deepEqual(lights(),[100]);
  handle({...a,action:'end'});
  assert.deepEqual(lights(),[100]);
  now+=3600001;prune();
  assert.deepEqual(lights(),[]);
  assert.equal(handle({...a,action:'read'}).error,'missing');
  assert.equal(handle({...b,action:'read'}).rev,0);
  now+=4*3600000;
  assert.equal(handle({...b,action:'read'}).error,'missing');
});
test('Adeste: inactive invites expire and new meeting budget recovers',()=>{
  let now=0;
  const {handle}=meetings(()=>now);
  const a=handle({action:'create'});
  for(let i=1;i<20;i++)assert.ok(handle({action:'create'}).id);
  assert.equal(handle({action:'create'}).error,'busy');
  now=600001;
  assert.equal(handle({...a,action:'read'}).error,'missing');
  assert.ok(handle({action:'create'}).key);
});
test('Adeste: live library uses published text, pins it across updates',()=>{
  const {handle}=meetings();
  const a=handle({action:'create'});
  const show=verse=>({...a,action:'show',state:{song:'song',verse}});
  const song={id:'song',verses:[['A'],['B']]};
  assert.equal(handle(show(0)),null);
  assert.equal(handle(show(0),()=>song).state.entry,song);
  assert.equal(handle(show(1)).state.entry,song);
});
test('Adeste: rhythmic play has a server anchor and survives loss of cues',()=>{
  const {handle}=meetings(()=>1200);
  const a=handle({action:'create'});
  const play=tempo=>handle({...a,action:'show',state:{song:0,verse:1,tempo}});
  assert.equal(play(200),null);
  const {state}=play(100);
  assert.equal(state.at,6200);
  const at=track(state);
  assert.equal(at(6199).wordIdx,-1);
  assert.equal(at(6200).wordIdx,0);
  assert.equal(at(6200+Math.ceil(CAROLS[0].verseLengthBeats*60000/CAROLS[0].bpm)).verse,2);
  assert.equal(at(9999999).done,true);
});
test('Adeste: all local files needed by the offline worker exist',()=>{
  const worker=new URL('../public/adeste/sw.js',import.meta.url);
  const source=readFileSync(worker,'utf8').split('const files = [')[1].split(']')[0];
  const files=Array.from(source.matchAll(/'([^']+)'/g),m=>m[1]);
  assert.ok(files.includes('index.html'));
  for(const file of files)assert.ok(existsSync(new URL(file,worker)),file);
});

test('Adeste: alternative season ends on Baptism and never changes the Polish default',()=>{
  const jan11=new Date(2027,0,11);
  assert.equal(season(jan11,false,'baptism'),'');
  assert.equal(season(jan11,true,'baptism'),'Betlejem');
  assert.equal(season(jan11),'Polska tradycja kolędowania');
});
test('Adeste: a conductor can wait with the QR on screen for more than ten minutes',()=>{
  let t=0;
  const {handle}=meetings(()=>t);
  const a=handle({action:'create'});
  t+=540000;
  assert.ok(handle({id:a.id,action:'keep'}).error);
  assert.equal(handle({...a,action:'keep'}).until,4*3600000);
  t+=180000;
  assert.equal(handle({...a,action:'show',state:{song:0,verse:0}}).rev,1);
});
