import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'invite-graph.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/** Retired device credentials are kept only as a hash (never the token itself). */
function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 32);
}

export function sanitizeLabel(raw, maxLen = 60) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);
}

// G7 / D7: Map indexes (O(1) lookups) + batched persistence. Changes are appended as small NDJSON
// journal files every GRAPH_FLUSH_MS (GCS FUSE has no real append, so each flush is a new object) and
// compacted into invite-graph.json every GRAPH_COMPACT_MS and on shutdown. A crash loses at most one
// flush interval, which the client's idempotent join replays.
const JOURNAL_DIR = path.join(DATA_DIR, 'graph-journal');
const FLUSH_MS = Number(process.env.GRAPH_FLUSH_MS) || 2000;
const COMPACT_MS = Number(process.env.GRAPH_COMPACT_MS) || 10 * 60 * 1000;

function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, text, 'utf8');
  }
}

export class InviteGraphStore {
  constructor() {
    ensureDataDir();
    this._dirtyNodes = new Set();
    this._dirtyLinks = new Set();
    this._deletedLinks = new Set();
    this._journalSeq = 0;
    this.data = this._load();
    this._replayJournal();
    this._buildIndexes();
    this._ensureRoot();
    this._flushTimer = setInterval(() => this.flush(), FLUSH_MS);
    this._compactTimer = setInterval(() => this.compact(), COMPACT_MS);
    this._flushTimer.unref?.();
    this._compactTimer.unref?.();
  }

