// /admin automatic update controller (REQ-autoupdate).
// /admin stays outside the Service Worker and checks /api/version (ETag/304) on focus,
// visibilitychange, and every few minutes with jitter. Never reloads while any form,
// label edit, or OCR edit is dirty; reloads immediately right after save or when clean.

const DEFAULT_MIN_MS = 3 * 60 * 1000;
const DEFAULT_JITTER_MS = 2 * 60 * 1000;
const MIN_TEST_MS = 250;

/**
 * Pure, testable update + dirty-guard state machine for /admin.
 */
export function createAdminUpdateController({
  initialBuild = '',
  fetchVersion,
  reload,
  intervalMs = DEFAULT_MIN_MS,
  jitterMs = DEFAULT_JITTER_MS,
  random = Math.random,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let currentBuild = String(initialBuild || '');
  let etag = currentBuild ? `"${currentBuild}"` : '';
  let updatePending = false;
  let reloaded = false;
  let checking = false;
  let timer = null;
  const dirtySources = new Set();

  function triggerReloadIfSafe() {
    if (!updatePending || reloaded || dirtySources.size > 0) return false;
    reloaded = true;
    stop();
    reload?.();
    return true;
  }

  function setDirty(source, isDirty) {
    if (!source) return;
    if (isDirty) dirtySources.add(source);
    else dirtySources.delete(source);
    if (!isDirty) triggerReloadIfSafe();
  }

  function notifySaved(source) {
    if (source) dirtySources.delete(source);
    triggerReloadIfSafe();
  }

  async function checkNow() {
    if (reloaded || checking || !fetchVersion) return;
    checking = true;
    try {
      const r = await fetchVersion(etag);
      if (!r || r.status === 304) return;
      if (r.etag) etag = r.etag;
      const nextBuild = r.build || r.stamp || '';
      if (!nextBuild) return;
      if (!currentBuild) {
        currentBuild = nextBuild;
        if (!etag) etag = `"${currentBuild}"`;
        return;
      }
      if (nextBuild !== currentBuild) {
        updatePending = true;
        triggerReloadIfSafe();
      }
    } catch {
      // transient network blip: try again on next focus or tick
    } finally {
      checking = false;
    }
  }

  function scheduleNext() {
    if (reloaded) return;
    clearTimer(timer);
    const delay = Math.max(MIN_TEST_MS, Math.round(intervalMs + random() * jitterMs));
    timer = setTimer(async () => {
      await checkNow();
      scheduleNext();
    }, delay);
  }

  function start() {
    scheduleNext();
  }

  function stop() {
    clearTimer(timer);
    timer = null;
  }

  return {
    setDirty,
    notifySaved,
    checkNow,
    start,
    stop,
    isDirty: () => dirtySources.size > 0,
    dirtySources: () => [...dirtySources],
    hasPendingUpdate: () => updatePending,
  };
}

/** Convenience emitter for admin sub-panels (never throws outside browser). */
export function setAdminDirty(source, dirty) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('cantare:admin-dirty', { detail: { source, dirty: Boolean(dirty) } }));
}

export function notifyAdminSaved(source) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('cantare:admin-saved', { detail: { source } }));
}

/** Wire the controller into the /admin page. */
export function startAdminAutoUpdate() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const ds = document.documentElement.dataset;
  const initialBuild = ds.ver && ds.build ? `${ds.ver}+${ds.build}` : ds.build || '';

  const params = new URLSearchParams(window.location.search);
  const rawOverride = Number(params.get('updateMs') || window.__CANTARE_UPDATE_MS || 0);
  const hasOverride = Number.isFinite(rawOverride) && rawOverride > 0;
  const intervalMs = hasOverride ? Math.max(MIN_TEST_MS, rawOverride) : DEFAULT_MIN_MS;
  const jitterMs = hasOverride ? Math.round(intervalMs * 0.15) : DEFAULT_JITTER_MS;

  const ctrl = createAdminUpdateController({
    initialBuild,
    intervalMs,
    jitterMs,
    fetchVersion: async (currentEtag) => {
      const headers = currentEtag ? { 'If-None-Match': currentEtag } : {};
      const res = await fetch('/api/version', { cache: 'no-cache', headers });
      if (res.status === 304) return { status: 304 };
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      return {
        status: 200,
        etag: res.headers.get('etag') || '',
        build: data?.build || data?.stamp || '',
      };
    },
    reload: () => {
      // Small micro-delay so any in-flight save status text or storage write finishes cleanly
      setTimeout(() => window.location.reload(), 50);
    },
  });

  window.addEventListener('cantare:admin-dirty', (e) => {
    const d = e.detail || {};
    ctrl.setDirty(d.source, Boolean(d.dirty));
  });
  window.addEventListener('cantare:admin-saved', (e) => {
    const d = e.detail || {};
    ctrl.notifySaved(d.source);
  });

  let lastFocusCheck = 0;
  const checkOnActive = () => {
    if (document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastFocusCheck < 800) return;
    lastFocusCheck = now;
    ctrl.checkNow();
  };
  window.addEventListener('focus', checkOnActive);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkOnActive();
  });

  ctrl.start();
  return ctrl;
}
