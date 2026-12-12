import { CAROLS, buildSongTimeline } from './carols.js';
import { SyncClient } from './sync.js';
import { t, applyLabels, setLabelOverrides } from './labels.js';
import { beatAt, isArmed, lineIndexAt, LIT_SCALE, litFit, countdownAt, nextOnPlaylist } from './playhead.js';

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches === true || window.navigator.standalone === true;
const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// An iPhone/iPad browser tab (not the installed app): the only place where the home-screen copy cannot see our storage.
const wantsInstallClaim = () => isIos() && !isStandalone();

const APP_VERSION = document.documentElement.dataset.ver || '0.0.0';
const APP_BUILD = document.documentElement.dataset.build || '';
const APP_BUILD_KEY = APP_BUILD ? `${APP_VERSION}+${APP_BUILD}` : APP_VERSION;
const VERSION_TS_KEY = 'carmen_ver_installed_at_v1';
const ORSZAK_COLORS = [
  { cls: 'orszak-red', key: 'orszak.red' },
  { cls: 'orszak-green', key: 'orszak.green' },
  { cls: 'orszak-blue', key: 'orszak.blue' },
];
const DYN_LEVELS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
const DYN_AURA = { pp: 0.16, p: 0.28, mp: 0.42, mf: 0.62, f: 0.85, ff: 1.0 };
const QR_COLORS = { fg: '#11141c', bg: '#f6f1e7' };

// ==================== DOM ELEMENTS ====================
const $ = (id) => document.getElementById(id);

// One status footer (installed · version · synced) stamped into every view
const STATUS_STRIP_HTML = `
  <div class="status-col status-col-left"><span class="status-val" data-app-age></span><span class="status-lbl" data-l="footer.installed"></span></div>
  <div class="status-col status-col-center"><span class="status-val" data-version-label></span><span class="status-lbl" data-l="footer.version"></span></div>
  <div class="status-col status-col-right"><span class="status-val"><span class="hb-dot" data-hb-dot aria-hidden="true"></span><span data-sync-age>—</span></span><span class="status-lbl" data-l="footer.synced"></span></div>`;
document.querySelectorAll('[data-status-strip]').forEach((el) => {
  el.innerHTML = STATUS_STRIP_HTML;
  el.setAttribute('data-l-aria', 'footer.aria');
});

const gateView = $('gate-view');
const gateLocked = $('gate-locked');
const gateName = $('gate-name');
const gateNameTitle = $('gate-name-title');
const gateInviteBadge = $('gate-invite-badge');
const gateInviterHint = $('gate-inviter-hint');
const gateNameForm = $('gate-name-form');
const gateNameInput = $('gate-name-input');
const btnGateAnon = $('btn-gate-anon');
const gateWaiting = $('gate-waiting');
const gateWaitingText = $('gate-waiting-text');
const gateError = $('gate-error');
const gateMoved = $('gate-moved');
const gateErrorText = $('gate-error-text');
const btnGateHome = $('btn-gate-home');

const waitView = $('wait-view');
const waitWhen = $('wait-when');
const waitCountdown = $('wait-countdown');
const waitMember = $('wait-member');
const waitInvite = $('wait-invite');
const waitQrBox = $('wait-qr-box');

const stageView = $('stage-view');
const participantCountEl = $('participant-count');
const conductorHeaderActions = $('conductor-header-actions');
const btnOpenInviteStage = $('btn-open-invite-stage');
const btnOpenSongbook = $('btn-open-songbook');
const stageSongTitle = $('stage-song-title');
const stageSongTitlePlain = $('stage-song-title-plain');
const stageVerseLabel = $('stage-verse-label');
const stageDynamicLabel = $('stage-dynamic-label');
const btnAudioToggle = $('btn-audio-toggle');
const audioIcon = $('audio-icon');
const progressFill = $('progress-fill');
const auraGlow = $('aura-glow');

const breathBar = $('breath-bar');
const countdownOverlay = $('countdown-overlay');
const countdownNumber = $('countdown-number');
const linePrevEl = $('line-prev');
const lineActiveEl = $('line-active');
const lineNextEl = $('line-next');
const activeChordEl = $('active-chord');
const expressionDots = Array.from(document.querySelectorAll('.em-dot'));

const followerDock = $('follower-dock');
const followerSyncText = $('follower-sync-text');
const reclaimDock = $('reclaim-dock');
const btnReclaim = $('btn-reclaim');

const leaderDock = $('leader-dock');
const modeAutoBtn = $('mode-auto');
const modeConductorBtn = $('mode-conductor');
const versePillsEl = $('verse-pills');
const btnHandoff = $('btn-handoff');
const btnKamerton = $('btn-kamerton');
const orszakOverlay = $('orszak-overlay');
const orszakLabel = $('orszak-label');
const controlsAuto = $('controls-auto');
const controlsConductor = $('controls-conductor');
const btnRestart = $('btn-restart');
const btnPlayPause = $('btn-play-pause');
const playIcon = $('play-icon');
const btnTempoDown = $('btn-tempo-down');
const btnTempoUp = $('btn-tempo-up');
const tempoLabel = $('tempo-label');
const btnCondPrev = $('btn-cond-prev');
const btnCondNext = $('btn-cond-next');

const songbookModal = $('songbook-modal');
const btnCloseSongbook = $('btn-close-songbook');
const songSearch = $('song-search');
const songListEl = $('song-list');
const optChords = $('opt-chords');
const optAudioAll = $('opt-audio-all');

const handoffModal = $('handoff-modal');
const btnCloseHandoff = $('btn-close-handoff');
const handoffQrBox = $('handoff-qr-box');
const handoffExpires = $('handoff-expires');

const inviteModal = $('invite-modal');
const shareModal = $('share-modal');
const homeModal = $('home-modal');
const homeLines = document.querySelectorAll('[data-home-open]'); // up here: renderInstall() reads it early
const gateLockedIos = $('gate-locked-ios');
const shareQrBox = $('share-qr-box');
const shareOpenBtns = document.querySelectorAll('[data-share-open]');
const btnCloseInvite = $('btn-close-invite');
const inviteStatsLine = $('invite-stats-line');
const createLinkForm = $('create-link-form');
const inviteLabelInput = $('invite-label-input');
const inviteLinksList = $('invite-links-list');
const personalQrBox = $('personal-qr-box');

const announcementBanners = Array.from(document.querySelectorAll('[data-announcement-banner]'));
const announcementTexts = Array.from(document.querySelectorAll('[data-announcement-text]'));
const toastEl = $('toast');

function renderAnnouncement(text) {
  const clean = String(text || '').trim();
  announcementTexts.forEach((el) => {
    el.textContent = clean;
  });
  announcementBanners.forEach((el) => {
    el.hidden = !clean;
  });
}

// ==================== APP STATE ====================
// Not on the path to the first lyric: the synth, the QR generator and the text-carol timer load on demand.
// `audio` starts as a silent stand-in with the same surface and is swapped for the real engine once loaded.
let audio = {
  enabled: false,
  wanted: false,
  ensureContext() {
    loadAudio();
    return null;
  },
  setEnabled(flag) {
    this.wanted = Boolean(flag);
    this.enabled = this.wanted;
    if (flag) loadAudio();
  },
  resetSchedule() {},
  playKamerton() {},
  syncPlayhead() {},
};
let audioLoading = null;
function loadAudio() {
  if (!audioLoading) {
    audioLoading = import('./audio.js')
      .then((m) => {
        const engine = new m.CarolAudioEngine();
        engine.setEnabled(audio.wanted);
        audio = engine;
        updateStageChrome();
        startLoop();
      })
      .catch(() => {
        audioLoading = null; // offline blip: the next gesture tries again
      });
  }
  return audioLoading;
}

let qrModule = null;
/** Draw a QR code into el (the generator is fetched the first time one is needed). */
function fillQr(el, url, label) {
  const draw = (m) => {
    el.innerHTML = m.renderQrSvg(url, label ? { ...QR_COLORS, label } : QR_COLORS);
  };
  if (qrModule) draw(qrModule);
  else
    import('./qr.js')
      .then((m) => {
        qrModule = m;
        draw(m);
      })
      .catch(() => {});
}

let synthesizeTimedCarol = null; // from carol-timing.js, loaded together with the pack

let memberProfile = null;
let pendingInviteToken = null;
let pendingInviteMethod = 'link';
let pendingHandoffTicket = null;

let sessionJoined = false;
let isOwner = false; // this phone may reclaim the baton
let holding = false; // this phone conducts right now
// Roles (team/ROLES.md): a device that conducts (or an admin's) can look at the regular participant view. Conducting
// stays held on the server; this only decides what THIS screen shows, and nothing is sent.
const VIEW_SINGER_KEY = 'cantare_view_singer_v1';
let viewAsSinger = false;
try {
  viewAsSinger = sessionStorage.getItem(VIEW_SINGER_KEY) === '1';
} catch {
  /* private mode */
}
// Kolędowanie domowe (0.18.0): set while this member is in one ({ leaderName, leads }); null in the shared kolędowanie.
let home = null;
let homeOutAt = 0; // when this phone gave up a home's controls on leaving it
let pendingHomeInvite = null; // a member opened someone's invite: after sign-in, land in that person's kolędowanie domowe
const conducting = () => holding && !viewAsSinger;
const ownerView = () => isOwner && !viewAsSinger;
let schedule = { startAt: null, endAt: null, leadMs: 3500, effectiveLeadMs: 3500 };

let lastStateSyncAt = null;
let lastManualStepAt = 0;
let lastHeartbeatAt = 0;
let participantCount = 1;
let leaderConnected = true;
let handoffExpiresAt = 0;
let pendingReload = false;
let reloadingForUpdate = false;

let roomState = {
  songId: CAROLS[0].id,
  mode: 'auto',
  isPlaying: false,
  startBeat: 0,
  startedAtServerMs: 0,
  bpm: CAROLS[0].bpm,
  tempoScale: 1.0,
  manualLineIndex: 0,
  manualWordIndex: -1,
  showChords: false,
  audioPolicy: 'leader-only',
  kamertonNonce: 0,
  kamertonAtServerMs: 0,
  colorCheckStartMs: 0,
  colorCheckStepMs: 3000,
  colorCheckUntilMs: 0,
};

// Carol catalogue: the 5 hand-timed carols ship in the shell; the pack (text-only carols) is merged in later.
let allCarols = CAROLS.slice();
const timedCache = new Map(); // text-only carols get their word timing on first use, not at load
function findCarol(id) {
  const c = allCarols.find((x) => x.id === id);
  if (!c) return null;
  if (!c.textOnly) return c;
  let timed = timedCache.get(id);
  if (!timed) {
    timed = synthesizeTimedCarol(c.raw);
    timed.textOnly = true;
    timedCache.set(id, timed);
  }
  return timed;
}

// Shown for the moment between "conductor picked a carol" and "this phone has the pack": never the wrong lyrics.
function placeholderCarol(id) {
  return { id, title: '…', key: '', meter: '', bpm: 96, verseLengthBeats: 8, verses: [], pending: true };
}

let packVer = null;
let packLoading = false;
async function loadPack(meta) {
  if (packLoading) return;
  packLoading = true;
  try {
    const m = meta && meta.url ? meta : await (await fetch('/data/pack-meta.json')).json();
    if (!m || !m.url || m.ver === packVer) return;
    const [list, timing] = await Promise.all([fetch(m.url).then((r) => r.json()), import('./carol-timing.js')]);
    if (!Array.isArray(list)) return;
    synthesizeTimedCarol = timing.synthesizeTimedCarol;
    const builtIn = new Set(CAROLS.map((c) => c.id));
    const extra = [];
    for (const raw of list) {
      if (!raw || !raw.id || builtIn.has(raw.id) || !Array.isArray(raw.verses)) continue;
      extra.push({ id: raw.id, title: String(raw.title || raw.id), verses: raw.verses, bpm: raw.bpm || 96, textOnly: true, raw });
    }
    setGospel(list.filter((raw) => raw && raw.kind === 'gospel' && raw.ref && Array.isArray(raw.paragraphs)));
    extra.sort((a, b) => a.title.localeCompare(b.title, 'pl'));
    allCarols = CAROLS.concat(extra);
    timedCache.clear();
    packVer = m.ver;
    // The conductor may already be on a carol from the pack (or one that was just edited).
    if (currentCarol.pending || currentCarol.textOnly) {
      const carol = findCarol(roomState.songId);
      if (carol) setCurrentCarol(carol);
      updateStageChrome();
      startLoop();
    }
    renderSongbookList();
  } catch {
    // offline or congested: the 5 built-in carols still work; retried on the next config change or resync
  } finally {
    packLoading = false;
  }
}

let currentCarol = findCarol(roomState.songId) || CAROLS[0];
let timeline = buildSongTimeline(currentCarol);
let renderedLineIndex = -999;
let renderedMode = null;
let lastKamertonNonce = 0;
let wakeLock = null;
let toastTimer = null;
let deferredInstallPrompt = null;

// ==================== HELPERS ====================
function pluralPl(n, one, few, many) {
  const abs = Math.abs(n);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (abs === 1) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function showToast(message, { wrap = false } = {}) {
  // On the stage the toast sits just under the header, never on top of the title or the buttons.
  const header = stageView.hidden ? null : stageView.querySelector('.stage-header');
  toastEl.style.top = header ? `${Math.round(header.getBoundingClientRect().bottom + 8)}px` : '';
  toastEl.classList.toggle('compact', Boolean(header) && !wrap); // one short line in the gap above the lyric; a refusal with its next step may wrap
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 3200);
}

function isController() {
  return conducting();
}

function isAudioAllowedForMe() {
  return conducting() || roomState.audioPolicy === 'all';
}

