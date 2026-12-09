// Admin "Etykiety" tab (G5): every user-visible label is editable (D12). key · default · override · reset.
import { DEFAULT_LABELS } from './labels.js';
import { setAdminDirty, notifyAdminSaved } from './admin-autoupdate.js';

const FORBIDDEN = /pok[oó]j/i;
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * @param {HTMLElement} root
 * @param {{getAuthHeaders:(extra?:object)=>object, onUnauthorized?:()=>void}} opts
 */
export function mountLabelsAdmin(root, { getAuthHeaders, onUnauthorized } = {}) {
  if (!root || root.dataset.mounted === '1') return null;
  root.dataset.mounted = '1';
  root.innerHTML = `
    <style>
      .lb-head { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
      .lb-head input { flex: 1; min-width: 220px; min-height: 44px; padding: 0 12px; border-radius: 10px;
        border: 1px solid var(--border); background: rgba(0,0,0,0.25); color: var(--text); font: inherit; }
      .lb-btn { min-height: 44px; padding: 0 16px; border-radius: 12px; border: 1px solid var(--border);
        background: transparent; color: var(--text); font: inherit; cursor: pointer; }
      .lb-btn.primary { background: var(--gold); color: #1b1408; border-color: var(--gold); font-weight: 600; }
      .lb-btn:disabled { opacity: 0.45; cursor: default; }
      .lb-msg { font-size: 0.82rem; min-height: 1.2em; color: var(--emerald); }
      .lb-msg.err { color: #fca5a5; }
      .lb-table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
      .lb-table th { text-align: left; color: var(--muted); font-weight: 500; padding: 6px 8px; border-bottom: 1px solid var(--border); position: sticky; top: 0; background: var(--panel); }
      .lb-table td { padding: 6px 8px; border-bottom: 1px solid rgba(246,241,231,0.05); vertical-align: top; }
      .lb-key { font-family: ui-monospace, monospace; font-size: 0.74rem; color: var(--muted); white-space: nowrap; }
      .lb-def { color: rgba(246,241,231,0.7); max-width: 320px; }
      .lb-table input { width: 100%; min-height: 36px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--border);
        background: rgba(0,0,0,0.25); color: var(--text); font: inherit; }
      .lb-table tr.changed input { border-color: var(--gold); }
      .lb-table tr.bad input { border-color: #f87171; }
      .lb-reset { min-height: 36px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--border); background: transparent; color: var(--muted); cursor: pointer; }
      .lb-scroll { max-height: 62vh; overflow: auto; }
    </style>
    <div class="lb-head">
      <input type="search" id="lb-filter" placeholder="Szukaj etykiety (np. Prowadzący)" aria-label="Szukaj etykiety" />
      <button type="button" class="lb-btn primary" id="lb-save" disabled>Zapisz zmiany</button>
    </div>
    <div class="lb-msg" id="lb-msg" role="status"></div>
    <div class="lb-scroll">
      <table class="lb-table">
        <thead><tr><th>Klucz</th><th>Domyślnie</th><th>Twoja wersja</th><th></th></tr></thead>
        <tbody id="lb-body"></tbody>
      </table>
    </div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  const body = $('lb-body');
  let overrides = {};
  /** @type {Record<string, string|null>} pending: string = new override, null = reset */
  const pending = {};

  function say(text, err = false) {
    $('lb-msg').textContent = text;
    $('lb-msg').classList.toggle('err', err);
  }

  function current(key) {
    return key in pending ? pending[key] ?? '' : overrides[key] ?? '';
  }

  function updateSave() {
    const keys = Object.keys(pending);
    const bad = keys.some((k) => pending[k] && FORBIDDEN.test(pending[k]));
    $('lb-save').disabled = keys.length === 0 || bad;
    setAdminDirty('labels', keys.length > 0);
    if (bad) say('W interfejsie piszemy „kolędowanie”, nie „pokój”.', true);
  }

  function render() {
    const q = $('lb-filter').value.trim().toLowerCase();
    const keys = Object.keys(DEFAULT_LABELS).filter(
      (k) => !q || k.toLowerCase().includes(q) || String(DEFAULT_LABELS[k]).toLowerCase().includes(q) || current(k).toLowerCase().includes(q)
    );
    body.innerHTML = keys
      .map((k) => {
        const v = current(k);
        const cls = [k in pending ? 'changed' : '', v && FORBIDDEN.test(v) ? 'bad' : ''].join(' ');
        return `<tr class="${cls}" data-key="${esc(k)}">
          <td class="lb-key">${esc(k)}</td>
          <td class="lb-def">${esc(DEFAULT_LABELS[k])}</td>
          <td><input type="text" value="${esc(v)}" placeholder="${esc(DEFAULT_LABELS[k])}" aria-label="${esc(k)}" maxlength="240" /></td>
          <td>${v ? '<button type="button" class="lb-reset">Domyślna</button>' : ''}</td>
        </tr>`;
      })
      .join('');
  }

  body.addEventListener('input', (e) => {
    const tr = e.target.closest('tr[data-key]');
    if (!tr) return;
    const k = tr.dataset.key;
    const v = e.target.value.trim();
    const saved = overrides[k] ?? '';
    if (v === saved) delete pending[k];
    else pending[k] = v === '' ? null : v;
    tr.classList.toggle('changed', k in pending);
    tr.classList.toggle('bad', Boolean(v && FORBIDDEN.test(v)));
    say('');
    updateSave();
  });
  body.addEventListener('click', (e) => {
    if (!e.target.classList.contains('lb-reset')) return;
    const k = e.target.closest('tr').dataset.key;
    pending[k] = null;
    if (!overrides[k]) delete pending[k];
    render();
    updateSave();
  });
  $('lb-filter').addEventListener('input', render);

  $('lb-save').addEventListener('click', async () => {
    say('');
    try {
      const res = await fetch('/api/admin/labels', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ labels: pending }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ? `${data.message} (${data.key || ''})` : `Błąd ${res.status}`);
      overrides = data.labels || {};
      for (const k of Object.keys(pending)) delete pending[k];
      render();
      updateSave();
      say('Zapisano. Telefony widzą nowe napisy od razu.');
      notifyAdminSaved('labels');
    } catch (err) {
      say(err.message, true);
    }
  });

  fetch('/api/config', { cache: 'no-store' })
    .then((r) => r.json())
    .then((cfg) => {
      overrides = cfg.labels || {};
      render();
    })
    .catch(() => say('Nie udało się pobrać etykiet.', true));
  render();
  return { render };
}
