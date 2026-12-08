import { CAROLS, getCarolById, buildSongTimeline } from './carols.js';
import { CarolAudioEngine } from './audio.js';
import { SyncClient } from './sync.js';
import { renderQrSvg } from './qr.js';

const APP_VERSION = '016';
const VERSION_TS_KEY = 'carmen_ver_installed_at_v1';
const ORSZAK_COLORS = [
  { cls: 'orszak-red', label: 'Orszak Czerwony' },
  { cls: 'orszak-green', label: 'Orszak Zielony' },
  { cls: 'orszak-blue', label: 'Orszak Niebieski' },
];
const DYN_LEVELS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
const DYN_AURA = {
  pp: 0.16,
  p: 0.28,
  mp: 0.42,
  mf: 0.62,
  f: 0.85,
  ff: 1.0,
};

// ==================== DOM ELEMENTS ====================
const $ = (id) => document.getElementById(id);

const gateView = $('gate-view');
const gateLocked = $('gate-locked');
const gateName = $('gate-name');
const gateInviteBadge = $('gate-invite-badge');
const gateInviterHint = $('gate-inviter-hint');
const gateNameForm = $('gate-name-form');
const gateNameInput = $('gate-name-input');
const btnGateAnon = $('btn-gate-anon');
const gateWaiting = $('gate-waiting');
const gateWaitingText = $('gate-waiting-text');
const gateError = $('gate-error');
const gateErrorText = $('gate-error-text');
const btnGateHome = $('btn-gate-home');

const lobbyView = $('lobby-view');
const stageView = $('stage-view');
const memberNodeBadge = $('member-node-badge');
const btnOpenInviteLobby = $('btn-open-invite-lobby');
const btnOpenInviteStage = $('btn-open-invite-stage');
const inviteCountBadge = $('invite-count-badge');

const joinForm = $('join-form');
const codeCells = Array.from(document.querySelectorAll('.code-cell'));
const btnJoin = $('btn-join');
const btnCreateRoom = $('btn-create-room');
const btnSoloDemo = $('btn-solo-demo');
const lobbyError = $('lobby-error');
const btnInstallPwa = $('btn-install-pwa');

const btnRoomBadge = $('btn-room-badge');
const liveDot = $('live-dot');
const roomCodeText = $('room-code-text');
const participantCountEl = $('participant-count');

const btnOpenSongbook = $('btn-open-songbook');
const stageSongTitle = $('stage-song-title');
const stageSongChevron = $('stage-song-chevron');
const stageVerseLabel = $('stage-verse-label');
const stageDynamicLabel = $('stage-dynamic-label');
const btnAudioToggle = $('btn-audio-toggle');
const audioIcon = $('audio-icon');
const btnLeaveRoom = $('btn-leave-room');
const progressFill = $('progress-fill');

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
const btnFollowerAudio = $('btn-follower-audio');
const btnFollowerChords = $('btn-follower-chords');

const leaderDock = $('leader-dock');
const modeAutoBtn = $('mode-auto');
const modeConductorBtn = $('mode-conductor');
const versePillsEl = $('verse-pills');
const btnColorCheck = $('btn-color-check');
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
const songListEl = $('song-list');
const optChords = $('opt-chords');
const optAudioAll = $('opt-audio-all');
const optAudioPolicyRow = $('opt-audio-policy-row');

const shareModal = $('share-modal');
const btnCloseShare = $('btn-close-share');
const shareCodeBig = $('share-code-big');
const qrBox = $('qr-box');
const btnCopyLink = $('btn-copy-link');
const btnNativeShare = $('btn-native-share');

const inviteModal = $('invite-modal');
const btnCloseInvite = $('btn-close-invite');
const inviteStatsLine = $('invite-stats-line');
const createLinkForm = $('create-link-form');
const inviteLabelInput = $('invite-label-input');
const inviteLinksList = $('invite-links-list');
const personalQrBox = $('personal-qr-box');
const transferCodeDisplay = $('transfer-code-display');
const btnCopyTransferCode = $('btn-copy-transfer-code');
const transferForm = $('transfer-form');
const transferCodeInput = $('transfer-code-input');
const btnToggleTransfer = $('btn-toggle-transfer');

const announcementBanners = Array.from(document.querySelectorAll('[data-announcement-banner]'));
const announcementTexts = Array.from(document.querySelectorAll('[data-announcement-text]'));

function renderAnnouncement(text) {
  const clean = String(text || '').trim();
  announcementTexts.forEach((el) => {
    el.textContent = clean;
  });
  announcementBanners.forEach((el) => {
    el.hidden = !clean;
  });
}

const toastEl = $('toast');

// ==================== APP STATE ====================
const audio = new CarolAudioEngine();

let memberProfile = null;
let pendingInviteToken = null;
let pendingInviteMethod = 'link';
let pendingRoomCodeAfterAuth = null;
let fallbackActiveRoomCode = null;
let joinInFlight = false;
let userLeftManually = false;
let dismissedColorCheckStartMs = 0;
let leaderLeaveArmedAt = 0;

let lastStateSyncAt = null;
let lastHeartbeatAt = 0;
let role = null; // 'leader' | 'follower' | 'solo'
let roomCode = null;
let participantCount = 1;
let leaderConnected = true;
let localShowChordsOverride = null;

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
  audioPolicy: 'all',
  kamertonNonce: 0,
  kamertonAtServerMs: 0,
  colorCheckStartMs: 0,
  colorCheckStepMs: 3000,
  colorCheckUntilMs: 0,
};

let currentCarol = getCarolById(roomState.songId);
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

function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 3200);
}

function showLobbyError(msg) {
  if (!msg) {
    lobbyError.hidden = true;
    lobbyError.textContent = '';
  } else {
    lobbyError.textContent = msg;
    lobbyError.hidden = false;
  }
}

