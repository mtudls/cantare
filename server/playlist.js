// Playlist for the kolędowanie (team/PLAYLIST.md): an ordered list of unique carol ids kept in session.json.
// Pure helpers; server/index.js owns the wiring. Singers never receive it.
export const PLAYLIST_MAX = 100;

/** Whatever was saved → a well-formed { rev, items }. */
export function normalizePlaylist(saved) {
  const items = [];
  const seen = new Set();
  for (const id of Array.isArray(saved?.items) ? saved.items : []) {
    if (typeof id !== 'string' || !id || seen.has(id) || items.length >= PLAYLIST_MAX) continue;
    seen.add(id);
    items.push(id);
  }
  return { rev: Number.isInteger(saved?.rev) && saved.rev >= 0 ? saved.rev : 0, items };
}

/**
 * A whole-list edit from one admin device. `rev` must be the revision that device last saw, so the phone and the
 * laptop cannot overwrite each other silently.
 * @param {{rev:number, items:string[]}} current
 * @param {{rev:any, items:any}} edit
 * @param {(id:string)=>boolean} isKnown  carol exists (hidden ones count: they keep their place)
 * @returns {{status:number, error?:string, playlist?:{rev:number, items:string[]}}}
 */
export function editPlaylist(current, edit, isKnown) {
  if (!edit || !Array.isArray(edit.items) || !Number.isInteger(edit.rev)) return { status: 400, error: 'BAD_REQUEST' };
  if (edit.rev !== current.rev) return { status: 409, error: 'PLAYLIST_CHANGED' };
  if (edit.items.length > PLAYLIST_MAX) return { status: 400, error: 'TOO_MANY' };
  const seen = new Set();
  const was = new Set(current.items);
  for (const id of edit.items) {
    if (typeof id !== 'string' || !id) return { status: 400, error: 'BAD_ID' };
    if (seen.has(id)) return { status: 400, error: 'DUPLICATE' };
    // An id already on the list may stay even if its carol is gone (it is shown greyed); a new one must exist.
    if (!was.has(id) && !isKnown(id)) return { status: 400, error: 'UNKNOWN_CAROL' };
    seen.add(id);
  }
  return { status: 200, playlist: { rev: current.rev + 1, items: [...edit.items] } };
}

/** „+ do playlisty”: append one carol. Already there → unchanged (not an error). */
export function appendToPlaylist(current, id, isKnown) {
  if (typeof id !== 'string' || !id || !isKnown(id)) return { status: 400, error: 'UNKNOWN_CAROL' };
  if (current.items.includes(id)) return { status: 200, playlist: current, already: true };
  if (current.items.length >= PLAYLIST_MAX) return { status: 400, error: 'TOO_MANY' };
  return { status: 200, playlist: { rev: current.rev + 1, items: [...current.items, id] } };
}
