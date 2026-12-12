export function arrange(item) {
  const verses = item.verses.map(lines=>lines.join('\n'));
  return {title:item.title,verses,refrain:item.refrain?.join('\n'),echo:verses[0].split('\n').slice(0,2).join(' ')};
}

const normalize = str=>str.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ł','l');

export function setupCollection(openSong){
  const $=id=>document.getElementById(id);
  let entries=[], index=[], saved=false;
  function show(){
    const term=normalize($('query').value.trim());
    const results=index.filter(row=>row.search.includes(term));
    $('results').replaceChildren();
    $('found').textContent=results.length+' z '+index.length+(results.length>24?' · Pierwsze 24 wyniki. Dopisz fragment tekstu.':'');
    for(const {item} of results.slice(0,24)){
      const button=document.createElement('button');
      button.textContent=item.title;
      button.onclick=()=>openSong({song:item.id,verse:0},arrange(item));
      $('results').append(button);
    }
  }
  function display(items){
    entries=items;
    index=items.filter(i=>i.verses?.length).map(item=>({
      item,search:normalize([item.title,...item.verses.flat(),...(item.refrain||[])].join(' '))
    }));
    $('readings').replaceChildren();
    for(const e of items.filter(i=>i.kind==='gospel')){
      const part=document.createElement('details'), title=document.createElement('summary');
      title.textContent=e.ref;
      part.append(title);
      for(const line of e.paragraphs){
        const p=document.createElement('p');p.textContent=line;part.append(p);
      }
      $('readings').append(part);
    }
    $('search').hidden=false;
    show();
  }
  $('query').oninput=show;
  $('collect').onclick=async()=>{
    $('collect').disabled=true;
    $('packStatus').textContent='Pobieranie tekstów…';
    try{
      const meta=await (await fetch('/data/pack-meta.json')).json();
      const response=await fetch(meta.url);
      if(!response.ok)throw Error();
      display(await response.json());
      $('packStatus').textContent='Teksty są dostępne do zamknięcia strony.';
      try{
        const cache=await caches.open('adesteLibrary');
        await cache.put('/adeste/library.json',new Response(JSON.stringify(entries)));
        saved=true;
        $('forget').hidden=false;
        $('packStatus').textContent='Pobrano teksty do tej przeglądarki. Możesz ich używać bez internetu.';
      } catch { $('packStatus').textContent='Brak miejsca lub dostępu do pamięci. Teksty są dostępne do zamknięcia strony.' }
    } catch { $('packStatus').textContent='Nie udało się pobrać biblioteki.'+(saved?' Zachowano poprzednią wersję.':'') }
    finally { $('collect').disabled=false }
  };
  $('forget').onclick=async()=>{
    if(!confirm('Usunąć kopię dodatkowych tekstów z tej przeglądarki? Możesz je ponownie pobrać.'))return;
    try{
      await caches.delete('adesteLibrary');
      $('forget').hidden=true;
      $('packStatus').textContent='Usunięto kopię offline. Otwarte teksty pozostaną do zamknięcia strony.';
      saved=false;
    } catch { $('packStatus').textContent='Nie można usunąć kopii. Sprawdź ustawienia przeglądarki.' }
  };
  $('collection').addEventListener('toggle',async()=>{
    if(!$('collection').open || entries.length)return;
    try{
      const copy=await caches.match('/adeste/library.json',{cacheName:'adesteLibrary'});
      if(copy && !entries.length){
        display(await copy.json());
        saved=true;
        $('forget').hidden=false;
        $('packStatus').textContent='Korzystasz z kopii na tym urządzeniu.';
      }
    } catch { /* online use remains available */ }
  });
}
