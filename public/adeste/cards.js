// The same canvas is previewed, saved and shared. No original file or EXIF
// metadata goes into the generated card.
const width = 1200;
const family = 'Georgia, "Times New Roman", serif';
const night = { bg:'#11223c', ink:'#fff3d4', gold:'#ecca82', paint:'#28466a', robe:'#663836' };
const paper = { bg:'#fff8e6', ink:'#342326', gold:'#986121', paint:'#ded6be', robe:'#efd3aa' };

function nativity(ctx, p) {
  function stroke(d, fill, weight = 3) {
    const path = new Path2D(d);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(path);
    }
    ctx.lineWidth = weight;
    ctx.strokeStyle = p.gold;
    ctx.stroke(path);
  }
  function halo(x,y,r) {
    ctx.beginPath();
    ctx.arc(x,y,r,0,Math.PI*2);
    ctx.strokeStyle=p.gold;
    ctx.lineWidth=3;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(600,0);
  ctx.lineJoin = ctx.lineCap = 'round';
  const glow = ctx.createRadialGradient(0,420,12,0,420,375);
  glow.addColorStop(0,'rgba(249,194,88,.42)');
  glow.addColorStop(1,'rgba(249,194,88,0)');
  ctx.fillStyle=glow;
  ctx.fillRect(-380,50,760,750);

  // Star and the roof of the grotto.
  stroke('M0 75 L8 116 L43 123 L8 130 L0 215 L-8 130 L-43 123 L-8 116 Z',p.gold);
  for(const direction of [-1,1]){
    ctx.save();
    ctx.scale(direction,1);
    stroke('M60 132 Q257 189 392 512 M75 156 Q258 229 372 512',null,2);
    stroke('M20 154 L86 252 M30 143 L180 222 M60 123 L245 123',null,2);
    stroke('M243 198 l4 14 12 4-12 4-4 14-4-14-12-4 12-4Z',p.gold,1);
    stroke('M305 312 l3 10 8 3-8 3-3 10-3-10-8-3 8-3Z',p.gold,1);
    ctx.restore();
  }

  // Mary, bent over the manger.
  halo(-133,284,83);
  stroke('M-301 521 Q-229 457-213 332 Q-204 236-146 229 Q-87 217-70 296 L-105 375 Q-55 412-41 521Z',p.paint);
  stroke('M-67 297 Q-123 289-140 257 Q-159 312-115 341 Q-99 354-91 334 L-83 317 L-73 316 Z',p.bg);
  stroke('M-109 301 Q-99 311-90 305 M-159 253 Q-199 315-136 397 M-207 396 Q-194 444-159 469 M-247 489 Q-192 411-175 330');
  // Joseph.
  halo(133,284,83);
  stroke('M43 521 Q70 402 105 371 L129 313 Q208 279 230 381 Q261 488 305 521Z',p.robe);
  stroke('M73 292 Q74 251 114 236 Q191 211 192 306 L160 313 Q149 399 91 393 L95 359 Q91 338 78 318 L66 319Z',p.bg);
  stroke('M76 282 Q119 270 135 252 Q160 279 159 307 M88 302 Q101 310 109 297 M86 330 Q114 344 138 304 M198 356 Q142 394 132 436 M225 420 Q192 434 172 480');
  // Child with cruciform halo, swaddling bands and manger.
  halo(0,391,65);
  stroke('M0 326 V355 M-65 391 H65');
  stroke('M-110 457 Q-42 384 35 420 Q120 428 125 457Z',p.ink);
  stroke('M-22 420 Q11 421 39 457 M49 426 L11 457 M-58 433 L-31 453',null,2);
  halo(0,391,36);
  stroke('M-19 390 q6 5 12 0 M7 390 q6 5 12 0 M-5 405 q5 4 10 0',null,2);
  stroke('M-156 457 H156 L115 496 H-115Z',p.paint);
  stroke('M-93 497 L59 546 M93 497 L-59 546 M-409 521 H-126 M126 521 H409');
  ctx.restore();
}