function formatDeviceSummary(dev) {
  if (!dev) return '📱 Nieznane urządzenie';
  const icon = dev.deviceType === 'mobile' ? '📱' : dev.deviceType === 'tablet' ? '📲' : '💻';
  const parts = [dev.os, dev.browser, dev.isPwa ? 'PWA' : null, dev.lang].filter(Boolean);
  return `${icon} ${parts.join(' · ')}`;
}

function getCodeFromCells() {
  return codeCells
    .map((c) => c.value.trim().toUpperCase())
    .join('')
    .replace(/[^A-Z0-9]/g, '');
}

function setCodeInCells(code) {
  const clean = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  codeCells.forEach((cell, i) => {
    cell.value = clean[i] || '';
  });
  btnJoin.disabled = clean.length < 4;
}

function isController() {
  return role === 'leader' || role === 'solo';
}

function isAudioAllowedForMe() {
  if (role === 'leader' || role === 'solo') return true;
  return roomState.audioPolicy === 'all';
}

function shouldShowChords() {
  if (role === 'follower' && localShowChordsOverride !== null) {
    return localShowChordsOverride;
  }
  return Boolean(roomState.showChords);
}

function getEffectiveNowMs() {
  return role === 'solo' ? Date.now() : sync.getServerNow();
}

function computeCurrentBeat() {
  if (!roomState.isPlaying) return roomState.startBeat;
  const nowMs = getEffectiveNowMs();
  const elapsedSec = (nowMs - roomState.startedAtServerMs) / 1000;
  const beatsPerSec = (roomState.bpm * roomState.tempoScale) / 60;
  return roomState.startBeat + elapsedSec * beatsPerSec;
}

// ==================== GATE & INVITE UI ====================
function showGate(mode, message = '') {
  gateView.hidden = false;
  lobbyView.hidden = true;
  stageView.hidden = true;

  gateLocked.hidden = mode !== 'locked';
  gateName.hidden = mode !== 'name';
  gateWaiting.hidden = mode !== 'waiting';
  gateError.hidden = mode !== 'error';

  if (mode === 'waiting' && message) {
    gateWaitingText.textContent = message;
  }
  if (mode === 'error') {
    gateErrorText.textContent = message || 'Link zaproszenia jest nieprawidłowy.';
  }
}

function showLobby() {
  gateView.hidden = true;
  stageView.hidden = true;
  lobbyView.hidden = false;
}