function shouldShowChords() {
  return Boolean(roomState.showChords);
}

// Every timing decision reads the synced clock; nothing accumulates timer or frame deltas.
function getEffectiveNowMs() {
  return sync.getServerNow();
}

function computeCurrentBeat() {
  return beatAt(roomState, getEffectiveNowMs());
}

function isColorCheckActive(nowMs) {
  const until = roomState.colorCheckUntilMs || 0;
  return until > 0 && nowMs < until && nowMs >= (roomState.colorCheckStartMs || 0) - 60000;
}

/** Inside the admin's fixed time (or no time set), or the conductor is visibly doing something. */
function isLiveNow() {
  if (home) return true; // a kolędowanie domowe does not follow the shared schedule
  const now = getEffectiveNowMs();
  if (roomState.isPlaying || isColorCheckActive(now)) return true;
  if (schedule.startAt && now < schedule.startAt) return false;
  if (schedule.endAt && now >= schedule.endAt) return false;
  return true;
}

// Silent audio unlock: the name tap (or any later bare tap on the screen) is the only gesture a singer makes.
let audioChosenByUser = false; // the conductor's own toggle always wins over automatic enabling
function unlockAudio() {
  if (!audio.enabled && !audioChosenByUser) audio.setEnabled(true);
  const ctx = audio.ensureContext();
  if (ctx && ctx.state === 'running') document.removeEventListener('pointerdown', unlockAudio);
}
// The synth may still be loading at the first tap, and a context can only start inside a gesture,
// so every tap retries until it runs. (Singers hear it only when the conductor allows audio for all.)
document.addEventListener('pointerdown', unlockAudio, { passive: true });

// ==================== VIEWS ====================
function showOnly(view) {
  gateView.hidden = view !== gateView;
  waitView.hidden = view !== waitView;
  stageView.hidden = view !== stageView;
  renderRoles();
}

function showGate(mode, message = '') {
  showOnly(gateView);
  shareModal.hidden = true; // no account on this phone any more (moved, signed out)
  gateLocked.hidden = mode !== 'locked';
  gateName.hidden = mode !== 'name';
  gateWaiting.hidden = mode !== 'waiting';
  gateError.hidden = mode !== 'error';
  gateMoved.hidden = mode !== 'moved';
  // An installed iPhone app that opened without an account: say how to get it here.
  gateLockedIos.hidden = !(mode === 'locked' && isIos() && isStandalone());
  if (mode === 'waiting') gateWaitingText.textContent = message || t('gate.wait.access');
  if (mode === 'error') gateErrorText.textContent = message || t('gate.error.default');
}

function formatClock(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatRemaining(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.ceil(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function renderWaiting() {
  const now = getEffectiveNowMs();
  let when = t('wait.soon');
  let countdown = '';
  if (!sessionJoined) {
    when = t('wait.connecting');
  } else if (schedule.endAt && now >= schedule.endAt) {
    when = t('wait.ended');
  } else if (schedule.startAt && now < schedule.startAt) {
    // Shown in the phone's own time zone; the instant itself comes from the synced clock.
    const localStart = schedule.startAt - sync.clockOffsetMs;
    const sameDay = new Date(localStart).toDateString() === new Date().toDateString();
    when = sameDay
      ? t('wait.startsAt', { time: formatClock(localStart) })
      : t('wait.startsOn', {
          date: new Date(localStart).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }),
          time: formatClock(localStart),
        });
    countdown = t('wait.in', { t: formatRemaining(schedule.startAt - now) });
  }
  if (joinPending && joinSlow) countdown = countdown ? `${countdown} · ${t('join.pending')}` : t('join.pending');
  if (waitWhen.textContent !== when) waitWhen.textContent = when;
  if (waitCountdown.textContent !== countdown) waitCountdown.textContent = countdown;
  waitCountdown.hidden = !countdown;
}

/** Decide which screen a member sees. Singers never choose: the schedule and the conductor do. */
function refreshView() {
  if (!memberProfile) return;
  const wantStage = sessionJoined && (conducting() || ownerView() || isLiveNow());
  armSwitchTimer();
  if (wantStage ? !stageView.hidden : !waitView.hidden) {
    if (!wantStage) {
      renderWaiting();
      updateGospel();
    }
    return;
  }
  if (viewFadeBusy) return;
  const swap = () => {
    if (wantStage) {
      enterStage();
    } else {
      showOnly(waitView);
      updateMemberUi(memberProfile);
      stopAudioPump();
      audio.resetSchedule();
      requestWakeLock();
      renderWaiting();
    }
    updateGospel();
  };
  // Between the Gospel/waiting screen and the carols: a crossfade (300 ms out, 300 ms in). From the gate: at once.
  const from = !stageView.hidden ? stageView : !waitView.hidden ? waitView : null;
  if (!from) {
    swap();
    return;
  }
  viewFadeBusy = true;
  from.classList.add('view-fading');
  setTimeout(() => {
    from.classList.remove('view-fading');
    swap();
    const to = wantStage ? stageView : waitView;
    to.classList.add('view-fading');
    void to.offsetWidth; // start the fade-in from 0
    to.classList.remove('view-fading');
    viewFadeBusy = false;
  }, 300);
}

// The schedule flips the screen at a server-clock moment („Aktywuj” / „Zakończ” set it one lead ahead). The 1 s tick
// is too coarse for every phone to switch together, so a timer is kept on the next boundary.
let viewFadeBusy = false;
let switchTimer = 0;
let switchAt = 0;
function armSwitchTimer() {
  const now = getEffectiveNowMs();
  const next = [schedule.startAt, schedule.endAt].filter((x) => x && x > now).sort((a, b) => a - b)[0] || 0;
  if (next === switchAt) return;
  clearTimeout(switchTimer);
  switchAt = next;
  if (next) {
    switchTimer = setTimeout(() => {
      switchAt = 0;
      refreshView();
    }, Math.min(next - now, 0x7fffffff));
  }
}

// ==================== GOSPEL SCREEN (0.17.10, team/GOSPEL.md) ====================
// While the kolędowanie is not active, singers see the Christmas Gospel scrolling by itself. The text comes with the
// carol pack (no request of its own); until it has arrived the ordinary waiting card stays, so there is no empty box.
const GOSPEL_PX_PER_S = 12; // slow enough to read along: a line stays on screen for about half a minute
const gospelEl = $('gospel');
const gospelTrack = $('gospel-track');
const gospelBadge = $('gospel-badge');
let gospelPassages = [];
let gospelSized = false;
function setGospel(passages) {
  gospelPassages = passages;
  const copy = () => {
    const frag = document.createDocumentFragment();
    for (const p of passages) {
      const h = document.createElement('h3');
      h.className = 'gospel-ref';
      h.textContent = p.ref;
      frag.appendChild(h);
      for (const text of p.paragraphs) {
        const el = document.createElement('p');
        el.textContent = text;
        frag.appendChild(el);
      }
    }
    return frag;
  };
  const second = document.createElement('div');
  second.setAttribute('aria-hidden', 'true'); // the second copy only makes the loop seamless
  second.appendChild(copy());
  const first = document.createElement('div');
  first.appendChild(copy());
  gospelTrack.replaceChildren(first, second);
  gospelSized = false;
  updateGospel();
}
function sizeGospel() {
  const oneCopy = gospelTrack.offsetHeight / 2;
  if (!oneCopy) return;
  const line = parseFloat(getComputedStyle(gospelTrack.querySelector('p')).lineHeight) || 33;
  gospelTrack.style.setProperty('--gospel-s', `${Math.round(oneCopy / GOSPEL_PX_PER_S)}s`);
  gospelTrack.style.setProperty('--gospel-steps', String(Math.max(1, Math.round(oneCopy / line))));
  const calm = tierIdx === 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  gospelTrack.classList.toggle('stepped', calm);
  gospelSized = true;
}
function updateGospel() {
  const on = gospelPassages.length > 0 && !waitView.hidden && sessionJoined;
  waitView.classList.toggle('gospel-on', on);
  setHidden(gospelEl, !on);
  setHidden(gospelBadge, !on);
  if (on && !gospelSized) sizeGospel();
}
window.addEventListener('resize', () => {
  gospelSized = false;
  updateGospel();
});

const lyricStack = $('lyric-stack');
/** Arriving mid-song (late join, reopen, screen back on): the right word, faded in softly. No countdown replay. */
function softIn() {
  if (!roomState.isPlaying || tierIdx === 0 || typeof lyricStack.animate !== 'function') return;
  lyricStack.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
}

// ==================== NAME AND ROLES (0.17.11, team/ROLES.md) ====================
// Everyone sees the name they entered. An admin device gets „Admin · Prowadzący · imię”, a conductor „Prowadzący ·
// imię”; a regular singer gets no fields. Only whether this browser holds an admin login and whether this device
// conducts decide it; nothing is asked of the server.
const ADMIN_TOKEN_KEY = 'cantare_admin_token_v1'; // admin.js ADMIN_TOKEN_STORAGE
const MEMBER_NAME_KEY = 'cantare_member_name_v1'; // read by /admin for its third field
const roleBar = $('role-bar');
const roleBtns = Array.from(roleBar.querySelectorAll('.role-btn'));
const whoEls = document.querySelectorAll('[data-who]');
function isAdminDevice() {
  try {
    return Boolean(localStorage.getItem(ADMIN_TOKEN_KEY));
  } catch {
    return false;
  }
}
/** Pure: which fields a device shows and which one is active on this page. */
function roleFields({ admin, holding: holds, viewSinger }) {
  if (!admin && !holds) return { fields: [], active: null };
  const fields = admin ? ['admin', 'conductor', 'me'] : ['conductor', 'me'];
  return { fields, active: holds && !viewSinger ? 'conductor' : 'me' };
}
function renderRoles() {
  const name = memberProfile ? memberProfile.name || 'Anonim' : '';
  for (const el of whoEls) if (el.textContent !== name) el.textContent = name;
  const known = Boolean(memberProfile) && !memberProfile.provisional && !gateViewShown();
  const { fields, active } = known ? roleFields({ admin: isAdminDevice(), holding, viewSinger: viewAsSinger }) : { fields: [], active: null };
  for (const b of roleBtns) {
    const role = b.dataset.role;
    setHidden(b, !fields.includes(role));
    if (role === 'me' && b.textContent !== name) b.textContent = name || t('roles.me');
    b.setAttribute('aria-current', String(role === active));
  }
  setHidden(roleBar, fields.length === 0);
  document.documentElement.classList.toggle('has-roles', fields.length > 0);
}
const gateViewShown = () => !gateView.hidden;
/** Conducting was lost: the next time this device conducts it starts on the controls again. */
function forgetViewAsSinger() {
  viewAsSinger = false;
  try {
    sessionStorage.removeItem(VIEW_SINGER_KEY);
  } catch {
    /* ignore */
  }
}
function setViewAsSinger(on) {
  viewAsSinger = on;
  try {
    if (on) sessionStorage.setItem(VIEW_SINGER_KEY, '1');
    else sessionStorage.removeItem(VIEW_SINGER_KEY);
  } catch {
    /* ignore */
  }
  if (!stageView.hidden) renderRoleChrome();
  refreshView();
  renderRoles();
  renderInstall();
}
roleBar.addEventListener('click', (e) => {
  const b = e.target.closest('.role-btn');
  if (!b) return;
  const role = b.dataset.role;
  if (role === 'admin') {
    window.location.assign('/admin'); // this browser is already logged in there
  } else if (role === 'me') {
    setViewAsSinger(true); // the participant view; conducting stays held, nothing is sent
  } else if (holding) {
    setViewAsSinger(false); // back to the conductor controls
  } else {
    window.location.assign('/admin#session'); // an admin who does not conduct: „Przejmij prowadzenie” (two taps) is there
  }
});

const peopleEls = document.querySelectorAll('[data-people]');
function showPeople() {
  const n = String(participantCount);
  participantCountEl.textContent = n;
  for (const el of peopleEls) el.textContent = n;
}

function enterStage() {
  showOnly(stageView);
  renderedLineIndex = -999;
  renderRoleChrome();
  requestWakeLock();
  startLoop();
  softIn();
}

/** Singers: lyrics and the status footer, no controls. Conductor: the dock. Owner without the baton: one button. */
function renderRoleChrome() {
  renderRoles();
  stageView.classList.toggle('is-follower', !conducting());
  leaderDock.hidden = !conducting();
  reclaimDock.hidden = conducting() || !ownerView();
  followerDock.hidden = conducting() || ownerView();
  conductorHeaderActions.hidden = !conducting();
  btnHandoff.hidden = !(conducting() && (isOwner || home)); // in a kolędowanie domowe: two taps, a person from the list
  btnOpenSongbook.hidden = !conducting();
  stageSongTitlePlain.hidden = conducting();
  showPeople();
  if (!conducting()) {
    songbookModal.hidden = true;
    handoffModal.hidden = true;
    inviteModal.hidden = true;
  }
  renderedLineIndex = -999; // word spans are clickable only for the conductor
  renderVersePills();
  updateStageChrome();
  updateFollowerStatus();
}

function updateFollowerStatus() {
  let text = t('stage.sync.ok');
  if (joinPending && joinSlow) text = t('join.pending');
  else if (!sync.connected) text = t('stage.sync.reconnect');
  else if (!leaderConnected) text = t('stage.sync.noLeader');
  if (followerSyncText.textContent !== text) followerSyncText.textContent = text;
}

function updateMemberUi(profile) {
  memberProfile = profile;
  if (!profile) return;
  updateMoveLinks();

  const displayName = profile.name || 'Anonim';
  waitMember.textContent = `✦ ${displayName}`;

  const qrUrl = `${window.location.origin}/q/${profile.qrToken}`;
  if (profile.qrToken) {
    // Drawn only where it is looked at: the waiting screen, or the conductor's invite sheet.
    if (!waitView.hidden) fillQr(waitQrBox, qrUrl, t('wait.qr.aria'));
    if (!inviteModal.hidden) fillQr(personalQrBox, qrUrl, t('wait.qr.aria'));
    waitInvite.hidden = false;
  }
  for (const b of shareOpenBtns) b.hidden = !profile.qrToken;
  try {
    if (!profile.provisional) {
      localStorage.setItem(MEMBER_NAME_KEY, displayName);
      if (profile.id) localStorage.setItem('cantare_member_id_v1', profile.id); // /admin: is it this device that conducts?
    }
  } catch {
    /* ignore */
  }
  renderRoles();
  keepAddressPersonal();

  inviteStatsLine.textContent = t('invite.stats', {
    name: displayName,
    id: profile.id,
    n: profile.childrenCount || 0,
    link: profile.stats?.invitedViaLink || 0,
    qr: profile.stats?.invitedViaQr || 0,
  });

  const links = profile.links || [];
  inviteLinksList.innerHTML = '';

  if (links.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'invite-desc';
    empty.style.margin = '4px 0 0';
    empty.textContent = t('invite.link.none');
    inviteLinksList.appendChild(empty);
    return;
  }

  links.forEach((lnk) => {
    const url = `${window.location.origin}/i/${lnk.token}`;
    const item = document.createElement('div');
    item.className = 'invite-link-item';

    const top = document.createElement('div');
    top.className = 'invite-link-item-top';

    const lbl = document.createElement('span');
    lbl.className = 'invite-link-label';
    lbl.textContent = lnk.label || t('invite.link.default');

    const uses = document.createElement('span');
    uses.className = 'invite-link-uses';
    const cnt = lnk.usesCount || 0;
    uses.textContent = `${cnt} ${pluralPl(cnt, t('invite.uses.one'), t('invite.uses.few'), t('invite.uses.many'))}`;

    top.appendChild(lbl);
    top.appendChild(uses);

    const actions = document.createElement('div');
    actions.className = 'invite-link-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mini-btn mini-btn-gold';
    copyBtn.textContent = t('invite.link.copy');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
        showToast(t('invite.link.copied', { label: lnk.label }));
      } catch {
        showToast(url);
      }
    });
    actions.appendChild(copyBtn);

    if (navigator.share) {
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'mini-btn';
      shareBtn.textContent = t('invite.link.send');
      shareBtn.addEventListener('click', async () => {
        try {
          await navigator.share({
            title: `Cantare — ${lnk.label}`,
            text: t('invite.link.shareText', { label: lnk.label }),
            url,
          });
        } catch {
          // cancelled
        }
      });
      actions.appendChild(shareBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-btn mini-btn-del';
    delBtn.title = t('invite.link.delete');
    delBtn.setAttribute('aria-label', `${t('invite.link.delete')} ${lnk.label || ''}`);
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', () => {
      sync.deleteInviteLink(lnk.token);
    });
    actions.appendChild(delBtn);

    item.appendChild(top);
    item.appendChild(actions);
    inviteLinksList.appendChild(item);
  });
}

