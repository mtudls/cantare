import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export const WS_OPEN = 1;
export const WS_CLOSED = 3;

function encodeFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf || '');
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

export class LiteWebSocket extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.readyState = WS_OPEN;
    this._buffer = Buffer.alloc(0);
    this._fragments = [];
    this._fragmentOpcode = 0;

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._cleanup());
    socket.on('error', () => this._cleanup());
    socket.on('end', () => this._cleanup());
  }

  send(data) {
    if (this.readyState !== WS_OPEN) return;
    const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    try {
      this.socket.write(encodeFrame(0x1, payload));
    } catch {
      this._cleanup();
    }
  }

  ping() {
    if (this.readyState !== WS_OPEN) return;
    try {
      this.socket.write(encodeFrame(0x9, Buffer.alloc(0)));
    } catch {
      this._cleanup();
    }
  }

  close(code = 1000) {
    if (this.readyState !== WS_OPEN) return;
    const body = Buffer.allocUnsafe(2);
    body.writeUInt16BE(code, 0);
    try {
      this.socket.write(encodeFrame(0x8, body));
    } catch {
      // ignore
    }
    this.terminate();
  }

  terminate() {
    if (this.readyState !== WS_CLOSED) {
      this.socket.destroy();
      this._cleanup();
    }
  }

  _cleanup() {
    if (this.readyState === WS_CLOSED) return;
    this.readyState = WS_CLOSED;
    this.emit('close');
  }

  _onData(chunk) {
    this._buffer = Buffer.concat([this._buffer, chunk]);

    while (this._buffer.length >= 2) {
      const b0 = this._buffer[0];
      const b1 = this._buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buffer.length < 4) return;
        payloadLen = this._buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._buffer.length < 10) return;
        const bigLen = this._buffer.readBigUInt64BE(2);
        if (bigLen > 1024n * 1024n) {
          this.close(1009);
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > 1024 * 1024) {
        this.close(1009);
        return;
      }

      const maskSize = masked ? 4 : 0;
      const frameEnd = offset + maskSize + payloadLen;
      if (this._buffer.length < frameEnd) return;

      let payload = this._buffer.subarray(offset + maskSize, frameEnd);
      if (masked) {
        const mask = this._buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i += 1) {
          unmasked[i] = payload[i] ^ mask[i & 3];
        }
        payload = unmasked;
      }

      this._buffer = this._buffer.subarray(frameEnd);

      // Control frames
      if (opcode === 0x8) {
        this.close(1000);
        return;
      }
      if (opcode === 0x9) {
        if (this.readyState === WS_OPEN) {
          try {
            this.socket.write(encodeFrame(0xa, payload));
          } catch {
            this._cleanup();
          }
        }
        continue;
      }
      if (opcode === 0xa) {
        this.emit('pong');
        continue;
      }

      // Data frames
      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          this.emit('message', payload);
        } else {
          this._fragmentOpcode = opcode;
          this._fragments = [payload];
        }
      } else if (opcode === 0x0 && this._fragments.length > 0) {
        this._fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this._fragments);
          this._fragments = [];
          this._fragmentOpcode = 0;
          this.emit('message', full);
        }
      }
    }
  }
}

export class LiteWebSocketServer extends EventEmitter {
  constructor({ server, path = '/ws' }) {
    super();
    this.path = path;
    /** @type {Set<LiteWebSocket>} */
    this.clients = new Set();

    server.on('upgrade', (req, socket) => {
      const urlPath = (req.url || '').split('?')[0];
      if (urlPath !== this.path) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const accept = crypto
        .createHash('sha1')
        .update(key + WS_GUID)
        .digest('base64');

      const headers = [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ];

      socket.setNoDelay(true);
      socket.write(headers.join('\r\n'));

      const ws = new LiteWebSocket(socket);
      this.clients.add(ws);
      ws.on('close', () => {
        this.clients.delete(ws);
      });

      this.emit('connection', ws, req);
    });
  }

  close() {
    for (const ws of this.clients) {
      ws.close(1001);
    }
    this.clients.clear();
    this.emit('close');
  }
}