function updateMemberUi(profile) {
  memberProfile = profile;
  if (!profile) return;

  const displayName = profile.name || 'Anonim';
  memberNodeBadge.textContent = `✦ ${displayName}`;
  inviteCountBadge.textContent = String(profile.childrenCount || 0);

  const viaLink = profile.stats?.invitedViaLink || 0;
  const viaQr = profile.stats?.invitedViaQr || 0;
  inviteStatsLine.textContent = `Twój węzeł: ${displayName} (${profile.id}) · Wpuszczono: ${profile.childrenCount || 0} os. (Link: ${viaLink} · QR: ${viaQr})`;

  // Personal always-on QR
  const qrUrl = `${window.location.origin}/q/${profile.qrToken}`;
  personalQrBox.innerHTML = renderQrSvg(qrUrl, { fg: '#11141c', bg: '#f6f1e7', label: 'Twój kod QR zaproszenia' });

  // 12-letter transfer key
  if (profile.transferCode) {
    transferCodeDisplay.textContent = profile.transferCode;
  }

  // Render unlimited custom links list
  const links = profile.links || [];
  inviteLinksList.innerHTML = '';

  if (links.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'invite-desc';
    empty.style.margin = '4px 0 0';
    empty.textContent = 'Nie masz jeszcze utworzonych linków. Wpisz opis powyżej i kliknij „+ Link”.';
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
    lbl.textContent = lnk.label || 'Zaproszenie';

    const uses = document.createElement('span');
    uses.className = 'invite-link-uses';
    const cnt = lnk.usesCount || 0;
    uses.textContent = `${cnt} ${pluralPl(cnt, 'wejście', 'wejścia', 'wejść')}`;

    top.appendChild(lbl);
    top.appendChild(uses);

    const actions = document.createElement('div');
    actions.className = 'invite-link-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mini-btn mini-btn-gold';
    copyBtn.textContent = 'Kopiuj link';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
        showToast(`Skopiowano link „${lnk.label}”!`);
      } catch {
        showToast(url);
      }
    });
    actions.appendChild(copyBtn);

    if (navigator.share) {
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'mini-btn';
      shareBtn.textContent = 'Wyślij…';
      shareBtn.addEventListener('click', async () => {
        try {
          await navigator.share({
            title: `Cantare — ${lnk.label}`,
            text: `Dołącz do Cantare (${lnk.label}):`,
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
    delBtn.title = 'Usuń link';
    delBtn.setAttribute('aria-label', `Usuń link ${lnk.label || ''}`);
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
  if (!('wakeLock' in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // ignore
  }
}

function releaseWakeLock() {
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !stageView.hidden) {
    requestWakeLock();
  }
});

// ==================== SYNC CLIENT ====================
const sync = new SyncClient({
  onConnectionChange(connected) {
    if (connected) {
      lastHeartbeatAt = Date.now();
    }
    if (role === 'solo') return;
    liveDot.classList.toggle('offline', !connected);
    if (!connected && !stageView.hidden) {
      followerSyncText.textContent = 'Ponowne łączenie…';
    }
  },
  onHeartbeat(ts) {
    lastHeartbeatAt = ts;
  },
  onClockSync(rttMs) {
    // Completely silent — empty clock pings do NOT change the sync status label
    if (role === 'follower') {
      followerSyncText.textContent = leaderConnected
        ? `Zsynchronizowano · ${Math.max(1, Math.round(rttMs / 2))} ms`
        : 'Oczekiwanie na prowadzącego…';
    }
  },
  onMemberAuthed(profile, activeRoomCode) {
    updateMemberUi(profile);
    fallbackActiveRoomCode = activeRoomCode || null;
    if (stageView.hidden) {
      showLobby();
    }
    if (joinInFlight) return;
    if (pendingRoomCodeAfterAuth) {
      const code = pendingRoomCodeAfterAuth;
      pendingRoomCodeAfterAuth = null;
      setCodeInCells(code);
      joinInFlight = true;
      sync.joinRoom(code);
    } else if (!roomCode && !userLeftManually && stageView.hidden) {
      const saved = sync.loadSavedSession();
      if (saved && saved.code) {
        joinInFlight = true;
        sync.joinRoom(saved.code, saved.leaderToken);
      } else if (activeRoomCode) {
        joinInFlight = true;
        sync.joinRoom(activeRoomCode);
      }
    }
  },
  onMemberUnauthed() {
    memberProfile = null;
    if (!window.location.pathname.startsWith('/i/') && !window.location.pathname.startsWith('/q/')) {
      showGate('locked');
    }
  },
  onMemberProfile(profile, notice) {
    updateMemberUi(profile);
    if (notice) showToast(notice);
  },
  onMemberJoinedNotice(msg) {
    if (msg.profile) updateMemberUi(msg.profile);
    const via = msg.linkLabel ? `przez „${msg.linkLabel}”` : msg.method === 'qr' ? 'przez QR' : 'przez link';
    showToast(`✦ ${msg.childName} dołączył(a) ${via}!`);
  },
  onInviteReady(msg) {
    if (msg.label) {
      gateInviteBadge.textContent = `✦ ${msg.label}`;
      gateInviteBadge.hidden = false;
    } else {
      gateInviteBadge.hidden = true;
    }
    gateInviterHint.textContent = `Zaproszenie od: ${msg.inviterName}. Podaj swoje imię lub wejdź anonimowo.`;
    showGate('name');
    setTimeout(() => gateNameInput.focus(), 60);
  },
  onInviteAdmitted(msg) {
    pendingInviteToken = null;
    userLeftManually = false;
    updateMemberUi(msg.profile);
    showLobby();
    const targetRoom = pendingRoomCodeAfterAuth || msg.activeRoomCode || null;
    pendingRoomCodeAfterAuth = null;
    if (targetRoom) {
      joinInFlight = true;
      sync.joinRoom(targetRoom);
      showToast(`Witaj, ${msg.profile.name}! Dołączam do kolędowania…`);
    } else {
      updateUrlForRoom(null);
      showToast(`Witaj w Cantare, ${msg.profile.name}!`);
    }
  },
  onInviteInvalid(msg) {
    pendingInviteToken = null;
    showGate('error', msg.message || 'Ten link zaproszenia jest nieprawidłowy.');
  },
  onRoomJoined(msg) {
    joinInFlight = false;
    userLeftManually = false;
    btnJoin.disabled = getCodeFromCells().length < 4;
    showLobbyError('');
    const alreadyInSameRoom = !stageView.hidden && roomCode === msg.code && role === msg.role;
    role = msg.role;
    roomCode = msg.code;
    participantCount = msg.participantCount || 1;
    leaderConnected = msg.leaderConnected !== false;
    applyIncomingState(msg.state);
    enterStage();
    updateUrlForRoom(roomCode);
    if (!alreadyInSameRoom) {
      showToast(
        role === 'leader'
          ? `Kolędowanie ${roomCode} gotowe — udostępnij kod!`
          : `Dołączono do kolędowania ${roomCode}`
      );
    }
  },
  onStateSync(state) {
    lastStateSyncAt = Date.now();
    applyIncomingState(state);
  },
  onPresence(msg) {
    participantCount = msg.participantCount || 1;
    leaderConnected = msg.leaderConnected !== false;
    participantCountEl.textContent = String(participantCount);
    if (role === 'follower') {
      followerSyncText.textContent = leaderConnected
        ? `Zsynchronizowano · ${participantCount} os.`
        : 'Prowadzący chwilowo rozłączony…';
    }
  },
  onAnnouncement(msg) {
    renderAnnouncement(msg?.text || '');
  },
  onError(err) {
    joinInFlight = false;
    btnJoin.disabled = getCodeFromCells().length < 4;

    if (err.code === 'ROOM_NOT_FOUND') {
      // If we were stranded on a dead stage after server restart, exit cleanly to lobby
      if (!stageView.hidden) {
        exitStage(false);
        showToast('Poprzednie kolędowanie zostało zakończone.');
        return;
      }
      // If a stale localStorage room failed, try inviter's active room automatically once
      if (fallbackActiveRoomCode) {
        const nextCode = fallbackActiveRoomCode;
        fallbackActiveRoomCode = null;
        joinInFlight = true;
        sync.joinRoom(nextCode);
        return;
      }
      showLobbyError(err.message || 'Nie znaleziono kolędowania o takim kodzie.');
      return;
    }

    if (err.code === 'LEADER_TAKEN_OVER') {
      role = 'follower';
      enterStage();
      showToast(err.message || 'Prowadzenie przejęto na innym urządzeniu.');
      return;
    }

    if (stageView.hidden) {
      showLobbyError(err.message || 'Błąd połączenia z kolędowaniem.');
    } else {
      showToast(err.message || 'Wystąpił błąd.');
    }
  },
});

function updateUrlForRoom(code) {
  try {
    const url = new URL(window.location.href);
    if (code) {
      url.pathname = `/r/${code}`;
      url.search = '';
    } else {
      url.pathname = '/';
      url.search = '';
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore
  }
}

// ==================== STATE APPLICATION & DISPATCH ====================
function applyIncomingState(nextState) {
  const prevSongId = roomState.songId;
  const prevPlaying = roomState.isPlaying;
  const prevStartBeat = roomState.startBeat;

  roomState = { ...roomState, ...nextState };

  if (roomState.songId !== prevSongId) {
    currentCarol = getCarolById(roomState.songId);
    timeline = buildSongTimeline(currentCarol);
    renderedLineIndex = -999;
    audio.resetSchedule();
    renderSongbookList();
    renderVersePills();
  }

  if (roomState.startBeat !== prevStartBeat || roomState.isPlaying !== prevPlaying) {
    audio.resetSchedule();
  }

  if (roomState.kamertonNonce && roomState.kamertonNonce !== lastKamertonNonce) {
    lastKamertonNonce = roomState.kamertonNonce;
    if (isAudioAllowedForMe() && (audio.enabled || role === 'leader' || role === 'solo')) {
      const delaySec = Math.max(0.02, (roomState.kamertonAtServerMs - getEffectiveNowMs()) / 1000);
      audio.playKamerton(currentCarol, Math.min(0.6, delaySec));
    }
    showToast(`♪ Ton początkowy: ${currentCarol.key}`);
  }

  updateStageChrome();
}

function dispatchLeaderAction(action, extra = {}) {
  if (role === 'leader') {
    sync.sendLeaderAction(action, extra);
    return;
  }

  if (role !== 'solo') return;

  const now = Date.now();
  const s = { ...roomState };

  switch (action) {
    case 'select_song': {
      const carol = getCarolById(extra.songId);
      s.songId = carol.id;
      s.bpm = carol.bpm;
      s.isPlaying = false;
      s.startBeat = 0;
      s.startedAtServerMs = now;
      s.manualLineIndex = 0;
      s.manualWordIndex = -1;
      break;
    }
    case 'play': {
      const leadInMs = typeof extra.leadInMs === 'number' ? extra.leadInMs : 350;
      s.mode = 'auto';
      s.isPlaying = true;
      s.startBeat = typeof extra.beat === 'number' ? extra.beat : s.startBeat;
      s.startedAtServerMs = now + leadInMs;
      break;
    }
    case 'pause': {
      s.startBeat = Math.max(0, computeCurrentBeat());
      s.isPlaying = false;
      s.startedAtServerMs = now;
      break;
    }
    case 'seek': {
      s.startBeat = typeof extra.beat === 'number' ? extra.beat : 0;
      s.startedAtServerMs = s.isPlaying ? now + 150 : now;
      if (typeof extra.manualLineIndex === 'number') {
        s.manualLineIndex = extra.manualLineIndex;
        s.manualWordIndex = -1;
      }
      break;
    }
    case 'set_tempo': {
      const clamped = Math.max(0.75, Math.min(1.25, Math.round(extra.tempoScale * 100) / 100));
      if (s.isPlaying) {
        s.startBeat = computeCurrentBeat();
        s.startedAtServerMs = now;
      }
      s.tempoScale = clamped;
      break;
    }
    case 'set_mode': {
      if (s.isPlaying && extra.mode === 'conductor') {
        s.startBeat = Math.max(0, computeCurrentBeat());
        s.isPlaying = false;
      }
      s.mode = extra.mode;
      if (typeof extra.manualLineIndex === 'number') {
        s.manualLineIndex = extra.manualLineIndex;
        s.manualWordIndex = -1;
      }
      break;
    }
    case 'conductor_step': {
      s.mode = 'conductor';
      s.isPlaying = false;
      if (typeof extra.lineIndex === 'number') s.manualLineIndex = extra.lineIndex;
      s.manualWordIndex = typeof extra.wordIndex === 'number' ? extra.wordIndex : -1;
      break;
    }
    case 'set_options': {
      if (typeof extra.showChords === 'boolean') s.showChords = extra.showChords;
      if (extra.audioPolicy) s.audioPolicy = extra.audioPolicy;
      break;
    }
    case 'kamerton': {
      s.kamertonNonce += 1;
      s.kamertonAtServerMs = now + 80;
      break;
    }
    case 'color_check': {
      const stepMs = 3000;
      s.colorCheckStartMs = now + 200;
      s.colorCheckStepMs = stepMs;
      s.colorCheckUntilMs = s.colorCheckStartMs + stepMs * 3;
      break;
    }
    case 'stop_color_check': {
      s.colorCheckUntilMs = 0;
      break;
    }
    default:
      break;
  }

  applyIncomingState(s);
}

// ==================== VIEW SWITCHING ====================
function enterStage() {
  gateView.hidden = true;
  lobbyView.hidden = true;
  stageView.hidden = false;

  const controller = isController();
  stageView.classList.toggle('is-follower', !controller);
  leaderDock.hidden = !controller;
  followerDock.hidden = controller;
  stageSongChevron.hidden = !controller;
  btnOpenSongbook.classList.toggle('readonly', !controller);
  btnOpenSongbook.disabled = !controller;
  optAudioPolicyRow.hidden = role !== 'leader';

  if (role === 'solo') {
    roomCodeText.textContent = 'SOLO';
    participantCountEl.textContent = '1';
    liveDot.classList.remove('offline');
  } else {
    roomCodeText.textContent = roomCode || '----';
    participantCountEl.textContent = String(participantCount);
  }

  renderSongbookList();
  renderVersePills();
  updateStageChrome();
  requestWakeLock();
}

function exitStage(manual = true) {
  if (manual) userLeftManually = true;
  leaderLeaveArmedAt = 0;
  audio.setEnabled(false);
  releaseWakeLock();
  if (role !== 'solo') {
    sync.leaveRoom();
  }
  role = null;
  roomCode = null;
  localShowChordsOverride = null;
  renderedLineIndex = -999;
  updateUrlForRoom(null);

  stageView.hidden = true;
  shareModal.hidden = true;
  songbookModal.hidden = true;
  if (memberProfile) {
    showLobby();
  } else {
    showGate('locked');
  }
}

function updateStageChrome() {
  stageSongTitle.textContent = currentCarol.title;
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

  updateAudioButtons();
  btnFollowerChords.classList.toggle('active', shouldShowChords());
}

function updateAudioButtons() {
  const allowed = isAudioAllowedForMe();
  const active = audio.enabled && allowed;
  audioIcon.textContent = active ? '🔊' : '🔇';
  btnAudioToggle.classList.toggle('active', active);

  if (!allowed) {
    btnFollowerAudio.textContent = '🔇 Tylko u prowadzącego';
    btnFollowerAudio.classList.remove('active');
    btnFollowerAudio.disabled = true;
  } else {
    btnFollowerAudio.disabled = false;
    btnFollowerAudio.textContent = active ? '🔊 Podkład wł.' : '🔇 Podkład wył.';
    btnFollowerAudio.classList.toggle('active', active);
  }
}

function renderVersePills() {
  versePillsEl.innerHTML = '';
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

function renderSongbookList() {
  songListEl.innerHTML = '';
  CAROLS.forEach((carol) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `song-item${carol.id === currentCarol.id ? ' active' : ''}`;
    item.innerHTML = `
      <div>
        <span class="song-item-title">${carol.title}</span>
        <span class="song-item-sub">${carol.mood} · ${carol.verses.length} ${pluralPl(carol.verses.length, 'zwrotka', 'zwrotki', 'zwrotek')}</span>
      </div>
      <span class="song-item-badge">${carol.meter} · ${carol.key}</span>
    `;
    item.addEventListener('click', () => {
      audio.ensureContext();
      dispatchLeaderAction('select_song', { songId: carol.id, bpm: carol.bpm });
      songbookModal.hidden = true;
    });
    songListEl.appendChild(item);
  });
}

// ==================== EXPRESSIVE LYRIC RENDERER ====================
function renderThreeTierLines(lineIndex, mode) {
  if (renderedLineIndex === lineIndex && renderedMode === mode) return;
  renderedLineIndex = lineIndex;
  renderedMode = mode;

  const lines = timeline.flatLines;
  const prevLine = lines[lineIndex - 1] || null;
  const currLine = lines[lineIndex] || lines[0];
  const nextLine = lines[lineIndex + 1] || null;

  linePrevEl.textContent = prevLine ? prevLine.words.map((w) => w.text).join(' ') : '';
  lineNextEl.textContent = nextLine ? nextLine.words.map((w) => w.text).join(' ') : '';

  lineActiveEl.innerHTML = '';
  lineActiveEl.classList.toggle('conductor-line', mode === 'conductor' && roomState.manualWordIndex < 0);

  if (currLine) {
    currLine.words.forEach((word, wIdx) => {
      const span = document.createElement('span');
      span.className = `word dyn-${word.dyn}${word.swell ? ' swell' : ''}${isController() ? ' clickable' : ''}`;
      span.textContent = word.text;
      const pitchPx = Math.round(-(word.pitch || 0) * 2.6);
      span.style.setProperty('--pitch-y', `${pitchPx}px`);
      span.dataset.wordIdx = String(wIdx);

      if (isController()) {
        span.addEventListener('click', () => {
          audio.ensureContext();
          if (roomState.mode === 'conductor') {
            dispatchLeaderAction('conductor_step', { lineIndex, wordIndex: wIdx });
          } else {
            dispatchLeaderAction('seek', { beat: word.absStart, manualLineIndex: lineIndex });
          }
        });
      }

      lineActiveEl.appendChild(span);
    });

    stageVerseLabel.textContent = `${currLine.verseLabel} / ${currentCarol.verses.length}`;
    stageDynamicLabel.textContent = currLine.dynamicLabel || currentCarol.mood;

    const pills = versePillsEl.querySelectorAll('.verse-pill');
    pills.forEach((p, idx) => {
      p.classList.toggle('active', idx === currLine.verseIndex);
    });
  }
}

function updateExpressionAtmosphere(dyn) {
  const levelIdx = Math.max(0, DYN_LEVELS.indexOf(dyn || 'mp'));
  const intensity = DYN_AURA[dyn] ?? 0.35;
  document.documentElement.style.setProperty('--aura-intensity', String(intensity));

  expressionDots.forEach((dot, idx) => {
    dot.classList.toggle('lit', idx <= levelIdx);
  });
}

function findLineIndexForBeat(beat) {
  const lines = timeline.flatLines;
  if (!lines.length) return 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (beat < lines[i].endBeat) return i;
  }
  return lines.length - 1;
}

function renderOrszakColorCheck() {
  const nowMs = getEffectiveNowMs();
  const startMs = roomState.colorCheckStartMs || 0;
  const untilMs = roomState.colorCheckUntilMs || 0;
  const stepMs = roomState.colorCheckStepMs || 3000;

  if (untilMs > 0 && nowMs >= startMs && nowMs < untilMs && dismissedColorCheckStartMs !== startMs) {
    const idx = Math.min(ORSZAK_COLORS.length - 1, Math.floor((nowMs - startMs) / stepMs));
    const phase = ORSZAK_COLORS[idx];
    orszakOverlay.hidden = false;
    orszakOverlay.className = `orszak-overlay ${phase.cls}`;
    orszakLabel.textContent = phase.label;
  } else {
    orszakOverlay.hidden = true;
  }
}

function animationLoop() {
  if (!stageView.hidden) {
    renderOrszakColorCheck();
    const lines = timeline.flatLines;
    const isConductor = roomState.mode === 'conductor';

    if (isConductor) {
      countdownOverlay.hidden = true;
      breathBar.classList.remove('inhaling');

      const lineIdx = Math.max(0, Math.min(lines.length - 1, roomState.manualLineIndex));
      renderThreeTierLines(lineIdx, 'conductor');

      const currLine = lines[lineIdx];
      const showChords = shouldShowChords() && currLine?.chord;
      activeChordEl.hidden = !showChords;
      if (showChords) activeChordEl.textContent = currLine.chord;

      const wordEls = lineActiveEl.querySelectorAll('.word');
      const mWord = roomState.manualWordIndex;
      lineActiveEl.classList.toggle('conductor-line', mWord < 0);

      let activeDyn = currLine?.words?.[0]?.dyn || 'mp';
      wordEls.forEach((el, idx) => {
        if (mWord >= 0) {
          el.classList.toggle('active', idx === mWord);
          el.classList.toggle('sung', idx < mWord);
          if (idx === mWord && currLine?.words?.[idx]) {
            activeDyn = currLine.words[idx].dyn;
          }
        } else {
          el.classList.remove('active', 'sung');
        }
      });

      updateExpressionAtmosphere(activeDyn);
      const pct = lines.length > 1 ? (lineIdx / (lines.length - 1)) * 100 : 0;
      progressFill.style.width = `${pct.toFixed(1)}%`;
    } else {
      const currentBeat = computeCurrentBeat();
      const totalBeats = timeline.totalBeats;

      if (roomState.isPlaying && currentBeat >= totalBeats + 0.5 && isController()) {
        dispatchLeaderAction('pause');
      }

      if (roomState.isPlaying && currentBeat < 0) {
        countdownOverlay.hidden = false;
        const countNum = Math.max(1, Math.ceil(-currentBeat));
        countdownNumber.textContent = String(countNum);
        breathBar.classList.add('inhaling');
      } else {
        countdownOverlay.hidden = true;
      }

      const clampedBeat = Math.max(0, Math.min(totalBeats, currentBeat));
      const lineIdx = findLineIndexForBeat(clampedBeat);
      renderThreeTierLines(lineIdx, 'auto');

      const currLine = lines[lineIdx];
      const showChords = shouldShowChords() && currLine?.chord;
      activeChordEl.hidden = !showChords;
      if (showChords) activeChordEl.textContent = currLine.chord;

      const nextLine = lines[lineIdx + 1];
      const nearCurrBreath =
        currLine?.breathBefore &&
        roomState.isPlaying &&
        currentBeat >= currLine.startBeat - 1.6 &&
        currentBeat < currLine.startBeat + 0.1;
      const nearNextBreath =
        nextLine?.breathBefore &&
        roomState.isPlaying &&
        currentBeat >= nextLine.startBeat - 1.4 &&
        currentBeat < nextLine.startBeat;
      breathBar.classList.toggle('inhaling', Boolean(nearCurrBreath || nearNextBreath));

      const wordEls = lineActiveEl.querySelectorAll('.word');
      let activeDyn = currLine?.words?.[0]?.dyn || 'mp';

      if (currLine) {
        currLine.words.forEach((word, idx) => {
          const el = wordEls[idx];
          if (!el) return;
          const isActive =
            roomState.isPlaying && currentBeat >= word.absStart && currentBeat < word.absEnd;
          const isSung =
            currentBeat >= word.absEnd && (roomState.isPlaying || roomState.startBeat > 0);
          el.classList.toggle('active', isActive);
          el.classList.toggle('sung', !isActive && isSung);
          if (isActive) {
            activeDyn = word.dyn;
          }
        });
      }

      updateExpressionAtmosphere(roomState.isPlaying ? activeDyn : 'p');

      audio.syncPlayhead(
        currentCarol,
        currentBeat,
        roomState.bpm,
        roomState.tempoScale,
        roomState.isPlaying,
        isAudioAllowedForMe()
      );

      const pct = totalBeats > 0 ? Math.min(100, (clampedBeat / totalBeats) * 100) : 0;
      progressFill.style.width = `${pct.toFixed(1)}%`;
    }
  }

  requestAnimationFrame(animationLoop);
}

// ==================== EVENT LISTENERS ====================
btnGateHome.addEventListener('click', () => {
  updateUrlForRoom(null);
  showGate('locked');
});

function openInviteModal() {
  if (!memberProfile) return;
  updateMemberUi(memberProfile);
  inviteModal.hidden = false;
}

btnOpenInviteLobby.addEventListener('click', openInviteModal);
btnOpenInviteStage.addEventListener('click', openInviteModal);
btnCloseInvite.addEventListener('click', () => {
  inviteModal.hidden = true;
});
inviteModal.addEventListener('click', (e) => {
  if (e.target === inviteModal) inviteModal.hidden = true;
});

gateNameForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!pendingInviteToken) return;
  const name = gateNameInput.value.trim();
  if (!name) {
    gateNameInput.focus();
    showToast('Wpisz imię lub kliknij „Wejdź anonimowo”');
    return;
  }
  sync.claimInvite(pendingInviteToken, pendingInviteMethod, name, false);
});

btnGateAnon.addEventListener('click', () => {
  if (!pendingInviteToken) return;
  sync.claimInvite(pendingInviteToken, pendingInviteMethod, '', true);
});

createLinkForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const label = inviteLabelInput.value.trim();
  sync.createInviteLink(label);
  inviteLabelInput.value = '';
});

