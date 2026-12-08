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

const TRANSFER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateTransferCode() {
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += TRANSFER_ALPHABET[bytes[i] % TRANSFER_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeTransferCode(raw) {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  if (clean.length !== 12) return null;
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}-${clean.slice(8, 12)}`;
}

export function sanitizeLabel(raw, maxLen = 60) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);
}

export class InviteGraphStore {
  constructor() {
    ensureDataDir();
    this.data = this._load();
    this._ensureRoot();
  }

  _load() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.nodes)) {
          parsed.links ||= [];
          parsed.nextSeq ||= parsed.nodes.length + 1;
          // Strip any legacy device metadata so only the graph & names remain
          let migrated = false;
          for (const n of parsed.nodes) {
            if ('device' in n || 'lastSeenAt' in n) {
              delete n.device;
              delete n.lastSeenAt;
              migrated = true;
            }
            if (!n.transferCode) {
              n.transferCode = generateTransferCode();
              migrated = true;
            }
          }
          if (migrated) {
            setTimeout(() => this._save(), 0);
          }
          return parsed;
        }
      }
    } catch {
      // fall through to fresh DB
    }
    return {
      nextSeq: 1,
      nodes: [],
      // Unlimited custom links: [{ token, inviterId, label, createdAt, usesCount }]
      links: [],
    };
  }

  _save() {
    ensureDataDir();
    const json = JSON.stringify(this.data, null, 2);
    const tmp = `${DB_FILE}.tmp`;
    try {
      fs.writeFileSync(tmp, json, 'utf8');
      fs.renameSync(tmp, DB_FILE);
    } catch {
      fs.writeFileSync(DB_FILE, json, 'utf8');
    }
  }

  _nextNodeId() {
    const num = this.data.nextSeq;
    this.data.nextSeq += 1;
    return `N-${String(num).padStart(4, '0')}`;
  }

  _ensureRoot() {
    const existing = this.data.nodes.find((n) => n.parentId === null);
    if (existing) {
      if (!existing.name) {
        existing.name = 'Założyciel';
        this._save();
      }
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
      transferCode: generateTransferCode(),
      qrToken: crypto.randomBytes(12).toString('base64url'),
      joinedAt: new Date().toISOString(),
      stats: {
        invitedViaLink: 0,
        invitedViaQr: 0,
      },
    };
    this.data.nodes.push(root);
    this._save();
    return root;
  }

  getRoot() {
    return this._ensureRoot();
  }

  findById(id) {
    return this.data.nodes.find((n) => n.id === id) || null;
  }

  findByMemberToken(token) {
    if (!token || typeof token !== 'string') return null;
    return this.data.nodes.find((n) => n.memberToken === token) || null;
  }

  findByTransferCode(rawCode) {
    const code = normalizeTransferCode(rawCode);
    if (!code) return null;
    return this.data.nodes.find((n) => n.transferCode === code) || null;
  }

  findByQrToken(qrToken) {
    if (!qrToken || typeof qrToken !== 'string') return null;
    return this.data.nodes.find((n) => n.qrToken === qrToken) || null;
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
    this._save();
    return link;
  }

  deleteCustomLink(inviterId, token) {
    const before = this.data.links.length;
    this.data.links = this.data.links.filter(
      (l) => !(l.inviterId === inviterId && l.token === token)
    );
    if (this.data.links.length !== before) {
      this._save();
      return true;
    }
    return false;
  }

  getLinksForMember(inviterId) {
    return this.data.links.filter((l) => l.inviterId === inviterId);
  }

  resolveInviteToken(token) {
    if (!token || typeof token !== 'string') return null;

    const custom = this.data.links.find((l) => l.token === token);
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
  admitChild(inviterId, method, name, anonymous = false, link = null) {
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
      memberToken: crypto.randomBytes(24).toString('hex'),
      transferCode: generateTransferCode(),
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

    if (link) {
      link.usesCount = (link.usesCount || 0) + 1;
    }

    this.data.nodes.push(child);
    this._save();
    return child;
  }

  getMemberProfile(node) {
    if (!node) return null;
    const childrenCount = this.data.nodes.filter((n) => n.parentId === node.id).length;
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
      transferCode: node.transferCode,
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