  _load() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        if (parsed && Array.isArray(parsed.nodes)) {
          parsed.links ||= [];
          parsed.nextSeq ||= parsed.nodes.length + 1;
          // Strip any legacy device metadata so only the graph & names remain
          for (const n of parsed.nodes) {
            if ('device' in n || 'lastSeenAt' in n) {
              delete n.device;
              delete n.lastSeenAt;
              this._dirtyNodes.add(n.id);
            }
          }
          return parsed;
        }
      }
    } catch {
      // fall through to fresh DB
    }
    // Unlimited custom links: [{ token, inviterId, label, createdAt, usesCount }]
    return { nextSeq: 1, nodes: [], links: [] };
  }

  _journalFiles() {
    try {
      return fs
        .readdirSync(JOURNAL_DIR)
        .filter((f) => f.endsWith('.ndjson'))
        .sort();
    } catch {
      return [];
    }
  }

  _replayJournal() {
    const files = this._journalFiles();
    if (!files.length) return;
    const nodeIdx = new Map(this.data.nodes.map((n, i) => [n.id, i]));
    const linkIdx = new Map(this.data.links.map((l) => [l.token, l]));
    for (const f of files) {
      let text = '';
      try {
        text = fs.readFileSync(path.join(JOURNAL_DIR, f), 'utf8');
      } catch {
        continue;
      }
      for (const line of text.split('\n')) {
        if (!line) continue;
        let r;
        try {
          r = JSON.parse(line);
        } catch {
          continue; // torn last line after a crash
        }
        if (r.o === 'n' && r.v?.id) {
          const i = nodeIdx.get(r.v.id);
          if (i === undefined) {
            nodeIdx.set(r.v.id, this.data.nodes.length);
            this.data.nodes.push(r.v);
          } else this.data.nodes[i] = r.v;
        } else if (r.o === 'l' && r.v?.token) {
          const prev = linkIdx.get(r.v.token);
          if (prev) Object.assign(prev, r.v);
          else {
            linkIdx.set(r.v.token, r.v);
            this.data.links.unshift(r.v);
          }
        } else if (r.o === 'd' && r.t) {
          linkIdx.delete(r.t);
          this.data.links = this.data.links.filter((l) => l.token !== r.t);
        } else if (r.o === 's' && Number(r.v) > this.data.nextSeq) {
          this.data.nextSeq = Number(r.v);
        }
      }
    }
  }

  _buildIndexes() {
    this._byId = new Map();
    this._byMemberToken = new Map();
    this._byQr = new Map();
    this._byMoved = new Map();
    this._childCount = new Map();
    for (const n of this.data.nodes) this._indexNode(n);
    this._linkByToken = new Map();
    this._linksByInviter = new Map();
    // data.links is newest-first; rebuild per-inviter lists in the same order
    for (const l of this.data.links) {
      this._linkByToken.set(l.token, l);
      if (!this._linksByInviter.has(l.inviterId)) this._linksByInviter.set(l.inviterId, []);
      this._linksByInviter.get(l.inviterId).push(l);
    }
  }

  _indexNode(n) {
    this._byId.set(n.id, n);
    if (n.memberToken) this._byMemberToken.set(n.memberToken, n);
    if (n.qrToken) this._byQr.set(n.qrToken, n);
    if (Array.isArray(n.movedFrom)) for (const h of n.movedFrom) this._byMoved.set(h, n);
    if (n.parentId) this._childCount.set(n.parentId, (this._childCount.get(n.parentId) || 0) + 1);
  }

  /** Write pending changes as one new journal object. Cheap when nothing changed. */
  flush() {
    if (!this._dirtyNodes.size && !this._dirtyLinks.size && !this._deletedLinks.size) return 0;
    const lines = [];
    for (const id of this._dirtyNodes) {
      const n = this._byId.get(id);
      if (n) lines.push(JSON.stringify({ o: 'n', v: n }));
    }
    for (const t of this._dirtyLinks) {
      const l = this._linkByToken.get(t);
      if (l) lines.push(JSON.stringify({ o: 'l', v: l }));
    }
    for (const t of this._deletedLinks) lines.push(JSON.stringify({ o: 'd', t }));
    lines.push(JSON.stringify({ o: 's', v: this.data.nextSeq }));
    this._dirtyNodes.clear();
    this._dirtyLinks.clear();
    this._deletedLinks.clear();
    try {
      fs.mkdirSync(JOURNAL_DIR, { recursive: true });
      this._journalSeq += 1;
      const name = `${String(Date.now()).padStart(15, '0')}-${String(process.pid).padStart(7, '0')}-${String(this._journalSeq).padStart(7, '0')}.ndjson`;
      fs.writeFileSync(path.join(JOURNAL_DIR, name), `${lines.join('\n')}\n`, 'utf8');
    } catch (err) {
      console.error('graph journal write failed:', err.message);
    }
    return lines.length;
  }

  /** Full snapshot, then drop the journal objects it covers. */
  compact() {
    this.flush();
    const covered = this._journalFiles();
    try {
      ensureDataDir();
      writeAtomic(DB_FILE, JSON.stringify(this.data));
      for (const f of covered) fs.rmSync(path.join(JOURNAL_DIR, f), { force: true });
    } catch (err) {
      console.error('graph snapshot failed:', err.message);
    }
  }

  /** SIGTERM: everything to disk, synchronously. */
  shutdown() {
    clearInterval(this._flushTimer);
    clearInterval(this._compactTimer);
    this.compact();
  }

  _nextNodeId() {
    const num = this.data.nextSeq;
    this.data.nextSeq += 1;
    return `N-${String(num).padStart(4, '0')}`;
  }

  _ensureRoot() {
    if (this._root && this._byId.get(this._root.id) === this._root) return this._root;
    const existing = this.data.nodes.find((n) => n.parentId === null);
    if (existing) {
      if (!existing.name) {
        existing.name = 'Założyciel';
        this._dirtyNodes.add(existing.id);
      }
      this._root = existing;
      return existing;
    }

    const root = {
      id: this._nextNodeId(),
      name: 'Założyciel',
      anonymous: false,
      parentId: null,
      depth: 0,
      method: 'root',
      linkLabel: null,
      memberToken: crypto.randomBytes(24).toString('hex'),
      qrToken: crypto.randomBytes(12).toString('base64url'),
      joinedAt: new Date().toISOString(),
      stats: {
        invitedViaLink: 0,
        invitedViaQr: 0,
      },
    };
    this.data.nodes.push(root);
    this._indexNode(root);
    this._root = root;
    this.compact(); // first boot: the snapshot exists from the start
    return root;
  }

  getRoot() {
    return this._ensureRoot();
  }

  findById(id) {
    return this._byId.get(id) || null;
  }

  findByMemberToken(token) {
    if (!token || typeof token !== 'string') return null;
    return this._byMemberToken.get(token) || null;
  }

  /**
   * REQ-transfer: the member's app moves to another device. Same node (id, name, edges); only the device
   * credential changes. The old token stops working at once and is remembered as a hash (last 5), so the old
   * phone can be told calmly that it moved instead of being treated as a stranger.
   */
  moveMember(node, newToken = null) {
    const old = node.memberToken;
    if (old) {
      this._byMemberToken.delete(old);
      const h = tokenHash(old);
      node.movedFrom = [h, ...(node.movedFrom || []).filter((x) => x !== h)].slice(0, 5);
      this._byMoved.set(h, node);
    }
    node.memberToken = newToken || crypto.randomBytes(24).toString('hex');
    this._byMemberToken.set(node.memberToken, node);
    this._dirtyNodes.add(node.id);
    return node.memberToken;
  }

  isMovedToken(token) {
    return typeof token === 'string' && token.length > 0 && this._byMoved.has(tokenHash(token));
  }

  findByQrToken(qrToken) {
    if (!qrToken || typeof qrToken !== 'string') return null;
    return this._byQr.get(qrToken) || null;
  }

  createCustomLink(inviterId, label = '') {
    const inviter = this.findById(inviterId);
    if (!inviter) return null;

    const link = {
      token: crypto.randomBytes(10).toString('base64url'),
      inviterId,
      label: sanitizeLabel(label, 60) || 'Zaproszenie',
      createdAt: new Date().toISOString(),
      usesCount: 0,
    };
    this.data.links.unshift(link);
    this._linkByToken.set(link.token, link);
    if (!this._linksByInviter.has(inviterId)) this._linksByInviter.set(inviterId, []);
    this._linksByInviter.get(inviterId).unshift(link);
    this._dirtyLinks.add(link.token);
    return link;
  }

  deleteCustomLink(inviterId, token) {
    const link = this._linkByToken.get(token);
    if (!link || link.inviterId !== inviterId) return false;
    this._linkByToken.delete(token);
    this.data.links = this.data.links.filter((l) => l.token !== token);
    const mine = this._linksByInviter.get(inviterId);
    if (mine) this._linksByInviter.set(inviterId, mine.filter((l) => l.token !== token));
    this._dirtyLinks.delete(token);
    this._deletedLinks.add(token);
    return true;
  }

  getLinksForMember(inviterId) {
    return this._linksByInviter.get(inviterId) || [];
  }

  resolveInviteToken(token) {
    if (!token || typeof token !== 'string') return null;

    const custom = this._linkByToken.get(token);
    if (custom) {
      const inviter = this.findById(custom.inviterId);
      if (inviter) return { inviter, link: custom };
    }

    const byQr = this.findByQrToken(token);
    if (byQr) {
      return { inviter: byQr, link: null };
    }

    return null;
  }

  /**
   * Admit a new member under inviterId via 'link' or 'qr'.
   * Stores ONLY graph structure + name (or anonymous). Zero device/PII tracking.
   */
  admitChild(inviterId, method, name, anonymous = false, link = null, memberToken = null) {
    const inviter = this.findById(inviterId);
    if (!inviter) return null;

    const cleanName = anonymous ? 'Anonim' : sanitizeLabel(name, 40) || 'Anonim';
    const isAnon = Boolean(anonymous || !sanitizeLabel(name, 40));
    const resolvedMethod = method === 'qr' ? 'qr' : 'link';

    const child = {
      id: this._nextNodeId(),
      name: cleanName,
      anonymous: isAnon,
      parentId: inviter.id,
      depth: inviter.depth + 1,
      method: resolvedMethod,
      linkLabel: link ? link.label : null,
      // A client-made token (S12, idempotent HTTP join) or a server-made one (WS claim).
      memberToken: memberToken || crypto.randomBytes(24).toString('hex'),
      qrToken: crypto.randomBytes(12).toString('base64url'),
      joinedAt: new Date().toISOString(),
      stats: {
        invitedViaLink: 0,
        invitedViaQr: 0,
      },
    };

    if (resolvedMethod === 'link') {
      inviter.stats.invitedViaLink += 1;
    } else {
      inviter.stats.invitedViaQr += 1;
    }
    this._dirtyNodes.add(inviter.id);

    if (link) {
      link.usesCount = (link.usesCount || 0) + 1;
      this._dirtyLinks.add(link.token);
    }

    this.data.nodes.push(child);
    this._indexNode(child);
    this._dirtyNodes.add(child.id);
    return child;
  }

  getMemberProfile(node) {
    if (!node) return null;
    const childrenCount = this._childCount.get(node.id) || 0;
    const links = this.getLinksForMember(node.id).map((l) => ({
      token: l.token,
      label: l.label,
      createdAt: l.createdAt,
      usesCount: l.usesCount || 0,
    }));
    return {
      id: node.id,
      name: node.name || 'Anonim',
      anonymous: Boolean(node.anonymous),
      parentId: node.parentId,
      depth: node.depth,
      method: node.method,
      linkLabel: node.linkLabel || null,
      qrToken: node.qrToken,
      joinedAt: node.joinedAt,
      childrenCount,
      stats: node.stats,
      links,
    };
  }

  /** visibleMemberIds: in-memory Page Visibility bit (D5). Never stored on nodes. */
  getAdminGraph(onlineMemberIds = new Set(), visibleMemberIds = new Set()) {
    const nodes = this.data.nodes.map((n) => ({
      id: n.id,
      name: n.name || 'Anonim',
      anonymous: Boolean(n.anonymous),
      parentId: n.parentId,
      depth: n.depth,
      method: n.method,
      linkLabel: n.linkLabel || null,
      joinedAt: n.joinedAt,
      stats: n.stats,
      linksCount: this.getLinksForMember(n.id).length,
      online: onlineMemberIds.has(n.id),
      visible: onlineMemberIds.has(n.id) && visibleMemberIds.has(n.id),
    }));

    const edges = nodes
      .filter((n) => n.parentId !== null)
      .map((n) => ({
        from: n.parentId,
        to: n.id,
        method: n.method,
        linkLabel: n.linkLabel || null,
        at: n.joinedAt,
      }));

    const maxDepth = nodes.reduce((m, n) => Math.max(m, n.depth), 0);
    const viaLink = nodes.filter((n) => n.method === 'link').length;
    const viaQr = nodes.filter((n) => n.method === 'qr').length;
    const anonymousCount = nodes.filter((n) => n.anonymous).length;

    return {
      summary: {
        totalNodes: nodes.length,
        onlineNodes: nodes.filter((n) => n.online).length,
        visibleNodes: nodes.filter((n) => n.visible).length,
        maxDepth,
        viaLink,
        viaQr,
        anonymousCount,
        totalLinks: this.data.links.length,
      },
      nodes,
      edges,
    };
  }
}