btnCopyTransferCode.addEventListener('click', async () => {
  const code = memberProfile?.transferCode;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    showToast('Skopiowano 12-literowy klucz konta!');
  } catch {
    showToast(code);
  }
});

btnToggleTransfer?.addEventListener('click', () => {
  transferForm.hidden = !transferForm.hidden;
  if (!transferForm.hidden) transferCodeInput.focus();
});

transferForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = transferCodeInput.value.trim();
  if (!code) return;
  sync.recoverAccount(code);
});

// 4-cell tactile kolędowanie code input (Android Gboard + paste friendly)
codeCells.forEach((cell, idx) => {
  cell.addEventListener('focus', () => {
    setTimeout(() => cell.select(), 0);
  });

  cell.addEventListener('input', () => {
    const clean = cell.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    showLobbyError('');

    if (clean.length > 1) {
      // Handles Android Gboard clipboard bar or rapid multi-char input
      if (idx === 0 && clean.length >= 4) {
        setCodeInCells(clean);
        codeCells[3].focus();
      } else {
        for (let i = 0; i < clean.length && idx + i < codeCells.length; i += 1) {
          codeCells[idx + i].value = clean[i];
        }
        const nextIdx = Math.min(codeCells.length - 1, idx + clean.length);
        codeCells[nextIdx].focus();
      }
    } else {
      cell.value = clean;
      if (clean && idx < codeCells.length - 1) {
        codeCells[idx + 1].focus();
      }
    }

    const full = getCodeFromCells();
    btnJoin.disabled = full.length < 4;
  });

  cell.addEventListener('beforeinput', (e) => {
    if (e.inputType === 'deleteContentBackward' && !cell.value && idx > 0) {
      e.preventDefault();
      codeCells[idx - 1].value = '';
      codeCells[idx - 1].focus();
      btnJoin.disabled = true;
    }
  });

  cell.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && !cell.value && idx > 0) {
      e.preventDefault();
      codeCells[idx - 1].focus();
      codeCells[idx - 1].value = '';
      btnJoin.disabled = true;
    }
  });

  cell.addEventListener('paste', (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData || window.clipboardData).getData('text');
    setCodeInCells(pasted);
    const full = getCodeFromCells();
    if (full.length === 4) {
      codeCells[3].focus();
    }
  });
});

joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = getCodeFromCells();
  if (code.length < 4 || joinInFlight) return;
  audio.ensureContext();
  userLeftManually = false;
  joinInFlight = true;
  btnJoin.disabled = true;
  showLobbyError('');
  sync.joinRoom(code);
});

btnCreateRoom.addEventListener('click', () => {
  audio.ensureContext();
  audio.setEnabled(true);
  userLeftManually = false;
  joinInFlight = true;
  sync.createRoom();
});

btnSoloDemo.addEventListener('click', () => {
  audio.ensureContext();
  audio.setEnabled(true);
  role = 'solo';
  roomCode = null;
  participantCount = 1;
  currentCarol = getCarolById(CAROLS[0].id);
  timeline = buildSongTimeline(currentCarol);
  roomState = {
    songId: currentCarol.id,
    mode: 'auto',
    isPlaying: false,
    startBeat: 0,
    startedAtServerMs: Date.now(),
    bpm: currentCarol.bpm,
    tempoScale: 1.0,
    manualLineIndex: 0,
    manualWordIndex: -1,
    showChords: false,
    audioPolicy: 'all',
    kamertonNonce: 0,
    kamertonAtServerMs: 0,
    colorCheckStartMs: 0,
    colorCheckStepMs: 3000,
    colorCheckUntilMs: 0,
  };
  enterStage();
  showToast('Tryb solo — naciśnij ▶ lub wypróbuj Dyrygenta');
});