// ==================== WAKE LOCK ====================
async function requestWakeLock() {
  if (!('wakeLock' in navigator) || wakeLock || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch {
    // ignore
  }
}

// Back on screen (or after the OS froze our timers): fresh clock samples + fresh state, then jump to the right word.
function resyncNow() {
  sync.resync();
  renderedLineIndex = -999;
  audio.resetSchedule();
  if (memberProfile) {
    requestWakeLock();
    const wasOnStage = !stageView.hidden;
    refreshView();
    startLoop();
    if (wasOnStage) softIn();
  }
  if (packVer === null) loadPack();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') resyncNow();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) resyncNow();
});
window.addEventListener('online', resyncNow);

// ==================== SYNC CLIENT ====================
function applySession(msg) {
  const wasJoined = sessionJoined;
  sessionJoined = true;
  isOwner = msg.role === 'owner' || Boolean(msg.ownerCanReclaim);
  const wasHolding = holding;
  holding = msg.holder ? msg.holder === 'you' : msg.role === 'conductor' || msg.role === 'owner';
  // Lost, or received while the page is open (the server sends session_joined before baton): the controls come
  // first. Not on the first session of a page load: a holder who chose the participant view keeps it.
  if (wasHolding !== holding && (wasJoined || !holding)) forgetViewAsSinger();
  if (msg.schedule) schedule = { ...schedule, ...msg.schedule };
  // A session that arrives by polling (Orszak) is always the shared one: a kolędowanie domowe lives on the socket only.
  home = msg.viaCue ? null : msg.home || null;
  if (!home || !home.leads) hideHomeAsk();
  if (typeof msg.participantCount === 'number') participantCount = msg.participantCount;
  leaderConnected = msg.leaderConnected !== false;
  lastStateSyncAt = Date.now();
  if (msg.state) applyIncomingState(msg.state);
  renderHome();
  if (holding) unlockAudioIfPossible();
  if (!stageView.hidden) renderRoleChrome();
  refreshView();
  return wasHolding;
}

function unlockAudioIfPossible() {
  // No gesture here; the context resumes on the conductor's first press.
  if (!audio.enabled && !audioChosenByUser) audio.setEnabled(true);
}

const sync = new SyncClient({
  onConnectionChange(connected) {
    if (connected) lastHeartbeatAt = Date.now();
    renderHbDot(); // the one status dot goes grey the moment the connection drops
    updateFollowerStatus();
    renderHome();
  },
  onHeartbeat(ts) {
    lastHeartbeatAt = ts;
  },
  onMemberAuthed(profile) {
    updateMemberUi(profile);
    if (pendingHomeInvite) {
      // Their own address (an iPhone reloads it) is not an invitation; the server ignores every other no-op too.
      const token = pendingHomeInvite;
      pendingHomeInvite = null;
      if (token !== profile.qrToken) sync.home('home_join_invite', { token });
    }
    cleanUrl();
    if (pendingHandoffTicket) {
      const ticket = pendingHandoffTicket;
      pendingHandoffTicket = null;
      sync.handoffClaim(ticket);
    }
    refreshView();
  },
  onMemberMoved() {
    showMovedHere();
  },
  onMemberUnauthed() {
    memberProfile = null;
    sessionJoined = false;
    if (pendingHandoffTicket) {
      showHandoffNameGate();
    } else if (!pendingInviteToken) {
      showGate('locked');
    }
  },
  onMemberProfile(profile, notice) {
    updateMemberUi(profile);
    if (notice && holding) showToast(notice);
  },
  onMemberJoinedNotice(msg) {
    if (msg.profile) updateMemberUi(msg.profile);
    if (!holding) return; // singers get no pop-ups while singing
    const key = msg.linkLabel ? 'invite.joined.label' : msg.method === 'qr' ? 'invite.joined.qr' : 'invite.joined.link';
    showToast(t(key, { name: msg.childName, label: msg.linkLabel || '' }));
  },
  onInviteReady(msg) {
    if (pendingHandoffTicket && !sync.memberToken) {
      showHandoffNameGate(); // a valid conductor code: the hand-off name form
      return;
    }
    if (msg.label) {
      gateInviteBadge.textContent = `✦ ${msg.label}`;
      gateInviteBadge.hidden = false;
    } else {
      gateInviteBadge.hidden = true;
    }
    gateNameTitle.textContent = t('gate.name.title');
    gateInviterHint.textContent = t('gate.name.hintFrom', { name: msg.inviterName });
    showGate('name');
    setTimeout(() => gateNameInput.focus(), 60);
  },
  onInviteAdmitted(msg) {
    pendingInviteToken = null;
    updateMemberUi(msg.profile);
    cleanUrl();
    if (pendingHandoffTicket) {
      const ticket = pendingHandoffTicket;
      pendingHandoffTicket = null;
      sync.handoffClaim(ticket);
    }
    refreshView();
  },
  onInviteInvalid(msg) {
    const wasHandoff = Boolean(pendingHandoffTicket);
    pendingInviteToken = null;
    pendingHandoffTicket = null;
    showGate('error', wasHandoff ? t('handoff.invalid') : msg.message || t('gate.error.default'));
  },
  onPlaylist(msg) {
    setPlaylist(msg.items);
  },
  onSessionJoined(msg) {
    if (!msg.viaCue) setPlaylist(msg.playlist); // only a device that can conduct gets one
    if (!msg.viaCue && !joinPending) sync.stopCuePolling?.(); // the socket carries the state from here (not in cue mode: no WS session arrives there)
    const wasHome = home;
    const wasHolding = applySession(msg);
    // a shared conductor back from their own kolędowanie domowe: the „…zakończone” line stays, no second toast over it
    const backFromHome = !home && Date.now() - homeOutAt < 2000;
    if (holding && !wasHolding && !backFromHome) showToast(t(home ? (wasHome ? 'handoff.gotIt' : 'home.started') : 'handoff.gotIt'));
    else if (!holding && wasHolding && home && wasHome) showToast(t('home.given'));
    if (!homeModal.hidden) renderHomeSheet();
  },
  onBaton(msg) {
    const wasHolding = holding;
    isOwner = Boolean(msg.ownerCanReclaim);
    holding = msg.holder === 'you';
    if (wasHolding !== holding) forgetViewAsSinger(); // lost, or just received: the controls come first
    if (holding !== wasHolding) {
      if (holding) showToast(t(isOwner ? 'handoff.reclaimed' : 'handoff.gotIt'));
      else showToast(t(isOwner ? 'handoff.borrowed' : 'handoff.takenBack'));
    }
    if (!stageView.hidden) renderRoleChrome();
    refreshView();
  },
  onHandoffTicket(msg) {
    const url = `${window.location.origin}/c/${msg.ticket}`;
    fillQr(handoffQrBox, url, t('handoff.qr.aria'));
    handoffExpiresAt = Number(msg.expiresAt) || sync.getServerNow() + 120000;
    renderHandoffExpiry();
    handoffModal.hidden = false;
  },
  onConfigChanged(msg) {
    applyConfig(msg);
  },
  onStateSync(state) {
    lastStateSyncAt = Date.now();
    applyIncomingState(state);
    refreshView();
  },
  onPresence(msg) {
    participantCount = msg.participantCount || 1;
    leaderConnected = msg.leaderConnected !== false;
    showPeople();
    updateFollowerStatus();
  },
  onAnnouncement(msg) {
    renderAnnouncement(msg?.text || '');
  },
  onHome(msg) {
    onHomeMessage(msg);
  },
  onError(err) {
    if (/^(HOME_|IN_HOME)/.test(err.code || '')) {
      showToast(err.message || t('error.generic'), { wrap: true }); // always said in full: the person stays where they are
      return;
    }
    if (err.code === 'HANDOFF_INVALID') {
      showToast(t('handoff.invalid'));
      return;
    }
    if (err.code === 'TAKEOVER_STALE') {
      // ADMIN 0.17.5: two admin devices pressed „Przejmij prowadzenie”; the first claim won, this one sings along.
      showToast(t('takeover.stale'));
      refreshView();
      return;
    }
    if (err.code === 'NOT_LEADER') {
      // The baton moved; ask the server who holds it instead of guessing.
      sync.resync();
      showToast(t('conductor.notLeader'));
      return;
    }
    if (!memberProfile) {
      if (err.code === 'NAME_REQUIRED') showToast(t('gate.name.missing'));
      else showGate('error', err.message || t('gate.error.default'));
      return;
    }
    if (holding || isOwner) showToast(err.message || t('error.generic'));
  },
});

// No voids (owner rule, hotfix 0.17.8): the address bar of a member is never the generic root. It is their personal
// invite (/q/<token>), so whatever the browser itself shares, bookmarks or puts on the home screen is rooted in the
// tree. On an iPhone in Safari it also carries a one-time claim (?a=…): a home-screen app has separate storage, and
// with the claim it opens as the same member instead of at the gate. Someone else opening that address is not in
// standalone mode, so for them it is an ordinary invite.
const INSTALL_CLAIM_KEY = 'cantare_install_claim_v1';
const manifestLink = document.querySelector('link[rel="manifest"]');
let installClaim = null; // { token, exp } kept in this browser's storage and reused until it is used or expires
try {
  installClaim = JSON.parse(localStorage.getItem(INSTALL_CLAIM_KEY) || 'null');
} catch {
  /* private mode */
}
let installClaimChecked = false; // asked the server once on this page load
let installClaimBusy = false;
function personalAddress() {
  const q = memberProfile && memberProfile.qrToken;
  if (!q) return '/';
  const claim = wantsInstallClaim() && installClaimChecked && installClaim && installClaim.token;
  return claim ? `/q/${q}?a=${claim}` : `/q/${q}`;
}
function cleanUrl() {
  const want = personalAddress();
  try {
    if (window.location.pathname + window.location.search !== want) window.history.replaceState({}, '', want);
  } catch {
    // ignore
  }
  // The manifest an iPhone reads at „Do ekranu początkowego” starts the app at the same address.
  const href = want.includes('?a=') ? `/manifest.webmanifest?s=${encodeURIComponent(want)}` : '/manifest.webmanifest';
  if (manifestLink && manifestLink.getAttribute('href') !== href) manifestLink.setAttribute('href', href);
}
/** Keep the address personal once nothing in it is still needed (an invite or hand-off in progress reads it first). */
function keepAddressPersonal() {
  if (!memberProfile || pendingInviteToken || pendingHandoffTicket || joinPending) return;
  cleanUrl();
  if (!wantsInstallClaim() || installClaimChecked || installClaimBusy || !sync.memberToken) return;
  installClaimBusy = true;
  fetch('/api/install-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ memberToken: sync.memberToken, have: installClaim ? installClaim.token : undefined }),
    cache: 'no-store',
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d || !d.token) return;
      installClaim = { token: d.token, exp: d.expiresAt };
      installClaimChecked = true;
      try {
        localStorage.setItem(INSTALL_CLAIM_KEY, JSON.stringify(installClaim));
      } catch {
        /* ignore */
      }
      cleanUrl();
    })
    .catch(() => {})
    .finally(() => {
      setTimeout(() => {
        installClaimBusy = false; // offline: try again later
      }, 5000);
    });
}

function applyConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  if (cfg.labels) {
    setLabelOverrides(cfg.labels);
    applyLabels();
    if (sessionJoined) renderHome(); // its text is set here, not by data-l
    try {
      localStorage.setItem('cantare-boot-text', JSON.stringify([t('boot.wait'), t('boot.sub')]));
    } catch {
      // ignore
    }
    if (memberProfile) updateMemberUi(memberProfile);
    renderedLineIndex = -999;
    renderSongbookList();
    updateStageChrome();
    updateFollowerStatus();
  }
  if ('announcement' in cfg) {
    renderAnnouncement(typeof cfg.announcement === 'string' ? cfg.announcement : cfg.announcement?.text);
  }
  for (const k of ['startAt', 'endAt', 'leadMs', 'effectiveLeadMs']) {
    if (k in cfg) schedule[k] = cfg[k];
  }
  // The pack is not needed to show the first lyric, so it waits until the shell has settled.
  if (cfg.pack && cfg.pack.ver !== packVer) setTimeout(() => loadPack(cfg.pack), currentCarol.pending ? 0 : 1500);
  refreshView();
}

function loadConfig() {
  fetch('/api/config', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg) => {
      if (!cfg) throw new Error('no config');
      applyConfig(cfg);
    })
    .catch(() => {
      // Offline or congested: the pack this phone already holds is found through the cached pack meta.
      if (packVer === null) loadPack();
    });
}

// ==================== STATE APPLICATION & DISPATCH ====================
function setCurrentCarol(carol) {
  currentCarol = carol;
  timeline = buildSongTimeline(currentCarol);
  renderedLineIndex = -999;
  if (!timeline.flatLines.length) {
    stageVerseLabel.textContent = '';
    stageDynamicLabel.textContent = '';
  }
  audio.resetSchedule();
  renderSongbookList();
  renderVersePills();
}

function applyIncomingState(nextState) {
  const prevSongId = roomState.songId;
  const prevPlaying = roomState.isPlaying;
  const prevStartBeat = roomState.startBeat;
  const prevManualLine = roomState.manualLineIndex;
  const prevManualWord = roomState.manualWordIndex;

  roomState = { ...roomState, ...nextState };
  renderInstall(); // gone the moment a song starts
  if (
    roomState.mode === 'conductor' &&
    (roomState.manualLineIndex !== prevManualLine || roomState.manualWordIndex !== prevManualWord)
  ) {
    lastManualStepAt = Date.now();
  }

  if (roomState.songId !== prevSongId || currentCarol.id !== roomState.songId) {
    const carol = findCarol(roomState.songId);
    if (carol) {
      if (carol !== currentCarol) setCurrentCarol(carol);
    } else {
      setCurrentCarol(placeholderCarol(roomState.songId));
      loadPack();
    }
  }

  if (roomState.startBeat !== prevStartBeat || roomState.isPlaying !== prevPlaying) {
    audio.resetSchedule();
  }

  if (roomState.kamertonNonce && roomState.kamertonNonce !== lastKamertonNonce) {
    const first = lastKamertonNonce === 0 && !sessionJoined;
    lastKamertonNonce = roomState.kamertonNonce;
    const delayMs = roomState.kamertonAtServerMs - getEffectiveNowMs();
    // A stale nonce from a state snapshot (reload, late join) must not chime.
    if (!first && delayMs > -1500 && isAudioAllowedForMe() && audio.enabled) {
      audio.playKamerton(currentCarol, Math.max(0.02, delayMs / 1000));
      if (conducting()) showToast(t('stage.kamerton.toast', { key: currentCarol.key || '' }));
    }
  }

  updateStageChrome();
  startLoop();
  maybeReloadForUpdate();
}

function dispatchLeaderAction(action, extra = {}) {
  if (!conducting()) return;
  sync.sendLeaderAction(action, extra);
}

function updateStageChrome() {
  updateMoveLinks();
  stageSongTitle.textContent = currentCarol.title;
  stageSongTitlePlain.textContent = currentCarol.title;
  playIcon.textContent = roomState.isPlaying ? '⏸' : '▶';
  tempoLabel.textContent = `${Math.round(roomState.tempoScale * 100)}%`;

  const isConductor = roomState.mode === 'conductor';
  modeAutoBtn.classList.toggle('active', !isConductor);
  modeAutoBtn.setAttribute('aria-selected', String(!isConductor));
  modeConductorBtn.classList.toggle('active', isConductor);
  modeConductorBtn.setAttribute('aria-selected', String(isConductor));

  controlsAuto.hidden = isConductor;
  controlsConductor.hidden = !isConductor;

  optChords.checked = Boolean(roomState.showChords);
  optAudioAll.checked = roomState.audioPolicy === 'all';

  const active = audio.enabled;
  audioIcon.textContent = active ? '🔊' : '🔇';
  btnAudioToggle.classList.toggle('active', active);
}

function renderVersePills() {
  versePillsEl.innerHTML = '';
  if (!conducting()) return;
  timeline.verseOffsets.forEach((v, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'verse-pill';
    btn.textContent = String(idx + 1);
    btn.title = v.label;
    btn.setAttribute('aria-label', v.label);
    btn.dataset.verseIdx = String(idx);
    btn.addEventListener('click', () => {
      audio.ensureContext();
      dispatchLeaderAction('seek', {
        beat: v.startBeat,
        manualLineIndex: v.firstLineIndex,
      });
    });
    versePillsEl.appendChild(btn);
  });
}

