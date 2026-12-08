// Carmen — WebSocket Sync Client (kalibracja zegara + graf zaproszeń bez śledzenia urządzeń)

const ROOM_STORAGE_KEY = 'carmen_session_v1';
const MEMBER_STORAGE_KEY = 'carmen_member_token_v1';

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
    this.pendingQueue = [];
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
        this._send({
          type: 'auth_member',
          memberToken: this.memberToken,
        });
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
      if (event.data === '1') {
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
          this.handlers.onMemberAuthed?.(msg.profile, msg.activeRoomCode || null);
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
          this.handlers.onInviteAdmitted?.(msg);
          break;
        case 'invite_invalid':
          this.handlers.onInviteInvalid?.(msg);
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
          break;
      }
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      clearTimeout(this._hbTimer);
      this.handlers.onConnectionChange?.(false);
      this._scheduleReconnect();
    });

    this.ws.addEventListener('error', () => {
      // handled by close
    });
  }

  _scheduleReconnect() {
    clearTimeout(this._reconnectTimer);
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
        this.ws.send('1');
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
      this._send({
        type: 'auth_member',
        memberToken: token,
      });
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

  recoverAccount(transferCode) {
    this._sendOrQueue({
      type: 'recover_account',
      transferCode,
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

  sendLeaderAction(action, extra = {}) {
    if (this.role !== 'leader') return false;
    return this._send({
      type: 'leader_action',
      action,
      ...extra,
    });
  }
}