function wrap(ctx, text, limit) {
  const lines=[];
  for (const paragraph of text.split('\n')) {
    let line='';
    for (const word of paragraph.trim().split(/\s+/)) {
      let next=line ? line+' '+word : word;
      if (ctx.measureText(next).width>limit && line) {
        lines.push(line);
        next=word;
      }
      if (ctx.measureText(next).width<=limit) {
        line=next;
        continue;
      }
      line='';
      for(const ch of next) {
        if(ctx.measureText(line+ch).width>limit) {
          lines.push(line);
          line='';
        }
        line+=ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

function render(canvas,text,signature,p,photo) {
  const ctx=canvas.getContext('2d');
  if(!ctx) throw Error('canvas');
  let lines, size=60;
  for (;;size-=2) {
    ctx.font=size+'px '+family;
    lines=wrap(ctx,text,970);
    if (lines.length<=7 || size===40) break;
  }
  ctx.font='italic 43px '+family;
  const signed=signature ? wrap(ctx,signature,970) : [];
  const step=Math.ceil(size*1.35);
  const contentH=lines.length*step + (signed.length ? signed.length*54+42 : 0);
  const height=Math.max(360, contentH);
  const scale=photo ? Math.min(912/photo.naturalWidth,560/photo.naturalHeight) : 0;
  const imageH=photo ? Math.round(photo.naturalHeight*scale) : 0;
  canvas.width=width;
  canvas.height=620+height+imageH+170;
  ctx.fillStyle=p.bg;
  ctx.fillRect(0,0,width,canvas.height);
  ctx.strokeStyle=p.gold;
  ctx.lineWidth=3;
  ctx.strokeRect(38,38,width-76,canvas.height-76);
  ctx.lineWidth=1;
  ctx.strokeRect(50,50,width-100,canvas.height-100);
  nativity(ctx,p);
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillStyle=p.ink;
  ctx.font=size+'px '+family;
  let y=610+(height-contentH)/2;
  for (const line of lines) {
    ctx.fillText(line,600,y+step/2);
    y+=step;
  }
  ctx.fillStyle=p.gold;
  ctx.font='italic 43px '+family;
  for(const line of signed) {
    ctx.fillText(line,600,y+69);
    y+=54;
  }
  if(photo) {
    const imageW=photo.naturalWidth*scale;
    ctx.drawImage(photo,600-imageW/2,640+height,imageW,imageH);
  }
  ctx.font='29px '+family;
  ctx.fillText('adeste.art',600,canvas.height-99);
}

export function setupCards(){
  const el=id=>document.getElementById(id);
  const card=el('card'), preview=el('cardPreview'), input=el('cardPhoto');
  const save=el('save'), share=el('shareCard'), notice=el('cardNotice');
  let photo=null, file=null, revision=0, photoRevision=0, loading=false;
  let timer;
  function refresh(){
    const current=++revision;
    clearTimeout(timer);
    save.disabled=share.disabled=true;
    file=null;
    const text=el('wish').value;
    el('wishLength').textContent=text.length+' / 320';
    if (!card.open) return;
    if (text.trim().split('\n').length>14){
      notice.textContent='Na kartce zmieści się 14 wierszy. Usuń kilka podziałów tekstu.';
      preview.hidden=true;
      return;
    }
    preview.hidden=false;
    const p=card.querySelector('input[name=palette]:checked').value==='paper' ? paper : night;
    try {
      render(preview,text.trim(),el('cardSign').value.trim(),p,photo);
      notice.textContent=text.trim() ? '' : 'Wpisz własne życzenia, żeby zapisać kartkę.';
      if (!text.trim() || loading) return;
      // Prepare before tapping Share. A delayed export may consume user activation.
      timer=setTimeout(()=>preview.toBlob(blob=>{
        if (revision!==current) return;
        if(!blob){
          notice.textContent='Nie udało się przygotować obrazu. Spróbuj bez zdjęcia.';
          return;
        }
        file=new File([blob],'Adeste.png',{type:'image/png'});
        save.disabled=false;
        let canShare=false;
        try {
          canShare=!!navigator.share && !!navigator.canShare?.({files:[file]});
        } catch { /* The PNG download still works without native sharing. */ }
        el('cardShareOptions').hidden=!canShare;
        share.disabled=!canShare;
      },'image/png'),180);
    } catch {
      notice.textContent='Ta przeglądarka nie mogła przygotować kartki.';
    }
  }

  card.addEventListener('toggle',refresh);
  card.addEventListener('input',e=>{ if(e.target!==input) refresh() });
  if(card.open) refresh();
  input.onchange=async()=>{
    const source=input.files[0], version=++photoRevision;
    const hint=el('photoNotice');
    hint.textContent='';
    photo=null;
    loading=!!source;
    el('clearPhoto').hidden=!source;
    refresh();
    if(!source) return;
    const url=URL.createObjectURL(source);
    try {
      if(!/^image\/(jpeg|png|webp|heic|heif)$/.test(source.type)) throw Error('format');
      const image=new Image();
      image.src=url;
      await image.decode();
      if(version===photoRevision) photo=image;
    } catch{
      if(version===photoRevision) {
        input.value='';
        el('clearPhoto').hidden=true;
        hint.textContent='Nie udało się odczytać zdjęcia. Spróbuj użyć pliku JPG lub PNG.';
      }
    } finally {
      URL.revokeObjectURL(url);
      if(version===photoRevision){loading=false;refresh()}
    }
  };
  el('clearPhoto').onclick=()=>{input.value='';input.onchange()};
  save.onclick=()=>{
    if(!file) return;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(file);
    a.download=file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  share.onclick=async()=>{
    if(!file) return;
    try { await navigator.share({files:[file]}) }
    catch (err) {
      if(err.name!=='AbortError') notice.textContent='Zapisz obraz i udostępnij go z telefonu.';
    }
  };
}