function foldPl(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// Full-text search (Q2): carol-search.js loads on the first focus of the box, never on the path to the first
// lyric. Its index is built from allCarols (5 timed + the cached pack) and rebuilt when the pack changes.
let carolSearch = null;
let carolSearchLoading = false;
let searchIndex = null;
let searchIndexOf = null;
const SEARCH_LIMIT = 50;
let searchBuilding = null;
function carolSearchIndex() {
  // Typed before the background build finished: build at once (rare; the keyboard takes longer to open).
  if (searchIndexOf !== allCarols) {
    searchIndex = carolSearch.buildIndex(allCarols);
    searchIndexOf = allCarols;
  }
  return searchIndex;
}
function prebuildCarolSearch() {
  if (searchIndexOf === allCarols || searchBuilding === allCarols) return;
  const of = (searchBuilding = allCarols);
  carolSearch.buildIndexAsync(of).then((ix) => {
    if (searchBuilding === of) searchBuilding = null;
    if (allCarols === of && searchIndexOf !== of) {
      searchIndex = ix;
      searchIndexOf = of;
    }
    // Warm the row renderer too (detached rows, dropped): cold first keystrokes were the slowest ones.
    setTimeout(() => {
      const r = carolSearch.search(ix, 'w z', { limit: 8 });
      for (const hit of r ? r.results : []) songItem(hit.carol, hit);
    }, 0);
  });
}
function loadCarolSearch() {
  if (carolSearch) {
    // Build (or rebuild after a pack change) in slices while the keyboard opens, not on the first keystroke.
    prebuildCarolSearch();
    return;
  }
  if (carolSearchLoading) return;
  carolSearchLoading = true;
  import('./carol-search.js')
    .then((m) => {
      carolSearch = m;
      if (songSearch.value.trim()) renderSongbookList();
      else prebuildCarolSearch();
    })
    .catch(() => {})
    .finally(() => {
      carolSearchLoading = false;
    });
}

// One row template cloned per carol and one delegated click listener: a search re-renders up to 50 rows per
// keystroke, so rows are cheap to make (no per-row closures, 1 clone instead of 6 createElement calls).
let songRowTpl = null;
const songRowCarol = new WeakMap();
function songItem(carol, hit) {
  if (!songRowTpl) {
    songRowTpl = document.createElement('button');
    songRowTpl.type = 'button';
    songRowTpl.className = 'song-item';
    songRowTpl.innerHTML =
      '<div class="song-item-main"><span class="song-item-title"></span><span class="song-item-sub"></span></div><span class="song-item-badge"></span>';
  }
  const item = songRowTpl.cloneNode(true);
  if (carol.id === currentCarol.id) item.classList.add('active');
  const left = item.firstChild;
  const [title, sub] = left.children;
  if (hit) title.appendChild(carolSearch.renderMarked(document, hit.title));
  else title.textContent = carol.title;
  const n = carol.verses.length;
  const verses = `${n} ${pluralPl(n, t('plural.verse.one'), t('plural.verse.few'), t('plural.verse.many'))}`;
  sub.textContent = carol.mood ? `${carol.mood} · ${verses}` : verses;
  if (hit && hit.snippet.text) {
    const snip = document.createElement('span');
    snip.className = 'song-item-snip';
    snip.appendChild(carolSearch.renderMarked(document, hit.snippet));
    left.appendChild(snip);
  }
  item.lastChild.textContent = carol.textOnly ? t('songbook.textOnly') : `${carol.meter} · ${carol.key}`;
  songRowCarol.set(item, carol);
  return item;
}

// Playlist (team/PLAYLIST.md §5): carol ids chosen in /admin, in order. Shown first in the songbook, the next one
// marked. A tap on a playlist row is an ordinary songbook tap (chooses the carol; ▶ starts it).
let playlistIds = [];
function setPlaylist(items) {
  playlistIds = Array.isArray(items) ? items.filter((id) => typeof id === 'string') : [];
  renderSongbookList();
}
function songSection(label) {
  const h = document.createElement('p');
  h.className = 'song-section';
  h.textContent = label;
  return h;
}

songListEl.addEventListener('click', (e) => {
  const item = e.target.closest('.song-item');
  const carol = item && songRowCarol.get(item);
  if (!carol) return;
  audio.ensureContext();
  dispatchLeaderAction('select_song', { songId: carol.id, bpm: carol.bpm });
  // Text-only carols have estimated timing, so they open in Dyrygent (tap per line); Z rytmem stays available.
  if (carol.textOnly) dispatchLeaderAction('set_mode', { mode: 'conductor', manualLineIndex: 0 });
  songbookModal.hidden = true;
});

function renderSongbookList() {
  if (songbookModal.hidden) return; // built on open; 250+ carols are not worth keeping in the DOM
  const raw = songSearch.value.trim();
  const frag = document.createDocumentFragment();
  let shown = 0;
  let more = 0;
  if (raw && carolSearch) {
    const r = carolSearch.search(carolSearchIndex(), songSearch.value, { limit: SEARCH_LIMIT });
    for (const hit of r ? r.results : []) {
      frag.appendChild(songItem(hit.carol, hit));
      shown += 1;
    }
    more = r ? r.total - shown : 0;
  } else {
    // Empty box, or the search module is still loading: the plain title filter.
    const q = foldPl(raw);
    if (!q) {
      // Carols the phone does not have (pack still loading) are skipped; they appear once it arrives.
      const listed = playlistIds.map((id) => allCarols.find((c) => c.id === id)).filter(Boolean);
      if (listed.length) {
        const nextId = nextOnPlaylist(listed.map((c) => c.id), currentCarol.id);
        frag.appendChild(songSection(t('songbook.playlist')));
        listed.forEach((carol, i) => {
          const item = songItem(carol, null);
          item.classList.add('song-item-listed');
          const main = item.firstChild;
          main.firstChild.textContent = `${i + 1}. ${carol.title}`;
          if (carol.id === nextId) {
            const mark = document.createElement('span');
            mark.className = 'song-item-next';
            mark.textContent = t('songbook.next');
            main.insertBefore(mark, main.firstChild);
          }
          frag.appendChild(item);
        });
        frag.appendChild(songSection(t('songbook.all')));
      }
    }
    for (const carol of allCarols) {
      if (q && !foldPl(carol.title).includes(q)) continue;
      frag.appendChild(songItem(carol, null));
      shown += 1;
    }
  }
  if (more > 0) {
    const note = document.createElement('p');
    note.className = 'invite-desc';
    note.textContent = t('songbook.more', { n: shown, total: shown + more });
    frag.appendChild(note);
  }
  if (!shown) {
    const empty = document.createElement('p');
    empty.className = 'invite-desc';
    empty.textContent = t('songbook.empty');
    frag.appendChild(empty);
  }
  songListEl.replaceChildren(frag);
}

// ==================== EXPRESSIVE LYRIC RENDERER ====================
// Sync first. Nothing here runs per frame: tick() reads the synced clock, puts the screen in the state
// that clock demands (skipping anything a late timer missed), and sleeps until the next event
// (a word starting or ending, a breath cue, a countdown number, a colour step).
// All motion between events is CSS on opacity/transform, so the compositor does it.

let wordEls = []; // .word spans of the active line
let wordState = []; // 0 = resting, 1 = active, 2 = sung
let lineWordsLit = null; // conductor-line flag currently applied

function renderThreeTierLines(lineIndex, mode) {
  if (renderedLineIndex === lineIndex && renderedMode === mode) return;
  renderedLineIndex = lineIndex;
  renderedMode = mode;

  const lines = timeline.flatLines;
  const prevLine = lines[lineIndex - 1] || null;
  const currLine = lines[lineIndex] || null;
  const nextLine = lines[lineIndex + 1] || null;

  linePrevEl.textContent = prevLine ? prevLine.words.map((w) => w.text).join(' ') : '';
  lineNextEl.textContent = nextLine ? nextLine.words.map((w) => w.text).join(' ') : '';

  lineActiveEl.textContent = '';
  const lineChars = currLine ? currLine.words.reduce((n, w) => n + w.text.length + 1, 0) : 0;
  lineActiveEl.classList.toggle('long', lineChars > 30 && lineChars <= 50);
  lineActiveEl.classList.toggle('xlong', lineChars > 50);
  wordEls = [];
  wordState = [];
  lineWordsLit = null;
  if (!currLine) return;

  const controller = isController();
  const frag = document.createDocumentFragment();
  currLine.words.forEach((word, wIdx) => {
    const span = document.createElement('span');
    span.className = `word dyn-${word.dyn}${word.swell ? ' swell' : ''}${controller ? ' clickable' : ''}`;
    span.style.setProperty('--pitch-y', `${Math.round(-(word.pitch || 0) * 2.6)}px`);
    span.dataset.wordIdx = String(wIdx);
    const base = document.createElement('span');
    base.className = 'wb';
    base.textContent = word.text;
    const lit = document.createElement('span');
    lit.className = 'wl';
    lit.setAttribute('aria-hidden', 'true');
    lit.textContent = word.text;
    span.append(base, lit);

    if (controller) {
      span.addEventListener('click', () => {
        audio.ensureContext();
        if (roomState.mode === 'conductor') {
          dispatchLeaderAction('conductor_step', { lineIndex, wordIndex: wIdx });
        } else {
          dispatchLeaderAction('seek', { beat: word.absStart, manualLineIndex: lineIndex });
        }
      });
    }
    wordEls.push(span);
    wordState.push(0);
    frag.appendChild(span);
  });
  lineActiveEl.appendChild(frag);
  fitLitWords(currLine);

  stageVerseLabel.textContent = `${currLine.verseLabel} / ${currentCarol.verses.length}`;
  stageDynamicLabel.textContent = currLine.dynamicLabel || currentCarol.mood || '';

  if (controller) {
    versePillsEl.querySelectorAll('.verse-pill').forEach((p, idx) => {
      p.classList.toggle('active', idx === currLine.verseIndex);
    });
  }
}

function setWordState(idx, state) {
  if (wordState[idx] === state) return false;
  wordState[idx] = state;
  const cl = wordEls[idx].classList;
  cl.toggle('active', state === 1);
  cl.toggle('sung', state === 2);
  return true;
}

function setLineLit(on) {
  if (lineWordsLit === on) return;
  lineWordsLit = on;
  lineActiveEl.classList.toggle('conductor-line', on);
}

// The lit layer of a word is heavier and scaled up, so it is wider than the resting word it covers. Left
// alone it eats the space to the next word. Once per drawn line: read both widths (one layout
// pass, all reads before all writes) and give each word a --fit factor, so the lit word reaches at most
// LIT_OVERHANG_EM past each side of its slot (the word gap is 0.3em). Transform only; nothing moves in the flow.
function fitLitWords(line) {
  if (!wordEls.length) return;
  const emPx = parseFloat(getComputedStyle(lineActiveEl).fontSize) || 16;
  const sizes = wordEls.map((el) => [el.firstChild.offsetWidth, el.lastChild.offsetWidth]);
  for (let i = 0; i < wordEls.length; i += 1) {
    const fit = litFit(sizes[i][0], sizes[i][1], LIT_SCALE[line.words[i]?.dyn] || 1.05, emPx);
    if (fit < 1) wordEls[i].style.setProperty('--fit', String(fit));
  }
  // Take the fitted size as the starting style without animating into it: otherwise the first word of the
  // line would shrink from its unfitted width while it lights up.
  lineActiveEl.classList.add('fitting');
  void lineActiveEl.offsetWidth;
  lineActiveEl.classList.remove('fitting');
}

let shownDyn = null;
function updateExpressionAtmosphere(dyn) {
  if (dyn === shownDyn) return;
  shownDyn = dyn;
  const levelIdx = Math.max(0, DYN_LEVELS.indexOf(dyn || 'mp'));
  auraGlow.style.opacity = String(DYN_AURA[dyn] ?? 0.35);
  expressionDots.forEach((dot, idx) => {
    dot.classList.toggle('lit', idx <= levelIdx);
  });
}

function findLineIndexForBeat(beat) {
  return lineIndexAt(timeline, beat);
}

function setChord(line) {
  const chord = shouldShowChords() && line?.chord ? line.chord : '';
  if (activeChordEl.hidden !== !chord) activeChordEl.hidden = !chord;
  if (chord && activeChordEl.textContent !== chord) activeChordEl.textContent = chord;
}

function setHidden(el, hidden) {
  if (el.hidden !== hidden) el.hidden = hidden;
}

let lastPct = -1;
/** Progress hair-line: a compositor transform that glides to where the song will be at the next event. */
function setProgress(pct, glideMs = 0) {
  const v = Math.max(0, Math.min(1, pct));
  if (Math.abs(v - lastPct) < 0.0005) return;
  lastPct = v;
  progressFill.style.transitionDuration = `${Math.max(0, Math.round(glideMs))}ms`;
  progressFill.style.transform = `scaleX(${v.toFixed(4)})`;
}

/** Admin colour check. Returns the server time of its next change, or Infinity. */
function renderOrszakColorCheck(nowMs) {
  const startMs = roomState.colorCheckStartMs || 0;
  const untilMs = roomState.colorCheckUntilMs || 0;
  const stepMs = roomState.colorCheckStepMs || 3000;

  if (untilMs > 0 && nowMs >= startMs && nowMs < untilMs) {
    const idx = Math.min(ORSZAK_COLORS.length - 1, Math.floor((nowMs - startMs) / stepMs));
    const phase = ORSZAK_COLORS[idx];
    const cls = `orszak-overlay ${phase.cls}`;
    if (orszakOverlay.className !== cls) {
      orszakOverlay.className = cls;
      orszakLabel.textContent = t(phase.key);
    }
    setHidden(orszakOverlay, false);
    return Math.min(untilMs, startMs + (idx + 1) * stepMs);
  }
  setHidden(orszakOverlay, true);
  return untilMs > 0 && nowMs < startMs ? startMs : Infinity;
}

// A timer that fires a few ms early still lights the word: the frame it lands on is the right one.
const EARLY_MS = 6;
let stateEpoch = 0; // bumped whenever playback state, carol or clock is replaced
let seenEpoch = -1;
let seenBeat = 0;

/** Z rytmem. Returns the server time of the next event, or Infinity when nothing is moving. */
function renderAuto(nowMs) {
  const lines = timeline.flatLines;
  const beatsPerMs = (roomState.bpm * roomState.tempoScale) / 60000;
  // Armed = a resume from the middle is waiting out its lead time: hold at the resume point, breath cue on.
  const armed = isArmed(roomState, nowMs + EARLY_MS);
  const playing = roomState.isPlaying && !armed;
  const rawBeat = beatAt(roomState, armed ? nowMs + EARLY_MS : nowMs);
  const beat = rawBeat + (playing ? EARLY_MS * beatsPerMs : 0);
  const totalBeats = timeline.totalBeats;
  let nextBeat = Infinity;
  const wake = (b) => {
    if (b > beat && b < nextBeat) nextBeat = b;
  };

  if (playing && isController() && !currentCarol.pending) {
    if (rawBeat >= totalBeats + 0.5) dispatchLeaderAction('pause');
    else wake(totalBeats + 0.5);
  }

  if (playing && beat < 0) {
    const { label, nextMs } = countdownAt(roomState, nowMs + EARLY_MS, schedule.effectiveLeadMs ?? schedule.leadMs);
    if (countdownNumber.textContent !== label) countdownNumber.textContent = label;
    setHidden(countdownOverlay, false);
    wake(rawBeat + (nextMs - nowMs) * beatsPerMs);
  } else {
    setHidden(countdownOverlay, true);
  }

  const clampedBeat = Math.max(0, Math.min(totalBeats, beat));
  const lineIdx = findLineIndexForBeat(clampedBeat);
  renderThreeTierLines(lineIdx, 'auto');
  setLineLit(false);

  const currLine = lines[lineIdx];
  const nextLine = lines[lineIdx + 1];
  setChord(currLine);

  // Resume hold: the breath cue comes on 1.6 beats before the restart (12 ms slack for an early timer).
  const armedBreath = armed && roomState.startedAtServerMs - nowMs <= 1.6 / beatsPerMs + EARLY_MS + 12;
  let inhaling = (playing && beat < 0) || armedBreath;
  if (playing && currLine?.breathBefore) {
    const a = currLine.startBeat - 1.6;
    const b = currLine.startBeat + 0.1;
    if (beat >= a && beat < b) inhaling = true;
    wake(a);
    wake(b);
  }
  if (playing && nextLine?.breathBefore) {
    const a = nextLine.startBeat - 1.4;
    const b = nextLine.startBeat;
    if (beat >= a && beat < b) inhaling = true;
    wake(a);
    wake(b);
  }
  if (breathBar.classList.contains('inhaling') !== inhaling) breathBar.classList.toggle('inhaling', inhaling);

  let activeDyn = currLine?.words?.[0]?.dyn || 'mp';
  if (currLine) {
    wake(currLine.endBeat);
    const wasSeeking = roomState.startBeat > 0;
    for (let idx = 0; idx < currLine.words.length; idx += 1) {
      const word = currLine.words[idx];
      const isActive = playing && beat >= word.absStart && beat < word.absEnd;
      const isSung = !isActive && beat >= word.absEnd && (playing || wasSeeking);
      if (isActive) {
        activeDyn = word.dyn;
        if (wordState[idx] !== 1) {
          // A real onset: the previous tick of this same playback saw the song before this word.
          // (Joining or seeking into the middle of a word is not lateness.)
          const scheduled = seenEpoch === stateEpoch && seenBeat < word.absStart;
          noteWordOnset(lineIdx, idx, scheduled ? (rawBeat - word.absStart) / beatsPerMs : null);
        }
      }
      setWordState(idx, isActive ? 1 : isSung ? 2 : 0);
      wake(word.absStart);
      wake(word.absEnd);
    }
  }
  updateExpressionAtmosphere(playing ? activeDyn : 'p');
  seenEpoch = stateEpoch;
  seenBeat = rawBeat;

  const pctNow = totalBeats > 0 ? clampedBeat / totalBeats : 0;
  if (armed) {
    setProgress(pctNow, 140);
    return armedBreath ? roomState.startedAtServerMs : roomState.startedAtServerMs - 1.6 / beatsPerMs;
  }
  if (!playing || nextBeat === Infinity || totalBeats <= 0) {
    setProgress(pctNow, 140);
    return Infinity;
  }
  const nextMs = nowMs + (nextBeat - rawBeat) / beatsPerMs;
  setProgress(Math.min(totalBeats, Math.max(0, nextBeat)) / totalBeats, nextMs - nowMs);
  return nextMs;
}

/** Dyrygent: the conductor's taps place the line and word. Nothing moves between taps. */
function renderConductor() {
  const lines = timeline.flatLines;
  setHidden(countdownOverlay, true);
  if (breathBar.classList.contains('inhaling')) breathBar.classList.remove('inhaling');

  const lineIdx = Math.max(0, Math.min(lines.length - 1, roomState.manualLineIndex));
  renderThreeTierLines(lineIdx, 'conductor');
  const currLine = lines[lineIdx];
  setChord(currLine);

  const mWord = roomState.manualWordIndex;
  setLineLit(mWord < 0);
  let activeDyn = currLine?.words?.[0]?.dyn || 'mp';
  for (let idx = 0; idx < wordEls.length; idx += 1) {
    setWordState(idx, mWord < 0 ? 0 : idx === mWord ? 1 : idx < mWord ? 2 : 0);
    if (idx === mWord && currLine?.words?.[idx]) activeDyn = currLine.words[idx].dyn;
  }
  updateExpressionAtmosphere(activeDyn);
  setProgress(lines.length > 1 ? lineIdx / (lines.length - 1) : 0, 140);
}

// ---- Scheduler ----
let tickTimer = 0;
let tickDueAt = 0; // performance.now() the timer was meant to fire at
const MAX_SLEEP_MS = 2000; // safety re-check; also bounds the error after a clock-offset update

function startLoop() {
  stateEpoch += 1;
  if (stageView.hidden || document.hidden) return;
  clearTimeout(tickTimer);
  tickDueAt = 0;
  tick();
}

function tick() {
  tickTimer = 0;
  if (stageView.hidden || document.hidden) {
    stopAudioPump();
    return;
  }
  if (tickDueAt) noteTimerLateness(performance.now() - tickDueAt);

  const nowMs = getEffectiveNowMs();
  let nextMs = renderOrszakColorCheck(nowMs);
  if (roomState.mode === 'conductor') renderConductor();
  else nextMs = Math.min(nextMs, renderAuto(nowMs));
  syncAudioPump();

  if (nextMs === Infinity) {
    tickDueAt = 0;
    return; // idle: paused, or waiting for the next Dyrygent tap. Any state change calls startLoop().
  }
  const delay = Math.max(0, Math.min(MAX_SLEEP_MS, nextMs - getEffectiveNowMs() - EARLY_MS));
  tickDueAt = performance.now() + delay;
  tickTimer = setTimeout(tick, delay);
}

// Backing track: notes are scheduled 240 ms ahead on the audio clock, so the pump runs only while it sounds.
let audioPump = 0;
function pumpAudio() {
  audio.syncPlayhead(
    currentCarol,
    computeCurrentBeat(),
    roomState.bpm,
    roomState.tempoScale,
    roomState.isPlaying,
    isAudioAllowedForMe()
  );
}
function syncAudioPump() {
  const want = audio.enabled && roomState.isPlaying && roomState.mode !== 'conductor' && isAudioAllowedForMe();
  if (want && !audioPump) {
    pumpAudio();
    audioPump = setInterval(pumpAudio, 100);
  } else if (!want) {
    stopAudioPump();
  }
}
function stopAudioPump() {
  if (audioPump) {
    clearInterval(audioPump);
    audioPump = 0;
  }
}

// ==================== ADAPTIVE QUALITY TIERS ====================
// Full / Calm / Lite change only the visuals (see styles.css); word timing is the same code in all three.
// Drop at once when timing or frames suffer; rise one step at most once per 60 s of healthy running.
const TIERS = ['lite', 'calm', 'full'];
const RISE_AFTER_MS = 60000;
let tierIdx = 2;
let tierCeil = 2;
let tierWanted = 2;
let tierChangedAt = 0;
let tierRoseAt = 0;
let healthySince = 0;
let lateStreak = 0;

function applyTier(idx) {
  tierIdx = idx;
  tierChangedAt = performance.now();
  healthySince = tierChangedAt;
  document.documentElement.setAttribute('data-tier', TIERS[idx]);
  window.__cantareTier = TIERS[idx];
  gospelSized = false; // the Gospel column steps on the lite tier (re-set on its next refresh)
}

function requestTier(idx) {
  tierWanted = Math.max(0, Math.min(tierCeil, idx));
  // Not mid-word: while a carol runs, the change lands on the next word onset.
  if (!roomState.isPlaying || stageView.hidden) settleTier();
}

function settleTier() {
  if (tierWanted !== tierIdx) applyTier(tierWanted);
}

function dropTier(reason) {
  if (tierWanted === 0) return;
  const now = performance.now();
  // Dropping again soon after a rise means that tier is too much for this phone: stop trying for a while.
  if (tierRoseAt && now - tierRoseAt < 30000) {
    tierCeil = Math.min(tierCeil, tierWanted - 1);
    setTimeout(() => {
      tierCeil = reducedMotion.matches ? 0 : 2;
    }, 600000);
  }
  window.__cantareTierReason = reason;
  healthySince = now;
  requestTier(tierWanted - 1);
}

function considerRise() {
  const now = performance.now();
  if (tierWanted >= tierCeil || tierWanted !== tierIdx) return;
  if (now - tierChangedAt < RISE_AFTER_MS || now - healthySince < RISE_AFTER_MS) return;
  tierRoseAt = now;
  requestTier(tierIdx + 1);
}

/** Primary signal: how late a word lit up against the synced clock. */
function noteWordOnset(lineIdx, wordIdx, lateMs) {
  settleTier();
  if (wordIdx === 0) sampleFrames();
  if (lateMs === null) return;
  if (typeof window.__cantareProbe === 'function') window.__cantareProbe(lineIdx, wordIdx, lateMs);
  if (lateMs > 120) {
    lateStreak = 0;
    dropTier('word-late');
  } else if (lateMs > 50) {
    lateStreak += 1;
    if (lateStreak >= 2) {
      lateStreak = 0;
      dropTier('word-late');
    }
  } else {
    lateStreak = 0;
    considerRise();
  }
}

function noteTimerLateness(lateMs) {
  if (lateMs > 1500) return; // the OS froze us; the resync path handles that
  if (lateMs > 80 && roomState.isPlaying) dropTier('timer-late');
}

// Frame cadence, sampled for ~20 frames at the start of each line (never a permanent rAF loop).
let sampling = false;
function sampleFrames() {
  if (sampling || tierIdx === 0 || document.hidden) return;
  sampling = true;
  let last = 0;
  let n = 0;
  let slow = 0;
  let worst = 0;
  const step = (ts) => {
    if (last) {
      const gap = ts - last;
      if (gap > 34) slow += 1;
      if (gap > worst) worst = gap;
    }
    last = ts;
    n += 1;
    if (n < 20) {
      requestAnimationFrame(step);
      return;
    }
    sampling = false;
    // Full needs a steady 30+ fps under the crossfades; Calm tolerates more before giving up motion.
    if (tierIdx === 2 ? slow >= 5 : slow >= 10 || worst > 250) dropTier('frames');
  };
  requestAnimationFrame(step);
}

if (typeof PerformanceObserver === 'function') {
  try {
    new PerformanceObserver((list) => {
      if (!roomState.isPlaying || stageView.hidden) return;
      for (const e of list.getEntries()) {
        if (e.duration > 100) {
          dropTier('long-task');
          break;
        }
      }
    }).observe({ type: 'longtask', buffered: false });
  } catch {
    // longtask not supported: word lateness and frame samples still decide
  }
}

const reducedMotion = window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : { matches: false, addEventListener() {} };

/** ~50 ms startup probe. Reads device hints and times a small loop; nothing is stored or sent. */
function probeDevice() {
  if (reducedMotion.matches) {
    tierCeil = 0;
    applyTier(0);
    return;
  }
  let start = 2;
  const mem = navigator.deviceMemory;
  const cores = navigator.hardwareConcurrency;
  if ((mem && mem <= 2) || (cores && cores <= 4)) start = 1;
  const t0 = performance.now();
  let x = 0;
  let iters = 0;
  while (performance.now() - t0 < 12) {
    for (let i = 0; i < 2000; i += 1) x += Math.sqrt(i ^ x);
    iters += 1;
  }
  window.__cantareProbeScore = iters;
  if (iters < 40) start = 0;
  else if (iters < 160) start = Math.min(start, 1);
  // Then three frames: a phone that cannot hold 30 fps while idle will not hold the crossfades either.
  let last = 0;
  let n = 0;
  let worst = 0;
  const step = (ts) => {
    if (last) worst = Math.max(worst, ts - last);
    last = ts;
    n += 1;
    if (n < 4) return requestAnimationFrame(step);
    if (worst > 60) start = Math.min(start, 1);
    applyTier(start);
    tierWanted = start;
    return undefined;
  };
  applyTier(start);
  tierWanted = start;
  requestAnimationFrame(step);
}
reducedMotion.addEventListener?.('change', () => {
  tierCeil = reducedMotion.matches ? 0 : 2;
  requestTier(reducedMotion.matches ? 0 : 1);
});

// ==================== JOIN OUTBOX (U8, D6) ====================
// Registration never blocks singing. The phone makes its own member token, follows the public cue at
// once, and keeps posting the join in the background until the server has it. The join is idempotent
// (same token = same node), so retrying is always safe, across reloads too. The user never retries by hand.
const OUTBOX_KEY = 'cantare_join_outbox_v1';
let joinPending = false;
let joinSlow = false; // only tell the singer about it when it takes a while
let joinTries = 0;
let joinTimer = 0;
let joinSlowTimer = 0;

function newMemberToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function readOutbox() {
  try {
    const o = JSON.parse(localStorage.getItem(OUTBOX_KEY) || 'null');
    return o && o.memberToken && o.invite ? o : null;
  } catch {
    return null;
  }
}

function clearOutbox() {
  joinPending = false;
  joinSlow = false;
  clearTimeout(joinTimer);
  clearTimeout(joinSlowTimer);
  try {
    localStorage.removeItem(OUTBOX_KEY);
  } catch {
    // ignore
  }
}

// ==================== DEVICE MOVE (REQ-transfer) ====================
// The discreet „Przenieś moją aplikację…” link: on the waiting screen only (owner, item 6: not on the singing screen).
// Its sheet loads on the first tap.
// Owner 16:18 (09 Dec): „W ogóle ten komunikat jest mylący. Możemy na razie nie pokazywać tej funkcji.” The link is
// hidden everywhere. The code, /m/ links and the endpoints stay (the iPhone install claim shares the mechanism);
// flip this to show it again.
const MOVE_UI_SHOWN = false;
const moveLinks = Array.from(document.querySelectorAll('[data-move-app]'));
/** Shown to a real member. The sheet never stays over the singing screen once a carol plays. */
function updateMoveLinks() {
  const off = !MOVE_UI_SHOWN || !memberProfile || memberProfile.provisional;
  for (const b of moveLinks) b.hidden = off;
  if (roomState.isPlaying) {
    const sheet = document.querySelector('.move-sheet');
    if (sheet && !stageView.hidden) sheet.hidden = true; // the move sheet never stays over a song
  }
}
function openMoveApp() {
  if (!MOVE_UI_SHOWN || !sync.memberToken || !memberProfile || memberProfile.provisional) return;
  import('./move-sheet.js')
    .then((m) => m.openMoveSheet({ memberToken: sync.memberToken, t, toast: showToast }))
    .then((r) => {
      if (r === 'moved') showMovedHere();
    })
    .catch(() => {});
}
for (const b of moveLinks) b.addEventListener('click', openMoveApp);

/** Old device: signed out calmly (after a reload it is a phone without an account: the normal invite gate). */
function showMovedHere() {
  sync.forgetIdentity();
  clearOutbox();
  memberProfile = null;
  sessionJoined = false;
  holding = false;
  isOwner = false;
  pendingHandoffTicket = null;
  stopAudioPump();
  const sheet = document.querySelector('.move-sheet');
  if (sheet) sheet.hidden = true;
  showGate('moved');
}

/**
 * New device: /m/<token> takes over the member (same node). Any identity this phone had is replaced. The new
 * credential is made here and kept before the request, so a reload in the middle (the service worker taking
 * control on a first visit reloads once) retries with it and lands on the same member.
 */
const MOVE_OUTBOX_KEY = 'cantare_move_outbox_v1';
async function claimMove(token) {
  showGate('waiting', t('moved.wait'));
  let memberToken = null;
  try {
    const o = JSON.parse(localStorage.getItem(MOVE_OUTBOX_KEY) || 'null');
    if (o && o.token === token) memberToken = o.memberToken;
  } catch {
    // private mode: no retry after a reload, the claim still runs
  }
  if (!memberToken) {
    memberToken = newMemberToken();
    try {
      localStorage.setItem(MOVE_OUTBOX_KEY, JSON.stringify({ token, memberToken }));
    } catch {
      // ignore
    }
  }
  try {
    const res = await fetch('/api/transfer/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, memberToken }),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    try {
      localStorage.removeItem(MOVE_OUTBOX_KEY);
    } catch {
      // ignore
    }
    if (!res.ok || !data.memberToken) {
      cleanUrl();
      // A phone that already is a member (e.g. the new phone reopening a used link) simply stays itself.
      if (sync.memberToken) showGate('waiting', t('gate.wait.access'));
      else showGate('error', t('moved.invalid'));
      return;
    }
    clearOutbox();
    sync.forgetIdentity();
    // Conducting moves with the account (owner decision): the seat is taken on sign-in with these.
    if (data.ownerToken) sync.saveOwnerToken(data.ownerToken);
    if (data.batonToken) sync.saveBatonToken(data.batonToken);
    sync.saveMemberToken(data.memberToken);
    if (data.profile) updateMemberUi(data.profile);
    cleanUrl();
    sync.authMember(data.memberToken); // from here on: the normal singer view
  } catch {
    showGate('error', t('moved.invalid'));
  }
}

function startJoin(invite, method, name, anonymous) {
  const entry = { memberToken: newMemberToken(), invite, method, name, anonymous: Boolean(anonymous) };
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(entry));
  } catch {
    // private mode: the join still runs, it just cannot resume after a reload
  }
  resumeJoin(entry);
}

