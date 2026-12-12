// Family songbook. All text stays in the document unless local storage is selected.
const storageKey = 'adeste.book.v1';
const repeatOptions = ['raz', '2 razy', '3 razy', '4 razy'];
const byId = id => document.getElementById(id);
function tag(name, text = '', cls = '') {
  const node = document.createElement(name);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

// A liturgical refrain may already be included in every verse of a timed song.
function arranged(song) {
  const verses = song.verses.map(v => v.trim().split('\n'));
  const [first, ...others] = verses;
  let length = 0;
  if (!song.refrain && others.length) {
    while (length + 1 < first.length && others.every(v =>
      v.length > length + 1 && v.at(-length-1) === first.at(-length-1))) length++;
  }
  const refrain = song.refrain || first.slice(first.length-length).join('\n');
  // Keep the editorial accent sparse. The singer can remove it in the local copy.
  const accent = line => line.replace(
    /Boży Syn|Bóg się wam rodzi|Ma granice Nieskończony|Słowo Ciałem się stało|Chwała na wysokości|Lulajże, Jezuniu|Regem angelorum|Sic nos amantem quis non redamaret|Zbawcę z niebios|Pan jest z Tobą/u,
    '**$&**'
  );
  return {
    verses: verses.map(v => accent(v.slice(0, v.length-length).join('\n'))),
    refrain: accent(refrain)
  };
}

// A single, editable form of emphasis, without accepting HTML.
function lyrics(text) {
  const p = tag('p');
  const chunks = text.trim().split(/\*\*([^*\n]+)\*\*/u);
  chunks.forEach((s,i) => p.append(i%2 ? tag('strong',s) : s));
  return p;
}

function heading(title) {
  const h = tag('h2');
  h.setAttribute('aria-label', title);
  const initial = tag('span', '', 'book-initial');
  // Fixed woodcut, with ink hatching, a star and four flowering branches.
  initial.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke="currentColor">
    <rect x="1" y="1" width="98" height="98" stroke-width="2"/>
    <rect x="5" y="5" width="90" height="90"/>
    ${[0,90,180,270].map(deg => `<g transform="rotate(${deg} 50 50)">
      <path d="M8 44Q9 23 24 20T44 8Q28 8 20 24T8 44Z"/>
      <path d="M12 12L15 25M20 13L15 19M12 12L25 15 19 18Z"/>
      <path d="M9 33Q17 16 31 11M20 23Q12 23 9 18Q16 18 20 23M21 21Q30 19 29 24Q22 26 21 21Z"/>
      <path fill="currentColor" d="M50 5L52 9 57 11 52 13 50 18 48 13 43 11 48 9Z"/>
    </g>`).join('')}
  </svg>`;
  initial.append(tag('span',title[0]));
  const name = tag('span');
  name.append(initial, title.slice(1));
  name.setAttribute('aria-hidden','true');
  h.append(name);
  return h;
}

function ornament() {
  const end = tag('div','','book-ending');
  end.innerHTML = `<svg viewBox="0 0 220 34" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M110 0l2 14 12 3-12 2-2 15-2-15-12-2 12-3Z" fill="currentColor"/>
    ${['','translate(220 0) scale(-1 1)'].map(transform => `<g transform="${transform}">
      <path d="M0 17H78C87 17 89 13 89 10Q89 4 82 7T82 13M21 20H80Q94 20 94 27Q94 33 88 31T90 25"/>
      <path d="M72 17Q58 16 55 6Q65 7 72 17M66 20Q51 19 44 26Q57 28 66 20M51 17Q42 18 37 10Q48 12 51 17"/>
      <path d="M60 10L72 17M64 20L47 25M48 20L55 24M40 12L49 17"/>
    </g>`).join('')}
  </svg>`;
  return end;
}

function action(text, label, handler) {
  const button = tag('button', text);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.onclick = handler;
  return button;
}

function check(label, checked) {
  const input = tag('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.setAttribute('aria-label', label);
  return input;
}

function orderControls(name, move) {
  const arrows = tag('div', '', 'book-arrows');
  const up = action('↑', name+' wyżej', () => move(-1));
  const down = action('↓', name+' niżej', () => move(1));
  arrows.append(up,down);
  return arrows;
}

function editor(container, text, label, refresh, draft) {
  const field = tag('div','','book-part');
  const controls = tag('div','','book-part-controls');
  const enabled = check('Uwzględnij '+label, draft?.enabled ?? true);
  const include = tag('label');
  include.append(enabled, ' '+label);
  const count = tag('select');
  count.setAttribute('aria-label', label+' – liczba wykonań');
  repeatOptions.forEach((value,i) => count.add(new Option(value,String(i+1))));
  if (Number.isInteger(draft?.count) && draft.count >= 1 && draft.count <= 4) {
    count.value = String(draft.count);
  }
  controls.append(include, count);
  const input = tag('textarea');
  input.setAttribute('aria-label', label+' – słowa');
  input.maxLength = 2000;
  input.value = typeof draft?.text === 'string' ? draft.text.slice(0,input.maxLength) : text;
  input.rows = Math.min(7,Math.max(3,input.value.split('\n').length));
  const restore = action('Przywróć tekst', 'Przywróć tekst – '+label, () => {
    input.value = text;
    refresh();
    input.focus();
  });
  const commands = tag('div','','book-tools');
  commands.append(restore);
  field.append(controls,input,commands);
  container.append(field);
  return {
    field, commands, enabled, input,
    value: () => ({text:input.value,enabled:enabled.checked,count:Number(count.value)})
  };
}

function piece(song, refresh, reorder, draft) {
  const root = tag('div','','book-row');
  const chosen = check('Dodaj do śpiewnika – '+song.title,!!draft?.chosen);
  const body = tag('details');
  const title = tag('summary', song.title);
  const controls = orderControls(song.title, offset => reorder(root,offset));
  const help = tag('p','Podwójne gwiazdki wyróżniają słowa w druku. Możesz je usunąć albo wpisać w innym miejscu. Puste zwrotki pomijamy.');
  body.append(title,help);
  const parts = tag('div');
  body.append(parts);
  let rows = [];
  function order() {
    rows.forEach(({commands}, i) => {
      const arrows = commands.lastElementChild;
      arrows.firstElementChild.disabled = i === 0;
      arrows.lastElementChild.disabled = i === rows.length-1;
    });
  }
  function add(text, original, saved) {
    const name = original < 0 ? 'Dodana zwrotka' : 'Zwrotka '+(original+1);
    const row = editor(parts,text,name,refresh,saved);
    row.original = original;
    const arrows = orderControls(name, offset => {
      const i = rows.indexOf(row);
      const other = rows[i+offset];
      if (!other) return;
      if (offset > 0) other.field.after(row.field);
      else other.field.before(row.field);
      rows.splice(i,1);
      rows.splice(i+offset,0,row);
      order();
      refresh();
      row.input.focus();
    });
    row.commands.append(arrows);
    rows.push(row);
    order();
    return row;
  }

  const source = arranged(song);
  for (const v of Array.isArray(draft?.verses) ? draft.verses : []) {
    if (v?.original === -1 || Number.isInteger(v?.original) && source.verses[v.original]) {
      add(source.verses[v.original] || '',v.original,v);
    }
  }
  source.verses.forEach((v,i) => {
    if (!rows.some(row => row.original === i)) add(v,i);
  });
  body.append(action('+ Dodaj zwrotkę','Dodaj zwrotkę – '+song.title,() => {
    add('',-1).input.focus();
    refresh();
  }));
  const ref = tag('details');
  ref.append(tag('summary', 'Refren po każdej zwrotce'));
  ref.open = !!source.refrain || !!draft?.refrain?.text;
  const refrain = editor(ref,source.refrain,'Refren',refresh,draft?.refrain);
  body.append(ref);
  root.append(chosen,body,controls);
  return {
    root, chosen, controls, title,
    value: () => ({
      title:song.title,chosen:chosen.checked,
      verses:rows.map(row => ({...row.value(),original:row.original})),
      refrain:refrain.value()
    })
  };
}

function typeset(volume) {
  const print = document.createDocumentFragment();
  for (const [i,song] of volume.entries()) {
    const page = tag('section');
    const column = tag('div','','book-column');
    const folio = tag('div',byId('bookTitle').value.trim(),'book-folio');
    folio.append(tag('span',String(i+1).padStart(2,'0')));
    column.append(heading(song.title));
    page.append(folio, column);
    function part(part,label) {
      const block = tag('div','','book-stanza');
      block.append(tag('span', label, 'book-marker'),lyrics(part.text));
      if (part.count>1) block.append(tag('span','× '+part.count,'book-repeat'));
      return block;
    }
    const ref = song.refrain;
    song.verses.forEach((v,j) => {
      const block = part(v,String(j+1));
      if (ref.enabled && ref.text.trim()) {
        if (!j) {
          const pair = tag('div','','book-pair');
          pair.append(block,part(ref,'Ref.'));
          column.append(pair);
          return;
        }
        block.append(tag('small','Refren'+(ref.count>1?' × '+ref.count:'')));
      }
      column.append(block);
    });
    column.append(ornament());
    print.append(page);
  }
  return print;
}

export function setupBook(songs) {
  const book = byId('book');
  if (!book.open) {
    book.addEventListener('toggle', () => setupBook(songs), {once:true});
    return;
  }
  const list = byId('list'), remember = byId('rememberBook'), notice = byId('bookStorage');
  const preview = byId('bookPreview'), paper = byId('paper'), proof = byId('bookProof');
  const font = byId('bookFont'), title = byId('bookTitle'), mono = byId('mono');
  const privacy = notice.textContent;
  let draft;
  try {
    draft = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(draft?.pieces)) {
      remember.checked = true;
      if (typeof draft.title === 'string') title.value = draft.title;
      if (typeof draft.mono === 'boolean') mono.checked = draft.mono;
      if ([12,14,18,22].includes(draft.font)) font.value = String(draft.font);
    } else draft = null;
  } catch { draft = null; }

  function move(root,offset) {
    const i = entries.findIndex(item => item.root === root);
    const target = entries[i+offset];
    if (!target || !target.chosen.checked) return;
    if (offset < 0) target.root.before(root);
    else target.root.after(root);
    const [item] = entries.splice(i,1);
    entries.splice(i+offset,0,item);
    refresh();
    item.title.focus();
  }

  const entries = songs.map(song =>
    piece(song,refresh,move,draft?.pieces.find(p=>p?.title===song.title)));
  if (draft) {
    const position = entry => draft.pieces.findIndex(p=>p?.title===entry.title.textContent);
    entries.sort((a,b)=>position(a)-position(b));
  }
  function refresh() {
    const selected = entries.filter(entry=>entry.chosen.checked);
    const ordered = [...selected,...entries.filter(entry=>!entry.chosen.checked)];
    ordered.forEach((item,i) => {
      if (entries[i]!==item || !item.root.parentElement) list.insertBefore(item.root,list.children[i]||null);
      item.controls.hidden = !item.chosen.checked;
      item.controls.firstElementChild.disabled = !i;
      item.controls.lastElementChild.disabled = i === selected.length-1;
    });
    entries.splice(0,entries.length,...ordered);
    const state = entries.map(item=>item.value());
    const valid = state.filter(x=>x.chosen).map(song=>({
      ...song, verses:song.verses.filter(v=>v.enabled && v.text.trim())
    })).filter(song=>song.verses.length);
    let status = valid.length ? 'Pieśni do druku – '+valid.length : 'Wybierz przynajmniej jedną pieśń z tekstem.';
    if (selected.length > valid.length) status+=' Pomijamy pieśni bez zwrotek.';
    if (byId('bookAmount').textContent!==status) byId('bookAmount').textContent=status;
    byId('print').disabled = !valid.length;
    paper.classList.toggle('mono',mono.checked);
    paper.style.setProperty('--book-font',font.value+'pt');
    paper.replaceChildren(typeset(valid));
    if (preview.open) {
      proof.classList.toggle('mono',mono.checked);
      proof.style.setProperty('--book-font',font.value+'px');
      proof.replaceChildren(...Array.from(paper.children,n=>n.cloneNode(true)));
    }
    if (remember.checked) {
      try {
        localStorage.setItem(storageKey,JSON.stringify({title:title.value,font:Number(font.value),mono:mono.checked,pieces:state}));
        notice.textContent='Zapisano w tej przeglądarce. Odznacz, aby usunąć zapis z urządzenia.';
      } catch {
        notice.textContent='Nie udało się zapisać ostatnich zmian. Możesz nadal wydrukować śpiewnik.';
      }
    }
  }
  remember.onchange = () => {
    if (remember.checked) return;
    try {
      localStorage.removeItem(storageKey);
      notice.textContent = privacy;
    } catch { notice.textContent='Nie udało się usunąć zapisu. Sprawdź ustawienia przeglądarki.'; }
  };
  book.addEventListener('input',refresh);
  byId('bookAll').onclick = () => { entries.forEach(e=>e.chosen.checked=true);refresh(); };
  byId('bookNone').onclick = () => { entries.forEach(e=>e.chosen.checked=false);refresh(); };
  preview.ontoggle = refresh;
  byId('print').onclick = () => window.print();
  refresh();
}