// Stage header actions
btnRoomBadge.addEventListener('click', () => {
  if (role === 'solo') {
    showToast('Tryb solo — rozpocznij kolędowanie, aby zaprosić innych');
    return;
  }
  const shareUrl = `${window.location.origin}/r/${roomCode}`;
  shareCodeBig.textContent = roomCode;
  qrBox.innerHTML = renderQrSvg(shareUrl, { fg: '#11141c', bg: '#f6f1e7', label: 'Kod QR kolędowania' });
  btnNativeShare.hidden = !navigator.share;
  shareModal.hidden = false;
});

btnCloseShare.addEventListener('click', () => {
  shareModal.hidden = true;
});

shareModal.addEventListener('click', (e) => {
  if (e.target === shareModal) shareModal.hidden = true;
});

btnCopyLink.addEventListener('click', async () => {
  const shareUrl = `${window.location.origin}/r/${roomCode}`;
  try {
    await navigator.clipboard.writeText(shareUrl);
    showToast('Skopiowano link kolędowania!');
  } catch {
    showToast(`Kod kolędowania: ${roomCode}`);
  }
});

btnNativeShare.addEventListener('click', async () => {
  const shareUrl = `${window.location.origin}/r/${roomCode}`;
  try {
    await navigator.share({
      title: 'Cantare — wspólne kolędowanie',
      text: `Dołącz do kolędowania! Kod: ${roomCode}`,
      url: shareUrl,
    });
  } catch {
    // cancelled
  }
});

