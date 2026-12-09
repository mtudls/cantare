// /admin → Kolędowanie: „Playlista na kolędowanie” (team/PLAYLIST.md §1, §4). An ordered list of carols; every
// action saves at once with the revision this device last saw, so a phone and a laptop cannot overwrite each other.
import { t } from './labels.js';

/** Pure: move the item at `from` so it ends up at index `to` of the new list. */
export function moveItem(list, from, to) {
  const out = list.slice();
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/** Pure: where a dragged row lands, from the pointer's y and the rows' vertical midpoints (in list order). */
export function dropIndex(midYs, from, y) {
  let slot = 0; // number of rows whose middle is above the pointer
  for (const m of midYs) if (y > m) slot += 1;
  return slot > from ? slot - 1 : slot;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HITS = 8;

export function mountPlaylistAdmin(root, { getAuthHeaders, onUnauthorized } = {}) {
  root.classList.add('pl-card');
  root.innerHTML = `
    <style>
      .pl-search { min-height: 56px; width: 100%; padding: 0 14px; border-radius: 12px; border: 1px solid var(--border); background: #0b0e14; color: var(--text); font: inherit; font-size: 1rem; }
      .pl-hits, .pl-list { display: flex; flex-direction: column; gap: 8px; }
      .pl-hit { min-height: 56px; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 14px; text-align: left; border-radius: 12px; border: 1px solid var(--border); background: rgba(246, 241, 231, 0.04); color: var(--text); font: inherit; cursor: pointer; }
      .pl-hit:disabled { opacity: 0.55; cursor: default; }
      .pl-hit small, .pl-row small { color: var(--muted); font-size: 0.78rem; flex: none; }
      .pl-row { min-height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 0 0 12px; border-radius: 12px; border: 1px solid var(--border); background: rgba(246, 241, 231, 0.03); }
      .pl-row.off .pl-title { color: var(--muted); }
      .pl-row.dragging { opacity: 0.5; }
      .pl-row.drop-before { box-shadow: 0 -3px 0 var(--gold); }
      .pl-row.drop-after { box-shadow: 0 3px 0 var(--gold); }
      .pl-num { flex: none; min-width: 1.6em; color: var(--muted); font-variant-numeric: tabular-nums; }
      .pl-title { flex: 1; min-width: 0; overflow-wrap: anywhere; line-height: 1.3; padding: 6px 0; }
      .pl-title small { display: block; }
      .pl-btn { flex: none; width: 52px; height: 56px; border: none; background: none; color: var(--text); font-size: 1.15rem; cursor: pointer; border-radius: 10px; }
      .pl-btn:disabled { opacity: 0.3; cursor: default; }
      .pl-btn.pl-x { margin-left: 8px; color: #ff9b85; }
      .pl-handle { cursor: grab; touch-action: none; color: var(--muted); }
      .pl-up, .pl-down { display: none; }
      @media (max-width: 699px) {
        .pl-handle { display: none; }
        .pl-up, .pl-down { display: inline-block; }
        .pl-btn { width: 48px; }
        /* phone: the title gets the whole first line, the buttons sit on a second line, right-aligned */
        .pl-row { flex-wrap: wrap; padding-top: 6px; }
        .pl-title { flex-basis: calc(100% - 3.2em); }
        .pl-up { margin-left: auto; }
      }
    </style>
    <h3 id="pl-heading"></h3>
    <div class="ss-status" id="pl-hint"></div>
    <input type="search" class="pl-search" id="pl-search" autocomplete="off" />
    <div class="pl-hits" id="pl-hits"></div>
    <div class="pl-list" id="pl-list"></div>
    <div class="ss-msg" id="pl-msg" role="status"></div>`;
  const $ = (id) => root.querySelector(`#${id}`);
  const listEl = $('pl-list');
  const hitsEl = $('pl-hits');
  const searchEl = $('pl-search');
  let state = { rev: -1, items: [] };
  let dragging = false;

  function say(text, err = false) {
    const el = $('pl-msg');
    el.textContent = text;
    el.classList.toggle('err', err);
  }

  function render() {
    $('pl-heading').textContent = t('playlist.title');
    $('pl-hint').textContent = t('playlist.hint');
    searchEl.placeholder = t('playlist.search');
    searchEl.setAttribute('aria-label', t('playlist.search'));
    if (!state.items.length) {
      listEl.innerHTML = `<div class="ss-status" id="pl-empty">${esc(t('playlist.empty'))}</div>`;
      return;
    }
    const last = state.items.length - 1;
    listEl.innerHTML = state.items
      .map(
        (it, i) => `<div class="pl-row${it.available ? '' : ' off'}" data-id="${esc(it.id)}">
          <span class="pl-num">${i + 1}.</span>
          <span class="pl-title">${esc(it.title)}${it.available ? '' : `<small>${esc(t('playlist.unavailable'))}</small>`}</span>
          <button type="button" class="pl-btn pl-handle" data-act="drag" aria-label="${esc(t('playlist.drag'))}">⠿</button>
          <button type="button" class="pl-btn pl-up" data-act="up" aria-label="${esc(t('playlist.up'))}"${i === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" class="pl-btn pl-down" data-act="down" aria-label="${esc(t('playlist.down'))}"${i === last ? ' disabled' : ''}>↓</button>
          <button type="button" class="pl-btn pl-x" data-act="remove" aria-label="${esc(t('playlist.remove'))}">✕</button>
        </div>`
      )
      .join('');
  }

  function setState(next) {
    if (!next || !Array.isArray(next.items) || typeof next.rev !== 'number') return;
    state = { rev: next.rev, items: next.items };
    render();
    renderHits();
  }

  // Every action: show the result at once, save, and take the server's list as the truth.
  async function save(items) {
    const before = state;
    state = { rev: before.rev, items };
    render();
    renderHits();
    say('');
    try {
      const res = await fetch('/api/admin/playlist', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ rev: before.rev, items: items.map((x) => x.id) }),
      });
      if (res.status === 401) return onUnauthorized?.();
      const data = await res.json().catch(() => null);
      if (res.ok && data) return setState(data);
      if (res.status === 409 && data) {
        setState(data);
        return say(t('playlist.changed'), true);
      }
      throw new Error(data?.error || String(res.status));
    } catch {
      if (state.items === items) setState(before); // the row goes back
      say(t('playlist.saveFailed'), true);
    }
  }

  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    const row = btn?.closest('.pl-row');
    if (!row || btn.disabled) return;
    const i = state.items.findIndex((x) => x.id === row.dataset.id);
    if (i < 0) return;
    if (btn.dataset.act === 'remove') save(state.items.filter((_, k) => k !== i));
    else if (btn.dataset.act === 'up') save(moveItem(state.items, i, i - 1));
    else if (btn.dataset.act === 'down') save(moveItem(state.items, i, i + 1));
  });

  // Drag by the handle (pointer events: mouse and touch laptops). Rows stay put while dragging; a line shows the slot.
  listEl.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.pl-handle');
    const row = handle?.closest('.pl-row');
    if (!row) return;
    e.preventDefault();
    const rows = [...listEl.querySelectorAll('.pl-row')];
    const from = rows.indexOf(row);
    const mids = rows.map((r) => {
      const b = r.getBoundingClientRect();
      return b.top + b.height / 2;
    });
    let to = from;
    dragging = true;
    row.classList.add('dragging');
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer */
    }
    const mark = () => {
      for (const r of rows) r.classList.remove('drop-before', 'drop-after');
      if (to === from) return;
      rows[to].classList.add(to < from ? 'drop-before' : 'drop-after');
    };
    const onMove = (ev) => {
      to = dropIndex(mids, from, ev.clientY);
      mark();
    };
    const end = (ev) => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      dragging = false;
      for (const r of rows) r.classList.remove('drop-before', 'drop-after', 'dragging');
      if (ev.type === 'pointerup' && to !== from) save(moveItem(state.items, from, to));
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });

  // ---- Add by search: the same lazy carol-search.js as the songbook and Śpiewnik ----
  let carolSearch = null;
  let index = null;
  let loading = null;
  function loadSearch() {
    if (index || loading) return loading;
    loading = Promise.all([
      import('./carol-search.js'),
      import('./carols.js'),
      fetch('/api/admin/carols', { headers: getAuthHeaders() }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
    ])
      .then(([m, timed, data]) => {
        const timedById = new Map(timed.CAROLS.map((c) => [c.id, c]));
        const docs = (data.carols || [])
          .filter((c) => !c.hidden)
          .map((c) => (c.verses ? c : { ...c, verses: timedById.get(c.id)?.verses || [] }));
        carolSearch = m;
        index = m.buildIndex(docs);
        renderHits();
      })
      .catch(() => say(t('playlist.searchFailed'), true))
      .finally(() => {
        loading = null;
      });
    return loading;
  }
  function renderHits() {
    const q = searchEl.value.trim();
    if (!q || !index) {
      hitsEl.replaceChildren();
      return;
    }
    const r = carolSearch.search(index, searchEl.value, { limit: HITS });
    const on = new Set(state.items.map((x) => x.id));
    const frag = document.createDocumentFragment();
    for (const hit of r ? r.results : []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pl-hit';
      b.dataset.id = hit.carol.id;
      const title = document.createElement('span');
      title.appendChild(carolSearch.renderMarked(document, hit.title));
      b.appendChild(title);
      if (on.has(hit.carol.id)) {
        b.disabled = true;
        const note = document.createElement('small');
        note.textContent = t('playlist.onList');
        b.appendChild(note);
      }
      frag.appendChild(b);
    }
    if (!frag.childNodes.length) {
      const none = document.createElement('div');
      none.className = 'ss-status';
      none.textContent = t('songbook.empty');
      frag.appendChild(none);
    }
    hitsEl.replaceChildren(frag);
  }
  searchEl.addEventListener('focus', loadSearch);
  searchEl.addEventListener('input', () => {
    loadSearch();
    renderHits();
  });
  hitsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.pl-hit');
    if (!b || b.disabled) return;
    const doc = index.docs.find((d) => d.carol.id === b.dataset.id);
    if (!doc || state.items.some((x) => x.id === b.dataset.id)) return;
    searchEl.value = '';
    save([...state.items, { id: doc.carol.id, title: doc.carol.title, available: true }]);
  });

  // The other admin device, „+ do playlisty” in Śpiewnik, or a carol hidden/restored: the list follows.
  window.addEventListener('cantare:admin-playlist', (e) => {
    if (dragging || !e.detail || e.detail.rev < state.rev) return;
    setState(e.detail);
    index = null; // carols may have changed; rebuilt on the next search
  });

  render();
  fetch('/api/admin/playlist', { headers: getAuthHeaders() })
    .then((r) => (r.status === 401 ? onUnauthorized?.() : r.json()))
    .then((d) => d && d.rev >= state.rev && setState(d))
    .catch(() => {});
}