function resumeJoin(entry) {
  joinPending = true;
  joinTries = 0;
  pendingInviteToken = null;
  // A provisional profile lets the screens work; the real one replaces it when the join lands.
  updateMemberUi({ id: '', name: entry.anonymous ? 'Anonim' : entry.name, provisional: true });
  cleanUrl();
  sync.startCuePolling(); // the cue needs no identity: lyrics follow the conductor right away
  refreshView();
  clearTimeout(joinSlowTimer);
  joinSlowTimer = setTimeout(() => {
    joinSlow = true;
    updateFollowerStatus();
    renderWaiting();
  }, 3000);
  attemptJoin(entry);
}

async function attemptJoin(entry) {
  let waitMs = 0;
  try {
    const res = await fetch('/api/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      clearOutbox();
      if (data.profile) updateMemberUi(data.profile);
      updateFollowerStatus();
      sync.authMember(entry.memberToken); // from here on the phone is a normal member
      return;
    }
    if (res.status === 410) {
      // This token moved to another device: never a new node (REQ-transfer).
      showMovedHere();
      return;
    }
    if (res.status === 400 || res.status === 404) {
      // The invite itself is wrong: waiting will not help.
      const body = await res.json().catch(() => ({}));
      clearOutbox();
      sync.stopCuePolling();
      memberProfile = null;
      sessionJoined = false;
      pendingHandoffTicket = null;
      showGate('error', body.message || t('gate.error.default'));
      return;
    }
    waitMs = (Number(res.headers.get('Retry-After')) || 0) * 1000; // 503: the server says when
  } catch {
    // no network: back off below
  }
  joinTries += 1;
  if (!waitMs) waitMs = Math.random() * Math.min(30000, 1000 * 2 ** (joinTries - 1)); // full jitter, 1 s doubling to 30 s
  joinTimer = setTimeout(() => attemptJoin(entry), Math.max(400, waitMs));
}

// ==================== EVENT LISTENERS ====================
btnGateHome.addEventListener('click', () => {
  cleanUrl();
  showGate('locked');
});