btnOpenSongbook.addEventListener('click', () => {
  if (!isController()) return;
  renderSongbookList();
  songbookModal.hidden = false;
});

btnCloseSongbook.addEventListener('click', () => {
  songbookModal.hidden = true;
});

songbookModal.addEventListener('click', (e) => {
  if (e.target === songbookModal) songbookModal.hidden = true;
});

optChords.addEventListener('change', () => {
  dispatchLeaderAction('set_options', { showChords: optChords.checked });
});

optAudioAll.addEventListener('change', () => {
  dispatchLeaderAction('set_options', {
    audioPolicy: optAudioAll.checked ? 'all' : 'leader-only',
  });
});

function toggleAudio() {
  if (!isAudioAllowedForMe()) {
    showToast('Prowadzący włączył podkład tylko u siebie');
    return;
  }
  audio.setEnabled(!audio.enabled);
  updateAudioButtons();
  showToast(audio.enabled ? 'Podkład muzyczny włączony' : 'Podkład wyciszony');
}

btnAudioToggle.addEventListener('click', toggleAudio);
btnFollowerAudio.addEventListener('click', toggleAudio);

btnFollowerChords.addEventListener('click', () => {
  localShowChordsOverride = !shouldShowChords();
  btnFollowerChords.classList.toggle('active', localShowChordsOverride);
});

btnLeaveRoom.addEventListener('click', () => {
  // Glove-safe 2-tap confirm for active leaders so an accidental tap doesn't end singing
  if (role === 'leader') {
    const now = Date.now();
    if (now - leaderLeaveArmedAt > 3500) {
      leaderLeaveArmedAt = now;
      showToast('Stuknij jeszcze raz ✕, aby zakończyć kolędowanie');
      return;
    }
  }
  exitStage(true);
});

