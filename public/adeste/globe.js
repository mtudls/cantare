import land from './land.js';
import {cell,center,sun} from './season.js';
const rad=Math.PI/180;
const {sin,cos,asin,atan2,sqrt}=Math;
function mask(){
  const m=document.createElement('canvas');
  m.width=720; m.height=360;
  const ctx=m.getContext('2d');
  for(const polygon of land){
    ctx.beginPath();
    for(const [x,y] of polygon) ctx.lineTo(360+2*x,180-2*y);
    ctx.fill();
  }
  return ctx.getImageData(0,0,720,360).data;
}
export function globe(canvas,onPick,canSelect){
  const texture=mask(), ctx=canvas.getContext('2d');
  const r=canvas.width/2;
  let lng=19.5,lat=51.5,lights=[],picked=null;
  function inverse(x,y){
    if(x*x+y*y>1) return null;
    const z=sqrt(Math.max(0,1-x*x-y*y)), a=lat*rad;
    return [lng+atan2(x,z*cos(a)-y*sin(a))/rad,asin(Math.min(1,Math.max(-1,y*cos(a)+z*sin(a))))/rad];
  }
  let cache, cacheKey;
  function surface(){
    const [lon,dec]=sun(new Date());
    const pixels=ctx.createImageData(2*r,2*r);
    for(let i=0;i<4*r*r;i++){
      const pt=inverse((i%(2*r)+.5)/r-1,1-(Math.floor(i/(2*r))+.5)/r);
      if(!pt) continue;
      const [x,y]=pt;
      const ground=texture[4*(720*Math.min(359,Math.floor(180-2*y))+Math.floor((1080+x*2)%720))+3]/255;
      const altitude=sin(y*rad)*sin(dec*rad)+cos(y*rad)*cos(dec*rad)*cos((x-lon)*rad);
      const day=Math.min(1,Math.max(0,(altitude+.1)*4))*.45+Math.max(0,altitude)*.55;
      const k=i*4, glow=22*Math.exp(-Math.abs(altitude)*18);
      pixels.data[k]=10+day*36+ground*(14+day*87)+glow;
      pixels.data[k+1]=26+day*75+ground*(17+day*41)+glow*.6;
      pixels.data[k+2]=48+day*80+ground*(12-day*34);
      pixels.data[k+3]=255;
    }
    return pixels;
  }
  function draw(){
    const key=[lng,lat,Math.floor(Date.now()/60000)].join('/');
    if(key!==cacheKey){cache=surface();cacheKey=key}
    ctx.putImageData(cache,0,0);
    if(canSelect()){
      ctx.strokeStyle='#ffffff88';ctx.lineWidth=1;
      ctx.beginPath();ctx.arc(r,r,6,0,Math.PI*2);ctx.stroke();
    }
    for(const id of new Set([...lights,picked])){
      if(id===null) continue;
      const [x,y]=center(id), b=y*rad,a=lat*rad,d=(x-lng)*rad;
      if(sin(a)*sin(b)+cos(a)*cos(b)*cos(d)<=0)continue;
      const u=r*(1+cos(b)*sin(d)),v=r*(1-sin(b)*cos(a)+cos(b)*cos(d)*sin(a));
      ctx.save();
      ctx.fillStyle='#ffedab';ctx.shadowColor='#ffad39';ctx.shadowBlur=14;
      ctx.beginPath();ctx.arc(u,v,4,0,7);if(lights.includes(id))ctx.fill();
      if(id===picked){ctx.strokeStyle='white';ctx.lineWidth=2;ctx.beginPath();ctx.arc(u,v,11,0,7);ctx.stroke()}
      ctx.restore();
    }
  }
  function pick(id){picked=id;onPick(id);draw()}
  draw();
  function move(dx,dy){
    lng=((lng+dx+540)%360)-180;
    lat=Math.max(-85,Math.min(85,lat+dy));
    draw();
  }
  let start, dragged=false;
  canvas.onpointerdown=e=>{
    start=[e.clientX,e.clientY];dragged=false;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointerup=e=>{
    if(!start)return;
    const dx=e.clientX-start[0],dy=e.clientY-start[1];
    if(Math.hypot(dx,dy)>8){
      dragged=true;
      move(-dx*140/canvas.clientWidth,dy*120/canvas.clientHeight);
    }
    start=null;
  };
  canvas.onclick=e=>{
    if(!canSelect() || dragged)return;
    const box=canvas.getBoundingClientRect();
    const pt=inverse(2*(e.clientX-box.left)/box.width-1,1-2*(e.clientY-box.top)/box.height);
    if(pt) pick(cell(...pt));
  };
  return {
    pick,
    focus(id){
      [lng,lat]=center(id);
      pick(id);
    },
    position(){return cell(lng,lat)},
    move,
    clear(){picked=null;draw()},
    select(){pick(cell(lng,lat))},
    update(items){lights=items;draw()}
  };
}
