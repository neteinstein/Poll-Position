// Worker do Poll Position.
//
//  * /api/ws  — WebSocket para o Durable Object da sondagem (dados em tempo real);
//  * o resto  — o site estático (pasta dist/), servido pelos assets do Worker.
//
// Protocolo (JSON, nos dois sentidos):
//   site → servidor  { t: 'hello', voter, token? }      identifica o browser (e o gestor)
//                    { t: 'op', id, op, args }          pede uma operação (ver ops.js)
//                    { t: 'login', id, password }       entra em modo gestor
//                    { t: 'logout' }                    sai do modo gestor
//   servidor → site  { t: 'state', state }              o que esta pessoa vê, sempre completo
//                    { t: 'reply', id, ok, error?, code?, token? }

import { DurableObject } from 'cloudflare:workers';

import { login, passwordConfigured, validToken } from './auth.js';
import { runOp } from './ops.js';
import { PollState, UserError } from './poll.js';

const VOTER_PATTERN = /^[0-9a-f]{32}$/;
// Folga para uma pergunta com o máximo de opções, todas no tamanho máximo.
const MAX_MESSAGE_BYTES = 8192;
const BROADCAST_DELAY_MS = 80;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Esperado um pedido WebSocket.', { status: 426 });
      }
      // Só o próprio site pode abrir a ligação (impede outros sites de a usar
      // a partir do browser de quem os visita).
      const origin = request.headers.get('Origin');
      if (origin && new URL(origin).host !== url.host) {
        return new Response('Origem não permitida.', { status: 403 });
      }
      return env.POLL.getByName('main').fetch(request);
    }
    if (url.pathname.startsWith('/api/')) return new Response('Não encontrado.', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};

/** A sondagem: uma única instância, com os dados em SQLite. */
export class Poll extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.poll = new PollState(ctx.storage.sql);
    });
    // Responde ao "ping" do site sem acordar o objeto.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.broadcastTimer = null;
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ voter: null, isAdmin: false });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES) return;
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    const who = ws.deserializeAttachment() ?? { voter: null, isAdmin: false };

    switch (message?.t) {
      case 'hello': {
        if (!VOTER_PATTERN.test(message.voter)) return ws.close(1008, 'Identificação inválida');
        const isAdmin = await validToken(this.env, message.token);
        this.remember(ws, { voter: message.voter, isAdmin });
        if (message.token && !isAdmin) send(ws, { t: 'session-expired' });
        return this.sendState(ws);
      }

      case 'login': {
        if (!who.voter) return;
        if (!passwordConfigured(this.env)) {
          return reply(ws, message.id, {
            ok: false,
            error: 'A password de gestor ainda não foi configurada no servidor (secret ADMIN_PASSWORD).',
          });
        }
        const token = await login(this.env, message.password);
        if (!token) {
          // Atrasa as tentativas falhadas, para dificultar adivinhar a password.
          await new Promise((resolve) => setTimeout(resolve, 1000));
          return reply(ws, message.id, { ok: false, code: 'wrong-password' });
        }
        this.remember(ws, { ...who, isAdmin: true });
        reply(ws, message.id, { ok: true, token });
        return this.sendState(ws);
      }

      case 'logout':
        this.remember(ws, { ...who, isAdmin: false });
        return this.sendState(ws);

      case 'op': {
        if (!who.voter) return;
        try {
          runOp(this.poll, who, message.op, message.args);
        } catch (error) {
          if (!(error instanceof UserError)) console.error(error);
          return reply(ws, message.id, {
            ok: false,
            error: error instanceof UserError ? error.message : 'Erro no servidor.',
            code: error.code,
          });
        }
        reply(ws, message.id, { ok: true });
        // Quem fez a alteração vê-a já; os outros recebem-na agrupada.
        this.sendState(ws);
        return this.scheduleBroadcast();
      }

      default:
    }
  }

  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'Ligação terminada');
    } catch {
      // Já estava fechado.
    }
  }

  remember(ws, who) {
    ws.serializeAttachment(who);
  }

  sendState(ws) {
    const who = ws.deserializeAttachment();
    if (!who?.voter) return;
    send(ws, { t: 'state', state: this.poll.view(who) });
  }

  /** Junta várias alterações seguidas (ex.: votos) num só envio para cada pessoa. */
  scheduleBroadcast() {
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      for (const ws of this.ctx.getWebSockets()) this.sendState(ws);
    }, BROADCAST_DELAY_MS);
  }
}

function send(ws, message) {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // A ligação fechou entretanto.
  }
}

function reply(ws, id, body) {
  send(ws, { t: 'reply', id, ...body });
}
