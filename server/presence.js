// HTTP presence for polling phones (S11, D5). Memory only: memberId -> {t, visible}. Never persisted.
// The beat interval grows with the crowd so the origin sees <= ~333 beats/s at 100k online.
const MIN_S = 30;
const MAX_S = 300;
const KNEE = 2000;
const FULL = 100000;

const beats = new Map(); // memberId -> { t, visible }

/** Interval in seconds for the current crowd size (30 s up to 2k online, 300 s at 100k). */
export function intervalSec(online) {
  if (online <= KNEE) return MIN_S;
  const s = MIN_S + ((online - KNEE) * (MAX_S - MIN_S)) / (FULL - KNEE);
  return Math.round(Math.min(MAX_S, s));
}

let cachedOnline = 0;
let lastPrune = 0;

function prune(now) {
  if (now - lastPrune < 5000) return;
  lastPrune = now;
  const ttl = intervalSec(cachedOnline) * 2500; // online = beat within 2.5 intervals
  let n = 0;
  for (const [id, b] of beats) {
    if (now - b.t > ttl) beats.delete(id);
    else n += 1;
  }
  cachedOnline = n;
}

export function beat(memberId, visible, now = Date.now()) {
  beats.set(memberId, { t: now, visible: Boolean(visible) });
  if (beats.size > cachedOnline) cachedOnline = beats.size;
  prune(now);
}

export function onlineCount(now = Date.now()) {
  prune(now);
  return cachedOnline;
}

/** Add HTTP-online members (and the visible ones) into the given sets. */
export function addTo(onlineSet, visibleSet, now = Date.now()) {
  prune(now);
  const ttl = intervalSec(cachedOnline) * 2500;
  for (const [id, b] of beats) {
    if (now - b.t > ttl) continue;
    onlineSet.add(id);
    if (b.visible && visibleSet) visibleSet.add(id);
  }
}

export function _resetForTests() {
  beats.clear();
  cachedOnline = 0;
  lastPrune = 0;
}
