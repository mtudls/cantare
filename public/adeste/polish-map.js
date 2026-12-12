import borders from './poland.js';
import {cell,center,sun} from './season.js';

// Fixed extent. A coarse cell can straddle a national border.
const x=lon=>(lon-13)*50;
const y=lat=>(56-lat)*80;
export function mapPoland(canvas,select,canSelect){
  const context=canvas.getContext('2d');
  const land=new Path2D();
  for(const polygon of borders){
    polygon.forEach(([lon,lat],i)=>i?land.lineTo(x(lon),y(lat)):land.moveTo(x(lon),y(lat)));
    land.closePath();
  }
  canvas.onclick=e=>{
    if(!canSelect())return;
    const rect=canvas.getBoundingClientRect();
    const u=(e.clientX-rect.left)*canvas.width/rect.width;
    const v=(e.clientY-rect.top)*canvas.height/rect.height;
    if(context.isPointInPath(land,u,v))select(cell(13+u/50,56-v/80));
  };
  return (cells,preview)=>{
    const ctx=context;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const [lon,lat]=sun(new Date());
    const r=Math.PI/180;
    ctx.save();
    ctx.clip(land);
    for(let i=13;i<=24;i++)for(let j=48;j<=55;j++){
      const d=Math.sin((j+.5)*r)*Math.sin(lat*r)+Math.cos((j+.5)*r)*Math.cos(lat*r)*Math.cos((lon-i-.5)*r);
      const brightness=Math.max(0,Math.min(1,3*(d+.15)));
      ctx.fillStyle='hsl(199 34% '+(20+brightness*24)+'%)';
      ctx.fillRect(x(i),y(j+1),50,80);
    }
    ctx.restore();
    ctx.strokeStyle='#eac27a';ctx.lineWidth=2;ctx.stroke(land);
    for(const id of new Set([...cells,preview])){
      if(id===null)continue;
      const [a,b]=center(id);
      ctx.save();
      if(id===preview){
        ctx.strokeStyle='#fff';ctx.lineWidth=2;
        ctx.strokeRect(x(a)-25,y(b)-40,50,80);
      }
      if(cells.includes(id)){
        ctx.fillStyle='#ffdc85';ctx.shadowColor='#ffd15e';ctx.shadowBlur=22;
        ctx.beginPath();ctx.arc(x(a),y(b),8,0,Math.PI*2);ctx.fill();
      }
      ctx.restore();
    }
  };
}