// Leader transport controls
btnPlayPause.addEventListener('click', () => {
  audio.ensureContext();
  if (roomState.isPlaying) {
    dispatchLeaderAction('pause');
  } else {
    const atEnd = roomState.startBeat >= timeline.totalBeats - 0.5;
    const fromBeat = atEnd ? -3 : roomState.startBeat === 0 ? -3 : roomState.startBeat;
    dispatchLeaderAction('play', { beat: fromBeat, leadInMs: 320 });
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

btnColorCheck.addEventListener('click', () => {
  dispatchLeaderAction('color_check');
});

orszakOverlay.addEventListener('click', () => {
  if (isController()) {
    dispatchLeaderAction('stop_color_check');
  } else {
    dismissedColorCheckStartMs = roomState.colorCheckStartMs || 0;
    orszakOverlay.hidden = true;
  }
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
    if (!songbookModal.hidden) songbookModal.hidden = true;
    if (!shareModal.hidden) shareModal.hidden = true;
    if (!inviteModal.hidden) inviteModal.hidden = true;
    return;
  }

  if (stageView.hidden || !isController()) return;
  if (!songbookModal.hidden || !shareModal.hidden || !inviteModal.hidden) return;

  if (e.code === 'Space') {
    e.preventDefault();
    if (roomState.mode === 'conductor') {
      btnCondNext.click();
    } else {
      btnPlayPause.click();
    }
  } else if (e.code === 'ArrowRight' && roomState.mode === 'conductor') {
    e.preventDefault();
    btnCondNext.click();
  } else if (e.code === 'ArrowLeft' && roomState.mode === 'conductor') {
    e.preventDefault();
    btnCondPrev.click();
  }
});

// ==================== PWA INSTALL & SERVICE WORKER ====================
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  btnInstallPwa.hidden = false;
});

btnInstallPwa.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  btnInstallPwa.hidden = true;
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

function getVersionInstalledAt() {
  try {
    const raw = localStorage.getItem(VERSION_TS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ver === APP_VERSION && typeof parsed.ts === 'number') {
        return parsed.ts;
      }
    }
    const now = Date.now();
    localStorage.setItem(VERSION_TS_KEY, JSON.stringify({ ver: APP_VERSION, ts: now }));
    return now;
  } catch {
    return Date.now();
  }
}

function formatSingleUnitAge(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 10) return 'teraz';
  if (sec < 60) return 'przed chwilą';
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

function setSmoothText(el, nextText) {
  if (el.textContent === nextText) return;
  el.classList.add('fading');
  setTimeout(() => {
    el.textContent = nextText;
    el.classList.remove('fading');
  }, 150);
}

function updateVersionLabels() {
  const now = Date.now();
  const appAge = formatSingleUnitAge(now - versionInstalledAt);
  const syncAge = lastStateSyncAt ? formatSingleUnitAge(now - lastStateSyncAt) : '—';
  // Steady green LED while heartbeats arrive within 30s + 10s jitter + 10s grace (50s)
  // Greys out if disconnected or heartbeat is >10s late
  const hbHealthy = sync.connected && lastHeartbeatAt > 0 && now - lastHeartbeatAt <= 50000;

  appAgeEls.forEach((el) => setSmoothText(el, appAge));
  versionLabelEls.forEach((el) => {
    el.textContent = `v${APP_VERSION}`;
  });
  syncAgeEls.forEach((el) => setSmoothText(el, syncAge));
  hbDotEls.forEach((el) => el.classList.toggle('alive', hbHealthy));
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
  const svg = renderQrSvg(window.location.href, { fg: '#11141c', bg: '#f6f1e7' });
  qrCards.forEach((c) => {
    const box = c.querySelector('[data-desktop-qr-svg]');
    if (box) box.innerHTML = svg;
    c.hidden = false;
  });
}

setupDesktopQr();

updateVersionLabels();
setInterval(updateVersionLabels, 1000);

// Refresh dynamic brand logo if admin updated it
fetch('/api/logo/meta')
  .then((r) => r.json())
  .then((meta) => {
    if (meta && meta.version) {
      document.querySelectorAll('[data-brand-logo]').forEach((img) => {
        img.src = `/api/logo/192.png?v=${meta.version}`;
      });
    }
  })
  .catch(() => {});

// ==================== BOOTSTRAP ====================
function bootstrap() {
  sync.connect();
  requestAnimationFrame(animationLoop);

  const params = new URLSearchParams(window.location.search);

  // 1. Admin Root bootstrap (?rootToken=...)
  const rootToken = params.get('rootToken');
  if (rootToken) {
    sync.authMember(rootToken);
    updateUrlForRoom(null);
    return;
  }

  // 2. Invite link (/i/<token>) or QR (/q/<token>)
  const linkMatch = /^\/i\/([A-Za-z0-9_-]+)\/?$/.exec(window.location.pathname);
  const qrMatch = /^\/q\/([A-Za-z0-9_-]+)\/?$/.exec(window.location.pathname);
  if (linkMatch || qrMatch) {
    pendingInviteToken = (linkMatch && linkMatch[1]) || qrMatch[1];
    pendingInviteMethod = qrMatch ? 'qr' : 'link';
    showGate('waiting', 'Sprawdzam link zaproszenia…');
    sync.checkInviteToken(pendingInviteToken);
    return;
  }

  // 4. Room deep link (/r/CODE or ?code=CODE)
  const roomMatch = /^\/r\/([A-Za-z0-9]{4,6})\/?$/.exec(window.location.pathname);
  const queryCode = params.get('code');
  const initialRoomCode = (roomMatch && roomMatch[1]) || queryCode;
  if (initialRoomCode) {
    pendingRoomCodeAfterAuth = initialRoomCode;
  }

  // 5. Existing admitted member or Gate
  if (sync.memberToken) {
    // auth_member is sent automatically on WS open
    showGate('waiting', 'Sprawdzam dostęp…');
  } else {
    showGate('locked');
  }
}

bootstrap();