function showHandoffNameGate() {
  pendingInviteToken = pendingHandoffTicket;
  pendingInviteMethod = 'qr';
  gateInviteBadge.hidden = true;
  gateNameTitle.textContent = t('gate.handoff.title');
  gateInviterHint.textContent = t('gate.handoff.hint');
  showGate('name');
}

gateNameForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!pendingInviteToken) return;
  const name = gateNameInput.value.trim();
  if (!name) {
    gateNameInput.focus();
    showToast(t('gate.name.missing'));
    return;
  }
  unlockAudio();
  requestWakeLock();
  startJoin(pendingInviteToken, pendingInviteMethod, name, false);
});

btnGateAnon.addEventListener('click', () => {
  if (!pendingInviteToken) return;
  unlockAudio();
  requestWakeLock();
  startJoin(pendingInviteToken, pendingInviteMethod, '', true);
});

// ---- Conductor only ----
function closeOnBackdrop(modal) {
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.hidden = true;
  });
}
[songbookModal, handoffModal, inviteModal, shareModal, homeModal].forEach(closeOnBackdrop);

// ---- U23 „Zaproś” (every singer; „Podziel się” before 0.17.12): the personal invite QR in a sheet over the song. Nothing here touches the
// room state, the scheduler or the layout under the sheet; the QR is drawn once per opening. ----
const SHARE_QR_COLORS = { fg: '#000', bg: '#fff' };
function openShare() {
  if (!memberProfile?.qrToken) return;
  shareUrl = `${window.location.origin}/q/${memberProfile.qrToken}`;
  shareQrBox.dataset.url = shareUrl;
  shareQrWrap.hidden = true; // the QR code only on request (owner 12 Dec)
  btnShareQr.hidden = false;
  shareQrBox.textContent = '';
  setHidden(shareHomeNote, !home);
  shareModal.hidden = false;
}
function showShareQr() {
  const url = shareUrl;
  btnShareQr.hidden = true;
  shareQrWrap.hidden = false;
  const draw = (m) => {
    shareQrBox.innerHTML = m.renderQrSvg(url, { ...SHARE_QR_COLORS, label: t('wait.qr.aria') });
  };
  if (qrModule) draw(qrModule);
  else
    import('./qr.js')
      .then((m) => {
        qrModule = m;
        draw(m);
      })
      .catch(() => {});
}
for (const b of shareOpenBtns) b.addEventListener('click', openShare);
const shareQrWrap = $('share-qr-wrap');
const btnShareQr = $('btn-share-qr');
const shareHomeNote = document.querySelector('[data-share-home]');
btnShareQr.addEventListener('click', showShareQr);
// „Wyślij zaproszenie” (owner 12 Dec): the phone's own send sheet where it has one, otherwise the invitation is copied.
let shareUrl = '';
async function copyInvite() {
  try {
    await navigator.clipboard.writeText(shareUrl);
    showToast(t('share.copied'));
  } catch {
    showToast(shareUrl);
  }
}
$('btn-share-send').addEventListener('click', () => {
  if (typeof navigator.share !== 'function') return copyInvite();
  // AbortError = the person closed the send sheet: nothing to do. Anything else: fall back to copying.
  const what = home ? { title: t('brand.name'), text: t('share.home.text'), url: shareUrl } : { title: t('brand.name'), url: shareUrl };
  return navigator.share(what).catch((e) => (e?.name === 'AbortError' ? null : copyInvite()));
});
$('btn-close-share').addEventListener('click', () => {
  shareModal.hidden = true;
});

// ---- Kolędowanie domowe (0.18.0, team/LEAD.md; owner 12 Dec). One line of text opens one sheet; what the sheet
// offers follows the person's place: start one, or (in one) ask to lead / return to the shared kolędowanie, or
// (leading one) hand the lead to a person here / end it. Joining is only through „Zaproś”. Nothing here touches
// the song: the line floats above the dock between carols and is never in the layout. ----
const homeOut = $('home-out');
const homeIn = $('home-in');
const homeLead = $('home-lead');
const homePeople = $('home-people');
const homeAskBar = $('home-ask-bar');
const btnHomeEnd = $('btn-home-end');
let homeAsker = null; // { memberId, name } waiting for the leader's answer
let homeEndArmed = 0;
/** Offered on a live connection only (not while this phone follows the Orszak by polling). */
function homeLineShown() {
  return Boolean(memberProfile) && !memberProfile.provisional && sessionJoined && sync.connected && schedule.syncMode === 'ws';
}
function renderHome() {
  const text = !home ? t('home.line') : home.leads ? t('home.line.lead') : t('home.line.in', { name: home.leaderName });
  const shown = homeLineShown();
  for (const b of homeLines) {
    const own = b.classList.contains('home-line-dock') ? t('home.line') : text; // the conductor's dock: just the name
    if (b.textContent !== own) b.textContent = own;
    if (!b.classList.contains('home-line-dock')) setHidden(b, !shown); // the dock's one: renderInstall (follows the carol)
  }
  renderInstall();
}
function renderHomeSheet() {
  setHidden(homeOut, Boolean(home));
  setHidden(homeIn, !home || home.leads);
  setHidden(homeLead, !home || !home.leads);
  if (home && !home.leads) $('home-in-who').textContent = t('home.in', { name: home.leaderName });
  homeEndArmed = 0;
  btnHomeEnd.textContent = t('home.end');
  if (home && home.leads) {
    homePeople.textContent = '';
    sync.home('home_people');
  }
}
function openHome() {
  if (!homeLineShown() && !home) return;
  renderHomeSheet();
  homeModal.hidden = false;
}
function hideHomeAsk() {
  homeAsker = null;
  if (homeAskBar) homeAskBar.hidden = true;
}
function onHomeMessage(msg) {
  if (msg.type === 'home_out') {
    // Out of a kolędowanie domowe (it ended, or this person left): the shared schedule is back. In Orszak mode no
    // session follows on the socket, so this is the only word the phone gets.
    home = null;
    if (msg.schedule) schedule = { ...schedule, ...msg.schedule };
    // The home's controls go with it. Whoever conducts the shared kolędowanie gets them back from the session that
    // follows on the socket; in Orszak mode none follows and this person is a singer.
    if (holding) {
      holding = false;
      homeOutAt = Date.now();
      forgetViewAsSinger();
      setPlaylist(undefined);
    }
    hideHomeAsk();
    renderHome();
    if (!stageView.hidden) renderRoleChrome();
    refreshView();
  } else if (msg.type === 'home_ended') {
    home = null;
    renderHome();
    homeModal.hidden = true;
    hideHomeAsk();
    // ended by somebody else (the admin, or the leader stayed away): nobody is told „you ended it”
    showToast(msg.why === 'admin' || msg.why === 'away' ? t('home.ended.away') : msg.you ? t('home.ended.you') : t('home.ended.other', { name: msg.leaderName }));
  } else if (msg.type === 'home_joined') {
    // nothing to say: the line „Kolędowanie domowe · prowadzi …” already shows where the person is
  } else if (msg.type === 'home_people') {
    if (!home || !home.leads) return;
    homePeople.textContent = '';
    if (!msg.people.length) {
      const p = document.createElement('p');
      p.className = 'share-sub';
      p.textContent = t('home.give.none');
      homePeople.appendChild(p);
    }
    for (const person of msg.people) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-primary home-btn home-person';
      b.textContent = person.name; // text node: a name never goes through innerHTML
      b.addEventListener('click', () => {
        sync.home('home_give', { memberId: person.id });
        homeModal.hidden = true;
      });
      homePeople.appendChild(b);
    }
  } else if (msg.type === 'home_asked') {
    if (!home || !home.leads) return;
    homeAsker = { memberId: msg.memberId, name: msg.name };
    $('home-ask-text').textContent = t('home.asked', { name: msg.name });
    homeAskBar.hidden = false;
  } else if (msg.type === 'home_ask_sent') {
    showToast(t('home.ask.sent'));
  } else if (msg.type === 'home_ask_declined') {
    showToast(t('home.ask.declined'));
  }
}
for (const b of homeLines) b.addEventListener('click', openHome);
$('btn-close-home').addEventListener('click', () => {
  homeModal.hidden = true;
});
$('btn-home-start').addEventListener('click', () => {
  audio.ensureContext(); // the tap that makes this phone a conductor also unlocks its sound
  sync.home('home_start');
  homeModal.hidden = true;
});
$('btn-home-ask').addEventListener('click', () => {
  sync.home('home_ask');
  homeModal.hidden = true;
});
$('btn-home-leave').addEventListener('click', () => {
  sync.home('home_leave');
  homeModal.hidden = true;
});
btnHomeEnd.addEventListener('click', () => {
  // Ending sends everyone back to the shared kolędowanie: a second tap within 3 s confirms.
  if (homeEndArmed && Date.now() - homeEndArmed < 300) return; // a bounced touch on an old phone is not the second tap
  if (Date.now() - homeEndArmed > 3000) {
    homeEndArmed = Date.now();
    btnHomeEnd.textContent = t('home.end.confirm');
    setTimeout(() => {
      if (Date.now() - homeEndArmed >= 3000) btnHomeEnd.textContent = t('home.end');
    }, 3050);
    return;
  }
  sync.home('home_end');
  homeModal.hidden = true;
});
const answerHomeAsk = (yes) => {
  if (homeAsker) sync.home('home_answer', { memberId: homeAsker.memberId, yes });
  hideHomeAsk();
};
$('btn-home-ask-yes').addEventListener('click', () => answerHomeAsk(true));
$('btn-home-ask-no').addEventListener('click', () => answerHomeAsk(false));

btnOpenInviteStage.addEventListener('click', () => {
  if (!memberProfile || !conducting()) return;
  inviteModal.hidden = false;
  updateMemberUi(memberProfile);
});
btnCloseInvite.addEventListener('click', () => {
  inviteModal.hidden = true;
});

createLinkForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sync.createInviteLink(inviteLabelInput.value.trim());
  inviteLabelInput.value = '';
});

btnOpenSongbook.addEventListener('click', () => {
  if (!conducting()) return;
  songbookModal.hidden = false;
  renderSongbookList();
});
btnCloseSongbook.addEventListener('click', () => {
  songbookModal.hidden = true;
});
songSearch.addEventListener('focus', loadCarolSearch);
songSearch.addEventListener('input', () => {
  loadCarolSearch();
  renderSongbookList();
});

optChords.addEventListener('change', () => {
  dispatchLeaderAction('set_options', { showChords: optChords.checked });
});
optAudioAll.addEventListener('change', () => {
  dispatchLeaderAction('set_options', { audioPolicy: optAudioAll.checked ? 'all' : 'leader-only' });
});

btnAudioToggle.addEventListener('click', () => {
  audioChosenByUser = true;
  audio.setEnabled(!audio.enabled);
  audio.ensureContext();
  updateStageChrome();
  showToast(t(audio.enabled ? 'stage.audio.on' : 'stage.audio.off'));
});

btnHandoff.addEventListener('click', () => {
  if (conducting() && home) openHome();
  else if (conducting() && isOwner) sync.handoffCreate();
});
btnCloseHandoff.addEventListener('click', () => {
  handoffModal.hidden = true;
});
btnReclaim.addEventListener('click', () => {
  audio.ensureContext();
  sync.reclaim();
});

function renderHandoffExpiry() {
  if (handoffModal.hidden && !handoffExpiresAt) return;
  const left = Math.ceil((handoffExpiresAt - sync.getServerNow()) / 1000);
  handoffExpires.textContent = left > 0 ? t('handoff.modal.expires', { s: left }) : t('handoff.modal.expired');
  if (left <= 0) handoffQrBox.innerHTML = '';
}

btnPlayPause.addEventListener('click', () => {
  audio.ensureContext();
  if (roomState.isPlaying) {
    dispatchLeaderAction('pause');
  } else {
    const atEnd = roomState.startBeat >= timeline.totalBeats - 0.5;
    const fromBeat = atEnd || roomState.startBeat === 0 ? -3 : roomState.startBeat;
    dispatchLeaderAction('play', { beat: fromBeat });
  }
});

btnRestart.addEventListener('click', () => {
  audio.ensureContext();
  dispatchLeaderAction('seek', { beat: 0, manualLineIndex: 0 });
});

btnTempoDown.addEventListener('click', () => {
  dispatchLeaderAction('set_tempo', { tempoScale: roomState.tempoScale - 0.05 });
});
btnTempoUp.addEventListener('click', () => {
  dispatchLeaderAction('set_tempo', { tempoScale: roomState.tempoScale + 0.05 });
});

btnKamerton.addEventListener('click', () => {
  audio.ensureContext();
  dispatchLeaderAction('kamerton');
});

modeAutoBtn.addEventListener('click', () => {
  dispatchLeaderAction('set_mode', { mode: 'auto' });
});
modeConductorBtn.addEventListener('click', () => {
  const currLineIdx = findLineIndexForBeat(Math.max(0, computeCurrentBeat()));
  dispatchLeaderAction('set_mode', { mode: 'conductor', manualLineIndex: currLineIdx });
});

btnCondPrev.addEventListener('click', () => {
  const prevIdx = Math.max(0, roomState.manualLineIndex - 1);
  dispatchLeaderAction('conductor_step', { lineIndex: prevIdx, wordIndex: -1 });
});
btnCondNext.addEventListener('click', () => {
  const nextIdx = Math.min(timeline.flatLines.length - 1, roomState.manualLineIndex + 1);
  dispatchLeaderAction('conductor_step', { lineIndex: nextIdx, wordIndex: -1 });
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    songbookModal.hidden = true;
    handoffModal.hidden = true;
    inviteModal.hidden = true;
    shareModal.hidden = true;
    return;
  }
  if (stageView.hidden || !conducting()) return;
  if (!songbookModal.hidden || !handoffModal.hidden || !inviteModal.hidden || !shareModal.hidden) return;

  if (e.code === 'Space') {
    e.preventDefault();
    if (roomState.mode === 'conductor') btnCondNext.click();
    else btnPlayPause.click();
  } else if (e.code === 'ArrowRight' && roomState.mode === 'conductor') {
    e.preventDefault();
    btnCondNext.click();
  } else if (e.code === 'ArrowLeft' && roomState.mode === 'conductor') {
    e.preventDefault();
    btnCondPrev.click();
  }
});

