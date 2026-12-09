// Real Cloudflare Durable Object with WebSocket Hibernation API for local B4 workerd shoot-out.
// Zero external dependencies; never deployed to Cloudflare.

export class LiveSession {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/ws' && request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      // WebSocket Hibernation API: DO sleeps between messages while keeping sockets open
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const payload = await request.text();
      const sockets = this.ctx.getWebSockets();
      let sent = 0;
      for (const ws of sockets) {
        try {
          ws.send(payload);
          sent += 1;
        } catch {
          /* closed */
        }
      }
      return Response.json({ ok: true, sent });
    }

    if (url.pathname === '/time') {
      return new Response(String(Date.now()), { headers: { 'Cache-Control': 'no-store' } });
    }

    if (url.pathname === '/health') {
      return Response.json({ ok: true, sockets: this.ctx.getWebSockets().length });
    }

    return new Response('Not found', { status: 404 });
  }

  webSocketMessage(ws, message) {
    if (message === '1' || message === '0') {
      ws.send(message);
      return;
    }
    try {
      const m = JSON.parse(String(message));
      if (m.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', t0: m.t0, serverTime: Date.now() }));
      }
    } catch {
      /* ignore */
    }
  }

  webSocketClose(ws) {
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  }
}

export default {
  async fetch(request, env) {
    const id = env.LIVE.idFromName('main');
    const stub = env.LIVE.get(id);
    return stub.fetch(request);
  },
};
