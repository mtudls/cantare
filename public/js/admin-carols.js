// Cantare Admin — Laptop Carols Manager (C4) + Lazy Browser OCR via tesseract.js@5 (C5, D16)
// Loaded lazily ONLY on /admin. Never imported by the singer bundle or Service Worker.

import { t } from './labels.js';
import { setAdminDirty, notifyAdminSaved } from './admin-autoupdate.js';

const ADMIN_TOKEN_STORAGE = 'cantare_admin_token_v1';
const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';

let tesseractModPromise = null;
function loadTesseract() {
  if (!tesseractModPromise) {
    tesseractModPromise = import(/* @vite-ignore */ TESSERACT_CDN).catch((err) => {
      tesseractModPromise = null;
      throw err;
    });
  }
  return tesseractModPromise;
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function versesToText(verses) {
  if (!Array.isArray(verses)) return '';
  return verses.map((v) => (Array.isArray(v) ? v.join('\n') : String(v || ''))).join('\n\n');
}

/**
 * Clean raw OCR output into editable title + verses text (preserving blank-line stanza breaks).
 */
export function normalizeOcrText(raw) {
  const cleaned = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim();
  return cleaned;
}

function injectStyles() {
  if (document.getElementById('admin-carols-css')) return;
  const style = document.createElement('style');
  style.id = 'admin-carols-css';
  style.textContent = `
    .cp-wrap { background: var(--panel, #131823); border: 1px solid var(--border, rgba(244,199,107,0.16)); border-radius: 18px; padding: 18px; }
    .cp-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
    .cp-head h2 { margin: 0; font-family: 'Cormorant Garamond', Georgia, serif; font-size: 1.5rem; color: var(--gold-bright, #fff4d6); }
    .cp-meta { font-size: 0.78rem; color: var(--muted, rgba(246,241,231,0.58)); }
    .cp-grid { display: grid; grid-template-columns: minmax(320px, 1.05fr) minmax(360px, 1fr); gap: 18px; align-items: start; }
    @media (max-width: 960px) { .cp-grid { grid-template-columns: 1fr; } }
    .cp-toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
    .cp-toolbar .input { margin-bottom: 0; flex: 1; min-width: 180px; height: 38px; font-size: 0.86rem; }
    .cp-filters { display: flex; gap: 6px; flex-wrap: wrap; }
    .cp-chip { height: 32px; padding: 0 10px; border-radius: 999px; border: 1px solid rgba(246,241,231,0.16); background: transparent; color: var(--muted); font-size: 0.76rem; cursor: pointer; }
    .cp-chip.active { background: rgba(244,199,107,0.18); border-color: var(--gold, #f4c76b); color: var(--gold-bright, #fff4d6); }
    .cp-list { max-height: 520px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 4px; }
    .cp-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 12px; background: rgba(11,14,20,0.65); border: 1px solid rgba(246,241,231,0.07); }
    .cp-row.hidden-carol { opacity: 0.52; }
    .cp-row-info { min-width: 0; flex: 1; }
    .cp-row-title { font-size: 0.9rem; font-weight: 600; color: var(--text, #f6f1e7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cp-row-sub { font-size: 0.73rem; color: var(--muted); display: flex; gap: 8px; margin-top: 2px; }
    .cp-badge { padding: 1px 6px; border-radius: 6px; font-size: 0.68rem; border: 1px solid rgba(244,199,107,0.28); color: var(--gold); }
    .cp-badge-custom { border-color: rgba(110,231,183,0.4); color: var(--emerald, #6ee7b7); }
    .cp-row { min-height: 48px; box-sizing: border-box; flex-shrink: 0; }
    .cp-row-snip { font-size: 0.78rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 3px; }
    .cp-row mark { background: rgba(244,199,107,0.28); color: inherit; border-radius: 3px; padding: 0 1px; }
    .cp-more { padding: 10px; text-align: center; color: var(--muted); font-size: 0.8rem; }
    .cp-row-actions { display: flex; gap: 6px; flex-shrink: 0; }
    .cp-sm-btn { height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(246,241,231,0.14); background: rgba(246,241,231,0.06); color: var(--text); font-size: 0.75rem; cursor: pointer; }
    .cp-sm-btn:hover { border-color: var(--gold); }
    .cp-sm-btn.danger { color: #ff9b85; border-color: rgba(255,155,133,0.28); }
    .cp-editor { background: rgba(11,14,20,0.55); border: 1px solid rgba(246,241,231,0.08); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .cp-editor label { display: block; font-size: 0.76rem; color: var(--muted); margin-bottom: 4px; }
    .cp-textarea { width: 100%; min-height: 220px; border-radius: 12px; border: 1px solid var(--border, rgba(244,199,107,0.16)); background: #0b0e14; color: var(--text); padding: 10px 12px; font-family: inherit; font-size: 0.88rem; line-height: 1.5; resize: vertical; }
    .cp-ocr-box { border: 1px dashed rgba(244,199,107,0.34); border-radius: 12px; padding: 12px; background: rgba(244,199,107,0.04); display: flex; flex-direction: column; gap: 8px; }
    .cp-ocr-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .cp-progress { width: 100%; height: 6px; border-radius: 999px; background: rgba(246,241,231,0.1); overflow: hidden; }
    .cp-progress-bar { height: 100%; width: 0%; background: linear-gradient(90deg, #f6d17c, #6ee7b7); transition: width 0.2s ease; }
    .cp-status { font-size: 0.78rem; color: var(--muted); min-height: 1.1em; }
    .cp-status.err { color: #ff9b85; }
    .cp-status.ok { color: var(--emerald, #6ee7b7); }
  `;
  document.head.appendChild(style);
}

export function mountCarolsAdmin(container, opts = {}) {
  const root = container || document.getElementById('carols-panel');
  if (!root || root.dataset.carolsMounted === '1') return null;
  root.dataset.carolsMounted = '1';
  injectStyles();

  const getHeaders =
    opts.getAuthHeaders ||
    ((extra = {}) => {
      const token = localStorage.getItem(ADMIN_TOKEN_STORAGE) || '';
      return token ? { 'x-admin-token': token, ...extra } : { ...extra };
    });

  root.innerHTML = `
    <div class="cp-wrap">
      <div class="cp-head">
        <div>
          <h2>Śpiewnik kolęd (zarządzanie + OCR)</h2>
          <div class="cp-meta" id="cp-meta">Ładowanie katalogu…</div>
        </div>
        <button type="button" class="btn btn-gold" id="cp-btn-new" style="height:36px;font-size:0.82rem;">+ Nowa kolęda</button>
      </div>

      <div class="cp-grid">
        <div>
          <div class="cp-toolbar">
            <input type="search" id="cp-search" class="input" placeholder="${esc(t('songbook.search'))} (lub numer)" aria-label="${esc(t('songbook.search'))}" />
          </div>
          <div class="cp-filters" id="cp-filters" style="margin-bottom:10px;">
            <button type="button" class="cp-chip active" data-filter="active">Aktywne</button>
            <button type="button" class="cp-chip" data-filter="all">Wszystkie</button>
            <button type="button" class="cp-chip" data-filter="custom">Własne</button>
            <button type="button" class="cp-chip" data-filter="hidden">Ukryte</button>
          </div>
          <div class="cp-list" id="cp-list"></div>
        </div>

        <form class="cp-editor" id="cp-form" autocomplete="off">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong id="cp-editor-heading" style="color:var(--gold-bright);">Dodaj nową kolędę</strong>
            <span id="cp-editing-id" style="font-size:0.74rem;color:var(--muted);font-family:monospace;"></span>
          </div>

          <div class="cp-ocr-box" id="cp-ocr-drop">
            <div class="cp-ocr-row">
              <label class="btn btn-gold" style="height:34px;font-size:0.8rem;margin:0;cursor:pointer;">
                📷 Skanuj ze zdjęcia (OCR · PL)
                <input type="file" id="cp-ocr-file" accept="image/*" hidden />
              </label>
              <span style="font-size:0.74rem;color:var(--muted);">lub wklej zrzut ekranu (Ctrl+V) / upuść zdjęcie</span>
            </div>
            <div class="cp-progress" id="cp-ocr-progress-wrap" hidden>
              <div class="cp-progress-bar" id="cp-ocr-progress-bar"></div>
            </div>
            <div class="cp-status" id="cp-ocr-status">Silnik OCR (tesseract.js, język polski) ładuje się dopiero po wybraniu zdjęcia.</div>
          </div>

          <div>
            <label for="cp-title">Tytuł kolędy</label>
            <input type="text" id="cp-title" class="input" maxlength="140" placeholder="Np. Gdy się Chrystus rodzi" required style="margin-bottom:0;height:40px;" />
          </div>

          <div>
            <label for="cp-verses">Tekst zwrotek (oddziel zwrotki pustą linią)</label>
            <textarea id="cp-verses" class="cp-textarea" placeholder="Pierwszy wers zwrotki 1&#10;Drugi wers zwrotki 1&#10;&#10;Pierwszy wers zwrotki 2&#10;Drugi wers zwrotki 2" required></textarea>
          </div>

          <div>
            <label for="cp-refrain">Refren (opcjonalnie — wyróżniony dynamiką f)</label>
            <textarea id="cp-refrain" class="cp-textarea" style="min-height:64px;" placeholder="Opcjonalny refren…"></textarea>
          </div>

          <div style="display:flex;gap:8px;">
            <button type="submit" class="btn btn-gold" id="cp-btn-save" style="flex:1;height:40px;">Zapisz kolędę</button>
            <button type="button" class="btn btn-ghost" id="cp-btn-reset" style="height:40px;">Wyczyść</button>
          </div>
          <div class="cp-status" id="cp-save-status"></div>
        </form>
      </div>
    </div>
  `;

  const metaEl = root.querySelector('#cp-meta');
  const searchEl = root.querySelector('#cp-search');
  const filtersEl = root.querySelector('#cp-filters');
  const listEl = root.querySelector('#cp-list');
  const formEl = root.querySelector('#cp-form');
  const headingEl = root.querySelector('#cp-editor-heading');
  const editingIdEl = root.querySelector('#cp-editing-id');
  const titleEl = root.querySelector('#cp-title');
  const versesEl = root.querySelector('#cp-verses');
  const refrainEl = root.querySelector('#cp-refrain');
  const saveStatusEl = root.querySelector('#cp-save-status');
  const btnNew = root.querySelector('#cp-btn-new');
  const btnReset = root.querySelector('#cp-btn-reset');
  const ocrFileEl = root.querySelector('#cp-ocr-file');
  const ocrDropEl = root.querySelector('#cp-ocr-drop');
  const ocrProgressWrap = root.querySelector('#cp-ocr-progress-wrap');
  const ocrProgressBar = root.querySelector('#cp-ocr-progress-bar');
  const ocrStatusEl = root.querySelector('#cp-ocr-status');

  let carols = [];
  let filterMode = 'active';
  let editingId = null;
  let editorBaseline = { title: '', verses: '', refrain: '' };
  let ocrBusy = false;

  function syncCarolsDirty() {
    const dirty =
      ocrBusy ||
      titleEl.value !== editorBaseline.title ||
      versesEl.value !== editorBaseline.verses ||
      refrainEl.value !== editorBaseline.refrain;
    setAdminDirty('carols', dirty);
  }

  function setStatus(el, text, cls = '') {
    el.textContent = text;
    el.className = `cp-status${cls ? ` ${cls}` : ''}`;
  }

  function resetEditor() {
    editingId = null;
    headingEl.textContent = 'Dodaj nową kolędę';
    editingIdEl.textContent = '';
    titleEl.value = '';
    versesEl.value = '';
    refrainEl.value = '';
    editorBaseline = { title: '', verses: '', refrain: '' };
    setStatus(saveStatusEl, '');
    syncCarolsDirty();
  }

  function loadIntoEditor(c) {
    editingId = c.id;
    headingEl.textContent = `Edycja: ${c.title}`;
    editingIdEl.textContent = `#${c.n} · ${c.id}`;
    titleEl.value = c.title || '';
    versesEl.value = versesToText(c.verses);
    refrainEl.value = Array.isArray(c.refrain) ? c.refrain.join('\n') : '';
    editorBaseline = { title: titleEl.value, verses: versesEl.value, refrain: refrainEl.value };
    setStatus(saveStatusEl, 'Wprowadź poprawki i kliknij „Zapisz kolędę”.');
    syncCarolsDirty();
    titleEl.focus();
  }

  // Q3: full-text search (carol-search.js, shared with the songbook) loads on the first focus of the box.
  // The 5 hand-timed carols come without text from the API, so their words are taken from carols.js.
  let carolSearch = null;
  let searchLoading = false;
  let searchIndex = null;
  let searchIndexOf = null;
  let timedById = new Map();
  const SEARCH_LIMIT = 50;
  function loadSearch() {
    if (carolSearch || searchLoading) return;
    searchLoading = true;
    Promise.all([import('./carol-search.js'), import('./carols.js')])
      .then(([m, timed]) => {
        carolSearch = m;
        timedById = new Map(timed.CAROLS.map((c) => [c.id, c]));
        renderList();
      })
      .catch(() => {})
      .finally(() => {
        searchLoading = false;
      });
  }
  function currentIndex() {
    if (searchIndexOf !== carols) {
      const docs = carols.map((c) => {
        const timed = c.verses ? null : timedById.get(c.id);
        return timed ? { ...c, verses: timed.verses } : c;
      });
      searchIndex = carolSearch.buildIndex(docs);
      searchIndexOf = carols;
    }
    return searchIndex;
  }

  function passesFilter(c) {
    if (filterMode === 'active' && c.hidden) return false;
    if (filterMode === 'hidden' && !c.hidden) return false;
    if (filterMode === 'custom' && c.source !== 'custom') return false;
    return true;
  }

  function rowHtml(c, hit) {
    const badge =
      c.source === 'timed'
        ? '<span class="cp-badge">Ręczna ★</span>'
        : c.source === 'custom'
          ? '<span class="cp-badge cp-badge-custom">Własna</span>'
          : '<span class="cp-badge">koledy.eu</span>';
    const actions = c.protected
      ? '<span style="font-size:0.72rem;color:var(--muted);">Chroniona</span>'
      : `
        <button type="button" class="cp-sm-btn" data-act="edit" data-id="${esc(c.id)}">Edytuj</button>
        ${
          c.hidden
            ? `<button type="button" class="cp-sm-btn" data-act="restore" data-id="${esc(c.id)}">Przywróć</button>`
            : `<button type="button" class="cp-sm-btn danger" data-act="hide" data-id="${esc(c.id)}">${c.source === 'custom' ? 'Usuń' : 'Ukryj'}</button>`
        }
      `;
    // With a search hit, title and snippet are filled from text nodes + <mark> after parsing (never as HTML).
    return `
      <div class="cp-row${c.hidden ? ' hidden-carol' : ''}">
        <div class="cp-row-info">
          <div class="cp-row-title">${hit ? '' : esc(c.title)}</div>
          <div class="cp-row-sub">
            <span>#${c.n}</span>
            ${badge}
            ${c.versesCount ? `<span>${c.versesCount} zwr.</span>` : ''}
            ${c.hidden ? '<span>(ukryta)</span>' : ''}
          </div>
          ${hit && hit.snippet.text ? '<div class="cp-row-snip"></div>' : ''}
        </div>
        <div class="cp-row-actions">${actions}</div>
      </div>
    `;
  }

  function renderList() {
    const raw = searchEl.value.trim();
    let rows;
    let total = 0;
    if (raw && carolSearch) {
      const byNumber = /^\d+$/.test(raw) ? carols.filter((c) => String(c.n) === raw && passesFilter(c)) : [];
      const r = carolSearch.search(currentIndex(), raw, { limit: Infinity });
      const hits = (r ? r.results : []).filter((h) => passesFilter(h.carol) && !byNumber.includes(h.carol));
      rows = byNumber.map((c) => ({ c, hit: null })).concat(hits.map((h) => ({ c: h.carol, hit: h })));
      total = rows.length;
      rows = rows.slice(0, SEARCH_LIMIT);
    } else {
      const q = raw.toLowerCase();
      rows = carols
        .filter((c) => passesFilter(c) && (!q || c.title.toLowerCase().includes(q) || String(c.n) === q || c.id.includes(q)))
        .map((c) => ({ c, hit: null }));
      total = rows.length;
    }

    if (rows.length === 0) {
      listEl.innerHTML = `<div style="padding:18px;text-align:center;color:var(--muted);font-size:0.84rem;">Brak kolęd pasujących do filtra.</div>`;
      return;
    }

    const tpl = document.createElement('template');
    tpl.innerHTML = rows.map(({ c, hit }) => rowHtml(c, hit)).join('');
    const els = tpl.content.querySelectorAll('.cp-row');
    rows.forEach(({ hit }, i) => {
      if (!hit) return;
      els[i].querySelector('.cp-row-title').appendChild(carolSearch.renderMarked(document, hit.title));
      const snip = els[i].querySelector('.cp-row-snip');
      if (snip) snip.appendChild(carolSearch.renderMarked(document, hit.snippet));
    });
    if (total > rows.length) {
      const more = document.createElement('div');
      more.className = 'cp-more';
      more.textContent = t('songbook.more', { n: rows.length, total });
      tpl.content.appendChild(more);
    }
    listEl.replaceChildren(tpl.content);
  }

  async function refresh() {
    try {
      const res = await fetch('/api/admin/carols', { headers: getHeaders() });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Błąd pobierania');
      carols = data.carols || [];
      const activeCount = carols.filter((c) => !c.hidden).length;
      metaEl.textContent = `${activeCount} aktywnych kolęd (5 ręcznych + ${data.pack?.count || 0} w paczce · wer. ${data.pack?.ver || '—'})`;
      renderList();
    } catch (err) {
      metaEl.textContent = `Błąd ładowania śpiewnika: ${err.message}`;
    }
  }

  async function runOcrOnFile(file) {
    if (!file) return;
    ocrBusy = true;
    syncCarolsDirty();
    ocrProgressWrap.hidden = false;
    ocrProgressBar.style.width = '8%';
    setStatus(ocrStatusEl, 'Ładuję silnik OCR (tesseract.js · język polski)…');
    try {
      const mod = await loadTesseract();
      const Tesseract = mod.default || mod;
      const worker = await Tesseract.createWorker('pol', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            const pct = Math.max(10, Math.round(m.progress * 100));
            ocrProgressBar.style.width = `${pct}%`;
            setStatus(ocrStatusEl, `Rozpoznawanie tekstu (PL): ${pct}%…`);
          } else if (m.status) {
            setStatus(ocrStatusEl, `OCR: ${m.status}…`);
          }
        },
      });
      const result = await worker.recognize(file);
      await worker.terminate();

      const text = normalizeOcrText(result?.data?.text || '');
      if (!text) {
        setStatus(ocrStatusEl, 'Nie rozpoznano tekstu na zdjęciu. Spróbuj wyraźniejszego ujęcia.', 'err');
        return;
      }

      // Populate editor for admin review/correction before saving
      const lines = text.split('\n');
      if (!titleEl.value.trim() && lines.length > 1 && lines[0].length <= 80) {
        titleEl.value = lines[0];
        versesEl.value = lines.slice(1).join('\n').trim();
      } else {
        versesEl.value = versesEl.value.trim() ? `${versesEl.value.trim()}\n\n${text}` : text;
      }
      ocrProgressBar.style.width = '100%';
      setStatus(ocrStatusEl, 'Rozpoznano tekst — sprawdź polskie znaki poniżej i kliknij „Zapisz kolędę”.', 'ok');
      versesEl.focus();
    } catch (err) {
      setStatus(ocrStatusEl, `Błąd OCR: ${err.message}`, 'err');
    } finally {
      ocrBusy = false;
      ocrFileEl.value = '';
      syncCarolsDirty();
    }
  }

  searchEl.addEventListener('focus', loadSearch);
  searchEl.addEventListener('input', () => {
    loadSearch();
    renderList();
  });
  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    filterMode = btn.dataset.filter;
    filtersEl.querySelectorAll('.cp-chip').forEach((b) => b.classList.toggle('active', b === btn));
    renderList();
  });

  listEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const { act, id } = btn.dataset;
    const found = carols.find((c) => c.id === id);
    if (!found) return;

    if (act === 'edit') {
      loadIntoEditor(found);
      return;
    }

    if (act === 'hide') {
      const permanent = found.source === 'custom' ? '?permanent=1' : '';
      const res = await fetch(`/api/admin/carols/${encodeURIComponent(id)}${permanent}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.ok) {
        if (editingId === id) resetEditor();
        setStatus(saveStatusEl, found.source === 'custom' ? 'Usunięto kolędę.' : 'Ukryto kolędę ze śpiewnika.', 'ok');
        await refresh();
        opts.onChanged?.(data.pack);
      } else {
        setStatus(saveStatusEl, `Błąd: ${data.error}`, 'err');
      }
      return;
    }

    if (act === 'restore') {
      const res = await fetch(`/api/admin/carols/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.ok) {
        setStatus(saveStatusEl, 'Przywrócono kolędę do śpiewnika.', 'ok');
        await refresh();
        opts.onChanged?.(data.pack);
      }
    }
  });

  titleEl.addEventListener('input', syncCarolsDirty);
  versesEl.addEventListener('input', syncCarolsDirty);
  refrainEl.addEventListener('input', syncCarolsDirty);

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    setStatus(saveStatusEl, 'Zapisuję…');
    try {
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        title: titleEl.value.trim(),
        verses: versesEl.value,
        refrain: refrainEl.value.trim() || undefined,
      };
      const res = await fetch('/api/admin/carols', {
        method: 'POST',
        headers: getHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Błąd zapisu');
      resetEditor();
      setStatus(saveStatusEl, `Zapisano „${data.carol.title}” (#${data.carol.n}). Paczka zaktualizowana.`, 'ok');
      await refresh();
      opts.onChanged?.(data.pack);
      notifyAdminSaved('carols');
    } catch (err) {
      setStatus(saveStatusEl, `Błąd: ${err.message}`, 'err');
    }
  });

  btnNew.addEventListener('click', () => {
    resetEditor();
    titleEl.focus();
  });
  btnReset.addEventListener('click', resetEditor);

  ocrFileEl.addEventListener('change', () => {
    const f = ocrFileEl.files?.[0];
    if (f) runOcrOnFile(f);
  });

  ocrDropEl.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  ocrDropEl.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f && f.type.startsWith('image/')) runOcrOnFile(f);
  });
  formEl.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          runOcrOnFile(f);
          break;
        }
      }
    }
  });

  refresh();
  return { refresh, resetEditor };
}

export const initAdminCarols = mountCarolsAdmin;
export default mountCarolsAdmin;

// Auto-mount if imported without explicit call and #carols-panel is present
if (typeof document !== 'undefined') {
  queueMicrotask(() => {
    const el = document.getElementById('carols-panel');
    if (el && el.dataset.carolsMounted !== '1') {
      mountCarolsAdmin(el);
    }
  });
}
