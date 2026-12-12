// Cantare — WebSocket Sync Client (kalibracja zegara + graf zaproszeń bez śledzenia urządzeń)

import { decodeCue, cueToState, parseTraceTs, bestOffset, nextPollDelay, TIMED_CAROL_IDS } from './cue.js';

const ROOM_STORAGE_KEY = 'carmen_session_v1';
const MEMBER_STORAGE_KEY = 'carmen_member_token_v1';
const OWNER_STORAGE_KEY = 'cantare_owner_token_v1';
const BATON_STORAGE_KEY = 'cantare_baton_token_v1';

export class SyncClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.ws = null;
    this.connected = false;
    this.clockOffsetMs = 0; // serverTime - Date.now()
    this.rttMs = 0;
    this._pingSamples = [];
    this._hbTimer = null;
    this._reconnectTimer = null;
    this._reconnectAttempt = 0;
    this.lastHeartbeatAt = 0;
    this.heartbeatIntervalMs = 30000;

    this.roomCode = null;
    this.role = null; // 'leader' | 'follower' | 'solo'
    this.leaderToken = null;
    this.memberToken = this.loadMemberToken();
    this.ownerToken = this.loadOwnerToken();
    this.batonToken = this._load(BATON_STORAGE_KEY);
    this.epoch = null;
    this.pendingQueue = [];
    this.authed = false;
    this._visTimer = null;
    this._lastVisSentAt = 0;

    // Cue plane (U7): polling /cue.bin when the server says use_cue, or as a fallback while the WS is down.
    this._cueMode = false; // server told us to poll (use_cue): do not reconnect the WS in a loop
    this._cuePolling = false;
    this._cueTimer = null;
    this._cueKey = null; // seq.flags of the last applied cue
    this._cuePollMs = 1000;
    this._cueFailures = 0;
    this._cueAbort = null;
    this._cueHbTimer = null;
    this._cueHbMs = 30000;
    this._cueClockAt = 0;
    this._cueConfigVer = null;
    this._sessionSeen = false;
    this._carolIds = new Map(Object.entries(TIMED_CAROL_IDS).map(([n, id]) => [Number(n), id]));
    this._packLoad = null;
    this._noTrace = false;

    if (typeof document !== 'undefined') {
      // Page Visibility bit for the admin ring: one byte, sent at once (2 s debounce), no PII
      document.addEventListener('visibilitychange', () => this._queueVisibilityByte());
    }
  }

  getServerNow() {
    return Date.now() + this.clockOffsetMs;
  }

  loadMemberToken() {
    try {
      return localStorage.getItem(MEMBER_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  }

  saveMemberToken(token) {
    this.memberToken = token || null;
    try {
      if (token) localStorage.setItem(MEMBER_STORAGE_KEY, token);
      else localStorage.removeItem(MEMBER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  _load(key) {
    try {
      return localStorage.getItem(key) || null;
    } catch {
      return null;
    }
  }

  loadOwnerToken() {
    return this._load(OWNER_STORAGE_KEY);
  }

  /** This phone's app moved to another device (REQ-transfer): drop every credential it held. */
  forgetIdentity() {
    this.authed = false;
    this.saveMemberToken(null);
    this.saveBatonToken(null);
    this.saveOwnerToken(null);
    this.stopCuePolling();
  }

  saveBatonToken(token) {
    this.batonToken = token || null;
    try {
      if (token) localStorage.setItem(BATON_STORAGE_KEY, token);
      else localStorage.removeItem(BATON_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  saveOwnerToken(token) {
    this.ownerToken = token || null;
    try {
      if (token) localStorage.setItem(OWNER_STORAGE_KEY, token);
      else localStorage.removeItem(OWNER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  _authPayload() {
    return {
      type: 'auth_member',
      memberToken: this.memberToken,
      ownerToken: this.ownerToken || undefined,
      batonToken: this.batonToken || undefined,
    };
  }

  _visibilityByte() {
    return typeof document !== 'undefined' && document.hidden ? '0' : '1';
  }

  _queueVisibilityByte() {
    clearTimeout(this._visTimer);
    if (typeof document !== 'undefined' && document.hidden) {
      // Hidden: send now. Mobile browsers throttle or freeze timers in the background, so a
      // debounced "0" may never leave and /admin would keep the ring for a phone in a pocket.
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this._lastVisSentAt = Date.now();
        this.ws.send('0');
      }
      if (this._cuePolling) this._cueBeat(false, true);
      return;
    }
    const wait = Math.max(0, 2000 - (Date.now() - this._lastVisSentAt));
    this._visTimer = setTimeout(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this._lastVisSentAt = Date.now();
        this.ws.send(this._visibilityByte());
      }
    }, wait);
  }

  loadSavedSession() {
    try {
      const raw = localStorage.getItem(ROOM_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  saveSession(code, role, leaderToken) {
    try {
      localStorage.setItem(
        ROOM_STORAGE_KEY,
        JSON.stringify({ code, role, leaderToken: leaderToken || null })
      );
    } catch {
      // ignore
    }
  }

  clearSession() {
    try {
      localStorage.removeItem(ROOM_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;

    try {
      this.ws = new WebSocket(wsUrl);
    } catch {
      this._scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this._reconnectAttempt = 0;
      if (this._cuePolling && !this._cueMode) this.stopCuePolling();
      this._pingSamples = [];
      this.handlers.onConnectionChange?.(true);

      // Initial clock calibration (once on connect)
      for (let i = 0; i < 4; i += 1) {
        setTimeout(() => this._sendPing(), i * 180);
      }

      this.lastHeartbeatAt = Date.now();
      this.handlers.onHeartbeat?.(this.lastHeartbeatAt);
      this._scheduleNextHeartbeat();

      if (this.memberToken) {
        this._send(this._authPayload());
      }

      let hasQueuedRoomCmd = false;
      while (this.pendingQueue.length > 0) {
        const next = this.pendingQueue.shift();
        if (next.type === 'join_room' || next.type === 'create_room') {
          hasQueuedRoomCmd = true;
        }
        this._send(next);
      }

      if (!hasQueuedRoomCmd && this.roomCode && this.role !== 'solo') {
        this._send({
          type: 'join_room',
          code: this.roomCode,
          leaderToken: this.leaderToken || undefined,
        });
      }
    });

    this.ws.addEventListener('message', (event) => {
      // 1-byte silent heartbeat reply
      if (event.data === '1' || event.data === '0') {
        this.lastHeartbeatAt = Date.now();
        this.handlers.onHeartbeat?.(this.lastHeartbeatAt);
        return;
      }

      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'pong': {
          const t1 = Date.now();
          const rtt = Math.max(0, t1 - msg.t0);
          const offset = msg.serverTime - (msg.t0 + rtt / 2);
          this._pingSamples.push({ rtt, offset });
          if (this._pingSamples.length > 8) this._pingSamples.shift();
          const best = this._pingSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
          this.clockOffsetMs = Math.round(best.offset);
          this.rttMs = Math.round(best.rtt);
          this.handlers.onClockSync?.(this.rttMs, this.clockOffsetMs);
          break;
        }
        case 'member_authed':
          this.authed = true;
          this.handlers.onMemberAuthed?.(msg.profile, msg.activeRoomCode || null);
          break;
        case 'member_moved':
          this.forgetIdentity();
          this.handlers.onMemberMoved?.();
          break;
        case 'member_unauthed':
          this.saveMemberToken(null);
          this.handlers.onMemberUnauthed?.();
          break;
        case 'member_profile':
          this.handlers.onMemberProfile?.(msg.profile, msg.notice, msg.createdLink);
          break;
        case 'member_joined_notice':
          this.handlers.onMemberJoinedNotice?.(msg);
          break;
        case 'invite_ready':
          this.handlers.onInviteReady?.(msg);
          break;
        case 'invite_admitted':
          if (msg.memberToken) this.saveMemberToken(msg.memberToken);
          this.authed = true;
          this.handlers.onInviteAdmitted?.(msg);
          break;
        case 'invite_invalid':
          this.handlers.onInviteInvalid?.(msg);
          break;
        case 'session_joined':
          if (msg.ownerToken) this.saveOwnerToken(msg.ownerToken);
          if (msg.batonToken) this.saveBatonToken(msg.batonToken);
          else if (msg.holder !== 'you' && this.batonToken) this.saveBatonToken(null);
          if (typeof msg.epoch === 'number') this.epoch = msg.epoch;
          this._sessionSeen = true;
          this.handlers.onSessionJoined?.(msg);
          break;
        case 'baton':
          if (typeof msg.epoch === 'number') this.epoch = msg.epoch;
          this.handlers.onBaton?.(msg);
          break;
        case 'playlist': // conductor devices only (team/PLAYLIST.md)
          this.handlers.onPlaylist?.(msg);
          break;
        case 'handoff_ticket':
          this.handlers.onHandoffTicket?.(msg);
          break;
        case 'config_changed':
          this.handlers.onConfigChanged?.(msg);
          break;
        case 'schedule':
          if (msg.schedule) this.handlers.onConfigChanged?.(msg.schedule);
          break;
        case 'use_cue':
          // S10: the server caps singer sockets; this phone follows the cached cue instead.
          this._cueMode = true;
          this.startCuePolling();
          break;
        case 'room_joined':
          this.roomCode = msg.code;
          this.role = msg.role;
          this.leaderToken = msg.role === 'leader' ? (msg.leaderToken || this.leaderToken) : null;
          this.saveSession(this.roomCode, this.role, this.leaderToken);
          this.handlers.onRoomJoined?.(msg);
          break;
        case 'state_sync':
          this.handlers.onStateSync?.(msg.state, msg.serverTime);
          break;
        case 'presence':
          this.handlers.onPresence?.(msg);
          break;
        case 'announcement':
          this.handlers.onAnnouncement?.(msg);
          break;
        case 'error':
          if (msg.code === 'ROOM_NOT_FOUND') {
            this.roomCode = null;
            this.role = null;
            this.leaderToken = null;
            this.clearSession();
          } else if (msg.code === 'LEADER_TAKEN_OVER') {
            this.role = 'follower';
            this.leaderToken = null;
            if (this.roomCode) this.saveSession(this.roomCode, 'follower', null);
          }
          this.handlers.onError?.(msg);
          break;
        default:
          // Kolędowanie domowe (0.18.0): home_ended, home_joined, home_people, home_asked, home_ask_sent, home_ask_declined
          if (typeof msg.type === 'string' && msg.type.startsWith('home_')) this.handlers.onHome?.(msg);
          break;
      }
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      this.authed = false;
      clearTimeout(this._hbTimer);
      if (this._cueMode) {
        // Polling owns the link now; the LED follows the polls.
        this.connected = this._cueFailures === 0;
        return;
      }
      this.handlers.onConnectionChange?.(false);
      this._scheduleReconnect();
    });

    this.ws.addEventListener('error', () => {
      // handled by close
    });
  }

  _scheduleReconnect() {
    clearTimeout(this._reconnectTimer);
    // WS keeps failing (saturated cell, proxy): follow the cached cue meanwhile, keep retrying the WS.
    if (this._reconnectAttempt >= 3 && this.memberToken && !this._cuePolling) this.startCuePolling();
    const delay = Math.min(8000, 600 * Math.pow(1.6, this._reconnectAttempt));
    this._reconnectAttempt += 1;
    this._reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  _scheduleNextHeartbeat() {
    clearTimeout(this._hbTimer);
    // Spread heartbeats evenly across 100k clients: 30s + random 0..10s jitter
    const jitterMs = Math.floor(Math.random() * 10000);
    this._hbTimer = setTimeout(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this._lastVisSentAt = Date.now();
        this.ws.send(this._visibilityByte());
      }
      this._scheduleNextHeartbeat();
    }, this.heartbeatIntervalMs + jitterMs);
  }

  _sendPing() {
    if (this.connected) {
      this._send({ type: 'ping', t0: Date.now() });
    }
  }

  _send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  _sendOrQueue(payload) {
    if (!this._send(payload)) {
      this.pendingQueue.push(payload);
      this.connect();
    }
  }

  authMember(token) {
    this.saveMemberToken(token);
    // Only send immediately if already OPEN; if CONNECTING, 'open' handler sends auth_member once
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._send(this._authPayload());
    } else if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      this.connect();
    }
  }

  createInviteLink(label) {
    this._sendOrQueue({ type: 'create_invite_link', label });
  }

  deleteInviteLink(token) {
    this._sendOrQueue({ type: 'delete_invite_link', token });
  }

  checkInviteToken(token) {
    this._sendOrQueue({ type: 'check_invite_token', token });
  }

  claimInvite(token, method, name, anonymous = false) {
    this._sendOrQueue({
      type: 'claim_invite',
      token,
      method,
      name,
      anonymous: Boolean(anonymous),
    });
  }

  createRoom() {
    this._sendOrQueue({ type: 'create_room' });
  }

  joinRoom(code, leaderToken) {
    this._sendOrQueue({
      type: 'join_room',
      code: String(code || '').trim().toUpperCase(),
      leaderToken: leaderToken || undefined,
    });
  }

  leaveRoom() {
    this._send({ type: 'leave_room' });
    this.roomCode = null;
    this.role = null;
    this.leaderToken = null;
    this.clearSession();
  }

  /**
   * Back on screen or after a timer freeze: take fresh clock samples (the old ones may predate a
   * system-clock step) and ask for the current state, so the lyric jumps to the right word at once.
   */
  resync() {
    if (this._cuePolling) {
      this._cueClockAt = 0; // fresh clock samples after a freeze
      this._cueKey = null; // re-apply the current cue even if unchanged
      this._pollCueSoon(0);
      this._cueBeat(true);
      if (this._cueMode) return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._pingSamples = [];
      for (let i = 0; i < 4; i += 1) setTimeout(() => this._sendPing(), i * 120);
      if (this.authed) this._send({ type: 'join_session' });
      this._queueVisibilityByte();
    } else if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      clearTimeout(this._reconnectTimer);
      this._reconnectAttempt = 0;
      this.connect();
    }
  }

  handoffCreate() {
    return this._send({ type: 'handoff_create' });
  }

  handoffClaim(ticket) {
    this._sendOrQueue({ type: 'handoff_claim', ticket });
  }

  reclaim() {
    return this._send({ type: 'reclaim' });
  }

  /** Kolędowanie domowe: home_start, home_join_invite, home_leave, home_people, home_give, home_ask, home_answer. */
  home(type, extra = {}) {
    return this._send({ type, ...extra });
  }

  sendLeaderAction(action, extra = {}) {
    return this._send({
      type: 'leader_action',
      epoch: typeof this.epoch === 'number' ? this.epoch : undefined,
      action,
      ...extra,
    });
  }

  // ==================== Cue plane (U7, D1/D3/D4/S14) ====================

  /** Start following GET /cue.bin. Idempotent. */
  startCuePolling() {
    if (this._cuePolling) return;
    this._cuePolling = true;
    this._cueKey = null;
    this._cueFailures = 0;
    this._cueClockAt = 0;
    this._pollCueSoon(0);
    this._cueBeat(true);
  }

  stopCuePolling() {
    this._cuePolling = false;
    clearTimeout(this._cueTimer);
    clearTimeout(this._cueHbTimer);
    this._cueAbort?.abort();
  }

  _pollCueSoon(ms) {
    clearTimeout(this._cueTimer);
    if (!this._cuePolling) return;
    this._cueTimer = setTimeout(() => this._pollCue(), ms);
  }

  _hidden() {
    return typeof document !== 'undefined' && document.hidden;
  }

  async _pollCue() {
    if (!this._cuePolling) return;
    if (this._hidden()) return; // no polling in the background; resync() restarts it
    // A live socket already keeps the clock (ping/pong): no extra time requests then (pre-join polling, U8).
    const wsClock = this.ws && this.ws.readyState === WebSocket.OPEN && this._pingSamples.length >= 3;
    if (!wsClock && (!this._cueClockAt || Date.now() - this._cueClockAt > 5 * 60 * 1000)) await this._cueClock();
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    this._cueAbort = ctl;
    const timer = setTimeout(() => ctl?.abort(), 4000);
    try {
      // no-cache = revalidate with the browser's stored ETag: a 304 costs ~no bytes.
      const res = await fetch('/cue.bin', { cache: 'no-cache', signal: ctl?.signal });
      if (!res.ok) throw new Error(`cue ${res.status}`);
      const cue = decodeCue(new Uint8Array(await res.arrayBuffer()));
      if (!cue) throw new Error('cue decode');
      this._cueFailures = 0;
      this._cuePollMs = cue.pollMs || 1000;
      if (cue.hbMs) this._cueHbMs = cue.hbMs;
      if (!this.connected) {
        this.connected = true;
        this.handlers.onConnectionChange?.(true);
      }
      this.lastHeartbeatAt = Date.now();
      this.handlers.onHeartbeat?.(this.lastHeartbeatAt);
      await this._applyCue(cue);
      this._pollCueSoon(nextPollDelay(this._cuePollMs));
    } catch {
      this._cueFailures += 1;
      if (this._cueFailures === 2 && this._cueMode) {
        this.connected = false;
        this.handlers.onConnectionChange?.(false);
      }
      // Back off x1.5 from 2 s, never beyond the server's interval.
      const back = Math.min(Math.max(this._cuePollMs, 2000), 2000 * Math.pow(1.5, this._cueFailures - 1));
      this._pollCueSoon(nextPollDelay(back));
    } finally {
      clearTimeout(timer);
    }
  }

  async _applyCue(cue) {
    if (cue.configVer !== this._cueConfigVer) {
      const first = this._cueConfigVer === null;
      this._cueConfigVer = cue.configVer;
      if (!first || this._cueMode) this._fetchConfig();
    }
    const key = `${cue.seq}.${cue.colourCheck ? 1 : 0}.${cue.playing ? 1 : 0}.${cue.live ? 1 : 0}`;
    if (key === this._cueKey) return;
    this._cueKey = key;
    let songId = this._carolIds.get(cue.carolNo) || null;
    if (!songId && cue.carolNo) songId = await this._resolveCarol(cue.carolNo);
    const state = cueToState(cue, songId);
    const serverNow = this.getServerNow();
    if (!this._sessionSeen) {
      // Never saw a WS session_joined (use_cue right after auth): enter the stage as a singer.
      this._sessionSeen = true;
      this.handlers.onSessionJoined?.({
        type: 'session_joined',
        role: 'singer',
        holder: 'other',
        ownerCanReclaim: false,
        state,
        schedule: { live: cue.live },
        serverTime: serverNow,
        viaCue: true,
      });
      return;
    }
    this.handlers.onStateSync?.(state, serverNow);
  }

  /** carolNo -> id for pack carols: one fetch of the (SW-cached, immutable) pack. */
  async _resolveCarol(n) {
    if (!this._packLoad) {
      this._packLoad = (async () => {
        try {
          const meta = await (await fetch('/data/pack-meta.json')).json();
          const list = await (await fetch(meta.url)).json();
          for (const c of list) if (c && typeof c.n === 'number') this._carolIds.set(c.n, c.id);
        } catch {
          /* unknown carol shows a placeholder; the next poll retries */
        }
      })().finally(() => {
        if (!this._carolIds.has(n)) this._packLoad = null;
      });
    }
    await this._packLoad;
    return this._carolIds.get(n) || null;
  }

  _fetchConfig() {
    fetch('/api/config', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => cfg && this.handlers.onConfigChanged?.(cfg))
      .catch(() => {});
  }

  /** D4: Cloudflare edge clock (/cdn-cgi/trace, ms) min-RTT of 4; fallback /api/time. */
  async _cueClock() {
    const samples = [];
    const sample = async (url, parse) => {
      const t0 = Date.now();
      const res = await fetch(url, { cache: 'no-store' });
      const text = await res.text();
      const t1 = Date.now();
      const server = parse(text, res);
      if (server) samples.push({ t0, t1, server });
      return Boolean(server);
    };
    try {
      if (!this._noTrace) {
        const traceOk = await sample('/cdn-cgi/trace', (t, r) =>
          /text\/plain/.test(r.headers.get('content-type') || '') ? parseTraceTs(t) : null
        );
        if (!traceOk) this._noTrace = true; // not behind Cloudflare (grey DNS, local)
        else for (let i = 0; i < 3; i += 1) await sample('/cdn-cgi/trace', (t) => parseTraceTs(t));
      }
      if (this._noTrace) {
        for (let i = 0; i < 4; i += 1) await sample('/api/time', (t) => (/^\d{12,}$/.test(t.trim()) ? Number(t) : null));
      }
    } catch {
      /* keep the previous offset */
    }
    const best = bestOffset(samples);
    if (best) {
      this.clockOffsetMs = best.offsetMs;
      this.rttMs = best.rttMs;
      this._cueClockAt = Date.now();
      this.handlers.onClockSync?.(this.rttMs, this.clockOffsetMs);
    }
  }

  /**
   * S11 HTTP heartbeat while polling: "<memberToken>:<0|1>" every hbHint (+0-10 s jitter).
   * Hidden = one immediate sendBeacon (survives the page freezing). Memory-only on the server.
   */
  _cueBeat(visible, beacon = false) {
    if (!this._cuePolling || !this.memberToken) return;
    const body = `${this.memberToken}:${visible ? 1 : 0}`;
    clearTimeout(this._cueHbTimer);
    if (beacon && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon('/api/hb', body);
      return; // no timers while hidden; resync() restarts the beat
    }
    fetch('/api/hb', { method: 'POST', body, cache: 'no-store', keepalive: true })
      .then((r) => {
        if (r.status === 410) {
          this.forgetIdentity();
          this.handlers.onMemberMoved?.();
        }
        return r.ok ? r.text() : null;
      })
      .then((t) => {
        const sec = Number(t);
        if (sec >= 5) this._cueHbMs = sec * 1000;
      })
      .catch(() => {})
      .finally(() => {
        if (!this._cuePolling || this._hidden()) return;
        this._cueHbTimer = setTimeout(() => this._cueBeat(true), this._cueHbMs + Math.floor(Math.random() * 10000));
      });
  }
}
