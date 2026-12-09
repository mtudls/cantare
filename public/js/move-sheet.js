// REQ-transfer: „Przenieś moją aplikację na inne urządzenie”. Loaded with import() on the first tap of the discreet
// link (never on the path to the first lyric). Each open mints a new one-time /m/<token> (10 min) on the server,
// which kills the previous one. Labels come from the shell's t() so admin overrides apply.
import { renderQrSvg } from './qr.js';

const QR_COLORS = { fg: '#11141c', bg: '#f6f1e7' };
let sheet = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function build(t) {
  const backdrop = el('div', 'modal-backdrop move-sheet');
  backdrop.hidden = true;
  const box = el('div', 'modal-sheet');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'move-heading');
  const head = el('div', 'modal-header');
  const h = el('h3', '', t('move.title'));
  h.id = 'move-heading';
  const close = el('button', 'icon-btn', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', t('common.close'));
  head.append(h, close);
  const hint = el('p', 'invite-desc', t('move.hint'));
  const qr = el('div', 'qr-box qr-box-sm move-qr');
  const link = el('div', 'invite-url-box move-link-url');
  const row = el('div', 'create-link-row move-actions');
  const copy = el('button', 'btn btn-primary btn-compact', t('move.copy'));
  copy.type = 'button';
  const share = el('button', 'btn btn-ghost btn-compact', t('move.share'));
  share.type = 'button';
  share.hidden = typeof navigator.share !== 'function';
  row.append(copy, share);
  const note = el('p', 'invite-desc move-note', t('move.note'));
  box.append(head, hint, qr, link, row, note);
  backdrop.appendChild(box);
  document.body.appendChild(backdrop);

  const hide = () => {
    backdrop.hidden = true;
  };
  close.addEventListener('click', hide);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) hide();
  });
  return { backdrop, qr, link, copy, share, note, hide };
}

/**
 * Open the sheet for this member. Returns 'moved' when the server says this phone's credential already moved
 * (the caller then shows the calm moved screen), 'ok' otherwise.
 */
export async function openMoveSheet({ memberToken, t, toast }) {
  if (!sheet) sheet = build(t);
  const s = sheet;
  s.qr.replaceChildren();
  s.link.textContent = '…';
  s.copy.disabled = true;
  s.share.disabled = true;
  s.backdrop.hidden = false;
  let data;
  try {
    const res = await fetch('/api/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberToken }),
      cache: 'no-store',
    });
    if (res.status === 410) {
      s.hide();
      return 'moved';
    }
    data = res.ok ? await res.json() : null;
  } catch {
    data = null;
  }
  if (!data || !data.path) {
    s.link.textContent = t('move.offline');
    return 'ok';
  }
  const url = `${location.origin}${data.path}`;
  s.qr.innerHTML = renderQrSvg(url, { ...QR_COLORS, label: t('move.title') }); // SVG built by qr.js from our own URL
  s.link.textContent = url;
  s.copy.disabled = false;
  s.share.disabled = false;
  s.copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast(t('move.copied'));
    } catch {
      toast(url);
    }
  };
  s.share.onclick = () => {
    navigator.share({ title: t('move.title'), url }).catch(() => {});
  };
  return 'ok';
}
