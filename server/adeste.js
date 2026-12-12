import {randomBytes} from 'node:crypto';
import {songs} from '../public/adeste/songs.js';
import {CAROLS} from '../public/js/carols.js';

const token = () => randomBytes(18).toString('base64url');
const hour = 3600000;
const unavailable = {error:'missing'};
const full = {error:'busy'};

function makeState(input, time, lookup, previous) {
  const {song, verse, tempo} = input || {};
  if(typeof song==='string' && song.length>0){
    const row=previous?.song===song ? previous.entry : lookup?.(song);
    if(!row || !Number.isInteger(verse) || !row.verses[verse])return;
    return {song,verse,entry:row};
  }
  if (!Number.isInteger(song) || !Number.isInteger(verse) || !songs[song]?.verses[verse]) return;
  if (tempo === undefined) return {song, verse};
  if (!CAROLS[song] || !Number.isInteger(tempo) || tempo < 75 || tempo > 125) return;
  return {song, verse, tempo, at:time + 5000};
}

// One process, no member records. The join URL never carries the conductor key.
export function meetings(now = Date.now) {
  const groups = new Map();
  let credits = 20, last = now();
  function prune() {
    for (const [id, g] of groups) {
      if (g.until <= now()) groups.delete(id);
      else if (g.lit <= now()) delete g.cell;
    }
  }
  function handle(body, lookup) {
    const {action, id, key, state, cell} = body || {};
    const time = now();
    if (action === 'lights') {
      prune();
      const active = [...groups.values()].filter(g=>g.lit>time).map(g=>g.cell);
      return {lights:[...new Set(active)].sort((a,b)=>a-b)};
    }
    if (action === 'create') {
      // Global burst budget. No IP, cookie or device fingerprint.
      credits = Math.min(20, credits + Math.max(0,time-last)/2000);
      last = time;
      if (credits < 1) return full;
      credits--;
      prune();
      if (groups.size >= 300) return full;
      const id = token(), key = token();
      groups.set(id,{key,until:time+hour/6,limit:time+4*hour,rev:0,state:null});
      return {id,key};
    }
    const group = groups.get(id);
    if (!group || group.until<=time) return unavailable;
    const manual=group.state && !group.state.tempo && group.rev===body.rev && !group.done;
    if(action==='suggest'){
      if(!manual || group.proposal || typeof body.text!=='string')return null;
      const text=body.text.trim();
      if(!text || text.length>900 || text.split('\n').length>24)return null;
      group.proposal={text,ref:token()};
      return {sent:true};
    }
    if (action !== 'read') {
      if (key !== group.key || group.done) return unavailable;
      if(action==='keep'){
        group.until=Math.min(group.limit,Math.max(group.until,time+hour/6));
        return {until:group.limit};
      }
      if(action==='review')return manual?{proposal:group.proposal}:null;
      if(action==='decide'){
        if(!manual || !group.proposal || group.proposal.ref!==body.ref)return null;
        if(body.approve===true){
          group.state.variant=group.proposal.text;
          group.rev++;
        }
        delete group.proposal;
      } else if (action === 'light') {
        if (cell !== null && (!Number.isInteger(cell) || cell<0 || cell>=64800)) return null;
        group.cell=cell;
        group.lit=cell===null ? 0 : time+hour;
        group.until=group.limit;
      } else if (action === 'show') {
        const next = state===null ? null : makeState(state,time,lookup,group.state);
        if (next === undefined) return null;
        delete group.proposal;
        group.state=next;
        group.until=group.limit;
        group.rev++;
      } else if (action === 'end') {
        group.done=true;
        delete group.proposal;
        group.lit=0;
        delete group.cell;
        delete group.key;
        group.rev++;
        group.until=time+60000;
      } else return null;
    }
    return {rev:group.rev,state:body.since===group.rev && !group.done ? undefined : group.state,done:!!group.done,time};
  }
  return {handle,prune};
}
const live=meetings();
setInterval(live.prune,60000).unref();
export async function adeste(req,res,read,lookup) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','application/json');
  if (req.method==='POST' && /^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) {
    try {
      const body=await read(req,8192);
      const result=live.handle(body,lookup);
      if(!result && ['suggest','review','decide'].includes(body?.action)){
        res.writeHead(409);
        return res.end('{"error":"stale"}');
      }
      if (result) {
        res.statusCode=result===full?429:result===unavailable?410:200;
        return res.end(JSON.stringify(result));
      }
    } catch { /* malformed or interrupted request */ }
  }
  res.writeHead(400);
  res.end('{}');
}