// ==================== PWA INSTALL & SERVICE WORKER ====================
// U24 (owner 14:43): the install pill is on the waiting screen and, between songs, above the singer's dock.
// Android/Chrome: shown once beforeinstallprompt has fired; a tap calls prompt(). iOS has no prompt API: a short hint
// that can be dismissed for good. Hidden when the app already runs installed. On the stage it sits in an absolutely
// positioned box (no layout), and never while a song plays.
const IOS_HINT_KEY = 'cantare_install_hint_dismissed_v1';
const installBtns = document.querySelectorAll('[data-install-btn]');
const installIosEls = document.querySelectorAll('[data-install-ios]');
const stageInstallEls = document.querySelectorAll('[data-stage-install]');
let appInstalled = false;
let iosHintDismissed = false;
try {
  iosHintDismissed = localStorage.getItem(IOS_HINT_KEY) === '1';
} catch {
  /* private mode: the hint shows again next time */
}
function renderInstall() {
  const installed = appInstalled || isStandalone();
  const canPrompt = !installed && Boolean(deferredInstallPrompt);
  const iosHint = !installed && !canPrompt && isIos() && !iosHintDismissed;
  for (const el of installBtns) setHidden(el, !canPrompt);
  for (const el of installIosEls) setHidden(el, !iosHint);
  // Between songs only: nothing playing or counting in, and in Dyrygent mode the carol not yet begun.
  const begun = roomState.mode === 'conductor' && (roomState.manualLineIndex > 0 || roomState.manualWordIndex >= 0);
  const between = !stageView.hidden && !isMidSong() && !begun;
  // The conductor's dock line: not once the carol is begun (a pause mid-song and Dyrygent mode are mid-carol too;
  // the server refuses the shared conductor then, so the line is not offered).
  const pausedMid = !roomState.isPlaying && roomState.mode !== 'conductor' && roomState.startBeat > 0;
  for (const b of homeLines) if (b.classList.contains('home-line-dock')) setHidden(b, !(between && !pausedMid && homeLineShown()));
  const pill = (canPrompt || iosHint) && !conducting();
  // The same floating box holds the „Kolędowanie domowe” line: between carols only, never in the layout.
  for (const el of stageInstallEls) setHidden(el, !(between && (pill || homeLineShown())));
  for (const el of stageInstallEls) for (const c of el.querySelectorAll('[data-install-btn], [data-install-ios]')) if (!pill) setHidden(c, true);
  keepAddressPersonal();
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  renderInstall();
});
window.addEventListener('appinstalled', () => {
  appInstalled = true;
  deferredInstallPrompt = null;
  renderInstall();
});
for (const b of installBtns) {
  b.addEventListener('click', async () => {
    const ev = deferredInstallPrompt;
    if (!ev) return;
    deferredInstallPrompt = null; // a prompt can be used once
    renderInstall();
    ev.prompt();
    try {
      await ev.userChoice;
    } catch {
      /* dismissed */
    }
  });
}
for (const b of document.querySelectorAll('[data-install-ios-close]')) {
  b.addEventListener('click', () => {
    iosHintDismissed = true;
    try {
      localStorage.setItem(IOS_HINT_KEY, '1');
    } catch {
      /* ignore */
    }
    renderInstall();
  });
}

function isMidSong() {
  if (isColorCheckActive(getEffectiveNowMs())) return true;
  if (stageView.hidden) return false;
  if (roomState.isPlaying) return true;
  if (roomState.mode === 'conductor' && lastManualStepAt && Date.now() - lastManualStepAt < 45000) return true;
  return false;
}

function maybeReloadForUpdate() {
  if (!pendingReload || reloadingForUpdate || isMidSong()) return;
  reloadingForUpdate = true;
  window.location.reload();
}

const SW_UPDATE_MIN_MS = 5 * 60 * 1000;
const SW_UPDATE_JITTER_MS = 5 * 60 * 1000;
const SW_UPDATE_QUERY_MS = Number(new URLSearchParams(window.location.search).get('updateMs') || 0);

function swUpdateDelayMs() {
  const raw = SW_UPDATE_QUERY_MS || Number(window.__CANTARE_UPDATE_MS || 0);
  if (Number.isFinite(raw) && raw > 0) {
    const base = Math.max(250, raw);
    return Math.round(base + Math.random() * base * 0.15);
  }
  return Math.round(SW_UPDATE_MIN_MS + Math.random() * SW_UPDATE_JITTER_MS);
}

if ('serviceWorker' in navigator) {
  const setupSw = () => {
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true; // first install claimed the page; any next change is a real update
        return;
      }
      pendingReload = true; // never interrupts a carol; reloads immediately once idle/song ends
      maybeReloadForUpdate();
    });
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const check = () => {
          if (document.visibilityState === 'hidden') return;
          reg.update().catch(() => {});
        };
        if (reg.active) check();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') check();
        });
        const loop = () => {
          setTimeout(() => {
            check();
            loop();
          }, swUpdateDelayMs());
        };
        loop();
      })
      .catch(() => {});
  };
  if (document.readyState === 'complete') setupSw();
  else window.addEventListener('load', setupSw, { once: true });
}

function getVersionInstalledAt() {
  try {
    const raw = localStorage.getItem(VERSION_TS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ver === APP_BUILD_KEY && typeof parsed.ts === 'number') {
        return parsed.ts;
      }
    }
    const now = Date.now();
    localStorage.setItem(VERSION_TS_KEY, JSON.stringify({ ver: APP_BUILD_KEY, ts: now }));
    return now;
  } catch {
    return Date.now();
  }
}

function formatSingleUnitAge(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 10) return t('age.now');
  if (sec < 60) return t('age.moment');
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

const versionInstalledAt = getVersionInstalledAt();
const appAgeEls = Array.from(document.querySelectorAll('[data-app-age]'));
const versionLabelEls = Array.from(document.querySelectorAll('[data-version-label]'));
const syncAgeEls = Array.from(document.querySelectorAll('[data-sync-age]'));
const hbDotEls = Array.from(document.querySelectorAll('[data-hb-dot]'));
versionLabelEls.forEach((el) => {
  el.textContent = APP_VERSION;
});

// The only status dot on the singing screen. Green while connected and a heartbeat arrived within
// 30 s + 10 s jitter + 10 s grace (50 s); grey otherwise. Called every second and on every connection change.
const HB_GRACE_MS = 50000;
function renderHbDot(now = Date.now()) {
  const alive = sync.connected && lastHeartbeatAt > 0 && now - lastHeartbeatAt <= HB_GRACE_MS;
  for (const el of hbDotEls) el.classList.toggle('alive', alive);
}

function setSmoothText(el, nextText) {
  if (el.textContent === nextText) return;
  el.classList.add('fading');
  setTimeout(() => {
    el.textContent = nextText;
    el.classList.remove('fading');
  }, 150);
}

let lastTickAt = Date.now();
function everySecond() {
  const now = Date.now();
  // A gap this long means the OS froze our timers: treat it like coming back on screen.
  if (now - lastTickAt > 5000 && document.visibilityState === 'visible') resyncNow();
  lastTickAt = now;

  const appAge = formatSingleUnitAge(now - versionInstalledAt);
  const syncAge = lastStateSyncAt ? formatSingleUnitAge(now - lastStateSyncAt) : '—';
  appAgeEls.forEach((el) => setSmoothText(el, appAge));
  syncAgeEls.forEach((el) => setSmoothText(el, syncAge));
  renderHbDot(now);

  if (memberProfile) refreshView(); // schedule start/end flips the screen by itself
  renderInstall();
  if (!handoffModal.hidden) renderHandoffExpiry();
  maybeReloadForUpdate();
}

// Desktop vs Mobile: on desktop show scannable QR to open on phone
function setupDesktopQr() {
  const isDesktop =
    window.matchMedia?.('(pointer: fine)')?.matches && window.innerWidth >= 820;
  const qrCards = document.querySelectorAll('[data-desktop-qr]');
  if (!isDesktop) {
    qrCards.forEach((c) => {
      c.hidden = true;
    });
    return;
  }
  const href = window.location.href;
  qrCards.forEach((c) => {
    const box = c.querySelector('[data-desktop-qr-svg]');
    if (box) fillQr(box, href);
    c.hidden = false;
  });
}

// ==================== BOOTSTRAP ====================
function bootstrap() {
  applyLabels();
  probeDevice();
  setupDesktopQr();
  everySecond();
  setInterval(everySecond, 1000);
  loadConfig();
  sync.connect();
  // Fetched after the first lyric is on screen, so the first tap finds the synth ready (a context must start inside a gesture).
  setTimeout(loadAudio, 2500);

  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname;
  // An install claim (?a=…) is only for the installed app. In a browser tab it leaves the address at once, before
  // anything else: otherwise someone who was sent this address could put it on THEIR home screen and open the
  // sender's account.
  if (params.has('a') && !isStandalone()) {
    try {
      window.history.replaceState({}, '', path);
    } catch {
      // ignore
    }
  }

  // 1. Admin root bootstrap (?rootToken=...)
  const rootToken = params.get('rootToken');
  if (rootToken) {
    showGate('waiting', t('gate.wait.access'));
    sync.authMember(rootToken);
    return;
  }

  // A join started earlier and not confirmed yet (reload, crash, long congestion): carry on by itself.
  const pending = readOutbox();
  if (pending && !sync.memberToken) {
    const ho = /^\/c\/([A-Za-z0-9_-]+)\/?$/.exec(path);
    if (ho) pendingHandoffTicket = ho[1];
    resumeJoin(pending);
    return;
  }
  if (pending) clearOutbox();

  // 1b. Device move (/m/<token>): this phone becomes the member who opened the sheet on another device.
  const moveMatch = /^\/m\/([A-Za-z0-9_-]{16,64})\/?$/.exec(path);
  if (moveMatch) {
    claimMove(moveMatch[1]);
    return;
  }

  // 2. Conductor hand-off QR (/c/<ticket>): borrow or take ownership of the conducting
  const handoffMatch = /^\/c\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  if (handoffMatch) {
    pendingHandoffTicket = handoffMatch[1];
    forgetViewAsSinger(); // taking conducting over always lands on the controls, also after the participant view
    if (sync.memberToken) showGate('waiting', t('gate.wait.handoff'));
    else {
      // Void 3b (team/VOIDS.md): a used or expired code must say so BEFORE the name form, not after it is filled in.
      showGate('waiting', t('gate.wait.handoff'));
      sync.checkInviteToken(pendingHandoffTicket);
      setTimeout(() => {
        if (pendingHandoffTicket && !gateWaiting.hidden && !sync.memberToken) showHandoffNameGate(); // slow socket
      }, 2500);
    }
    return;
  }

  // 3. Invite link (/i/<token>) or QR (/q/<token>). A phone that is already a member just walks in.
  const inviteMatch = /^\/([iq])\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  // 3a. The installed iPhone app opening its claim address for the first time: become the same member.
  const claim = params.get('a');
  if (inviteMatch && claim && /^[A-Za-z0-9_-]{16,64}$/.test(claim) && !sync.memberToken && isStandalone()) {
    claimInstall(claim, () => startInvite(inviteMatch));
    return;
  }
  if (inviteMatch && !sync.memberToken) {
    startInvite(inviteMatch);
    return;
  }

  // 4. Existing member, or the gate. A member who opened someone's invite joins that person's kolędowanie domowe
  // (read here, before the address is made personal again); nobody installs or signs in anew.
  if (inviteMatch && sync.memberToken) pendingHomeInvite = inviteMatch[2];
  if (sync.memberToken) showGate('waiting', t('gate.wait.access'));
  else showGate('locked');
}

function startInvite(inviteMatch) {
  {
    pendingInviteToken = inviteMatch[2];
    pendingInviteMethod = inviteMatch[1] === 'q' ? 'qr' : 'link';
    showGate('waiting', t('gate.wait.invite'));
    sync.checkInviteToken(pendingInviteToken);
    // The socket only adds the inviter's name. If it is slow, the name form appears anyway.
    setTimeout(() => {
      if (pendingInviteToken && !gateWaiting.hidden) {
        gateInviteBadge.hidden = true;
        showGate('name');
      }
    }, 2500);
  }
}

/**
 * Installed iPhone app, first launch: exchange the one-time claim for this member's credential (the Safari copy keeps
 * working). If the claim is used or expired the address is still that member's invite, so the name gate follows:
 * never a dead end. A network error is retried a few times first.
 */
async function claimInstall(token, fallback, attempt = 0) {
  showGate('waiting', t('install.claiming'));
  try {
    const res = await fetch('/api/install-link/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.memberToken) {
      sync.saveMemberToken(data.memberToken);
      if (data.profile) updateMemberUi(data.profile);
      sync.authMember(data.memberToken); // from here on: the normal singer view
      return;
    }
  } catch {
    if (attempt < 4) {
      setTimeout(() => claimInstall(token, fallback, attempt + 1), 3000);
      return;
    }
  }
  showToast(t('install.claimFailed'));
  fallback();
}

bootstrap();
window.__cantareBooted?.(); // tells the inline loader in index.html that the shell is up
